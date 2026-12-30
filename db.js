/* Backend Supabase (Postgres). Aktif jika SUPABASE_URL diisi. */
const COLS = ['am', 'klien', 'approach', 'bumn', 'segmen', 'revenue', 'produk', 'subproduk', 'rkap25', 'rkap26', 'opty', 'bulan', 'tipe', 'nilai'];

module.exports = ({ url, key, client, HttpError, FIELDS, buildValues, coerce }) => {
  const sb = client || require('@supabase/supabase-js').createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const ok = ({ data, error }) => { if (error) { console.error('SUPABASE', error.message); throw new HttpError(502, 'Database gagal memproses permintaan. Coba lagi.'); } return data; };
  // Supabase membatasi jumlah baris per permintaan (default 1000), jadi dibaca per halaman.
  async function all(build) {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const page = ok(await build().range(from, from + 999));
      out.push(...page);
      if (page.length < 1000) return out;
    }
  }
  const toRow = r => [r.id, r.n, ...COLS.map(k => r[k] == null ? '' : k === 'nilai' ? Number(r[k]) : r[k])];
  const toDb = clean => Object.fromEntries(Object.entries(clean).map(([k, v]) => [k, v === '' && (k === 'bulan' || k === 'nilai') ? null : v]));

  async function find(id, deleted = false) {
    const r = ok(await sb.from('am_rows').select('*').eq('id', id).eq('deleted', deleted).maybeSingle());
    if (!r) throw new HttpError(404, 'Baris tidak ditemukan (mungkin sudah dihapus).');
    return r;
  }
  const own = (r, user) => {
    if (user.role !== 'dept_head' && String(r.am || '').trim().toLowerCase() !== String(user.amName || '').trim().toLowerCase()) throw new HttpError(403, 'Akses ditolak: ini data milik AM lain.');
  };
  const prepare = (values, who, user) => {
    const clean = buildValues(values);
    if (user.role === 'am') clean.am = user.amName;
    const filled = COLS.some(k => k !== 'am' && clean[k] !== undefined && clean[k] !== '');
    return filled ? { ...toDb(clean), by_user: who, upd: new Date().toISOString() } : null;
  };

  return {
    async rows() { return (await all(() => sb.from('am_rows').select('*').eq('deleted', false).order('n'))).map(toRow); },
    async create(values, who, user) {
      const item = prepare(values, who, user);
      if (!item) throw new HttpError(400, 'Isi minimal satu atribut bisnis selain Nama AM.');
      return toRow(ok(await sb.from('am_rows').insert(item).select().single()));
    },
    async createMany(list, who, user) {
      const items = list.map(v => prepare(v, who, user)).filter(Boolean);
      // Satu perintah insert = seluruh batch berhasil atau seluruhnya gagal.
      if (items.length) ok(await sb.from('am_rows').insert(items, { defaultToNull: false }));
      return items.length;
    },
    async update(id, changes, base, who, user) {
      const r = await find(id);
      own(r, user);
      const current = toRow(r), patch = {}, log = [], conflicts = [];
      for (const [k, val] of Object.entries(changes || {})) {
        const i = COLS.indexOf(k);
        if (i < 0 || (user.role === 'am' && k === 'am')) continue;
        const f = FIELDS[i], cur = current[i + 2], next = coerce(f, val);
        if (base && k in base && String(cur) !== String(base[k] ?? '')) { conflicts.push(f.h); continue; }
        if (String(cur) === String(next)) continue;
        Object.assign(patch, toDb({ [k]: next }));
        log.push([f.h, cur, next]);
      }
      const conflict = (fields, row) => new HttpError(409, `Kolom ${fields.join(', ')} sudah diubah orang lain.`, { conflict: true, fields, row });
      if (conflicts.length) throw conflict(conflicts, current);
      if (!log.length) return { row: current, log };
      // Hanya menulis jika baris belum berubah sejak dibaca.
      const saved = ok(await sb.from('am_rows').update({ ...patch, by_user: who, upd: new Date().toISOString() }).eq('id', id).eq('upd', r.upd).select().maybeSingle());
      if (!saved) throw conflict(log.map(x => x[0]), toRow(await find(id)));
      return { row: toRow(saved), log };
    },
    async setDeleted(id, flag, who, user) {
      own(await find(id, !flag), user);
      return toRow(ok(await sb.from('am_rows').update({ deleted: flag, by_user: who, upd: new Date().toISOString() }).eq('id', id).select().single()));
    },
    async addAudit(rows) {
      const { error } = await sb.from('app_audit').insert(rows.map(([time, user_id, by_name, role, action, record_id, col, old_val, new_val, source, status, ip]) => ({ time, user_id, by_name, role, action, record_id, col, old_val, new_val, source, status, ip })));
      if (error) throw new Error(error.message);
    },
    async auditLogs({ limit, offset, action, user }) {
      let q = sb.from('app_audit').select('*', { count: 'exact' }).order('seq', { ascending: false });
      if (action) q = q.eq('action', action);
      const term = user.replace(/[^\p{L}\p{N} ._-]/gu, '');
      if (term) q = q.or(`by_name.ilike.*${term}*,user_id.ilike.*${term}*`);
      const res = await q.range(offset, offset + limit - 1);
      const entries = ok(res).map(e => ({ time: e.time, userId: e.user_id, by: e.by_name, role: e.role, action: e.action, id: e.record_id, col: e.col, oldVal: e.old_val, newVal: e.new_val, source: e.source, status: e.status, ip: e.ip }));
      return { entries, total: res.count || 0 };
    },
    async users() { return (await all(() => sb.from('app_users').select('data').order('id'))).map(x => x.data); },
    async addUser(u) { ok(await sb.from('app_users').insert({ id: u.id, username: u.username, email: u.email, data: u })); },
    async removeUser(id) { ok(await sb.from('app_users').delete().eq('id', id)); },
  };
};
