'use strict';
/* =====================================================================
   AM Business Performance — Upgraded Multi-Role Dashboard & Input App
   Mendukung mode Google Sheets dan mode Lokal (Data Dummy.xlsx).
===================================================================== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const uid = () => Math.random().toString(36).slice(2, 10);

const NF = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });
const NI = new Intl.NumberFormat('id-ID');
const COL = new Intl.Collator('id', { numeric: true, sensitivity: 'base' });
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const monthLabel = iso => { const m = /^(\d{4})-(\d{2})/.exec(iso || ''); return m ? `${MON[+m[2] - 1]} ${m[1]}` : (iso || ''); };
const monthEnd = ym => { const [y, m] = ym.split('-').map(Number); return `${y}-${String(m).padStart(2, '0')}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`; };
const fmtJt = v => v >= 1e6 ? `Rp ${NF.format(v / 1e6)} triliun` : v >= 1e3 ? `Rp ${NF.format(v / 1e3)} miliar` : `Rp ${NF.format(v)} juta`;

function parseNum(s) {
  if (typeof s === 'number') return isFinite(s) ? s : null;
  let t = String(s ?? '').trim().replace(/^rp\.?\s*/i, '').replace(/\s/g, '');
  if (!/^-?[\d.,]+$/.test(t) || !/\d/.test(t)) return null;
  const d = t.includes('.'), c = t.includes(',');
  if (d && c) { const dec = t.lastIndexOf('.') > t.lastIndexOf(',') ? '.' : ','; t = t.split(dec === '.' ? ',' : '.').join('').replace(dec, '.'); }
  else if (d) { if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ''); }
  else if (c) { t = /^-?\d{1,3}(,\d{3})+$/.test(t) ? t.replace(/,/g, '') : t.replace(',', '.'); }
  const v = Number(t); return isFinite(v) ? v : null;
}

/* ---------- definisi kolom ---------- */
const FIELDS = [
  { k: 'am',        l: 'Nama AM',           t: 'combo' },
  { k: 'klien',     l: 'Customer',          t: 'combo' },
  { k: 'approach',  l: 'Customer Approach', t: 'select' },
  { k: 'bumn',      l: 'BUMN Group',        t: 'select' },
  { k: 'segmen',    l: 'Segment Customer',  t: 'select' },
  { k: 'revenue',   l: 'Revenue Stream',    t: 'select' },
  { k: 'produk',    l: 'Product',           t: 'select' },
  { k: 'subproduk', l: 'Sub Product',       t: 'select' },
  { k: 'rkap25',    l: 'RKAP 2025',         t: 'select' },
  { k: 'rkap26',    l: 'RKAP 2026',         t: 'select' },
  { k: 'opty',      l: 'Opty Type',         t: 'select' },
  { k: 'bulan',     l: 'Bulan',             t: 'month' },
  { k: 'tipe',      l: 'Tipe',              t: 'select' },
  { k: 'nilai',     l: 'Nilai (Rp Juta)',   t: 'num' },
];
const FB = Object.fromEntries(FIELDS.map(f => [f.k, f]));
const FILTERS = ['am', 'segmen', 'produk', 'subproduk', 'tipe', 'bulan', 'klien', 'approach', 'bumn', 'revenue', 'rkap25', 'rkap26', 'opty'];
const MORE = new Set(['klien', 'approach', 'bumn', 'revenue', 'rkap25', 'rkap26', 'opty']);
const SECS = [
  ['Informasi customer', ['am', 'klien', 'approach', 'bumn', 'segmen']],
  ['Produk', ['revenue', 'produk', 'subproduk']],
  ['Rencana (RKAP)', ['rkap25', 'rkap26', 'opty']],
  ['Periode & nilai', ['bulan', 'tipe', 'nilai']],
];

/* ---------- state ---------- */
const S = {
  screen: 'landing',
  authUser: null,
  mode: 'local',
  user: '',
  rows: [], loaded: false, loadError: '', lk: {}, view: { list: [], counts: {}, total: 0, incTotal: 0 },
  q: '', flt: {}, inc: false, sort: { k: '_row', dir: 1 }, page: 1, size: +store.get('size') || 50,
  hide: new Set((() => { try { return JSON.parse(store.get('hidecols')) || ['approach', 'bumn', 'revenue', 'rkap25', 'rkap26']; } catch (e) { return ['approach', 'bumn', 'revenue', 'rkap25', 'rkap26']; } })()),
  tab: 'dash', dim: 'am', dsort: 'size', period: 'all', basis: 'real', tmode: 'abs', cutoff: null, cutMode: 'dynamic', year: 'all', bizDim: 'revenue', priDim: 'klien', parN: 10, top: 15, lastSync: null, flash: new Set(),
  audit: { loading: false, error: '', entries: [], total: 0, offset: 0, limit: 50, action: '', user: '' },
};

const isDeptHead = () => S.authUser && S.authUser.role === 'dept_head';

/* ===================================================================
   View Routing: Landing -> Login -> App Shell
=================================================================== */
function setScreen(name) {
  S.screen = name;
  $('#viewLanding').classList.toggle('hide', name !== 'landing');
  $('#viewLogin').classList.toggle('hide', name !== 'login');
  $('#viewApp').classList.toggle('hide', name !== 'app');
  document.body.className = `mode-${name}`;
  if (name === 'login') loadDemoAccounts();
}

async function loadDemoAccounts() {
  const box = $('#demoList');
  if (box.dataset.loaded === '1') return;
  try {
    const res = await fetch('/api/auth/accounts', { credentials: 'same-origin' });
    const data = await res.json();
    const list = data.accounts || [];
    const demoBox = box.closest('.demo-box');
    demoBox.classList.toggle('hide', !list.length);
    demoBox.querySelector('code').textContent = data.demoPassword || '';
    const dh = list.find(a => a.role === 'dept_head');
    const ams = list.filter(a => a.role === 'am').slice(0, 5);
    const picks = [dh, ...ams].filter(Boolean);
    box.innerHTML = picks.map(a => `
      <button type="button" class="demo-chip ${a.role === 'dept_head' ? 'dh' : ''}" data-email="${esc(a.email)}">
        ${a.role === 'dept_head' ? 'Dept Head' : `AM: ${esc(a.name)}`}
      </button>
    `).join('');
    box.dataset.loaded = '1';
    $$('.demo-chip', box).forEach(btn => {
      btn.onclick = () => {
        $('#loginId').value = btn.dataset.email;
        $('#loginPw').value = data.demoPassword;
        $('#loginErr').classList.add('hide');
      };
    });
  } catch (e) {
    box.innerHTML = '<small class="muted">Daftar akun demo tidak tersedia.</small>';
  }
}

$('#goLoginTop').onclick = () => setScreen('login');
$('#goLoginHero').onclick = () => setScreen('login');
$('#backLandingBtn').onclick = () => setScreen('landing');

$('#loginPwToggle').onclick = () => {
  const inp = $('#loginPw');
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  $('#loginPwToggle').setAttribute('aria-label', show ? 'Sembunyikan password' : 'Lihat password');
};

$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const errEl = $('#loginErr');
  errEl.classList.add('hide');
  const identifier = $('#loginId').value.trim();
  const password = $('#loginPw').value;
  if (!identifier || !password) {
    errEl.textContent = 'Email/username dan password wajib diisi.';
    errEl.classList.remove('hide');
    return;
  }
  const btn = $('#loginSubmit');
  btn.disabled = true;
  btn.textContent = 'Memproses…';
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ identifier, password }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal masuk.');
    $('#loginPw').value = '';
    enterApp(data.user, data.mode);
  } catch (err) {
    errEl.textContent = err.message || 'Gagal masuk.';
    errEl.classList.remove('hide');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Masuk';
  }
});

async function logout() {
  if (pending() && !confirm('Masih ada perubahan yang sedang disimpan. Tetap keluar?')) return;
  try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }); } catch (e) {}
  S.authUser = null;
  S.rows = [];
  S.loaded = false;
  S.flt = {};
  S.q = '';
  $('#q').value = '';
  setScreen('landing');
}
$('#logoutBtn').onclick = logout;

function applyRoleUI() {
  const u = S.authUser;
  if (!u) return;
  S.user = u.name;
  const dh = isDeptHead();
  $('#userTxt').textContent = u.name;
  $('#userRoleTxt').textContent = dh ? 'Dept Head' : 'Account Manager';
  $('#userAv').textContent = (u.name || 'AM').trim().slice(0, 2).toUpperCase();

  $('#sideRoleTag').textContent = dh ? 'Dept Head Access' : 'Account Manager';
  $('#sideRoleName').textContent = u.name;
  $('#sideRoleDesc').textContent = dh
    ? 'Akses penuh seluruh AM & fitur drill-down per AM.'
    : `Portofolio khusus AM: ${u.amName}`;

  $('#navTeamBtn').classList.toggle('hide', !dh);
  $('#dhAmWrap').classList.toggle('hide', !dh);

  if (!dh && S.tab === 'team') S.tab = 'dash';
  if (!dh) {
    S.dim = 'klien';
  } else {
    S.dim = 'am';
  }
}

function enterApp(user, mode) {
  S.authUser = user;
  S.mode = mode || 'local';
  S.flt = {};
  S.q = '';
  $('#q').value = '';
  applyRoleUI();
  setScreen('app');
  setTab(S.tab || 'dash');
  skeleton();
  setStatus();
  pull();
}

/* ===================================================================
   API & antrean sinkronisasi
=================================================================== */
async function api(method, path, body) {
  const headers = { 'Content-Type': 'application/json', 'x-user': encodeURIComponent(S.user || 'anonim') };
  let res;
  try {
    res = await fetch('/api' + path, { method, headers, credentials: 'same-origin', body: body ? JSON.stringify(body) : undefined });
  } catch (e) {
    throw Object.assign(new Error('Tidak dapat terhubung ke server'), { net: true });
  }
  if (res.status === 401) {
    S.authUser = null;
    setScreen('login');
    throw new Error('Sesi berakhir. Silakan masuk kembali.');
  }
  let j = {}; try { j = await res.json(); } catch (e) {}
  if (!res.ok) throw Object.assign(new Error(j.error || res.statusText), { status: res.status, data: j });
  return j;
}

async function retrying(fn) {
  for (let i = 0; ; i++) {
    try { return await fn(); }
    catch (e) { if (!(e.net || e.status >= 500 || e.status === 429) || i >= 2) throw e; await sleep(1500 * (i + 1)); }
  }
}

const Q = { list: [], busy: false };
function enqueue(fn) { Q.list.push(fn); setStatus(); pump(); }
async function pump() {
  if (Q.busy) return; Q.busy = true;
  while (Q.list.length) { const fn = Q.list.shift(); try { await fn(); } catch (e) { console.error(e); } setStatus(); }
  Q.busy = false; setStatus();
}
const pending = () => Q.list.length + (Q.busy ? 1 : 0);
const failed = () => S.rows.filter(r => r._st === 'error');

function setStatus() {
  const el = $('#sync'), tx = $('#syncTxt'), n = pending(), bad = failed().length;
  const targetLabel = S.mode === 'db' ? 'Supabase' : S.mode === 'sheets' ? 'Google Sheets' : 'Mode Lokal (Excel)';
  let st, msg;
  if (S.loadError && !S.loaded) { st = 'error'; msg = 'Gagal memuat data'; }
  else if (!S.loaded) { st = 'idle'; msg = 'Memuat…'; }
  else if (n) { st = 'saving'; msg = `Menyimpan… (${n})`; }
  else if (bad) { st = 'error'; msg = `${bad} perubahan gagal`; }
  else {
    st = 'ok';
    msg = `${targetLabel}` + (S.lastSync ? ' · ' + S.lastSync.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '');
  }
  el.dataset.state = st;
  tx.textContent = msg;
  $('#syncRetry').classList.toggle('hide', st !== 'error' || !bad);
}
function retryFailed() { failed().forEach(r => { r._id.startsWith('tmp-') ? queueCreate(r) : queueUpdate(r); }); render(); }

/* ===================================================================
   Model baris
=================================================================== */
function indexRow(r) {
  r._miss = FIELDS.filter(f => f.k === 'nilai' ? typeof r.nilai !== 'number' : (r[f.k] === '' || r[f.k] == null)).map(f => f.k);
  r._s = (FIELDS.map(f => f.k === 'bulan' ? `${monthLabel(r.bulan)} ${r.bulan}` : f.k === 'nilai' ? '' : r[f.k]).join(' ') + ' ' + (r.nilai ?? '')).toLowerCase();
}
function applyArr(r, a) {
  r._id = a[0]; r._row = a[1];
  FIELDS.forEach((f, i) => { r[f.k] = a[i + 2]; });
  if (r._pend) for (const k of Object.keys(r._pend.changes)) { r[k] = r._pend.changes[k]; r._pend.base[k] = a[FIELDS.findIndex(f => f.k === k) + 2]; }
  indexRow(r);
}
const toRow = a => { const r = {}; applyArr(r, a); return r; };
const valuesOf = r => Object.fromEntries(FIELDS.map(f => [f.k, r[f.k]]));
const rowById = id => S.rows.find(r => r._id === id);

/* ===================================================================
   Memuat data & daftar pilihan
=================================================================== */
async function pull({ silent } = {}) {
  if (!silent) { $('#reload').disabled = true; S.loadError = ''; $('#globalErr').classList.add('hide'); }
  try {
    const d = await api('GET', '/data');
    S.rows = d.rows.map(toRow);
    S.loaded = true;
    S.loadError = '';
    S.mode = d.mode || S.mode;
    S.lastSync = new Date();
    S.sheet = d.sheet;
    $('#sheetName').textContent = d.mode === 'db' ? 'Database Supabase' : d.mode === 'sheets'
      ? `Google Sheets · tab "${d.sheet}"`
      : `${d.source || 'Data Dummy.xlsx'} · "${d.sheet}"`;
    buildLookups();
    populateDhAmSelect();
    render();
    setStatus();
    if (!silent) toast(`${NI.format(d.total)} baris dimuat`, 'ok');
  } catch (e) {
    S.loadError = e.message;
    if (!S.loaded) {
      $('#globalErrMsg').textContent = e.message;
      $('#globalErr').classList.remove('hide');
      $('#counter').textContent = '';
      showEmpty(`<b>Gagal memuat data</b>${esc(e.message)}<br><br><button class="btn primary sm" id="retryLoad">Coba lagi</button>`);
      $('#retryLoad').onclick = () => pull();
      $('#thead').innerHTML = '';
      $('#tbody').innerHTML = '';
    } else if (!silent) {
      toast('Gagal memuat ulang: ' + e.message, 'error');
    }
    setStatus();
  } finally {
    $('#reload').disabled = false;
  }
}

$('#globalErrRetry').onclick = () => pull();

function populateDhAmSelect() {
  if (!isDeptHead()) return;
  const sel = $('#dhAmSelect');
  const ams = S.lk.list.am || [];
  const cur = S.flt.am || '';
  sel.innerHTML = `<option value="">Semua AM (${ams.length})</option>` +
    ams.map(a => `<option value="${esc(a)}">${esc(a)}</option>`).join('');
  sel.value = cur;
}

$('#dhAmSelect').onchange = e => {
  S.flt.am = e.target.value;
  S.page = 1;
  render();
};

