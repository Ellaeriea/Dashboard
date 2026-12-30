# Deploy dengan Supabase + Vercel

## 1. Supabase
1. Buat project di supabase.com.
2. SQL Editor: jalankan isi `supabase/1_schema.sql`, lalu `supabase/2_data.sql` (data simulasi; lewati jika ingin kosong).
3. Salin **Project URL** dan **Secret key** (Settings → API Keys).

## 2. Vercel
1. Unggah folder ini ke repository GitHub privat, lalu Import di vercel.com (preset **Other**).
2. Settings → Environment Variables: isi `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SESSION_SECRET`, `USERS_JSON` (lihat `.env.example`).
3. Redeploy.

## 3. Pengguna
Login sebagai Dept Head, lalu **Kelola Pengguna** untuk menambah AM. Nama lengkap AM harus sama dengan kolom Nama AM.

Tanpa variabel di atas, web berjalan dalam mode demo (data tidak permanen).
README.md masih menjelaskan versi Google Sheets; opsi itu tetap ada jika `SUPABASE_URL` kosong.
