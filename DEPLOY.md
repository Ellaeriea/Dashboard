# Deploy dengan Google Sheets atau Supabase + Vercel

## 1. Pilih sumber data

Vercel dapat memakai **satu** sumber data:

- **Google Sheets**: siapkan spreadsheet dan Service Account seperti langkah di bawah.
- **Supabase**: buat project, jalankan `supabase/1_schema.sql` di SQL Editor, lalu salin Project URL dan Secret key dari Settings → API Keys. Jalankan `supabase/2_data.sql` hanya jika ingin memuat data simulasi.

Jika kedua sumber dikonfigurasi, Supabase yang dipilih. Untuk memakai Google Sheets, hapus/nonaktifkan `SUPABASE_URL` di Vercel.

## 2. Vercel
1. Unggah folder ini ke repository GitHub privat, lalu Import di vercel.com (preset **Other**).
2. Settings → Environment Variables: atur variabel sesuai sumber data yang dipilih, serta isi `SESSION_SECRET` dan `USERS_JSON`. Gunakan scope Production dan scope lain yang memang akan dipakai.
3. Redeploy setelah mengubah environment variables.

### Google Sheets

1. Di Google Cloud Console, pilih/buat project dan aktifkan **Google Sheets API**.
2. Buat Service Account, lalu buat dan unduh key JSON-nya.
3. Bagikan spreadsheet ke alamat `client_email` dalam key JSON dengan akses **Editor**. Aplikasi perlu membaca/menulis tab `Main` dan dapat membuat tab `_audit` serta `_users`.
4. Isi variabel Vercel:

   - `SPREADSHEET_ID`: bagian URL spreadsheet di antara `/d/` dan `/edit`.
   - `SHEET_NAME`: `Main`.
   - `HEADER_ROW`: `1`.
   - `GOOGLE_SERVICE_ACCOUNT_JSON`: seluruh isi file key JSON Service Account.
   - `SESSION_SECRET`: string acak panjang, minimal 32 karakter.
   - `USERS_JSON`: array JSON satu baris untuk akun Dept Head awal.

   Jangan set `SUPABASE_URL` jika ingin memakai Sheets. Jangan gunakan `GOOGLE_APPLICATION_CREDENTIALS` di Vercel; path file lokal tidak tersedia di function serverless. Simpan key hanya di Environment Variables Vercel, jangan commit atau kirimkan ke chat.

### Supabase

Isi `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `SESSION_SECRET`, dan `USERS_JSON` di Vercel. Secret key hanya untuk server, jangan masukkan ke frontend.

Setelah deploy, buka `/api/health`. Respons harus menunjukkan `"mode":"sheets"` untuk Google Sheets atau `"mode":"db"` untuk Supabase. Jika gagal, periksa Vercel Function Logs serta pastikan service account sudah diberi akses ke spreadsheet.

## 3. Pengguna
Login sebagai Dept Head, lalu **Kelola Pengguna** untuk menambah AM. Nama lengkap AM harus sama dengan kolom Nama AM.

Tanpa variabel di atas, web berjalan dalam mode demo (data tidak permanen).
