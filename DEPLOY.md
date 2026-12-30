# Deploy dengan Supabase + Vercel

## 1. Supabase
1. Buat project di supabase.com.
2. SQL Editor: jalankan isi `supabase/1_schema.sql` satu kali untuk project baru.
3. Opsional: jalankan `supabase/2_data.sql` jika ingin memuat data simulasi. Skrip ini bukan salinan produksi workbook; lewati jika ingin database kosong.
4. Salin **Project URL** dan **Secret key** (Settings → API Keys). Secret key hanya disimpan di server/Vercel, jangan di frontend.

## 2. Vercel
1. Unggah folder ini ke repository GitHub privat, lalu Import di vercel.com (preset **Other**).
2. Settings → Environment Variables untuk **Production**: isi `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SESSION_SECRET`, `USERS_JSON` (lihat `.env.example`). Jangan salin placeholder dari `.env.example`; masukkan nilai project dan kredensial sendiri.
3. Redeploy.

API di Vercel menolak berjalan tanpa Supabase agar tidak diam-diam jatuh ke mode demo/lokal. Setelah deploy, buka `/api/health`; respons harus menunjukkan `"mode":"db"`.

## 3. Pengguna
Login sebagai Dept Head, lalu **Kelola Pengguna** untuk menambah AM. Nama lengkap AM harus sama dengan kolom Nama AM.

Tanpa variabel di atas, web berjalan dalam mode demo (data tidak permanen).
README.md masih menjelaskan versi Google Sheets; opsi itu tetap ada jika `SUPABASE_URL` kosong.