const mode = m => { let b = null, bn = 0; for (const [k, n] of m) if (n > bn) { b = k; bn = n; } return b; };
function buildLookups() {
  const vals = {}, subProd = {}, prodRev = {}, cust = {};
  FIELDS.forEach(f => { vals[f.k] = new Map(); });
  const bump = (o, a, b) => { const m = o[a] || (o[a] = new Map()); m.set(b, (m.get(b) || 0) + 1); };
  for (const r of S.rows) {
    for (const f of FIELDS) { const v = r[f.k]; if (f.k !== 'nilai' && f.k !== 'bulan' && v !== '' && v != null) vals[f.k].set(v, (vals[f.k].get(v) || 0) + 1); }
    if (r.subproduk && r.produk) bump(subProd, r.subproduk, r.produk);
    if (r.produk && r.revenue) bump(prodRev, r.produk, r.revenue);
    if (r.klien) for (const k of ['approach', 'bumn', 'segmen']) if (r[k]) bump(cust, r.klien + '\u0000' + k, r[k]);
  }
  const L = { vals, subProd: {}, prodRev: {}, cust: {}, list: {} };
  for (const k in subProd) L.subProd[k] = mode(subProd[k]);
  for (const k in prodRev) L.prodRev[k] = mode(prodRev[k]);
  for (const key in cust) { const [name, f] = key.split('\u0000'); (L.cust[name] || (L.cust[name] = {}))[f] = mode(cust[key]); }
  FIELDS.forEach(f => { L.list[f.k] = [...vals[f.k].keys()].sort(COL.compare); });
  S.lk = L;
}

/* ===================================================================
   Filter + pencarian
=================================================================== */
const tokens = () => S.q.toLowerCase().split(/\s+/).filter(Boolean);
function computeView() {
  const toks = tokens(), act = Object.entries(S.flt).filter(([, v]) => v !== '');
  const counts = {}; FILTERS.forEach(k => { counts[k] = new Map(); });
  const list = []; let incTotal = 0;
  for (const r of S.rows) {
    if (r._miss.length) incTotal++;
    if (S.inc && !r._miss.length) continue;
    if (toks.length) { let ok = true; for (const t of toks) if (!r._s.includes(t)) { ok = false; break; } if (!ok) continue; }
    let nf = 0, fk = null;
    for (const [k, v] of act) if (r[k] !== v) { if (++nf > 1) break; fk = k; }
    if (nf === 0) { list.push(r); for (const k of FILTERS) { const m = counts[k], x = r[k]; m.set(x, (m.get(x) || 0) + 1); } }
    else if (nf === 1) { const m = counts[fk], x = r[fk]; m.set(x, (m.get(x) || 0) + 1); }
  }
  const { k, dir } = S.sort;
  if (!(k === '_row' && dir === 1)) {
    const key = k === 'nilai' ? r => typeof r.nilai === 'number' ? r.nilai : -Infinity : k === '_row' ? r => r._row ?? Infinity : null;
    list.sort(key ? (a, b) => (key(a) - key(b)) * dir || 0 : (a, b) => COL.compare(String(a[k] ?? ''), String(b[k] ?? '')) * dir);
  } else list.sort((a, b) => (a._row ?? Infinity) - (b._row ?? Infinity));
  S.view = { list, counts, total: S.rows.length, incTotal };
}
const activeCount = () => Object.values(S.flt).filter(v => v !== '').length + (S.inc ? 1 : 0) + (S.q.trim() ? 1 : 0);

/* ===================================================================
   Render Orchestrator
=================================================================== */
let raf = 0;
function render() { cancelAnimationFrame(raf); raf = requestAnimationFrame(renderNow); }
function renderNow() {
  if (!S.loaded) return;
  computeView();
  renderScopeBanner();
  renderFilters();
  renderCounter();
  if (isDeptHead() && $('#dhAmSelect').value !== (S.flt.am || '')) {
    $('#dhAmSelect').value = S.flt.am || '';
  }
  const badge = $('#navDataBadge');
  badge.textContent = NI.format(S.view.incTotal);
  badge.hidden = !S.view.incTotal;

  if (S.tab === 'data') renderTable();
  else if (S.tab === 'customers') renderCustomerIntel();
  else if (S.tab === 'etl') renderEtlInfo();
  else if (S.tab === 'dash') renderDash();
  else if (S.tab === 'biz') renderBiz();
  else if (S.tab === 'team') renderTeam();
  else if (S.tab === 'audit') renderAudit();
  setStatus();
}

function renderScopeBanner() {
  const el = $('#scopeBanner');
  if (!S.authUser) { el.classList.add('hide'); return; }
  if (isDeptHead() && S.flt.am) {
    el.innerHTML = `<span><b>Mode Drill-Down Dept Head:</b> Menampilkan data dan analitik khusus AM <b>${esc(S.flt.am)}</b>.</span><button type="button" class="btn ghost sm" id="clearDhAm">Tampilkan Semua AM</button>`;
    el.classList.remove('hide');
    $('#clearDhAm').onclick = () => { S.flt.am = ''; S.page = 1; render(); };
  } else if (!isDeptHead()) {
    el.innerHTML = `<span><b>Portofolio Account Manager:</b> Data dibatasi pada akun <b>${esc(S.authUser.amName)}</b> (${NI.format(S.rows.length)} baris).</span>`;
    el.classList.remove('hide');
  } else {
    el.classList.add('hide');
  }
}

function renderFilters() {
  const box = $('#filters');
  if (!box.children.length) {
    box.innerHTML = FILTERS.map(k => `<label class="flt ${MORE.has(k) ? 'more' : ''}" data-k="${k}"><span>${FB[k].l}</span><select data-flt="${k}"></select></label>`).join('');
    box.onchange = e => { const k = e.target.dataset.flt; if (k) { S.flt[k] = e.target.value; S.page = 1; render(); } };
  }
  for (const k of FILTERS) {
    const wrap = $(`.flt[data-k="${k}"]`, box);
    if (k === 'am' && !isDeptHead()) { wrap.classList.add('hide'); continue; }
    wrap.classList.remove('hide');
    const sel = $(`select[data-flt="${k}"]`, box), cur = S.flt[k] || '', m = S.view.counts[k];
    let keys = [...m.keys()].filter(x => x !== '' && x != null);
    if (cur && !keys.includes(cur)) keys.push(cur);
    keys = k === 'bulan' ? keys.sort() : keys.sort(COL.compare);
    const sig = cur + '|' + keys.map(x => x + ':' + (m.get(x) || 0)).join(',');
    if (sel._sig !== sig) {
      sel.innerHTML = `<option value="">Semua</option>` + keys.map(x => `<option value="${esc(x)}" ${x === cur ? 'selected' : ''}>${esc(k === 'bulan' ? monthLabel(x) : x)} (${NI.format(m.get(x) || 0)})</option>`).join('');
      sel.value = cur; sel._sig = sig;
    }
    wrap.classList.toggle('act', !!cur);
  }
  if ([...MORE].some(k => S.flt[k])) $('#toolbar').classList.add('show-more');
  $('#moreBtn').textContent = $('#toolbar').classList.contains('show-more') ? 'Filter lainnya ▴' : 'Filter lainnya ▾';
  const n = activeCount();
  $('#resetBtn').disabled = !n; $('#resetCount').textContent = n; $('#resetCount').classList.toggle('hide', !n);
  $('#incCount').textContent = NI.format(S.view.incTotal); $('#incCount').classList.toggle('hide', !S.view.incTotal);
  $('#qClear').classList.toggle('hide', !S.q);
}

function renderCounter() {
  const n = S.view.list.length, t = S.view.total, size = S.size, np = Math.max(1, Math.ceil(n / size));
  S.page = Math.min(Math.max(1, S.page), np);
  const a = n ? (S.page - 1) * size + 1 : 0, b = Math.min(n, S.page * size);
  $('#counter').innerHTML = n === t
    ? `<b>${NI.format(t)}</b> baris data`
    : `<b>${NI.format(n)}</b> dari ${NI.format(t)} baris cocok dengan filter`;
  $('#pagerInfo').textContent = n ? `Menampilkan ${NI.format(a)}–${NI.format(b)} dari ${NI.format(n)} baris` : 'Tidak ada baris';
  $('#pTotal').textContent = NI.format(np); $('#pInput').value = S.page;
  $('#pFirst').disabled = $('#pPrev').disabled = S.page <= 1; $('#pNext').disabled = $('#pLast').disabled = S.page >= np;
}

const ICON = {
  edit: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  copy: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>',
  del: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v5M14 11v5"/></svg>',
};

const VIS = () => FIELDS.filter(f => !S.hide.has(f.k));
function renderHead() {
  const { k, dir } = S.sort;
  const th = (key, label, cls = '') => `<th class="${cls}" data-sort="${key}" aria-sort="${k === key ? (dir === 1 ? 'ascending' : 'descending') : 'none'}">${label}${k === key ? `<span class="ar">${dir === 1 ? '▲' : '▼'}</span>` : ''}</th>`;
  $('#thead').innerHTML = '<tr>' + th('_row', '#', 'c-no') + VIS().map(f => th(f.k, f.l, f.k === 'nilai' ? 'num' : '')).join('') + '<th class="c-act nosort">Aksi</th></tr>';
}
function hl(text) {
  const toks = tokens(); const s = String(text ?? '');
  if (!toks.length) return esc(s);
  const re = new RegExp('(' + toks.map(reEsc).join('|') + ')', 'ig');
  return s.split(re).map((p, i) => i % 2 ? `<mark>${esc(p)}</mark>` : esc(p)).join('');
}
function cellHtml(r, f) {
  const v = r[f.k];
  if (f.k === 'nilai') {
    if (typeof v === 'number') return `<td class="num nil" title="Klik untuk mengubah nilai">${NF.format(v)}</td>`;
    return `<td class="num nil miss" title="${v ? 'Nilai bukan angka — klik untuk memperbaiki' : 'Belum diisi — klik untuk mengisi'}">${v ? esc(v) : '—'}</td>`;
  }
  if (v === '' || v == null) return `<td class="miss" title="Belum diisi">—</td>`;
  if (f.k === 'bulan') return `<td>${hl(monthLabel(v))}</td>`;
  if (f.k === 'tipe') return `<td><span class="tg ${/target/i.test(v) ? 't' : 'a'}">${hl(v)}</span></td>`;
  if (f.k === 'klien') return `<td class="cust" title="${esc(v)}">${hl(v)}</td>`;
  return `<td>${hl(v)}</td>`;
}
function renderTable() {
  renderHead();
  const { list } = S.view, n = list.length, a = (S.page - 1) * S.size, rows = list.slice(a, a + S.size);
  const empty = $('#empty');
  if (!n) {
    $('#tbody').innerHTML = '';
    showEmpty(S.rows.length ? '<b>Tidak ada data yang cocok</b>Coba kata kunci lain atau reset filter.<br><br><button class="btn ghost" id="emptyReset">Reset Filter</button>' : '<b>Belum ada data</b>Klik “Tambah Data” untuk menambahkan baris pertama.');
    const b = $('#emptyReset'); if (b) b.onclick = resetFilters;
    return;
  }
  empty.classList.add('hide');
  $('#tbody').innerHTML = rows.map(r => {
    const st = r._st, tmp = String(r._id).startsWith('tmp-');
    const stTag = st === 'saving' || st === 'queued' ? '<span class="rs sv">menyimpan</span>' : st === 'error' ? `<button class="link rs er" data-act="retry" title="${esc(r._err || '')}">gagal · ulangi</button>` : '';
    return `<tr data-id="${esc(r._id)}" class="${st ? 'st-' + st : ''} ${S.flash.has(r._id) ? 'new' : ''}">
      <td class="c-no" data-label="Baris">${r._row ?? '…'}${stTag}</td>${VIS().map(f => cellHtml(r, f).replace('<td', `<td data-label="${f.l}"`)).join('')}
      <td class="c-act"><button class="ib" data-act="edit" title="Edit" aria-label="Edit baris">${ICON.edit}</button><button class="ib" data-act="dup" title="Duplikat sebagai baris baru" aria-label="Duplikat baris">${ICON.copy}</button><button class="ib del" data-act="del" title="Hapus" aria-label="Hapus baris" ${tmp ? 'disabled' : ''}>${ICON.del}</button></td></tr>`;
  }).join('');
}
function showEmpty(html) { const e = $('#empty'); e.innerHTML = html; e.classList.remove('hide'); }

function skeleton() {
  $('#thead').innerHTML = '<tr>' + '<th>&nbsp;</th>'.repeat(8) + '</tr>';
  $('#tbody').innerHTML = Array.from({ length: 8 }, () => '<tr class="sk">' + '<td><i></i></td>'.repeat(8) + '</tr>').join('');
}

function renderColMenu() {
  $('#colMenu').innerHTML = FIELDS.map(f => `<label class="mi"><input type="checkbox" data-col="${f.k}" ${S.hide.has(f.k) ? '' : 'checked'}> ${f.l}</label>`).join('');
}
$('#colBtn').onclick = e => { e.stopPropagation(); renderColMenu(); const m = $('#colMenu'); m.classList.toggle('hide'); $('#colBtn').setAttribute('aria-expanded', !m.classList.contains('hide')); };
$('#colMenu').onclick = e => e.stopPropagation();
$('#colMenu').onchange = e => {
  const k = e.target.dataset.col; if (!k) return;
  e.target.checked ? S.hide.delete(k) : S.hide.add(k);
  if (S.hide.size >= FIELDS.length) { S.hide.delete(k); e.target.checked = true; return; }
  store.set('hidecols', JSON.stringify([...S.hide])); render();
};

$('#thead').addEventListener('click', e => {
  const th = e.target.closest('th[data-sort]'); if (!th) return; const k = th.dataset.sort;
  if (S.sort.k === k) { if (S.sort.dir === 1) S.sort.dir = -1; else S.sort = { k: '_row', dir: 1 }; } else S.sort = { k, dir: k === 'nilai' ? -1 : 1 };
  S.page = 1; render();
});
$('#tbody').addEventListener('click', e => {
  const btn = e.target.closest('[data-act]'), tr = e.target.closest('tr'); if (!tr) return;
  const r = rowById(tr.dataset.id); if (!r) return;
  if (btn) {
    const a = btn.dataset.act;
    if (a === 'edit') openForm('edit', r); else if (a === 'dup') openForm('add', r, true); else if (a === 'del') removeRow(r); else if (a === 'retry') { String(r._id).startsWith('tmp-') ? queueCreate(r) : queueUpdate(r); render(); }
    return;
  }
  const td = e.target.closest('td.nil'); if (td && !td.querySelector('input')) inlineNilai(td, r);
});
$('#tbody').addEventListener('dblclick', e => { if (e.target.closest('button,td.nil,input')) return; const tr = e.target.closest('tr'); const r = tr && rowById(tr.dataset.id); if (r) openForm('edit', r); });

function inlineNilai(td, r) {
  const old = typeof r.nilai === 'number' ? r.nilai : (r.nilai || '');
  td.innerHTML = `<input class="inl" inputmode="decimal" aria-label="Nilai (Rp Juta)" value="${old === '' ? '' : esc(String(old).replace('.', ','))}">`;
  const inp = $('input', td); inp.focus(); inp.select(); let done = false;
  const finish = ok => {
    if (done) return; done = true;
    if (ok) {
      const txt = inp.value.trim();
      if (txt === '') { if (old !== '') editRow(r, { nilai: '' }); }
      else { const v = parseNum(txt); if (v === null) toast(`“${txt}” bukan angka yang valid`, 'error'); else if (v !== old) editRow(r, { nilai: v }); }
    }
    render();
  };
  inp.onkeydown = ev => { if (ev.key === 'Enter') finish(true); else if (ev.key === 'Escape') finish(false); };
  inp.onblur = () => finish(true);
}

