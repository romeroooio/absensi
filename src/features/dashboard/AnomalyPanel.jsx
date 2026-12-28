import { useMemo, useState } from 'react';
import { formatFullDateId } from '../../services/attendanceService.js';
import { fetchAttendanceAuditLogs } from '../../services/supabaseRepository.js';
import { formatMeters, summarizeAnomalies } from '../../utils/anomalyUtils.js';

const FILTERS = [
  { code: 'all', label: 'Semua' },
  { code: 'SHARED_DEVICE_SAME_DAY', label: 'Perangkat Sama · >1 Karyawan' },
  { code: 'IDENTICAL_COORDS', label: 'Koordinat Check-in/out Identik' },
  { code: 'NO_GPS_VERIFICATION', label: 'Tanpa GPS' },
  { code: 'MISSING_CHECKOUT', label: 'Lupa Check-out' },
];

const SEVERITY_LABELS = {
  high: 'Prioritas tinggi',
  medium: 'Prioritas sedang',
  info: 'Informasi',
};

const AUDIT_ACTION_LABELS = {
  INSERT: 'Ditambahkan manual',
  UPDATE: 'Diubah manual',
  DELETE: 'Dihapus manual',
};

function formatDateId(iso) {
  if (!iso || typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '';
  return formatFullDateId(iso.slice(0, 10));
}

function formatDateTimeId(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function telemetryLine(item) {
  const parts = [];
  const checkInDistance = formatMeters(item.checkInDistanceMeters);
  const checkOutDistance = formatMeters(item.checkOutDistanceMeters);
  const checkInAccuracy = formatMeters(item.checkInAccuracy);
  const checkOutAccuracy = formatMeters(item.checkOutAccuracy);

  if (checkInDistance) parts.push(`Jarak check-in ${checkInDistance}`);
  if (checkOutDistance) parts.push(`Jarak check-out ${checkOutDistance}`);
  if (checkInAccuracy) parts.push(`Akurasi GPS check-in ${checkInAccuracy}`);
  if (checkOutAccuracy) parts.push(`Akurasi GPS check-out ${checkOutAccuracy}`);

  return parts.length > 0 ? `GPS: ${parts.join(' · ')}` : '';
}

export default function AnomalyPanel({ records, employees = [], todayIso }) {
  const summary = useMemo(
    () => summarizeAnomalies(records, todayIso),
    [records, todayIso]
  );
  const employeesById = useMemo(
    () => new Map((employees || []).map((emp) => [emp.id, emp])),
    [employees]
  );
  const [activeFilter, setActiveFilter] = useState('all');
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState('');

  const hasFindings = summary.totalFlagged > 0;

  const filteredItems =
    activeFilter === 'all'
      ? summary.items
      : summary.items.filter((item) => item.codes.includes(activeFilter));

  const handleRefreshAudit = async () => {
    if (auditLoading) return;
    setAuditLoading(true);
    setAuditError('');
    try {
      setAuditLogs(await fetchAttendanceAuditLogs({ limit: 50 }));
    } catch {
      setAuditLogs(null);
      setAuditError('Riwayat edit manual belum dapat dimuat. Periksa koneksi lalu coba lagi.');
    } finally {
      setAuditLoading(false);
    }
  };

  const handleToggleAudit = async () => {
    if (!auditOpen && auditLogs === null && !auditLoading) {
      await handleRefreshAudit();
    }
    setAuditOpen((prev) => !prev);
  };

  const auditEmployeeName = (log) =>
    employeesById.get(log.employeeId)?.name ||
    log.newData?.employee_name ||
    log.oldData?.employee_name ||
    'Karyawan';

  return (
    <section
      className={hasFindings ? 'panel anomaly-panel' : 'panel anomaly-panel anomaly-panel--clean'}
      aria-labelledby="anomaly-panel-title"
    >
      <div className="anomaly-panel-head">
        <div>
          <h2 id="anomaly-panel-title">
            {hasFindings ? 'Tinjauan Keamanan' : 'Tidak Ada Temuan Keamanan'}
          </h2>
          <p className="anomaly-panel-note">
            {hasFindings
              ? 'Temuan ini hanya penanda untuk ditinjau HR dan tidak memblokir absensi karyawan.'
              : 'Tidak ada catatan absensi yang memerlukan tinjauan keamanan pada periode ini.'}
          </p>
        </div>
        <div className="anomaly-panel-actions">
          {hasFindings && (
            <select
              className="select-control anomaly-filter-select"
              aria-label="Saring temuan keamanan"
              value={activeFilter}
              onChange={(e) => setActiveFilter(e.target.value)}
            >
              {FILTERS.map((filter) => {
                const count =
                  filter.code === 'all'
                    ? summary.totalFlagged
                    : (summary.countsByFlag[filter.code] || 0);
                return (
                  <option key={filter.code} value={filter.code}>
                    {filter.label} ({count})
                  </option>
                );
              })}
            </select>
          )}
          <button
            type="button"
            className="btn btn-sm anomaly-audit-toggle"
            aria-expanded={auditOpen}
            aria-controls="anomaly-audit-panel"
            onClick={handleToggleAudit}
          >
            <span>Riwayat Edit Manual HR</span>
            <span aria-hidden="true">{auditOpen ? '−' : '+'}</span>
          </button>
        </div>
      </div>

      {hasFindings && (
        <>
          <div className="anomaly-filters" role="group" aria-label="Saring temuan keamanan">
            {FILTERS.map((filter) => {
              const count =
                filter.code === 'all'
                  ? summary.totalFlagged
                  : (summary.countsByFlag[filter.code] || 0);
              const isActive = activeFilter === filter.code;
              return (
                <button
                  key={filter.code}
                  type="button"
                  className={`anomaly-filter-pill${isActive ? ' is-active' : ''}`}
                  aria-pressed={isActive}
                  onClick={() => setActiveFilter(filter.code)}
                >
                  {filter.label} · {count}
                </button>
              );
            })}
          </div>

          {filteredItems.length === 0 ? (
            <p className="anomaly-empty">Tidak ada temuan pada saringan ini.</p>
          ) : (
            <ul className={`anomaly-list${filteredItems.length > 4 ? ' is-scrollable' : ''}`}>
              {filteredItems.map((item) => {
                const employeeName =
                  item.employeeName ||
                  employeesById.get(item.employeeId)?.name ||
                  'Karyawan';
                const metaParts = [
                  formatDateId(item.date),
                  item.officeName,
                  telemetryLine(item),
                ].filter(Boolean);

                return (
                  <li key={item.recordId || `${item.employeeId}-${item.date}`} className="anomaly-item">
                    <div className="anomaly-item-head">
                      <strong className="anomaly-item-name" title={employeeName}>
                        {employeeName}
                      </strong>
                      {item.severity && (
                        <span className={`anomaly-severity anomaly-severity--${item.severity}`}>
                          {SEVERITY_LABELS[item.severity]}
                        </span>
                      )}
                    </div>
                    {metaParts.length > 0 && (
                      <p className="anomaly-item-meta tabular-nums">{metaParts.join(' · ')}</p>
                    )}
                    {item.anomalies.map((anomaly) => (
                      <div key={anomaly.code} className="anomaly-detail">
                        <p>
                          <strong>{anomaly.label}</strong> — {anomaly.description}
                        </p>
                        <p className="anomaly-guidance">{anomaly.guidance}</p>
                      </div>
                    ))}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {auditOpen && (
        <div id="anomaly-audit-panel" className="anomaly-audit">
          {!auditLoading && (
            <div className="anomaly-audit-head">
              <strong style={{ fontSize: '13px' }}>Riwayat Edit Manual HR</strong>
              <button
                type="button"
                className="btn btn-sm"
                onClick={handleRefreshAudit}
                disabled={auditLoading}
              >
                Muat ulang
              </button>
            </div>
          )}
          {auditLoading ? (
            <p role="status" aria-live="polite">
              Memuat riwayat edit…
            </p>
          ) : auditError ? (
            <div className="field-error" role="alert">
              {auditError}{' '}
              <button
                type="button"
                className="btn btn-sm"
                onClick={handleRefreshAudit}
                disabled={auditLoading}
              >
                Coba Lagi
              </button>
            </div>
          ) : !auditLogs || auditLogs.length === 0 ? (
            <p className="anomaly-empty">Belum ada riwayat edit manual.</p>
          ) : (
            <ul className="anomaly-audit-list">
              {auditLogs.map((log) => {
                const status = log.newData?.status || log.oldData?.status || '';
                const metaParts = [
                  AUDIT_ACTION_LABELS[log.action] || 'Diubah manual',
                  formatDateId(log.attendanceDate),
                  status ? `Status ${status}` : '',
                  formatDateTimeId(log.createdAt),
                ].filter(Boolean);

                return (
                  <li key={log.id || `${log.createdAt}-${log.employeeId}`} className="anomaly-audit-item">
                    <strong title={auditEmployeeName(log)}>{auditEmployeeName(log)}</strong>
                    <span className="tabular-nums">{metaParts.join(' · ')}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
