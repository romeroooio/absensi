# Alur Dashboard Berdasarkan Jenis Akun

Dokumen ini menjelaskan perbedaan akses, tampilan, dan pengamanan server antara akun **Manajer/HR (`manager`)** dan akun **Karyawan (`employee`)** pada sistem **GSU Absensi** (berbasis Supabase Auth + PostgreSQL RLS).

---

## 1. Tujuan & Autentikasi

- Seluruh pengguna masuk menggunakan email & password via **Supabase Auth** (`LoginPage` di `/`, atau form login terintegrasi di `/absen`).
- Setelah login, aplikasi membaca peran akun dari tabel `public.user_profiles` (`role`: `'manager'` atau `'employee'`) dan `employee_id`.
- Peran akun tidak dapat dipilih sendiri oleh karyawan saat login; penetapan peran dikelola oleh Manajer/HR atau SQL Admin.

---

## 2. Navigasi Atas (`Topbar`) & Halaman

### Akun Manajer / HR (`role: 'manager'`)
- **Navigasi:** **Dashboard**, **Karyawan**, dan **Persetujuan HR**.
- **Dashboard (`DashboardPage`):** Rekap kehadiran seluruh tim (`AttendanceMatrix`), kartu KPI (Sudah Absen, Belum Absen, Cuti/Sakit Hari Ini, Menunggu Persetujuan), serta pencatatan/edit absensi manual (`AttendanceRecordModal`).
- **Karyawan (`EmployeePage`):** Direktori seluruh karyawan, tambah/edit karyawan (`EmployeeFormModal` + pembuatan akun login lewat Edge Function `create-employee-account`), serta riwayat detail (`EmployeeProfile`).
- **Persetujuan HR (`ApprovalsPage`):** Meninjau pengajuan Cuti/Izin Sakit & Ganti Password (diproses atomik via RPC `decide_leave_request` / `decide_password_change_request`) dan Izin Ganti Perangkat (`decide_device_change_request`, saat ini dibekukan karena Device Binding nonaktif), mengatur koordinat GPS & radius kantor (`OfficeLocationModal`), serta **Ekspor .xls**.

### Akun Karyawan (`role: 'employee'`)
- **Navigasi:** **Dashboard** dan **Profil Saya** (menu **Karyawan** dan **Persetujuan HR** disembunyikan di UI dan datanya dibatasi di backend).
- **Dashboard Karyawan (`EmployeeDashboardPage`):**
  - Ringkasan pribadi (kehadiran hari ini, sisa kuota cuti, status pengajuan).
  - Matriks kehadiran & jadwal pribadi, panel **Aktivitas Karyawan**, panel **Status Cuti & Izin**, serta tombol **Ajukan Cuti** (`LeaveRequestModal`).
- **Profil Saya (`EmployeeProfile`):** Biodata, jadwal kerja, sisa kuota cuti, dan riwayat absensi pribadi.
- **Absensi Harian (`/absen?kantor=<id>`):** Check-in & Check-out dilakukan melalui scan QR kantor.

---

## 3. Alur Absensi QR (`/absen`) & Keamanan Backend

- **Isolasi Data via RLS (Row Level Security):**
  - Pembatasan akses tidak hanya mengandalkan UI; di database (`public.employees`, `public.attendance_records`, `public.leave_requests`, `public.device_change_requests`), karyawan (`private.current_employee_id()`) **hanya dapat membaca baris miliknya sendiri**, sedangkan Manajer/HR (`private.is_manager()`) dapat membaca seluruh tim.
  - Karyawan biasa **tidak dapat** melakukan `INSERT`/`UPDATE` langsung ke `public.attendance_records`.
- **Validasi Server-Side Atomik (`public.submit_qr_attendance`):**
  - Memverifikasi **GPS Geofencing bila kantor terkonfigurasi** (`latitude`, `longitude`, dan `radius_meters` terisi; akurasi GPS wajib `<= 150 m`). Fail-open sementara: kantor yang belum diatur masih menerima QR tanpa pengecekan jarak.
  - **Device Binding saat ini nonaktif** (flag frontend bersama `DEVICE_BINDING_ENABLED = false` + migrasi `20261226`): perangkat baru/konflik tidak diblokir dan antrean izin perangkat HR dibekukan. Saat diaktifkan kembali, 1 perangkat hanya terikat ke 1 akun dan perangkat baru/konflik diblokir hingga disetujui HR.
  - Memverifikasi jadwal shift kantor & jendela waktu server WITA (`Asia/Makassar`): Check-in dibuka 10 menit sebelum mulai shift dan ditutup 30 menit setelah mulai shift; Check-out dibuka 20 menit sebelum selesai shift hingga pukul 23:59.
  - Check-in QR dalam jendela `-10` s.d. `+30` menit tercatat `'Hadir'`. Setelah jendela ditutup, karyawan mengajukan **Izin Terlambat** (`late_checkin_requests`); persetujuan HR lewat `decide_late_checkin_request` mencatat status `'Terlambat'` secara atomik agar Check-out QR dapat dilakukan.
  - Manajer/HR dapat mengubah status sel matriks (Pagi, Sore, Pagi dan Sore, Terlambat, OFF, Cuti, Sakit, atau Hapus / Reset).
