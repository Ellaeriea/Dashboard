require('dotenv').config();
const express = require('express');
const compression = require('compression');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { google } = require('googleapis');
const Normalize = require('./public/normalize');

const E = process.env;
const SID = (E.SPREADSHEET_ID || '').trim();
let SN = E.SHEET_NAME || 'Main';
const HR = +(E.HEADER_ROW || 1);
const PORT = +(E.PORT || 3000);
const HOST = E.HOST || '127.0.0.1';
const TOKEN = E.APP_TOKEN || '';
const KEY = path.resolve(E.GOOGLE_APPLICATION_CREDENTIALS || './secrets/service-account.json');
const SESSION_SECRET = E.SESSION_SECRET || crypto.createHash('sha256').update(SID || 'peruri-am-dashboard-local-secret').digest('hex');

const USE_DB = Boolean(E.SUPABASE_URL) && E.DATA_SOURCE !== 'local';
const USE_SHEETS = !USE_DB && Boolean(SID) && E.DATA_SOURCE !== 'local';
const MODE = USE_DB ? 'db' : USE_SHEETS ? 'sheets' : 'local';
const DATA_DIR = path.join(__dirname, 'data');
const ON_VERCEL = Boolean(E.VERCEL);

const WRITE_DIR = ON_VERCEL ? '/tmp' : DATA_DIR;
const DEMO = MODE === 'local';
const DUMMY_FILE = path.join(DATA_DIR, 'dummy-data.json');
const LOCAL_STORE_FILE = path.join(WRITE_DIR, 'local-store.json');
const LOCAL_AUDIT_FILE = path.join(WRITE_DIR, 'local-audit.json');
const USERS_FILE = path.resolve(E.USERS_FILE || path.join(DATA_DIR, 'users.json'));

/* ------------------------------------------------------------------
   Pemetaan kolom: 
------------------------------------------------------------------- */
const FIELDS = [
  { k: 'am',        h: 'Nama AM',            al: ['nama am (updated)', 'account manager'] },
  { k: 'klien',     h: 'Customer',           al: ['klien', 'client'] },
  { k: 'approach',  h: 'Customer Approach' },
  { k: 'bumn',      h: 'BUMN Group',         al: ['bumn/bumn grup/ non bumn', 'bumn/bumn grup/non bumn'] },
  { k: 'segmen',    h: 'Segment Customer' },
  { k: 'revenue',   h: 'Revenue Stream',     al: ['revenue stream (new)'] },
  { k: 'produk',    h: 'Product' },
  { k: 'subproduk', h: 'Sub Product',        al: ['current sub product'] },
  { k: 'rkap25',    h: 'RKAP 2025' },
  { k: 'rkap26',    h: 'RKAP 2026' },
  { k: 'opty',      h: 'Opty Type' },
  { k: 'bulan',     h: 'Bulan',              type: 'date' },
  { k: 'tipe',      h: 'Tipe' },
  { k: 'nilai',     h: 'Nilai (Rp Juta)',    type: 'num' },
];
const FBY = Object.fromEntries(FIELDS.map(f => [f.k, f]));
const META = ['_id', '_upd', '_by', '_deleted'];

/* ---------- helpers ---------- */
class HttpError extends Error {
  constructor(status, msg, extra) {
    super(msg);
    this.status = status;
    this.extra = extra || {};
  }
}
const colL = n => { let s = ''; for (n++; n > 0; n = ((n - 1) / 26) | 0) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
const dr = a => `'${SN.replace(/'/g, "''")}'!${a}`;
const normH = s => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const safe = x => typeof x === 'string' && /^[=+@-]/.test(x) && !/^-?\d+([.,]\d+)?$/.test(x) ? "'" + x : x;

let q = Promise.resolve();
const serial = f => { const r = q.then(f); q = r.catch(() => {}); return r; };

function toIso(v) {
  if (v == null || v === '') return '';
  if (typeof v === 'number') { if (!isFinite(v) || v < 1) return ''; return new Date(Math.floor(v - 25569) * 864e5).toISOString().slice(0, 10); }
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(v).trim());
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
}
function cellVal(f, v) {
  if (v == null || v === '') return '';
  if (f.type === 'date') return toIso(v);
  if (f.type === 'num') { const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : String(v); }
  return String(v);
}
function coerce(f, val) {
  if (val == null || val === '') return '';
  if (f.type === 'num') {
    const n = typeof val === 'number' ? val : Number(String(val).trim().replace(',', '.'));
    if (!Number.isFinite(n)) throw new HttpError(400, `${f.h}: harus berupa angka.`);
    return n;
  }
  if (f.type === 'date') {
    const s = String(val).trim(), m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m || isNaN(Date.parse(s)) || +m[1] < 2000 || +m[1] > 2100) throw new HttpError(400, `${f.h}: format tanggal harus YYYY-MM-DD.`);
    return s;
  }
  if (!['string', 'number', 'boolean'].includes(typeof val)) throw new HttpError(400, `${f.h}: nilai tidak valid.`);
  if (f.k === 'am') return Normalize.amName(val, loadUsers().map(u => u.amName)).slice(0, 300);
  return String(val).replace(/\s+/g, ' ').trim().slice(0, 300);
}
function buildValues(values) {
  const out = {};
  for (const [k, val] of Object.entries(values || {})) { const f = FBY[k]; if (f) out[k] = coerce(f, val); }
  return out;
}

