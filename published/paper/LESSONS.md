# PolyWatch paper trade: lessons draft

Day 8 of 31 (2026-12-24 to 2027-01-24). Updated 2026-12-31 22:40 UTC. Paper money only.

## Where it stands
- Equity $1144.79 from $1000.00 (+14.5%); cash $752.11, 9 open ($470.91 staked, marked $392.68).
- Realized $223.02 on 9 closed trade(s), 77.8% won; unrealized -$78.23; worst drawdown 5.5%.
- Brier score on settled trades: 0.051 (0.25 is a coin flip; lower is better).

## What the trades say
- Best watchlist so far: jensen (2 trades, $141.15).
- Worst watchlist so far: best-model (2 trades, -$43.80).
- 6 trades were cut when the estimate fell below the price ($253.05).
- 167 candidates were skipped as low confidence or unstable: the analysts often lack evidence; more news per market may help.

## Biggest losses, and the reasoning behind them
- Best Chinese AI Company end of December? · Xiaomi: NO at 13¢, PolyWatch 20%, lost, -$22.46. Thesis: "Xiaomi's price rose 17.5 points to 83%, which suggests a Xiaomi model now leads the Chinese models on the overall board. I trim a few points for the risk that a rival Chinese lab overtakes by the check."
- Which company has the best AI model on LiveBench (Coding) end of December? · OpenAI: NO at 18¢, PolyWatch 25%, lost, -$21.34. Thesis: "OpenAI's price jumped 26 points on the new GPT launches, and it leads the LiveBench coding market at 82%. I trim it slightly because Claude Opus 5.6 posted a strong 73% coding score, so Anthropic is a real contender."

## Refinements to consider
- None yet: keep the rules fixed until there are enough settled trades to judge them.

## Rule changes
- 2026-12-24: v1 rules set before the first trade
- 2026-12-29: freshOnly: trade only on current estimates (not stale, not invalidated by a 15+ pt price move, not pending review); owner approved 2026-12-29
- 2026-12-29: checkedOnly: skip estimates that fail the forecast validator (fresh, consistent, evidence, fits the market, risk stated); owner approved 2026-12-29
- 2026-12-29: officialSettle: settle only on Polymarket's own result; a proposed or disputed result waits; owner approved 2026-12-29
