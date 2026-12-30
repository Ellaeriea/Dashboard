(() => {
  const el = id => document.getElementById(id);
  const btn = el('navUsersBtn'), team = el('navTeamBtn'), dlg = el('usersDlg'), frm = el('userFrm'), msg = el('userMsg');
  // Tampil mengikuti menu Dept Head; server tetap memeriksa hak akses.
  const sync = () => btn.classList.toggle('hide', team.classList.contains('hide'));
  new MutationObserver(sync).observe(team, { attributes: true, attributeFilter: ['class'] });
  sync();

  async function api(url, options) {
    const res = await fetch(url, { credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, ...options });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Permintaan gagal. Coba lagi.');
    return data;
  }
  async function load() {
    const data = await api('/api/users');
    el('usersNote').textContent = data.permanent ? (data.mode === 'db' ? 'Akun tersimpan di database Supabase.' : 'Akun tersimpan di Google Sheets.') : 'Mode demo: akun baru tidak tersimpan permanen.';
    el('userList').replaceChildren(...data.users.map(u => {
      const li = document.createElement('li'), span = document.createElement('span');
      span.textContent = `${u.name} (${u.username}) – ${u.role === 'dept_head' ? 'Dept Head' : 'AM'}`;
      li.append(span);
      if (u.removable) {
        const del = document.createElement('button');
        del.type = 'button'; del.className = 'btn ghost sm'; del.textContent = 'Hapus';
        del.onclick = () => {
          if (del.textContent === 'Hapus') { del.textContent = 'Klik lagi untuk menghapus'; return; }
          api(`/api/users/${encodeURIComponent(u.id)}`, { method: 'DELETE' }).then(load).catch(e => { msg.textContent = e.message; });
        };
        li.append(del);
      }
      return li;
    }));
  }
  btn.onclick = () => { msg.textContent = ''; frm.reset(); dlg.showModal(); load().catch(e => { msg.textContent = e.message; }); };
  el('usersClose').onclick = () => dlg.close();
  frm.onsubmit = async e => {
    e.preventDefault();
    const submit = frm.querySelector('[type=submit]');
    submit.disabled = true;
    try {
      await api('/api/users', { method: 'POST', body: JSON.stringify(Object.fromEntries(new FormData(frm))) });
      frm.reset(); msg.textContent = 'Pengguna ditambahkan.'; await load();
    } catch (err) { msg.textContent = err.message; }
    submit.disabled = false;
  };
})();
