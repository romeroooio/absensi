import StatusBadge from '../../components/common/StatusBadge.jsx';
import { CalendarIcon } from '../../components/common/Icons.jsx';
import { countDurationDays, formatShortDateId } from '../../services/attendanceService.js';

export default function FutureEvents({ requests = [], onOpenApprovals }) {
  const safeRequests = Array.isArray(requests) ? requests : [];
  const statusRank = { Menunggu: 0, Disetujui: 1, Ditolak: 2 };
  const sortedRequests = [...safeRequests].sort((a, b) => {
    const rankDiff =
      (statusRank[a.status] ?? 3) - (statusRank[b.status] ?? 3);
    if (rankDiff !== 0) return rankDiff;
    return String(b.startDate || '').localeCompare(String(a.startDate || ''));
  });

  return (
    <section className="panel scroll-panel" aria-label="Status Cuti & Izin">
      <div className="panel-header">
        <div>
          <h2>Status Cuti &amp; Izin</h2>
          <p>Jadwal dan pengajuan cuti maupun izin sakit karyawan</p>
        </div>
        {onOpenApprovals && (
          <button type="button" className="btn btn-sm" onClick={onOpenApprovals}>
            Lihat Menu HR
          </button>
        )}
      </div>

      {sortedRequests.length === 0 ? (
        <div className="empty-state">Belum ada pengajuan atau jadwal cuti tercatat.</div>
      ) : (
        <div
          className={`event-list${sortedRequests.length > 4 ? ' is-desktop-scrollable' : ''}`}
        >
          {sortedRequests.map((item) => {
            const hasDates = Boolean(item.startDate && item.endDate);
            const daysCount = hasDates ? countDurationDays(item.startDate, item.endDate) : 0;
            const dateLabel = !hasDates
              ? '-'
              : item.startDate === item.endDate
                ? formatShortDateId(item.startDate)
                : `${formatShortDateId(item.startDate)} – ${formatShortDateId(item.endDate)}`;

            return (
              <div key={item.id} className="event-item">
                <div className="event-item-main">
                  <div className="kpi-icon" aria-hidden="true">
                    <CalendarIcon />
                  </div>
                  <div className="event-item-info">
                    <strong>
                      {item.employeeName} · {item.type}
                    </strong>
                    <span>
                      {dateLabel} ({daysCount} hari) · {item.division}
                    </span>
                  </div>
                </div>
                <StatusBadge status={item.status} />
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
