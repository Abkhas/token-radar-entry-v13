// Token Radar v35 — the token-existence (odds) stage.
//
//   P(no token yet) = sigmoid(b0 + bT * ln TVL + bA * ln age + shift(category))
//
// Three coefficients and one lookup. Every category with at least four protocols in the snapshot
// gets a shift (ridge 1 shrinks the small ones toward zero); the shifts are centred on the
// category-weighted mean, so a shift of 0.000 means "the average category" and b0 is the intercept
// of that average category. Nothing is hidden: the page carries these numbers and recomputes all
// 198 ranked rows in the browser, then prints the sum it used with the values substituted.
//
// Evidence, 300 stratified 70/30 folds of all 758 protocols (10 folds per stream, 30 streams;
// the folds are lcg(seed*1000 + k*17 + 5), so they are deterministic, not independent seeds):
//   base  = ln TVL + ln age
//   full  = base + category shift                        (the only addition that ships)
//   placebo = the same design with the category labels shuffled  (it must lose, and does)
//   era   = six listing-date blocks, train older, score later    (the honest hard split)

import { auc, brier, dot, lcg, logistic, sig } from './stat.ts';
import { AGE_UNKNOWN, ageDays, asOfMs, type Proto, type Snap } from './spec.ts';

export const ODDS_L2 = 1;
export const ODDS_MIN_CAT_N = 4;
export const SEEDS = 30;
export const PER_SEED = 10;
export const SPLITS = SEEDS * PER_SEED;

const round = (x: number, d = 6): number => Number(x.toFixed(d));

/** Categories with at least four protocols, largest first, ties by name. */
export function categoryList(P: Proto[], minN = ODDS_MIN_CAT_N): string[] {
  const n = new Map<string, number>();
  for (const p of P) n.set(p.category, (n.get(p.category) ?? 0) + 1);
  return [...n.entries()]
    .filter(([, c]) => c >= minN)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([c]) => c);
}

/** Design row for the fit: [1, ln TVL, ln age, dummies...]; cats[0] is the reference. */
export function oddsRow(p: Proto, at: number, cats: string[]): number[] {
  const age = ageDays(p, at);
  const row = [1, Math.log(p.tvl_usd + 1), Math.log((age ?? AGE_UNKNOWN) + 1)];
  const ci = cats.indexOf(p.category);
  for (let c = 1; c < cats.length; c++) row.push(ci === c ? 1 : 0);
  return row;
}

export interface OddsFit {
  cats: string[];
  /** Shift per entry of cats, centred on the category-weighted mean. */
  shift: number[];
  b0: number;
  bT: number;
  bA: number;
}

/**
 * Fit and re-centre. The fitted dummy for the reference category is 0; after centring every
 * category carries its distance from the weighted-average category, and b0 moves by the same
 * amount, so the logit of every row is unchanged.
 */
export function fitOdds(rows: Proto[], at: number, cats: string[]): OddsFit {
  const X = rows.map((p) => oddsRow(p, at, cats));
  const y = rows.map((p) => (p.symbol !== null ? 1 : 0));
  const beta = logistic(X, y, ODDS_L2, 60);
  const dummy = cats.map((_, c) => (c === 0 ? 0 : beta[2 + c]));

  const w = new Map<string, number>();
  for (const p of rows) w.set(p.category, (w.get(p.category) ?? 0) + 1);
  let sum = 0, total = 0;
  cats.forEach((c, j) => { const n = w.get(c) ?? 0; sum += n * dummy[j]; total += n; });
  const mean = total ? sum / total : 0;

  return {
    cats,
    shift: dummy.map((d) => round(d - mean)),
    b0: round(beta[0] + mean),
    bT: round(beta[1]),
    bA: round(beta[2]),
  };
}

/** The substituted sum, exactly as the page prints it. */
export const logitOf = (f: OddsFit, p: Proto, at: number): number => {
  const age = ageDays(p, at);
  return f.b0 + f.bT * Math.log(p.tvl_usd + 1) + f.bA * Math.log((age ?? AGE_UNKNOWN) + 1)
    + (f.shift[f.cats.indexOf(p.category)] ?? 0);
};

export const oddsOf = (f: OddsFit, p: Proto, at: number): number => round(sig(logitOf(f, p, at)), 6);

/** Six equal listing-date blocks over the full snapshot; undated rows sort last. */
export function walkBlocks(s: Snap): number[] {
  const idx = s.protocols.map((_, i) => i);
  idx.sort((a, b) => {
    const la = s.protocols[a].listed_at ? Date.parse(s.protocols[a].listed_at) : Infinity;
    const lb = s.protocols[b].listed_at ? Date.parse(s.protocols[b].listed_at) : Infinity;
    if (la !== lb) return la - lb;
    return s.protocols[a].slug.localeCompare(s.protocols[b].slug);
  });
  const blk = new Array(s.protocols.length).fill(0);
  idx.forEach((r, k) => { blk[r] = Math.min(5, Math.floor((k * 6) / s.protocols.length)); });
  return blk;
}

export interface Fold { brier: number; auc: number; n: number }