const DB = USE_DB ? require('./db')({ url: E.SUPABASE_URL, key: E.SUPABASE_SECRET_KEY || E.SUPABASE_SERVICE_ROLE_KEY, HttpError, FIELDS, buildValues, coerce }) : null;

/* ---------- Auth & Multi-Role (AM & Dept Head) ---------- */
function loadUsers() {
  return [...baseUsers(), ...webUsers];
}
function baseUsers() {
  if (E.USERS_JSON) return JSON.parse(E.USERS_JSON);
  // Data asli (Google Sheets) tidak boleh memakai akun demo bawaan.
  if (!DEMO) return [];
  try {
    return JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
  } catch (e) {
    return [
      { id: 'dh-01', email: 'depthead@peruri.co.id', username: 'depthead', password: 'peruri2026', name: 'Kepala Departemen AM', role: 'dept_head', title: 'Dept Head — Account Management', amName: null },
      { id: 'am-01', email: 'citra.kirana@peruri.co.id', username: 'citra', password: 'peruri2026', name: 'Citra Kirana', role: 'am', title: 'Account Manager', amName: 'Citra Kirana' },
    ];
  }
}

/* ---------- Pengguna yang ditambahkan lewat web ---------- */
let webUsers = [], webUsersAt = 0;
const USERS_TAB = '_app_users';
const LOCAL_USERS_FILE = path.join(WRITE_DIR, 'local-users.json');

async function syncUsers(force) {
  if (!force && Date.now() - webUsersAt < 10000) return;
  if (DB) webUsers = await DB.users();
  else if (!USE_SHEETS) {
    webUsers = fs.existsSync(LOCAL_USERS_FILE) ? JSON.parse(fs.readFileSync(LOCAL_USERS_FILE, 'utf8')) : [];
  } else {
    const meta = await retry(() => sheets.spreadsheets.get({ spreadsheetId: SID, fields: 'sheets.properties.title' }));
    if (!meta.data.sheets.some(s => s.properties.title === USERS_TAB)) {
      await retry(() => sheets.spreadsheets.batchUpdate({ spreadsheetId: SID, requestBody: { requests: [{ addSheet: { properties: { title: USERS_TAB } } }] } }));
    }
    webUsers = (await get(`'${USERS_TAB}'!A1:A`)).filter(r => r[0]).map(r => JSON.parse(r[0]));
  }
  webUsersAt = Date.now();
}

async function saveWebUsers(list, { add, remove } = {}) {
  if (DB) await (add ? DB.addUser(add) : DB.removeUser(remove));
  else if (!USE_SHEETS) fs.writeFileSync(LOCAL_USERS_FILE, JSON.stringify(list));
  else {
    await retry(() => V.clear({ spreadsheetId: SID, range: `'${USERS_TAB}'!A1:A` }));
    if (list.length) await put(`'${USERS_TAB}'!A1`, list.map(u => [JSON.stringify(u)]), true);
  }
  webUsers = list; webUsersAt = Date.now();
}

