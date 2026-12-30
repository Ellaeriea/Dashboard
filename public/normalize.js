/* Aturan perapian data, dipakai browser (pratinjau ETL) dan server (penyimpanan). */
(function (root) {
  const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();

  // Nama AM: ikuti ejaan akun terdaftar. Jika belum terdaftar, rapikan kapital nyasar ("WicaksoNo").
  function amName(value, known = []) {
    const s = clean(value);
    const hit = known.find(k => k && clean(k).toLowerCase() === s.toLowerCase());
    if (hit) return clean(hit);
    return s.split(' ').map(w => /\p{Ll}\p{Lu}/u.test(w) ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w).join(' ');
  }

  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7, aug: 8, agu: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, des: 12 };
  const year = y => y.length === 2 ? 2000 + +y : +y;
  // Hasil 'YYYY-MM', atau '' jika teks bukan tanggal (mis. judul kolom "RKAP 2025").
  function month(value) {
    const s = clean(value).toLowerCase();
    let y, m, x;
    if (/^\d{5}(\.0+)?$/.test(s)) { const d = new Date((Number(s) - 25569) * 864e5); y = d.getUTCFullYear(); m = d.getUTCMonth() + 1; }
    else if ((x = /^(\d{4})-(\d{1,2})(-\d{1,2})?([ t].*)?$/.exec(s))) { y = +x[1]; m = +x[2]; }
    else if ((x = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(s))) { y = year(x[3]); m = +x[2] > 12 ? +x[1] : +x[2]; } // dd/mm, atau m/d bila jelas
    else if ((x = /^(?:\d{1,2}[ -])?([a-z]{3,9})[ -](\d{4}|\d{2})$/.exec(s))) { y = year(x[2]); m = MONTHS[x[1].slice(0, 3)]; }
    return y >= 2000 && y <= 2100 && m >= 1 && m <= 12 ? `${y}-${String(m).padStart(2, '0')}` : '';
  }

  const api = { amName, month };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Normalize = api;
})(this);