/* ===================================================================
   Operasi data
=================================================================== */
function mergePend(old, nw) { return { changes: { ...old.changes, ...(nw ? nw.changes : {}) }, base: { ...(nw ? nw.base : {}), ...old.base } }; }

function editRow(r, changes) {
  const p = r._pend || (r._pend = { changes: {}, base: {} });
  for (const [k, v] of Object.entries(changes)) { if (String(r[k]) === String(v)) continue; if (!(k in p.base)) p.base[k] = r[k]; p.changes[k] = v; r[k] = v; }
  for (const k of Object.keys(p.changes)) if (String(p.changes[k]) === String(p.base[k])) { delete p.changes[k]; delete p.base[k]; }
  if (!Object.keys(p.changes).length) { r._pend = null; indexRow(r); render(); return; }
  indexRow(r);
  if (!String(r._id).startsWith('tmp-')) queueUpdate(r); else if (r._st !== 'saving') { r._pend = null; }
  render();
}
function queueUpdate(r) {
  if (r._q) return; r._q = true; r._st = 'queued';
  enqueue(async () => {
    r._q = false; const p = r._pend;
    if (!p) { r._st = null; render(); return; }
    r._pend = null; r._st = 'saving'; render();
    try {
      const res = await retrying(() => api('PATCH', '/rows/' + r._id, { changes: p.changes, base: p.base }));
      applyArr(r, res.row); r._st = null; r._err = '';
      if (r._pend) queueUpdate(r);
    } catch (e) {
      if (e.status === 409) { r._pend = null; applyArr(r, e.data.row); r._st = null; toast(e.message + ' Menampilkan nilai terbaru.', 'warn'); }
      else if (e.status === 404) { S.rows = S.rows.filter(x => x !== r); toast('Baris sudah tidak ada.', 'warn'); }
      else { r._pend = mergePend(p, r._pend); r._st = 'error'; r._err = e.message; toast('Gagal menyimpan: ' + e.message, 'error'); }
    }
    render();
  });
}
function queueCreate(r) {
  r._st = 'queued';
  enqueue(async () => {
    r._pend = null; r._st = 'saving'; render();
    try {
      const res = await retrying(() => api('POST', '/rows', { values: valuesOf(r) }));
      applyArr(r, res.row); r._st = null; r._err = '';
      setTimeout(() => { S.flash.delete(r._id); }, 2500);
      if (r._pend) queueUpdate(r);
    } catch (e) { r._st = 'error'; r._err = e.message; toast('Gagal menambah baris: ' + e.message, 'error'); }
    render();
  });
}
function addRow(values) {
  const r = { _id: 'tmp-' + uid(), _row: null, ...values }; indexRow(r); S.rows.push(r); S.flash.add(r._id);
  S.sort = { k: '_row', dir: -1 }; S.page = 1;
  queueCreate(r);
  const shown = rowPasses(r);
  render();
  return shown;
}
function rowPasses(r) {
  const toks = tokens(); if (toks.some(t => !r._s.includes(t))) return false;
  if (S.inc && !r._miss.length) return false;
  return Object.entries(S.flt).every(([k, v]) => !v || r[k] === v);
}
function removeRow(r) {
  if (String(r._id).startsWith('tmp-')) return;
  S.rows = S.rows.filter(x => x !== r); r._del = 'pending'; render();
  enqueue(async () => {
    if (r._undo) { r._undo = false; r._del = null; return; }
    r._inflight = true;
    try { await retrying(() => api('DELETE', '/rows/' + r._id)); r._del = 'done'; if (r._undo) { r._undo = false; await doRestore(r); } }
    catch (e) { if (e.status !== 404) { S.rows.push(r); r._del = null; toast('Gagal menghapus: ' + e.message, 'error'); } }
    r._inflight = false; render();
  });
  toast('Baris dihapus', 'ok', { label: 'Urungkan', fn: () => undoRemove(r) });
}
async function doRestore(r) {
  try { await retrying(() => api('POST', `/rows/${r._id}/restore`)); r._del = null; if (!S.rows.includes(r)) S.rows.push(r); }
  catch (e) { toast('Gagal memulihkan: ' + e.message, 'error'); }
}
function undoRemove(r) {
  if (r._del === 'pending') { r._undo = true; S.rows.push(r); r._del = null; render(); toast('Penghapusan dibatalkan', 'ok'); }
  else if (r._del === 'done') { enqueue(async () => { await doRestore(r); render(); }); toast('Baris dipulihkan', 'ok'); }
}

function resetFilters() { S.q = ''; $('#q').value = ''; S.flt = {}; S.inc = false; $('#incomplete').checked = false; S.page = 1; render(); }

/* ===================================================================
   Form tambah / edit
=================================================================== */
let F = { mode: 'add', row: null, ack: false };
const dlg = $('#dlg'), frm = $('#frm');
const el = k => $('#f_' + k), newEl = k => $('#n_' + k);
function fv(k) { const e = el(k); if (!e) return ''; return e.value === '__new__' ? newEl(k).value.trim() : e.value.trim(); }
function setFv(k, v) {
  const e = el(k); if (!e) return; v = v == null ? '' : String(v);
  if (e.tagName === 'SELECT') { if (v && ![...e.options].some(o => o.value === v)) e.add(new Option(v, v)); e.value = v; newEl(k).classList.add('hide'); }
  else e.value = v;
}
function fillSelect(k, list, cur) {
  const e = el(k), f = FB[k]; list = [...list]; if (cur && !list.includes(cur)) list.push(cur);
  e.innerHTML = `<option value="">Pilih ${f.l}…</option>` + list.map(x => `<option value="${esc(x)}">${esc(x)}</option>`).join('') + '<option value="__new__">＋ Tambah nilai baru…</option>';
  e.value = cur || '';
}
function buildForm() {
  $('#frmBody').innerHTML = SECS.map(([t, ks]) => `<div class="sec"><h3>${t}</h3><div class="sg">${ks.map(k => {
    const f = FB[k], id = 'f_' + k;
    let ctl;
    if (f.t === 'combo') ctl = `<input id="${id}" list="dl_${k}" autocomplete="off" placeholder="Ketik atau pilih ${f.l}"><datalist id="dl_${k}">${(S.lk.list[k] || []).map(x => `<option value="${esc(x)}">`).join('')}</datalist>`;
    else if (f.t === 'select') ctl = `<select id="${id}"></select><input id="n_${k}" class="hide" placeholder="Ketik ${f.l} baru" style="margin-top:6px">`;
    else if (f.t === 'month') ctl = `<input id="${id}" type="month" min="2000-01" max="2100-12">`;
    else ctl = `<div class="inp-sfx"><input id="${id}" inputmode="decimal" placeholder="contoh: 1.250,5"><em>Rp juta</em></div>`;
    return `<label class="fld ${k === 'klien' ? 'full' : ''}" data-k="${k}"><span>${f.l}</span>${ctl}<small id="h_${k}" class="h"></small></label>`;
  }).join('')}</div></div>`).join('');
  FIELDS.filter(f => f.t === 'select').forEach(f => fillSelect(f.k, S.lk.list[f.k] || [], ''));
}
function hint(k, txt, cls = 'h') { const h = $('#h_' + k); if (h) { h.textContent = txt || ''; h.className = cls; } }
function cascade(changed) {
  const L = S.lk, rev = fv('revenue'), prod = fv('produk'), sub = fv('subproduk');
  if (changed === 'subproduk' && sub && L.subProd[sub]) { setFv('produk', L.subProd[sub]); if (L.prodRev[L.subProd[sub]]) setFv('revenue', L.prodRev[L.subProd[sub]]); }
  else if (changed === 'produk' && prod) { if (L.prodRev[prod]) setFv('revenue', L.prodRev[prod]); if (sub && L.subProd[sub] !== prod) setFv('subproduk', ''); }
  else if (changed === 'revenue' && rev && prod && L.prodRev[prod] && L.prodRev[prod] !== rev) { setFv('produk', ''); setFv('subproduk', ''); }
  const rv = fv('revenue'), pr = fv('produk');
  const prods = (L.list.produk || []).filter(p => !rv || !L.prodRev[p] || L.prodRev[p] === rv);
  const subs = (L.list.subproduk || []).filter(s => pr ? L.subProd[s] === pr : (!rv || L.prodRev[L.subProd[s]] === rv));
  if (changed !== 'produk') fillSelect('produk', prods, fv('produk'));
  if (changed !== 'subproduk') fillSelect('subproduk', subs, fv('subproduk'));
  if (changed === 'produk') fillSelect('subproduk', subs, fv('subproduk'));
  if (changed === 'subproduk') fillSelect('produk', prods, fv('produk'));
}
function customerChanged() {
  const v = fv('klien'), info = S.lk.cust[v];
  if (info) { ['approach', 'bumn', 'segmen'].forEach(k => info[k] && setFv(k, info[k])); hint('klien', 'Customer sudah ada — Approach, BUMN Group, dan Segment terisi otomatis.'); }
  else if (v) hint('klien', 'Customer baru — lengkapi data pelanggan di bawah.', 'w'); else hint('klien', '');
}
function amChanged() {
  if (!isDeptHead()) return;
  const v = fv('am');
  hint('am', v && S.lk.vals && S.lk.vals.am && !S.lk.vals.am.has(v) ? 'Nama AM baru — belum ada di data. Pastikan ejaan sudah benar.' : '', 'w');
}

function openForm(mode, row, dup) {
  F = { mode, row: mode === 'edit' ? row : null, ack: false };
  buildForm();
  const edit = mode === 'edit';
  $('#dlgTitle').textContent = edit ? 'Edit Data' : dup ? 'Duplikat Data' : 'Tambah Data';
  $('#dlgSub').textContent = edit ? `Baris ${row._row ?? '—'} · perubahan otomatis tersimpan.` : dup ? 'Salinan dari baris yang dipilih. Ubah Bulan, Tipe, atau Nilai lalu simpan.' : 'Isi atribut yang tersedia; format tanggal dan angka tetap divalidasi.';
  $('#frmMore').classList.toggle('hide', edit); $('#frmSave').textContent = edit ? 'Simpan Perubahan' : 'Simpan';
  $('#frmErr').classList.add('hide');
  if (row) FIELDS.forEach(f => { const v = row[f.k]; setFv(f.k, f.k === 'bulan' ? (v || '').slice(0, 7) : f.k === 'nilai' ? (v === '' || v == null ? '' : String(v).replace('.', ',')) : v); });
  if (!isDeptHead() && S.authUser) {
    setFv('am', S.authUser.amName);
    el('am').readOnly = true;
    hint('am', 'Terisi otomatis sesuai akun AM Anda.');
  } else if (isDeptHead() && !row && S.flt.am) {
    setFv('am', S.flt.am);
  }
  cascade(null); amChanged(); if (row) hint('klien', '');
  dlg.showModal();
  setTimeout(() => (edit ? el('nilai') : dup ? el('bulan') : el('klien')).focus(), 30);
}
frm.addEventListener('input', e => {
  F.ack = false; const fld = e.target.closest('.fld'); if (!fld) return; fld.classList.remove('bad');
  const k = fld.dataset.k; if ($('#h_' + k).classList.contains('e')) hint(k, '');
  if (k === 'klien') customerChanged(); else if (k === 'am') amChanged();
});
frm.addEventListener('change', e => {
  const fld = e.target.closest('.fld'); if (!fld) return; const k = fld.dataset.k, e2 = el(k);
  fld.classList.remove('bad'); if ($('#h_' + k).classList.contains('e')) hint(k, '');
  if (e2.tagName === 'SELECT') {
    const isNew = e2.value === '__new__'; newEl(k).classList.toggle('hide', !isNew); if (isNew) newEl(k).focus();
  }
  if (['revenue', 'produk', 'subproduk'].includes(k)) cascade(k);
});
function readForm() {
  const v = {}, errs = {};
  for (const f of FIELDS) {
    const raw = fv(f.k);
    if (raw === '') { v[f.k] = ''; continue; }
    if (f.t === 'num') { const n = parseNum(raw); if (n === null) errs[f.k] = 'Masukkan angka yang valid (contoh 1.250,5)'; else v[f.k] = n; }
    else if (f.t === 'month') { if (!/^\d{4}-\d{2}$/.test(raw)) errs[f.k] = 'Pilih bulan yang valid'; else v[f.k] = monthEnd(raw); }
    else v[f.k] = raw.replace(/\s+/g, ' ');
  }
  if (!FIELDS.some(f => f.k !== 'am' && v[f.k] !== '' && v[f.k] != null)) errs._empty = 'Isi minimal satu atribut bisnis selain Nama AM.';
  return { v, errs };
}
function submitForm(more) {
  const { v, errs } = readForm();
  $$('.fld', frm).forEach(x => { const k = x.dataset.k; x.classList.toggle('bad', !!errs[k]); if (errs[k]) hint(k, errs[k], 'e'); else if (!['klien', 'am'].includes(k)) hint(k, ''); });
  const ek = Object.keys(errs);
  if (ek.length) { $('#frmErr').textContent = errs._empty || `${ek.length} kolom perlu diperbaiki`; $('#frmErr').classList.remove('hide'); if (ek[0] !== '_empty') (el(ek[0]) || {}).focus?.(); return; }
  $('#frmErr').classList.add('hide');
  if (F.mode === 'edit') {
    const r = F.row, diff = {}; for (const f of FIELDS) if (String(r[f.k]) !== String(v[f.k])) diff[f.k] = v[f.k];
    dlg.close(); if (!Object.keys(diff).length) return toast('Tidak ada perubahan', 'ok');
    editRow(r, diff); return toast(`${Object.keys(diff).length} kolom diperbarui`, 'ok');
  }
  if (!F.ack) {
    const d = S.rows.find(r => r.am === v.am && r.klien === v.klien && r.produk === v.produk && r.subproduk === v.subproduk && r.bulan === v.bulan && r.tipe === v.tipe);
    if (d) { F.ack = true; $('#frmErr').textContent = `Kombinasi yang sama sudah ada${d._row ? ' di baris ' + d._row : ''}. Klik simpan lagi untuk tetap menambahkan.`; $('#frmErr').classList.remove('hide'); return; }
  }
  const shown = addRow(v);
  if (more) { setFv('nilai', ''); F.ack = false; el('nilai').focus(); toast('Baris ditambahkan — lanjut isi data berikutnya', 'ok'); }
  else { dlg.close(); }
  if (!more) toast(shown ? 'Baris baru ditambahkan' : 'Baris ditambahkan, tetapi tidak tampil karena filter aktif', shown ? 'ok' : 'warn', shown ? null : { label: 'Reset Filter', fn: resetFilters });
}
let submitter = null;
frm.addEventListener('submit', e => { e.preventDefault(); submitForm((e.submitter || submitter || {}).value === 'more'); });
$('#dlgClose').onclick = $('#frmCancel').onclick = () => dlg.close();
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });

function ask({ title, sub, label, type = 'text', value = '' }) {
  return new Promise(res => {
    const d = $('#ask'); $('#askTitle').textContent = title; $('#askSub').textContent = sub || ''; $('#askLabel').textContent = label;
    const i = $('#askInput'); i.type = type; i.value = value;
    d.onclose = () => res(d.returnValue === 'ok' ? i.value.trim() : '');
    d.returnValue = ''; d.showModal(); i.focus();
  });
}

$('#userBtn').onclick = () => {
  if (!S.authUser) return;
  toast(`Akun aktif: ${S.authUser.name} (${isDeptHead() ? 'Dept Head' : 'AM'})`, 'ok');
};

