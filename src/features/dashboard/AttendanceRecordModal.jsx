import { useState } from 'react';
import Modal from '../../components/common/Modal.jsx';
import { getTodayIso, getWitaParts } from '../../services/attendanceService.js';

const STATUS_OPTIONS = ['Hadir', 'Terlambat', 'Izin', 'Sakit', 'Cuti', 'Tidak Hadir'];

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
  const [isSubmitting, setIsSubmitting] = useState(false);

  const requiresTime = status === 'Hadir' || status === 'Terlambat';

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
    if (isSubmitting || !validate()) return;

    const selectedEmp = employees.find((emp) => emp.id === employeeId);
    setIsSubmitting(true);
    try {
      await onSaveAttendance({
        id: `att-${employeeId}-${date}`,
        employeeId,
        employeeName: selectedEmp?.name || '',
        date,
        time: time || '',
        status,
        note: note.trim(),
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={isSubmitting ? () => {} : onClose}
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
            disabled={employees.length === 0 || isSubmitting}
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

              <div className="form-field">
                <label htmlFor="att-time">Waktu {requiresTime ? '*' : '(Opsional)'}</label>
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
