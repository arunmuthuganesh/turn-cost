import { atom, read, update } from 'claude-code'
import type { EngineInterface, ModelUsage, Register } from 'claude-code'

import type { Tokens, Totals } from '../types'

const NO_TOKENS: Tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
const NO_TOTALS: Totals = { turns: 0, tokens: NO_TOKENS, usd: 0, limitPoints: 0, longestMs: 0 }

const totals = atom({ plugin: 'turn-cost', key: 'totals' } as const, NO_TOTALS)
const isQuiet = atom({ plugin: 'turn-cost', key: 'isQuiet' } as const, false)

/** The account's figures when the main turn began. */
export type Snapshot = { fiveHour?: number; weekly?: number; usd?: number; at?: number }

const SHARED_MS = 3 * 60_000

// The module's own: they start over on each load.
let before: Snapshot = {}
let agentTokens: Tokens = NO_TOKENS

export const addUsage = (sum: Tokens, usage: ModelUsage): Tokens => ({
  input: sum.input + usage.input_tokens,
  output: sum.output + usage.output_tokens,
  cacheRead: sum.cacheRead + usage.cache_read_input_tokens,
  cacheWrite: sum.cacheWrite + usage.cache_creation_input_tokens,
})

export const addTokens = (a: Tokens, b: Tokens): Tokens => ({
  input: a.input + b.input,
  output: a.output + b.output,
  cacheRead: a.cacheRead + b.cacheRead,
  cacheWrite: a.cacheWrite + b.cacheWrite,
})

export const totalOf = (t: Tokens): number => t.input + t.output + t.cacheRead + t.cacheWrite

