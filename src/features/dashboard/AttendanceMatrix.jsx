import { useEffect, useMemo, useRef, useState } from 'react';
import {
  formatFullDateId,
  formatShortDateId,
  getEmployeeDayStatus,
  getPresentShiftLabel,
  getRecapPeriodDays,
  getWitaParts,
} from '../../services/attendanceService.js';
import DefaultAvatar from '../../components/common/DefaultAvatar.jsx';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MapPinIcon,
} from '../../components/common/Icons.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import { getRecordAnomalyDetails } from '../../utils/anomalyUtils.js';
import { OFFICE_LIST } from '../absen/shiftConfig.js';

const EMPLOYEE_COLUMN_WIDTH = 256;
const DAY_COLUMN_WIDTH = 118;

const SHIFT_NAME_BY_CODE = {
  pagi: 'Shift Pagi',
  mid: 'Shift Mid',
  sore: 'Shift Sore',
  'pagi-sore': 'Shift Pagi dan Sore',
};

const OFFICE_NAME_BY_ID = new Map(OFFICE_LIST.map((office) => [office.id, office.name]));

const HIDDEN_MOBILE_STATUS_CODES = new Set(['off', 'leave', 'sick', 'absent']);

export function resolveMobileSelectedIso(days, todayIso) {
  if (!Array.isArray(days) || days.length === 0) return todayIso;
  return days.some((day) => day?.iso === todayIso) ? todayIso : days[0].iso;
}

export const MATRIX_QUICK_STATUS_OPTIONS = [
  { id: 'pagi', status: 'Hadir', shiftId: 'pagi', shiftLabel: 'Pagi', code: 'present', label: 'Pagi' },
  { id: 'sore', status: 'Hadir', shiftId: 'sore', shiftLabel: 'Sore', code: 'present', label: 'Sore' },
  {
    id: 'pagi-sore',
    status: 'Hadir',
    shiftId: 'pagi-sore',
    shiftLabel: 'Pagi dan Sore',
    code: 'present',
    label: 'Pagi dan Sore',
  },
  {
    id: 'terlambat-pagi',
    status: 'Terlambat',
    shiftId: 'pagi',
    shiftLabel: 'Pagi',
    code: 'late',
    label: 'Terlambat · Pagi',
  },
  {
    id: 'terlambat-sore',
    status: 'Terlambat',
    shiftId: 'sore',
    shiftLabel: 'Sore',
    code: 'late',
    label: 'Terlambat · Sore',
  },
  {
    id: 'terlambat-pagi-sore',
    status: 'Terlambat',
    shiftId: 'pagi-sore',
    shiftLabel: 'Pagi dan Sore',
    code: 'late',
    label: 'Terlambat · Pagi dan Sore',
  },
  { id: 'off', status: 'OFF', shiftId: null, shiftLabel: null, code: 'off', label: 'OFF' },
  { id: 'cuti', status: 'Cuti', shiftId: null, shiftLabel: null, code: 'leave', label: 'Cuti' },
  { id: 'sakit', status: 'Sakit', shiftId: null, shiftLabel: null, code: 'sick', label: 'Sakit' },
  {
    id: 'tidak-hadir',
    status: 'Tidak Hadir',
    shiftId: null,
    shiftLabel: null,
    code: 'absent',
    label: 'Tidak Hadir',
  },
];

export function resolveQuickShiftSelection(option, record) {
  if (!option || (option.status !== 'Hadir' && option.status !== 'Terlambat')) {
    return { shiftId: null, shiftLabel: '' };
  }
  return {
    shiftId: option.shiftId || record?.shiftId || null,
    shiftLabel: option.shiftLabel || record?.shiftLabel || '',
  };
}

