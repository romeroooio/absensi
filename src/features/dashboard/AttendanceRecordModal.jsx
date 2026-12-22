import { useEffect, useRef, useState } from 'react';
import Modal from '../../components/common/Modal.jsx';
import { getTodayIso, getWitaParts } from '../../services/attendanceService.js';
import { mapUserError } from '../../utils/errorMessages.js';

const STATUS_OPTIONS = ['Hadir', 'Terlambat', 'OFF', 'Izin', 'Sakit', 'Cuti', 'Tidak Hadir'];

function getCurrentTimeHHMM() {
  const { hour, minute } = getWitaParts(new Date());
  const h = String(hour).padStart(2, '0');
  const m = String(minute).padStart(2, '0');
  return `${h}:${m}`;
}

export default function AttendanceRecordModal({
  isOpen,
  onClose,
  employees,
  attendanceRecords = [],
  defaultEmployeeId = '',
  onSaveAttendance,
}) {
  const initialEmployeeId = defaultEmployeeId || employees[0]?.id || '';

  const [employeeId, setEmployeeId] = useState(initialEmployeeId);
  const [date, setDate] = useState(getTodayIso());
  const [time, setTime] = useState(getCurrentTimeHHMM());
  const [status, setStatus] = useState('Hadir');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const requiresTime = status === 'Hadir' || status === 'Terlambat';

  const existingRecord =
    (attendanceRecords || []).find(
      (item) => item.employeeId === employeeId && item.date === date
    ) || null;

  const existingSourceLabel =
    existingRecord?.source === 'manual'
      ? 'Catatan manual HR'
      : existingRecord?.source === 'qr' || existingRecord?.source === 'qr-absen'
        ? 'Scan QR kantor'
        : existingRecord?.source || '-';

  useEffect(() => {
    setConfirmOverwrite(false);
    setSubmitError('');
  }, [employeeId, date]);

  const validate = () => {
    const nextErrors = {};
    if (!employeeId) nextErrors.employeeId = 'Pilih karyawan terlebih dahulu.';
    if (!date) nextErrors.date = 'Tanggal absensi wajib diisi.';
    if (!status) nextErrors.status = 'Status absensi wajib dipilih.';
    if (requiresTime && !time) {
      nextErrors.time = 'Waktu absensi wajib diisi untuk status Hadir atau Terlambat.';
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (isSubmitting || submittingRef.current || !validate()) return;
    if (existingRecord && !confirmOverwrite) {
      setSubmitError('Centang konfirmasi untuk menimpa data absensi yang sudah tercatat.');
      return;
    }

    const selectedEmp = employees.find((emp) => emp.id === employeeId);
    submittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError('');
    try {
      await onSaveAttendance({
        id: `att-${employeeId}-${date}`,
        employeeId,
        employeeName: selectedEmp?.name || '',
        date,
        time: requiresTime ? time || '' : '',
        status,
        note: note.trim(),
        // Pertahankan metadata operasional record yang ada (kantor, shift, check-out)
        // saat HR mengoreksi status/jam lewat pencatatan manual.
        checkOutTime: requiresTime ? existingRecord?.checkOutTime || null : null,
        officeId: existingRecord?.officeId || null,
        office: existingRecord?.office || '',
        shiftId: existingRecord?.shiftId || null,
        shiftLabel: existingRecord?.shiftLabel || '',
        source: 'manual',
      });
    } catch (err) {
      setSubmitError(mapUserError(err, 'Gagal menyimpan absensi. Coba lagi.'));
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const hasUnsavedChanges =
    !isSubmitting && (note.trim() !== '' || confirmOverwrite || status !== 'Hadir');

  return (
    <Modal
      isOpen={isOpen}
      onClose={isSubmitting ? () => {} : onClose}
      hasUnsavedChanges={hasUnsavedChanges}
      title="Catat Absensi"
      subtitle="Pilih karyawan, tanggal, waktu, dan status absensi untuk disimpan."
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={isSubmitting}>
            Batal
          </button>
          <button
            type="submit"
            form="attendance-record-form"
            className={`btn btn-primary${isSubmitting ? ' btn--loading' : ''}`}
            disabled={
              employees.length === 0 ||
              isSubmitting ||
              Boolean(existingRecord && !confirmOverwrite)
            }
          >
            {isSubmitting ? 'Menyimpan...' : 'Simpan Absensi'}
          </button>
        </>
      }
    >
      <form id="attendance-record-form" onSubmit={handleSubmit} noValidate>
        {employees.length === 0 ? (
          <div className="empty-state modal-empty-state">
            Belum ada karyawan. Tambahkan karyawan terlebih dahulu sebelum mencatat absensi.
          </div>
        ) : (
          <>
            <div className="form-field">
              <label htmlFor="att-employee">Karyawan *</label>
              <select
                id="att-employee"
                value={employeeId}
                onChange={(e) => {
                  setEmployeeId(e.target.value);
                  setErrors((prev) => ({ ...prev, employeeId: undefined }));
                }}
              >
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} — {emp.division}
                  </option>
                ))}
              </select>
              {errors.employeeId && <div className="field-error">{errors.employeeId}</div>}
            </div>

            <div className="form-row-2">
              <div className="form-field">
                <label htmlFor="att-date">Tanggal *</label>
                <input
                  id="att-date"
                  type="date"
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setErrors((prev) => ({ ...prev, date: undefined }));
                  }}
                />
                {errors.date && <div className="field-error">{errors.date}</div>}
              </div>

              {requiresTime && (
                <div className="form-field">
                  <label htmlFor="att-time">Waktu *</label>
                  <input
                    id="att-time"
                    type="time"
                    value={time}
                    onChange={(e) => {
                      setTime(e.target.value);
                      setErrors((prev) => ({ ...prev, time: undefined }));
                    }}
                  />
                  {errors.time && <div className="field-error">{errors.time}</div>}
                </div>
              )}
            </div>

            <div className="form-field">
              <label htmlFor="att-status">Status Absensi *</label>
              <select
                id="att-status"
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setErrors((prev) => ({ ...prev, status: undefined, time: undefined }));
                }}
              >
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
              {errors.status && <div className="field-error">{errors.status}</div>}
            </div>

            {existingRecord && (
              <div className="modal-info-card modal-info-card--muted" role="status">
                <span className="modal-info-label">Absensi Sudah Tercatat</span>
                <span className="modal-info-value">
                  {existingRecord.status}
                  {existingRecord.checkInTime || existingRecord.time
                    ? ` · Masuk ${existingRecord.checkInTime || existingRecord.time}`
                    : ''}
                  {existingRecord.checkOutTime ? ` · Keluar ${existingRecord.checkOutTime}` : ''}
                  {` · ${existingSourceLabel}`}
                </span>
                <label htmlFor="att-confirm-overwrite" className="checkbox-row">
                  <input
                    id="att-confirm-overwrite"
                    type="checkbox"
                    checked={confirmOverwrite}
                    onChange={(e) => {
                      setConfirmOverwrite(e.target.checked);
                      setSubmitError('');
                    }}
                  />
                  <span>Timpa data absensi yang sudah tercatat</span>
                </label>
              </div>
            )}

            {submitError && (
              <div role="alert" className="modal-alert-error modal-alert-error--spaced">
                {submitError}
              </div>
            )}

            <div className="form-field">
              <label htmlFor="att-note">Catatan (Opsional)</label>
              <textarea
                id="att-note"
                placeholder="Tambahkan catatan kehadiran bila diperlukan..."
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          </>
        )}
      </form>
    </Modal>
  );
}
