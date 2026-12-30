import { useEffect, useMemo, useRef, useState } from 'react';
import Modal from '../../components/common/Modal.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import { formatFullDateId, getTodayIso, parseIsoDate } from '../../services/attendanceService.js';
import {
  fetchAttendanceRecordForDate,
  fetchEmployeeSelfOffRecords,
} from '../../services/supabaseRepository.js';
import { mapUserError } from '../../utils/errorMessages.js';

export function evaluateSelfOffDateState({
  dateIso,
  employee,
  attendanceRecords = [],
  remoteRecord = null,
  requests = [],
} = {}) {
  const dateObj = parseIsoDate(dateIso);
  if (!dateIso || Number.isNaN(dateObj.getTime())) {
    return { kind: 'invalid' };
  }

  const empId = employee?.id;
  const matchedRemote =
    remoteRecord &&
    (!empId || remoteRecord.employeeId === empId) &&
    remoteRecord.date === dateIso
      ? remoteRecord
      : null;

  const record =
    matchedRemote ||
    (attendanceRecords || []).find(
      (item) =>
        item &&
        (!empId || item.employeeId === empId) &&
        item.date === dateIso
    ) ||
    null;

  if (record) {
    if (record.status === 'OFF' && record.source === 'self-off') {
      return { kind: 'self_off', record };
    }
    if (record.status === 'OFF') {
      return { kind: 'manual_off', record };
    }
    return { kind: 'attendance_conflict', record };
  }

  const overlappingLeave = (requests || []).find(
    (req) =>
      req &&
      (!empId || req.employeeId === empId) &&
      req.status !== 'Ditolak' &&
      dateIso >= req.startDate &&
      dateIso <= req.endDate
  );

  if (overlappingLeave) {
    return { kind: 'leave_conflict', request: overlappingLeave };
  }

  if (Array.isArray(employee?.offWeekdays) && employee.offWeekdays.includes(dateObj.getDay())) {
    return { kind: 'routine_off' };
  }

  return { kind: 'available' };
}

function getDateStatePresentation(state) {
  switch (state.kind) {
    case 'self_off':
      return {
        badgeStatus: 'OFF',
        badgeText: 'OFF Mandiri',
        description:
          'Tanggal ini sudah ditandai OFF mandiri oleh Anda. Anda dapat membatalkannya kapan saja tanpa persetujuan.',
      };
    case 'manual_off':
      return {
        badgeStatus: 'OFF',
        badgeText: 'OFF (HR)',
        description:
          'Tanggal ini sudah dicatat OFF oleh Manajer/HR dan tidak dapat dibatalkan sendiri. Hubungi Manajer/HR bila perlu perubahan.',
      };
    case 'attendance_conflict':
      return {
        badgeStatus: state.record.status,
        badgeText: state.record.status,
        description: `Tanggal ini sudah memiliki catatan absensi (${state.record.status}). Hubungi Manajer/HR bila perlu perubahan.`,
      };
    case 'leave_conflict':
      return {
        badgeStatus: state.request.status,
        badgeText: `${state.request.type} (${state.request.status})`,
        description: `Terdapat pengajuan ${state.request.type} yang masih aktif pada tanggal ini. Selesaikan pengajuan tersebut terlebih dahulu.`,
      };
    case 'routine_off':
      return {
        badgeStatus: 'OFF',
        badgeText: 'Jadwal OFF Rutin',
        description:
          'Tanggal ini termasuk hari libur rutin Anda, tetapi Anda tetap bisa menandainya sebagai OFF mandiri bila diperlukan.',
      };
    case 'invalid':
      return {
        badgeStatus: 'not-yet',
        badgeText: 'Tanggal Tidak Valid',
        description: 'Pilih tanggal yang valid untuk melihat atau mengatur status OFF.',
      };
    default:
      return {
        badgeStatus: 'not-yet',
        badgeText: 'Belum Ada Catatan',
        description:
          'Tanggal ini tersedia untuk ditandai OFF (Libur) langsung tanpa persetujuan Manajer/HR.',
      };
  }
}

function sortRecordsDesc(records) {
  return [...(records || [])].sort((a, b) =>
    String(b?.date || '').localeCompare(String(a?.date || ''))
  );
}