// 950 → "950", 48_210 → "48.2k", 1_250_000 → "1.25M"
export const compact = (n: number): string => {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`

  return String(n)
}

export const duration = (ms: number): string => {
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`

  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

// "+2% (41→43%)", "+0.4% (41→41.4%)", "+0% (41%)", "43%" with no reading to compare, or "" with none.
const tenth = (n: number): number => Math.round(n * 10) / 10

export const limitDelta = (from?: number, to?: number): string => {
  if (to === undefined) return ''
  if (from === undefined) return `${tenth(to)}%`
  const delta = Math.max(0, tenth(to - from))
  if (delta === 0) return `+0% (${tenth(to)}%)`

  return `+${delta}% (${tenth(from)}→${tenth(to)}%)`
}

// "session +2% (41→43%) · weekly <1% (17%)", leaving out a window with no reading. Two snapshots
// of one shared reading show only the level, since the turn's own change is not in it.
export const limitsLine = (before: Snapshot, after: Snapshot): string => {
  const start = before.at !== undefined && before.at === after.at ? {} : before
  const line = [
    ['session', limitDelta(start.fiveHour, after.fiveHour)],
    ['weekly', limitDelta(start.weekly, after.weekly)],
  ]
    .filter(([, text]) => text)
    .map(([name, text]) => `${name} ${text}`)
    .join(' · ')

  return line || 'limits: no reading (see the usage card)'
}

export const turnLine = (
  ms: number,
  tokens: Tokens,
  limit: string,
  usd: number | undefined,
  agents: number,
): string => {
  const parts = [
    `⏱ ${duration(ms)}`,
    `${compact(totalOf(tokens))} tokens (in ${compact(tokens.input)} · out ${compact(tokens.output)} · cache read ${compact(tokens.cacheRead)} · cache write ${compact(tokens.cacheWrite)})`,
  ]
  if (agents > 0) parts.push(`incl. subagents ${compact(agents)}`)
  if (limit) parts.push(limit)
  if (usd !== undefined && usd > 0) parts.push(`≈$${usd.toFixed(2)}`)

  return `Turn cost: ${parts.join(' · ')}`
}

// The account's live figures, for sessions whose replies carry no limit reading.
async function liveLimits($: EngineInterface): Promise<Snapshot> {
  try {
    const auth = await $.session.authorize()
    if (!auth || auth.kind !== 'bearer') return {}
    const res = await $.http.fetch('https://api.anthropic.com/api/oauth/usage', {
      auth: auth.handle,
      headers: { 'anthropic-beta': 'oauth-2025-04-20', Accept: 'application/json' },
    })
    if (!res.ok) return {}
    const body = JSON.parse(res.text) as Record<string, { utilization?: unknown } | null>
    const pct = (kind: string) => {
      const value = body[kind]?.utilization
      return typeof value === 'number' ? value : undefined
    }

    return { fiveHour: pct('five_hour'), weekly: pct('seven_day') }
  } catch {
    return {}
  }
}

// The usage card's latest reading, when it is recent (it reads the usage API or `claude /usage`).
async function sharedLimits($: EngineInterface): Promise<Snapshot> {
  try {
    const home = ((await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? '').replace(/\\/g, '/')
    const cache = JSON.parse(await $.fs.read(`${home}/.claude/delegation-state/balance-cache.json`))
    const hit = cache.usageCardLimits as { at?: number; value?: Snapshot } | undefined
    if (!hit?.at || !hit.value || Date.now() - hit.at > SHARED_MS) return {}

    return { fiveHour: hit.value.fiveHour, weekly: hit.value.weekly, at: hit.at }
  } catch {
    return {}
  }
}

async function snapshot($: EngineInterface): Promise<Snapshot> {
  const usage = await $.session.usage()
  const find = (kind: string) => usage.rateLimits.find(one => one.kind === kind)?.percentUsed
  let limits: Snapshot = { fiveHour: find('five_hour'), weekly: find('seven_day') }
  if (limits.fiveHour === undefined) limits = await sharedLimits($)
  if (limits.fiveHour === undefined) limits = await liveLimits($)

  return { ...limits, usd: usage.cost?.usd }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'turn-cost',
      description: 'Session totals of turn costs; "/turn-cost off" or "on" toggles the line after each turn',
      argumentHint: '[on|off]',
    })

    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      agentTokens = NO_TOKENS
      before = await snapshot($)
    }

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)

    // A subagent's run is part of the main turn that spawned it.
    if (e.agentId !== undefined) {
      if (e.usage) agentTokens = addUsage(agentTokens, e.usage)
      return result
    }

    const after = await snapshot($)
    const own = e.usage ? addUsage(NO_TOKENS, e.usage) : NO_TOKENS
    const tokens = addTokens(own, agentTokens)
    const usd =
      after.usd !== undefined && before.usd !== undefined ? after.usd - before.usd : undefined
    const points =
      after.fiveHour !== undefined && before.fiveHour !== undefined
        ? Math.max(0, after.fiveHour - before.fiveHour)
        : 0

    await update($, totals, old => ({
      turns: old.turns + 1,
      tokens: addTokens(old.tokens, tokens),
      usd: old.usd + (usd ?? 0),
      limitPoints: Math.round((old.limitPoints + points) * 10) / 10,
      longestMs: Math.max(old.longestMs, e.durationMs),
    }))

    if (!(await read($, isQuiet))) {
      const limit = limitsLine(before, after)
      $.ui.log(turnLine(e.durationMs, tokens, limit, usd, totalOf(agentTokens)))
    }
    agentTokens = NO_TOKENS

    return result
  })

  on('command.run', { command: 'turn-cost' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg === 'off' || arg === 'on') {
      await update($, isQuiet, () => arg === 'off')
      return { text: arg === 'off' ? 'Turn cost line off.' : 'Turn cost line on.' }
    }

    const t = await read($, totals)
    if (t.turns === 0) return { text: 'No finished turns yet in this session.' }
    const all = totalOf(t.tokens)
    const cacheShare = all > 0 ? Math.round((t.tokens.cacheRead / all) * 100) : 0

    return {
      text: [
        `Session so far: ${t.turns} turns, ${compact(all)} tokens (avg ${compact(Math.round(all / t.turns))} per turn)`,
        `  in ${compact(t.tokens.input)} · out ${compact(t.tokens.output)} · cache read ${compact(t.tokens.cacheRead)} (${cacheShare}%) · cache write ${compact(t.tokens.cacheWrite)}`,
        `  5h limit used by these turns: ${t.limitPoints}% · ≈$${t.usd.toFixed(2)} API-equivalent · longest turn ${duration(t.longestMs)}`,
      ].join('\n'),
    }
  })
}
