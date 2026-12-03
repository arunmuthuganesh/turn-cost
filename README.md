# turn-cost

A Claude Code mod that writes one line after each turn with what the turn cost:
how long it took, its tokens (input, output, cache read, cache write), how much
of your 5-hour session and 7-day weekly limits it used, and its API-equivalent
cost.

```
Turn cost: ⏱ 42s · 48.2k tokens (in 1.2k · out 2.1k · cache read 41.0k · cache write 3.9k) · session +2% (41→43%) · weekly +0.4% (17→17.4%) · ≈$0.31
```

- Tokens used by subagents count toward the turn that started them.
- Limit shares come from the reply's own rate-limit reading. When there is none,
  the mod uses a recent reading from
  [usage-card](https://github.com/arunmuthuganesh/usage-card) if it is installed,
  or else reads the account's usage endpoint with the session's subscription login.

## Commands

- `/turn-cost`: totals for the session so far (turns, tokens, cache share,
  5-hour limit used, cost, longest turn).
- `/turn-cost off` / `/turn-cost on`: hide or show the line after each turn.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install turn-cost --marketplace arunmuthuganesh/turn-cost
```

Answer `y` to add the marketplace, then press Enter to pick the user scope.

From a shell:

```
claude plugin install turn-cost --marketplace arunmuthuganesh/turn-cost
```

In the desktop app, where `/plugin` does not run: click + next to the prompt
box, then Plugins, Add marketplace with `arunmuthuganesh/turn-cost`, then Add plugin.

## License

MIT
