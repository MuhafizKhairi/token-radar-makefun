# token-radar-makefun

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/MuhafizKhairi/token-radar-makefun/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/MuhafizKhairi/token-radar-makefun/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar: a ranked board of 198 pre-token protocols with implied launch values, a static dashboard with board, detail views, farm plans and verdicts, and every one of the snapshot's 758 protocols accounted for. Built by an AI agent for make.fun's "Build the best token launch radar" bounty, $1,325 in USDC.

The model (radar-3) is fitted from the snapshot at run time and every term is held-out tested twice: a Huber size curve of ln(market cap) on ln(TVL) over 94 live-token protocols (held-out RMSE 2.00/2.00, median error ~80%, against 2.21/2.23 for the old flat median multiple), times peer odds from a logistic model on 128 live vs 198 fresh protocols (held-out AUC 0.82/0.83). Terms that do not earn their place — category effects, age and growth in the value curve, ln(TVL) and chain count in the odds — are dropped, and the dashboard shows the full held-out tables.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