/* ===================================================================
   Customer Intelligence & ETL workspace
=================================================================== */
function renderCustomerIntel() {
  const visibleKeys = new Set(S.view.list.filter(r => r.klien && String(r.klien).trim()).map(r => String(r.klien).trim().toLocaleLowerCase('id-ID')));
  const customers = new Map();
  // First-seen dan penanda RKAP dihitung dari seluruh histori, tidak berubah saat filter periode aktif.
  for (const r of S.rows) {
    if (!r.klien || !String(r.klien).trim()) continue;
    const key = String(r.klien).trim().toLocaleLowerCase('id-ID');
    if (!customers.has(key)) customers.set(key, { name: String(r.klien).trim(), rows: [], rkapNew: false, rkapValues: new Set(), months: [] });
    const c = customers.get(key); c.rows.push(r);
    if (r.rkap26) c.rkapValues.add(String(r.rkap26).trim());
    if (/^new$/i.test(String(r.rkap26 || '').trim())) c.rkapNew = true;
    if (r.bulan) c.months.push(String(r.bulan).slice(0, 7));
  }
  const list = [...customers.entries()].filter(([key]) => visibleKeys.has(key)).map(([, c]) => ({ ...c, firstSeen: c.months.length ? c.months.sort()[0] : '' }));
  const firstSeenPeriod = list.filter(c => c.firstSeen && c.firstSeen.startsWith('2026')).length;
  const historicalExisting = list.filter(c => c.firstSeen && c.firstSeen < '2026-01').length;
  const rkapNew = list.filter(c => c.rkapNew).length;
  const cards = [
    ['Total customer unik', list.length, 'Nama customer dinormalisasi dengan trim dan huruf besar/kecil.'],
    ['Penanda RKAP 2026 = New', rkapNew, 'Customer dengan minimal satu baris bertanda RKAP 2026 = New.'],
    ['First-seen pada 2026', firstSeenPeriod, 'Kemunculan paling awal dalam seluruh data yang tersedia; bukan bukti customer baru bagi perusahaan.'],
    ['First-seen sebelum 2026', historicalExisting, historicalExisting ? 'Kemunculan pertama pada data sebelum 2026.' : 'Belum ada riwayat sebelum 2026 pada rentang data yang tersedia.'],
  ];
  $('#customerKpis').innerHTML = cards.map(([t,v,d]) => `<article class="kpi"><small>${esc(t)}</small><strong>${NI.format(v)}</strong><em>${esc(d)}</em></article>`).join('');
  const sorted = list.sort((a,b) => a.name.localeCompare(b.name, 'id'));
  const renderRkapTag = value => {
    const status = String(value).trim().toLowerCase();
    const kind = status === 'yes' ? 'yes' : status === 'no' ? 'no' : status === 'new' ? 'new' : '';
    return `<span class="rkap-tag ${kind}">${esc(value)}</span>`;
  };
  $('#customerTbl').innerHTML = `<div class="twrap"><table><thead><tr><th>Customer</th><th>RKAP 2026</th><th>First-seen dalam data</th><th>Jumlah baris histori</th></tr></thead><tbody>${sorted.slice(0,300).map(c=>{const values=c.rkapNew?['New']:[...c.rkapValues];return `<tr><td>${esc(c.name)}</td><td>${values.length?`<span class="rkap-tags">${values.map(renderRkapTag).join('')}</span>`:'—'}</td><td>${c.firstSeen ? monthLabel(c.firstSeen) : '—'}</td><td>${NI.format(c.rows.length)}</td></tr>`;}).join('')}</tbody></table></div>${sorted.length>300?`<p class="muted">Menampilkan 300 dari ${NI.format(sorted.length)} customer.</p>`:''}`;
}
function renderEtlInfo() {
  $('#etlSourceMode').textContent = S.mode === 'db' ? 'Publikasi tujuan: database Supabase' : S.mode === 'sheets' ? 'Publikasi tujuan: Google Sheets' : 'Mode lokal: penyimpanan JSON';
}
const csvParse = text => {
  const first=text.split(/\r?\n/,1)[0]||'';let commas=0,semis=0,q=false;for(let i=0;i<first.length;i++){if(first[i]==='"'&&first[i+1]==='"'){i++;continue;}if(first[i]==='"')q=!q;else if(!q&&first[i]===',')commas++;else if(!q&&first[i]===';')semis++;}const delimiter=semis>commas?';':',';
  const out=[]; let row=[], cell='', quoted=false;
  for(let i=0;i<text.length;i++){const c=text[i],n=text[i+1]; if(c==='"'&&quoted&&n==='"'){cell+='"';i++;} else if(c==='"'){quoted=!quoted;} else if(c===delimiter&&!quoted){row.push(cell);cell='';} else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&n==='\n')i++;row.push(cell);if(row.some(x=>String(x).trim()))out.push(row);row=[];cell='';} else cell+=c;}
  row.push(cell);if(row.some(x=>String(x).trim()))out.push(row);return out;
};
const ETL_ALIASES = {am:['nama am (updated)','nama am','account manager'],klien:['customer','klien','client'],approach:['customer approach'],bumn:['bumn group','bumn/bumn grup/ non bumn','bumn/bumn grup/non bumn'],segmen:['segment customer'],revenue:['revenue stream (new)','revenue stream'],produk:['product'],subproduk:['current sub product','sub product'],rkap25:['rkap 2025'],rkap26:['rkap 2026'],opty:['opty type'],bulan:['bulan','month','periode'],tipe:['tipe','type'],nilai:['nilai (rp juta)','nilai','value']};
function normalizeHeader(s){return String(s||'').toLowerCase().replace(/\s+/g,' ').trim();}
const monthHeader = s => Normalize.month(s);
let etlPreview = [], etlSourceRows = 0, etlErrorCount = 0, etlDuplicateCount = 0;
$('#etlFile')?.addEventListener('change', async e => {
  const file=e.target.files?.[0]; if(!file)return;
  if(!/\.csv$/i.test(file.name)){toast('Ekspor sheet Raw atau Raw Picked ke CSV UTF-8 terlebih dahulu. File XLSX langsung belum didukung.', 'warn');e.target.value='';return;}
  const text=await file.text(), parsed=csvParse(text.replace(/^\uFEFF/,''));
  if(parsed.length<2){toast('CSV tidak memiliki baris data.', 'error');return;}
  const headers=parsed[0].map(normalizeHeader), map={};
  for(const [k,aliases] of Object.entries(ETL_ALIASES)){const idx=aliases.map(a=>headers.indexOf(a)).find(i=>i>=0);if(idx!==undefined)map[k]=idx;}
  const dateCols=[], seenMonths={};
  headers.forEach((h,i)=>{const m=monthHeader(parsed[0][i]);if(m){const occurrence=seenMonths[m]||0;seenMonths[m]=occurrence+1;dateCols.push({idx:i,month:m,occurrence});}});
  const wide=dateCols.length>=2&&dateCols.some(c=>c.occurrence>0);
  if(headers.length>20&&dateCols.length<2){toast('Header bulan pada CSV wide tidak terbaca sebagai tanggal. Ekspor ulang dengan format tanggal pada baris header.', 'error');return;}
  const errors=[]; etlPreview=[]; etlSourceRows=parsed.length-1;
  if(wide){
    for(let ri=1;ri<parsed.length;ri++){
      const cells=parsed[ri], base={};
      for(const [k,idx] of Object.entries(map)){if(['bulan','tipe','nilai'].includes(k))continue;base[k]=(cells[idx]??'').trim();}
      for(const col of dateCols){const raw=(cells[col.idx]??'').trim();if(!raw)continue;const value=parseNum(raw);if(value===null){errors.push(`Baris ${ri+1}, ${monthLabel(col.month)}: nilai bukan angka`);continue;}
        etlPreview.push({...base,bulan:monthEnd(col.month),tipe:col.occurrence===0?'Target':'Aktual/Forecast',nilai:value,__line:ri+1,__kind:col.occurrence===0?'Target':'Aktual/Forecast'});
      }
    }
  } else {
    if(!Object.keys(map).length){toast('Tidak ada header yang dikenali.', 'error');return;}
    for(let ri=1;ri<parsed.length;ri++){
      const cells=parsed[ri], o={};
      for(const [k,idx] of Object.entries(map)){
        let v=(cells[idx]??'').trim();
        if(k==='nilai'&&v){v=parseNum(v);if(v===null)errors.push(`Baris ${ri+1}: Nilai bukan angka`);}
        if(k==='bulan'&&v){if(!/^\d{4}-\d{2}-\d{2}$/.test(v)){const m=monthHeader(v);v=m?monthEnd(m):'';if(!v)errors.push(`Baris ${ri+1}: format Bulan tidak dikenali`);}}
        o[k]=v;
      }
      if(Object.values(o).some(v=>String(v??'').trim()!==''))etlPreview.push({...o,__line:ri+1});
    }
  }
  // Samakan ejaan dengan data/akun yang sudah ada sebelum pratinjau dan cek duplikat.
  const knownAm=(await fetch('/api/am-names',{credentials:'same-origin'}).then(r=>r.json()).catch(()=>({}))).names||[];
  const knownKlien=new Map(S.rows.filter(r=>r.klien).map(r=>[String(r.klien).toLowerCase(),r.klien]));
  let fixed=0;
  for(const o of etlPreview){
    const before=[o.am,o.klien].join('|');
    if(o.am)o.am=Normalize.amName(o.am,knownAm);
    if(o.klien){const k=o.klien.replace(/\s+/g,' ').trim();o.klien=knownKlien.get(k.toLowerCase())||k;}
    if([o.am,o.klien].join('|')!==before)fixed++;
  }
  const modeText=wide?'Raw wide → long: blok bulan pertama menjadi Target, blok bulan berulang kedua menjadi Aktual/Forecast.':'CSV long/terstruktur: header dipetakan ke 14 atribut aplikasi.';
  const blankCustomer=etlPreview.filter(o=>!String(o.klien||'').trim()).length;
  const keyOf=o=>[o.am,o.klien,o.produk,o.subproduk,o.bulan,o.tipe,o.nilai].map(x=>String(x??'').trim().toLowerCase()).join('|');
  const seenKeys=new Set(S.rows.map(keyOf));let duplicateCandidates=0;for(const o of etlPreview){const k=keyOf(o);if(seenKeys.has(k))duplicateCandidates++;else seenKeys.add(k);}
  etlErrorCount=errors.length;etlDuplicateCount=duplicateCandidates;$('#etlDuplicateConfirm').checked=false;$('#etlDuplicateWrap').classList.toggle('hide',!duplicateCandidates);
  $('#etlPreviewMeta').textContent=`${modeText} · ${NI.format(etlSourceRows)} baris sumber → ${NI.format(etlPreview.length)} baris hasil · ${NI.format(fixed)} baris ejaannya dirapikan · ${NI.format(errors.length)} kesalahan format · ${NI.format(blankCustomer)} tanpa Customer · ${NI.format(duplicateCandidates)} kandidat duplikat terhadap file/penyimpanan saat ini (tidak dihapus otomatis).`;
  $('#etlPreviewTable').innerHTML=`<div class="twrap"><table><thead><tr><th>Baris sumber</th><th>Customer</th><th>Bulan</th><th>Tipe</th><th>Nilai tercatat</th><th>Status</th></tr></thead><tbody>${etlPreview.slice(0,30).map(o=>`<tr><td>${o.__line}</td><td>${esc(o.klien||'—')}</td><td>${esc(o.bulan||'—')}</td><td>${esc(o.tipe||'—')}</td><td>${esc(o.nilai??'—')}</td><td>${o.nilai===''||o.nilai==null?'Atribut kosong':'Siap'}</td></tr>`).join('')}</tbody></table></div>${errors.length?`<p class="etl-error">${esc(errors.slice(0,5).join(' · '))}${errors.length>5?' · dan kesalahan lainnya':''}</p>`:''}`;
  $('#etlPublish').disabled=errors.length>0||etlPreview.length===0||(duplicateCandidates>0&&!$('#etlDuplicateConfirm').checked);
  $('#etlPreview').classList.remove('hide');
});
$('#etlDuplicateConfirm')?.addEventListener('change',()=>{$('#etlPublish').disabled=etlErrorCount>0||etlPreview.length===0||(etlDuplicateCount>0&&!$('#etlDuplicateConfirm').checked);});
$('#etlPublish')?.addEventListener('click',async()=>{
  if(!etlPreview.length||etlErrorCount>0||(etlDuplicateCount>0&&!$('#etlDuplicateConfirm').checked))return;
  const rows=etlPreview.map(({__line,__kind,...v})=>v), chunkSize=500, totalChunks=Math.ceil(rows.length/chunkSize);let imported=0;
  $('#etlPublish').disabled=true;
  try{
    for(let i=0;i<totalChunks;i++){
      $('#etlPublish').textContent=`Memublikasikan ${i+1}/${totalChunks}…`;
      const res=await api('POST','/etl/import',{rows:rows.slice(i*chunkSize,(i+1)*chunkSize)});imported+=res.imported||0;
    }
    toast(`${NI.format(imported)} baris hasil ETL berhasil dipublikasikan.`, 'ok');etlPreview=[];$('#etlPreview').classList.add('hide');$('#etlFile').value='';await pull({silent:true});setTab('data');
  } catch(err){toast(`${NI.format(imported)} baris sudah tersimpan sebelum proses terhenti: ${err.message}`,'error');await pull({silent:true});}
  finally{$('#etlPublish').disabled=false;$('#etlPublish').textContent='Publikasikan ke sumber data';}
});

/* ===================================================================
   Toast
=================================================================== */
function toast(msg, kind = 'ok', action) {
  const t = document.createElement('div'); t.className = 'toast ' + kind; t.setAttribute('role', 'status');
  t.innerHTML = `<span>${esc(msg)}</span>` + (action ? `<button type="button">${esc(action.label)}</button>` : '');
  if (action) $('button', t).onclick = () => { action.fn(); t.remove(); };
  $('#toasts').appendChild(t); setTimeout(() => t.remove(), action ? 8000 : kind === 'error' ? 6500 : 3200);
  while ($('#toasts').children.length > 3) $('#toasts').firstChild.remove();
}

/* ===================================================================
   Dashboard & Nilai Bisnis
=================================================================== */
const DIMS = [['am', 'Nama AM'], ['klien', 'Customer'], ['segmen', 'Segment Customer'], ['produk', 'Product'], ['subproduk', 'Sub Product'], ['bumn', 'BUMN Group'], ['approach', 'Customer Approach'], ['revenue', 'Revenue Stream'], ['opty', 'Opty Type'], ['bulan', 'Bulan']];
const lbl = (dim, k) => dim === 'bulan' ? monthLabel(k) : k;
const fmtPct = p => NF.format(Math.round(p * 10) / 10) + '%';
const sgn = v => (v >= 0 ? '+' : '−') + NF.format(Math.abs(v));
const pcls = p => p == null ? '' : p < 95 ? 'lo' : p >= 100 ? 'hi' : '';
const heat = p => p == null ? 0 : p < 90 ? 1 : p < 95 ? 2 : p < 100 ? 3 : p < 105 ? 4 : 5;
function drill(dim, key, month) {
  if (!key || key === '(kosong)') return;
  if (dim === 'am' && !isDeptHead()) return;
  const on = S.flt[dim] === key && (!month || S.flt.bulan === month);
  S.flt[dim] = on ? '' : key; if (month) S.flt.bulan = on ? '' : month;
  S.page = 1; render();
  if (!on) toast(`Difilter: ${FB[dim].l} = ${lbl(dim, key)}${month ? ' · Bulan = ' + monthLabel(month) : ''}`, 'ok', { label: 'Lihat data', fn: () => setTab('data') });
}
const setOpts = (sel, html, val) => { if (sel._h !== html) { sel.innerHTML = html; sel._h = html; } sel.value = val; };

