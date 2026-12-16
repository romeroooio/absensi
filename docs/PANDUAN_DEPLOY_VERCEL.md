# Panduan Deploy GSU Absensi ke Vercel

Panduan ini menjelaskan langkah-langkah menayangkan web app **GSU Absensi** (React + Vite + Supabase) ke **Vercel** agar dapat diakses lewat HTTPS dari HP maupun laptop mana saja (termasuk jaringan data seluler 4G/5G tanpa harus satu Wi-Fi).

---

## Prasyarat

- Kode terbaru sudah siap, termasuk file `vercel.json` di root project (menangani route `/absen` agar tidak `404` saat QR di-scan langsung).
- Database Supabase (`supabase/schema.sql`) dan Edge Function `create-employee-account` sudah aktif di project Supabase kamu.
- Akun GitHub dan akun Vercel (bisa daftar gratis di `https://vercel.com` menggunakan tombol **Continue with GitHub**).

---

## Langkah 1 — Commit dan Push Perubahan ke GitHub

Pastikan semua perubahan terbaru — termasuk `vercel.json` — sudah masuk ke repository GitHub kamu. File `.env.local` sudah otomatis diabaikan oleh `.gitignore`, jadi kunci rahasia tetap aman dan tidak ikut ter-upload ke GitHub.

Jalankan perintah berikut dari root project (`GSUABSEN'`):

```powershell
git status
git add .
git commit -m "Siapkan konfigurasi Vercel dan pembaruan UI matriks"
git push
```

---

## Langkah 2 — Import Project di Vercel

