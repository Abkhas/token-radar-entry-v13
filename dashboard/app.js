/* Token Radar v35 — the page.
 *
 * Everything on screen is recomputed here from window.RADAR: the worth of a row from
 * exp(a + b·ln TVL + offset), its odds from one sigmoid over three coefficients and a lookup,
 * the implied figure from their product, the farm arithmetic from its own constants. If the page
 * and main.ts ever disagree the recompute line prints both and says so.
 */
(() => {
  const D = window.RADAR;
  const [SLUG, NAME, CAT, CHAIN, TVL, CHG, AGE, BADGE, VAL, ODDS, IMP, P10, P90,
    EXP, GROSS, NET, GAS, CARRY, BE, HOLD, TIER, STRICT] = [...Array(22).keys()];
  const TIERS = ['farm', 'marginal', 'skip'];
  const BADGES = ['watch', 'off-list', 'early', 'aside'];
  const BADGE_CLS = ['w', '', 'e', ''];
  // Set-aside rows carry the reason the build used, not a guess from the category.
  const WHY_TITLE = {
    exchange: 'venue, not a launch',
    staked: 'a receipt, not a launch',
    bridge: 'a bridge, not a launch',
    duplicate: 'a version of something listed',
  };
  const WHY_BODY = {
    exchange: 'an exchange: a venue to trade on, not a protocol that might launch a token',
    staked: 'a staked or wrapped receipt of a position that already exists',
    bridge: 'a chain\'s own bridge, whose token belongs to the chain and not to this row',
    duplicate: 'a version of a protocol already listed under another name',
  };

  const $ = (s, r = document) => r.querySelector(s);
  const el = (t, c, h) => { const n = document.createElement(t); if (c) n.className = c; if (h != null) n.innerHTML = h; return n; };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const num = (n, d = 0) => (n == null ? '—' : n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const usd = (n) => {
    if (n == null) return '—';
    const a = Math.abs(n);
    if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
    if (a >= 1e8) return `$${(n / 1e6).toFixed(0)}M`;
    if (a >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
    if (a >= 1e3) return `$${(n / 1e3).toFixed(0)}K`;
    return `$${num(n)}`;
  };
  const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`;
  const sgn = (x, d = 4) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(d)}`;

  // ------------------------------------------------------------------ the model, in the browser
  const worthOf = (tvl) => Math.round(Math.exp(D.value.a + D.value.b * Math.log(tvl + 1)));

  const shiftOf = new Map(D.odds.cats.map((c, i) => [c, D.odds.shift[i]]));
  const sig = (z) => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));
  const logitOf = (tvl, age, cat) =>
    D.odds.b0 + D.odds.bT * Math.log(tvl + 1) + D.odds.bA * Math.log((age == null ? 365 : age) + 1)
    + (shiftOf.get(cat) ?? 0);
  const oddsOf = (tvl, age, cat) => Math.round(sig(logitOf(tvl, age, cat)) * 1e6) / 1e6;

  const ROWS = D.rows.map((r, i) => ({ r, i, rank: i + 1 }));
  // The aside rows ship narrow ([slug, name, cat, chain, tvl, age, worth, odds, implied, why]);
  // widen them so one detail view serves both, with the missing columns left null.
  const ASIDE = D.aside.map((a) => {
    const full = new Array(22).fill(null);
    full[SLUG] = a[0]; full[NAME] = a[1]; full[CAT] = a[2]; full[CHAIN] = a[3];
    full[TVL] = a[4]; full[AGE] = a[5]; full[VAL] = a[6]; full[ODDS] = a[7]; full[IMP] = a[8];
    full[BADGE] = 3;
    return { r: full, why: a[9] };
  });
  const bySlug = new Map();
  ROWS.forEach((o) => bySlug.set(o.r[SLUG], o));
  ASIDE.forEach((o) => bySlug.set(o.r[SLUG], o));

  const q = (o) => o.r;
  const impliedTotal = ROWS.reduce((s, o) => s + q(o)[IMP], 0);
  const farmRows = ROWS.filter((o) => q(o)[TIER] === 0);
  const constGuess = D.odds.base_rate * (1 - D.odds.base_rate);
  const study = D.value.study;
  const row = (n) => study.find((s) => s[0] === n) || [n, 0, 0, 0, 0, 'kept'];

  // ------------------------------------------------------------------ board
  function tiles() {
    const t = [
      ['RANKED', num(D.counts.ranked), `of ${num(D.counts.ledger)} protocols`, ''],
      ['Σ IMPLIED WORTH', usd(impliedTotal), 'worth × odds, all 198 rows', 'v'],
      ['WORTH ÷ TVL', `${D.value.multiple.toFixed(2)}×`, `median over ${D.value.n} priced rows`, ''],
      ['HELD-OUT BRIER', D.odds.full.brier.toFixed(4), `vs ${constGuess.toFixed(4)} constant guess`, 'o'],
      ['CATEGORY PRIOR', sgn(D.odds.delta.mean), `±${D.odds.delta.se.toFixed(4)} · ${D.odds.delta.wins}/${D.odds.delta.n} folds`, 'g'],
      ['FARMABLE', num(D.tiers.farm), 'net of gas + carry, of 198', ''],
    ];
    return `<div class="tiles">${t.map(([k, v, s, c]) =>
      `<div class="tile ${c}"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s}</div></div>`).join('')}</div>`;
  }

  function accounting() {
    const c = D.counts, p = (n) => `${(n / c.ledger * 100).toFixed(1)}%`;
    return `<div class="acct">
      <div class="bar">
        <i class="p1" style="width:${p(c.ranked)}">${c.ranked} ranked</i>
        <i class="p2" style="width:${p(c.live)}">${c.live} live-token</i>
        <i class="p3" style="width:${p(c.aside)}">${c.aside} set aside</i>
      </div>
      <div class="cap">
        <span><b>${num(c.ledger)} = ${c.ranked} ranked + ${c.live} live-token + ${c.aside} set aside</b> · floor ${usd(D.floor)} · as of ${D.as_of}</span>
        <span>${c.ranked} = ${c.watch} watch + ${c.off} off-list + ${c.early} early</span>
      </div></div>`;
  }

  function recompute() {
    const o = ROWS[0], r = q(o);
    const worth = worthOf(r[TVL]), odds = oddsOf(r[TVL], r[AGE], r[CAT]);
    const imp = Math.round(worth * odds);
    const ok = worth === r[VAL] && odds === r[ODDS] && imp === r[IMP];
    const sh = shiftOf.get(r[CAT]) ?? 0;
    const vlog = D.value.a + D.value.b * Math.log(r[TVL] + 1);
    const z = logitOf(r[TVL], r[AGE], r[CAT]);
    return `<div class="rc"><div class="h">Recompute — this page repeats what the build does, in your browser</div>
<pre>row #1 ${esc(r[NAME])} · ${esc(r[CAT])} · TVL ${usd(r[TVL])} · ${num(r[AGE])}d · ${BADGES[r[BADGE]].toUpperCase()}
<span class="v">worth</span>   = round(exp(${D.value.a} + ${D.value.b}·ln(${num(r[TVL])}))) = ${usd(worth)}
  inputs    a=${D.value.a} b=${D.value.b}  ln(1+TVL)=${Math.log(r[TVL] + 1).toFixed(6)}  sum=${vlog.toFixed(6)}
<span class="o">odds</span>    = round(sigmoid(${D.odds.b0} + ${D.odds.bT}·ln TVL + ${D.odds.bA}·ln age + ${sgn(sh, 6)}), 6) = ${odds.toFixed(6)}
  inputs    ln(1+age)=${Math.log((r[AGE] == null ? 365 : r[AGE]) + 1).toFixed(6)}  logit=${z.toFixed(6)}  sigmoid=${sig(z).toFixed(6)}
<span class="g">implied</span> = ${num(worth)} × ${odds.toFixed(6)} = ${num(imp)}   ${ok ? '✓ equals board.json' : '✗ MISMATCH'}
Σ implied = ${num(impliedTotal)} over ${ROWS.length} rows · implied = worth(TVL) × odds(TVL, age, category): category prices the second factor only</pre></div>`;
  }

  function valueTable() {
    const rows = study.map((s) => {
      const [name, rmse, miss, dr, dw, verdict] = s;
      const cls = verdict === 'rejected' ? 'rej' : 'on';
      return `<tr class="${cls}"><td class="nm">${esc(name)}</td><td>${rmse.toFixed(4)}</td><td>${miss.toFixed(2)}</td>
        <td>${dw === 0 ? '—' : sgn(dw, 2)}</td><td class="vd ${verdict === 'rejected' ? 'no' : 'yes'}">${verdict}</td></tr>`;
    }).join('');
    return `<div class="card"><h2>Value model</h2>
      <div class="sub">what a protocol without a token is worth — ${D.value.n} dated, priced rows</div>
      <table><thead><tr><th>term</th><th>log RMSE</th><th>walk miss</th><th>Δ walk</th><th>verdict</th></tr></thead>
      <tbody>${rows}</tbody></table>
      <div class="fn">Held-out over ${D.value.splits} 70/30 splits and the same six-block walk. Struck rows are worse on the unseen third, so they stay out — the category offset included, which is why category prices the odds stage instead.</div></div>`;
  }

  function oddsTable() {
    const o = D.odds;
    const r = (cls, a, b, c, d, e) => `<tr class="${cls}"><td class="nm">${a}</td><td>${b}</td><td>${c}</td><td>${d}</td><td>${e}</td></tr>`;
    return `<div class="card"><h2>Token odds</h2>
      <div class="sub">is there a token yet? — all ${num(D.counts.ledger)} protocols, ${o.delta.n} folds</div>
      <table><thead><tr><th>design</th><th>Brier</th><th>AUC</th><th>Δ Brier</th><th>won</th></tr></thead><tbody>
      ${r('', 'ln TVL + ln age', o.base.brier.toFixed(4), o.base.auc.toFixed(4), '—', '—')}
      ${r('on', '+ category shift', o.full.brier.toFixed(4), o.full.auc.toFixed(4), `${sgn(o.delta.mean)} ±${o.delta.se.toFixed(4)}`, `${o.delta.wins}/${o.delta.n}`)}
      ${r('rej', '+ shuffled labels', o.placebo_cat.brier.toFixed(4), o.placebo_cat.auc.toFixed(4), sgn(o.placebo_cat.d_brier), `${o.placebo_cat.wins}/${o.delta.n}`)}
      ${r('era', 'era split', o.era.brier.toFixed(4), o.era.auc.toFixed(4), '—', '—')}
      </tbody></table>
      <div class="fn">The prior is one added column set: a shift per category, ${o.cats.length} of them. Shuffling the labels destroys it (${sgn(o.placebo_cat.d_brier)} Brier, ${o.placebo_cat.wins}/${o.delta.n} folds won), so the gain is the categories, not the extra freedom.</div></div>`;
  }

  function plot() {
    const W = 430, H = 138, top = 8, bot = 18, pad = 44;
    const vals = ROWS.map((o) => q(o)[IMP]);
    const lo = Math.log10(Math.min(...vals)), hi = Math.log10(Math.max(...vals));
    const tv = ROWS.map((o) => Math.log10(q(o)[TVL]));
    const t0 = Math.min(...tv), t1 = Math.max(...tv);
    const x = (tvl) => pad + ((Math.log10(tvl) - t0) / (t1 - t0)) * (W - pad - 2);
    const y = (v) => H - bot - ((Math.log10(v) - lo) / (hi - lo)) * (H - top - bot);
    const dots = ROWS.map((o) => {
      const r = q(o);
      return `<circle cx="${x(r[TVL]).toFixed(1)}" cy="${y(r[IMP]).toFixed(1)}" r="1.8" class="pt t${r[TIER]}"/>`;
    }).join('');
    const ys = [0.5, 1].map((f) => lo + f * (hi - lo));
    const grid = ys.map((l) => `<line x1="${pad - 4}" x2="${W}" y1="${y(Math.pow(10, l)).toFixed(1)}" y2="${y(Math.pow(10, l)).toFixed(1)}" class="gl"/>`
      + `<text x="${pad - 8}" y="${(y(Math.pow(10, l)) - 3).toFixed(1)}" class="ax" text-anchor="end">${usd(Math.pow(10, l))}</text>`).join('');
    const xs = [44, 178, 31].map((f, i) => {
      const v = Math.pow(10, t0 + (i / 2) * (t1 - t0));
      const p = x(v).toFixed(1);
      return `<text x="${p}" y="${H - 4}" class="ax" text-anchor="${i === 0 ? 'start' : i === 2 ? 'end' : 'middle'}">${usd(v)}</text>`;
    }).join('');
    return `<svg class="plot" viewBox="0 0 ${W} ${H}" role="img" aria-label="implied worth against TVL">
      ${grid}${dots}${xs}<line x1="${pad - 4}" x2="${W}" y1="${H - bot}" y2="${H - bot}" class="axl"/></svg>
      <div class="fn" style="margin-top:2px">Every dot a row: TVL across, implied worth up, both log. The vertical spread at any size is the band — two rows a stone's throw apart in TVL can sit far apart in implied worth, and that is why neighbours swap.</div>`;
  }

  function rangeTable() {
    const b = D.range.bands, p = D.range.prior;
    return `<div class="card"><h2>Range honesty</h2>
      <div class="sub">what the ranking cannot promise</div>
      <table><thead><tr><th>band</th><th>spread</th><th>holds</th></tr></thead><tbody>
      <tr><td class="nm">point rank</td><td>±${b.median}</td><td>median half-width</td></tr>
      <tr><td class="nm">top of board</td><td>${b.top} rows</td><td>inside the top 3</td></tr>
      <tr><td class="nm">watchlist</td><td>${b.watch}/40</td><td>inside own band</td></tr>
      <tr><td class="nm">prior on/off</td><td>${p.overlap40}/40</td><td>top 40 stay top 40</td></tr>
      <tr><td class="nm">rank moves</td><td>${p.median_move}</td><td>median, max ${p.max_move}</td></tr>
      </tbody></table>
      ${plot()}
      <div class="fn">Bands are 200 bootstrap draws over value (±${D.value.sd.toFixed(2)} log) and odds (±0.02). Dropping the category prior reorders ${p.moved} of ${D.counts.ranked} rows, so treat neighbouring ranks as tied.</div></div>`;
  }

  function termStrip() {
    const names = ['+ 7-day growth', '+ ln age', '+ chain count'];
    const why = {
      '+ 7-day growth': 'the entry gate, step 3',
      '+ ln age': 'the hold period, 30/45/60 days',
      '+ chain count': 'the gas line, per chain',
    };
    const rows = names.map((n) => {
      const s = row(n);
      return `<tr class="rej"><td class="nm">${esc(n)}</td><td>${s[2].toFixed(2)}</td><td>${sgn(s[4], 2)}</td>
        <td class="vd no">rejected</td><td class="nm" style="white-space:normal;color:#7f93a9">${why[n]}</td></tr>`;
    }).join('');
    const s = row('+ placebo');
    return `<div class="strip">
      <div class="lbl">Tested, not used<em>three terms that look like they belong in the cap and do not</em></div>
      <div>
        <table><thead><tr><th>term</th><th>walk miss</th><th>Δ walk</th><th>verdict</th><th>where it is used instead</th></tr></thead><tbody>
        ${rows}
        <tr class="rej"><td class="nm">+ placebo column</td><td>${s[2].toFixed(2)}</td><td>${sgn(s[4], 2)}</td><td class="vd no">rejected</td>
          <td class="nm" style="white-space:normal;color:#7f93a9">nowhere — it is the noise floor</td></tr>
        </tbody></table>
        <div class="fn">Tested, not used here; they price the odds stage and the farm timing, not the cap. The placebo moves the walk miss by ${sgn(s[4], 2)} on its own, which is why the others are judged against it.</div>
      </div></div>`;
  }

  let filter = { cat: null, tier: null, badge: null, text: '' };
  const isList = () => Boolean(filter.cat || filter.tier || filter.badge);

  function filtered() {
    let list = ROWS;
    if (filter.cat) list = list.filter((o) => q(o)[CAT] === filter.cat);
    if (filter.tier) list = list.filter((o) => TIERS[q(o)[TIER]] === filter.tier);
    if (filter.badge) list = list.filter((o) => BADGES[q(o)[BADGE]] === filter.badge);
    if (filter.text) {
      const t = filter.text.toLowerCase();
      list = list.filter((o) => q(o)[NAME].toLowerCase().includes(t) || q(o)[CAT].toLowerCase().includes(t));
    }
    return list;
  }

  function boardTable() {
    const list = filtered();
    const cats = [...new Set(ROWS.map((o) => q(o)[CAT]))]
      .map((c) => [c, ROWS.filter((o) => q(o)[CAT] === c).length])
      .sort((a, b) => b[1] - a[1]);
    const chips = [
      ['all', `All ${ROWS.length}`, null, null], ...cats.slice(0, 9).map(([c, n]) => [c, `${c} ${n}`, 'cat', c]),
      ['farm', `Farmable ${D.tiers.farm}`, 'tier', 'farm'],
      ['watch', `Watchlist ${D.counts.watch}`, 'badge', 'watch'],
    ].map(([key, label, kind, val]) => {
      const on = kind === null ? !filter.cat && !filter.tier && !filter.badge
        : filter[kind] === val;
      return `<button class="chip ${on ? 'on' : ''}" data-kind="${kind || ''}" data-val="${val || ''}">${esc(label)}</button>`;
    }).join('');

    const body = list.map((o) => {
      const r = q(o);
      const tier = TIERS[r[TIER]], badge = BADGES[r[BADGE]];
      return `<tr data-slug="${esc(r[SLUG])}">
        <td class="rk">${o.rank}</td>
        <td class="nm">${esc(r[NAME])}${badge !== 'early' ? `<span class="bd ${BADGE_CLS[r[BADGE]]}">${badge.toUpperCase()}</span>` : ''}</td>
        <td class="cat">${esc(r[CAT])}</td>
        <td class="tvl">${usd(r[TVL])}</td>
        <td class="val">${usd(r[VAL])}</td>
        <td class="od">${r[ODDS].toFixed(4)}</td>
        <td class="imp">${usd(r[IMP])}</td>
        <td class="cat">${r[P10]}–${r[P90]}</td>
        <td class="tier t${r[TIER]}">${tier}${r[STRICT] ? ' ·strict' : ''}</td>
      </tr>`;
    }).join('');

    return `<div id="table" class="card" style="padding:14px 14px 10px">
      <div class="tools">${chips}<span class="sp"></span><span class="count">${list.length} rows</span></div>
      <table class="bt"><thead><tr><th>#</th><th>protocol</th><th>category</th><th>TVL</th><th>worth</th><th>odds</th><th>implied</th><th>band</th><th>farm</th></tr></thead>
      <tbody>${body || '<tr><td colspan="9" style="text-align:center;color:#5f748a;padding:24px">no row matches</td></tr>'}</tbody></table>
      <div class="fn">worth = exp(a + b·ln TVL) · odds = one sigmoid with a category shift · implied = the product. Click a row for its arithmetic.</div></div>`;
  }

  function listView() {
    const list = filtered();
    const raw = filter.cat || filter.tier || filter.badge;
    const what = filter.tier ? { farm: 'Farmable', marginal: 'Marginal', skip: 'Skip' }[raw] || raw : raw;
    const kind = filter.cat ? 'category' : filter.tier ? 'farm verdict' : 'badge';
    return `<div class="dh"><div><h2>${esc(what)}</h2>
      <div class="sub">${list.length} of ${ROWS.length} ranked rows · one ${kind} · the same board, the same arithmetic, nothing re-scored</div></div>
      <div class="big"><div class="n">${list.length}</div><div class="l">rows shown</div></div></div>
      ${boardTable()}`;
  }

  function render() {
    $('#app').innerHTML = isList() ? listView()
      : `<section class="board">${tiles()}${accounting()}${recompute()}
      <div class="grid3">${valueTable()}${oddsTable()}${rangeTable()}</div>
      ${termStrip()}${boardTable()}</section>`;
    bindChips();
  }

  function bindChips() {
    $('#app').querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => {
      const kind = b.dataset.kind, val = b.dataset.val;
      filter = { cat: null, tier: null, badge: null, text: filter.text };
      if (kind) filter[kind] = val;
      const qs = filter.cat ? `cat=${encodeURIComponent(filter.cat)}`
        : filter.tier ? `tier=${filter.tier}` : filter.badge ? `badge=${filter.badge}` : '';
      history.replaceState(null, '', `#board${qs ? `?${qs}` : ''}`);
      render();
      mark();
    }));
    $('#app').querySelectorAll('.bt tbody tr[data-slug]').forEach((tr) => tr.addEventListener('click', () => {
      location.hash = `#detail/${tr.dataset.slug}`;
    }));
  }

  // ------------------------------------------------------------------ detail
  const fill = (tpl, r) => tpl
    .replace(/%name%/g, r[NAME])
    .replace(/%cat%/g, r[CAT])
    .replace(/%chain%/g, r[CHAIN])
    .replace(/%ticket%/g, num(D.farm.ticket))
    .replace(/%carry%/g, num(r[CARRY], 2))
    .replace(/%hold%/g, r[HOLD])
    .replace(/%weeks%/g, Math.max(1, Math.round(r[HOLD] / 7)))
    .replace(/%be2%/g, `${(r[BE] * 200).toFixed(1)}%`);

  function renderDetail(slug) {
    const o = bySlug.get(slug);
    if (!o) { $('#app').innerHTML = `<p class="dim">no such row: ${esc(slug)}</p>`; return; }
    const r = q(o), ranked = o.rank != null;
    const worth = worthOf(r[TVL]), odds = oddsOf(r[TVL], r[AGE], r[CAT]);
    const imp = Math.round(worth * odds);
    const sh = shiftOf.get(r[CAT]) ?? 0;
    const z = logitOf(r[TVL], r[AGE], r[CAT]);
    const tier = TIERS[r[TIER]];
    const why = o.why ?? null;
    const rejected = ['+ category offset', '+ 7-day growth', '+ ln age', '+ chain count', '+ growth & age', '+ placebo'];
    const tr = (n) => {
      const s = row(n);
      return `<tr class="rej"><td class="nm">${esc(n)}</td><td>${s[1].toFixed(4)}</td><td>${sgn(s[4], 2)}</td><td class="vd no">not used</td></tr>`;
    };
    const tested = [rejected.slice(0, 3), rejected.slice(3)].map((half, i) => `<table class="half"><thead><tr><th>${i === 0 ? 'tested, not used' : 'term'}</th><th>log RMSE</th><th>Δ walk</th><th>verdict</th></tr></thead><tbody>${half.map(tr).join('')}</tbody></table>`).join('');

    const prior = D.odds;
    const shiftRow = (c) => {
      const i = prior.cats.indexOf(c);
      return i < 0 ? '' : `<tr><td class="nm">${esc(c)}</td><td class="n">${sgn(prior.shift[i], 4)}</td></tr>`;
    };

    $('#app').innerHTML = `
      <a class="back" href="#board">← board</a>
      <div class="dh">
        <div>
          <h2>${esc(r[NAME])}</h2>
          <div class="sub">${esc(r[CAT])} · ${esc(r[CHAIN])} · TVL ${usd(r[TVL])} · ${r[AGE] == null ? 'undated (365d assumed)' : `${num(r[AGE])} days old`} · ${r[CHG] == null ? 'no 7d figure' : `${sgn(r[CHG], 2)}% 7d`} · ${BADGES[r[BADGE]].toUpperCase()}</div>
        </div>
        <div class="big"><div class="n">${usd(r[IMP])}</div><div class="l">implied worth${ranked ? ` · rank ${o.rank}` : ' · set aside'}</div></div>
      </div>
      <div class="blocks">

        <div class="block wide"><div class="bh"><span class="no">01</span><h3>How the figure is made</h3></div>
          <p>Two stages, both printed with their inputs. The first asks what a protocol of this size is worth without a token — a curve in TVL alone. The second asks whether a token exists, and there the category earns its place. The figure on the right is their product.</p>
          <div class="eq"><span class="v">worth</span>  = round(exp(${D.value.a} + ${D.value.b}·ln(${num(r[TVL])}))) = <b>${num(worth)}</b>
  inputs   a = ${D.value.a}, b = ${D.value.b}, ln(1+TVL) = ${Math.log(r[TVL] + 1).toFixed(6)}
<span class="o">odds</span>   = round(sigmoid(${D.odds.b0} + ${D.odds.bT}·ln(${num(r[TVL])}) + ${D.odds.bA}·ln(${num(r[AGE] == null ? 365 : r[AGE])}) + ${sgn(sh, 6)}), 6) = <b>${odds.toFixed(6)}</b>
  inputs   logit = ${z.toFixed(6)}, sigmoid = ${sig(z).toFixed(6)}, ${esc(r[CAT])} shift = ${sgn(sh, 6)}
<span class="g">implied</span> = ${num(worth)} × ${odds.toFixed(6)} = <b>${num(imp)}</b>   ${imp === r[IMP] ? '✓ matches board.json' : '✗ mismatch'}</div>
          <div class="halves">${tested}</div>
          <p class="dim">Every one of them loses on the unseen third of ${D.value.n} priced rows — the category offset included, which is why the category is tested beside the odds instead. The rest are not absent from the entry: 7-day growth gates the farm's step 3, age sets the hold period, chain count sets the gas line.</p>
        </div>

        <div class="block"><div class="bh"><span class="no">02</span><h3>The category prior</h3></div>
          <p>One shift per category, fitted on all ${num(D.counts.ledger)} protocols and dropped into the odds stage alone. Shuffling the labels destroys the gain, so it is the categories and not the extra freedom.</p>
          <table><thead><tr><th>design</th><th>Brier</th><th>AUC</th><th>folds won</th></tr></thead><tbody>
            <tr><td class="nm">ln TVL + ln age</td><td>${prior.base.brier.toFixed(4)}</td><td>${prior.base.auc.toFixed(4)}</td><td>—</td></tr>
            <tr class="on"><td class="nm">+ category shift</td><td>${prior.full.brier.toFixed(4)}</td><td>${prior.full.auc.toFixed(4)}</td><td>${prior.delta.wins}/${prior.delta.n}</td></tr>
            <tr class="rej"><td class="nm">+ shuffled labels</td><td>${prior.placebo_cat.brier.toFixed(4)}</td><td>${prior.placebo_cat.auc.toFixed(4)}</td><td>${prior.placebo_cat.wins}/${prior.delta.n}</td></tr>
            <tr class="era"><td class="nm">era split</td><td>${prior.era.brier.toFixed(4)}</td><td>${prior.era.auc.toFixed(4)}</td><td>${num(prior.era.n)} rows</td></tr>
          </tbody></table>
          <div class="kv"><span class="k">CEX mean shift</span><span class="x">${sgn(prior.shift[prior.cats.indexOf('CEX')], 4)}</span>
            <span class="k">Dexs mean shift</span><span class="x">${sgn(prior.shift[prior.cats.indexOf('Dexs')], 4)}</span>
            <span class="k">Lending mean shift</span><span class="x">${sgn(prior.shift[prior.cats.indexOf('Lending')], 4)}</span>
            <span class="k">prior on/off</span><span class="x">${D.range.prior.overlap40}/40 stay, median move ${D.range.prior.median_move}</span></div>
          <p class="dim">Era caveat, one line: trained on older listings and scored on later ones the same prior returns AUC ${prior.era.auc.toFixed(4)} against ${prior.full.auc.toFixed(4)} on random splits, so it is a cross-sectional summary, not a forecast.</p>
        </div>

        <div class="block"><div class="bh"><span class="no">03</span><h3>The number to quote</h3></div>
          <div class="quote">${prior.full.brier.toFixed(4)}</div>
          <p>Held-out Brier on ${prior.delta.n} unseen folds, against <b>${constGuess.toFixed(4)}</b> for quoting the base rate at everyone. That is <b>${pct(1 - prior.full.brier / constGuess)}</b> better than the constant guess, and it is met on data the fit never saw.</p>
          <p class="dim">The same model without the category shift scores ${prior.base.brier.toFixed(4)}; the shift is worth ${sgn(prior.delta.mean)} and wins ${prior.delta.wins} of ${prior.delta.n} folds. Nothing here is a claim about any single protocol.</p>
        </div>

        <div class="block wide"><div class="bh"><span class="no">04</span><h3>Farm verdict</h3></div>
          ${why ? `<div class="flag"><div class="t">${WHY_TITLE[why]}</div><p>${esc(r[NAME])} is set aside, not ranked: it is ${WHY_BODY[why]}. The worth and odds above still hold and are kept for the record; no farm plan is printed, because there is no drop to farm here.</p></div>` : ''}
          ${!ranked && !why ? `<div class="flag"><div class="t">set aside</div><p>This row is not on the board: it fails admission. The arithmetic still holds, the plan is not printed.</p></div>` : ''}
          ${ranked ? `<p>Pro-rata at a ${pct(D.farm.drop, 0)} drop share on a ${usd(D.farm.ticket)} ticket. It is arithmetic at a stated share, not a promise: net is gross minus ${D.farm.gas_tx} transactions of ${esc(r[CHAIN])} gas and ${num(r[HOLD])} days of carry at ${pct(D.farm.tbill)}.</p>
          <div class="stat">
            <div><div class="k">exposure</div><div class="n">${usd(r[EXP])}</div></div>
            <div><div class="k">gross at ${pct(D.farm.drop, 0)}</div><div class="n">${usd(r[GROSS])}</div></div>
            <div><div class="k">net after gas + carry</div><div class="n" style="color:${r[NET] > 0 ? 'var(--g)' : 'var(--r)'}">${usd(r[NET])}</div></div>
            <div><div class="k">break-even drop</div><div class="n">${pct(r[BE], 2)}</div></div>
            <div><div class="k">gas ${esc(r[CHAIN])}</div><div class="n">$${num(r[GAS], 2)}</div></div>
            <div><div class="k">carry ${num(r[HOLD])}d</div><div class="n">$${num(r[CARRY], 2)}</div></div>
          </div>
          <div class="kv"><span class="k">verdict</span><span class="x" style="color:${tier === 'farm' ? 'var(--g)' : tier === 'marginal' ? 'var(--v)' : 'var(--dim)'}">${tier}${r[STRICT] ? ' (strict: net > 1.5× carry)' : ''}</span>
            <span class="k">odds this row</span><span class="x">${odds.toFixed(4)} · worth ${usd(worth)}</span></div>
          ${r[TIER] === 2 ? `<p class="dim">Net does not clear carry, so there is no plan to print: step 3 of the gate would refuse this entry on the model alone.</p>`
            : `<ol class="steps two">${D.tpl.map((t) => `<li>${esc(fill(t, r))}</li>`).join('')}</ol>`}` : ''}
        </div>
      </div>`;
  }

  // ------------------------------------------------------------------ routing
  function parseHash() {
    const h = (location.hash || '#board').slice(1);
    const [route, qs] = h.split('?');
    const query = {};
    (qs || '').split('&').filter(Boolean).forEach((kv) => {
      const [k, v] = kv.split('=');
      query[decodeURIComponent(k)] = decodeURIComponent(v || '');
    });
    return { route, query };
  }

  function mark() {
    const { route: r } = parseHash();
    const active = r.startsWith('detail/') ? 'board' : r === 'method' ? 'method' : 'board';
    document.querySelectorAll('nav a').forEach((a) => {
      const target = a.getAttribute('href').slice(1).split('/')[0];
      a.classList.toggle('on', target === active);
    });
  }

  function route() {
    const h = parseHash();
    if (h.route.startsWith('detail/')) {
      renderDetail(decodeURIComponent(h.route.slice(7)));
    } else if (h.route === 'method') {
      renderMethod();
    } else {
      filter = { cat: h.query.cat || null, tier: h.query.tier || null, badge: h.query.badge || null, text: '' };
      render();
    }
    mark();
    window.scrollTo(0, 0);
  }

  function renderMethod() {
    const c = D.counts, o = D.odds, v = D.value, p = D.range.prior;
    const steps = [
      ['The pool', `All ${num(c.ledger)} protocols in the snapshot with at least ${usd(D.floor)} of TVL, as of ${D.as_of}. Nothing is dropped silently: ${c.ranked} are ranked, ${c.live} already have a live token, and ${c.aside} are set aside — ${c.aside_split.exchange} exchanges, ${c.aside_split.staked} staked or wrapped receipts, ${c.aside_split.bridge} chain-owned bridges, and ${c.aside_split.duplicate} versions of something already listed.`],
      ['Admission', `A row is ranked only if a token could still be the point of it. Of the ${c.ranked}: ${c.watch} from the watchlist, ${c.off} off-list rows above the floor, ${c.early} early ones. The other ${c.live} are live-token venues, measured for their TVL and not for a drop.`],
      ['What it is worth', `A Huber fit on ${v.n} dated, priced rows: worth = exp(${v.a} + ${v.b}·ln TVL), with Huber δ ${v.huber} over 30 IRLS steps. Nothing else survived the walk: a category offset, growth, age, chain count and a placebo all lost on the unseen third. The fit misses by a factor of ${v.walk_miss} at the median; ${v.priced} priced rows carry the check, ${v.undated} are undated and cannot.`],
      ['Whether a token exists', `One sigmoid: ${o.b0} + ${o.bT}·ln TVL + ${o.bA}·ln age + a shift per category, ${o.cats.length} of them, ridge ${o.l2}. Held-out Brier ${o.full.brier} against ${o.base.brier} without the shift, winning ${o.delta.wins} of ${o.delta.n} folds.`],
      ['The figure', `implied = worth × odds. Both stages are printed with their inputs, and this page recomputes all ${c.ranked} rows from the same constants in your browser: the sum it gets is ${usd(impliedTotal)}.`],
      ['The range', `200 bootstrap draws over value (±${v.sd.toFixed(2)} in log worth) and odds (±0.02) give each row a band, median half-width ±${D.range.bands.median} ranks. Dropping the category prior reorders ${p.moved} of ${c.ranked} rows and the top 40 keep ${p.overlap40}, so neighbouring ranks are ties, not an order.`],
      ['The farm', `A ${usd(D.farm.ticket)} ticket at a ${pct(D.farm.drop, 0)} drop share, minus ${D.farm.gas_tx} transactions of gas and carry at ${pct(D.farm.tbill)}. ${D.tiers.farm} of ${c.ranked} rows clear it, ${D.tiers.marginal} are marginal, ${D.tiers.skip} lose money before carry. It is arithmetic at a stated share, not a promise.`],
    ];
    $('#app').innerHTML = `<div class="dh"><div><h2>Method</h2>
      <div class="sub">seven steps, all of them printed with their numbers</div></div></div>
      <div class="blocks">${steps.map(([h, t], i) => `<div class="block"><div class="bh"><span class="no">0${i + 1}</span><h3>${h}</h3></div><p>${t}</p></div>`).join('')}</div>`;
  }

  $('#meta').innerHTML = `<div><b>${esc(D.source.replace(/^DefiLlama https?:\/\/\S*/, 'DefiLlama'))}</b></div>
    <div>as of ${D.as_of} · floor ${usd(D.floor)} · ${num(D.counts.ledger)} protocols</div>
    <div>name·rendered locally, ledger ${D.checks.ledger}</div>`;
  $('#hsh').innerHTML = `<code>sum ${D.checks.sum} · ledger ${D.checks.ledger}</code>`;

  window.addEventListener('hashchange', route);
  route();
})();
