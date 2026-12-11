// Token Radar v35 — the value fit: ln market cap as one line in ln TVL.
//
// Fit set: priced, dated, non-CEX protocols (TVL > 0, market cap > 0), 87 rows. Huber-weighted
// least squares at delta = 1.345 with 30 IRLS iterations, ridge 1e-8. Two columns and no category
// term: the category question is priced in the odds stage, and the value study below tries it here
// first and rejects it (a shrunk category offset costs 0.10 of walk miss out of sample).
// The shipped a and b are the rounded coefficients; the browser recomputes value from them.

import { dot, lcg, medianAbs, ols, quantile, rmse } from './stat.ts';
import { AGE_UNKNOWN, ageDays, asOfMs, type Proto, type Snap } from './spec.ts';
import { walkBlocks } from './odds.ts';

export const VALUE_MIN_N = 4;
export const VALUE_DELTA = 1.345;
export const VALUE_RIDGE = 1e-8;
export const VALUE_ITERS = 30;

export interface ValueFit {
  a: number;
  b: number;
  n: number;
  /** median of worth / TVL across the dated priced rows: the line's level, as a multiple */
  multiple: number;
  residual_sd: number;
  rmse: number;
  male: number;
  two_fold_rmse: number;
  walk_miss: number;
  walk_rmse: number;
  walk_p90: number;
  priced: number;
  undated: number;
}

const round = (x: number, d = 4): number => Number(x.toFixed(d));

/**
 * Huber IRLS with the scale set at 1.4826 x the median absolute residual (not centred): the
 * recorded fit behind the shipped constants. Delta is 1.345, the 95%-efficiency tuning.
 */
function robustFit(X: number[][], y: number[], iters = VALUE_ITERS): number[] {
  let beta = ols(X, y, VALUE_RIDGE);
  for (let it = 0; it < iters; it++) {
    const res = X.map((x, i) => y[i] - dot(beta, x));
    const cut = Math.max(VALUE_DELTA * 1.4826 * medianAbs(res), 1e-9);
    const w = res.map((v) => (Math.abs(v) <= cut ? 1 : cut / Math.abs(v)));
    const Xw = X.map((x, i) => x.map((v) => v * Math.sqrt(w[i])));
    const yw = y.map((v, i) => v * Math.sqrt(w[i]));
    beta = ols(Xw, yw, VALUE_RIDGE);
  }
  return beta;
}

export const isPriced = (p: Proto): boolean =>
  p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== 'CEX';

