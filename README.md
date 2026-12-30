# Dashboard Kinerja Account Manager

Aplikasi untuk memasukkan, meninjau, dan menganalisis data kinerja Account Manager (AM). Data dapat disimpan di Supabase atau Google Sheets; tersedia juga mode demo lokal untuk mencoba aplikasi.

> **Catatan:** data di workbook `Data Dummy (Updated)` dan file contoh bersifat sintetis untuk demo/pengujian, bukan transaksi aktual.

## Fitur

- Form untuk menambah dan mengubah data AM, dengan pilihan yang mengikuti data yang tersedia.
- Pencarian, filter, pengurutan, pagination, ekspor CSV, dan penanda data yang belum lengkap.
- Dashboard target dan aktual, termasuk tren bulanan, pencapaian per kelompok, serta drill-down dari grafik.
- Analisis nilai bisnis dan customer, seperti komposisi produk, kualitas pipeline, prioritas, dan konsentrasi customer.
- Impor CSV dengan pratinjau dan validasi sebelum publikasi. Tab sumber `Raw` tidak ditimpa.
- Riwayat audit untuk perubahan melalui aplikasi, serta soft delete yang dapat dipulihkan.
- Tampilan responsif untuk desktop dan ponsel.

## Spreadsheet yang digunakan

Workbook yang menjadi acuan adalah **Data Dummy (Updated)**. Tab yang dibaca dan diperbarui aplikasi adalah **`Main`**.

| Tab | Kegunaan |
| --- | --- |
| `Main` | Data utama dalam format long; aplikasi membaca dan menulis data di sini. |
| `Raw` | Data sumber berformat lebar untuk proses impor CSV. Tidak ditimpa aplikasi. |
| `_audit` | Catatan perubahan yang dilakukan melalui aplikasi. |
| `_users` | Data akun aplikasi. |
| `Ref_Customer`, `Ref_Product` | Referensi customer dan produk pada workbook. |
| `Template_Import` | Contoh format data long untuk impor. |
| `Control`, `ETL_Log`, `Data_Dictionary` | Aturan data, catatan proses ETL, dan definisi kolom. |

Baris pertama tab `Main` berisi header. Empat belas kolom bisnisnya adalah:

`Nama AM`, `Customer`, `Customer Approach`, `BUMN Group`, `Segment Customer`, `Revenue Stream`, `Product`, `Sub Product`, `RKAP 2025`, `RKAP 2026`, `Opty Type`, `Bulan`, `Tipe`, dan `Nilai (Rp Juta)`.

Aplikasi menambahkan kolom pendukung `_id`, `_upd`, `_by`, dan `_deleted` bila belum tersedia. Jangan menghapus kolom-kolom tersebut; kolom itu dipakai untuk identitas baris, pencatatan perubahan, dan soft delete.

## Menjalankan secara lokal

Gunakan **Node.js 22.x**, sesuai versi yang ditetapkan proyek.

```powershell
npm install
Copy-Item .env.example .env
npm start
```

Setelah server berjalan, buka <http://127.0.0.1:3000>.

### Memilih sumber data

Aplikasi memilih sumber data berdasarkan environment variable:

1. **Supabase** jika `SUPABASE_URL` diisi.
2. **Google Sheets** jika Supabase tidak dipakai dan `SPREADSHEET_ID` diisi.
3. **Mode demo lokal** jika keduanya tidak diisi.

Jika menjalankan mode demo, hapus nilai contoh `SUPABASE_URL=https://xxxx.supabase.co` dari `.env`. Jika Supabase dan Google Sheets sama-sama dikonfigurasi, Supabase yang digunakan.

### Menghubungkan Google Sheets

Tambahkan pengaturan berikut ke `.env`:

```env
SPREADSHEET_ID=ID_SPREADSHEET
SHEET_NAME=Main
HEADER_ROW=1
GOOGLE_APPLICATION_CREDENTIALS=./secrets/service-account.json
```

`SPREADSHEET_ID` adalah bagian URL di antara `/d/` dan `/edit`. Bagikan spreadsheet kepada email **Service Account** dengan akses **Editor**. Simpan file kredensial di `secrets/service-account.json` atau atur `GOOGLE_APPLICATION_CREDENTIALS` ke lokasinya.

Pastikan `SHEET_NAME=Main`, bukan `Raw`, `_audit`, atau tab lain. Jangan commit file `.env` maupun kredensial Service Account ke repository.

### Menghubungkan Supabase

Isi `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, dan `SESSION_SECRET` di `.env`. Jalankan `supabase/1_schema.sql` melalui SQL Editor Supabase untuk menyiapkan skema. Jalankan `supabase/2_data.sql` hanya bila ingin memuat data simulasi; skrip seed aman dijalankan ulang dan tidak menimpa baris yang ID-nya sudah ada.

Untuk panduan deployment ke Vercel, lihat [DEPLOY.md](DEPLOY.md).

## Format dan aturan data

- Satu baris mewakili satu nilai untuk customer, produk, bulan, dan tipe tertentu. Data pada `Main` menggunakan format long.
- `Tipe` harus menyatakan `Target`, `Aktual`, atau `Forecast` secara terpisah. Jangan gabungkan `Aktual` dan `Forecast` jika ingin memakai cutoff aktual dinamis.
- Cutoff dinamis menggunakan bulan terakhir yang memiliki `Tipe = Aktual`; baris Forecast tidak menggeser cutoff. Jika tipe masih berupa label gabungan, dashboard memakai cutoff manual.
- `Bulan` disimpan sebagai tanggal akhir bulan, misalnya `2026-03-31`.
- `Nilai (Rp Juta)` dipertahankan dalam satuan juta rupiah. Makna bisnis/akuntansinya perlu dikonfirmasi sebelum nilai tersebut disebut pendapatan atau realisasi.
- Atribut bisnis boleh kosong jika diizinkan oleh form, tetapi baris yang seluruhnya kosong ditolak. Untuk impor, periksa pratinjau dan peringatan sebelum publikasi.

### Impor CSV

Dept Head dapat mengimpor CSV melalui halaman Data Management & ETL. Ekspor tab `Raw` sebagai CSV UTF-8 terlebih dahulu; format lebar akan diubah menjadi format long. CSV dengan format long dan header aplikasi juga didukung. Impor dilakukan secara bertahap, divalidasi sebelum dipublikasikan, dan dicatat di audit. XLSX belum dapat diunggah langsung melalui antarmuka.

## Catatan operasional

- Perubahan melalui aplikasi disinkronkan ke sumber data aktif. Data Google Sheets dimuat ke browser; aplikasi menyegarkannya otomatis setiap tiga menit saat tidak ada perubahan yang sedang disimpan.
- Penghapusan dari aplikasi adalah soft delete. Baris ditandai di `_deleted`, bukan langsung dihapus dari sheet.
- Konflik ditolak jika dua pengguna mengubah kolom yang sama sebelum data tersinkron. Nilai terbaru dari sumber data akan ditampilkan.
- Audit ditulis sebelum aplikasi mengirim respons sukses. Jika penulisan audit gagal setelah perubahan utama tersimpan, API dapat mengembalikan HTTP 424 dengan `committed: true`. Periksa data dan `_audit` sebelum mengulangi aksi.
- Audit hanya mencatat perubahan yang dilakukan melalui aplikasi. Perubahan manual langsung di Google Sheets tidak tercatat oleh backend.
- Lindungi tab `_audit` dan kredensial akun. Aplikasi tidak mengatur proteksi tab secara otomatis.

