import { useEffect, useState } from 'react';
import DefaultAvatar from '../../components/common/DefaultAvatar.jsx';
import { formatShortDateId, getTodayIso } from '../../services/attendanceService.js';

const SHIFT_NAME_BY_CODE = {
  pagi: 'Shift Pagi',
  mid: 'Shift Mid',
  sore: 'Shift Sore',
  'pagi-sore': 'Shift Pagi dan Sore',
};

function formatActivityShift(item) {
  const code = String(item?.shiftId || '').trim().toLowerCase();
  if (code && SHIFT_NAME_BY_CODE[code]) {
    return SHIFT_NAME_BY_CODE[code];
  }
  const rawLabel = String(item?.shiftLabel || '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .trim();
  if (!rawLabel) return '';
  return /^shift\b/i.test(rawLabel) ? rawLabel : `Shift ${rawLabel}`;
}

function formatDisplayTime(hhmm) {
  if (!hhmm) return '';
  return String(hhmm).replace(':', '.');
}

export default function EmployeeActivity({ attendanceRecords }) {
  const [todayIso, setTodayIso] = useState(() => getTodayIso());

  useEffect(() => {
    const syncToday = () => {
      const next = getTodayIso();
      setTodayIso((prev) => (prev === next ? prev : next));
    };
    const intervalId = setInterval(syncToday, 30000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') syncToday();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const activities = [...(attendanceRecords || [])]
    .filter(
      (record) =>
        record.date === todayIso && (record.checkInTime || record.checkOutTime)
    )
    .sort((a, b) =>
      String(b.checkInTime || b.checkOutTime || '').localeCompare(
        String(a.checkInTime || a.checkOutTime || '')
      )
    );

  return (
    <section className="panel scroll-panel" aria-label="Aktivitas Karyawan">
      <div className="panel-header">
        <div>
          <h2>Aktivitas Karyawan</h2>
          <p>Catatan check-in dan check-out hari ini · {formatShortDateId(todayIso)}</p>
        </div>
      </div>

      {activities.length === 0 ? (
        <div className="empty-state">
          Belum ada aktivitas check-in hari ini. Daftar otomatis reset setiap pukul 00.00 WITA.
        </div>
      ) : (
        <div
          className={`activity-list${activities.length > 4 ? ' is-desktop-scrollable' : ''}`}
        >
          {activities.map((item) => {
            const checkIn = formatDisplayTime(item.checkInTime);
            const checkOut = formatDisplayTime(item.checkOutTime);
            const shiftText = formatActivityShift(item);

            return (
              <div key={item.id} className="activity-item">
                <div className="event-item-main">
                  <div className="activity-avatar" aria-hidden="true">
                    <DefaultAvatar />
                  </div>
                  <div className="event-item-info">
                    <strong>{item.employeeName}</strong>
                    <span className="tabular-nums">
                      {item.date ? formatShortDateId(item.date) : 'Tanpa tanggal'}
                      {item.office
                        ? ` · ${item.office}${shiftText ? ` (${shiftText})` : ''}`
                        : shiftText
                          ? ` · ${shiftText}`
                          : ''}
                    </span>
                  </div>
                </div>

                <div className="activity-times">
                  <div className="activity-time">
                    <span className="activity-time-label">Check-in</span>
                    <strong>{checkIn || 'Belum check-in'}</strong>
                  </div>
                  <div className={`activity-time${checkOut ? '' : ' activity-time--pending'}`}>
                    <span className="activity-time-label">Check-out</span>
                    <strong>{checkOut || 'Belum check-out'}</strong>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
