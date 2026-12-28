import { useRef, useState } from 'react';
import Modal from '../../components/common/Modal.jsx';
import { formatWorkTenure, getInitials, getTodayIso } from '../../services/attendanceService.js';
import { mapUserError } from '../../utils/errorMessages.js';

const WEEKDAY_OPTIONS = [
  { value: 1, label: 'Sen' },
  { value: 2, label: 'Sel' },
  { value: 3, label: 'Rab' },
  { value: 4, label: 'Kam' },
  { value: 5, label: 'Jum' },
  { value: 6, label: 'Sab' },
  { value: 0, label: 'Min' },
];

export function validateLeaveQuotaFields({ leaveQuota, usedLeave }) {
  const nextErrors = {};
  const parsedQuota = Number(leaveQuota);
  if (
    leaveQuota === '' ||
    Number.isNaN(parsedQuota) ||
    !Number.isInteger(parsedQuota) ||
    parsedQuota < 0
  ) {
    nextErrors.leaveQuota = 'Jatah cuti harus berupa bilangan bulat 0 atau lebih.';
  }

  const parsedUsed = Number(usedLeave);
  if (
    usedLeave === '' ||
    Number.isNaN(parsedUsed) ||
    !Number.isInteger(parsedUsed) ||
    parsedUsed < 0
  ) {
    nextErrors.usedLeave = 'Cuti terpakai harus berupa bilangan bulat 0 atau lebih.';
  } else if (!nextErrors.leaveQuota && parsedUsed > parsedQuota) {
    nextErrors.usedLeave = 'Cuti terpakai tidak boleh melebihi jatah cuti.';
  }
  return nextErrors;
}

