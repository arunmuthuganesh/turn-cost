/** Token counts of a turn, the main loop's and its subagents' summed. */
export type Tokens = { input: number; output: number; cacheRead: number; cacheWrite: number }

/** The session's running totals over its finished turns. */
export type Totals = {
  turns: number
  tokens: Tokens
  usd: number
  limitPoints: number
  longestMs: number
}

declare module 'claude-code' {
  interface PluginState {
    'turn-cost': { totals: Totals; isQuiet: boolean }
  }
}
