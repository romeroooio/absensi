import { useRef, useState } from 'react';
import Modal from '../../components/common/Modal.jsx';
import { getTodayIso } from '../../services/attendanceService.js';
import { mapUserError } from '../../utils/errorMessages.js';

export default function LeaveRequestModal({
  isOpen,
  onClose,
  employees,
  defaultEmployeeId,
  onSubmitRequest,
}) {
  const initialEmployee =
    employees.find((emp) => emp.id === defaultEmployeeId) || employees[0];
  const [initialTodayIso] = useState(() => getTodayIso());

  const [employeeId, setEmployeeId] = useState(initialEmployee?.id || '');
  const [employeeName, setEmployeeName] = useState(initialEmployee?.name || '');
  const [division, setDivision] = useState(initialEmployee?.division || '');
  const [type, setType] = useState('Cuti');
  const [startDate, setStartDate] = useState(initialTodayIso);
  const [endDate, setEndDate] = useState(initialTodayIso);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const handleEmployeeChange = (nextId) => {
    setEmployeeId(nextId);
    const found = employees.find((emp) => emp.id === nextId);
    if (found) {
      setEmployeeName(found.name);
      setDivision(found.division);
    }
    setErrors((prev) => ({ ...prev, employeeId: undefined, employeeName: undefined }));
  };

  const validate = () => {
    const nextErrors = {};
    if (!employeeId) nextErrors.employeeId = 'Pilih karyawan terlebih dahulu.';
    if (!employeeName.trim()) nextErrors.employeeName = 'Nama karyawan wajib diisi.';
    if (!type) nextErrors.type = 'Pilih jenis pengajuan.';
    if (!startDate) nextErrors.startDate = 'Tanggal mulai wajib diisi.';
    if (!endDate) nextErrors.endDate = 'Tanggal selesai wajib diisi.';
    if (startDate && endDate && endDate < startDate) {
      nextErrors.endDate = 'Tanggal selesai tidak boleh sebelum tanggal mulai.';
    }
    if (!reason.trim() || reason.trim().length < 5) {
      nextErrors.reason = 'Masukkan keterangan minimal 5 karakter.';
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submittingRef.current || isSubmitting || !validate()) return;

    submittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError('');
    try {
      await onSubmitRequest({
        employeeId,
        employeeName: employeeName.trim(),
        division: division.trim() || 'Umum',
        type,
        startDate,
        endDate,
        reason: reason.trim(),
      });
    } catch (err) {
      setSubmitError(mapUserError(err, 'Gagal mengirim pengajuan. Coba lagi.'));
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const hasUnsavedChanges =
    !isSubmitting &&
    (reason.trim() !== '' ||
      type !== 'Cuti' ||
      startDate !== initialTodayIso ||
      endDate !== initialTodayIso);

  return (
    <Modal
      isOpen={isOpen}
      onClose={isSubmitting ? () => {} : onClose}
      hasUnsavedChanges={hasUnsavedChanges}
      title="Ajukan Cuti / Izin Sakit"
      subtitle="Data diri terisi otomatis jika tersedia dari profil. Periksa sebelum mengirim."
      footer={({ requestClose }) => (
        <>
          <button type="button" className="btn" onClick={requestClose} disabled={isSubmitting}>
            Batal
          </button>
          <button
            type="submit"
            form="leave-request-form"
            className={`btn btn-primary${isSubmitting ? ' btn--loading' : ''}`}
            disabled={employees.length === 0 || isSubmitting}
          >
            {isSubmitting ? 'Mengirim...' : 'Kirim Pengajuan'}
          </button>
        </>
      )}
    >
      <form id="leave-request-form" onSubmit={handleSubmit} noValidate>
        {employees.length === 0 ? (
          <div className="empty-state modal-empty-state">
            Belum ada karyawan. Tambahkan karyawan terlebih dahulu sebelum mengajukan cuti atau izin
            sakit.
          </div>
        ) : (
          <>
            {employees.length === 1 ? (
              <div className="modal-info-card modal-info-card--muted modal-info-card--spaced">
                <span className="modal-info-label">Karyawan *</span>
                <span className="modal-info-value">{employeeName}</span>
                <span className="modal-info-meta">{division || 'Umum'}</span>
              </div>
            ) : (
              <>
                <div className="form-field">
                  <label htmlFor="req-employee-select">Karyawan *</label>
                  <select
                    id="req-employee-select"
                    value={employeeId}
                    onChange={(e) => handleEmployeeChange(e.target.value)}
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
                    <label htmlFor="req-employee-name">Nama Lengkap *</label>
                    <input
                      id="req-employee-name"
                      type="text"
                      value={employeeName}
                      onChange={(e) => {
                        setEmployeeName(e.target.value);
                        setErrors((prev) => ({ ...prev, employeeName: undefined }));
                      }}
                    />
                    {errors.employeeName && (
                      <div className="field-error">{errors.employeeName}</div>
                    )}
                  </div>

                  <div className="form-field">
                    <label htmlFor="req-division">Divisi</label>
                    <input
                      id="req-division"
                      type="text"
                      value={division}
                      onChange={(e) => setDivision(e.target.value)}
                    />
                  </div>
                </div>
              </>
            )}

            <div className="form-field">
              <label htmlFor="req-type">Jenis Pengajuan *</label>
              <select
                id="req-type"
                value={type}
                onChange={(e) => {
                  setType(e.target.value);
                  setErrors((prev) => ({ ...prev, type: undefined }));
                }}
              >
                <option value="Cuti">Cuti</option>
                <option value="Izin Sakit">Izin Sakit</option>
              </select>
              {errors.type && <div className="field-error">{errors.type}</div>}
            </div>

            <div className="form-row-2">
              <div className="form-field">
                <label htmlFor="req-start-date">Tanggal Mulai *</label>
                <input
                  id="req-start-date"
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    setErrors((prev) => ({ ...prev, startDate: undefined, endDate: undefined }));
                  }}
                />
                {errors.startDate && <div className="field-error">{errors.startDate}</div>}
              </div>

              <div className="form-field">
                <label htmlFor="req-end-date">Tanggal Selesai *</label>
                <input
                  id="req-end-date"
                  type="date"
                  value={endDate}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    setErrors((prev) => ({ ...prev, endDate: undefined }));
                  }}
                />
                {errors.endDate && <div className="field-error">{errors.endDate}</div>}
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="req-reason">Keterangan *</label>
              <textarea
                id="req-reason"
                placeholder="Tuliskan alasan atau catatan pengajuan..."
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  setErrors((prev) => ({ ...prev, reason: undefined }));
                }}
              />
              {errors.reason && <div className="field-error">{errors.reason}</div>}
            </div>

            {submitError && (
              <div role="alert" className="modal-alert-error modal-alert-error--spaced">
                {submitError}
              </div>
            )}
          </>
        )}
      </form>
    </Modal>
  );
}
