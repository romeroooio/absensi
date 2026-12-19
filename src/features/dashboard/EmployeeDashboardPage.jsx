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
import StatusBadge from '../../components/common/StatusBadge.jsx';
import LeaveRequestModal from '../employees/LeaveRequestModal.jsx';
import AttendanceMatrix from './AttendanceMatrix.jsx';
import EmployeeActivity from './EmployeeActivity.jsx';
import FutureEvents from './FutureEvents.jsx';

export default function EmployeeDashboardPage({
  currentEmployee,
  employees,
  attendanceRecords,
  requests,
  hasDataError = false,
  onSubmitRequest,
  onEnsurePeriodLoaded,
}) {
  const todayIso = getTodayIso();
  const [periodStartDate, setPeriodStartDate] = useState(() =>
    getRecapPeriodStartIso(todayIso)
  );
  const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false);
  const [periodError, setPeriodError] = useState('');

  const loadPeriod = useCallback(async () => {
    if (!onEnsurePeriodLoaded) return;
    try {
      await onEnsurePeriodLoaded(periodStartDate);
      setPeriodError('');
    } catch {
      setPeriodError('Periode absensi belum dapat dimuat. Periksa koneksi lalu coba lagi.');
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

  const myRequests = currentEmployee
    ? requests.filter((req) => req.employeeId === currentEmployee.id)
    : [];
  const myAttendanceRecords = currentEmployee
    ? attendanceRecords.filter((rec) => rec.employeeId === currentEmployee.id)
    : [];

  const myTodayStatus = currentEmployee
    ? getEmployeeDayStatus(
        currentEmployee,
        todayIso,
        requests,
        attendanceRecords,
        undefined,
        todayIso
      )
    : { label: 'Belum' };

  const myPresentCount =
    currentEmployee && (myTodayStatus.code === 'present' || myTodayStatus.code === 'late')
      ? 1
      : 0;
  const myNotYetCount = currentEmployee && myTodayStatus.code === 'not-yet' ? 1 : 0;

  const myRemainingLeave = currentEmployee
    ? Math.max(0, (Number(currentEmployee.leaveQuota) || 0) - (Number(currentEmployee.usedLeave) || 0))
    : 0;

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Dashboard Absensi</h1>
          <p>
            {formatFullDateId(todayIso)} · Status absensi saya hari ini
          </p>
        </div>
        <div className="page-header-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setIsLeaveModalOpen(true)}
            disabled={!currentEmployee}
          >
            <PlusIcon />
            <span>Ajukan Cuti</span>
          </button>
        </div>
      </div>

      <section className="kpi-grid" aria-label="Ringkasan hari ini">
        <article className="kpi-card">
          <div>
            <div className="kpi-label">Sudah Absen</div>
            <div className="kpi-value">
              {myPresentCount}{' '}
              <span style={{ fontSize: '15px', color: 'var(--text-muted)' }}>
                / {employees.length}
              </span>
            </div>
            <div className="kpi-note">Status saya hari ini</div>
          </div>
          <div className="kpi-icon" aria-hidden="true">
            <CheckCircleIcon />
          </div>
        </article>

        <article className="kpi-card">
          <div>
            <div className="kpi-label">Belum Absen</div>
            <div className="kpi-value">
              {myNotYetCount}{' '}
              <span style={{ fontSize: '15px', color: 'var(--text-muted)' }}>
                / {employees.length}
              </span>
            </div>
            <div className="kpi-note">Saya belum tercatat hari ini</div>
          </div>
          <div className="kpi-icon" aria-hidden="true">
            <ClockIcon />
          </div>
        </article>

        <article className="kpi-card">
          <div>
            <div className="kpi-label">Sisa Cuti Saya</div>
            <div className="kpi-value">{myRemainingLeave} hari</div>
            <div className="kpi-note">
              Kuota {Number(currentEmployee?.leaveQuota) || 0} hari
            </div>
          </div>
          <div className="kpi-icon" aria-hidden="true">
            <CalendarIcon />
          </div>
        </article>

        <article className="kpi-card">
          <div>
            <div className="kpi-label">Status Saya Hari Ini</div>
            <div className="kpi-value kpi-value--status">
              <StatusBadge status={myTodayStatus.code} text={myTodayStatus.label} />
            </div>
            <div className="kpi-note">Check-in &amp; check-out via scan QR kantor</div>
          </div>
          <div className="kpi-icon" aria-hidden="true">
            <EmployeesIcon />
          </div>
        </article>
      </section>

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
    </>
  );
}