export interface OddsStudy {
  base: Fold;
  full: Fold;
  delta: { mean: number; se: number; wins: number; n: number };
  placebo_cat: { brier: number; auc: number; d_brier: number; d_auc: number; wins: number };
  era: Fold;
  base_rate: number;
  cats: string[];
}

const mean = (a: number[]): number => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);

function shuffle<T>(a: T[], rnd: () => number): T[] {
  const out = [...a];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = out[i]; out[i] = out[j]; out[j] = t;
  }
  return out;
}

/** Stratified 70/30 split, preserving the token rate on both sides. */
function splitOf(y: number[], rnd: () => number): { tr: number[]; te: number[] } {
  const pos: number[] = [], neg: number[] = [];
  y.forEach((v, i) => (v ? pos : neg).push(i));
  const tr: number[] = [], te: number[] = [];
  for (const side of [pos, neg]) {
    const order = shuffle(side, rnd);
    const cut = Math.round(order.length * 0.7);
    tr.push(...order.slice(0, cut));
    te.push(...order.slice(cut));
  }
  return { tr, te };
}

export function oddsStudy(s: Snap): OddsStudy {
  const at = asOfMs(s);
  const P = s.protocols;
  const cats = categoryList(P);
  const y = P.map((p) => (p.symbol !== null ? 1 : 0));
  const baseX = P.map((p) => oddsRow(p, at, []));
  const fullX = P.map((p) => oddsRow(p, at, cats));

  const baseFolds: { brier: number; auc: number }[] = [];
  const fullFolds: { brier: number; auc: number }[] = [];
  const catFolds: { brier: number; auc: number }[] = [];
  const dPrior: number[] = [];

  for (let seed = 1; seed <= SEEDS; seed++) {
    for (let k = 0; k < PER_SEED; k++) {
      const rnd = lcg(seed * 1000 + k * 17 + 5);
      const { tr, te } = splitOf(y, rnd);
      const yTe = te.map((i) => y[i]);
      const fitOn = (X: number[][]): number[] => logistic(tr.map((i) => X[i]), tr.map((i) => y[i]), ODDS_L2);

      const b0 = fitOn(baseX);
      const p0 = te.map((i) => sig(dot(b0, baseX[i])));
      const bf = fitOn(fullX);
      const pf = te.map((i) => sig(dot(bf, fullX[i])));
      // The same design with the category labels shuffled: the prior destroyed, everything else equal.
      const perm = shuffle(P.map((_, i) => i), rnd);
      const shufX = P.map((p, i) => oddsRow({ ...p, category: P[perm[i]].category }, at, cats));
      const bs = fitOn(shufX);
      const ps = te.map((i) => sig(dot(bs, shufX[i])));

      const f0 = { brier: brier(p0, yTe), auc: auc(p0, yTe) };
      const ff = { brier: brier(pf, yTe), auc: auc(pf, yTe) };
      baseFolds.push(f0);
      fullFolds.push(ff);
      catFolds.push({ brier: brier(ps, yTe), auc: auc(ps, yTe) });
      dPrior.push(ff.brier - f0.brier);
    }
  }

  const dMean = mean(dPrior);
  const dSe = Math.sqrt(dPrior.reduce((s, v) => s + (v - dMean) ** 2, 0) / Math.max(dPrior.length - 1, 1) / dPrior.length);
  const wins = dPrior.filter((v) => v < 0).length;
  const catBrier = mean(catFolds.map((f) => f.brier));
  const catAuc = mean(catFolds.map((f) => f.auc));
  const fullBrier = mean(fullFolds.map((f) => f.brier));
  const fullAuc = mean(fullFolds.map((f) => f.auc));

  // The era check: six listing blocks, train on the older blocks, score the later ones.
  const blocks = walkBlocks(s);
  const eraP: number[] = [], eraY: number[] = [];
  for (let b = 2; b < 6; b++) {
    const tr = P.map((_, i) => i).filter((i) => blocks[i] < b);
    const te = P.map((_, i) => i).filter((i) => blocks[i] === b);
    if (tr.length < 60 || !te.length) continue;
    const beta = logistic(tr.map((i) => fullX[i]), tr.map((i) => y[i]), ODDS_L2);
    for (const i of te) { eraP.push(sig(dot(beta, fullX[i]))); eraY.push(y[i]); }
  }

  return {
    base: { brier: round(mean(baseFolds.map((f) => f.brier)), 4), auc: round(mean(baseFolds.map((f) => f.auc)), 4), n: SPLITS },
    full: { brier: round(fullBrier, 4), auc: round(fullAuc, 4), n: SPLITS },
    delta: { mean: round(dMean, 4), se: round(dSe, 4), wins, n: SPLITS },
    placebo_cat: {
      brier: round(catBrier, 4),
      auc: round(catAuc, 4),
      d_brier: round(catBrier - fullBrier, 4),
      d_auc: round(catAuc - fullAuc, 4),
      wins: catFolds.filter((f, i) => f.brier < (fullFolds[i]?.brier ?? 0)).length,
    },
    era: { brier: round(brier(eraP, eraY), 4), auc: round(auc(eraP, eraY), 4), n: eraP.length },
    base_rate: round(y.reduce((a, v) => a + v, 0) / y.length, 4),
    cats,
  };
}
