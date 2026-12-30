import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  formatFullDateId,
  formatIsoDate,
  getEmployeeDayStatus,
  getPeriodSummary,
  getRecapPeriodStartIso,
  getTodayIso,
  parseIsoDate,
} from '../../services/attendanceService.js';
import {
  CalendarIcon,
  CheckCircleIcon,
  ClockIcon,
  EmployeesIcon,
  MapPinIcon,
  PlusIcon,
} from '../../components/common/Icons.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import LeaveRequestModal from '../employees/LeaveRequestModal.jsx';
import AttendanceMatrix from './AttendanceMatrix.jsx';
import EmployeeActivity from './EmployeeActivity.jsx';
import FutureEvents from './FutureEvents.jsx';
import SelfOffModal from './SelfOffModal.jsx';

export default function EmployeeDashboardPage({
  currentEmployee,
  employees,
  attendanceRecords,
  requests,
  hasDataError = false,
  onSubmitRequest,
  onSetSelfOff,
  onCancelSelfOff,
  onEnsurePeriodLoaded,
}) {
  const todayIso = getTodayIso();
  const [periodStartDate, setPeriodStartDate] = useState(() =>
    getRecapPeriodStartIso(todayIso)
  );
  const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false);
  const [isSelfOffModalOpen, setIsSelfOffModalOpen] = useState(false);
  const [periodError, setPeriodError] = useState('');
  const [isPeriodLoading, setIsPeriodLoading] = useState(false);
  const periodRequestIdRef = useRef(0);

  const loadPeriod = useCallback(async () => {
    if (!onEnsurePeriodLoaded) return;
    const requestId = periodRequestIdRef.current + 1;
    periodRequestIdRef.current = requestId;
    setIsPeriodLoading(true);
    try {
      await onEnsurePeriodLoaded(periodStartDate);
      if (requestId === periodRequestIdRef.current) setPeriodError('');
    } catch {
      if (requestId === periodRequestIdRef.current) {
        setPeriodError('Periode absensi belum dapat dimuat. Periksa koneksi lalu coba lagi.');
      }
    } finally {
      if (requestId === periodRequestIdRef.current) setIsPeriodLoading(false);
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

  const myRequests = useMemo(
    () =>
      currentEmployee
        ? requests.filter((req) => req.employeeId === currentEmployee.id)
        : [],
    [requests, currentEmployee]
  );
  const myAttendanceRecords = useMemo(
    () =>
      currentEmployee
        ? attendanceRecords.filter((rec) => rec.employeeId === currentEmployee.id)
        : [],
    [attendanceRecords, currentEmployee]
  );

  const myTodayStatus = currentEmployee
    ? getEmployeeDayStatus(
        currentEmployee,
        todayIso,
        requests,
        attendanceRecords,
        undefined,
        todayIso
      )
    : { code: 'not-yet', label: 'Belum' };

  const periodSummary = useMemo(
    () =>
      currentEmployee
        ? getPeriodSummary(currentEmployee, periodStartDate, requests, attendanceRecords, todayIso)
        : null,
    [currentEmployee, periodStartDate, requests, attendanceRecords, todayIso]
  );

  const myRemainingLeave = currentEmployee
    ? Math.max(0, (Number(currentEmployee.leaveQuota) || 0) - (Number(currentEmployee.usedLeave) || 0))
    : 0;
  const myPendingRequests = myRequests.filter((req) => req.status === 'Menunggu').length;

  if (!currentEmployee) {
    return (
      <>
        <div className="page-header">
          <div>
            <h1>Dashboard Absensi</h1>
            <p>{formatFullDateId(todayIso)}</p>
          </div>
        </div>
        <div className="panel">
          <div className="empty-state">
            Akun Anda belum terhubung ke data karyawan. Hubungi Manajer/HR untuk menghubungkan
            profil sebelum menggunakan dashboard.
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Dashboard Absensi</h1>
          <p>
            {formatFullDateId(todayIso)} · Ringkasan absensi saya
          </p>
        </div>
        <div className="page-header-actions">
          {currentEmployee.officeId && (
            <a
              className="btn"
              href={`/absen?office=${encodeURIComponent(currentEmployee.officeId)}`}
            >
              <MapPinIcon />
              <span>Buka Absensi QR</span>
            </a>
          )}
          <button
            type="button"
            className="btn"
            onClick={() => setIsSelfOffModalOpen(true)}
          >
            <CalendarIcon />
            <span>Atur OFF (Libur)</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setIsLeaveModalOpen(true)}
          >
            <PlusIcon />
            <span>Ajukan Cuti / Izin</span>
          </button>
        </div>
      </div>

      <section className="kpi-grid" aria-label="Ringkasan absensi saya">
        <article className="kpi-card">
          <div>
            <div className="kpi-label">Status Hari Ini</div>
            <div className="kpi-value kpi-value--status">
              <StatusBadge status={myTodayStatus.code} text={myTodayStatus.label} />
            </div>
            <div className="kpi-note">Check-in &amp; check-out via scan QR kantor</div>
          </div>
          <div className="kpi-icon" aria-hidden="true">
            <CheckCircleIcon />
          </div>
        </article>

        <article className="kpi-card">
          <div>
            <div className="kpi-label">Hadir Periode Ini</div>
            <div className="kpi-value">
              {periodSummary?.presentDays ?? 0} <span className="kpi-unit">hari</span>
            </div>
            <div className="kpi-note">Termasuk status Terlambat</div>
          </div>
          <div className="kpi-icon" aria-hidden="true">
            <CalendarIcon />
          </div>
        </article>

        <article className="kpi-card">
          <div>
            <div className="kpi-label">Sisa Cuti Saya</div>
            <div className="kpi-value">
              {myRemainingLeave} <span className="kpi-unit">hari</span>
            </div>
            <div className="kpi-note">Kuota {Number(currentEmployee.leaveQuota) || 0} hari</div>
          </div>
          <div className="kpi-icon" aria-hidden="true">
            <ClockIcon />
          </div>
        </article>

        <article className="kpi-card">
          <div>
            <div className="kpi-label">Pengajuan Menunggu</div>
            <div className="kpi-value">
              {myPendingRequests} <span className="kpi-unit">pengajuan</span>
            </div>
            <div className="kpi-note">Cuti &amp; izin menunggu persetujuan HR</div>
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
      />

      <div className="dashboard-columns">
        <FutureEvents requests={myRequests} />
        <EmployeeActivity attendanceRecords={myAttendanceRecords} />
      </div>

      {isLeaveModalOpen && currentEmployee && (
        <LeaveRequestModal
          key={currentEmployee.id}
          isOpen={isLeaveModalOpen}
          onClose={() => setIsLeaveModalOpen(false)}
          employees={[currentEmployee]}
          defaultEmployeeId={currentEmployee.id}
          onSubmitRequest={async (payload) => {
            await onSubmitRequest(payload);
            setIsLeaveModalOpen(false);
          }}
        />
      )}

      {isSelfOffModalOpen && currentEmployee && (
        <SelfOffModal
          key={`self-off-${currentEmployee.id}`}
          isOpen={isSelfOffModalOpen}
          onClose={() => setIsSelfOffModalOpen(false)}
          employee={currentEmployee}
          attendanceRecords={myAttendanceRecords}
          requests={myRequests}
          onSetSelfOff={onSetSelfOff}
          onCancelSelfOff={onCancelSelfOff}
        />
      )}
    </>
  );
}
