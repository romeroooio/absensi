# Checklist Maintenance & Optimasi Biaya — GSU Absensi
Target: Menjaga proyek tetap aman, cepat, dan nyaman di paket **Gratis (Supabase Free + Vercel Hobby)** selama mungkin tanpa pengeluaran tambahan.

## Konteks Proyek
- Repo: `GSUABSEN'` (`https://github.com/romeroooio/absensi.git`)
- Hosting: Vercel (`https://absensi-psi-nine.vercel.app`)
- Backend/DB: Supabase Free (`jrimtmhxdxfocmcbatse`, org `fgsuzuspeielroqgpvqm`)
- Batas Supabase Free yang wajib dijaga:
  - Database Size: 500 MB (saat ini ~12 MB / 2,49%)
  - Egress: 5 GB / bulan
  - File Storage: 1 GB (saat ini 0 MB)
  - MAU: 50.000 user / bulan
  - Auto-pause: proyek otomatis pause jika 7 hari berturut-turut tidak ada aktivitas sama sekali.

---

## 1. Maintenance Kode (Prioritas Optimasi Hemat Kuota)
Kerjakan bertahap setelah trial berjalan / sebelum data menumpuk besar:

1. **[Selesai] Filter Query Absensi per Bulan/Periode (`src/services/supabaseRepository.js` → `fetchAttendanceRecords`)**
   - Masalah: Sebelumnya `select('*')` tanpa filter tanggal (berisiko boros Egress dan terpotong batas default 1.000 baris PostgREST jika data sudah banyak).
   - Penerapan: Memakai daftar kolom eksplisit, filter `startDate`/`endDate`/`employeeId` per periode aktif (`28–27`), cache periode di `App.jsx` saat berpindah periode atau ekspor `.xls`, mode ringan rute `/absen` (hanya data hari ini + profil & perangkat terkait), serta pagination aman per 1.000 baris.

2. **[Selesai] Efisiensi Supabase Realtime & Reload Data (`src/app/App.jsx` & `src/services/supabaseRepository.js`)**
   - Masalah: Tab Dashboard HR yang dibiarkan terbuka seharian bisa memicu re-fetch berulang setiap ada karyawan scan absen, sehingga menambah Egress.
   - Penerapan:
     - Pembaruan state Realtime langsung dari payload baris yang berubah (`INSERT`/`UPDATE`/`DELETE`) tanpa re-fetch penuh seluruh tabel.
     - Fallback re-fetch per tabel tunggal dengan debounce `1200ms` (khusus absensi tetap terfilter periode aktif).
     - Tunda fallback re-fetch saat tab browser tidak aktif (`document.visibilityState === 'hidden'`), dan matikan subscription Realtime pada rute scan `/absen`.

3. **Kebijakan Tanpa File Berat di Storage**
   - Pertahankan tanpa upload foto profil/selfie absen (Storage & Egress gambar tetap 0 MB).
   - Jika suatu saat menambah lampiran (mis. surat sakit), wajib kompres di sisi browser (maks ~150 KB, WebP/JPEG) dan hapus otomatis file yang sudah lewat masa retensi.

4. **Arsip & Pembersihan Data Lama (Retensi)**
   - Buat query/skrip pembersihan berkala (setelah HR backup ekspor `.xls`) untuk:
     - Menghapus `password_change_requests` dan `device_change_requests` yang sudah selesai/kadaluarsa > 6 bulan.
     - Mengarsipkan/menghapus `attendance_records` > 12–24 bulan bila DB mulai mendekati 300–400 MB.

5. **Manajemen Akun Karyawan Resign**
   - Pastikan ada prosedur/fitur menonaktifkan atau menghapus akun Auth karyawan yang sudah keluar agar tidak menyisakan akses aktif.

---

## 2. Maintenance Operasional Rutin (Gratis)

### Mingguan / Saat Libur Panjang
- Pastikan ada minimal 1 aktivitas ke aplikasi dalam rentang 7 hari agar database Supabase Free tidak terkena **auto-pause**.

### Bulanan (1x di Akhir Bulan)
- **Backup laporan:** HR ekspor rekap `.xls` bulanan dan simpan di Google Drive/penyimpanan kantor.
- **Cek Supabase Usage** (`https://supabase.com/dashboard/org/fgsuzuspeielroqgpvqm/usage`):
  - Database Size (< 500 MB)
  - Egress (< 5 GB / bulan)
  - MAU (< 50.000 / bulan)
  - Edge Function invocations (< 500.000 / bulan)
- **Cek Vercel Dashboard:** pastikan bandwidth / build minutes masih jauh di bawah batas gratis, dan hindari push commit kecil berulang-ulang tanpa perlu.
- **Cek Koordinat & Radius Kantor:** evaluasi akurasi GPS tiap cabang (hindari radius terlalu sempit seperti 15 m di area indoor yang bikin karyawan gagal scan berulang kali).

### Per Kuartal (3–6 Bulan Sekali)
- Jalankan audit keamanan & performa Supabase (`get_advisors`) setiap selesai perubahan skema/migrasi.
- Jalankan `npm audit` untuk memeriksa celah keamanan dependensi kritis.

---

## 3. Indikator Kapan Baru Perlu Pertimbangkan Biaya / Upgrade
- Egress Supabase konsisten > 80% (4 GB/bulan) meskipun query sudah difilter per periode.
- Database > 400 MB meskipun data lama sudah diarsipkan.
- Sudah dipakai operasional penuh jangka panjang yang membutuhkan: domain custom, backup otomatis harian (PITR), bebas auto-pause, serta lisensi komersial resmi.
