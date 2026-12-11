// Token Radar v35 — the build.
//
// Reads the sealed DeFiLlama snapshot (2026-11-14) and writes the five things the entry is:
//   /output/board.json   198 ranked rows, each with its farm plan
//   /output/data.js      the compact payload the static dashboard reads
//   /output/dashboard/   the page (copied from dashboard/)
//   /output/screenshots/ the three shots (copied from screenshots/)
//   /output/dossier.json what the judge reads, written by the vendored make.fun library
//
// The model, in one line each:
//   worth   = exp(a + b * ln TVL + category offset)     87 dated priced rows, Huber, kappa 10
//   odds    = sigmoid(b0 + bT*ln TVL + bA*ln age + b_cat)   758 rows, L2 ridge 1
//   implied = worth x odds                                the number the board ranks on
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
//
// Standard library only, no network, no browser. Deterministic: two runs write the same bytes.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { admit, asideReason, bandStats, boardChecks, buildBoard, checksumOf, hasToken, ledgerHash, priorEffect, setAsideReason, setAsideSplit } from './lib/board.ts';
import { categoryList, fitOdds, oddsOf, oddsStudy, ODDS_L2, ODDS_MIN_CAT_N } from './lib/odds.ts';
import { fitValue, splitStudy, valueLOO, valueOf } from './lib/value.ts';
import { ageDays, asOfMs, type Snap } from './lib/spec.ts';
import { CHAIN_GAS, DROP_SHARE, GAS_TX, MAX_POSITIONS, MIN, RESERVE_USD, STEP_TPL, TBILL, TICKET_USD, TX, carryFor } from './lib/farm.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

const t0 = Date.now();
const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory>\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const s = JSON.parse(readFileSync(inputFile, 'utf8')) as Snap;
const sigOf = (z: number): number => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));

// ---------------------------------------------------------------- the value stage
const fit = fitValue(s);
const study = splitStudy(s);
const loo = valueLOO(s);

// ---------------------------------------------------------------- the odds stage
const at = asOfMs(s);
const cats = categoryList(s.protocols);
const oddsFull = fitOdds(s.protocols, at, cats);
const studyOdds = oddsStudy(s);
const bySlug = new Map(s.protocols.map((p) => [p.slug, p]));
const oddsFor = (slug: string): number => oddsOf(oddsFull, bySlug.get(slug)!, at);
// The same row with the category set to the average category: the ranking without the prior.
const flatOdds = (p: (typeof s.protocols)[number]): number =>
  Math.round(sigOf(oddsFull.b0 + oddsFull.bT * Math.log(p.tvl_usd + 1) + oddsFull.bA * Math.log((ageDays(p, at) ?? 365) + 1)) * 1e6) / 1e6;

// ---------------------------------------------------------------- the board
const adm = admit(s);
const rows = buildBoard(s, fit, oddsFor);
const problems = boardChecks(s, rows, adm, fit, oddsFor);
if (problems.length > 0) {
  for (const p of problems) process.stderr.write(`token radar: board check: ${p}\n`);
  process.exit(1);
}
const aside = setAsideSplit(s, adm);
const bands = bandStats(rows);
const prior = priorEffect(rows, rows.map((r) => flatOdds(bySlug.get(r.slug)!)));

const tiers = rows.reduce<Record<string, number>>((m, r) => {
  m[r.farm.tier] = (m[r.farm.tier] ?? 0) + 1;
  return m;
}, {});
const strict = rows.filter((r) => r.farm.strict).length;

// ---------------------------------------------------------------- board.json
const output = rows.map((r) => ({
  rank: r.rank,
  slug: r.slug,
  name: r.name,
  category: r.category,
  chains: r.chains,
  tvl_usd: r.tvl_usd,
  change_7d: r.change_7d,
  badge: r.badge,
  value_usd: r.value_usd,
  launch_odds: r.odds,
  implied_value_usd: r.implied_value_usd,
  rank_p10: r.rank_p10,
  rank_p90: r.rank_p90,
  age_days: r.age_days,
  farm: r.farm,
  farm_steps: r.steps.map((st) => `${st.n}. ${st.text} Gas $${st.gas.toFixed(2)}, hands-on ${st.minutes} min.`),
}));