export default function EmployeeFormModal({
  isOpen,
  onClose,
  employee = null,
  offices = [],
  onSaveEmployee,
}) {
  const isEditing = Boolean(employee);

  const [nip, setNip] = useState(employee?.nip || '');
  const [name, setName] = useState(employee?.name || '');
  const [role, setRole] = useState(employee?.role || '');
  const [division, setDivision] = useState(employee?.division || '');
  const [email, setEmail] = useState(employee?.email || '');
  const [phone, setPhone] = useState(employee?.phone || '');
  const [joinDate, setJoinDate] = useState(employee?.joinDate || '');
  const [workSchedule, setWorkSchedule] = useState(
    employee?.workSchedule || 'Sen–Jum, 08:30–17:30'
  );
  const [offWeekdays, setOffWeekdays] = useState(
    Array.isArray(employee?.offWeekdays) ? employee.offWeekdays : []
  );
  const [leaveQuota, setLeaveQuota] = useState(
    employee ? String(employee.leaveQuota ?? 0) : '0'
  );
  const [usedLeave, setUsedLeave] = useState(
    employee ? String(employee.usedLeave ?? 0) : '0'
  );
  const [officeId, setOfficeId] = useState(employee?.officeId || '');

  const [createAccount, setCreateAccount] = useState(false);
  const [accountPassword, setAccountPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [accountRole, setAccountRole] = useState('employee');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [submitError, setSubmitError] = useState('');
  const [errors, setErrors] = useState({});

  const toggleOffDay = (dayIndex) => {
    setOffWeekdays((prev) =>
      prev.includes(dayIndex) ? prev.filter((d) => d !== dayIndex) : [...prev, dayIndex]
    );
  };

  const validate = () => {
    const nextErrors = {};
    if (!name.trim()) nextErrors.name = 'Nama lengkap wajib diisi.';
    if (!role.trim()) nextErrors.role = 'Jabatan wajib diisi.';
    if (!division.trim()) nextErrors.division = 'Divisi wajib diisi.';
    if (!workSchedule.trim()) nextErrors.workSchedule = 'Jadwal kerja wajib diisi.';

    const trimmedNip = nip.trim();
    if (trimmedNip.length > 50) {
      nextErrors.nip = 'NIP maksimal 50 karakter.';
    }

    const trimmedJoinDate = joinDate.trim();
    if (trimmedJoinDate && !/^\d{4}-\d{2}-\d{2}$/.test(trimmedJoinDate)) {
      nextErrors.joinDate = 'Format tanggal mulai kerja tidak valid.';
    }

    const trimmedEmail = email.trim();
    if (!isEditing && createAccount && !trimmedEmail) {
      nextErrors.email = 'Email wajib diisi untuk membuat akun masuk.';
    } else if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      nextErrors.email = 'Format email tidak valid.';
    }

    Object.assign(nextErrors, validateLeaveQuotaFields({ leaveQuota, usedLeave }));

    if (!isEditing && createAccount) {
      if (
        !accountPassword ||
        accountPassword.length < 8 ||
        !/[A-Za-z]/.test(accountPassword) ||
        !/[0-9]/.test(accountPassword)
      ) {
        nextErrors.accountPassword =
          'Password awal minimal 8 karakter dan harus mengandung huruf serta angka.';
      }
      if (accountRole !== 'employee' && accountRole !== 'manager') {
        nextErrors.accountRole = 'Pilih peran akun yang valid.';
      }
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (isSubmitting || submittingRef.current || !validate()) return;

    submittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError('');

    const trimmedName = name.trim();
    const payload = {
      id: employee?.id || null,
      nip: nip.trim(),
      name: trimmedName,
      initials: getInitials(trimmedName),
      role: role.trim(),
      division: division.trim(),
      email: email.trim(),
      phone: phone.trim(),
      joinDate: joinDate.trim() || null,
      workSchedule: workSchedule.trim(),
      offWeekdays,
      leaveQuota: Math.max(0, Number(leaveQuota) || 0),
      usedLeave: Math.max(0, Number(usedLeave) || 0),
      officeId: officeId || null,
    };

    if (!isEditing && createAccount) {
      payload.createAccount = true;
      payload.accountPassword = accountPassword;
      payload.accountRole = accountRole;
    }

    try {
      await onSaveEmployee(payload);
    } catch (err) {
      setSubmitError(mapUserError(err, 'Gagal menyimpan data karyawan. Coba lagi.'));
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const hasUnsavedChanges =
    !isSubmitting &&
    (createAccount ||
      accountPassword !== '' ||
      nip !== (employee?.nip || '') ||
      name !== (employee?.name || '') ||
      role !== (employee?.role || '') ||
      division !== (employee?.division || '') ||
      email !== (employee?.email || '') ||
      phone !== (employee?.phone || '') ||
      joinDate !== (employee?.joinDate || '') ||
      workSchedule !== (employee?.workSchedule || 'Sen–Jum, 08:30–17:30') ||
      offWeekdays.join(',') !== (Array.isArray(employee?.offWeekdays) ? employee.offWeekdays : []).join(',') ||
      leaveQuota !== (employee ? String(employee.leaveQuota ?? 0) : '0') ||
      usedLeave !== (employee ? String(employee.usedLeave ?? 0) : '0') ||
      officeId !== (employee?.officeId || ''));

  return (
    <Modal
      isOpen={isOpen}
      onClose={isSubmitting ? () => {} : onClose}
      hasUnsavedChanges={hasUnsavedChanges}
      title={isEditing ? 'Ubah Profil Karyawan' : 'Tambah Karyawan'}
      subtitle={
        isEditing
          ? 'Perbarui data profil, jadwal kerja, dan kuota cuti karyawan.'
          : 'Masukkan data karyawan baru. Sisa cuti awal bernilai 0 hingga kuota diisi.'
      }
      footer={({ requestClose }) => (
        <>
          <button type="button" className="btn" onClick={requestClose} disabled={isSubmitting}>
            Batal
          </button>
          <button
            type="submit"
            form="employee-form"
            className={`btn btn-primary${isSubmitting ? ' btn--loading' : ''}`}
            disabled={isSubmitting}
          >
            {isSubmitting
              ? 'Menyimpan...'
              : isEditing
                ? 'Simpan Perubahan'
                : 'Simpan Karyawan'}
          </button>
        </>
      )}
    >
      <form id="employee-form" onSubmit={handleSubmit} noValidate>
        <div className="form-field">
          <label htmlFor="emp-name">Nama Lengkap *</label>
          <input
            id="emp-name"
            type="text"
            placeholder="Contoh: Budi Santoso"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setErrors((prev) => ({ ...prev, name: undefined }));
            }}
          />
          {errors.name && <div className="field-error">{errors.name}</div>}
        </div>

        <div className="form-row-2">
          <div className="form-field">
            <label htmlFor="emp-role">Jabatan *</label>
            <input
              id="emp-role"
              type="text"
              placeholder="Contoh: Staf Operasional"
              value={role}
              onChange={(e) => {
                setRole(e.target.value);
                setErrors((prev) => ({ ...prev, role: undefined }));
              }}
            />
            {errors.role && <div className="field-error">{errors.role}</div>}
          </div>

          <div className="form-field">
            <label htmlFor="emp-division">Divisi *</label>
            <input
              id="emp-division"
              type="text"
              placeholder="Contoh: Operasional"
              value={division}
              onChange={(e) => {
                setDivision(e.target.value);
                setErrors((prev) => ({ ...prev, division: undefined }));
              }}
            />
            {errors.division && <div className="field-error">{errors.division}</div>}
          </div>
        </div>

        <div className="form-row-2">
          <div className="form-field">
            <label htmlFor="emp-email">
              Email {!isEditing && createAccount ? '*' : ''}
            </label>
            <input
              id="emp-email"
              type="email"
              inputMode="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="nama@perusahaan.id"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setErrors((prev) => ({ ...prev, email: undefined }));
              }}
            />
            {errors.email && <div className="field-error">{errors.email}</div>}
          </div>

          <div className="form-field">
            <label htmlFor="emp-phone">Telepon</label>
            <input
              id="emp-phone"
              type="tel"
              inputMode="tel"
              placeholder="08xx-xxxx-xxxx"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
        </div>

        <div className="form-row-2">
          <div className="form-field">
            <label htmlFor="emp-nip">NIP (Opsional)</label>
            <input
              id="emp-nip"
              type="text"
              autoCorrect="off"
              spellCheck={false}
              maxLength={50}
              placeholder="Contoh: GSU-001"
              value={nip}
              onChange={(e) => {
                setNip(e.target.value);
                setErrors((prev) => ({ ...prev, nip: undefined }));
              }}
            />
            {errors.nip && <div className="field-error">{errors.nip}</div>}
          </div>

          <div className="form-field">
            <label htmlFor="emp-join-date">Tanggal Mulai Kerja (Opsional)</label>
            <input
              id="emp-join-date"
              type="date"
              value={joinDate}
              onChange={(e) => {
                setJoinDate(e.target.value);
                setErrors((prev) => ({ ...prev, joinDate: undefined }));
              }}
            />
            {errors.joinDate ? (
              <div className="field-error">{errors.joinDate}</div>
            ) : joinDate ? (
              <p className="modal-info-meta">
                {joinDate > getTodayIso()
                  ? 'Tanggal mulai kerja di masa mendatang.'
                  : `Masa kerja saat ini: ${formatWorkTenure(joinDate) || '-'}`}
              </p>
            ) : null}
          </div>
        </div>

        <div className="form-field">
          <label htmlFor="emp-schedule">Jadwal Kerja Mingguan *</label>
          <input
            id="emp-schedule"
            type="text"
            placeholder="Sen–Jum, 08:30–17:30"
            value={workSchedule}
            onChange={(e) => {
              setWorkSchedule(e.target.value);
              setErrors((prev) => ({ ...prev, workSchedule: undefined }));
            }}
          />
          {errors.workSchedule && <div className="field-error">{errors.workSchedule}</div>}
        </div>

        <div className="form-field">
          <label htmlFor="emp-office">Kantor Penempatan (Opsional)</label>
          <select
            id="emp-office"
            value={officeId}
            onChange={(e) => setOfficeId(e.target.value)}
          >
            <option value="">Belum ditentukan</option>
            {offices.map((office) => (
              <option key={office.id} value={office.id}>
                {office.name}
              </option>
            ))}
          </select>
        </div>

        <div className="form-field">
          <label>Hari Libur Mingguan (OFF)</label>
          <div className="weekday-options">
            {WEEKDAY_OPTIONS.map((day) => {
              const active = offWeekdays.includes(day.value);
              return (
                <button
                  key={day.value}
                  type="button"
                  className={`btn btn-sm ${active ? 'btn-primary' : ''}`}
                  onClick={() => toggleOffDay(day.value)}
                  aria-pressed={active}
                >
                  {day.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="form-row-2">
          <div className="form-field">
            <label htmlFor="emp-leave-quota">Jatah Cuti Tahunan (hari)</label>
            <input
              id="emp-leave-quota"
              type="number"
              min="0"
              value={leaveQuota}
              onChange={(e) => {
                setLeaveQuota(e.target.value);
                setErrors((prev) => ({ ...prev, leaveQuota: undefined }));
              }}
            />
            {errors.leaveQuota && <div className="field-error">{errors.leaveQuota}</div>}
          </div>

          <div className="form-field">
            <label htmlFor="emp-used-leave">Cuti Terpakai (hari)</label>
            <input
              id="emp-used-leave"
              type="number"
              min="0"
              value={usedLeave}
              onChange={(e) => {
                setUsedLeave(e.target.value);
                setErrors((prev) => ({ ...prev, usedLeave: undefined }));
              }}
            />
            {errors.usedLeave && <div className="field-error">{errors.usedLeave}</div>}
          </div>
        </div>

        {!isEditing && (
          <div className="modal-info-card modal-info-card--muted emp-account-box">
            <label htmlFor="emp-create-account" className="checkbox-row">
              <input
                id="emp-create-account"
                type="checkbox"
                checked={createAccount}
                onChange={(e) => {
                  setCreateAccount(e.target.checked);
                  setSubmitError('');
                  setErrors((prev) => ({
                    ...prev,
                    email: undefined,
                    accountPassword: undefined,
                    accountRole: undefined,
                  }));
                }}
              />
              <span>Sekalian buat akun masuk untuk karyawan ini</span>
            </label>
            <p className="modal-info-meta emp-account-note">
              Karyawan dapat langsung masuk ke Dashboard dan memindai QR absensi menggunakan email
              dan password di bawah ini.
            </p>

            {createAccount && (
              <div className="form-row-2 emp-account-fields">
                <div className="form-field">
                  <label htmlFor="emp-account-password">Password Awal *</label>
                  <div className="input-with-action">
                    <input
                      id="emp-account-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Min. 8 karakter, huruf & angka"
                      value={accountPassword}
                      onChange={(e) => {
                        setAccountPassword(e.target.value);
                        setErrors((prev) => ({ ...prev, accountPassword: undefined }));
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-label={
                        showPassword ? 'Sembunyikan password' : 'Tampilkan password'
                      }
                      aria-pressed={showPassword}
                      onClick={() => setShowPassword((prev) => !prev)}
                    >
                      {showPassword ? 'Tutup' : 'Lihat'}
                    </button>
                  </div>
                  {errors.accountPassword && (
                    <div className="field-error">{errors.accountPassword}</div>
                  )}
                </div>

                <div className="form-field">
                  <label htmlFor="emp-account-role">Peran Akun *</label>
                  <select
                    id="emp-account-role"
                    value={accountRole}
                    onChange={(e) => {
                      setAccountRole(e.target.value);
                      setErrors((prev) => ({ ...prev, accountRole: undefined }));
                    }}
                  >
                    <option value="employee">Karyawan</option>
                    <option value="manager">Manajer / HR</option>
                  </select>
                  {errors.accountRole && <div className="field-error">{errors.accountRole}</div>}
                </div>
              </div>
            )}
          </div>
        )}

        {submitError && (
          <div role="alert" className="modal-alert-error modal-alert-error--spaced">
            {submitError}
          </div>
        )}
      </form>
    </Modal>
  );
}
