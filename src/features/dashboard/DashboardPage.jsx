import { useCallback, useEffect, useState } from 'react';
import {
  formatFullDateId,
  formatIsoDate,
  getEmployeeDayStatus,
  getRecapPeriodStartIso,
  getTodayIso,
  parseIsoDate,
} from '../../services/attendanceService.js';
import {
  CalendarIcon,
  CheckCircleIcon,
  ClockIcon,
  EmployeesIcon,
  PlusIcon,
} from '../../components/common/Icons.jsx';
import AttendanceMatrix from './AttendanceMatrix.jsx';
import AttendanceRecordModal from './AttendanceRecordModal.jsx';

export default function DashboardPage({
  employees,
  attendanceRecords,
  requests,
  pendingCount = null,
  offices = [],
  officeShifts = [],
  hasDataError = false,
  onSaveAttendance,
  onDeleteAttendance,
  onEnsurePeriodLoaded,
}) {
  const todayIso = getTodayIso();
  const [periodStartDate, setPeriodStartDate] = useState(() =>
    getRecapPeriodStartIso(todayIso)
  );
  const [isAttendanceModalOpen, setIsAttendanceModalOpen] = useState(false);
  const [recordModalPrefill, setRecordModalPrefill] = useState({
    employeeId: '',
    date: '',
    status: 'Hadir',
  });
  const [periodError, setPeriodError] = useState('');
  const [isPeriodLoading, setIsPeriodLoading] = useState(false);

  const loadPeriod = useCallback(async () => {
    if (!onEnsurePeriodLoaded) return;
    setIsPeriodLoading(true);
    try {
      await onEnsurePeriodLoaded(periodStartDate);
      setPeriodError('');
    } catch {
      setPeriodError('Periode absensi belum dapat dimuat. Periksa koneksi lalu coba lagi.');
    } finally {
      setIsPeriodLoading(false);
    }
  }, [periodStartDate, onEnsurePeriodLoaded]);

  useEffect(() => {
    loadPeriod();
  }, [loadPeriod]);

  const handleShiftPeriod = (deltaMonths) => {
    const current = parseIsoDate(periodStartDate);
    setPeriodStartDate(
      formatIsoDate(new Date(current.getFullYear(), current.getMonth() + deltaMonths, 28))
    );
  };

  const handleResetPeriod = () => {
    setPeriodStartDate(getRecapPeriodStartIso(todayIso));
  };

  const stats = employees.reduce(
    (acc, emp) => {
      const status = getEmployeeDayStatus(
        emp,
        todayIso,
        requests,
        attendanceRecords,
        undefined,
        todayIso
      );
      if (status.code === 'present' || status.code === 'late') acc.present += 1;
      if (status.code === 'not-yet') acc.notYet += 1;
      if (status.code === 'leave' || status.code === 'sick') acc.onLeave += 1;
      return acc;
    },
    { present: 0, notYet: 0, onLeave: 0 }
  );

  const pendingRequestsCount = Number.isFinite(pendingCount)
    ? pendingCount
    : requests.filter((r) => r.status === 'Menunggu').length;

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Dashboard Absensi</h1>
          <p className="tabular-nums">
            {formatFullDateId(todayIso)} · Ringkasan kehadiran tim hari ini
          </p>
        </div>
        <div className="page-header-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setRecordModalPrefill({ employeeId: '', date: '', status: 'Hadir' });
              setIsAttendanceModalOpen(true);
            }}
          >
            <PlusIcon />
            <span>Catat Absensi</span>
          </button>
        </div>
      </div>

      <section className="kpi-grid" aria-label="Ringkasan hari ini">
        <article className="kpi-card">
          <div>
            <div className="kpi-label">Sudah Absen</div>
            <div className="kpi-value">
              {stats.present} <span className="kpi-fraction">/ {employees.length}</span>
            </div>
            <div className="kpi-note">Tercatat hadir hari ini</div>
          </div>
          <div className="kpi-icon" aria-hidden="true">
            <CheckCircleIcon />
          </div>
        </article>

        <article className="kpi-card">
          <div>
            <div className="kpi-label">Belum Absen</div>
            <div className="kpi-value">
              {stats.notYet} <span className="kpi-fraction">/ {employees.length}</span>
            </div>
            <div className="kpi-note">Belum tercatat hari ini</div>
          </div>
          <div className="kpi-icon" aria-hidden="true">
            <ClockIcon />
          </div>
        </article>

        <article className="kpi-card">
          <div>
            <div className="kpi-label">Cuti / Sakit Hari Ini</div>
            <div className="kpi-value">{stats.onLeave}</div>
            <div className="kpi-note">Status disetujui atau dicatat</div>
          </div>
          <div className="kpi-icon" aria-hidden="true">
            <CalendarIcon />
          </div>
        </article>

        <article className="kpi-card">
          <div>
            <div className="kpi-label">Menunggu Persetujuan</div>
            <div className="kpi-value">{pendingRequestsCount}</div>
            <div className="kpi-note">Seluruh antrean persetujuan HR</div>
          </div>
          <div className="kpi-icon" aria-hidden="true">
            <EmployeesIcon />
          </div>
        </article>
      </section>

      {isPeriodLoading && (
        <p className="absen-skeleton-caption" role="status" aria-live="polite">
          Memuat periode absensi...
        </p>
      )}

      {periodError && (
        <div className="field-error" role="alert" style={{ marginBottom: '12px' }}>
          {periodError}{' '}
          <button type="button" className="btn btn-sm" onClick={loadPeriod}>
            Coba Lagi
          </button>
        </div>
      )}

      <AttendanceMatrix
        employees={employees}
        attendanceRecords={attendanceRecords}
        requests={requests}
        hasDataError={hasDataError}
        todayIso={todayIso}
        periodStartDate={periodStartDate}
        onShiftPeriod={handleShiftPeriod}
        onResetPeriod={handleResetPeriod}
        showAnomalyIndicators
        canEditCells
        onQuickUpdateAttendance={onSaveAttendance}
        onQuickDeleteAttendance={onDeleteAttendance}
        onRequestManualRecord={(employeeId, date, status) => {
          setRecordModalPrefill({ employeeId, date, status: status || 'Hadir' });
          setIsAttendanceModalOpen(true);
        }}
      />

      {isAttendanceModalOpen && (
        <AttendanceRecordModal
          isOpen={isAttendanceModalOpen}
          onClose={() => setIsAttendanceModalOpen(false)}
          employees={employees}
          attendanceRecords={attendanceRecords}
          offices={offices}
          officeShifts={officeShifts}
          defaultEmployeeId={recordModalPrefill.employeeId}
          defaultDate={recordModalPrefill.date || null}
          defaultStatus={recordModalPrefill.status}
          onSaveAttendance={async (record) => {
            await onSaveAttendance(record);
            setIsAttendanceModalOpen(false);
          }}
        />
      )}
    </>
  );
}