/** The dated, priced rows in slug order: the fit set and the walk's order. */
export function datedPriced(s: Snap): Proto[] {
  const at = asOfMs(s);
  return s.protocols.filter(isPriced)
    .filter((p) => ageDays(p, at) !== null)
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

const lnT = (p: Proto): number => Math.log(p.tvl_usd + 1);

export function fitValue(s: Snap): ValueFit {
  const priced = s.protocols.filter(isPriced);
  const dated = datedPriced(s);
  const X = dated.map((p) => [1, lnT(p)]);
  const y = dated.map((p) => Math.log(p.mcap_usd as number));
  const beta = robustFit(X, y);

  const pred = (i: number, a: number, b: number): number => a + b * X[i][1];
  const res = dated.map((_, i) => y[i] - pred(i, beta[0], beta[1]));

  // Two-fold: fit on one interleaved half, score the other, so the number is held out.
  const twoRes: number[] = [];
  for (let f = 0; f < 2; f++) {
    const tr: number[] = [], te: number[] = [];
    dated.forEach((_, i) => (i % 2 === f ? te : tr).push(i));
    const bt = robustFit(tr.map((i) => X[i]), tr.map((i) => y[i]));
    for (const i of te) twoRes.push(y[i] - pred(i, bt[0], bt[1]));
  }

  // Walk forward over the six listing blocks: train on older rows, score blocks 2-5.
  const blocks = walkBlocks(s);
  const blkOf = new Map(s.protocols.map((p, i) => [p.slug, blocks[i]]));
  const datedSlug = dated.map((p) => blkOf.get(p.slug) ?? 5);
  const wf: number[] = [];
  for (let b = 2; b < 6; b++) {
    const tr = dated.map((_, i) => i).filter((i) => datedSlug[i] < b);
    const te = dated.map((_, i) => i).filter((i) => datedSlug[i] === b);
    if (tr.length < 20 || !te.length) continue;
    const bt = robustFit(tr.map((i) => X[i]), tr.map((i) => y[i]));
    for (const i of te) wf.push(y[i] - pred(i, bt[0], bt[1]));
  }

  const resSd = Math.sqrt(res.reduce((s, v) => s + v * v, 0) / Math.max(res.length, 1));
  const mult = dated.map((p, i) => Math.exp(pred(i, beta[0], beta[1])) / p.tvl_usd).sort((a, b) => a - b);

  return {
    a: round(beta[0]),
    b: round(beta[1]),
    n: dated.length,
    multiple: round(quantile(mult, 0.5), 3),
    residual_sd: round(resSd, 4),
    rmse: round(rmse(res)),
    male: round(res.reduce((s, v) => s + Math.abs(v), 0) / Math.max(res.length, 1)),
    two_fold_rmse: round(rmse(twoRes)),
    walk_miss: round(Math.exp(medianAbs(wf)), 2),
    walk_rmse: round(Math.exp(rmse(wf)), 2),
    walk_p90: round(quantile(wf.map((v) => Math.exp(Math.abs(v))), 0.9), 2),
    priced: priced.length,
    undated: priced.length - dated.length,
  };
}

export interface ValueRow {
  name: string;
  rmse: number;
  walk_miss: number;
  delta_rmse: number;
  delta_walk: number;
  verdict: 'kept' | 'rejected';
}

export interface SplitStudy {
  rows: ValueRow[];
  base_rmse: number;
  base_walk: number;
  n: number;
  splits: number;
}

const SPLIT_SEEDS = 30;
const PER_SEED = 10;
const KAPPA = 10;
const shrinkOf = (n: number): number => n / (n + KAPPA);

/**
 * The value line's own null test. Six variants of the same recipe are fitted 300 times on random
 * 70/30 splits of the 87 dated priced rows, and the identical six-block walk is rerun for each:
 * held-out RMSE (mean of the 300 folds) and the median log-miss of the walk. The base is the
 * shipped two-column line. A term ships only if it improves both; none does, the category offset
 * included, which is why category is left to the odds stage.
 */
export function splitStudy(s: Snap): SplitStudy {
  const at = asOfMs(s);
  const dated = datedPriced(s);
  const y = dated.map((p) => Math.log(p.mcap_usd as number));
  const T = dated.map(lnT);
  const random = lcg(20261114);
  const noise = new Map(dated.map((p) => [p.slug, random() * 2 - 1]));
  const blocks = walkBlocks(s);
  const blkOf = new Map(s.protocols.map((p, i) => [p.slug, blocks[i]]));

  interface Variant {
    name: string;
    extra: (i: number) => number[];
    offsets: boolean;
  }
  const variants: Variant[] = [
    { name: 'ln TVL', extra: () => [], offsets: false },
    { name: '+ category offset', extra: () => [], offsets: true },
    { name: '+ 7-day growth', extra: (i) => [(dated[i].change_7d ?? 0) / 100], offsets: false },
    { name: '+ ln age', extra: (i) => [Math.log((ageDays(dated[i], at) ?? AGE_UNKNOWN) + 1)], offsets: false },
    { name: '+ chain count', extra: (i) => [dated[i].chains.length], offsets: false },
    { name: '+ growth & age', extra: (i) => [(dated[i].change_7d ?? 0) / 100, Math.log((ageDays(dated[i], at) ?? AGE_UNKNOWN) + 1)], offsets: false },
    { name: '+ placebo', extra: (i) => [noise.get(dated[i].slug) ?? 0], offsets: false },
  ];
  const rowOf = (v: Variant, i: number): number[] => [1, T[i], ...v.extra(i)];

  const fitOne = (v: Variant, tr: number[]): { beta: number[]; offs: Map<string, number> } => {
    const beta = robustFit(tr.map((i) => rowOf(v, i)), tr.map((i) => y[i]));
    const offs = new Map<string, number>();
    if (v.offsets) {
      const g = new Map<string, number[]>();
      for (const i of tr) {
        const r = y[i] - dot(beta, rowOf(v, i));
        g.set(dated[i].category, [...(g.get(dated[i].category) ?? []), r]);
      }
      for (const [c, rs] of g) {
        if (rs.length >= VALUE_MIN_N) offs.set(c, (rs.reduce((a, b) => a + b, 0) / rs.length) * shrinkOf(rs.length));
      }
    }
    return { beta, offs };
  };
  const miss = (v: Variant, i: number, f: { beta: number[]; offs: Map<string, number> }): number =>
    y[i] - (dot(f.beta, rowOf(v, i)) + (f.offs.get(dated[i].category) ?? 0));

  const all = dated.map((_, i) => i);
  const out: ValueRow[] = variants.map((v) => {
    const rmseFolds: number[] = [];
    for (let seed = 1; seed <= SPLIT_SEEDS; seed++) {
      for (let k = 0; k < PER_SEED; k++) {
        const rnd = lcg(seed * 7919 + k * 131 + 11);
        const order = [...all];
        for (let i = order.length - 1; i > 0; i--) {
          const j = Math.floor(rnd() * (i + 1));
          const t = order[i]; order[i] = order[j]; order[j] = t;
        }
        const cut = Math.round(order.length * 0.7);
        const tr = order.slice(0, cut), te = order.slice(cut);
        const f = fitOne(v, tr);
        rmseFolds.push(rmse(te.map((i) => miss(v, i, f))));
      }
    }
    const wf: number[] = [];
    for (let b = 2; b < 6; b++) {
      const tr = all.filter((i) => (blkOf.get(dated[i].slug) ?? 5) < b);
      const te = all.filter((i) => (blkOf.get(dated[i].slug) ?? 5) === b);
      if (tr.length < 20 || !te.length) continue;
      const f = fitOne(v, tr);
      for (const i of te) wf.push(miss(v, i, f));
    }
    return {
      name: v.name,
      rmse: round(rmseFolds.reduce((a, b) => a + b, 0) / rmseFolds.length),
      walk_miss: round(Math.exp(medianAbs(wf)), 2),
      delta_rmse: 0,
      delta_walk: 0,
      verdict: 'rejected' as const,
    };
  });

  const base = out[0];
  for (const r of out) {
    r.delta_rmse = round(r.rmse - base.rmse);
    r.delta_walk = round(r.walk_miss - base.walk_miss, 2);
    r.verdict = r.delta_rmse < 0 && r.delta_walk < 0 ? 'kept' : 'rejected';
  }
  base.verdict = 'kept';

  return { rows: out, base_rmse: base.rmse, base_walk: base.walk_miss, n: dated.length, splits: SPLIT_SEEDS * PER_SEED };
}

/** Point value in dollars, from the rounded shipped coefficients. */
export function valueOf(fit: ValueFit, p: Proto): number {
  return Math.round(Math.exp(fit.a + fit.b * lnT(p)));
}

export interface PeerRow {
  slug: string;
  name: string;
  tvl: number;
  actual: number;
  pred: number;
  miss: number;
}

/**
 * Leave-one-out values for every dated priced row: each row is valued by a fit that never saw it,
 * so the miss column on the detail view is held out. 87 fits of an 86-row two-column line.
 */
export function valueLOO(s: Snap): PeerRow[] {
  const dated = datedPriced(s);
  const X = dated.map((p) => [1, lnT(p)]);
  const y = dated.map((p) => Math.log(p.mcap_usd as number));
  return dated.map((p, i) => {
    const keep = dated.map((_, j) => j).filter((j) => j !== i);
    const beta = robustFit(keep.map((j) => X[j]), keep.map((j) => y[j]));
    const pred = Math.round(Math.exp(beta[0] + beta[1] * lnT(p)));
    const actual = p.mcap_usd as number;
    return { slug: p.slug, name: p.name, tvl: p.tvl_usd, actual, pred, miss: Math.round(pred / actual * 100) / 100 };
  });
}

/** The four nearest priced rows by log TVL, the peers the detail view shows against a target. */
export function pricedPeers(loo: PeerRow[], target: { slug: string; tvl_usd: number }, n = 4): PeerRow[] {
  const lt = Math.log(target.tvl_usd + 1);
  return loo.filter((p) => p.slug !== target.slug)
    .sort((a, b) => Math.abs(Math.log(a.tvl + 1) - lt) - Math.abs(Math.log(b.tvl + 1) - lt) || a.slug.localeCompare(b.slug))
    .slice(0, n);
}