function dashCtx() {
  const isT = r => /target/i.test(r.tipe), isA = r => /aktual|forecast/i.test(r.tipe);
  const ymSet = new Set(); for (const r of S.rows) if (r.bulan) ymSet.add(r.bulan.slice(0, 7));
  const yms = [...ymSet].sort(), years = [...new Set(yms.map(m => m.slice(0, 4)))];
  const explicitActualMonths = S.rows.filter(r => /^(aktual|actual)$/i.test(String(r.tipe || '').trim()) && r.bulan).map(r => String(r.bulan).slice(0,7)).sort();
  const dynamicOption = $('#dCutMode').querySelector('option[value="dynamic"]');
  dynamicOption.disabled = explicitActualMonths.length === 0;
  dynamicOption.textContent = explicitActualMonths.length ? 'Dinamis — bulan aktual terakhir dari sumber' : 'Dinamis — menunggu status aktual terpisah';
  // Dynamic is the default only when the source explicitly distinguishes Aktual from Forecast.
  // If the legacy combined label is present, fall back to manual mode without pretending it is actual.
  if (explicitActualMonths.length) {
    if (!S.cutoff && S.cutMode !== 'manual') S.cutMode = 'dynamic';
    if (S.cutMode === 'dynamic') S.cutoff = explicitActualMonths[explicitActualMonths.length - 1];
  } else if (S.cutMode === 'dynamic') {
    S.cutMode = 'manual';
  }
  if (!S.cutoff) {
    // Default to the latest month available up to the current calendar month.
    // Do not hard-code July 2026: it remains selectable only as a manual historical scenario.
    const now = new Date();
    const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const availableToDate = yms.filter(m => m <= currentYm);
    S.cutoff = availableToDate.length ? availableToDate[availableToDate.length - 1] : (yms[yms.length - 1] || currentYm);
    S.year = S.cutoff.slice(0, 4);
  }
  setOpts($('#dYear'), '<option value="all">Semua tahun</option>' + years.map(y => `<option>${y}</option>`).join(''), S.year);
  setOpts($('#dCut'), yms.map(m => `<option value="${m}">${monthLabel(m)}</option>`).join(''), S.cutoff);
  $('#dPeriod').value = S.period; $('#dBasis').value = S.basis; $('#dCutMode').value = S.cutMode;
  $('#dHint').textContent = S.cutMode === 'dynamic' ? `Cutoff dinamis mengikuti bulan terakhir dengan status Aktual eksplisit pada sumber: ${monthLabel(S.cutoff)}.` : `Cutoff manual: ${monthLabel(S.cutoff)}. Default mengikuti bulan data terakhir yang tersedia hingga bulan berjalan. Bulan setelah cutoff hanya diperlakukan sebagai proyeksi analitis; status Aktual/Forecast belum terpisah pada sumber.`;
  const inP = r => { const ym = r.bulan.slice(0, 7), m = +ym.slice(5, 7); if (S.year !== 'all' && ym.slice(0, 4) !== S.year) return false; if (S.period === 'all') return true; if (S.period === 'ytd') return ym <= S.cutoff; return Math.ceil(m / 3) === +S.period; };
  const hasExplicitActual = explicitActualMonths.length > 0;
  // The realized comparison must retain Target rows and pair them with Actual rows through cutoff; exclude Forecast rows.
  const isReal = r => { const ym = String(r.bulan || '').slice(0, 7); if (!ym || ym > S.cutoff) return false; return hasExplicitActual ? !/forecast/i.test(String(r.tipe || '')) : true; };
  const rows = S.view.list, num = rows.filter(r => typeof r.nilai === 'number' && r.bulan);
  const pr = num.filter(inP), real = pr.filter(isReal), base = S.basis === 'real' ? real : pr;
  const sum = l => { let t = 0, a = 0; for (const r of l) { if (isT(r)) t += r.nilai; else if (isA(r)) a += r.nilai; } return { t, a }; };
  const grpOf = (list, dim) => { const g = new Map(); for (const r of list) { const k = r[dim] || '(kosong)'; let o = g.get(k); if (!o) g.set(k, o = { t: 0, a: 0, m: new Map() }); let mo = o.m.get(r.bulan); if (!mo) o.m.set(r.bulan, mo = { t: 0, a: 0 }); if (isT(r)) { o.t += r.nilai; mo.t += r.nilai; } else if (isA(r)) { o.a += r.nilai; mo.a += r.nilai; } } return g; };
  return { isT, isA, years, rows, pr, real, base, sum, grpOf };
}

function chipsInto(el, rows) {
  const chips = [];
  if (S.q.trim()) chips.push(['q', `Cari: “${S.q.trim()}”`]);
  for (const [k, v] of Object.entries(S.flt)) if (v) chips.push([k, `${FB[k].l}: ${k === 'bulan' ? monthLabel(v) : v}`]);
  if (S.inc) chips.push(['inc', 'Data tidak lengkap']);
  el.innerHTML = chips.length
    ? `<span><b>${NI.format(rows.length)}</b> dari ${NI.format(S.rows.length)} baris</span>` + chips.map(([k, t]) => `<button type="button" class="chip" data-chip="${esc(k)}" title="Hapus filter">${esc(t)} ×</button>`).join('') + `<button class="link do-reset" type="button">Reset Filter</button> <button class="link go-data" type="button">Lihat tabel</button>`
    : `Menampilkan seluruh <b>${NI.format(rows.length)}</b> baris. Gunakan pencarian/filter di atas, atau klik grafik untuk menelusuri.`;
  const g = $('.go-data', el); if (g) g.onclick = () => setTab('data'); const dr = $('.do-reset', el); if (dr) dr.onclick = resetFilters;
  $$('[data-chip]', el).forEach(b => b.onclick = () => { const k = b.dataset.chip; if (k === 'q') { S.q = ''; $('#q').value = ''; } else if (k === 'inc') { S.inc = false; $('#incomplete').checked = false; } else S.flt[k] = ''; S.page = 1; render(); });
}

function renderDash() {
  const { isT, isA, years, rows, pr, real, base, sum, grpOf } = dashCtx();
  chipsInto($('#dashNote'), rows);

  const F = sum(pr), R = sum(real), cutL = monthLabel(S.cutoff);
  const pReal = R.t ? R.a / R.t * 100 : null, pFull = F.t ? F.a / F.t * 100 : null;
  $('#kpis').innerHTML = [
    ['Total Target (periode)', pr.length ? fmtJt(F.t) : '—', `${NF.format(F.t)} Rp juta`],
    ['Nilai tercatat (Aktual/Forecast)', pr.length ? fmtJt(F.a) : '—', `Sampai cutoff ${NF.format(R.a)} · Setelah cutoff ${NF.format(F.a - R.a)}`],
    [`Perbandingan s.d. ${cutL}`,  pReal == null ? '—' : fmtPct(pReal), pReal == null ? 'Belum ada bulan berjalan di periode ini' : `Selisih ${sgn(R.a - R.t)} Rp juta`],
    ['Proyeksi periode', pFull == null ? '—' : fmtPct(pFull), 'Aktual + forecast ÷ target periode'],
  ].map(([a, b, c], i) => `<div class="kpi"><small>${a}</small><strong class="${i > 1 ? pcls(i === 2 ? pReal : pFull) : ''}">${b}</strong><em>${c}</em></div>`).join('');

  const dim = S.dim, bg = grpOf(base, dim), basisTxt = S.basis === 'real' ? `nilai tercatat s.d. cutoff ${cutL}` : 'seluruh periode';
  const ent = [...bg.entries()].map(([k, o]) => { let cnt = 0, below = 0; for (const mo of o.m.values()) if (mo.t > 0) { cnt++; if (mo.a < mo.t) below++; } return { k, o, p: o.t ? o.a / o.t * 100 : null, cnt, below }; }).filter(e => e.p != null);
  const worst = ent.filter(e => e.p < 100).sort((x, y) => x.p - y.p).slice(0, 5), best = ent.filter(e => e.p >= 100).sort((x, y) => y.p - x.p).slice(0, 5);
  const item = e => `<button type="button" class="ai" data-k="${esc(e.k)}"><span class="an">${esc(lbl(dim, e.k))}</span><span class="pc ${pcls(e.p)}">${fmtPct(e.p)}</span><small>Selisih ${sgn(e.o.a - e.o.t)} · di bawah target ${e.below} dari ${e.cnt} bulan</small></button>`;
  const dl = DIMS.find(d => d[0] === dim)[1];
  $('#attnSub').textContent = `Per ${dl} · ${basisTxt}`;
  $('#attn').innerHTML = `<div><h3>Di bawah target</h3>${worst.length ? worst.map(item).join('') : '<p class="muted">Semua kelompok sudah ≥ 100%.</p>'}</div><div><h3>Melampaui target</h3>${best.length ? best.map(item).join('') : '<p class="muted">Belum ada kelompok yang mencapai 100%.</p>'}</div>`;
  $$('.ai', $('#attn')).forEach(b => b.onclick = () => drill(dim, b.dataset.k));

  const bm = new Map(); for (const r of pr) { const o = bm.get(r.bulan) || (bm.set(r.bulan, { t: 0, a: 0 }), bm.get(r.bulan)); if (isT(r)) o.t += r.nilai; else if (isA(r)) o.a += r.nilai; }
  const ms = [...bm.keys()].sort(), H = 170, gapMode = S.tmode === 'gap';
  $$('#tmode button').forEach(b => b.classList.toggle('on', b.dataset.m === S.tmode));
  $('#tlegend').innerHTML = gapMode
    ? '<span><i class="lp"></i>Di atas target</span><span><i class="ln"></i>Di bawah target</span><span><i class="lf"></i>Pudar = forecast</span><span class="muted">Angka atas = % pencapaian · bawah = selisih (Rp juta)</span>'
    : '<span><i class="lt"></i>Target</span><span><i class="la"></i>Aktual/Forecast</span><span><i class="lf"></i>Pudar = forecast</span><span class="muted">Angka atas = % pencapaian</span>';
  const mmax = Math.max(1, ...ms.map(m => Math.max(bm.get(m).t, bm.get(m).a))), gmax = Math.max(1, ...ms.map(m => Math.abs(bm.get(m).a - bm.get(m).t)));
  $('#trend').innerHTML = !ms.length ? '<p class="muted" style="padding:16px">Tidak ada nilai untuk periode ini.</p>' : ms.map(m => {
    const o = bm.get(m), p = o.t ? o.a / o.t * 100 : null, fut = m.slice(0, 7) > S.cutoff, d = o.a - o.t;
    const bars = gapMode
      ? `<span class="tdiv"><i class="gb ${d < 0 ? 'neg' : 'pos'}" style="height:${Math.max(1, Math.abs(d) / gmax * 50)}%;${d < 0 ? 'top' : 'bottom'}:50%"></i></span>`
      : `<span class="tbars"><i class="bt" style="height:${Math.max(1, o.t / mmax * H)}px"></i><i class="ba" style="height:${Math.max(1, o.a / mmax * H)}px"></i></span>`;
    return `<button type="button" class="tcol ${S.flt.bulan === m ? 'sel' : ''} ${fut ? 'fut' : ''}" data-m="${m}" title="${monthLabel(m)} — Target ${NF.format(o.t)} · Aktual/Forecast ${NF.format(o.a)} (Rp juta)${fut ? ' · forecast' : ''}">
      <span class="tpct pc ${pcls(p)}">${p == null ? '—' : fmtPct(p)}</span>${bars}${gapMode ? `<span class="tgv ${d < 0 ? 'neg' : ''}">${sgn(d)}</span>` : ''}
      <span class="tlab">${MON[+m.slice(5, 7) - 1]}<br>${m.slice(0, 4)}</span></button>`; }).join('');
  $$('.tcol', $('#trend')).forEach(b => b.onclick = () => drill('bulan', b.dataset.m));

  if (dim === 'bulan') { $('#hmSub').textContent = ''; $('#hm').innerHTML = '<p class="muted" style="padding:0 16px 16px">Pilih pengelompokan selain Bulan untuk melihat heatmap.</p>'; }
  else {
    const gp = grpOf(pr, dim), keys = [...gp.keys()].sort((x, y) => (gp.get(y).t + gp.get(y).a) - (gp.get(x).t + gp.get(x).a)).slice(0, S.top), multi = years.length > 1;
    $('#hmSub').textContent = `${dl} (${keys.length} teratas menurut nilai) × bulan · isi sel = % pencapaian`;
    $('#hm').innerHTML = !keys.length ? '<p class="muted" style="padding:0 16px 16px">Tidak ada nilai untuk periode ini.</p>' :
      `<table class="hm"><thead><tr><th>${dl}</th>${ms.map(m => `<th>${MON[+m.slice(5, 7) - 1]}${multi ? " '" + m.slice(2, 4) : ''}</th>`).join('')}<th>Total</th></tr></thead><tbody>` +
      keys.map(k => { const o = gp.get(k); let t = 0, a = 0; for (const [d, mo] of o.m) if (S.basis === 'full' || d.slice(0, 7) <= S.cutoff) { t += mo.t; a += mo.a; } const tp = t ? a / t * 100 : null;
        return `<tr><th class="hl" title="${esc(k)}"><button type="button" class="bk" data-k="${esc(k)}">${esc(k)}</button></th>` + ms.map(m => { const mo = o.m.get(m), p = mo && mo.t ? mo.a / mo.t * 100 : null, fut = m.slice(0, 7) > S.cutoff;
          return `<td><button type="button" class="hc h${heat(p)} ${fut ? 'f' : ''}" data-k="${esc(k)}" data-m="${m}" title="${esc(k)} · ${monthLabel(m)}${mo ? ` — Target ${NF.format(mo.t)} · Aktual/Forecast ${NF.format(mo.a)}` : ''}">${p == null ? '' : Math.round(p)}</button></td>`; }).join('') +
          `<td><span class="hc h${heat(tp)} tot">${tp == null ? '—' : Math.round(tp * 10) / 10}</span></td></tr>`; }).join('') + '</tbody></table>';
    $$('.hc[data-k]', $('#hm')).forEach(b => b.onclick = () => drill(dim, b.dataset.k, b.dataset.m));
    $$('.bk', $('#hm')).forEach(b => b.onclick = () => drill(dim, b.dataset.k));
  }

  const sel = $('#dashDim');
  const dimsAvail = isDeptHead() ? DIMS : DIMS.filter(([k]) => k !== 'am');
  setOpts(sel, dimsAvail.map(([k, l]) => `<option value="${k}">${l}</option>`).join(''), S.dim);
  $('#dashSort').value = S.dsort; $('#dashTop').value = String(S.top);
  $('#grpSub').textContent = `Klik nama untuk memfilter data · ${basisTxt}`;
  const P = k => { const o = bg.get(k); return o.t ? o.a / o.t : null; }, G = k => bg.get(k).a - bg.get(k).t, SZ = k => bg.get(k).t + bg.get(k).a;
  const nullLast = (f, dir) => (x, y) => { const a = f(x), b = f(y); return a == null ? (b == null ? 0 : 1) : b == null ? -1 : (a - b) * dir; };
  let ks = [...bg.keys()];
  ks.sort({ size: (x, y) => SZ(y) - SZ(x), low: nullLast(P, 1), high: nullLast(P, -1), gap: (x, y) => G(x) - G(y) }[S.dsort]);
  const total = ks.length; ks = ks.slice(0, S.top); if (dim === 'bulan') ks.sort();
  const mx = Math.max(1, ...ks.map(k => Math.max(bg.get(k).t, bg.get(k).a)));
  $('#bars').innerHTML = !ks.length ? '<p class="muted" style="padding:16px 0">Tidak ada nilai untuk ditampilkan.</p>' :
    `<div class="brow h"><span>${dl}</span><span class="bhide"></span><span class="n">Target</span><span class="n">Aktual/Fcst</span><span class="n">Selisih</span><span class="n">%</span></div>` +
    ks.map(k => { const o = bg.get(k), p = P(k) == null ? null : P(k) * 100, d = G(k), on = S.flt[dim] === k;
      return `<div class="brow ${on ? 'on' : ''}"><span class="bl">${k !== '(kosong)' ? `<button type="button" class="bk" data-k="${esc(k)}" title="Filter ke ${esc(lbl(dim, k))}">${esc(lbl(dim, k))}</button>` : esc(k)}</span><span class="bb"><i class="bt" style="width:${o.t / mx * 100}%"></i><i class="ba" style="width:${o.a / mx * 100}%"></i></span><span class="n">${NF.format(o.t)}</span><span class="n">${NF.format(o.a)}</span><span class="n gp ${d < 0 ? 'neg' : ''}">${sgn(d)}</span><span class="n pc ${pcls(p)}">${p == null ? '—' : fmtPct(p)}</span></div>`; }).join('') +
    `<p class="muted" style="margin:10px 0 0;font-size:12.5px">${total > ks.length ? `Menampilkan ${ks.length} dari ${total} kelompok. ` : ''}Satuan: Rp juta. Merah = pencapaian &lt; 95%, hijau = ≥ 100%.</p>`;
  $$('.bk', $('#bars')).forEach(b => b.onclick = () => drill(dim, b.dataset.k));
}