export default function SelfOffModal({
  isOpen,
  onClose,
  employee,
  attendanceRecords = [],
  requests = [],
  onSetSelfOff,
  onCancelSelfOff,
}) {
  const [selectedDate, setSelectedDate] = useState(() => getTodayIso());
  const [remoteRecord, setRemoteRecord] = useState(null);
  const [checkingDate, setCheckingDate] = useState(false);
  const [checkError, setCheckError] = useState('');
  const [checkNonce, setCheckNonce] = useState(0);

  const [selfOffList, setSelfOffList] = useState(null);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [cancelingDate, setCancelingDate] = useState('');
  const [actionError, setActionError] = useState('');
  const submittingRef = useRef(false);

  const employeeId = employee?.id || '';

  const fallbackSelfOffList = useMemo(
    () =>
      sortRecordsDesc(
        (attendanceRecords || []).filter(
          (item) =>
            item &&
            item.employeeId === employeeId &&
            item.status === 'OFF' &&
            item.source === 'self-off'
        )
      ),
    [attendanceRecords, employeeId]
  );

  useEffect(() => {
    if (!isOpen || !employeeId) {
      setSelfOffList(null);
      setListLoading(false);
      setListError('');
      return undefined;
    }

    let active = true;
    setListLoading(true);
    setListError('');
    fetchEmployeeSelfOffRecords(employeeId)
      .then((rows) => {
        if (!active) return;
        setSelfOffList(sortRecordsDesc(rows));
      })
      .catch(() => {
        if (!active) return;
        setSelfOffList(null);
        setListError('Daftar lengkap OFF mandiri belum dapat dimuat; menampilkan data periode aktif.');
      })
      .finally(() => {
        if (active) setListLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, employeeId]);

  useEffect(() => {
    if (!isOpen || !employeeId || !selectedDate) {
      setRemoteRecord(null);
      setCheckingDate(false);
      setCheckError('');
      return undefined;
    }

    let active = true;
    setCheckingDate(true);
    setCheckError('');
    fetchAttendanceRecordForDate(employeeId, selectedDate)
      .then((record) => {
        if (!active) return;
        setRemoteRecord(record || null);
      })
      .catch(() => {
        if (!active) return;
        setRemoteRecord(null);
        setCheckError(
          'Status tanggal ini belum dapat diperiksa dari server. Periksa koneksi atau tekan "Coba Lagi".'
        );
      })
      .finally(() => {
        if (active) setCheckingDate(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, employeeId, selectedDate, checkNonce]);

  if (!employee) return null;

  const dateState = evaluateSelfOffDateState({
    dateIso: selectedDate,
    employee,
    attendanceRecords,
    remoteRecord,
    requests,
  });
  const presentation = getDateStatePresentation(dateState);

  const canMarkOff =
    !checkingDate &&
    !checkError &&
    (dateState.kind === 'available' || dateState.kind === 'routine_off');
  const canCancelSelected =
    !checkingDate && !checkError && dateState.kind === 'self_off';

  const displayedSelfOffList = selfOffList !== null ? selfOffList : fallbackSelfOffList;

  const handleMarkOff = async () => {
    if (submittingRef.current || submitting || !canMarkOff || !onSetSelfOff) return;
    submittingRef.current = true;
    setSubmitting(true);
    setActionError('');
    try {
      const saved = await onSetSelfOff(selectedDate);
      if (saved) {
        setRemoteRecord(saved);
        setSelfOffList((prev) => {
          const base = prev !== null ? prev : fallbackSelfOffList;
          const filtered = base.filter((item) => item.date !== saved.date && item.id !== saved.id);
          return sortRecordsDesc([saved, ...filtered]);
        });
      }
    } catch (err) {
      setActionError(mapUserError(err, 'Gagal menandai tanggal OFF. Silakan coba lagi.'));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleCancelDate = async (targetDate) => {
    if (submittingRef.current || submitting || !targetDate || !onCancelSelfOff) return;
    submittingRef.current = true;
    setSubmitting(true);
    setCancelingDate(targetDate);
    setActionError('');
    try {
      await onCancelSelfOff(targetDate);
      if (targetDate === selectedDate) {
        setRemoteRecord(null);
      }
      setSelfOffList((prev) => {
        const base = prev !== null ? prev : fallbackSelfOffList;
        return base.filter((item) => item.date !== targetDate);
      });
    } catch (err) {
      setActionError(mapUserError(err, 'Gagal membatalkan OFF. Silakan coba lagi.'));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
      setCancelingDate('');
    }
  };

  const isBusy = submitting || Boolean(cancelingDate);

  return (
    <Modal
      isOpen={isOpen}
      onClose={isBusy ? () => {} : onClose}
      title="Atur OFF (Libur)"
      subtitle="Pilih tanggal untuk menandai OFF langsung tanpa persetujuan HR. Anda juga dapat membatalkannya sendiri."
      footer={({ requestClose }) => (
        <>
          <button type="button" className="btn" onClick={requestClose} disabled={isBusy}>
            Tutup
          </button>
          {canCancelSelected ? (
            <button
              type="button"
              className={`btn btn-danger${cancelingDate === selectedDate ? ' btn--loading' : ''}`}
              onClick={() => handleCancelDate(selectedDate)}
              disabled={isBusy}
            >
              {cancelingDate === selectedDate ? 'Membatalkan...' : 'Batalkan OFF'}
            </button>
          ) : (
            <button
              type="button"
              className={`btn btn-primary${submitting && !cancelingDate ? ' btn--loading' : ''}`}
              onClick={handleMarkOff}
              disabled={isBusy || !canMarkOff}
            >
              {submitting && !cancelingDate
                ? 'Menyimpan...'
                : checkingDate
                  ? 'Memeriksa...'
                  : 'Tandai OFF'}
            </button>
          )}
        </>
      )}
    >
      <div className="modal-stack">
        <div className="modal-info-card modal-info-card--muted">
          <span className="modal-info-label">Karyawan</span>
          <span className="modal-info-value">{employee.name}</span>
          <span className="modal-info-meta">{employee.division || 'Umum'}</span>
        </div>

        <div className="form-field">
          <label htmlFor="self-off-date">Pilih Tanggal OFF *</label>
          <input
            id="self-off-date"
            type="date"
            value={selectedDate}
            disabled={isBusy}
            onChange={(e) => {
              setSelectedDate(e.target.value);
              setActionError('');
            }}
          />
        </div>

        <div className="modal-info-card modal-info-card--muted">
          <div className="self-off-section-head">
            <div>
              <span className="modal-info-label">Status Tanggal Dipilih</span>
              <div className="modal-info-value">
                {dateState.kind === 'invalid' ? '-' : formatFullDateId(selectedDate)}
              </div>
            </div>
            {checkingDate ? (
              <StatusBadge status="not-yet" text="Memeriksa..." />
            ) : (
              <StatusBadge status={presentation.badgeStatus} text={presentation.badgeText} />
            )}
          </div>
          {checkError ? (
            <div className="self-off-check-error" role="alert">
              <p className="modal-info-text">{checkError}</p>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setCheckNonce((n) => n + 1)}
                disabled={checkingDate}
              >
                Coba Lagi
              </button>
            </div>
          ) : (
            <p className="modal-info-text">{presentation.description}</p>
          )}
        </div>

        {actionError && (
          <div role="alert" className="modal-alert-error">
            {actionError}
          </div>
        )}

        <div className="self-off-section">
          <div className="self-off-section-head">
            <span className="modal-info-label">Daftar OFF Mandiri Anda</span>
            <span className="modal-info-meta">
              {listLoading ? 'Memuat...' : `${displayedSelfOffList.length} tanggal`}
            </span>
          </div>

          {listError && <p className="modal-info-meta">{listError}</p>}

          {displayedSelfOffList.length === 0 ? (
            <p className="modal-info-meta">
              {listLoading
                ? 'Memuat daftar OFF mandiri...'
                : 'Belum ada tanggal OFF mandiri yang tercatat.'}
            </p>
          ) : (
            <ul className="self-off-list">
              {displayedSelfOffList.map((item) => (
                <li key={item.id || item.date} className="self-off-item">
                  <div className="self-off-item-info">
                    <strong>{formatFullDateId(item.date)}</strong>
                    <StatusBadge status="OFF" text="OFF" />
                  </div>
                  <button
                    type="button"
                    className={`btn btn-sm btn-danger${cancelingDate === item.date ? ' btn--loading' : ''}`}
                    onClick={() => handleCancelDate(item.date)}
                    disabled={isBusy}
                  >
                    {cancelingDate === item.date ? 'Membatalkan...' : 'Batalkan'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}
