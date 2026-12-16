# Panduan Menambah Akun & Memberikan Role (Supabase)

Panduan langkah demi langkah untuk membuat akun login baru dan mengatur perannya pada aplikasi **GSU Absensi**.

---

## Cara Otomatis Langsung dari Aplikasi (`+ Tambah Karyawan`)

Setelah **1 kali deploy** Edge Function `create-employee-account`, Manajer/HR tidak perlu lagi membuka Supabase Dashboard atau menulis SQL setiap kali ada karyawan baru:

1. Buka [Supabase Dashboard](https://supabase.com/dashboard) → pilih proyek **GSU Absensi** → menu **Edge Functions**.
2. Klik **Deploy a new function** → pilih **Via Editor**.
3. Isi nama function persis: **`create-employee-account`**.
4. Salin seluruh isi file [`supabase/functions/create-employee-account/index.ts`](../supabase/functions/create-employee-account/index.ts), tempel ke editor, lalu klik **Deploy function**. *(Variabel `SUPABASE_URL`, `SUPABASE_ANON_KEY`, dan `SUPABASE_SERVICE_ROLE_KEY` sudah disediakan otomatis di server Supabase.)*
5. *(Opsional)* Buka **Edge Functions → Manage secrets** (atau **Project Settings → Edge Functions → Secrets**) jika ingin menetapkan **`ALLOWED_ORIGINS`** secara eksplisit (daftar origin dipisahkan koma tanpa garis miring di akhir, misalnya `https://absensi-psi-nine.vercel.app,http://localhost:5173`). Bila belum diset, function memakai fallback allowlist origin produksi (`https://absensi-psi-nine.vercel.app`), preview Vercel proyek ini, serta `http://localhost` / `http://127.0.0.1`. Request dari origin di luar daftar ditolak (`403`).
6. Seterusnya, buka halaman **Persetujuan HR** → klik **+ Tambah Karyawan**, centang **Sekalian buat akun login untuk karyawan ini**, isi email, password awal (minimal 8 karakter, kombinasi huruf dan angka), dan pilih role (`Karyawan` / `Manajer / HR`). Karyawan baru dapat langsung login dan scan QR `/absen`.

> **Catatan:** Jika ingin membuat atau mengubah role akun secara manual lewat SQL Editor, ikuti langkah-langkah di bawah ini.

---

## 1. Mengenal 2 Role Resmi di Sistem

Kolom `role` pada tabel `public.user_profiles` **hanya menerima 2 nilai** (huruf kecil):

| Nilai `role` | Peran di Aplikasi | Hak Akses & Tampilan |
|---|---|---|
| `manager` | **Manajer / HR** | Akses penuh: **Dashboard** (seluruh tim), **Karyawan** (tambah/edit/catat absensi), dan **Persetujuan HR** (setujui/tolak cuti & izin perangkat, atur **Lokasi Kantor** GPS, serta **Ekspor .xls**). |
| `employee` | **Karyawan** | Akses pribadi: **Dashboard Karyawan** (ringkasan kehadiran, status cuti/izin, & aktivitas pribadi yang terisolasi oleh RLS), **Profil Saya**, **Ajukan Cuti**, serta check-in/check-out via QR `/absen`. |

> **Penting:** Jangan mengisi nilai selain `'manager'` atau `'employee'` (misalnya `'staf'` atau `'admin'`), karena database akan menolaknya. Jika ingin mengubah akun karyawan agar terhubung dengan benar ke `/absen`, pastikan `employee_id` terisi dengan ID karyawan yang sesuai dari tabel `public.employees`.

---

## 2. Langkah Menambah Akun di Supabase Authentication

Langkah ini berlaku untuk akun **Manajer/HR** maupun **Karyawan**:

1. Buka [Supabase Dashboard](https://supabase.com/dashboard) dan pilih proyek **GSU Absensi**.
2. Buka menu **Authentication** → **Users**.
3. Klik tombol **Add user** → pilih **Create new user**.
4. Isi **Email address** dan **Password** akun tersebut.
5. **Centang** opsi **Auto Confirm User** agar akun dapat langsung login tanpa menunggu verifikasi email.
6. Klik **Create user**.
7. Pada daftar user yang baru muncul, salin **User UID** (format UUID, contoh: `00000000-0000-0000-0000-000000000000`).

---

## 3. Memberikan Role pada Akun

Buka menu **SQL Editor** → **New query** di Supabase Dashboard, lalu pilih salah satu skenario di bawah ini dan klik **Run**.

### A. Jika Akun adalah Manajer / HR (`manager`)

Akun Manajer/HR tidak wajib terhubung ke baris `employees`. Ganti `TEMPEL_USER_UID` dan `Nama Tampilan`:

```sql
insert into public.user_profiles (user_id, role, display_name)
values ('TEMPEL_USER_UID', 'manager', 'Nama Manajer HR')
on conflict (user_id) do update
set role = 'manager',
    display_name = excluded.display_name;
```

---

### B. Jika Akun adalah Karyawan (`employee`)

Akun Karyawan **wajib terhubung** ke satu baris di `public.employees` (`employee_id`) agar fitur **Profil Saya**, **Ajukan Cuti**, dan **QR `/absen`** berfungsi.

#### Cara 1 — Sekaligus membuat data karyawan & menghubungkan akun (Paling Praktis)

Ganti data di dalam kurung sesuai karyawan yang ingin ditambahkan:

```sql
with emp as (
  insert into public.employees (
    name,
    initials,
    role,
    division,
    email,
    phone,
    work_schedule,
    off_weekdays,
    leave_quota,
    used_leave
  )
  values (
    'Nama Lengkap Karyawan',
    'NK',
    'Jabatan (mis. Staf Operasional)',
    'Divisi (mis. Operasional)',
    'email.karyawan@perusahaan.com',
    '08123456789',
    'Sen–Jum, 08:30–17:30',
    '{}',
    12,
    0
  )
  on conflict (email) do update
  set name = excluded.name,
      initials = excluded.initials,
      role = excluded.role,
      division = excluded.division
  returning id
)
insert into public.user_profiles (user_id, role, employee_id, display_name)
select
  'TEMPEL_USER_UID',
  'employee',
  emp.id,
  'Nama Lengkap Karyawan'
from emp
on conflict (user_id) do update
set role = 'employee',
    employee_id = excluded.employee_id,
    display_name = excluded.display_name;
```

**Keterangan kode hari libur (`off_weekdays`):**
- `0` = Minggu
- `1` = Senin
- `2` = Selasa
- `3` = Rabu
- `4` = Kamis
- `5` = Jumat
- `6` = Sabtu

Contoh:
- Libur Sabtu & Minggu → `'{0,6}'`
- Libur hanya Minggu → `'{0}'`
- Libur hanya Senin → `'{1}'`

#### Cara 2 — Karyawan sudah dibuat sebelumnya lewat Dashboard HR

1. Cari `id` karyawan berdasarkan nama atau emailnya di **SQL Editor**:
   ```sql
   select id, name, email, division
   from public.employees
   order by name;
   ```
2. Salin `id` karyawan tersebut, lalu jalankan query berikut:
   ```sql
   insert into public.user_profiles (user_id, role, employee_id, display_name)
   values (
     'TEMPEL_USER_UID',
     'employee',
     'TEMPEL_EMPLOYEE_ID',
     'Nama Karyawan'
   )
   on conflict (user_id) do update
   set role = 'employee',
       employee_id = excluded.employee_id,
       display_name = excluded.display_name;
   ```

---

## 4. Query Bantuan Sehari-hari

### Cek semua akun & role yang sudah terdaftar

```sql
select
  u.id as user_uid,
  u.email,
  p.role,
  p.display_name,
  p.employee_id,
  e.name as employee_name
from auth.users u
left join public.user_profiles p on p.user_id = u.id
left join public.employees e on e.id = p.employee_id
order by u.created_at desc;
```

### Mengubah role akun yang sudah ada

- Ubah ke Manajer/HR:
  ```sql
  update public.user_profiles
  set role = 'manager'
  where user_id = 'TEMPEL_USER_UID';
  ```
- Ubah ke Karyawan (pastikan `employee_id` sudah terisi):
  ```sql
  update public.user_profiles
  set role = 'employee',
      employee_id = 'TEMPEL_EMPLOYEE_ID'
  where user_id = 'TEMPEL_USER_UID';
  ```

### Reset password akun lewat SQL Editor

```sql
update auth.users
set encrypted_password = extensions.crypt('PasswordBaru123!', extensions.gen_salt('bf')),
    updated_at = now()
where email = 'email.akun@perusahaan.com';
```

*(Jika muncul pesan `function extensions.crypt does not exist`, hapus awalan `extensions.` menjadi `crypt(...)` dan `gen_salt('bf')`.)*

---

## 5. Penanganan Kendala Umum

- **Muncul pesan *"Akun Menunggu Aktivasi Peran"***  
  User sudah berhasil dibuat di Authentication, tetapi belum memiliki baris di `public.user_profiles`. Jalankan langkah **3A** atau **3B**, lalu klik tombol **Coba Lagi** di layar aplikasi.
- **Muncul pesan *"Akun Belum Terhubung ke Profil Karyawan"***  
  Akun memiliki `role = 'employee'` (atau `'manager'`) tetapi kolom `employee_id` masih `null`. Gunakan query **Cara 2** pada bagian **3B** untuk mengisi `employee_id`.
- **Muncul pesan *"Invalid login credentials"***  
  Email/password salah ketik atau user belum terkonfirmasi. Jalankan query **Reset password** di bagian **4**, dan pastikan `email_confirmed_at` pada user tersebut tidak kosong.