$('#dashDim').onchange = e => { S.dim = e.target.value; renderDash(); };
$('#dYear').onchange = e => { S.year = e.target.value; render(); };
$('#dPeriod').onchange = e => { S.period = e.target.value; render(); };
$('#dCut').onchange = e => { S.cutMode = 'manual'; S.cutoff = e.target.value; render(); };
$('#dCutMode').onchange = e => { if (e.target.value === 'dynamic') { const actualMonths=S.rows.filter(r=>/^(aktual|actual)$/i.test(String(r.tipe||'').trim())&&r.bulan).map(r=>String(r.bulan).slice(0,7)).sort(); if(!actualMonths.length){S.cutMode='manual';e.target.value='manual';toast('Mode dinamis belum tersedia karena sumber belum memisahkan Aktual dan Forecast.','warn');return;} S.cutMode='dynamic';S.cutoff=actualMonths[actualMonths.length-1]; } else {S.cutMode='manual';} render(); };
$('#dBasis').onchange = e => { S.basis = e.target.value; render(); };
$('#tmode').onclick = e => { const b = e.target.closest('button[data-m]'); if (b) { S.tmode = b.dataset.m; renderDash(); } };
$('#dashSort').onchange = e => { S.dsort = e.target.value; renderDash(); };
$('#dashTop').onchange = e => { S.top = +e.target.value; renderDash(); };

/* ===================================================================
   Tab Nilai Bisnis
=================================================================== */
const BIZ_DIMS = ['revenue', 'produk', 'subproduk', 'bumn', 'segmen', 'approach', 'opty', 'rkap26', 'rkap25'];
const PRI_DIMS = ['klien', 'subproduk', 'produk', 'segmen', 'bumn'];
const niceStep = v => { const e = Math.pow(10, Math.floor(Math.log10(v))), f = v / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * e; };

function scatterSvg(pts, dim) {
  if (pts.length < 2) return '<p class="muted" style="padding:16px 0">Data belum cukup untuk membuat peta.</p>';
  const W = 760, Hh = 400, m = { l: 58, r: 16, t: 14, b: 46 };
  const tmin = Math.max(Math.min(...pts.map(e => e.t)) * 0.8, 1), xmax = Math.max(...pts.map(e => e.t)) * 1.15, ps = pts.map(e => e.p);
  const ymin = Math.floor(Math.min(...ps, 97) - 1), ymax = Math.ceil(Math.max(...ps, 103) + 1);
  const lmin = Math.log10(tmin), lmax = Math.log10(xmax);
  const X = v => m.l + (Math.log10(Math.max(v, tmin)) - lmin) / (lmax - lmin) * (W - m.l - m.r), Y = v => m.t + (ymax - v) / (ymax - ymin) * (Hh - m.t - m.b);
  const sx = pts.map(e => e.t).sort((a, b) => a - b), med = sx[Math.floor(sx.length / 2)];
  let g = `<rect x="${X(med)}" y="${Y(100)}" width="${W - m.r - X(med)}" height="${Hh - m.b - Y(100)}" class="quad"/>`;
  for (let e = Math.floor(lmin); e <= Math.ceil(lmax); e++) for (const k of [1, 2, 5]) { const v = k * Math.pow(10, e); if (v < tmin || v > xmax) continue; g += `<line x1="${X(v)}" x2="${X(v)}" y1="${m.t}" y2="${Hh - m.b}" class="gl"/><text x="${X(v)}" y="${Hh - m.b + 16}" class="axt" text-anchor="${X(v) > W - m.r - 22 ? 'end' : 'middle'}">${NI.format(v)}</text>`; }
  const ys = niceStep((ymax - ymin) / 4); for (let v = Math.ceil(ymin / ys) * ys; v <= ymax; v += ys) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" class="gl"/><text x="${m.l - 8}" y="${Y(v) + 4}" class="axt" text-anchor="end">${v}%</text>`;
  g += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(100)}" y2="${Y(100)}" class="l100"/><line x1="${X(med)}" x2="${X(med)}" y1="${m.t}" y2="${Hh - m.b}" class="lmed"/>`;
  g += `<text x="${W - m.r - 6}" y="${Hh - m.b - 8}" class="axt qt" text-anchor="end">Prioritas: target besar, di bawah 100%</text>`;
  g += `<text x="${(m.l + W - m.r) / 2}" y="${Hh - 6}" class="axt" text-anchor="middle">Target (Rp juta, skala logaritmik) →</text><text transform="translate(14 ${(m.t + Hh - m.b) / 2}) rotate(-90)" class="axt" text-anchor="middle">Pencapaian →</text>`;
  const lab = pts.length <= 15;
  g += pts.map(e => `<circle class="pt ${e.p < 95 ? 'lo' : e.p >= 100 ? 'hi' : 'mid'}" cx="${X(e.t)}" cy="${Y(e.p)}" r="${lab ? 6 : 4.5}" data-k="${esc(e.k)}"><title>${esc(lbl(dim, e.k))} — Target ${NF.format(e.t)} · Aktual ${NF.format(e.a)} · ${fmtPct(e.p)}</title></circle>` + (lab ? `<text x="${X(e.t) + 9}" y="${Y(e.p) + 4}" class="axt pl">${esc(lbl(dim, e.k))}</text>` : '')).join('');
  return `<svg viewBox="0 0 ${W} ${Hh}" class="scat" role="img" aria-label="Peta prioritas: target versus pencapaian">${g}</svg>`;
}

function renderBiz() {
  const { rows, base, sum, grpOf } = dashCtx(), cutL = monthLabel(S.cutoff);
  chipsInto($('#bizNote'), rows);
  const basisTxt = S.basis === 'real' ? `nilai tercatat s.d. cutoff ${cutL}` : 'nilai tercatat, seluruh periode';
  const tot = sum(base), pTot = tot.t ? tot.a / tot.t * 100 : null, share = v => tot.a ? v / tot.a * 100 : 0;
  const cust = [...grpOf(base, 'klien').entries()].filter(([k]) => k !== '(kosong)').map(([k, o]) => ({ k, t: o.t, a: o.a, p: o.t ? o.a / o.t * 100 : null, gap: o.a - o.t }));
  const active = cust.filter(e => e.a > 0), byA = [...active].sort((x, y) => y.a - x.a);
  const topS = n => byA.slice(0, n).reduce((s, e) => s + e.a, 0);
  const below = cust.filter(e => e.gap < 0), shortfall = below.reduce((s, e) => s + e.gap, 0);

  $('#bizKpis').innerHTML = [
    ['Nilai tercatat', tot.a ? fmtJt(tot.a) : '—', `${basisTxt}`],
    ['Customer aktif', NI.format(active.length), pTot == null ? '' : `Pencapaian ${fmtPct(pTot)} dari target`],
    ['Rata-rata per customer', active.length ? fmtJt(tot.a / active.length) : '—', 'nilai tercatat ÷ customer aktif'],
    ['Top 10 customer', byA.length ? fmtPct(share(topS(10))) : '—', 'dari total nilai tercatat'],
    ['Selisih nilai terhadap target', below.length ? fmtJt(-shortfall) : '—', `${NI.format(below.length)} customer di bawah target`],
  ].map(([a, b, c], i) => `<div class="kpi"><small>${a}</small><strong class="${i === 4 && below.length ? 'lo' : ''}">${b}</strong><em>${esc(c)}</em></div>`).join('');

  setOpts($('#bizDim'), BIZ_DIMS.map(k => `<option value="${k}">${FB[k].l}</option>`).join(''), S.bizDim);
  const cd = S.bizDim, cg = grpOf(base, cd), cks = [...cg.keys()].sort((x, y) => cg.get(y).a - cg.get(x).a), cmx = Math.max(1, ...cks.map(k => cg.get(k).a));
  $('#compSub').textContent = `Per ${FB[cd].l} · ${basisTxt}. Klik nama untuk memfilter.`;
  $('#bizComp').innerHTML = !cks.length ? '<p class="muted" style="padding:0 16px 16px">Tidak ada nilai untuk periode ini.</p>' :
    '<div class="brow h"><span>' + FB[cd].l + '</span><span class="bhide"></span><span class="n">Nilai</span><span class="n">Porsi</span><span class="n">Selisih</span><span class="n">%</span></div>' +
    cks.map(k => { const o = cg.get(k), p = o.t ? o.a / o.t * 100 : null, d = o.a - o.t;
      return `<div class="brow ${S.flt[cd] === k ? 'on' : ''}"><span class="bl"><button type="button" class="bk" data-k="${esc(k)}">${esc(k)}</button></span><span class="bb"><i class="ba" style="width:${o.a / cmx * 100}%"></i></span><span class="n">${NF.format(o.a)}</span><span class="n"><b>${fmtPct(share(o.a))}</b></span><span class="n gp ${d < 0 ? 'neg' : ''}">${sgn(d)}</span><span class="n pc ${pcls(p)}">${p == null ? '—' : fmtPct(p)}</span></div>`; }).join('');
  $$('.bk', $('#bizComp')).forEach(b => b.onclick = () => drill(cd, b.dataset.k));

  const stack = dim => { const g = grpOf(base, dim), ks = [...g.keys()].sort((x, y) => g.get(y).a - g.get(x).a);
    return `<div><h3>${FB[dim].l}</h3><div class="stack">${ks.map((k, i) => `<button type="button" class="stseg c${i % 5}" style="flex:${Math.max(g.get(k).a, 1)}" data-dim="${dim}" data-k="${esc(k)}" title="${esc(k)} — ${fmtPct(share(g.get(k).a))}">${share(g.get(k).a) >= 9 ? fmtPct(share(g.get(k).a)) : ''}</button>`).join('')}</div>
      <ul class="slist">${ks.map((k, i) => { const o = g.get(k), p = o.t ? o.a / o.t * 100 : null; return `<li><i class="sw c${i % 5}"></i><button type="button" class="bk" data-dim="${dim}" data-k="${esc(k)}">${esc(k)}</button><span class="n">${fmtPct(share(o.a))}</span><span class="n pc ${pcls(p)}">${p == null ? '—' : fmtPct(p)}</span><span class="n gp ${o.a - o.t < 0 ? 'neg' : ''}">${sgn(o.a - o.t)}</span></li>`; }).join('')}</ul></div>`; };
  $('#bizPipe').innerHTML = stack('opty') + stack('rkap26');
  $$('#bizPipe [data-k]').forEach(b => b.onclick = () => drill(b.dataset.dim, b.dataset.k));

  setOpts($('#priDim'), PRI_DIMS.map(k => `<option value="${k}">${FB[k].l}</option>`).join(''), S.priDim);
  const pd = S.priDim, items = [...grpOf(base, pd).entries()].filter(([k]) => k !== '(kosong)').map(([k, o]) => ({ k, t: o.t, a: o.a, p: o.t ? o.a / o.t * 100 : null, gap: o.a - o.t })).filter(e => e.t > 0 && e.p != null);
  $('#priSub').textContent = `Setiap titik = satu ${FB[pd].l}. Sumbu mendatar memakai skala logaritmik; area merah = besar tapi belum mencapai target. Klik titik untuk memfilter.`;
  $('#priMap').innerHTML = scatterSvg(items, pd);
  $$('#priMap .pt').forEach(c => c.onclick = () => drill(pd, c.getAttribute('data-k')));
  const need = items.filter(e => e.gap < 0).sort((x, y) => x.gap - y.gap).slice(0, 10);
  $('#priList').innerHTML = `<h3>Nilai yang perlu dikejar</h3>` + (need.length ? need.map(e => `<button type="button" class="ai" data-k="${esc(e.k)}"><span class="an">${esc(lbl(pd, e.k))}</span><span class="pc lo">${sgn(e.gap)}</span><small>Target ${NF.format(e.t)} · pencapaian ${fmtPct(e.p)}</small></button>`).join('') : '<p class="muted">Semua sudah mencapai target.</p>') + '<p class="muted" style="font-size:12px;margin:8px 0 0">Satuan: Rp juta.</p>';
  $$('#priList .ai').forEach(b => b.onclick = () => drill(pd, b.dataset.k));

  const n = S.parN; $('#parN').value = String(n);
  $('#parSub').textContent = `${NI.format(active.length)} customer aktif · ${basisTxt}`;
  $('#parChips').innerHTML = [5, 10, 20].map(x => `<span class="kchip"><b>${byA.length ? fmtPct(share(topS(x))) : '—'}</b> Top ${x}</span>`).join('');
  const pmx = Math.max(1, ...byA.slice(0, n).map(e => e.a)); let cum = 0;
  $('#parTbl').innerHTML = !byA.length ? '<p class="muted" style="padding:0 16px 16px">Tidak ada nilai untuk periode ini.</p>' :
    '<div class="brow h"><span>Customer</span><span class="bhide"></span><span class="n">Nilai</span><span class="n">Porsi</span><span class="n">Kumulatif</span><span class="n">%</span></div>' +
    byA.slice(0, n).map((e, i) => { cum += e.a; return `<div class="brow ${S.flt.klien === e.k ? 'on' : ''}"><span class="bl"><span class="rk">${i + 1}</span><button type="button" class="bk" data-k="${esc(e.k)}" title="${esc(e.k)}">${esc(e.k)}</button></span><span class="bb"><i class="ba" style="width:${e.a / pmx * 100}%"></i></span><span class="n">${NF.format(e.a)}</span><span class="n">${fmtPct(share(e.a))}</span><span class="n gp">${fmtPct(share(cum))}</span><span class="n pc ${pcls(e.p)}">${e.p == null ? '—' : fmtPct(e.p)}</span></div>`; }).join('');
  $$('#parTbl .bk').forEach(b => b.onclick = () => drill('klien', b.dataset.k));
  renderCharts(base);
}

