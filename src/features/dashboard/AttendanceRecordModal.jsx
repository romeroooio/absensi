import { useEffect, useMemo, useRef, useState } from 'react';
import Modal from '../../components/common/Modal.jsx';
import { getTodayIso, getWitaParts } from '../../services/attendanceService.js';
import { mapUserError } from '../../utils/errorMessages.js';
import { OFFICE_LIST, getShiftsForOffice } from '../absen/shiftConfig.js';

const STATUS_OPTIONS = ['Hadir', 'Terlambat', 'OFF', 'Izin', 'Sakit', 'Cuti', 'Tidak Hadir'];

export function isWorkingPresenceStatus(status) {
  return status === 'Hadir' || status === 'Terlambat';
}

export function resolveManualOfficeId({ offices = [], existingRecord = null, employee = null } = {}) {
  const sourceOffices = offices.length > 0 ? offices : OFFICE_LIST;
  const validOfficeIds = sourceOffices.map((office) => office?.id).filter(Boolean);
  const candidates = [existingRecord?.officeId, employee?.officeId, offices[0]?.id];
  return candidates.find((id) => id && validOfficeIds.includes(id)) || validOfficeIds[0] || '';
}

export function resolveManualShiftId({ officeShifts = [], officeId = '', existingRecord = null } = {}) {
  const shifts = getShiftsForOffice(officeId, officeShifts);
  const existingShiftId = existingRecord?.shiftId || null;
  if (
    existingShiftId &&
    shifts.some((shift) => shift.id === existingShiftId || shift.code === existingShiftId)
  ) {
    return existingShiftId;
  }
  return shifts[0]?.id || shifts[0]?.code || '';
}

export function buildManualAttendancePayload({
  employeeId,
  employeeName,
  date,
  time,
  status,
  note,
  existingRecord = null,
  offices = [],
  officeShifts = [],
  officeId = '',
  shiftId = '',
  checkOutTime = '',
} = {}) {
  const base = {
    id: `att-${employeeId}-${date}`,
    employeeId,
    employeeName: employeeName || '',
    date,
    status,
    note: String(note || '').trim(),
    source: 'manual',
  };
  if (!isWorkingPresenceStatus(status)) {
    return { ...base, time: '', checkOutTime: null, officeId: null, office: '', shiftId: null, shiftLabel: '' };
  }
  const office = (offices || []).find((item) => item.id === officeId);
  const shift = getShiftsForOffice(officeId, officeShifts).find(
    (item) => item.id === shiftId || item.code === shiftId
  );
  return {
    ...base,
    time: time || '',
    checkOutTime: checkOutTime ? checkOutTime : null,
    officeId: officeId || null,
    office: office?.name || OFFICE_LIST.find((item) => item.id === officeId)?.name || existingRecord?.office || '',
    shiftId: shift?.code || shift?.id || shiftId || null,
    shiftLabel: shift?.label || existingRecord?.shiftLabel || '',
  };
}

function getCurrentTimeHHMM() {
  const { hour, minute } = getWitaParts(new Date());
  const h = String(hour).padStart(2, '0');
  const m = String(minute).padStart(2, '0');
  return `${h}:${m}`;
}

function getDefaultManualTime(dateIso) {
  return dateIso === getTodayIso() ? getCurrentTimeHHMM() : '08:00';
}