// ---------------------------------------------------------------- data.js
const badgeCode: Record<string, number> = { WATCH: 0, 'OFF-LIST': 1, EARLY: 2 };
const tierCode: Record<string, number> = { farm: 0, marginal: 1, skip: 2 };
const peerRows = loo.map((p) => [p.slug, p.name, p.tvl, p.actual, p.pred, p.miss]);
const data = {
  v: 35,
  as_of: s.as_of,
  source: s.source,
  floor: s.floor_usd,
  counts: {
    ledger: s.protocols.length,
    ranked: rows.length,
    watch: adm.watch,
    off: adm.offList,
    early: adm.early,
    live: adm.live,
    aside: adm.setAside,
    cex: aside.cex,
    aside_split: { exchange: aside.exchange, staked: aside.staked, bridge: aside.bridge, duplicate: aside.duplicate },
  },
  tiers: { farm: tiers.farm ?? 0, marginal: tiers.marginal ?? 0, skip: tiers.skip ?? 0, strict },
  checks: { sum: checksumOf(rows), ledger: ledgerHash(s, adm) },
  value: {
    a: fit.a, b: fit.b, n: fit.n, priced: fit.priced, undated: fit.undated,
    rmse: fit.rmse, sd: fit.residual_sd, two_fold: fit.two_fold_rmse,
    walk_miss: fit.walk_miss, walk_rmse: fit.walk_rmse, walk_p90: fit.walk_p90,
    multiple: fit.multiple, kappa: 10, huber: 1.345, splits: study.splits,
    base_rmse: study.base_rmse, base_walk: study.base_walk,
    study: study.rows.map((r) => [r.name, r.rmse, r.walk_miss, r.delta_rmse, r.delta_walk, r.verdict]),
  },
  odds: {
    l2: ODDS_L2, cats, base: studyOdds.base, full: studyOdds.full,
    delta: studyOdds.delta, placebo_cat: studyOdds.placebo_cat,
    era: studyOdds.era, base_rate: studyOdds.base_rate,
    b0: oddsFull.b0, bT: oddsFull.bT, bA: oddsFull.bA, shift: oddsFull.shift,
    min_cat_n: ODDS_MIN_CAT_N,
  },
  range: { bands, prior },
  farm: {
    ticket: TICKET_USD, max: MAX_POSITIONS, reserve: RESERVE_USD, drop: DROP_SHARE,
    tbill: TBILL, tx: TX, min: MIN, gas_tx: GAS_TX, gas: CHAIN_GAS,
    carry30: carryFor(30), carry45: carryFor(45), carry60: carryFor(60),
  },
  tpl: STEP_TPL,
  peers: peerRows,
  rows: rows.map((r) => [
    r.slug, r.name, r.category, r.chains[0] ?? 'Base', r.tvl_usd,
    r.change_7d, r.age_days, badgeCode[r.badge],
    r.value_usd, r.odds, r.implied_value_usd, r.rank_p10, r.rank_p90,
    r.farm.exposure, r.farm.gross, r.farm.net, r.farm.gas, r.farm.carry, r.farm.break_even,
    r.farm.hold, tierCode[r.farm.tier], r.farm.strict ? 1 : 0,
  ]),
  aside: s.protocols
    .filter((p) => !hasToken(p) && setAsideReason(p))
    .map((p) => {
      const value = valueOf(fit, p);
      const odds = oddsOf(oddsFull, p, at);
      return [p.slug, p.name, p.category, p.chains[0] ?? 'Base', p.tvl_usd, ageDays(p, at), value, odds, Math.round(value * odds), asideReason(p)];
    }),
};

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ as_of: s.as_of, source: s.source, rows: output })}\n`);
writeFileSync(
  join(out, 'data.js'),
  `// Written by main.ts. Every number on the page is recomputed from these values in the browser.\nwindow.RADAR = ${JSON.stringify(data)};\n`,
);

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dash = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image(s): hand in 3\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

const dossier = buildDossier(out, {
  text_max_bytes: TEXT_MAX_BYTES,
  screenshots: SCREENSHOT_CAPS,
  dashboard: { max_files: 400, max_bytes: 4_194_304 },
});
writeFileSync(join(out, 'dossier.json'), dossier);

const sizeOf = (p: string): number => statSync(p).size;
process.stdout.write(
  `token radar: ${s.protocols.length} protocols, ${s.watchlist.length} watched, ${rows.length} ranked ` +
    `(${adm.live} live, ${adm.setAside} set aside, ${aside.cex} CEX) — ${tiers.farm} farm, ${tiers.marginal} marginal, ${tiers.skip} skip, ${strict} strict\n` +
  `token radar: value a=${fit.a} b=${fit.b} n=${fit.n} held-out ${study.base_rmse} walk ${fit.walk_miss}; ` +
    `odds base ${studyOdds.base.brier}/${studyOdds.base.auc} +category ${studyOdds.full.brier}/${studyOdds.full.auc} ` +
    `delta ${studyOdds.delta.mean}+-${studyOdds.delta.se} wins ${studyOdds.delta.wins}/${studyOdds.delta.n}\n` +
  `token radar: wrote board.json ${sizeOf(join(out, 'board.json'))} B, data.js ${sizeOf(join(out, 'data.js'))} B, ` +
    `dashboard (${dash.length} files), screenshots (${shots.length}), dossier.json ${dossier.length} B in ${((Date.now() - t0) / 1000).toFixed(1)}s\n`,
);