const isTgt = r => /target/i.test(r.tipe), isAct = r => /aktual|forecast/i.test(r.tipe);
function curveSvg(base) {
  const byM = new Map();
  for (const r of base) {
    if (typeof r.nilai !== 'number' || !r.bulan) continue;
    const m = r.bulan.slice(0, 7), o = byM.get(m) || (byM.set(m, { t: 0, a: 0 }), byM.get(m));
    if (isTgt(r)) o.t += r.nilai; else if (isAct(r)) o.a += r.nilai;
  }
  const ms = [...byM.keys()].sort();
  if (ms.length < 2) return '<p class="muted" style="padding:16px 0">Data bulan belum cukup untuk kurva.</p>';
  let ct = 0, ca = 0;
  const pts = ms.map(m => { ct += byM.get(m).t; ca += byM.get(m).a; return { m, ct, ca }; });
  const W = 760, H = 300, mg = { l: 70, r: 20, t: 16, b: 40 }, ymax = Math.max(...pts.map(p => p.ct)) * 1.08;
  const X = i => mg.l + i / (pts.length - 1) * (W - mg.l - mg.r), Y = v => mg.t + (1 - v / ymax) * (H - mg.t - mg.b);
  const cut = (S.cutoff || '').slice(0, 7);
  const inCut = pts.map(p => p.m <= cut);
  let g = '';
  for (let k = 0; k <= 4; k++) { const v = ymax * k / 4; g += `<line x1="${mg.l}" x2="${W - mg.r}" y1="${Y(v)}" y2="${Y(v)}" class="gl"/><text x="${mg.l - 8}" y="${Y(v) + 4}" class="axt" text-anchor="end">${fmtJt(v).replace('Rp ', '')}</text>`; }
  pts.forEach((p, i) => { if (i % Math.ceil(pts.length / 12) === 0 || i === pts.length - 1) g += `<text x="${X(i)}" y="${H - 14}" class="axt" text-anchor="middle">${MON[+p.m.slice(5, 7) - 1]}</text>`; });
  const path = (key, from, to) => pts.slice(from, to).map((p, j) => `${j ? 'L' : 'M'}${X(from + j)},${Y(p[key])}`).join(' ');
  const lastCut = Math.max(0, inCut.lastIndexOf(true));
  const area = `M${pts.slice(0, lastCut + 1).map((p, i) => `${X(i)},${Y(p.ct)}`).join(' L')} L${[...pts.slice(0, lastCut + 1)].reverse().map((p, j) => `${X(lastCut - j)},${Y(p.ca)}`).join(' L')} Z`;
  g += `<path d="${area}" class="ar"/>`;
  g += `<path d="${path('ct', 0, pts.length)}" class="ln-t"/>`;
  g += `<path d="${path('ca', 0, lastCut + 1)}" class="ln-a"/>`;
  if (lastCut < pts.length - 1) g += `<path d="${path('ca', lastCut, pts.length)}" class="ln-f"/>`;
  const cx = X(lastCut); g += `<line x1="${cx}" x2="${cx}" y1="${mg.t}" y2="${H - mg.b}" class="cutl"/><text x="${cx - 6}" y="${mg.t + 12}" class="axt" text-anchor="end">batas aktual</text>`;
  const L = pts[pts.length - 1];
  g += `<circle cx="${X(pts.length - 1)}" cy="${Y(L.ct)}" r="4" class="dt-t"/><circle cx="${X(pts.length - 1)}" cy="${Y(L.ca)}" r="4" class="dt-a"/>`;
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Kurva kumulatif target dan aktual">${g}</svg>
    <div class="legend" style="margin-top:6px"><span><i class="lt"></i>Target kumulatif</span><span><i class="la"></i>Aktual kumulatif</span><span><i class="lf"></i>Forecast</span></div>`;
}
function donutSvg(base, dim) {
  const by = new Map();
  for (const r of base) { if (typeof r.nilai !== 'number' || !isAct(r)) continue; const k = r[dim] || '(kosong)'; by.set(k, (by.get(k) || 0) + r.nilai); }
  const items = [...by.entries()].sort((a, b) => b[1] - a[1]), tot = items.reduce((s, [, v]) => s + v, 0);
  if (!tot) return '<p class="muted" style="padding:16px 0">Tidak ada nilai aktual.</p>';
  const cx = 110, cy = 110, R = 92, r0 = 56; let a = -Math.PI / 2, g = '';
  const pt = (rad, ang) => [cx + rad * Math.cos(ang), cy + rad * Math.sin(ang)];
  items.forEach(([k, v], i) => {
    const da = v / tot * Math.PI * 2, a1 = a + da, large = da > Math.PI ? 1 : 0;
    const [x0, y0] = pt(R, a), [x1, y1] = pt(R, a1), [x2, y2] = pt(r0, a1), [x3, y3] = pt(r0, a);
    g += `<path d="M${x0},${y0} A${R},${R} 0 ${large} 1 ${x1},${y1} L${x2},${y2} A${r0},${r0} 0 ${large} 0 ${x3},${y3} Z" class="dn c${i % 5}"><title>${esc(k)}: ${fmtPct(v / tot * 100)}</title></path>`;
    a = a1;
  });
  const legend = items.map(([k, v], i) => `<li><i class="sw c${i % 5}"></i><span class="dk">${esc(k)}</span><b>${fmtPct(v / tot * 100)}</b></li>`).join('');
  return `<div class="donut"><svg viewBox="0 0 220 220" class="chart dchart" role="img" aria-label="Komposisi ${esc(FB[dim].l)}">${g}<text x="${cx}" y="${cy - 2}" text-anchor="middle" class="dc1">${fmtJt(tot).replace('Rp ', '')}</text><text x="${cx}" y="${cy + 16}" text-anchor="middle" class="dc2">aktual</text></svg><ul class="dlist">${legend}</ul></div>`;
}
function divergeSvg(base, dim = 'segmen') {
  const by = new Map();
  for (const r of base) { const key = r[dim]; if (typeof r.nilai !== 'number' || !key) continue; const o = by.get(key) || (by.set(key, { t: 0, a: 0 }), by.get(key)); if (isTgt(r)) o.t += r.nilai; else if (isAct(r)) o.a += r.nilai; }
  const items = [...by.entries()].filter(([, o]) => o.t).map(([k, o]) => ({ k, gap: o.a - o.t, p: o.a / o.t * 100 })).sort((x, y) => x.gap - y.gap);
  if (!items.length) return '<p class="muted" style="padding:16px 0">Tidak ada nilai.</p>';
  const W = 760, rh = 26, mg = { l: 150, r: 70, t: 8, b: 8 }, H = mg.t + mg.b + rh * items.length;
  const mx = Math.max(...items.map(e => Math.abs(e.gap)), 1), cx = mg.l + (W - mg.l - mg.r) / 2, half = (W - mg.l - mg.r) / 2;
  let g = `<line x1="${cx}" x2="${cx}" y1="${mg.t}" y2="${H - mg.b}" class="zero"/>`;
  items.forEach((e, i) => {
    const y = mg.t + i * rh, w = Math.abs(e.gap) / mx * half, x = e.gap >= 0 ? cx : cx - w, cls = e.gap >= 0 ? 'bt-up' : 'bt-dn';
    g += `<text x="${mg.l - 8}" y="${y + rh / 2 + 4}" class="axt" text-anchor="end" style="font-size:12px;fill:var(--ink)">${esc(e.k.length > 20 ? e.k.slice(0, 19) + '…' : e.k)}</text>`;
    g += `<rect x="${x}" y="${y + 5}" width="${Math.max(w, 1.5)}" height="${rh - 10}" rx="3" class="${cls}"><title>${esc(e.k)}: ${e.gap >= 0 ? '+' : '−'}${NF.format(Math.abs(e.gap))} Rp juta (${fmtPct(e.p)})</title></rect>`;
    g += `<text x="${W - mg.r + 8}" y="${y + rh / 2 + 4}" class="axt ${e.gap < 0 ? 'neg' : 'pos'}" style="font-size:12px;font-weight:700">${fmtPct(e.p)}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Selisih target per segmen">${g}</svg>`;
}
function stackSvg(base) {
  const byM = new Map(), keys = new Set();
  for (const r of base) { if (typeof r.nilai !== 'number' || !isAct(r) || !r.bulan || !r.revenue) continue; const m = r.bulan.slice(0, 7); keys.add(r.revenue); const mm = byM.get(m) || (byM.set(m, {}), byM.get(m)); mm[r.revenue] = (mm[r.revenue] || 0) + r.nilai; }
  const ms = [...byM.keys()].sort(), ks = [...keys].sort();
  if (ms.length < 2) return '<p class="muted" style="padding:16px 0">Data bulan belum cukup.</p>';
  const W = 760, H = 280, mg = { l: 70, r: 16, t: 14, b: 36 };
  const tots = ms.map(m => ks.reduce((s, k) => s + (byM.get(m)[k] || 0), 0)), ymax = Math.max(...tots) * 1.05;
  const X = i => mg.l + i / (ms.length - 1) * (W - mg.l - mg.r), Y = v => mg.t + (1 - v / ymax) * (H - mg.t - mg.b);
  let g = '';
  for (let k = 0; k <= 4; k++) { const v = ymax * k / 4; g += `<line x1="${mg.l}" x2="${W - mg.r}" y1="${Y(v)}" y2="${Y(v)}" class="gl"/><text x="${mg.l - 8}" y="${Y(v) + 4}" class="axt" text-anchor="end">${fmtJt(v).replace('Rp ', '')}</text>`; }
  let base0 = ms.map(() => 0);
  ks.forEach((k, ki) => {
    const top = ms.map((m, i) => base0[i] + (byM.get(m)[k] || 0));
    const up = ms.map((_, i) => `${i ? 'L' : 'M'}${X(i)},${Y(top[i])}`).join(' ');
    const dn = [...ms.keys()].reverse().map(i => `L${X(i)},${Y(base0[i])}`).join(' ');
    g += `<path d="${up} ${dn} Z" class="sa c${ki % 5}"><title>${esc(k)}</title></path>`;
    base0 = top;
  });
  ms.forEach((m, i) => { if (i % Math.ceil(ms.length / 12) === 0 || i === ms.length - 1) g += `<text x="${X(i)}" y="${H - 12}" class="axt" text-anchor="middle">${MON[+m.slice(5, 7) - 1]}</text>`; });
  const leg = ks.map((k, i) => `<span><i class="sw c${i % 5}"></i>${esc(k)}</span>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Komposisi revenue stream per bulan">${g}</svg><div class="legend" style="margin-top:6px">${leg}</div>`;
}
function bulletSvg(base) {
  const by = new Map();
  for (const r of base) { if (typeof r.nilai !== 'number' || !r.segmen) continue; const o = by.get(r.segmen) || (by.set(r.segmen, { t: 0, a: 0 }), by.get(r.segmen)); if (isTgt(r)) o.t += r.nilai; else if (isAct(r)) o.a += r.nilai; }
  const items = [...by.entries()].filter(([, o]) => o.t).sort((x, y) => y[1].t - x[1].t);
  if (!items.length) return '<p class="muted" style="padding:16px 0">Tidak ada nilai.</p>';
  const W = 760, rh = 52, mg = { l: 210, r: 90, t: 6, b: 6 }, H = mg.t + mg.b + rh * items.length;
  const mx = Math.max(...items.map(([, o]) => o.t)) * 1.05, sc = v => (W - mg.l - mg.r) * v / mx;
  let g = '';
  items.forEach(([k, o], i) => {
    const y = mg.t + i * rh, p = o.a / o.t * 100, bad = p < 100;
    g += `<text x="${mg.l - 10}" y="${y + 22}" class="axt" text-anchor="end" style="font-size:12px;fill:var(--ink)">${esc(k.length > 24 ? k.slice(0, 23) + '…' : k)}</text>`;
    g += `<text x="${mg.l - 10}" y="${y + 38}" class="axt" text-anchor="end">Target ${fmtJt(o.t).replace('Rp ', '')}</text>`;
    g += `<rect x="${mg.l}" y="${y + 8}" width="${sc(o.t)}" height="22" rx="4" class="bl-band"/>`;
    g += `<rect x="${mg.l}" y="${y + 16}" width="${sc(o.a)}" height="6" rx="3" class="${bad ? 'bl-bad' : 'bl-ok'}"><title>${esc(k)} — aktual ${NF.format(o.a)} / target ${NF.format(o.t)}</title></rect>`;
    g += `<line x1="${mg.l + sc(o.t)}" x2="${mg.l + sc(o.t)}" y1="${y + 6}" y2="${y + 32}" class="bl-tgt"/>`;
    g += `<text x="${W - mg.r + 10}" y="${y + 24}" class="axt ${bad ? 'neg' : 'pos'}" style="font-size:13px;font-weight:700">${fmtPct(p)}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Bullet chart pencapaian per segmen">${g}</svg><p class="muted" style="margin:6px 0 0;font-size:12px">Bar tipis = aktual, pita abu = target, garis tegak = batas target.</p>`;
}
function treemapSvg(base) {
  const by = new Map();
  for (const r of base) { if (typeof r.nilai !== 'number' || !isAct(r) || !r.segmen) continue; const k = r.segmen + '\u0000' + (r.produk || '-'); by.set(k, (by.get(k) || 0) + r.nilai); }
  const leaves = [...by.entries()].map(([k, v]) => { const [seg, pr] = k.split('\u0000'); return { seg, pr, v }; }).filter(e => e.v > 0).sort((a, b) => b.v - a.v);
  if (!leaves.length) return '<p class="muted" style="padding:16px 0">Tidak ada nilai aktual.</p>';
  const W = 760, H = 320, total = leaves.reduce((s, e) => s + e.v, 0), out = [];
  const lay = (items, x, y, w, h, horiz) => {
    if (items.length === 1) { out.push({ ...items[0], x, y, w, h }); return; }
    const sum = items.reduce((s, e) => s + e.v, 0); let acc = 0, cut = 1;
    for (let i = 0; i < items.length - 1; i++) { acc += items[i].v; cut = i + 1; if (acc >= sum / 2) break; }
    const a = items.slice(0, cut), b = items.slice(cut), fa = a.reduce((s, e) => s + e.v, 0) / sum;
    if (horiz) { lay(a, x, y, w * fa, h, !horiz); lay(b, x + w * fa, y, w * (1 - fa), h, !horiz); }
    else { lay(a, x, y, w, h * fa, !horiz); lay(b, x, y + h * fa, w, h * (1 - fa), !horiz); }
  };
  lay(leaves, 0, 0, W, H, true);
  const pal = {}; let pi = 0; const pc = seg => pal[seg] ?? (pal[seg] = `c${pi++ % 5}`);
  const g = out.map(e => {
    const pad = 2, lab = e.w > 90 && e.h > 36;
    return `<g><rect x="${e.x + pad}" y="${e.y + pad}" width="${Math.max(0, e.w - pad * 2)}" height="${Math.max(0, e.h - pad * 2)}" rx="6" class="tm ${pc(e.seg)}"><title>${esc(e.seg)} · ${esc(e.pr)}: ${NF.format(e.v)} Rp juta (${fmtPct(e.v / total * 100)})</title></rect>${lab ? `<text x="${e.x + 10}" y="${e.y + 20}" class="tml">${esc(e.pr)}</text><text x="${e.x + 10}" y="${e.y + 36}" class="tmv">${fmtPct(e.v / total * 100)}</text>` : ''}</g>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Treemap segmen dan produk">${g}</svg><p class="muted" style="margin:6px 0 0;font-size:12px">Ukuran kotak = nilai aktual. Warna = segmen customer.</p>`;
}
function renderCharts(base) {
  $('#chCurve').innerHTML = curveSvg(base);
  $('#chDiv').innerHTML = divergeSvg(base);
  $('#chDonut').innerHTML = donutSvg(base, 'produk');
  $('#chStack').innerHTML = stackSvg(base);
  $('#chBullet').innerHTML = bulletSvg(base);
  $('#chTree').innerHTML = treemapSvg(base);
}
$('#bizDim').onchange = e => { S.bizDim = e.target.value; renderBiz(); };
$('#priDim').onchange = e => { S.priDim = e.target.value; renderBiz(); };
$('#parN').onchange = e => { S.parN = +e.target.value; renderBiz(); };

/* ===================================================================
   Dept Head: Monitoring Tim AM (Drill-down per AM)
=================================================================== */
function renderTeam() {
  if (!isDeptHead()) return;
  const isT = r => /target/i.test(r.tipe), isA = r => /aktual|forecast/i.test(r.tipe);
  const byAm = new Map();
  for (const r of S.rows) {
    const am = r.am || '(Tanpa AM)';
    let o = byAm.get(am);
    if (!o) byAm.set(am, o = { am, t: 0, a: 0, rows: 0, custs: new Set() });
    o.rows++;
    if (r.klien) o.custs.add(r.klien);
    if (typeof r.nilai === 'number') {
      if (isT(r)) o.t += r.nilai;
      else if (isA(r)) o.a += r.nilai;
    }
  }
  const list = [...byAm.values()].sort((x, y) => (y.t + y.a) - (x.t + x.a));
  const totT = list.reduce((s, x) => s + x.t, 0);
  const totA = list.reduce((s, x) => s + x.a, 0);
  const totP = totT ? (totA / totT * 100) : 0;
  const onTrack = list.filter(x => x.t && (x.a / x.t * 100) >= 100).length;

  $('#teamKpis').innerHTML = [
    ['Total Account Manager', NI.format(list.length), `${onTrack} AM mencapai ≥ 100%`],
    ['Akumulasi Target Tim', fmtJt(totT), `${NF.format(totT)} Rp juta`],
    ['Akumulasi Aktual/Forecast', fmtJt(totA), `${NF.format(totA)} Rp juta`],
    ['Pencapaian Tim', totT ? fmtPct(totP) : '—', `Selisih ${sgn(totA - totT)} Rp juta`],
  ].map(([a, b, c]) => `<div class="kpi"><small>${a}</small><strong>${b}</strong><em>${c}</em></div>`).join('');

  $('#teamClearBtn').classList.toggle('hide', !S.flt.am);
  $('#teamClearBtn').onclick = () => { S.flt.am = ''; S.page = 1; render(); };

  $('#teamGrid').innerHTML = !list.length
    ? '<div class="empty"><b>Belum ada data AM</b></div>'
    : list.map(o => {
        const p = o.t ? (o.a / o.t * 100) : 0;
        const gap = o.a - o.t;
        const active = S.flt.am === o.am;
        return `
          <article class="team-card ${active ? 'active' : ''}">
            <div class="tc-top">
              <span class="tc-name">${esc(o.am)}</span>
              <span class="tc-pct ${p >= 100 ? 'hi' : 'lo'}">${o.t ? fmtPct(p) : '—'}</span>
            </div>
            <div class="tc-bar"><i style="width:${Math.min(100, Math.max(0, p))}%"></i></div>
            <div class="tc-stats">
              <div><span>Target</span><b>${NF.format(o.t)} jt</b></div>
              <div><span>Aktual/Fcst</span><b>${NF.format(o.a)} jt</b></div>
              <div><span>Selisih</span><b class="${gap < 0 ? 'gp neg' : ''}">${sgn(gap)} jt</b></div>
              <div><span>Customer</span><b>${NI.format(o.custs.size)} klien</b></div>
            </div>
            <div class="tc-foot">
              <span>${NI.format(o.rows)} baris data</span>
              <button type="button" class="btn primary sm team-drill" data-am="${esc(o.am)}">Drill-down AM →</button>
            </div>
          </article>
        `;
      }).join('');

  $$('.team-drill', $('#teamGrid')).forEach(btn => {
    btn.onclick = () => {
      S.flt.am = btn.dataset.am;
      S.page = 1;
      setTab('dash');
      toast(`Memantau AM: ${btn.dataset.am}`, 'ok');
    };
  });
}

/* ===================================================================
   Riwayat Audit
=================================================================== */
async function loadAudit() {
  S.audit.loading = true;
  S.audit.error = '';
  renderAudit();
  try {
    const params = new URLSearchParams({ limit: String(S.audit.limit), offset: String(S.audit.offset) });
    if (S.audit.action) params.set('action', S.audit.action);
    if (S.audit.user) params.set('user', S.audit.user);
    const res = await api('GET', `/audit?${params.toString()}`);
    S.audit.entries = res.entries || [];
    S.audit.total = res.total || 0;
  } catch (e) {
    S.audit.error = e.message;
  } finally {
    S.audit.loading = false;
    renderAudit();
  }
}

function renderAudit() {
  const body = $('#auditBody');
  const meta = $('#auditMeta');
  if (S.audit.loading) {
    meta.textContent = 'Memuat…';
    body.innerHTML = '<div class="empty"><b>Memuat riwayat audit…</b></div>';
    return;
  }
  if (S.audit.error) {
    meta.textContent = 'Gagal memuat';
    body.innerHTML = `<div class="empty"><b>Gagal memuat riwayat audit</b>${esc(S.audit.error)}<br><br><button type="button" class="btn primary sm" id="auditRetryBtn">Coba Lagi</button></div>`;
    $('#auditRetryBtn').onclick = loadAudit;
    return;
  }
  const list = S.audit.entries;
  meta.textContent = `(${NI.format(S.audit.total)} entri · halaman ${Math.floor(S.audit.offset / S.audit.limit) + 1})`;
  if (!list.length) {
    body.innerHTML = '<div class="empty"><b>Belum ada catatan perubahan</b>Setiap penambahan, pengeditan, atau penghapusan melalui aplikasi akan muncul di sini.</div>';
  } else {
    body.innerHTML = `
      <table>
        <thead><tr><th class="nosort">Waktu</th><th class="nosort">Pengguna</th><th class="nosort">Role</th><th class="nosort">Aksi</th><th class="nosort">Record ID</th><th class="nosort">Field</th><th class="nosort">Nilai Lama</th><th class="nosort">Nilai Baru</th><th class="nosort">Sumber</th><th class="nosort">Status</th><th class="nosort">IP Address</th></tr></thead>
        <tbody>${list.map(e => `
          <tr>
            <td>${esc(e.time ? new Date(e.time).toLocaleString('id-ID') : '—')}</td>
            <td><b>${esc(e.by || '—')}</b><small class="muted">${esc(e.userId || '')}</small></td>
            <td>${esc(e.role || '—')}</td>
            <td><span class="pill">${esc(e.action || 'LEGACY')}</span></td>
            <td class="muted">${esc(e.id || '—')}</td>
            <td>${esc(e.col || '—')}</td>
            <td class="muted">${esc(e.oldVal || '—')}</td>
            <td>${esc(e.newVal || '—')}</td>
            <td>${esc(e.source || '—')}</td>
            <td>${esc(e.status || 'RECORDED')}</td>
            <td class="muted">${esc(e.ip || '—')}</td>
          </tr>`).join('')}
        </tbody>
      </table>`;
  }
  const prev = $('#auditPrevBtn'), next = $('#auditNextBtn'), pageInfo = $('#auditPageInfo');
  if (prev) prev.disabled = S.audit.offset <= 0;
  if (next) next.disabled = S.audit.offset + S.audit.limit >= S.audit.total;
  if (pageInfo) pageInfo.textContent = S.audit.total ? `${S.audit.offset + 1}–${Math.min(S.audit.offset + list.length, S.audit.total)} dari ${S.audit.total}` : '0 entri';
}

$('#auditRefreshBtn').onclick = () => { S.audit.offset = 0; loadAudit(); };
$('#auditPrevBtn').onclick = () => { S.audit.offset = Math.max(0, S.audit.offset - S.audit.limit); loadAudit(); };
$('#auditNextBtn').onclick = () => { if (S.audit.offset + S.audit.limit < S.audit.total) { S.audit.offset += S.audit.limit; loadAudit(); } };
$('#auditActionFilter').onchange = e => { S.audit.action = e.target.value; S.audit.offset = 0; loadAudit(); };
$('#auditUserFilter').onchange = e => { S.audit.user = e.target.value.trim(); S.audit.offset = 0; loadAudit(); };


/* ===================================================================
   Ekspor CSV
=================================================================== */
const csvq = s => '"' + String(s ?? '').replace(/"/g, '""') + '"';
function toCsv(rows) { return [FIELDS.map(f => csvq(f.l)).join(','), ...rows.map(r => FIELDS.map(f => f.k === 'nilai' ? (typeof r.nilai === 'number' ? r.nilai : csvq(r.nilai)) : csvq(r[f.k])).join(','))].join('\r\n'); }
function exportCsv(kind) {
  const rows = kind === 'all' ? [...S.rows].sort((a, b) => (a._row ?? Infinity) - (b._row ?? Infinity)) : S.view.list;
  const txt = toCsv(rows);
  if (kind === 'copy') { (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => toast(`${NI.format(rows.length)} baris disalin`, 'ok'), () => toast('Tidak dapat menyalin — gunakan Unduh CSV', 'error')); return; }
  const a = document.createElement('a'), d = new Date(), p = n => String(n).padStart(2, '0');
  a.href = URL.createObjectURL(new Blob(['\uFEFF' + txt], { type: 'text/csv;charset=utf-8' }));
  a.download = `am-data-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.csv`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000); toast(`${NI.format(rows.length)} baris diunduh`, 'ok');
}
$('#exportBtn').onclick = e => { e.stopPropagation(); const m = $('#exportMenu'); m.classList.toggle('hide'); $('#exportBtn').setAttribute('aria-expanded', !m.classList.contains('hide')); };
$('#exportMenu').onclick = e => { const b = e.target.closest('[data-exp]'); if (b) { exportCsv(b.dataset.exp); $('#exportMenu').classList.add('hide'); } };
document.addEventListener('click', () => { $('#exportMenu').classList.add('hide'); $('#colMenu').classList.add('hide'); });

/* ===================================================================
   Navigasi Sidebar & Kontrol
=================================================================== */
const PAGE_META = {
  dash: ['Ringkasan & KPI', 'Pantau realisasi target, tren bulanan, dan heatmap pencapaian.'],
  biz: ['Nilai Bisnis & Pipeline', 'Analisis komposisi produk, kualitas pipeline RKAP, peta prioritas, dan konsentrasi customer.'],
  data: ['Data Kinerja AM', 'Kelola baris data target dan aktual/forecast dengan pencarian dan edit cepat.'],
  team: ['Monitoring Tim AM', 'Pantau performa seluruh Account Manager dan lakukan drill-down per AM.'],
  audit: ['Riwayat Audit', 'Catatan perubahan data lengkap beserta identitas pengguna.'],
  customers: ['Customer Intelligence', 'Analisis customer baru berdasarkan penanda RKAP dan riwayat kemunculan data.'],
  etl: ['Data Management & ETL', 'Validasi, normalisasi, dan impor data terstruktur sebelum dipublikasikan.'],
};

function navToggle(on) {
  const app = $('#viewApp');
  const open = app.classList.toggle('nav-on', on);
  $('#navToggle').setAttribute('aria-expanded', open);
}
$('#navToggle').onclick = () => navToggle();
$('#navScrim').onclick = () => navToggle(false);

function setTab(t) {
  if (t === 'team' && !isDeptHead()) t = 'dash';
  if (t === 'audit' && !isDeptHead()) t = 'dash';
  if (t === 'etl' && !isDeptHead()) t = 'data';
  S.tab = t;
  $$('.k-nv[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  const [title, sub] = PAGE_META[t] || PAGE_META.dash;
  $('#pageTitle').textContent = title;
  $('#pageSub').textContent = sub;

  const showToolbar = ['data', 'dash', 'biz', 'customers'].includes(t);
  $('#toolbar').classList.toggle('hide', !showToolbar);
  $('#periodBar').classList.toggle('hide', !['dash', 'biz'].includes(t));

  $('#paneData').classList.toggle('hide', t !== 'data');
  $('#paneCustomers').classList.toggle('hide', t !== 'customers');
  $('#paneEtl').classList.toggle('hide', t !== 'etl');
  $('#paneDash').classList.toggle('hide', t !== 'dash');
  $('#paneBiz').classList.toggle('hide', t !== 'biz');
  $('#paneTeam').classList.toggle('hide', t !== 'team');
  $('#paneAudit').classList.toggle('hide', t !== 'audit');
  $('#navEtlBtn').classList.toggle('hide', !isDeptHead());
  $('[data-tab="audit"]').classList.toggle('hide', !isDeptHead());

  navToggle(false);
  if (t === 'audit') loadAudit();
  render();
}
$$('.k-nv[data-tab]').forEach(b => b.onclick = () => setTab(b.dataset.tab));

let qt;
$('#q').addEventListener('input', e => {
  clearTimeout(qt);
  qt = setTimeout(() => { S.q = e.target.value; S.page = 1; render(); }, 120);
  $('#qClear').classList.toggle('hide', !e.target.value);
});
$('#qClear').onclick = () => { $('#q').value = ''; S.q = ''; S.page = 1; render(); $('#q').focus(); };
$('#incomplete').onchange = e => { S.inc = e.target.checked; S.page = 1; render(); };
$('#resetBtn').onclick = resetFilters;
$('#moreBtn').onclick = () => { $('#toolbar').classList.toggle('show-more'); renderFilters(); };
$('#addBtn').onclick = () => S.loaded ? openForm('add') : toast('Tunggu data selesai dimuat', 'warn');
$('#reload').onclick = () => { if (pending()) return toast('Masih menyimpan perubahan — tunggu sebentar', 'warn'); pull(); };
$('#syncRetry').onclick = retryFailed;
$('#pageSize').value = String(S.size);
if ($('#pageSize').value !== String(S.size)) { S.size = 50; $('#pageSize').value = '50'; }
$('#pageSize').onchange = e => { S.size = +e.target.value; store.set('size', S.size); S.page = 1; render(); };
$('#pFirst').onclick = () => { S.page = 1; render(); };
$('#pPrev').onclick = () => { S.page--; render(); };
$('#pNext').onclick = () => { S.page++; render(); };
$('#pLast').onclick = () => { S.page = 1e9; render(); };
$('#pInput').onchange = e => { S.page = parseInt(e.target.value) || 1; render(); };
$('#pInput').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };

document.addEventListener('keydown', e => {
  if (S.screen !== 'app') return;
  if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !dlg.open) { e.preventDefault(); $('#q').focus(); $('#q').select(); }
  if (e.key === 'Escape') {
    navToggle(false);
    if (document.activeElement === $('#q') && $('#q').value) $('#qClear').click();
  }
});
window.addEventListener('beforeunload', e => { if (pending() || failed().length) { e.preventDefault(); e.returnValue = ''; } });
setInterval(() => {
  if (S.screen === 'app' && !document.hidden && S.loaded && !pending() && !failed().length && !dlg.open && !$('#ask').open && !$('#tbody input')) {
    pull({ silent: true });
  }
}, 180000);

/* ===================================================================
   Init: Cek Sesi Autentikasi
=================================================================== */
(async function init() {
  try {
    const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
    if (res.ok) {
      const data = await res.json();
      enterApp(data.user, data.mode);
      return;
    }
  } catch (e) {}
  setScreen('landing');
})();