export default function AttendanceRecordModal({
  isOpen,
  onClose,
  employees,
  attendanceRecords = [],
  offices = [],
  officeShifts = [],
  defaultEmployeeId = '',
  defaultDate = null,
  defaultStatus = 'Hadir',
  onSaveAttendance,
}) {
  const initialEmployeeId = defaultEmployeeId || employees[0]?.id || '';
  const initialDate = defaultDate || getTodayIso();
  const initialEmployee = employees.find((emp) => emp.id === initialEmployeeId) || null;
  const initialExistingRecord =
    (attendanceRecords || []).find(
      (item) => item.employeeId === initialEmployeeId && item.date === initialDate
    ) || null;
  const initialOfficeId = resolveManualOfficeId({
    offices,
    existingRecord: initialExistingRecord,
    employee: initialEmployee,
  });
  const initialShiftId = resolveManualShiftId({
    officeShifts,
    officeId: initialOfficeId,
    existingRecord: initialExistingRecord,
  });
  const initialCheckOutTime = initialExistingRecord?.checkOutTime || '';
  const initialTime =
    initialExistingRecord?.checkInTime ||
    initialExistingRecord?.time ||
    getDefaultManualTime(initialDate);
  const initialStatus =
    initialExistingRecord?.status && STATUS_OPTIONS.includes(initialExistingRecord.status)
      ? initialExistingRecord.status
      : defaultStatus;
  const initialNote = initialExistingRecord?.note || '';

  const [employeeId, setEmployeeId] = useState(initialEmployeeId);
  const [date, setDate] = useState(initialDate);
  const [time, setTime] = useState(initialTime);
  const [status, setStatus] = useState(initialStatus);
  const [officeId, setOfficeId] = useState(initialOfficeId);
  const [shiftId, setShiftId] = useState(initialShiftId);
  const [checkOutTime, setCheckOutTime] = useState(initialCheckOutTime);
  const [note, setNote] = useState(initialNote);
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const baselineRef = useRef({
    employeeId: initialEmployeeId,
    date: initialDate,
    time: initialTime,
    status: initialStatus,
    officeId: initialOfficeId,
    shiftId: initialShiftId,
    checkOutTime: initialCheckOutTime,
    note: initialNote.trim(),
    confirmOverwrite: false,
  });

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

  const availableShifts = useMemo(
    () => getShiftsForOffice(officeId, officeShifts),
    [officeId, officeShifts]
  );

  const applyManualDefaults = (nextEmployeeId, nextDate) => {
    const rec =
      (attendanceRecords || []).find(
        (item) => item.employeeId === nextEmployeeId && item.date === nextDate
      ) || null;
    const emp = employees.find((item) => item.id === nextEmployeeId) || null;
    const resolvedOfficeId = resolveManualOfficeId({ offices, existingRecord: rec, employee: emp });
    const nextShiftId = resolveManualShiftId({
      officeShifts,
      officeId: resolvedOfficeId,
      existingRecord: rec,
    });
    const nextCheckOutTime = rec?.checkOutTime || '';
    const nextTime = rec?.checkInTime || rec?.time || getDefaultManualTime(nextDate);
    const nextStatus =
      rec?.status && STATUS_OPTIONS.includes(rec.status) ? rec.status : defaultStatus;
    const nextNote = rec?.note || '';
    setOfficeId(resolvedOfficeId);
    setShiftId(nextShiftId);
    setCheckOutTime(nextCheckOutTime);
    setTime(nextTime);
    setStatus(nextStatus);
    setNote(nextNote);
    setConfirmOverwrite(false);
    setSubmitError('');
    setErrors({});
    baselineRef.current = {
      employeeId: nextEmployeeId,
      date: nextDate,
      time: nextTime,
      status: nextStatus,
      officeId: resolvedOfficeId,
      shiftId: nextShiftId,
      checkOutTime: nextCheckOutTime,
      note: nextNote.trim(),
      confirmOverwrite: false,
    };
  };

  const handleEmployeeChange = (event) => {
    const value = event.target.value;
    setEmployeeId(value);
    applyManualDefaults(value, date);
  };

  const handleDateChange = (event) => {
    const value = event.target.value;
    setDate(value);
    applyManualDefaults(employeeId, value);
  };

  const handleOfficeChange = (event) => {
    const value = event.target.value;
    setOfficeId(value);
    setShiftId((prev) => {
      const shifts = getShiftsForOffice(value, officeShifts);
      return shifts.some((shift) => shift.id === prev || shift.code === prev)
        ? prev
        : shifts[0]?.id || shifts[0]?.code || '';
    });
    setErrors((prev) => ({ ...prev, officeId: undefined, shiftId: undefined }));
  };

  const validate = () => {
    const nextErrors = {};
    if (!employeeId) nextErrors.employeeId = 'Pilih karyawan terlebih dahulu.';
    if (!date) nextErrors.date = 'Tanggal absensi wajib diisi.';
    if (!status) nextErrors.status = 'Status absensi wajib dipilih.';
    if (requiresTime && !time) {
      nextErrors.time = 'Waktu absensi wajib diisi untuk status Hadir atau Terlambat.';
    }
    if (requiresTime) {
      if (!officeId) nextErrors.officeId = 'Pilih kantor terlebih dahulu.';
      if (!shiftId) nextErrors.shiftId = 'Pilih shift terlebih dahulu.';
      if (checkOutTime) {
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(checkOutTime)) {
          nextErrors.checkOutTime = 'Format jam keluar tidak valid (HH:MM).';
        } else if (time && checkOutTime < time) {
          nextErrors.checkOutTime = 'Jam keluar tidak boleh lebih awal dari jam masuk.';
        }
      }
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
      await onSaveAttendance(
        buildManualAttendancePayload({
          employeeId,
          employeeName: selectedEmp?.name || '',
          date,
          time,
          status,
          note: note.trim(),
          existingRecord,
          offices,
          officeShifts,
          officeId,
          shiftId,
          checkOutTime,
        })
      );
    } catch (err) {
      setSubmitError(mapUserError(err, 'Gagal menyimpan absensi. Coba lagi.'));
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const baseline = baselineRef.current;
  const hasUnsavedChanges =
    !isSubmitting &&
    (employeeId !== baseline.employeeId ||
      date !== baseline.date ||
      time !== baseline.time ||
      status !== baseline.status ||
      officeId !== baseline.officeId ||
      shiftId !== baseline.shiftId ||
      checkOutTime !== baseline.checkOutTime ||
      note.trim() !== baseline.note ||
      confirmOverwrite !== baseline.confirmOverwrite);

  return (
    <Modal
      isOpen={isOpen}
      onClose={isSubmitting ? () => {} : onClose}
      hasUnsavedChanges={hasUnsavedChanges}
      title="Catat Absensi"
      subtitle="Pilih karyawan, tanggal, waktu, dan status absensi untuk disimpan."
      footer={({ requestClose }) => (
        <>
          <button type="button" className="btn" onClick={requestClose} disabled={isSubmitting}>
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
      )}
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
                onChange={handleEmployeeChange}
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
                  onChange={handleDateChange}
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

            {requiresTime && (
              <>
                <div className="form-row-2">
                  <div className="form-field">
                    <label htmlFor="att-office">Kantor *</label>
                    <select id="att-office" value={officeId} onChange={handleOfficeChange}>
                      <option value="" disabled>
                        Pilih kantor
                      </option>
                      {(offices.length > 0 ? offices : OFFICE_LIST).map((office) => (
                        <option key={office.id} value={office.id}>
                          {office.name}
                        </option>
                      ))}
                    </select>
                    {errors.officeId && <div className="field-error">{errors.officeId}</div>}
                  </div>

                  <div className="form-field">
                    <label htmlFor="att-shift">Shift *</label>
                    <select
                      id="att-shift"
                      value={shiftId}
                      onChange={(e) => {
                        setShiftId(e.target.value);
                        setErrors((prev) => ({ ...prev, shiftId: undefined }));
                      }}
                    >
                      <option value="" disabled>
                        Pilih shift
                      </option>
                      {availableShifts.map((shift) => (
                        <option key={shift.id || shift.code} value={shift.id || shift.code}>
                          {shift.label}
                        </option>
                      ))}
                    </select>
                    {errors.shiftId && <div className="field-error">{errors.shiftId}</div>}
                  </div>
                </div>

                <div className="form-field">
                  <label htmlFor="att-checkout-time">Jam Keluar (opsional)</label>
                  <input
                    id="att-checkout-time"
                    type="time"
                    value={checkOutTime}
                    onChange={(e) => {
                      setCheckOutTime(e.target.value);
                      setErrors((prev) => ({ ...prev, checkOutTime: undefined }));
                    }}
                  />
                  {checkOutTime && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        setCheckOutTime('');
                        setErrors((prev) => ({ ...prev, checkOutTime: undefined }));
                      }}
                    >
                      Hapus jam keluar
                    </button>
                  )}
                  {errors.checkOutTime && (
                    <div className="field-error">{errors.checkOutTime}</div>
                  )}
                </div>
              </>
            )}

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