function getCurrentWitaHHMM() {
  const { hour, minute } = getWitaParts(new Date());
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function formatMobileShift(record) {
  const code = String(record?.shiftId || '').trim().toLowerCase();
  if (code && SHIFT_NAME_BY_CODE[code]) {
    return SHIFT_NAME_BY_CODE[code];
  }
  const rawLabel = String(record?.shiftLabel || '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .trim();
  if (!rawLabel) return '';
  return /^shift\b/i.test(rawLabel) ? rawLabel : `Shift ${rawLabel}`;
}

function getMobileRowSubtitle(emp, record) {
  const shiftText = formatMobileShift(record);
  const officeName =
    record?.office ||
    OFFICE_NAME_BY_ID.get(record?.officeId) ||
    OFFICE_NAME_BY_ID.get(emp?.officeId) ||
    '';

  if (shiftText && officeName) return `${shiftText} · ${officeName}`;
  if (shiftText) return shiftText;
  if (officeName) return officeName;
  return 'Belum check-in';
}

function matchesSelectedOffice(emp, record, officeId) {
  if (!officeId || officeId === 'all') return true;
  if (record) {
    if (record.officeId) return record.officeId === officeId;
    const targetName = (OFFICE_NAME_BY_ID.get(officeId) || '').trim().toLowerCase();
    return Boolean(targetName && String(record.office || '').trim().toLowerCase() === targetName);
  }
  return emp?.officeId === officeId;
}

function CalendarDateIcon({ bounceKey, todayDayNum }) {
  const isPopping = bounceKey > 0;
  return (
    <div
      key={bounceKey}
      className={`matrix-date-icon${isPopping ? ' matrix-date-icon--pop' : ''}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
        <rect
          x="3.2"
          y="4.8"
          width="17.6"
          height="16"
          rx="4"
          fill="#ffffff"
          stroke="currentColor"
          strokeWidth="1.8"
        />
        <path
          d="M3.2 8.8C3.2 6.59086 4.99086 4.8 7.2 4.8H16.8C19.0091 4.8 20.8 6.59086 20.8 8.8V9.6H3.2V8.8Z"
          fill="currentColor"
        />
        <path
          d="M8 2.8V5.8M16 2.8V5.8"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        {todayDayNum ? (
          <text
            x="12"
            y="17.4"
            textAnchor="middle"
            fill="currentColor"
            fontSize="8.4"
            fontWeight="700"
            fontFamily="var(--font-sans)"
          >
            {todayDayNum}
          </text>
        ) : (
          <g fill="currentColor" opacity="0.75">
            <circle cx="8" cy="13.5" r="1.1" />
            <circle cx="12" cy="13.5" r="1.1" />
            <circle cx="16" cy="13.5" r="1.1" />
            <circle cx="8" cy="17" r="1.1" />
            <circle cx="12" cy="17" r="1.1" />
          </g>
        )}
      </svg>
    </div>
  );
}

function StatusDoodleIcon({ code }) {
  switch (code) {
    case 'present':
      return (
        <svg className="matrix-status-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M3.2 8.4L6.4 11.4L12.6 4.6"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="12.8" cy="11.8" r="1.1" fill="currentColor" opacity="0.7" />
        </svg>
      );
    case 'off':
      return (
        <svg className="matrix-status-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M10.8 3.3A4.7 4.7 0 1 0 13.2 11.4A4.1 4.1 0 0 1 10.8 3.3Z"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M11.6 3.5H13.6L11.6 5.5H13.6"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'leave':
      return (
        <svg className="matrix-status-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M13.5 2.8L2.6 7.2L6.6 9L8.4 13L13.5 2.8Z"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M6.6 9L13.2 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case 'pending':
      return (
        <svg className="matrix-status-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M4.5 2.8H11.5M4.5 13.2H11.5M5.3 2.8C5.3 5.7 8 6.8 8 8C8 9.2 5.3 10.3 5.3 13.2M10.7 2.8C10.7 5.7 8 6.8 8 8C8 9.2 10.7 10.3 10.7 13.2"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'late':
      return (
        <svg className="matrix-status-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle cx="8" cy="8" r="5.6" stroke="currentColor" strokeWidth="1.6" />
          <path
            d="M8 4.8V8L10.6 9.6"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'absent':
      return (
        <svg className="matrix-status-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle cx="8" cy="8" r="5.6" stroke="currentColor" strokeWidth="1.6" />
          <path
            d="M5.8 5.8L10.2 10.2M10.2 5.8L5.8 10.2"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'sick':
      return (
        <svg className="matrix-status-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <rect
            x="2.6"
            y="5.1"
            width="10.8"
            height="5.8"
            rx="2.9"
            transform="rotate(-24 8 8)"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          <path d="M8 6.2V9.8M6.2 8H9.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    default:
      return null;
  }
}

function AnomalyFlagIndicator({ anomaly }) {
  if (!anomaly) return null;
  const label = `Perlu tinjauan: ${anomaly.label}`;
  return (
    <span
      className={`anomaly-flag-dot anomaly-flag-dot--${anomaly.severity}`}
      role="img"
      aria-label={label}
      title={label}
    >
      <span aria-hidden="true">●</span>
    </span>
  );
}

function EmptyMatrixIllustration() {
  return (
    <div className="matrix-empty-art" aria-hidden="true">
      <svg viewBox="0 0 80 76" width="72" height="72" fill="none">
        <ellipse cx="40" cy="68" rx="22" ry="4" fill="rgba(45, 30, 29, 0.08)" />
        <rect
          x="16"
          y="16"
          width="48"
          height="46"
          rx="12"
          fill="#fffaf7"
          stroke="#2d1e1d"
          strokeWidth="2.2"
        />
        <path
          d="M17 28C17 21.3726 22.3726 16 29 16H51C57.6274 16 63 21.3726 63 28V30H17V28Z"
          fill="#763936"
          stroke="#2d1e1d"
          strokeWidth="2.2"
        />
        <rect
          x="26"
          y="10"
          width="5"
          height="10"
          rx="2.5"
          fill="#f8eeea"
          stroke="#2d1e1d"
          strokeWidth="2"
        />
        <rect
          x="49"
          y="10"
          width="5"
          height="10"
          rx="2.5"
          fill="#f8eeea"
          stroke="#2d1e1d"
          strokeWidth="2"
        />
        <g className="matrix-mascot-eyes">
          <circle cx="32.5" cy="41.5" r="2.3" fill="#2d1e1d" />
          <circle cx="47.5" cy="41.5" r="2.3" fill="#2d1e1d" />
        </g>
        <circle cx="27.5" cy="45.5" r="2.8" fill="#f2b6ad" />
        <circle cx="52.5" cy="45.5" r="2.8" fill="#f2b6ad" />
        <path
          d="M36 47.5C37.5 49.6 42.5 49.6 44 47.5"
          stroke="#2d1e1d"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          className="matrix-mascot-sparkle"
          d="M66 10L67.3 13.2L70.5 14.5L67.3 15.8L66 19L64.7 15.8L61.5 14.5L64.7 13.2L66 10Z"
          fill="#eab308"
        />
      </svg>
    </div>
  );
}

export default function AttendanceMatrix({
  employees,
  attendanceRecords,
  requests,
  hasDataError = false,
  todayIso,
  periodStartDate,
  onShiftPeriod,
  onResetPeriod,
  // Badge anomaly hanya untuk dashboard Manajer/HR; default mati agar tidak
  // pernah terekspos di dashboard karyawan.
  showAnomalyIndicators = false,
  // Edit status sel langsung dari matriks khusus Manajer/HR; default mati.
  canEditCells = false,
  onQuickUpdateAttendance,
  onQuickDeleteAttendance,
  onRequestManualRecord,
}) {
  const days = useMemo(() => getRecapPeriodDays(periodStartDate), [periodStartDate]);
  const firstDay = days[0] || { iso: todayIso };
  const lastDay = days[days.length - 1] || firstDay;
  const startYear = firstDay.iso.slice(0, 4);
  const endYear = lastDay.iso.slice(0, 4);
  const periodLabel =
    startYear === endYear
      ? `${formatShortDateId(firstDay.iso)} – ${formatShortDateId(lastDay.iso)} ${endYear}`
      : `${formatShortDateId(firstDay.iso)} ${startYear} – ${formatShortDateId(lastDay.iso)} ${endYear}`;
  const wrapperRef = useRef(null);
  const mobileStripRef = useRef(null);
  const pendingScrollToTodayRef = useRef(false);
  const [mascotPopKey, setMascotPopKey] = useState(0);
  const [todayPopKey, setTodayPopKey] = useState(0);
  const [selectedMobileIso, setSelectedMobileIso] = useState(() =>
    resolveMobileSelectedIso(days, todayIso)
  );
  const [selectedMobileOfficeId, setSelectedMobileOfficeId] = useState('all');
  const [isOfficeMenuOpen, setIsOfficeMenuOpen] = useState(false);
  const [openCellMenu, setOpenCellMenu] = useState(null);
  const [savingCellKey, setSavingCellKey] = useState('');
  const [confirmResetCell, setConfirmResetCell] = useState(false);
  const savingCellRef = useRef(false);
  const officeMenuRef = useRef(null);
  const cellMenuRef = useRef(null);
  const todayDayNum = Number(todayIso?.slice(-2)) || '';

  useEffect(() => {
    if (!openCellMenu) setConfirmResetCell(false);
  }, [openCellMenu]);

  useEffect(() => {
    if (!openCellMenu) return undefined;
    const handlePointerDown = (event) => {
      if (cellMenuRef.current?.contains(event.target)) return;
      if (
        event.target?.closest?.('.matrix-cell-trigger') ||
        event.target?.closest?.('.matrix-mobile-status-btn')
      ) {
        return;
      }
      setOpenCellMenu(null);
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setOpenCellMenu(null);
      }
    };
    const handleScrollOrResize = () => {
      setOpenCellMenu(null);
    };
    const wrapperEl = wrapperRef.current;
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    wrapperEl?.addEventListener('scroll', handleScrollOrResize);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      wrapperEl?.removeEventListener('scroll', handleScrollOrResize);
    };
  }, [openCellMenu]);

  useEffect(() => {
    if (!isOfficeMenuOpen) return undefined;
    const handlePointerDown = (event) => {
      if (!officeMenuRef.current?.contains(event.target)) {
        setIsOfficeMenuOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsOfficeMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOfficeMenuOpen]);

  const recordByEmployeeDate = useMemo(
    () =>
      new Map(
        (attendanceRecords || []).map((record) => [`${record.employeeId}|${record.date}`, record])
      ),
    [attendanceRecords]
  );

  const openMenuForCell = (event, emp, iso, statusCode) => {
    if (!canEditCells || !onQuickUpdateAttendance) return;
    const cellKey = `${emp.id}|${iso}`;
    setConfirmResetCell(false);
    if (openCellMenu && `${openCellMenu.emp.id}|${openCellMenu.iso}` === cellKey) {
      setOpenCellMenu(null);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const viewportH = typeof window !== 'undefined' ? window.innerHeight : 768;
    const isCompactViewport = viewportW <= 768;
    const menuWidth = isCompactViewport ? Math.min(280, viewportW - 24) : 196;
    const estimatedHeight = isCompactViewport ? 570 : 465;
    const openUpward =
      rect.bottom + estimatedHeight > viewportH && rect.top > estimatedHeight;
    const top = openUpward
      ? Math.max(8, rect.top - estimatedHeight - 4)
      : Math.min(rect.bottom + 4, Math.max(8, viewportH - estimatedHeight - 8));
    const left = Math.min(
      Math.max(12, rect.left + (rect.width - menuWidth) / 2),
      Math.max(12, viewportW - menuWidth - 12)
    );
    const record = recordByEmployeeDate.get(cellKey) || null;
    setOpenCellMenu({ emp, iso, record, currentStatusCode: statusCode, top, left });
  };

  const handleSelectCellStatus = async (option) => {
    if (!openCellMenu || !onQuickUpdateAttendance || savingCellKey || savingCellRef.current) return;
    setConfirmResetCell(false);
    const { emp, iso, record } = openCellMenu;
    const cellKey = `${emp.id}|${iso}`;
    const isAttendanceStatus = option.status === 'Hadir' || option.status === 'Terlambat';
    const defaultTime = iso === todayIso ? getCurrentWitaHHMM() : '08:00';
    const existingTime = record?.checkInTime || record?.time || null;
    const resolvedOfficeId = record?.officeId || emp?.officeId || null;
    const resolvedOfficeName =
      record?.office || OFFICE_NAME_BY_ID.get(resolvedOfficeId) || '';
    const quickShift = resolveQuickShiftSelection(option, record);

    // Tanpa kantor yang bisa diturunkan, jangan simpan baris manual dengan
    // office_id null (check-out QR akan terblokir); arahkan HR ke modal
    // pencatatan manual yang sudah terisi karyawan/tanggal/status ini.
    if (isAttendanceStatus && !resolvedOfficeId && onRequestManualRecord) {
      setOpenCellMenu(null);
      onRequestManualRecord(emp.id, iso, option.status);
      return;
    }

    const payload = isAttendanceStatus
      ? {
          id: record?.id || `att-${emp.id}-${iso}`,
          employeeId: emp.id,
          employeeName: emp.name,
          date: iso,
          status: option.status,
          checkInTime: existingTime || defaultTime,
          time: existingTime || defaultTime,
          checkOutTime: record?.checkOutTime ?? null,
          officeId: resolvedOfficeId,
          office: resolvedOfficeName,
          shiftId: quickShift.shiftId,
          shiftLabel: quickShift.shiftLabel,
          note: record?.note || '',
          source: 'manual',
        }
      : {
          id: record?.id || `att-${emp.id}-${iso}`,
          employeeId: emp.id,
          employeeName: emp.name,
          date: iso,
          status: option.status,
          checkInTime: null,
          time: '',
          checkOutTime: null,
          officeId: null,
          office: '',
          shiftId: null,
          shiftLabel: '',
          note: record?.note || '',
          source: 'manual',
        };

    savingCellRef.current = true;
    setSavingCellKey(cellKey);
    try {
      await onQuickUpdateAttendance(payload);
      setOpenCellMenu(null);
      setConfirmResetCell(false);
    } catch {
      // Toast error ditangani oleh handler di App.jsx
    } finally {
      savingCellRef.current = false;
      setSavingCellKey('');
    }
  };

  const handleResetCell = async () => {
    if (!openCellMenu?.record?.id || !onQuickDeleteAttendance || savingCellKey || savingCellRef.current) {
      return;
    }
    if (!confirmResetCell) {
      setConfirmResetCell(true);
      return;
    }
    const cellKey = `${openCellMenu.emp.id}|${openCellMenu.iso}`;
    savingCellRef.current = true;
    setSavingCellKey(cellKey);
    try {
      await onQuickDeleteAttendance(openCellMenu.record);
      setOpenCellMenu(null);
      setConfirmResetCell(false);
    } catch {
      // Toast error ditangani oleh handler di App.jsx
    } finally {
      savingCellRef.current = false;
      setSavingCellKey('');
    }
  };

  // Indikator Fase 1 hanya untuk severity high/medium; info (mis. Tanpa GPS)
  // sengaja tidak ditandai di sel agar matriks tetap tenang.
  const getCellAnomaly = (employeeId, iso) => {
    if (!showAnomalyIndicators) return null;
    const record = recordByEmployeeDate.get(`${employeeId}|${iso}`);
    if (!record) return null;
    const details = getRecordAnomalyDetails(record, todayIso);
    const severity = details.some((detail) => detail.severity === 'high')
      ? 'high'
      : details.some((detail) => detail.severity === 'medium')
        ? 'medium'
        : null;
    if (!severity) return null;
    return { severity, label: details.map((detail) => detail.label).join(', ') };
  };

  function scrollMobileStripToIso(targetIso, smooth = true) {
    const strip = mobileStripRef.current;
    if (!strip || !targetIso) return;
    const chip = strip.querySelector(`[data-iso="${targetIso}"]`);
    if (!chip) return;

    const targetLeft = chip.offsetLeft - (strip.clientWidth - chip.offsetWidth) / 2;
    const maxScroll = Math.max(0, strip.scrollWidth - strip.clientWidth);
    const clampedLeft = Math.min(Math.max(0, targetLeft), maxScroll);
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    strip.scrollTo({
      left: clampedLeft,
      behavior: !smooth || prefersReducedMotion ? 'auto' : 'smooth',
    });
  }

  function scrollToToday(daysList, targetIso, smooth = true) {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    const todayIdx = daysList.findIndex((day) => day.iso === targetIso);
    if (todayIdx < 0) return;

    const stickyCol = wrapper.querySelector('th.col-employee');
    const stickyWidth = stickyCol ? stickyCol.offsetWidth : EMPLOYEE_COLUMN_WIDTH;
    const visibleDateWidth = Math.max(wrapper.clientWidth - stickyWidth, DAY_COLUMN_WIDTH);
    const todayColStart = todayIdx * DAY_COLUMN_WIDTH;
    // Pusatkan hari ini di area tanggal yang terlihat (di kanan kolom karyawan sticky).
    const rawTargetLeft = todayColStart - (visibleDateWidth - DAY_COLUMN_WIDTH) / 2;
    const targetLeft = Math.round(rawTargetLeft / DAY_COLUMN_WIDTH) * DAY_COLUMN_WIDTH;
    const maxScroll = Math.max(0, wrapper.scrollWidth - wrapper.clientWidth);
    const clampedLeft = Math.min(Math.max(0, targetLeft), maxScroll);
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    wrapper.scrollTo({
      left: clampedLeft,
      behavior: smooth && !prefersReducedMotion ? 'smooth' : 'auto',
    });
  }

  // Setiap kali periode berganti, arahkan scroll ke awal periode atau langsung ke kolom Hari Ini.
  useEffect(() => {
    const nextMobileIso = resolveMobileSelectedIso(days, todayIso);
    setSelectedMobileIso(nextMobileIso);
    const hasToday = days.some((day) => day.iso === todayIso);

    if (pendingScrollToTodayRef.current || hasToday) {
      pendingScrollToTodayRef.current = false;
      const rafId = requestAnimationFrame(() => {
        // Langsung posisikan tanpa animasi agar menu sel tidak tertutup event scroll
        // dan HR melihat kolom Hari Ini sejak render pertama.
        scrollToToday(days, todayIso, false);
        scrollMobileStripToIso(nextMobileIso, false);
      });
      return () => cancelAnimationFrame(rafId);
    }

    if (wrapperRef.current) wrapperRef.current.scrollLeft = 0;
    const stripRafId = requestAnimationFrame(() => scrollMobileStripToIso(nextMobileIso, false));
    return () => cancelAnimationFrame(stripRafId);
  }, [days, todayIso]);

  function handleShiftPeriod(delta) {
    pendingScrollToTodayRef.current = false;
    setMascotPopKey((prev) => prev + 1);
    onShiftPeriod(delta);
  }

  function handleResetPeriod() {
    setMascotPopKey((prev) => prev + 1);
    setTodayPopKey((prev) => prev + 1);

    if (days.some((day) => day.iso === todayIso)) {
      setSelectedMobileIso(todayIso);
      onResetPeriod();
      scrollToToday(days, todayIso);
      scrollMobileStripToIso(todayIso, true);
      return;
    }

    pendingScrollToTodayRef.current = true;
    onResetPeriod();
  }

  const activeMobileIso =
    days.length > 0 && days.some((day) => day.iso === selectedMobileIso)
      ? selectedMobileIso
      : days[0]?.iso || todayIso;

  const mobileEmployeeRows = useMemo(
    () =>
      employees.length > 0
        ? employees.map((emp) => ({
            emp,
            status: getEmployeeDayStatus(
              emp,
              activeMobileIso,
              requests,
              attendanceRecords,
              undefined,
              todayIso
            ),
          }))
        : [],
    [employees, activeMobileIso, requests, attendanceRecords, todayIso]
  );

  const mobileOfficeCounts = OFFICE_LIST.reduce((acc, office) => {
    acc[office.id] = mobileEmployeeRows.filter(({ emp, status }) => {
      if (HIDDEN_MOBILE_STATUS_CODES.has(status.code)) return false;
      const record = recordByEmployeeDate.get(`${emp.id}|${activeMobileIso}`);
      return matchesSelectedOffice(emp, record, office.id);
    }).length;
    return acc;
  }, {});

  const mobileAllWorkingCount = mobileEmployeeRows.filter(
    ({ status }) => !HIDDEN_MOBILE_STATUS_CODES.has(status.code)
  ).length;

  const mobileOfficeFilteredRows =
    selectedMobileOfficeId === 'all'
      ? mobileEmployeeRows
      : mobileEmployeeRows.filter(({ emp }) => {
          const record = recordByEmployeeDate.get(`${emp.id}|${activeMobileIso}`);
          return matchesSelectedOffice(emp, record, selectedMobileOfficeId);
        });

  const mobileDayCounts = mobileOfficeFilteredRows.reduce(
    (acc, { status }) => {
      if (status.code === 'present' || status.code === 'late') {
        acc.present += 1;
        if (status.code === 'late') acc.late += 1;
      } else if (status.code === 'off') acc.off += 1;
      else if (status.code === 'leave') acc.leave += 1;
      else if (status.code === 'sick') acc.sick += 1;
      else if (status.code === 'pending') acc.pending += 1;
      else if (status.code === 'absent') acc.absent += 1;
      return acc;
    },
    { present: 0, late: 0, off: 0, leave: 0, sick: 0, pending: 0, absent: 0 }
  );

  const mobileWorkingRows = mobileOfficeFilteredRows.filter(
    ({ status }) => !HIDDEN_MOBILE_STATUS_CODES.has(status.code)
  );

  const mobileNonWorkingRows = mobileOfficeFilteredRows.filter(({ status }) =>
    HIDDEN_MOBILE_STATUS_CODES.has(status.code)
  );

  const renderMobileRow = ({ emp, status }) => {
    const isQuietEmpty = status.code === 'not-yet' && status.label !== 'Belum';
    const anomaly = getCellAnomaly(emp.id, activeMobileIso);
    const record = recordByEmployeeDate.get(`${emp.id}|${activeMobileIso}`);
    const subtitle = getMobileRowSubtitle(emp, record);
    const isMenuOpenForRow = Boolean(
      openCellMenu && openCellMenu.emp.id === emp.id && openCellMenu.iso === activeMobileIso
    );
    return (
      <div key={emp.id} className="matrix-mobile-row">
        <div className="matrix-mobile-emp">
          <div className="avatar-circle" aria-hidden="true">
            <DefaultAvatar />
          </div>
          <div className="matrix-mobile-emp-text">
            <span className="matrix-emp-name" title={emp.name}>
              {emp.name}
            </span>
            <span className="matrix-emp-meta" title={subtitle}>
              {subtitle}
            </span>
          </div>
        </div>
        <div className="matrix-mobile-status-slot">
          {canEditCells && onQuickUpdateAttendance ? (
            <button
              type="button"
              className={`matrix-mobile-status-btn${isMenuOpenForRow ? ' is-open' : ''}`}
              aria-haspopup="menu"
              aria-expanded={isMenuOpenForRow}
              title={`Ubah status ${emp.name}`}
              onClick={(event) => openMenuForCell(event, emp, activeMobileIso, status.code)}
            >
              {isQuietEmpty ? (
                <span className="matrix-empty-dash" aria-label={status.label}>
                  —
                </span>
              ) : (
                <StatusBadge status={status.code} text={status.label} />
              )}
            </button>
          ) : isQuietEmpty ? (
            <span
              className="matrix-empty-dash"
              title={status.label}
              aria-label={status.label}
            >
              —
            </span>
          ) : (
            <StatusBadge status={status.code} text={status.label} />
          )}
          <AnomalyFlagIndicator anomaly={anomaly} />
        </div>
      </div>
    );
  };

  const selectedMobileOfficeName =
    selectedMobileOfficeId === 'all'
      ? ''
      : OFFICE_NAME_BY_ID.get(selectedMobileOfficeId) || '';

  const mobileDayHasStatus = useMemo(
    () =>
      employees.length > 0
        ? days.reduce((acc, day) => {
            acc[day.iso] = employees.some((emp) => {
              const st = getEmployeeDayStatus(
                emp,
                day.iso,
                requests,
                attendanceRecords,
                undefined,
                todayIso
              );
              return st.code !== 'not-yet';
            });
            return acc;
          }, {})
        : {},
    [employees, days, requests, attendanceRecords, todayIso]
  );

  return (
    <section className="panel matrix-panel" aria-label="Rekap Kehadiran dan Jadwal Karyawan">
      <div className="panel-header">
        <div className="matrix-title-group">
          <CalendarDateIcon bounceKey={mascotPopKey} todayDayNum={todayDayNum} />
          <div>
            <h2>Rekap Kehadiran &amp; Jadwal</h2>
            <p>
              Periode <strong>{periodLabel}</strong>
            </p>
          </div>
        </div>

        <div className="toolbar-controls">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => handleShiftPeriod(-1)}
            aria-label="Periode rekap sebelumnya"
          >
            <ChevronLeftIcon />
            <span>Sebelumnya</span>
          </button>
          <button type="button" className="btn btn-sm" onClick={handleResetPeriod}>
            Hari ini
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => handleShiftPeriod(1)}
            aria-label="Periode rekap berikutnya"
          >
            <span>Berikutnya</span>
            <ChevronRightIcon />
          </button>
        </div>
      </div>

      {employees.length === 0 ? (
        <div className="empty-state matrix-empty-state">
          <EmptyMatrixIllustration />
          <span>
            {hasDataError
              ? 'Data karyawan belum dapat dimuat. Periksa koneksi lalu gunakan tombol Coba Lagi di bagian atas.'
              : 'Belum ada karyawan. Tambahkan karyawan melalui tombol Tambah Karyawan di menu HR untuk mulai mencatat absensi.'}
          </span>
        </div>
      ) : (
        <>
          <div className="matrix-mobile-view" aria-label="Rekap kehadiran harian mobile">
            <div
              ref={mobileStripRef}
              className="matrix-mobile-strip"
              role="tablist"
              aria-label="Pilih tanggal rekap"
            >
              {days.map((day) => {
                const isSelected = day.iso === activeMobileIso;
                const isToday = day.iso === todayIso;
                const hasStatus = Boolean(mobileDayHasStatus[day.iso]);
                const chipClass = [
                  'matrix-mobile-chip',
                  isSelected ? 'is-selected' : '',
                  isToday ? 'is-today' : '',
                ]
                  .filter(Boolean)
                  .join(' ');

                return (
                  <button
                    key={day.iso}
                    type="button"
                    role="tab"
                    data-iso={day.iso}
                    aria-selected={isSelected}
                    title={formatFullDateId(day.iso)}
                    className={chipClass}
                    onClick={() => {
                      setSelectedMobileIso(day.iso);
                      scrollMobileStripToIso(day.iso, true);
                    }}
                  >
                    <span className="matrix-mobile-chip-day">{day.weekdayShort}</span>
                    <span className="matrix-mobile-chip-num">{day.dayNum}</span>
                    <span className="sr-only">, {formatFullDateId(day.iso)}</span>
                    <span
                      className={`matrix-mobile-chip-dot${hasStatus ? ' has-status' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>

            <div className="matrix-mobile-summary">
              <div className="matrix-mobile-summary-head">
                <strong>{formatFullDateId(activeMobileIso)}</strong>
                {activeMobileIso === todayIso && (
                  <span className="matrix-mobile-today-tag">Hari ini</span>
                )}
              </div>
              <div className="matrix-mobile-summary-bottom">
                <div className="matrix-mobile-summary-pills">
                  {mobileDayCounts.present > 0 && (
                    <StatusBadge
                      status="present"
                      text={`${mobileDayCounts.present} Hadir${
                        mobileDayCounts.late > 0
                          ? ` (termasuk ${mobileDayCounts.late} Terlambat)`
                          : ''
                      }`}
                    />
                  )}
                  {mobileDayCounts.off > 0 && (
                    <StatusBadge status="off" text={`${mobileDayCounts.off} OFF`} />
                  )}
                  {mobileDayCounts.leave > 0 && (
                    <StatusBadge status="leave" text={`${mobileDayCounts.leave} Cuti / Izin`} />
                  )}
                  {mobileDayCounts.sick > 0 && (
                    <StatusBadge status="sick" text={`${mobileDayCounts.sick} Sakit`} />
                  )}
                  {mobileDayCounts.absent > 0 && (
                    <StatusBadge status="absent" text={`${mobileDayCounts.absent} Tidak Hadir`} />
                  )}
                  {mobileDayCounts.pending > 0 && (
                    <StatusBadge status="pending" text={`${mobileDayCounts.pending} Menunggu`} />
                  )}
                  {mobileDayCounts.present === 0 &&
                    mobileDayCounts.off === 0 &&
                    mobileDayCounts.leave === 0 &&
                    mobileDayCounts.sick === 0 &&
                    mobileDayCounts.absent === 0 &&
                    mobileDayCounts.pending === 0 && (
                      <span className="matrix-mobile-stat matrix-mobile-stat--empty">
                        Belum ada catatan
                      </span>
                    )}
                </div>

                <div ref={officeMenuRef} className="matrix-mobile-office-filter">
                  <button
                    type="button"
                    className={`matrix-mobile-office-btn${
                      selectedMobileOfficeId !== 'all' ? ' is-active' : ''
                    }`}
                    aria-haspopup="listbox"
                    aria-expanded={isOfficeMenuOpen}
                    onClick={() => setIsOfficeMenuOpen((open) => !open)}
                  >
                    <MapPinIcon />
                    <span>{selectedMobileOfficeName || 'Filter Kantor'}</span>
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>

                  {isOfficeMenuOpen && (
                    <div
                      className="matrix-mobile-office-menu"
                      role="listbox"
                      aria-label="Pilih kantor untuk menyaring absensi"
                    >
                      <button
                        type="button"
                        role="option"
                        aria-selected={selectedMobileOfficeId === 'all'}
                        className={`matrix-mobile-office-option${
                          selectedMobileOfficeId === 'all' ? ' is-selected' : ''
                        }`}
                        onClick={() => {
                          setSelectedMobileOfficeId('all');
                          setIsOfficeMenuOpen(false);
                        }}
                      >
                        <span>Semua Kantor</span>
                        <span className="matrix-mobile-office-count">{mobileAllWorkingCount}</span>
                      </button>
                      {OFFICE_LIST.map((office) => {
                        const isSelected = selectedMobileOfficeId === office.id;
                        return (
                          <button
                            key={office.id}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            className={`matrix-mobile-office-option${
                              isSelected ? ' is-selected' : ''
                            }`}
                            onClick={() => {
                              setSelectedMobileOfficeId(office.id);
                              setIsOfficeMenuOpen(false);
                            }}
                          >
                            <span>{office.name}</span>
                            <span className="matrix-mobile-office-count">
                              {mobileOfficeCounts[office.id] || 0}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="matrix-mobile-list">
              {mobileWorkingRows.length === 0 ? (
                <div className="empty-state">
                  {selectedMobileOfficeId !== 'all'
                    ? `Belum ada karyawan tercatat di ${selectedMobileOfficeName} pada tanggal ini.`
                    : 'Tidak ada karyawan yang terjadwal bekerja pada tanggal ini.'}
                </div>
              ) : (
                mobileWorkingRows.map(renderMobileRow)
              )}
            </div>

            {mobileNonWorkingRows.length > 0 && (
              <>
                <p className="matrix-mobile-group-label">
                  OFF / Cuti / Sakit / Tidak Hadir · {mobileNonWorkingRows.length}
                </p>
                <div className="matrix-mobile-list matrix-mobile-list--muted">
                  {mobileNonWorkingRows.map(renderMobileRow)}
                </div>
              </>
            )}
          </div>

          <div
            ref={wrapperRef}
            className="matrix-wrapper"
            role="region"
            aria-label={`Matriks kehadiran periode ${periodLabel}, geser horizontal untuk melihat tanggal lainnya`}
            tabIndex={0}
          >
          <table
            className="matrix-table"
            style={{
              width: `${EMPLOYEE_COLUMN_WIDTH + days.length * DAY_COLUMN_WIDTH}px`,
            }}
          >
            <colgroup>
              <col style={{ width: `${EMPLOYEE_COLUMN_WIDTH}px` }} />
              {days.map((day) => (
                <col key={day.iso} style={{ width: `${DAY_COLUMN_WIDTH}px` }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th className="col-employee">Karyawan</th>
                {days.map((day) => {
                  const isToday = day.iso === todayIso;
                  return (
                    <th key={day.iso} className={isToday ? 'is-today' : ''}>
                      <div className="matrix-day-head">
                        <span className="matrix-day-weekday">{day.weekdayShort}</span>
                        <span
                          key={isToday ? `today-${todayPopKey}` : undefined}
                          className="matrix-day-num"
                        >
                          {day.dayNum}
                        </span>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {employees.map((emp) => (
                <tr key={emp.id}>
                  <td className="col-employee">
                    <div className="matrix-emp-cell">
                      <div className="avatar-circle" aria-hidden="true">
                        <DefaultAvatar />
                      </div>
                      <div className="matrix-emp-info">
                        <span className="matrix-emp-name" title={emp.name}>
                          {emp.name}
                        </span>
                        <span className="matrix-emp-meta" title={emp.division}>
                          {emp.division}
                        </span>
                      </div>
                    </div>
                  </td>
                  {days.map((day) => {
                    const isToday = day.iso === todayIso;
                    const status = getEmployeeDayStatus(
                      emp,
                      day.iso,
                      requests,
                      attendanceRecords,
                      undefined,
                      todayIso
                    );
                    const isQuietEmpty = status.code === 'not-yet' && status.label !== 'Belum';
                    const anomaly = getCellAnomaly(emp.id, day.iso);
                    const cellTintClass =
                      !isQuietEmpty && status.code !== 'not-yet'
                        ? `matrix-td--${status.code}`
                        : '';
                    const isMenuOpen = Boolean(
                      openCellMenu &&
                        openCellMenu.emp.id === emp.id &&
                        openCellMenu.iso === day.iso
                    );
                    const isSavingCell = savingCellKey === `${emp.id}|${day.iso}`;
                    const cellContent = isQuietEmpty ? (
                      <span
                        className="matrix-empty-dash"
                        title={status.label}
                        aria-label={status.label}
                      >
                        —
                      </span>
                    ) : (
                      <span
                        className={`matrix-cell-label${
                          status.code === 'not-yet' ? ' matrix-cell-label--not-yet' : ''
                        }`}
                      >
                        <StatusDoodleIcon code={status.code} />
                        <span>{status.label}</span>
                        <AnomalyFlagIndicator anomaly={anomaly} />
                      </span>
                    );
                    const tdClassName = [
                      isToday ? 'is-today' : '',
                      cellTintClass,
                      canEditCells ? 'matrix-td--editable' : '',
                    ]
                      .filter(Boolean)
                      .join(' ');
                    return (
                      <td key={day.iso} className={tdClassName}>
                        {canEditCells && onQuickUpdateAttendance ? (
                          <button
                            type="button"
                            className={`matrix-cell-trigger${isMenuOpen ? ' is-open' : ''}${
                              isSavingCell ? ' is-saving' : ''
                            }`}
                            aria-haspopup="menu"
                            aria-expanded={isMenuOpen}
                            title={`Klik untuk ubah status ${emp.name} (${formatShortDateId(day.iso)})`}
                            disabled={isSavingCell}
                            onClick={(event) => openMenuForCell(event, emp, day.iso, status.code)}
                          >
                            {cellContent}
                          </button>
                        ) : (
                          cellContent
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}

      <div className="matrix-legend" aria-label="Keterangan status">
        <span className="legend-item">
          <span className="matrix-legend-swatch matrix-legend-swatch--present" aria-hidden="true" />
          <span>Hadir (Pagi / Sore)</span>
        </span>
        <span className="legend-item">
          <span className="matrix-legend-swatch matrix-legend-swatch--late" aria-hidden="true" />
          <span>Terlambat</span>
        </span>
        <span className="legend-item">
          <span className="matrix-legend-swatch matrix-legend-swatch--off" aria-hidden="true" />
          <span>OFF / Libur</span>
        </span>
        <span className="legend-item">
          <span className="matrix-legend-swatch matrix-legend-swatch--leave" aria-hidden="true" />
          <span>Cuti / Izin</span>
        </span>
        <span className="legend-item">
          <span className="matrix-legend-swatch matrix-legend-swatch--sick" aria-hidden="true" />
          <span>Sakit</span>
        </span>
        <span className="legend-item">
          <span className="matrix-legend-swatch matrix-legend-swatch--absent" aria-hidden="true" />
          <span>Tidak Hadir</span>
        </span>
        <span className="legend-item">
          <span className="matrix-legend-swatch matrix-legend-swatch--pending" aria-hidden="true" />
          <span>Menunggu</span>
        </span>
        <span className="legend-item">
          <span className="matrix-legend-swatch matrix-legend-swatch--not-yet" aria-hidden="true" />
          <span>Belum</span>
        </span>
        <span className="legend-item">
          <span className="matrix-empty-dash" aria-hidden="true">
            —
          </span>
          <span>Belum dicatat / Terjadwal</span>
        </span>
      </div>

      {openCellMenu && (
        <div
          ref={cellMenuRef}
          className="matrix-cell-menu"
          role="menu"
          aria-label={`Ubah status ${openCellMenu.emp.name} tanggal ${formatShortDateId(openCellMenu.iso)}`}
          style={{ top: `${openCellMenu.top}px`, left: `${openCellMenu.left}px` }}
        >
          <div className="matrix-cell-menu-header">
            <strong title={openCellMenu.emp.name}>{openCellMenu.emp.name}</strong>
            <span>{formatFullDateId(openCellMenu.iso)}</span>
          </div>
          <div className="matrix-cell-menu-list">
            {MATRIX_QUICK_STATUS_OPTIONS.map((option) => {
              const isCurrent =
                option.status === 'Hadir'
                  ? openCellMenu.record?.status === 'Hadir' &&
                    getPresentShiftLabel(openCellMenu.record) === option.label
                  : option.status === 'Terlambat'
                    ? openCellMenu.record?.status === 'Terlambat' &&
                      (openCellMenu.record?.shiftId === option.shiftId ||
                        getPresentShiftLabel(openCellMenu.record) === option.shiftLabel)
                    : openCellMenu.record?.status === option.status;
              const isBusy =
                savingCellKey === `${openCellMenu.emp.id}|${openCellMenu.iso}`;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isCurrent}
                  className={`matrix-cell-menu-item${isCurrent ? ' is-active' : ''}`}
                  disabled={isBusy}
                  onClick={() => handleSelectCellStatus(option)}
                >
                  <span
                    className={`matrix-cell-menu-dot matrix-legend-swatch--${option.code}`}
                    aria-hidden="true"
                  />
                  <span>{option.label}</span>
                  {isCurrent && (
                    <span className="matrix-cell-menu-check" aria-hidden="true">
                      ✓
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="matrix-cell-menu-divider" />
          <button
            type="button"
            role="menuitem"
            className="matrix-cell-menu-item matrix-cell-menu-item--danger"
            disabled={
              !openCellMenu.record?.id ||
              !onQuickDeleteAttendance ||
              savingCellKey === `${openCellMenu.emp.id}|${openCellMenu.iso}`
            }
            onClick={handleResetCell}
          >
            <span>
              {openCellMenu.record?.id
                ? confirmResetCell
                  ? 'Yakin? Ketuk Lagi untuk Hapus'
                  : 'Hapus / Reset'
                : 'Sudah Default'}
            </span>
          </button>
        </div>
      )}
    </section>
  );
}