1. Buka [vercel.com](https://vercel.com) dan login dengan akun GitHub.
2. Klik **Add New…** → **Project**.
3. Di daftar **Import Git Repository**, cari repository project ini lalu klik **Import**.

---

## Langkah 3 — Cek Pengaturan Build

Vercel biasanya otomatis mendeteksi Vite. Pastikan nilainya sesuai:

- **Framework Preset**: `Vite`
- **Root Directory**: `./` (biarkan default jika `package.json` ada di root repository)
- **Build Command**: `npm run build`
- **Output Directory**: `dist`

Jangan klik **Deploy** dulu sebelum mengisi Environment Variables pada langkah berikutnya.

---

## Langkah 4 — Isi Environment Variables di Vercel

Buka bagian **Environment Variables** di halaman konfigurasi project Vercel (sebelum Deploy), lalu salin nama variabel dan nilainya dari file `.env.local` di komputermu:

1. `VITE_SUPABASE_URL`
   - Isi dengan URL dasar project Supabase (hanya domain utama, **tanpa** `/rest/v1/`).
   - Contoh format: `https://kodeprojectkamu.supabase.co`
2. Kunci publik Supabase (`VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY` atau `VITE_SUPABASE_ANON_KEY`, ikuti nama variabel yang tertera di `.env.local` kamu).
   - Salin nilai key-nya persis sama seperti yang ada di `.env.local`.

Pastikan ketiga checklist lingkungan (**Production**, **Preview**, dan **Development**) dicentang untuk setiap variabel, lalu klik **Add**.

> **Catatan**: Jika suatu saat kamu mengubah Environment Variables di Vercel, lakukan **Redeploy** agar perubahan terbaca oleh Vite saat proses build.

---

## Langkah 5 — Klik Deploy & Catat Link Publik

1. Klik tombol **Deploy** dan tunggu proses build selesai (biasanya sekitar 30–60 detik).
2. Setelah muncul layar sukses, klik **Visit** atau salin domain publiknya, yaitu:
   - `https://absensi-psi-nine.vercel.app` (atau nama domain lain jika kamu membuat project terpisah).

---

## Langkah 6 — Update URL Konfigurasi di Supabase Auth

Agar sesi login dan redirect autentikasi berjalan mulus di domain Vercel:

1. Buka **Supabase Dashboard** → pilih project kamu.
2. Masuk ke menu **Authentication** → **URL Configuration**.
3. Pada **Site URL**, ganti menjadi link Vercel kamu (misalnya: `https://absensi-psi-nine.vercel.app`).
4. Pada **Redirect URLs**, klik **Add URL** dan tambahkan:
   - `https://absensi-psi-nine.vercel.app/**`
5. Klik **Save**.

---

## Langkah 7 — Verifikasi Semua Alur di Link Publik

Uji langsung di link Vercel untuk memastikan seluruh alur berjalan normal:

1. **Dashboard Manajer / HR (di Laptop)**:
   - Buka `https://absensi-psi-nine.vercel.app` (sesuaikan jika memakai domain lain).
   - Login dengan akun role `manager`.
   - Coba navigasi atas (Topbar), tombol **Hari ini** di **Rekap Kehadiran & Jadwal**, serta **Ekspor .xls** di menu **Persetujuan HR**.
2. **Tambah Karyawan + Akun Login**:
   - Buka **Karyawan** (atau **Persetujuan HR**) → klik **+ Tambah Karyawan** → centang **Sekalian buat akun login untuk karyawan ini** → simpan dan pastikan berhasil tanpa error.
3. **Absensi QR (di HP dengan paket data / 4G, di luar Wi-Fi laptop)**:
   - Buka `https://absensi-psi-nine.vercel.app/absen?kantor=semat` di browser HP (Chrome / Safari).
   - Login pertama kali dengan akun **Karyawan** → pilih shift → klik **Check-in**.
   - Periksa layar laptop: status karyawan di **Rekap Kehadiran & Jadwal** harus langsung berubah menjadi **Hadir** atau **Terlambat** secara real-time.
   - Tutup tab di HP lalu buka ulang `/absen?kantor=semat` → pastikan sistem langsung mengenali nama karyawan tanpa perlu login ulang.

---

## Langkah 8 — QR Code untuk 6 Kantor Resmi

QR lokal (`http://192.168.x.x:5173/...`) hanya berlaku untuk Wi-Fi lokal laptop. Untuk produksi, QR Code permanen mengarah ke domain Vercel (`https://absensi-psi-nine.vercel.app`) untuk masing-masing kantor resmi:

| Kantor | URL Tujuan QR |
| :--- | :--- |
| Tanah Lot 1 | `https://absensi-psi-nine.vercel.app/absen?kantor=tanah-lot-1` |
| Tanah Lot 2 | `https://absensi-psi-nine.vercel.app/absen?kantor=tanah-lot-2` |
| Sanur | `https://absensi-psi-nine.vercel.app/absen?kantor=sanur` |
| Tanjung Benoa | `https://absensi-psi-nine.vercel.app/absen?kantor=tanjung-benoa` |
| KS Square | `https://absensi-psi-nine.vercel.app/absen?kantor=ks-square` |
| Semat | `https://absensi-psi-nine.vercel.app/absen?kantor=semat` |

> Ke-6 file PNG QR siap cetak sudah tersedia di folder `assets/qr/` (`qr-absen-tanah-lot-1.png`, `qr-absen-tanah-lot-2.png`, `qr-absen-sanur.png`, `qr-absen-tanjung-benoa.png`, `qr-absen-ks-square.png`, dan `qr-absen-semat.png`).

---

## Langkah 9 (Opsional) — Pakai Domain Sendiri Nanti

Jika nanti perusahaan menggunakan domain khusus (misalnya `absen.perusahaan.id`):

1. Di Vercel, buka project → **Settings** → **Domains** → masukkan domain baru dan ikuti petunjuk DNS (`CNAME` / `A record`) dari Vercel.
2. Setelah aktif, perbarui **Site URL** dan **Redirect URLs** di **Supabase → Authentication → URL Configuration**, lalu cetak ulang QR Code dengan domain baru tersebut. Tidak ada perubahan kode yang diperlukan.
