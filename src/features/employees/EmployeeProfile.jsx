import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DefaultAvatar from '../../components/common/DefaultAvatar.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import { ChevronLeftIcon, PlusIcon } from '../../components/common/Icons.jsx';
import PasswordChangeModal from './PasswordChangeModal.jsx';
import {
  formatFullDateId,
  formatShortDateId,
  formatWorkTenure,
  getPeriodSummary,
  getRecapPeriodOptions,
  getTodayIso,
  parseIsoDate,
} from '../../services/attendanceService.js';

const WEEKDAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

export default function EmployeeProfile({
  employee,
  attendanceRecords,
  requests,
  isSelfView = false,
  userId = null,
  passwordRequests = [],
  onRequestPasswordChange,
  onChangeOwnPassword,
  onEnsurePeriodLoaded,
  onBack,
  onEditProfile,
  onOpenAttendanceModal,
  onOpenRequestModal,
}) {
  const periodOptions = useMemo(() => getRecapPeriodOptions(getTodayIso(), 5, 1), []);
  const defaultPeriodValue =
    (periodOptions.find((p) => p.isCurrent) || periodOptions[0]).value;
  const [selectedPeriod, setSelectedPeriod] = useState(defaultPeriodValue);
  const [selectedDayIso, setSelectedDayIso] = useState(null);
  const [passwordModalMode, setPasswordModalMode] = useState(null);
  const periodCfg =
    periodOptions.find((p) => p.value === selectedPeriod) || periodOptions[0];
  const [periodError, setPeriodError] = useState('');
  const [isPeriodLoading, setIsPeriodLoading] = useState(false);
  const periodRequestIdRef = useRef(0);

  const loadPeriod = useCallback(async () => {
    if (!onEnsurePeriodLoaded) return;
    const requestId = periodRequestIdRef.current + 1;
    periodRequestIdRef.current = requestId;
    setIsPeriodLoading(true);
    try {
      await onEnsurePeriodLoaded(periodCfg.startIso);
      if (requestId === periodRequestIdRef.current) setPeriodError('');
    } catch {
      if (requestId === periodRequestIdRef.current) {
        setPeriodError('Periode absensi belum dapat dimuat. Periksa koneksi lalu coba lagi.');
      }
    } finally {
      if (requestId === periodRequestIdRef.current) setIsPeriodLoading(false);
    }
  }, [periodCfg.startIso, onEnsurePeriodLoaded]);

  useEffect(() => {
    loadPeriod();
  }, [loadPeriod]);

  const nowMs = Date.now();
  const activePasswordApproval =
    passwordRequests.find(
      (item) =>
        item.status === 'Disetujui' &&
        !item.usedAt &&
        item.expiresAt &&
        Date.parse(item.expiresAt) > nowMs
    ) || null;
  const pendingPasswordRequest =
    passwordRequests.find((item) => item.status === 'Menunggu') || null;
  const latestPasswordRequest = passwordRequests[0] || null;
  const isExpiredApprovedLatest = Boolean(
    latestPasswordRequest &&
      latestPasswordRequest.status === 'Disetujui' &&
      !latestPasswordRequest.usedAt &&
      latestPasswordRequest.expiresAt &&
      Date.parse(latestPasswordRequest.expiresAt) <= nowMs
  );

  const summary = getPeriodSummary(
    employee,
    periodCfg.startIso,
    requests,
    attendanceRecords
  );
  const employeeRequests = useMemo(
    () =>
      requests
        .filter((r) => r.employeeId === employee.id)
        .sort((a, b) => String(b.startDate || '').localeCompare(String(a.startDate || ''))),
    [requests, employee.id]
  );
  const selectedDay = summary.calendarDays.find((item) => item.iso === selectedDayIso) || null;

  return (
    <div className="profile-page">
      <div className="page-header">
        <div>
          {onBack && (
            <button
              type="button"
              className="btn btn-sm profile-back-btn"
              onClick={onBack}
            >
              <ChevronLeftIcon />
              <span>Kembali ke Daftar Karyawan</span>
            </button>
          )}
          <h1>{employee.name}</h1>
          <p>
            {employee.role} · {employee.division} · Jadwal {employee.workSchedule}
          </p>
        </div>

        <div className="page-header-actions">
          <select
            aria-label="Pilih periode rekap"
            className="select-control"
            value={selectedPeriod}
            onChange={(e) => {
              setSelectedPeriod(e.target.value);
              setSelectedDayIso(null);
            }}
          >
            {periodOptions.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
          {onEditProfile && (
            <button type="button" className="btn" onClick={onEditProfile}>
              <span>Ubah Profil</span>
            </button>
          )}
          {onOpenAttendanceModal && (
            <button
              type="button"
              className="btn"
              onClick={() => onOpenAttendanceModal(employee.id)}
            >
              <PlusIcon />
              <span>Catat Absensi</span>
            </button>
          )}
          {onOpenRequestModal && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onOpenRequestModal(employee.id)}
            >
              <PlusIcon />
              <span>Ajukan Cuti</span>
            </button>
          )}
        </div>
      </div>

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

      <div className="profile-grid">
        <aside className="panel" aria-label="Informasi karyawan dan riwayat pengajuan">
          <div className="profile-intro">
            <div className="avatar-circle profile-intro-avatar" aria-hidden="true">
              <DefaultAvatar />
            </div>
            <div>
              <strong>{employee.name}</strong>
              <span>{employee.role}</span>
            </div>
          </div>

          <div className="profile-info-list">
            <div>
              <span>NIP</span>
              <strong>{employee.nip || '-'}</strong>
            </div>
            <div>
              <span>Email</span>
              <strong>{employee.email || '-'}</strong>
            </div>
            <div>
              <span>Telepon</span>
              <strong>{employee.phone || '-'}</strong>
            </div>
            <div>
              <span>Mulai Kerja</span>
              <strong>
                {employee.joinDate
                  ? parseIsoDate(employee.joinDate).toLocaleDateString('id-ID', {
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    })
                  : '-'}
              </strong>
            </div>
            <div>
              <span>Masa Kerja</span>
              <strong>{formatWorkTenure(employee.joinDate, getTodayIso()) || '-'}</strong>
            </div>
            <div>
              <span>Jadwal Kerja Mingguan</span>
              <strong>{employee.workSchedule}</strong>
            </div>
          </div>

          {isSelfView && (
            <>
              <hr className="profile-divider" />
              <h3 className="profile-section-title">Keamanan Akun</h3>
              <div className="modal-info-card modal-info-card--muted" style={{ marginBottom: '10px' }}>
                {activePasswordApproval ? (
                  <>
                    <div className="profile-request-head">
                      <strong>Izin Ganti Password Aktif</strong>
                      <StatusBadge status="Disetujui" />
                    </div>
                    <p className="modal-info-meta" style={{ marginTop: '6px' }}>
                      Berlaku sekali pakai hingga{' '}
                      {new Date(activePasswordApproval.expiresAt).toLocaleString('id-ID', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      .
                    </p>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      style={{ marginTop: '10px', width: '100%' }}
                      onClick={() => setPasswordModalMode('change')}
                    >
                      Atur Password Baru
                    </button>
                  </>
                ) : pendingPasswordRequest ? (
                  <>
                    <div className="profile-request-head">
                      <strong>Permintaan Ganti Password</strong>
                      <StatusBadge status="Menunggu" />
                    </div>
                    <p className="modal-info-meta" style={{ marginTop: '6px' }}>
                      Menunggu persetujuan Manajer/HR. Tombol pengaturan password akan terbuka setelah disetujui.
                    </p>
                    <div className="profile-request-reason" style={{ marginTop: '6px' }}>
                      {pendingPasswordRequest.reason}
                    </div>
                  </>
                ) : isExpiredApprovedLatest ? (
                  <>
                    <div className="profile-request-head">
                      <strong>Izin Ganti Password Kedaluwarsa</strong>
                    </div>
                    <p className="modal-info-meta" style={{ marginTop: '6px' }}>
                      Izin terakhir kedaluwarsa pada{' '}
                      {new Date(latestPasswordRequest.expiresAt).toLocaleDateString('id-ID', {
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      })}
                      . Ajukan izin baru.
                    </p>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ marginTop: '10px', width: '100%' }}
                      onClick={() => setPasswordModalMode('request')}
                    >
                      Ajukan Izin Baru
                    </button>
                  </>
                ) : (
                  <>
                    <p className="modal-info-meta">
                      {latestPasswordRequest?.usedAt
                        ? `Password terakhir diubah pada ${new Date(
                            latestPasswordRequest.usedAt
                          ).toLocaleDateString('id-ID', {
                            day: 'numeric',
                            month: 'long',
                            year: 'numeric',
                          })}.`
                        : latestPasswordRequest?.status === 'Ditolak'
                          ? `Pengajuan terakhir ditolak HR${
                              latestPasswordRequest.decisionNote
                                ? `: ${latestPasswordRequest.decisionNote}`
                                : '.'
                            }`
                          : 'Perlu mengganti password akun? Ajukan izin ke Manajer/HR terlebih dahulu.'}
                    </p>
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{ marginTop: '10px', width: '100%' }}
                      onClick={() => setPasswordModalMode('request')}
                    >
                      Ajukan Izin Ganti Password
                    </button>
                  </>
                )}
              </div>
            </>
          )}

          <hr className="profile-divider" />

          <h3 className="profile-section-title">Riwayat Pengajuan</h3>
          {employeeRequests.length === 0 ? (
            <p className="profile-empty-note">Belum ada pengajuan cuti atau izin sakit.</p>
          ) : (
            <div className="event-list">
              {employeeRequests.map((req) => (
                <div key={req.id} className="profile-request-item">
                  <div className="profile-request-head">
                    <strong>{req.type}</strong>
                    <StatusBadge status={req.status} />
                  </div>
                  <div className="profile-request-date tabular-nums">
                    {req.startDate === req.endDate
                      ? formatShortDateId(req.startDate)
                      : `${formatShortDateId(req.startDate)} – ${formatShortDateId(req.endDate)}`}
                  </div>
                  <div className="profile-request-reason">{req.reason}</div>
                </div>
              ))}
            </div>
          )}
        </aside>

        <section className="panel profile-calendar-panel" aria-label="Ringkasan dan kalender absensi per periode">
          <div className="profile-summary-stats">
            <div className="mini-stat">
              <span>Hari Hadir ({periodCfg.shortLabel})</span>
              <strong>{summary.presentDays} hari</strong>
            </div>
            <div className="mini-stat">
              <span>Hari OFF ({periodCfg.shortLabel})</span>
              <strong>{summary.offDays} hari</strong>
            </div>
            <div className="mini-stat">
              <span>Sisa Cuti Tahunan</span>
              <strong>{summary.remainingLeave} hari</strong>
            </div>
          </div>

          <div className="panel-header profile-calendar-header">
            <div>
              <h2>Kalender Rincian Status Harian</h2>
              <p>Menampilkan status harian tercatat untuk periode {periodCfg.label}</p>
            </div>
          </div>

          <div className="calendar-grid">
            {WEEKDAYS.map((dayName) => (
              <div key={dayName} className="calendar-weekday">
                {dayName}
              </div>
            ))}
            {Array.from({ length: summary.firstWeekday }).map((_, idx) => (
              <div key={`empty-${idx}`} className="calendar-day calendar-day--empty" />
            ))}
            {summary.calendarDays.map((item) => (
              <button
                key={item.iso}
                type="button"
                className={`calendar-day calendar-day--${item.status.code}${
                  selectedDayIso === item.iso ? ' is-selected' : ''
                }`}
                onClick={() =>
                  setSelectedDayIso((prev) => (prev === item.iso ? null : item.iso))
                }
                aria-label={`${formatFullDateId(item.iso)} — ${item.status.label}`}
                aria-pressed={selectedDayIso === item.iso}
              >
                {item.isMonthBoundary && (
                  <span className="calendar-day-month">{item.monthShort}</span>
                )}
                <span className="calendar-day-num">{item.day}</span>
              </button>
            ))}
          </div>

          {selectedDay && (
            <div className="calendar-mobile-detail" role="status" aria-live="polite">
              <span>{formatFullDateId(selectedDay.iso)}</span>
              <StatusBadge status={selectedDay.status.code} text={selectedDay.status.label} />
            </div>
          )}

          <div className="calendar-mobile-legend" aria-label="Keterangan warna kalender">
            <span className="legend-item">
              <span className="legend-swatch calendar-legend-swatch--not-yet" />
              Belum
            </span>
            <span className="legend-item">
              <span className="legend-swatch calendar-legend-swatch--present" />
              Hadir
            </span>
            <span className="legend-item">
              <span className="legend-swatch calendar-legend-swatch--late" />
              Terlambat
            </span>
            <span className="legend-item">
              <span className="legend-swatch calendar-legend-swatch--off" />
              OFF
            </span>
            <span className="legend-item">
              <span className="legend-swatch calendar-legend-swatch--leave" />
              Cuti
            </span>
            <span className="legend-item">
              <span className="legend-swatch calendar-legend-swatch--pending" />
              Menunggu
            </span>
            <span className="legend-item">
              <span className="legend-swatch calendar-legend-swatch--sick" />
              Sakit
            </span>
            <span className="legend-item">
              <span className="legend-swatch calendar-legend-swatch--absent" />
              Tidak Hadir
            </span>
          </div>
        </section>
      </div>

      {isSelfView && passwordModalMode && (
        <PasswordChangeModal
          key={`${passwordModalMode}-${activePasswordApproval?.id || 'req'}`}
          mode={passwordModalMode}
          isOpen={Boolean(passwordModalMode)}
          onClose={() => setPasswordModalMode(null)}
          activeRequest={activePasswordApproval}
          onSubmitRequest={(reason) =>
            onRequestPasswordChange?.({
              userId,
              employeeId: employee.id,
              employeeName: employee.name,
              division: employee.division || 'Umum',
              reason,
            })
          }
          onChangePassword={onChangeOwnPassword}
        />
      )}
    </div>
  );
}