const hashPw = (pw, salt = crypto.randomBytes(16).toString('hex')) => `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
const checkPw = (u, pw) => u.hash ? hashPw(pw, u.hash.split(':')[0]) === u.hash : u.password === pw;

function deptHeadOnly(user) {
  if (user.role !== 'dept_head') throw new HttpError(403, 'Hanya Dept Head yang dapat mengelola pengguna.');
}
function listUsers(user) {
  deptHeadOnly(user);
  const web = new Set(webUsers.map(u => u.id));
  return { permanent: !DEMO, mode: MODE, users: loadUsers().map(u => ({ ...sanitizeUser(u), removable: web.has(u.id) })) };
}
async function addUser(body, user) {
  deptHeadOnly(user);
  await syncUsers(true);
  const text = v => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  const name = text(body.name), username = text(body.username).toLowerCase(), email = text(body.email).toLowerCase();
  const password = String(body.password || ''), role = body.role === 'dept_head' ? 'dept_head' : 'am';
  if (!name || !/^[a-z0-9._-]{3,30}$/.test(username) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'Isi nama, username (3-30 huruf/angka tanpa spasi), dan email yang valid.');
  if (password.length < 8 || password.length > 100) throw new HttpError(400, 'Password minimal 8 karakter.');
  const taken = new Set(loadUsers().flatMap(u => [u.username, u.email, u.name].map(x => String(x).toLowerCase())));
  if ([username, email, name.toLowerCase()].some(x => taken.has(x))) throw new HttpError(409, 'Nama, username, atau email sudah dipakai.');
  const added = { id: `web-${crypto.randomUUID()}`, name, username, email, role, amName: role === 'am' ? name : null, hash: hashPw(password) };
  await saveWebUsers([...webUsers, added], { add: added });
  await audit(user, added.id, 'CREATE', [['Pengguna baru', '', `${username} (${role})`]]);
  return { ok: true };
}
async function removeUser(id, user) {
  deptHeadOnly(user);
  await syncUsers(true);
  const target = webUsers.find(u => u.id === id);
  if (!target) throw new HttpError(404, 'Pengguna tidak ditemukan atau akun bawaan.');
  if (id === user.id) throw new HttpError(400, 'Tidak bisa menghapus akun sendiri.');
  await saveWebUsers(webUsers.filter(u => u.id !== id), { remove: id });
  await audit(user, id, 'DELETE', [['Pengguna', target.username, 'Dihapus']]);
  return { ok: true };
}

const sanitizeUser = u => ({
  id: u.id,
  email: u.email,
  username: u.username,
  name: u.name,
  role: u.role,
  title: u.title || (u.role === 'dept_head' ? 'Dept Head' : 'Account Manager'),
  amName: u.amName || null,
});

function parseCookies(req) {
  const raw = req.headers.cookie || '';
  const out = {};
  raw.split(';').forEach(part => {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      out[k] = v;
    }
  });
  return out;
}

function signSession(user) {
  const payload = Buffer.from(JSON.stringify({
    id: user.id,
    exp: Date.now() + 7 * 864e5,
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySession(token) {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || !data.id || Date.now() > data.exp) return null;
    const u = loadUsers().find(x => x.id === data.id);
    return u ? sanitizeUser(u) : null;
  } catch (e) {
    return null;
  }
}

function getSessionUser(req) {
  const cookies = parseCookies(req);
  if (cookies.am_session) {
    const u = verifySession(cookies.am_session);
    if (u) return u;
  }
  const bearer = req.get('authorization');
  if (bearer && bearer.startsWith('Bearer ')) {
    const tok = bearer.slice(7);
    if (TOKEN && tok === TOKEN) {
      return { id: 'token-dh', email: 'token@local', username: 'admin', name: 'Dept Head (Token)', role: 'dept_head', title: 'Dept Head', amName: null };
    }
  }
  return null;
}

const sameAm = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

function scopeRowsForUser(rows, user) {
  if (!user || user.role === 'dept_head') return rows;
  return rows.filter(r => sameAm(r[2], user.amName));
}

function assertRowAccess(rowArr, user) {
  if (!user) throw new HttpError(401, 'Silakan login terlebih dahulu.');
  if (user.role === 'dept_head') return;
  if (!sameAm(rowArr[2], user.amName)) {
    throw new HttpError(403, `Akses ditolak: Anda hanya dapat mengelola data milik AM "${user.amName}".`);
  }
}

/* ===================================================================
   BACKEND 1: Google Sheets
=================================================================== */
let sheets, V;
if (USE_SHEETS) {
  sheets = google.sheets({
    version: 'v4',
    auth: new google.auth.GoogleAuth({ ...(E.GOOGLE_SERVICE_ACCOUNT_JSON ? { credentials: JSON.parse(E.GOOGLE_SERVICE_ACCOUNT_JSON) } : { keyFile: KEY }), scopes: ['https://www.googleapis.com/auth/spreadsheets'] }),
  });
  V = sheets.spreadsheets.values;
}

async function retry(fn, tries = 4) {
  for (let i = 0; ; i++) {
    try { return await fn(); }
    catch (e) {
      const c = +(e.code || e.status || (e.response && e.response.status)) || 0;
      const transient = c === 429 || c >= 500 || /ECONNRESET|ETIMEDOUT|EAI_AGAIN|socket hang up/i.test(String(e.message));
      if (!transient || i >= tries - 1) throw e;
      await sleep(1000 * 2 ** i + Math.random() * 300);
    }
  }
}
const get = async r => (await retry(() => V.get({ spreadsheetId: SID, range: r, valueRenderOption: 'UNFORMATTED_VALUE' }))).data.values || [];
const put = (r, values, raw) => retry(() => V.update({ spreadsheetId: SID, range: r, valueInputOption: raw ? 'RAW' : 'USER_ENTERED', requestBody: { values } }));

let grid = null, lay = null, cache = null;
const rowOf = new Map();

async function ensureAux() {
  if (DB) return;
  if (!USE_SHEETS) {
    initLocalStore();
    return;
  }
  const r = await retry(() => sheets.spreadsheets.get({ spreadsheetId: SID, fields: 'sheets.properties' }));
  const titles = r.data.sheets.map(s => s.properties.title);
  if (!titles.includes(SN)) {
    const alt = titles.find(t => t.toLowerCase() === SN.toLowerCase());
    if (!alt) throw new Error(`Tab "${SN}" tidak ada. Tab yang ada: ${titles.join(', ')}.`);
    SN = alt;
  }
  if (!titles.includes('_audit')) {
    await retry(() => sheets.spreadsheets.batchUpdate({ spreadsheetId: SID, requestBody: { requests: [{ addSheet: { properties: { title: '_audit' } } }] } }));
    await put("'_audit'!A1", [[
      'Timestamp', 'User ID', 'Nama User', 'Role', 'Action', 'Record ID',
      'Field', 'Old Value', 'New Value', 'Source', 'Status', 'IP Address'
    ]], true);
  } else {
    const auditHead = (await get("'_audit'!A1:L1"))[0] || [];
    if (auditHead[0] !== 'Timestamp' || auditHead.length < 12) {
      // Migrasi header lama: pertahankan seluruh log lama dan tambahkan kolom baru di kanan.
      const old = (await get("'_audit'!A1:F")) || [];
      await put("'_audit'!A1:L1", [[
        'Timestamp', 'User ID', 'Nama User', 'Role', 'Action', 'Record ID',
        'Field', 'Old Value', 'New Value', 'Source', 'Status', 'IP Address'
      ]], true);
      if (old.length > 1) {
        const migrated = old.slice(1).map(r => [r[0] || '', '', r[1] || '', '', 'LEGACY', r[2] || '', r[3] || '', r[4] || '', r[5] || '', 'Legacy Audit', 'RECORDED', '']);
        await put("'_audit'!A2:L", migrated, true);
      }
    }
  }
  grid = r.data.sheets.find(s => s.properties.title === SN).properties;
}

async function ensureCols(n) {
  const have = grid.gridProperties.columnCount;
  if (have >= n) return;
  await retry(() => sheets.spreadsheets.batchUpdate({ spreadsheetId: SID, requestBody: { requests: [{ appendDimension: { sheetId: grid.sheetId, dimension: 'COLUMNS', length: n - have } }] } }));
  grid.gridProperties.columnCount = n;
}

async function loadLayout() {
  const head = ((await get(dr(`A${HR}:ZZ${HR}`)))[0] || []).map(x => String(x ?? '').trim());
  const find = () => {
    const idx = {}, miss = [];
    FIELDS.forEach(f => { const names = [f.h, ...(f.al || [])].map(normH), j = head.findIndex(h => names.includes(normH(h))); j < 0 ? miss.push(f.h) : idx[f.k] = j; });
    META.forEach(m => { const j = head.indexOf(m); j < 0 ? miss.push(m) : idx[m] = j; });
    return { idx, miss };
  };
  let { idx, miss } = find();
  if (miss.length) {
    await ensureCols(head.length + miss.length);
    await put(dr(`${colL(head.length)}${HR}`), [miss], true);
    head.push(...miss);
    ({ idx } = find());
  }
  lay = { head, idx, width: head.length };
  return lay;
}
const getLay = async () => lay || loadLayout();
const rowOut = (L, r, row, id) => [id, row, ...FIELDS.map(f => cellVal(f, r[L.idx[f.k]]))];

async function locateSheet(id) {
  const L = await getLay(), ic = L.idx._id, cl = colL(ic);
  let row = rowOf.get(id);
  if (row) { const r = (await get(dr(`A${row}:ZZ${row}`)))[0] || []; if (r[ic] === id) return { L, row, r }; }
  const col = await get(dr(`${cl}${HR + 1}:${cl}`));
  rowOf.clear();
  col.forEach((c, i) => { if (c[0]) rowOf.set(c[0], HR + 1 + i); });
  row = rowOf.get(id);
  if (!row) return null;
  return { L, row, r: (await get(dr(`A${row}:ZZ${row}`)))[0] || [] };
}

// Audit trail: setiap event ditulis dan ditunggu sebelum API CRUD mengembalikan sukses.
// Seluruh endpoint API diproses melalui serial(), sehingga append audit tidak saling berebut.
async function audit(user, id, action, log, source = 'Web Dashboard', ip = '') {
  const timestamp = new Date().toISOString();
  const actor = user || {};
  const fields = Array.isArray(log) && log.length ? log : [['(record)', '', '']];
  const rows = fields.map(([field, oldValue, newValue]) => [
    timestamp, actor.id || '', actor.name || 'Unknown User', actor.role || '',
    action, id || '', field || '', String(oldValue ?? ''), String(newValue ?? ''),
    source, 'SUCCESS', ip || actor.ip || ''
  ]);
  if (DB) {
    try { await DB.addAudit(rows); }
    catch (e) { console.error('AUDIT_WRITE_FAILED', e.message); throw new HttpError(424, 'Perubahan data sudah diproses, tetapi pencatatan audit gagal. Periksa data sebelum mencoba ulang.', { committed: true, auditFailed: true, recordId: id }); }
    return;
  }
  if (!USE_SHEETS) {
    const entries = rows.map(r => ({
      time: r[0], userId: r[1], by: r[2], role: r[3], action: r[4], id: r[5],
      col: r[6], oldVal: r[7], newVal: r[8], source: r[9], status: r[10], ip: r[11]
    }));
    localAudit.unshift(...entries);
    if (localAudit.length > 5000) localAudit.length = 5000;
    try { saveLocalAudit(); } catch (e) { throw new HttpError(424, 'Perubahan data sudah diproses, tetapi file audit lokal gagal disimpan. Periksa penyimpanan server sebelum mencoba ulang.', { committed: true, auditFailed: true, recordId: id }); }
    return;
  }
  try {
    await retry(() => V.append({
      spreadsheetId: SID, range: "'_audit'!A1", valueInputOption: 'RAW',
      insertDataOption: 'INSERT_ROWS', requestBody: { values: rows }
    }));
  } catch (e) {
    console.error('AUDIT_WRITE_FAILED', { action, id, userId: actor.id, message: e.message });
    throw new HttpError(424, 'Perubahan data sudah diproses, tetapi pencatatan audit ke Google Sheets gagal. Hubungi administrator dan jangan ulangi aksi sebelum status data diperiksa.', { committed: true, auditFailed: true, recordId: id });
  }
}
const metaWrites = (L, row, who) => [['_upd', new Date().toISOString()], ['_by', who]].map(([k, v]) => ({ range: dr(`${colL(L.idx[k])}${row}`), values: [[v]] }));

/* ===================================================================
   BACKEND 2: Local Excel (Data Dummy.xlsx -> dummy-data.json)
=================================================================== */
let localStore = { sheet: 'Main (Updated)', source: 'Data Dummy.xlsx', rows: [], deleted: {} };
let localAudit = [];

function initLocalStore() {
  fs.mkdirSync(WRITE_DIR, { recursive: true });
  if (fs.existsSync(LOCAL_STORE_FILE)) {
    localStore = JSON.parse(fs.readFileSync(LOCAL_STORE_FILE, 'utf8'));
  } else if (fs.existsSync(DUMMY_FILE)) {
    const dummy = JSON.parse(fs.readFileSync(DUMMY_FILE, 'utf8'));
    localStore = {
      sheet: dummy.sheet || 'Main (Updated)',
      source: dummy.source || 'Data Dummy.xlsx',
      rows: dummy.rows || [],
      deleted: {},
    };
    fs.writeFileSync(LOCAL_STORE_FILE, JSON.stringify(localStore));
  }
  if (fs.existsSync(LOCAL_AUDIT_FILE)) {
    try { localAudit = JSON.parse(fs.readFileSync(LOCAL_AUDIT_FILE, 'utf8')); } catch (e) { localAudit = []; }
  }
}

function saveLocalStore() {
  fs.writeFileSync(LOCAL_STORE_FILE, JSON.stringify(localStore));
}
function saveLocalAudit() {
  fs.writeFileSync(LOCAL_AUDIT_FILE, JSON.stringify(localAudit));
}

/* ---------- Unified Operations ---------- */
async function getData(user) {
  let allRows, sheetName, sourceLabel;
  if (DB) {
    allRows = await DB.rows(); sheetName = 'am_rows'; sourceLabel = 'Supabase';
  } else if (!USE_SHEETS) {
    allRows = localStore.rows;
    sheetName = localStore.sheet;
    sourceLabel = localStore.source || 'Data Dummy.xlsx';
  } else {
    if (cache && Date.now() - cache.t < 5000) {
      allRows = cache.d.rows;
      sheetName = cache.d.sheet;
      sourceLabel = 'Google Sheets';
    } else {
      const L = await loadLayout(), v = await get(dr(`A${HR + 1}:ZZ`)), ic = L.idx._id, dc = L.idx._deleted;
      const hasData = r => FIELDS.some(f => { const x = r[L.idx[f.k]]; return x !== undefined && x !== ''; });
      const ids = v.map(r => r[ic] || ''); let changed = false;
      v.forEach((r, i) => { if (!ids[i] && hasData(r)) { ids[i] = crypto.randomUUID(); r[ic] = ids[i]; changed = true; } });
      if (changed) await put(dr(`${colL(ic)}${HR + 1}`), ids.map(x => [x]), true);
      rowOf.clear(); ids.forEach((id, i) => { if (id) rowOf.set(id, HR + 1 + i); });
      const rows = [];
      v.forEach((r, i) => { if (ids[i] && String(r[dc]).toLowerCase() !== 'true') rows.push(rowOut(L, r, HR + 1 + i, ids[i])); });
      cache = { t: Date.now(), d: { sheet: SN, rows } };
      allRows = rows; sheetName = SN; sourceLabel = 'Google Sheets';
    }
  }
  const scoped = scopeRowsForUser(allRows, user);
  return {
    sheet: sheetName,
    source: sourceLabel,
    mode: MODE,
    fields: FIELDS.map(f => f.k),
    rows: scoped,
    total: scoped.length,
    at: new Date().toISOString(),
  };
}

async function createRowsBulk(valuesList, who, user) {
  if (DB) {
    const imported = await DB.createMany(valuesList, who, user);
    if (imported) await audit(user, `etl-${crypto.randomUUID()}`, 'IMPORT', [['Impor ETL', '', `${imported} baris ditambahkan`]], 'ETL Import');
    return { imported };
  }
  const prepared = valuesList.map(values => {
    const clean = buildValues(values);
    if (user.role === 'am') clean.am = user.amName;
    return clean;
  }).filter(clean => FIELDS.some(f => f.k !== 'am' && clean[f.k] !== ''));
  if (!prepared.length) return { imported: 0 };
  const now = new Date().toISOString();
  if (!USE_SHEETS) {
    let next = localStore.rows.reduce((m, r) => Math.max(m, Number(r[1]) || 1), 1) + 1;
    const rows = prepared.map(clean => {
      const id = crypto.randomUUID();
      const out = FIELDS.map(f => cellVal(f, clean[f.k] ?? ''));
      return [id, next++, ...out];
    });
    localStore.rows.push(...rows);
    saveLocalStore();
    await audit(user, `etl-${crypto.randomUUID()}`, 'IMPORT', [['Impor ETL', '', `${rows.length} baris ditambahkan ke ${localStore.sheet}`]], 'ETL Import');
    return { imported: rows.length };
  }
  const L = await getLay();
  const ids = prepared.map(() => crypto.randomUUID());
  const rows = prepared.map((clean, i) => {
    const row = new Array(L.width).fill('');
    FIELDS.forEach(f => { row[L.idx[f.k]] = safe(clean[f.k] ?? ''); });
    row[L.idx._id] = ids[i]; row[L.idx._upd] = now; row[L.idx._by] = who;
    return row;
  });
  const result = await retry(() => V.append({ spreadsheetId: SID, range: dr(`A${HR}`), valueInputOption: 'USER_ENTERED', insertDataOption: 'INSERT_ROWS', requestBody: { values: rows } }));
  const match = /!?[A-Z]+(\d+)(?::[A-Z]+(\d+))?$/.exec((result.data.updates || {}).updatedRange || '');
  if (match) ids.forEach((id, i) => rowOf.set(id, Number(match[1]) + i));
  cache = null;
  await audit(user, `etl-${crypto.randomUUID()}`, 'IMPORT', [['Impor ETL', '', `${rows.length} baris ditambahkan ke ${SN}`]], 'ETL Import');
  return { imported: rows.length };
}

async function createRow(values, who, user) {
  if (DB) {
    const row = await DB.create(values, who, user);
    await audit(user, row[0], 'CREATE', [['(record baru)', '', FIELDS.map((f, i) => row[i + 2] === '' ? '' : `${f.h}=${row[i + 2]}`).filter(Boolean).join('; ')]]);
    return { ok: true, row };
  }
  const clean = buildValues(values);
  if (user.role === 'am') clean.am = user.amName;
  if (!FIELDS.some(f => f.k !== 'am' && clean[f.k] !== '')) throw new HttpError(400, 'Isi minimal satu atribut bisnis selain Nama AM.');

  if (!USE_SHEETS) {
    const id = crypto.randomUUID();
    const maxRow = localStore.rows.reduce((m, r) => Math.max(m, r[1] || 0), 1);
    const n = maxRow + 1;
    const out = FIELDS.map(f => cellVal(f, clean[f.k] ?? ''));
    const rowArr = [id, n, ...out];
    localStore.rows.push(rowArr);
    saveLocalStore();
    await audit(user, id, 'CREATE', [['(record baru)', '', FIELDS.filter(f => clean[f.k] !== undefined && clean[f.k] !== '').map(f => `${f.h}=${clean[f.k]}`).join('; ')]], 'Web Dashboard');
    return { ok: true, row: rowArr };
  }

  const L = await getLay(), id = crypto.randomUUID(), now = new Date().toISOString(), row = new Array(L.width).fill('');
  FIELDS.forEach(f => { row[L.idx[f.k]] = safe(clean[f.k] ?? ''); });
  row[L.idx._id] = id; row[L.idx._upd] = now; row[L.idx._by] = who;
  const res = await retry(() => V.append({ spreadsheetId: SID, range: dr(`A${HR}`), valueInputOption: 'USER_ENTERED', insertDataOption: 'INSERT_ROWS', requestBody: { values: [row] } }));
  const m = /!?[A-Z]+(\d+)(?::[A-Z]+(\d+))?$/.exec((res.data.updates || {}).updatedRange || '');
  const n = m ? +m[1] : 0; if (n) rowOf.set(id, n);
  await audit(user, id, 'CREATE', [['(record baru)', '', FIELDS.filter(f => clean[f.k] !== undefined && clean[f.k] !== '').map(f => `${f.h}=${clean[f.k]}`).join('; ')]], 'Web Dashboard');
  cache = null;
  const out = FIELDS.map(f => cellVal(f, clean[f.k] ?? ''));
  return { ok: true, row: [id, n, ...out] };
}

async function updateRow(id, changes, base, who, user) {
  if (DB) {
    const { row, log } = await DB.update(id, changes, base, who, user);
    if (log.length) await audit(user, id, 'UPDATE', log);
    return { ok: true, row };
  }
  if (!USE_SHEETS) {
    const idx = localStore.rows.findIndex(r => r[0] === id);
    if (idx < 0) throw new HttpError(404, 'Baris tidak ditemukan (mungkin sudah dihapus).');
    const rowArr = localStore.rows[idx];
    assertRowAccess(rowArr, user);
    const log = [], conflicts = [];
    for (const [k, val] of Object.entries(changes || {})) {
      const fIdx = FIELDS.findIndex(f => f.k === k);
      if (fIdx < 0) continue;
      const f = FIELDS[fIdx];
      if (user.role === 'am' && k === 'am') continue;
      const cur = rowArr[fIdx + 2];
      const nv = coerce(f, val);
      if (base && k in base && String(cur) !== String(base[k] ?? '')) { conflicts.push(f.h); continue; }
      if (String(cur) === String(nv)) continue;
      log.push([f.h, cur, nv]);
      rowArr[fIdx + 2] = cellVal(f, nv);
    }
    if (conflicts.length) throw new HttpError(409, `Kolom ${conflicts.join(', ')} sudah diubah orang lain.`, { conflict: true, fields: conflicts, row: rowArr });
    if (log.length) {
      saveLocalStore();
      await audit(user, id, 'UPDATE', log, 'Web Dashboard');
    }
    return { ok: true, row: rowArr };
  }

  const found = await locateSheet(id);
  if (!found) throw new HttpError(404, 'Baris tidak ditemukan (mungkin sudah dihapus).');
  const { L, row, r } = found;
  assertRowAccess(rowOut(L, r, row, id), user);
  const data = [], log = [], conflicts = [];
  for (const [k, val] of Object.entries(changes || {})) {
    const f = FBY[k]; if (!f) continue;
    if (user.role === 'am' && k === 'am') continue;
    const cur = cellVal(f, r[L.idx[k]]), nv = coerce(f, val);
    if (base && k in base && String(cur) !== String(base[k] ?? '')) { conflicts.push(f.h); continue; }
    if (String(cur) === String(nv)) continue;
    data.push({ range: dr(`${colL(L.idx[k])}${row}`), values: [[safe(nv)]] });
    log.push([f.h, cur, nv]);
    r[L.idx[k]] = nv;
  }
  if (conflicts.length) throw new HttpError(409, `Kolom ${conflicts.join(', ')} sudah diubah orang lain di Sheet.`, { conflict: true, fields: conflicts, row: rowOut(L, (await get(dr(`A${row}:ZZ${row}`)))[0] || [], row, id) });
  if (data.length) {
    await retry(() => V.batchUpdate({ spreadsheetId: SID, requestBody: { valueInputOption: 'USER_ENTERED', data: data.concat(metaWrites(L, row, who)) } }));
    await audit(user, id, 'UPDATE', log, 'Web Dashboard'); cache = null;
  }
  return { ok: true, row: rowOut(L, r, row, id) };
}

async function setDeleted(id, flag, who, user) {
  if (DB) {
    const row = await DB.setDeleted(id, flag, who, user);
    await audit(user, id, flag ? 'DELETE' : 'RESTORE', [['(record)', flag ? 'Aktif' : 'Dihapus', flag ? 'Dihapus (soft delete)' : 'Dipulihkan']]);
    return { ok: true, row: flag ? undefined : row };
  }
  if (!USE_SHEETS) {
    if (flag) {
      const idx = localStore.rows.findIndex(r => r[0] === id);
      if (idx < 0) throw new HttpError(404, 'Baris tidak ditemukan.');
      assertRowAccess(localStore.rows[idx], user);
      const [removed] = localStore.rows.splice(idx, 1);
      localStore.deleted[id] = removed;
      saveLocalStore();
      await audit(user, id, 'DELETE', [['(record)', 'Aktif', 'Dihapus (soft delete)']], 'Web Dashboard');
      return { ok: true };
    } else {
      const restored = localStore.deleted[id];
      if (!restored) throw new HttpError(404, 'Baris tidak ditemukan untuk dipulihkan.');
      assertRowAccess(restored, user);
      delete localStore.deleted[id];
      localStore.rows.push(restored);
      saveLocalStore();
      await audit(user, id, 'RESTORE', [['(record)', 'Dihapus', 'Dipulihkan']], 'Web Dashboard');
      return { ok: true, row: restored };
    }
  }

  const found = await locateSheet(id);
  if (!found) throw new HttpError(404, 'Baris tidak ditemukan.');
  const { L, row } = found;
  assertRowAccess(rowOut(L, found.r, row, id), user);
  await retry(() => V.batchUpdate({ spreadsheetId: SID, requestBody: { valueInputOption: 'RAW', data: [{ range: dr(`${colL(L.idx._deleted)}${row}`), values: [[flag ? true : '']] }, ...metaWrites(L, row, who)] } }));
  await audit(user, id, flag ? 'DELETE' : 'RESTORE', [['(record)', flag ? 'Aktif' : 'Dihapus', flag ? 'Dihapus (soft delete)' : 'Dipulihkan']], 'Web Dashboard'); cache = null;
  return { ok: true, row: flag ? undefined : rowOut(L, found.r, row, id) };
}

async function getAuditLogs(user, query = {}) {
  if (!user || user.role !== 'dept_head') throw new HttpError(403, 'Riwayat audit hanya dapat diakses oleh Dept Head.');
  const limit = Math.min(100, Math.max(10, Number(query.limit) || 50));
  const offset = Math.max(0, Number(query.offset) || 0);
  const actionFilter = String(query.action || '').trim().toUpperCase();
  const userFilter = String(query.user || '').trim().toLowerCase();
  let entries;
  if (DB) {
    const res = await DB.auditLogs({ limit, offset, action: actionFilter, user: userFilter });
    return { mode: MODE, ...res, limit, offset, hasMore: offset + limit < res.total };
  }
  if (!USE_SHEETS) {
    entries = localAudit.slice();
  } else {
    const vals = await get("'_audit'!A2:L");
    entries = vals.map(r => ({
      time: r[0] || '', userId: r[1] || '', by: r[2] || '', role: r[3] || '',
      action: r[4] || 'LEGACY', id: r[5] || '', col: r[6] || '',
      oldVal: r[7] || '', newVal: r[8] || '', source: r[9] || '',
      status: r[10] || 'RECORDED', ip: r[11] || ''
    }));
  }
  entries.sort((a, b) => String(b.time).localeCompare(String(a.time)));
  if (actionFilter) entries = entries.filter(e => String(e.action).toUpperCase() === actionFilter);
  if (userFilter) entries = entries.filter(e => `${e.by} ${e.userId}`.toLowerCase().includes(userFilter));
  const total = entries.length;
  return { mode: MODE, entries: entries.slice(offset, offset + limit), total, limit, offset, hasMore: offset + limit < total };
}

/* ---------- HTTP ---------- */
const app = express();
app.set('trust proxy', 1);
let ready;
app.use('/api', (req, res, next) => {
  if (ON_VERCEL && !USE_DB && !USE_SHEETS) return res.status(500).json({ error: 'Deployment Vercel wajib menggunakan Supabase atau Google Sheets. Isi SUPABASE_URL atau SPREADSHEET_ID.' });
  const missing = [];
  if (!E.SESSION_SECRET) missing.push('SESSION_SECRET');
  if (!E.USERS_JSON) missing.push('USERS_JSON');
  if (USE_DB && !(E.SUPABASE_SECRET_KEY || E.SUPABASE_SERVICE_ROLE_KEY)) missing.push('SUPABASE_SECRET_KEY');
  if (ON_VERCEL && USE_SHEETS && !E.GOOGLE_SERVICE_ACCOUNT_JSON) missing.push('GOOGLE_SERVICE_ACCOUNT_JSON');
  if (!DEMO && missing.length) return res.status(500).json({ error: `Konfigurasi belum lengkap: isi ${missing.join(', ')} di Environment Variables.` });
  ready = ready || ensureAux();
  ready.then(() => syncUsers()).then(() => next()).catch(e => { ready = null; console.error(e); res.status(500).json({ error: 'Gagal menghubungkan sumber data. Periksa Environment Variables dan sumber data.' }); });
});
app.use(compression(), express.json({ limit: '12mb' }));

app.get('/api/health', (_, res) => res.json({ ok: true, mode: MODE }));

// Auth endpoints
app.get('/api/auth/accounts', (_, res) => {
  if (!DEMO) return res.json({ accounts: [] });
  const users = baseUsers();
  res.json({
    demoPassword: (users[0] || {}).password || '',
    accounts: users.map(({ email, name, role }) => ({ email, name, role })),
  });
});

app.get('/api/auth/me', (req, res) => {
  const user = getSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Belum login.' });
  res.json({ user, mode: MODE });
});

app.post('/api/auth/login', (req, res) => {
  const { identifier, email, password } = req.body || {};
  const idStr = String(identifier || email || '').trim().toLowerCase();
  const pw = String(password || '');
  if (!idStr || !pw) return res.status(400).json({ error: 'Email/username dan password wajib diisi.' });
  const users = loadUsers();
  const found = users.find(u =>
    u.email.toLowerCase() === idStr ||
    u.username.toLowerCase() === idStr ||
    u.name.toLowerCase() === idStr
  );
  if (!found || !checkPw(found, pw)) {
    return res.status(401).json({ error: 'Email/username atau password tidak sesuai.' });
  }
  const user = sanitizeUser(found);
  const tok = signSession(user);
  res.setHeader('Set-Cookie', `am_session=${encodeURIComponent(tok)}; Path=/; HttpOnly; SameSite=Lax;${ON_VERCEL ? ' Secure;' : ''} Max-Age=${7 * 86400}`);
  res.json({ ok: true, user, mode: MODE });
});

app.post('/api/auth/logout', (req, res) => {
  res.setHeader('Set-Cookie', `am_session=; Path=/; HttpOnly; SameSite=Lax;${ON_VERCEL ? ' Secure;' : ''} Max-Age=0`);
  res.json({ ok: true });
});

// Protected API middleware
app.use('/api', (req, res, next) => {
  const user = getSessionUser(req);
  if (!user) return res.status(401).json({ error: 'Sesi berakhir atau belum login.' });
  req.user = { ...user, ip: req.ip || req.socket.remoteAddress || '' };
  next();
});

const who = r => (r.user ? `${r.user.name} (${r.user.role === 'dept_head' ? 'Dept Head' : 'AM'})` : 'anonim');
const h = f => (req, res) => serial(() => f(req)).then(d => res.json(d)).catch(e => {
  if (!e.status) console.error(e);
  res.status(e.status || 500).json({ error: e.message, ...(e.extra || {}) });
});

app.get('/api/users', h(r => listUsers(r.user)));
app.post('/api/users', h(r => addUser(r.body || {}, r.user)));
app.delete('/api/users/:id', h(r => removeUser(r.params.id, r.user)));
app.get('/api/am-names', (req, res) => res.json({ names: loadUsers().map(u => u.amName).filter(Boolean) }));
app.get('/api/data', h(r => getData(r.user)));
app.post('/api/rows', h(r => createRow(r.body && r.body.values, who(r), r.user)));
app.post('/api/etl/import', h(async r => {
  if (r.user.role !== 'dept_head') throw new HttpError(403, 'ETL hanya dapat dijalankan oleh Dept Head.');
  const rows = r.body && r.body.rows;
  if (!Array.isArray(rows) || !rows.length) throw new HttpError(400, 'Tidak ada baris untuk diimpor.');
  if (rows.length > 500) throw new HttpError(400, 'Maksimal 500 baris per proses ETL.');
  const result = await createRowsBulk(rows, who(r) + ' · ETL', r.user);
  return { ok: true, imported: result.imported, skipped: rows.length - result.imported, mode: MODE };
}));
app.patch('/api/rows/:id', h(r => updateRow(r.params.id, r.body && r.body.changes, r.body && r.body.base, who(r), r.user)));
app.delete('/api/rows/:id', h(r => setDeleted(r.params.id, true, who(r), r.user)));
app.post('/api/rows/:id/restore', h(r => setDeleted(r.params.id, false, who(r), r.user)));
app.get('/api/audit', h(r => getAuditLogs(r.user, r.query)));

app.use(express.static(path.join(__dirname, 'public')));

module.exports = app;

if (require.main === module) {
  ensureAux()
    .then(() => app.listen(PORT, HOST, () => console.log(`AM Dashboard berjalan di http://${HOST}:${PORT} (mode: ${MODE})`)))
    .catch(e => { console.error('Gagal inisialisasi server:', e.message); process.exit(1); });
}
