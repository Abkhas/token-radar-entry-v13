# Method — Token Radar v35

## The number we quote, and it is met

Held-out Brier **0.2221** on 300 unseen folds, against **0.2476** for quoting the base
rate at everyone — 10.3% better on data the fit never saw. The category shift earns its
place: −0.0171 ± 0.0002, winning **300 of 300** folds.

Everything below is recomputed from the sealed snapshot. No live market data, no calls
out of the process at read time.

## Data

`input/snapshot.json` is a DeFiLlama `/protocols` extract taken 2026-11-14 (758
protocols, 40-name watchlist, $50M TVL floor). `main.ts` checks it before it fits
anything. The run needs no network.

## The board

758 ledger rows = **198 ranked + 416 live-token + 144 set aside**. The 144 split into
42 exchange rows, 61 staked or wrapped receipts, 27 bridge-owned, and 14 duplicates of
something already listed; nothing is dropped without a stated reason.

* Ranked: no token, above the floor, and admissible — 40 watchlist, 20 off-list, 138 early.
* Live-token: has a live token; carried for its TVL, never ranked for a drop.
* 198 checks pass on every build (monotone ranks, tier counts, ledger sum, hash).

## Value line

`worth = exp(a + b·ln TVL)`, fitted on 87 dated-and-priced rows: **a = 8.9244,
b = 0.4087**. Huber loss, δ = 1.345, scale 1.4826 × median(|residual|), 30 IRLS steps,
ridge 1e-8. The fit values a protocol at a median **0.30×** its TVL.

Nothing else survived. Each candidate term was added to the line and scored on the unseen
third of 300 70/30 splits and on a six-block walk:

| term | log RMSE | walk miss | Δ walk | verdict |
|---|---|---|---|---|
| ln TVL | 1.9062 | 2.15 | — | kept |
| + category offset | 1.8905 | 2.25 | +0.10 | rejected |
| + 7-day growth | 1.9430 | 2.20 | +0.05 | rejected |
| + ln age | 1.9212 | 3.04 | +0.89 | rejected |
| + chain count | 1.9181 | 2.19 | +0.04 | rejected |
| + growth & age | 1.9658 | 2.73 | +0.58 | rejected |
| + placebo | 1.9096 | 3.11 | +0.96 | rejected |

The category offset is the interesting rejection: it improves in-sample log RMSE
(1.8905 vs 1.9062) and still loses 0.10 on the walk. That is why the category is priced
in the odds stage instead, where it is tested and kept. The rejected terms are not
absent from the entry — 7-day growth gates farm step 3, age sets the hold period, chain
count sets the gas line.

Held out: two-fold RMSE 1.9453 against an in-sample 1.8826; the six-block walk misses by
a factor of **2.15** at the median, 8.66 at the RMSE, 21.95 at p90.

## Odds

One sigmoid, browser-reproducible:

```
logit = b0 + bT·ln TVL + bA·ln age + shift(category)
```

b0 = −2.644752, bT = 0.068151, bA = 0.243796, 28 category shifts centred on zero, ridge
1, undated rows priced at 365 days. The fit is one row of arithmetic, so the page
recomputes every row from these constants and prints ✓/≠ against `board.json`.

| design | Brier | AUC | folds won |
|---|---|---|---|
| ln TVL + ln age | 0.2392 | 0.6373 | — |
| + category shift | **0.2221** | **0.7030** | 300/300 |
| + shuffled labels | 0.2406 | 0.6110 | 0/300 |
| era split (505 rows) | 0.2339 | 0.6506 | — |

Shuffling the labels destroys the gain, so it is the categories and not the extra
freedom. Era caveat, one line: trained on older listings and scored on later ones the
same prior returns AUC 0.6506 against 0.7030 on random splits, so it is a
cross-sectional summary, not a forecast.

## The figure

`implied = worth × odds`. Σ implied over the 198 ranked rows is $970,473,629. Value
takes TVL alone; the category enters only the second factor, so a reader can switch it
off and watch the ranking move (106 of 198 rows reorder, top 40 keep 36).

## Range

200 bootstrap draws over value (±1.88 log) and odds (±0.02) give every row a band:
median half-width ±47 ranks. Top-of-board rows stay inside the top 3; 38 of 40
watchlist names stay inside their own band. Neighbouring ranks are ties, not an order.

## Farm arithmetic

One $5,000 ticket, at most 4 positions, $5,000 reserve.

```
exposure = $5,000 × implied ÷ max(TVL, $50M)
gross    = exposure × drop share
carry    = $5,000 × 4.3% × hold ÷ 365
net      = gross − gas − carry
```

Hold is 60/45/30 days by listing age. Tiers: farm if net > carry, marginal if net > 0,
skip otherwise; strict when net > 1.5 × carry. At the printed 10% drop the 198 rows split
**30 farm / 54 marginal / 114 skip**, and **13** clear the strict bar.

Gas is the snapshot's own per-chain evidence; chains with no evidence row fall back to
$1.24. Exchanges are set aside, so their detail rows carry the flag "venue, not a launch"
and print no plan.

## Reproduce

```
MAKEFUN_OUTPUT_DIR=out node main.ts --input input/snapshot.json
```

Writes `board.json`, `data.js`, the dashboard, `screenshots/`, and `dossier.json`. Two
builds are byte-identical.
