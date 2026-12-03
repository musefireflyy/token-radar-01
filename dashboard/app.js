// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/
// by main.ts) and renders the ranked board, the filters and a per-protocol
// detail drawer with the model's own inputs and the protocol's farm plan.
// No network: every byte it shows is in data.js.
//
// Screenshot modes (so each capture is reproducible): ?shot=board shows the
// full board, ?shot=detail&slug=<slug> opens one protocol's detail view, and
// ?shot=filtered applies the watchlist-only filter sorted by 7-day growth.
// The page sets window.__shotReady once it has rendered.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var rows = DATA.rows;
  var meta = DATA.meta;

  var state = { q: '', category: 'all', chain: 'all', sort: 'implied', watchlistOnly: false, selected: null };

  var fmtUsd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function usd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return fmtUsd.format(n);
  }
  function pct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function age(days) {
    if (days === null || days === undefined) return 'n/a';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // The model, recomputed in the page from the snapshot figures, so the number
  // on screen is visibly the same arithmetic the board carries:
  //   implied = TVL x peer multiple x growth x maturity x reach
  // growth = 1 + change_7d/250 clamped [0.80, 1.40]; maturity = 1 + 0.10 over
  // four years (0.95 when no listing date); reach = 1 + 0.04 per extra chain.
  function impliedOf(r) {
    var growth = r.change_7d === null ? 1 : Math.min(1.4, Math.max(0.8, 1 + r.change_7d / 250));
    var maturity = r.age_days === null ? 0.95 : 1 + 0.1 * (Math.min(r.age_days / 365, 4) / 4);
    var reach = 1 + 0.04 * Math.min(Math.max(r.chains.length - 1, 0), 5);
    return Math.max(1, Math.round(r.tvl_usd * r.peer_multiple * growth * maturity * reach));
  }

  var maxVal = rows.length ? rows[0].implied_value_usd : 1;

  var $ = function (id) { return document.getElementById(id); };
  var qEl = $('q'), catEl = $('category'), chainEl = $('chain'), sortEl = $('sort'), wlEl = $('watchlistOnly');

  // Fill the filter selects from the data itself.
  var cats = {}, chains = {};
  rows.forEach(function (r) {
    if (r.category) cats[r.category] = true;
    r.chains.forEach(function (c) { chains[c] = true; });
  });
  Object.keys(cats).sort().forEach(function (c) {
    catEl.appendChild(new Option(c, c));
  });
  Object.keys(chains).sort().forEach(function (c) {
    chainEl.appendChild(new Option(c, c));
  });
  $('asof').textContent = meta.as_of;

  // Header stats.
  var top = rows[0];
  $('stats').innerHTML =
    '<div class="stat"><b>' + rows.length + '</b><span>protocols ranked</span></div>' +
    '<div class="stat"><b>' + meta.watchlist_total + '</b><span>on the watchlist</span></div>' +
    '<div class="stat"><b>' + meta.live_total + '</b><span>live tokens set aside</span></div>' +
    '<div class="stat"><b>' + usd(top ? top.implied_value_usd : 0) + '</b><span>top implied value</span></div>';

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var list = rows.filter(function (r) {
      if (state.watchlistOnly && !r.on_watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) === -1) return false;
      if (q && r.name.toLowerCase().indexOf(q) === -1 && r.slug.toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    var key = state.sort;
    list.sort(function (a, b) {
      if (key === 'tvl') return b.tvl_usd - a.tvl_usd;
      if (key === 'growth') return (b.change_7d || -999) - (a.change_7d || -999);
      if (key === 'age') return (b.age_days || -1) - (a.age_days || -1);
      return b.implied_value_usd - a.implied_value_usd;
    });
    return list;
  }

  function renderBoard() {
    var list = filtered();
    var body = $('rows');
    body.innerHTML = '';
    list.forEach(function (r) {
      var tr = document.createElement('tr');
      if (state.selected === r.slug) tr.className = 'sel';
      var cls = r.change_7d === null ? '' : (r.change_7d >= 0 ? 'up' : 'down');
      tr.innerHTML =
        '<td class="rank">' + r.rank + '</td>' +
        '<td><span class="name">' + esc(r.name) + '</span>' + (r.on_watchlist ? '<span class="wl">WATCHLIST</span>' : '') +
        '<br><span class="slug">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td>' + esc(r.chains.slice(0, 3).join(', ')) + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</td>' +
        '<td class="num">' + usd(r.tvl_usd) + '</td>' +
        '<td class="num ' + cls + '">' + pct(r.change_7d) + '</td>' +
        '<td class="num">' + age(r.age_days) + '</td>' +
        '<td class="num"><span class="val">' + usd(r.implied_value_usd) + '</span>' +
        '<span class="bar"><i style="width:' + Math.max(2, Math.round(100 * r.implied_value_usd / maxVal)) + '%"></i></span></td>';
      tr.addEventListener('click', function () { select(r.slug, true); });
      body.appendChild(tr);
    });
    $('empty').hidden = list.length !== 0;
    $('count').textContent = list.length + ' of ' + rows.length + ' protocols shown';
  }

  function renderDetail() {
    var box = $('detail');
    var r = rows.filter(function (x) { return x.slug === state.selected; })[0];
    if (!r) {
      box.innerHTML = '<p class="placeholder">Select a protocol on the board to see its model breakdown and farm plan. Rank 1 is the board’s most valuable launch candidate; every row records no token in the snapshot.</p>';
      return;
    }
    var check = impliedOf(r);
    var steps = r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    box.innerHTML =
      '<button class="close" type="button" id="closeDetail">Close</button>' +
      '<h2>' + esc(r.name) + '</h2>' +
      '<p class="slug">rank #' + r.rank + ' · ' + esc(r.slug) + (r.on_watchlist ? ' · on the watchlist' : ' · below the floor') + '</p>' +
      '<div class="big">' + usd(r.implied_value_usd) + '</div>' +
      '<p class="big-sub">implied launch value — recomputed in this page from the snapshot figures: ' + usd(check) + '</p>' +
      '<h3>Why this value</h3>' +
      '<table class="factors"><tbody>' +
      '<tr><td>TVL</td><td>' + usd(r.tvl_usd) + '</td></tr>' +
      '<tr><td>Peer multiple (' + esc(r.category || 'uncategorised') + ' median mcap / TVL)</td><td>' + r.peer_multiple.toFixed(3) + '×</td></tr>' +
      '<tr><td>Growth factor (7d ' + pct(r.change_7d) + ')</td><td>' + r.growth_factor.toFixed(3) + '×</td></tr>' +
      '<tr><td>Maturity factor (' + age(r.age_days) + ' with no token)</td><td>' + r.maturity_factor.toFixed(3) + '×</td></tr>' +
      '<tr><td>Reach factor (' + r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + ')</td><td>' + r.reach_factor.toFixed(3) + '×</td></tr>' +
      '<tr><td>Chains</td><td>' + esc(r.chains.join(', ')) + '</td></tr>' +
      '</tbody></table>' +
      '<h3>How to farm it</h3>' +
      '<ol class="steps">' + steps + '</ol>' +
      '<p class="note">Costs and times are estimates. This protocol records no token in the snapshot — that is the record, not proof it has none — and a launch is never guaranteed.</p>';
    $('closeDetail').addEventListener('click', function () { select(null, true); });
  }

  function select(slug, push) {
    state.selected = slug;
    if (push) {
      var url = slug ? '#' + slug : window.location.pathname + window.location.search;
      window.history.replaceState(null, '', url);
    }
    renderBoard();
    renderDetail();
  }

  function readControls() {
    state.q = qEl.value;
    state.category = catEl.value;
    state.chain = chainEl.value;
    state.sort = sortEl.value;
    state.watchlistOnly = wlEl.checked;
  }

  [qEl, catEl, chainEl, sortEl, wlEl].forEach(function (el) {
    el.addEventListener('input', function () { readControls(); renderBoard(); });
    el.addEventListener('change', function () { readControls(); renderBoard(); });
  });
  window.addEventListener('hashchange', function () {
    var slug = window.location.hash.replace(/^#/, '');
    select(slug || null, false);
  });

  // Screenshot presets from the query string.
  var params = new URLSearchParams(window.location.search);
  var shot = params.get('shot');
  if (shot === 'filtered') {
    state.watchlistOnly = true;
    state.sort = 'growth';
    wlEl.checked = true;
    sortEl.value = 'growth';
  }
  if (shot === 'detail') {
    var slug = params.get('slug') || (rows[0] && rows[0].slug);
    state.selected = slug || null;
  } else if (window.location.hash) {
    state.selected = window.location.hash.replace(/^#/, '') || null;
  }

  renderBoard();
  renderDetail();
  window.__shotReady = true;
})();
