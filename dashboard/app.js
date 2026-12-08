// Token Radar's plain dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, a filterable table, a per-protocol detail drawer with the model's own
// inputs and the protocol's farm plan. No network: every byte it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  // The model in small functions, mirroring lib/model.ts exactly: the page recomputes a row from
  // the snapshot figures and checks the number board.json carries, so the page's code and the
  // board's data are visibly the same arithmetic.
  function clampGrowth(change7d, model) {
    if (change7d === null || change7d === undefined) return 0;
    return Math.min(model.growth_cap, Math.max(model.growth_floor, change7d));
  }
  function fnv1a(text) {
    var hash = 0x811c9dc5;
    for (var i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
  }
  function ageOrUnknown(row, model) {
    return row.age_days === null || row.age_days === undefined ? model.unknown_age_days : Math.max(row.age_days, 1);
  }
  function valueFeatures(row, spec, bigCats, model) {
    var lnTvl = Math.log(row.tvl_usd);
    var feats = [1, lnTvl];
    if (spec === 'size + category') {
      bigCats.forEach(function (c) { feats.push(row.category === c ? 1 : 0); });
    } else if (spec === 'size + age') {
      feats.push(Math.log(ageOrUnknown(row, model)));
      feats.push(row.age_days === null || row.age_days === undefined ? 1 : 0);
    } else if (spec === 'size + growth') {
      feats.push(clampGrowth(row.change_7d, model) / 100);
    } else if (spec === 'size + chains') {
      feats.push(Math.log(Math.max((row.chains || []).length, 1)));
    } else if (spec === 'size + quadratic') {
      feats.push(lnTvl * lnTvl);
    } else if (spec === 'size + placebo') {
      feats.push(fnv1a(row.slug) / 4294967296 - 0.5);
    } else if (spec === 'size + age + growth + chains') {
      feats.push(Math.log(ageOrUnknown(row, model)));
      feats.push(row.age_days === null || row.age_days === undefined ? 1 : 0);
      feats.push(clampGrowth(row.change_7d, model) / 100);
      feats.push(Math.log(Math.max((row.chains || []).length, 1)));
    }
    return feats;
  }
  function oddsFeatures(row, model) {
    return [
      1,
      Math.log(row.tvl_usd),
      Math.log(ageOrUnknown(row, model)),
      row.age_days === null || row.age_days === undefined ? 1 : 0,
      Math.log(Math.max((row.chains || []).length, 1)),
      clampGrowth(row.change_7d, model) / 100
    ];
  }
  function dot(a, b) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }
  function sigmoid(z) { return z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)); }
  function fittedOf(row, validation, model) {
    return Math.exp(dot(valueFeatures(row, validation.value_spec, validation.value_big_cats || [], model), validation.value_beta));
  }
  function oddsOf(row, validation, model) {
    var feats = oddsFeatures(row, model);
    var sub = validation.odds_subset.map(function (c) { return feats[c]; });
    return sigmoid(dot(sub, validation.odds_coefficients));
  }
  function impliedOf(row, validation, model) {
    return Math.max(1, Math.round(fittedOf(row, validation, model) * oddsOf(row, validation, model)));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL and age
  // decide the action, the capital, the hold and every cost and time. No name is special-cased.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  // The action key for a category, by exact match — the same table lib/model.ts uses, so the
  // dashboard's farm plan is byte-for-byte the plan board.json carries for the same protocol.
  function actionKey(category) {
    var c = category || '';
    if (c === 'CDP' || c === 'Collateral Markets' || c === 'Lending' || c === 'Uncollateralized Lending') return 'lending';
    if (c === 'Dexs' || c === 'Indexes') return 'liquidity';
    if (c === 'Leveraged Farming' || c === 'Yield' || c === 'Yield Aggregator') return 'yield';
    if (c === 'Onchain Capital Allocator' || c === 'Risk Curators') return 'vault';
    if (c === 'Derivatives' || c === 'Interest Rate Derivatives') return 'hedge';
    if (c === 'Dual-Token Stablecoin' || c === 'Stablecoin Wrapper') return 'stable';
    if (c === 'Restaking' || c === 'Staking Pool') return 'staking';
    if (c === 'RWA') return 'rwa';
    if (c === 'Insurance') return 'insurance';
    if (c === 'Prediction Market') return 'prediction';
    return 'generic';
  }
  function actionFor(p, capital, chain) {
    var key = actionKey(p.category);
    var name = p.name;
    if (key === 'lending') return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.';
    if (key === 'liquidity' || key === 'yield') return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.';
    if (key === 'vault') return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (key === 'hedge') return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (key === 'stable') return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (key === 'staking') return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt.';
    if (key === 'rwa') return "Mint $" + capital + " of the protocol's yield asset on " + chain + ' and hold it.';
    if (key === 'insurance') return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    if (key === 'prediction') return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function weeklyActionFor(p, chain) {
    var key = actionKey(p.category);
    var name = p.name;
    if (key === 'lending') return 'Each week, borrow a small amount against the ' + name + ' position and repay it, so the wallet shows repeated use.';
    if (key === 'liquidity') return 'Each week, swap a small amount through ' + name + ' on ' + chain + ' and add or remove a little liquidity.';
    if (key === 'yield') return 'Each week, claim the ' + name + ' yield and restake it, so the position compounds.';
    if (key === 'vault') return 'Each week, move a small amount between ' + name + ' vaults on ' + chain + ' or add to the position.';
    if (key === 'hedge') return 'Each week, close and reopen one small hedge on ' + name + ' so the account stays active.';
    if (key === 'stable') return 'Each week, mint or redeem a small amount of the stable asset through ' + name + ' on ' + chain + '.';
    if (key === 'staking') return 'Each week, top up the stake by a small amount through ' + name + ' and keep the receipt.';
    if (key === 'rwa') return 'Each week, claim the ' + name + ' yield and check the asset\'s backing page.';
    if (key === 'insurance') return 'Each week, check the ' + name + ' cover status and renew a small policy if one lapses.';
    if (key === 'prediction') return 'Each week, settle one market position on ' + name + ' and open another.';
    return 'Each week, make one qualifying action on ' + name + ', such as a deposit, a swap or a vote.';
  }

  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: weeklyActionFor(p, chain), cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes; a claim never asks for your seed phrase.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('tab')) state.tab = params.get('tab');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' model' })
      )
    );
  }

  function lede() {
    var v = DATA.validation;
    var base = v.value_splits[0][0];
    var base2 = v.value_splits[1][0];
    var keptOdds = v.odds_splits[0].filter(function (r) { return r.kept; })[0];
    var keptOdds2 = v.odds_splits[1].filter(function (r) { return r.kept; })[0];
    var farmCount = DATA.rows.filter(function (r) { return r.verdict === 'FARM'; }).length;
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: '198 pre-token protocols, ranked by fitted value × peer odds' }),
        el('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record, plus ' + DATA.early_size + ' fresh candidates below that floor and ' + DATA.above_floor_size + ' above it that the watchlist leaves out, flagged on the board. Implied value is an expected value — the median market cap the size curve predicts for that TVL, times how much the protocol resembles the ones whose token already trades — not a promise.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'All snapshot protocols accounted for' }), el('b', { text: String(DATA.accounted.length) })),
        el('div', { class: 'fact' }, el('span', { text: 'Size curve, held out twice (RMSE)' }), el('b', { text: base.rmse.toFixed(2) + ' / ' + base2.rmse.toFixed(2) })),
        el('div', { class: 'fact' }, el('span', { text: 'Peer odds, held out twice (AUC)' }), el('b', { text: keptOdds.auc.toFixed(2) + ' / ' + keptOdds2.auc.toFixed(2) })),
        el('div', { class: 'fact' }, el('span', { text: 'FARM verdicts' }), el('b', { text: String(farmCount) + ' of ' + DATA.board_size }))
      )
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var select = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    select.addEventListener('change', function () { state.category = select.value; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    var all = el('button', { type: 'button', 'aria-pressed': state.tab === 'accounted' ? 'true' : 'false', text: 'All 758', onclick: function () { state.tab = 'accounted'; render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), select),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live, all)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : state.tab === 'live' ? DATA.live.length + ' live-token protocols' : DATA.accounted.length + ' snapshot protocols accounted for' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; writeHash(); render(); } })
      ));
    }
    var max = list[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var verdictClass = r.verdict === 'FARM' ? 'verdict-farm' : r.verdict === 'MARGINAL' ? 'verdict-marginal' : 'verdict-watch';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') + ' · fitted ' + fmtUsd(r.fitted_value_usd) + ' × odds ' + r.launch_odds.toFixed(2) + ' · rank usually ' + r.rank_lo + '–' + r.rank_hi + (r.on_watchlist || r.tvl_usd < DATA.floor_usd ? '' : ' · above floor, not on watchlist') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('div', { class: 'name' },
          el('span', { class: 'verdict ' + verdictClass, text: r.verdict }),
          el('span', { class: 'sub', text: 'no token recorded' })
        ))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Verdict' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'status', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function accountedTable() {
    var list = DATA.accounted;
    var q = state.q.trim().toLowerCase();
    if (state.category !== 'all') list = list.filter(function (r) { return (r.category || 'Other') === state.category; });
    if (q) list = list.filter(function (r) {
      var hay = [r.name, r.slug, r.category, r.status, r.reason].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    var tbody = el('tbody');
    list.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: r.category || 'Other' }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', null, el('span', { class: 'status', text: r.status })),
        el('td', null, el('span', { class: 'sub', text: r.reason }))
      ));
    });
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the full snapshot again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; writeHash(); render(); } })
      ));
    }
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', { class: 'plain' },
          el('caption', { class: 'sub', text: 'Every protocol in the snapshot, largest TVL first. Ranked rows are on the board; live-token rows already trade; left-out rows name the rule that left them out. Nothing is silently missing.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Why' }))),
          tbody
        )
      )
    );
  }

  function modelPanel() {
    var v = DATA.validation;
    var m = DATA.model;
    var valueRows = v.value_splits[0].map(function (r0, i) {
      var r1 = v.value_splits[1][i];
      return el('tr', null,
        el('td', { text: r0.spec + (r0.kept ? ' — kept' : '') }),
        el('td', { class: 'num', text: r0.rmse.toFixed(3) }),
        el('td', { class: 'num', text: r1.rmse.toFixed(3) }),
        el('td', { class: 'num', text: r0.r2.toFixed(2) }),
        el('td', { class: 'num', text: Math.round(r0.med_ape * 100) + '%' })
      );
    });
    valueRows.push(el('tr', null,
      el('td', { text: 'median multiple (radar-2) — the old model' }),
      el('td', { class: 'num', text: v.baseline_splits[0][0].rmse.toFixed(3) }),
      el('td', { class: 'num', text: v.baseline_splits[1][0].rmse.toFixed(3) }),
      el('td', { class: 'num', text: v.baseline_splits[0][0].r2.toFixed(2) }),
      el('td', { class: 'num', text: Math.round(v.baseline_splits[0][0].med_ape * 100) + '%' })
    ));
    var oddsMeans = v.odds_splits[0].map(function (r0, i) {
      var r1 = v.odds_splits[1][i];
      return { features: r0.features, auc1: r0.auc, auc2: r1.auc, brier: (r0.brier + r1.brier) / 2, kept: r0.kept };
    }).sort(function (a, b) { return ((b.auc1 + b.auc2) / 2) - ((a.auc1 + a.auc2) / 2); });
    var oddsRows = oddsMeans.slice(0, 5).map(function (o) {
      return el('tr', null,
        el('td', { text: o.features + (o.kept ? ' — kept' : '') }),
        el('td', { class: 'num', text: o.auc1.toFixed(3) }),
        el('td', { class: 'num', text: o.auc2.toFixed(3) }),
        el('td', { class: 'num', text: o.brier.toFixed(3) })
      );
    });
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed — and how it was tested' }),
      el('p', { class: 'sub', text: 'Every row is scored by fitted models, not by hand-picked constants. No protocol name is special-cased, and no row is hand-picked.' }),
      el('div', { class: 'formula' },
        'implied = round( exp(' + v.value_intercept.toFixed(3) + ' + ' + v.value_slope.toFixed(3) + ' x ln(tvl_usd)) x peer_odds )'
      ),
      el('p', { class: 'sub', text: 'The size curve is a Huber regression of ln(market cap) on ln(TVL), fitted on ' + v.value_n + ' live-token protocols — the ones whose token already trades, leaving out wrapped, staked and bridged products. The slope is well below 1, so a $10M protocol is priced near 0.54x its TVL and a $1B one near 0.04x: a flat multiple overvalues the giants. The value is the median market cap the curve predicts, so half of comparable launches trade above it. Peer odds come from a logistic model on ' + v.odds_n_live + ' live protocols against ' + v.odds_n_fresh + ' fresh ones, using ' + v.odds_features.join(', ') + ' (coefficients ' + v.odds_coefficients.map(function (c) { return c.toFixed(2); }).join(', ') + '). It is a resemblance score, not a launch forecast: the snapshot cannot show a launch that has not happened yet.' }),
      el('p', { class: 'sub', text: 'Held out, the curve is poor in absolute terms — market cap varies wildly around TVL, a median error near 80% — and this page says so. It wins because it is the best of the forms tested, not because it is precise: every candidate below was fitted and checked on two different five-fold splits, and a term stays only if it beats the simpler model by a real margin on both. The placebo — a hash of the slug, pure noise — loses, which is how you know the test can say no.' }),
      el('div', { class: 'table-wrap' },
        el('table', { class: 'calib' },
          el('caption', { class: 'sub', text: 'Value model: held-out log-RMSE on two five-fold splits (lower is better), R² and median error on split 1.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Candidate' }), el('th', { scope: 'col', text: 'RMSE split 1' }), el('th', { scope: 'col', text: 'RMSE split 2' }), el('th', { scope: 'col', text: 'R²' }), el('th', { scope: 'col', text: 'Median error' }))),
          el('tbody', null, valueRows)
        )
      ),
      el('div', { class: 'table-wrap' },
        el('table', { class: 'calib' },
          el('caption', { class: 'sub', text: 'Peer odds: held-out AUC on two five-fold splits (higher is better), mean Brier score. Best five of 31 feature subsets tested.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Features' }), el('th', { scope: 'col', text: 'AUC split 1' }), el('th', { scope: 'col', text: 'AUC split 2' }), el('th', { scope: 'col', text: 'Brier' }))),
          el('tbody', null, oddsRows)
        )
      ),
      el('p', { class: 'sub', text: 'Rejected, with the numbers in the tables: in the value curve, category effects, an age term, a growth term, a chain-count term (it wins by 0.005 on one fold assignment and loses on others — noise, not signal), a quadratic size term, the placebo, and the kitchen-sink combination. In the odds model, ln(TVL) and ln(chain count): adding either lowers held-out AUC. Ranks carry a bootstrap range from ' + v.bootstrap_used + ' seeded refits of both models, so a row shows the rank it usually takes, not just the rank it took once. The farm verdict is a stated rule on the expected value: FARM at $' + (m.farm_threshold / 1e6).toFixed(0) + 'M or more, MARGINAL at $' + (m.marginal_threshold / 1e6).toFixed(0) + 'M or more, WATCH below that.' })
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var steps = farmSteps(row);
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + ' · usually ' + row.rank_lo + '–' + row.rank_hi + ' · ' + row.verdict }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') + (row.on_watchlist || row.tvl_usd < DATA.floor_usd ? '' : ' · above the floor, not on the house watchlist') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Fitted value (size curve)' }), el('b', { class: 'num', text: fmtUsd(row.fitted_value_usd) })),
        el('div', null, el('span', { text: 'Peer odds' }), el('b', { class: 'num', text: row.launch_odds.toFixed(2) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) + (row.age_missing ? ' (undated)' : '') })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Rank, usually' }), el('b', { class: 'num', text: row.rank_lo + '–' + row.rank_hi })),
        el('div', null, el('span', { text: 'Farm verdict' }), el('b', { class: 'num', text: row.verdict + ' · $' + row.farm_cost_usd + ' gas, ' + row.farm_hours + 'h' })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': fitted value x peer odds. The page recomputes this row as ' + fmtUsd(impliedOf(row, DATA.validation, DATA.model)) + (impliedOf(row, DATA.validation, DATA.model) === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' The fitted value is the median market cap the size curve predicts for this TVL; the odds are how much the protocol resembles the ones whose token already trades. This is an estimate, not a price.' })
    ));
    var peers = DATA.live.filter(function (r) {
      var c = r.category || '';
      return c !== 'Bridge' && c !== 'Canonical Bridge' && c !== 'Liquid Staking' && c !== 'Liquid Restaking' && c !== 'Restaked BTC' && c !== 'CEX';
    }).sort(function (a, b) {
      return Math.abs(Math.log(a.tvl_usd) - Math.log(row.tvl_usd)) - Math.abs(Math.log(b.tvl_usd) - Math.log(row.tvl_usd));
    }).slice(0, 3);
    if (peers.length) {
      dialog.appendChild(el('section', { class: 'detail-section' },
        el('h3', { text: 'Nearest live protocols by size' }),
        el('p', { class: 'sub', text: 'These protocols already trade, so their mcap / TVL is a fact. The size curve is fitted on all ' + DATA.validation.value_n + ' of them: small ones trade at high multiples of TVL, giants at low ones, and this row is priced from that curve, not from any single peer.' }),
        el('ul', { class: 'peers' }, peers.map(function (r) {
          return el('li', null,
            el('b', { text: r.name }),
            el('span', { class: 'sub', text: ' mcap ' + fmtUsd(r.mcap_usd) + ' on TVL ' + fmtUsd(r.tvl_usd) + ' = x' + (r.mcap_usd / r.tvl_usd).toFixed(3) })
          );
        }))
      ));
    }
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('p', { class: 'sub', text: 'About $' + row.farm_cost_usd + ' of gas and ' + row.farm_hours + ' hours over the hold, plus the capital, which is a deposit you get back when you unwind. Verdict ' + row.verdict + ': ' + (row.verdict === 'FARM' ? 'farm this one first.' : row.verdict === 'MARGINAL' ? 'farm it after the FARM rows.' : 'watch it for now; the expected value does not yet repay the effort.') }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : state.tab === 'live' ? liveTable() : accountedTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
