import { describe, expect, test } from 'claude-code/testing'

import { addUsage, compact, duration, limitDelta, limitsLine, totalOf, turnLine } from './register'

const ZERO = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

describe('turn-cost', () => {
  test('formats token counts and durations', async () => {
    expect(compact(950)).toBe('950')
    expect(compact(48_210)).toBe('48.2k')
    expect(compact(1_250_000)).toBe('1.25M')
    expect(duration(42_000)).toBe('42s')
    expect(duration(134_000)).toBe('2m 14s')
    expect(duration(3_900_000)).toBe('1h 5m')
  })

  test('sums the API usage of a turn', async () => {
    const usage = {
      input_tokens: 100,
      output_tokens: 200,
      cache_read_input_tokens: 3000,
      cache_creation_input_tokens: 400,
    }
    const sum = addUsage(addUsage(ZERO, usage), usage)
    expect(sum).toEqual({ input: 200, output: 400, cacheRead: 6000, cacheWrite: 800 })
    expect(totalOf(sum)).toBe(7400)
  })

  test('shows the move on the 5-hour limit', async () => {
    expect(limitDelta(41, 43)).toBe('+2% (41→43%)')
    expect(limitDelta(41, 41.4)).toBe('+0.4% (41→41.4%)')
    expect(limitDelta(41, 41)).toBe('+0% (41%)')
    expect(limitDelta(undefined, 43)).toBe('43%')
    expect(limitDelta(41, undefined)).toBe('')
  })

  test('builds the line after a turn', async () => {
    const tokens = { input: 3100, output: 6400, cacheRead: 38_000, cacheWrite: 700 }
    expect(turnLine(134_000, tokens, 'session +2% (41→43%) · weekly +0.2% (17→17.2%)', 0.84, 0)).toBe(
      'Turn cost: ⏱ 2m 14s · 48.2k tokens (in 3.1k · out 6.4k · cache read 38.0k · cache write 700) · session +2% (41→43%) · weekly +0.2% (17→17.2%) · ≈$0.84',
    )
  })

  test('answers its command with no turns yet', async $ => {
    const ran = await $.command.run({ command: 'turn-cost', args: '' })
    expect(ran).toMatchObject({ text: 'No finished turns yet in this session.' })
  })
})

describe('limits line', () => {
  test('shows session and weekly, leaving out a missing reading', async () => {
    expect(limitsLine({ fiveHour: 41, weekly: 17 }, { fiveHour: 43, weekly: 17.2 })).toBe(
      'session +2% (41→43%) · weekly +0.2% (17→17.2%)',
    )
    expect(limitsLine({ weekly: 17 }, { weekly: 19 })).toBe('weekly +2% (17→19%)')
    expect(limitsLine({}, {})).toBe('limits: no reading (see the usage card)')
    expect(limitsLine({}, { fiveHour: 43 })).toBe('session 43%')
    // One shared reading at both ends: only the level, not a made-up change.
    expect(limitsLine({ fiveHour: 41, at: 5 }, { fiveHour: 41, weekly: 17, at: 5 })).toBe('session 41% · weekly 17%')
    expect(limitsLine({ fiveHour: 41, at: 5 }, { fiveHour: 43, at: 9 })).toBe('session +2% (41→43%)')
  })
})
