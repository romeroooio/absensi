import { getWitaParts } from '../../services/attendanceService.js';

export const CHECKIN_OPEN_BEFORE_MINUTES = 30;
export const CHECKIN_CLOSE_AFTER_MINUTES = 30;
export const LATE_GRACE_MINUTES = 30;
export const CHECKOUT_EARLY_TOLERANCE_MINUTES = 0;

export const SHIFT_CODE_META = {
  pagi: {
    code: 'pagi',
    name: 'Pagi',
    sortOrder: 1,
    defaultStartTime: '08:00',
    defaultEndTime: '15:30',
  },
  mid: {
    code: 'mid',
    name: 'Mid',
    sortOrder: 2,
    defaultStartTime: '10:00',
    defaultEndTime: '18:00',
  },
  sore: {
    code: 'sore',
    name: 'Sore',
    sortOrder: 3,
    defaultStartTime: '15:00',
    defaultEndTime: '22:00',
  },
  'pagi-sore': {
    code: 'pagi-sore',
    name: 'Pagi dan Sore',
    sortOrder: 4,
    defaultStartTime: '08:00',
    defaultEndTime: '22:00',
  },
};

function normalizeHHMM(value) {
  if (!value) return null;
  const trimmed = String(value).trim().slice(0, 5);
  return /^\d{2}:\d{2}$/.test(trimmed) ? trimmed : null;
}

export function buildShiftLabel(shiftCode, startTime, endTime) {
  const meta = SHIFT_CODE_META[shiftCode];
  const name = meta ? meta.name : String(shiftCode || '').trim();
  const start = normalizeHHMM(startTime);
  const end = normalizeHHMM(endTime);
  if (!start || !end) return name;
  return `${name} (${start.replace(':', '.')}–${end.replace(':', '.')})`;
}

export const OFFICE_LIST = [
  { id: 'tanah-lot-1', name: 'Tanah Lot 1' },
  { id: 'tanah-lot-2', name: 'Tanah Lot 2' },
  { id: 'sanur', name: 'Sanur' },
  { id: 'tanjung-benoa', name: 'Tanjung Benoa' },
  { id: 'ks-square', name: 'KS Square' },
  { id: 'semat', name: 'Semat' },
];

export const OFFICE_SHIFTS_BY_OFFICE = {
  'tanah-lot-1': [
    { id: 'pagi', code: 'pagi', label: 'Pagi (08.00–15.30)', startTime: '08:00', checkoutTime: '15:30' },
    { id: 'sore', code: 'sore', label: 'Sore (11.30–19.00)', startTime: '11:30', checkoutTime: '19:00' },
    {
      id: 'pagi-sore',
      code: 'pagi-sore',
      label: 'Pagi dan Sore (08.00–19.00)',
      startTime: '08:00',
      checkoutTime: '19:00',
    },
  ],
  'tanah-lot-2': [
    {
      id: 'sore',
      code: 'sore',
      label: 'Sore (11.00–19.00)',
      startTime: '11:00',
      checkoutTime: '19:00',
      checkoutOpenTime: '18:40',
    },
  ],
  sanur: [
    { id: 'pagi', code: 'pagi', label: 'Pagi (07.00–15.00)', startTime: '07:00', checkoutTime: '15:00' },
  ],
  'tanjung-benoa': [
    { id: 'pagi', code: 'pagi', label: 'Pagi (08.00–15.30)', startTime: '08:00', checkoutTime: '15:30' },
    {
      id: 'sore',
      code: 'sore',
      label: 'Sore (15.30–23.00)',
      startTime: '15:30',
      checkoutTime: '23:00',
      weekendCheckoutTime: '22:00',
    },
    {
      id: 'pagi-sore',
      code: 'pagi-sore',
      label: 'Pagi dan Sore (08.00–23.00)',
      startTime: '08:00',
      checkoutTime: '23:00',
      weekendCheckoutTime: '22:00',
    },
  ],
  'ks-square': [
    { id: 'pagi', code: 'pagi', label: 'Pagi (08.00–15.30)', startTime: '08:00', checkoutTime: '15:30' },
    { id: 'sore', code: 'sore', label: 'Sore (14.30–22.00)', startTime: '14:30', checkoutTime: '22:00' },
    {
      id: 'pagi-sore',
      code: 'pagi-sore',
      label: 'Pagi dan Sore (08.00–22.00)',
      startTime: '08:00',
      checkoutTime: '22:00',
    },
  ],
  semat: [
    { id: 'pagi', code: 'pagi', label: 'Pagi (08.00–15.30)', startTime: '08:00', checkoutTime: '15:30' },
    { id: 'mid', code: 'mid', label: 'Mid (10.00–18.00)', startTime: '10:00', checkoutTime: '18:00' },
    { id: 'sore', code: 'sore', label: 'Sore (15.30–23.00)', startTime: '15:30', checkoutTime: '23:00' },
    {
      id: 'pagi-sore',
      code: 'pagi-sore',
      label: 'Pagi dan Sore (08.00–23.00)',
      startTime: '08:00',
      checkoutTime: '23:00',
    },
  ],
};

function normalizeOfficeToken(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-');
}

export function resolveOfficeFromLocation(
  search = typeof window !== 'undefined' ? window.location.search : '',
  offices = OFFICE_LIST
) {
  try {
    const params = new URLSearchParams(search);
    const raw = (params.get('kantor') || params.get('office') || '').trim();
    if (!raw) return null;

    const targetToken = normalizeOfficeToken(raw);
    const list = Array.isArray(offices) && offices.length > 0 ? offices : OFFICE_LIST;
    return (
      list.find(
        (office) =>
          normalizeOfficeToken(office.id) === targetToken ||
          normalizeOfficeToken(office.name) === targetToken
      ) || null
    );
  } catch {
    return null;
  }
}

export function isWitaWeekend(dateObj = new Date()) {
  const { year, month, day } = getWitaParts(dateObj);
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return dow === 0 || dow === 6;
}

function resolveShiftForDate(shift, dateObj = new Date()) {
  if (!shift) return null;
  const isWeekend = isWitaWeekend(dateObj);
  const weekendEnd = normalizeHHMM(shift.weekendCheckoutTime);
  const checkinOpenTime = normalizeHHMM(shift.checkinOpenTime);
  const checkinCloseTime = normalizeHHMM(shift.checkinCloseTime);
  const checkoutOpenTime = normalizeHHMM(shift.checkoutOpenTime);
  const weekendCheckoutOpenTime = normalizeHHMM(shift.weekendCheckoutOpenTime);
  const checkoutCloseTime = normalizeHHMM(shift.checkoutCloseTime);
  const baseCheckoutTime = normalizeHHMM(shift.checkoutTime);
  const effectiveCheckoutTime = weekendEnd && isWeekend ? weekendEnd : baseCheckoutTime;
  const updatedLabel =
    weekendEnd && isWeekend
      ? String(shift.label || '').replace(/–\d{2}\.\d{2}\)/, `–${weekendEnd.replace(':', '.')})`)
      : shift.label;
  const effectiveCheckoutOpenTime =
    isWeekend && weekendCheckoutOpenTime
      ? weekendCheckoutOpenTime
      : isWeekend && weekendEnd
        ? weekendEnd
        : checkoutOpenTime || effectiveCheckoutTime;

  return {
    ...shift,
    isActive: shift.isActive !== false,
    checkoutTime: effectiveCheckoutTime,
    ...(weekendEnd ? { weekendCheckoutTime: weekendEnd } : {}),
    checkinOpenTime,
    checkinCloseTime,
    checkoutOpenTime,
    weekendCheckoutOpenTime,
    checkoutCloseTime,
    effectiveCheckoutOpenTime,
    label: updatedLabel,
  };
}

export function getShiftsForOffice(
  officeId,
  dbShifts = [],
  nowDate = new Date(),
  { includeInactive = false } = {}
) {
  if (!officeId) return [];
  const localShifts = OFFICE_SHIFTS_BY_OFFICE[officeId] || [];
  const matchingDbShifts = Array.isArray(dbShifts)
    ? dbShifts.filter((shift) => shift.officeId === officeId)
    : [];

  if (matchingDbShifts.length > 0) {
    const resolved = matchingDbShifts.map((shift) => {
      const localMatch = localShifts.find(
        (item) => item.code === shift.shiftCode || item.id === shift.shiftCode
      );
      const weekendCheckoutTime =
        shift.weekendEndTime !== undefined
          ? normalizeHHMM(shift.weekendEndTime)
          : localMatch?.weekendCheckoutTime || null;
      return resolveShiftForDate(
        {
          id: shift.shiftCode,
          code: shift.shiftCode,
          label: shift.label,
          startTime: normalizeHHMM(shift.startTime) || '',
          checkoutTime: normalizeHHMM(shift.endTime) || '',
          isActive: shift.isActive !== false,
          checkinOpenTime: normalizeHHMM(shift.checkinOpenTime),
          checkinCloseTime: normalizeHHMM(shift.checkinCloseTime),
          checkoutOpenTime: normalizeHHMM(shift.checkoutOpenTime),
          weekendCheckoutOpenTime: normalizeHHMM(shift.weekendCheckoutOpenTime),
          checkoutCloseTime: normalizeHHMM(shift.checkoutCloseTime),
          ...(weekendCheckoutTime ? { weekendCheckoutTime } : {}),
        },
        nowDate
      );
    });
    return includeInactive ? resolved : resolved.filter((shift) => shift.isActive !== false);
  }

  const resolvedLocal = localShifts.map((shift) => resolveShiftForDate(shift, nowDate));
  return includeInactive
    ? resolvedLocal
    : resolvedLocal.filter((shift) => shift.isActive !== false);
}

export function getShiftByCode(
  officeId,
  shiftCode,
  dbShifts = [],
  nowDate = new Date(),
  { includeInactive = true } = {}
) {
  if (!officeId || !shiftCode) return null;
  const shifts = getShiftsForOffice(officeId, dbShifts, nowDate, { includeInactive });
  return shifts.find((shift) => shift.id === shiftCode || shift.code === shiftCode) || null;
}

export function formatTimeHHMM(dateObj = new Date()) {
  const { hour, minute } = getWitaParts(dateObj);
  const h = String(hour).padStart(2, '0');
  const m = String(minute).padStart(2, '0');
  return `${h}:${m}`;
}

export function formatCountdownDuration(totalMinutes) {
  const mins = Math.max(0, Math.round(Number(totalMinutes) || 0));
  if (mins <= 0) return '';
  const hours = Math.floor(mins / 60);
  const remainder = mins % 60;
  if (hours > 0 && remainder > 0) return `${hours} jam ${remainder} menit`;
  if (hours > 0) return `${hours} jam`;
  return `${remainder} menit`;
}

function formatMinutesHHMM(totalMinutes) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = String(Math.floor(clamped / 60)).padStart(2, '0');
  const m = String(clamped % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function formatMinutesDisplay(totalMinutes) {
  return formatMinutesHHMM(totalMinutes).replace(':', '.');
}

export function getCheckInAvailability(
  shiftOrCode,
  nowDate = new Date(),
  officeId = null,
  dbShifts = []
) {
  const shift =
    shiftOrCode && typeof shiftOrCode === 'object'
      ? resolveShiftForDate(shiftOrCode, nowDate)
      : getShiftByCode(officeId, shiftOrCode, dbShifts, nowDate, { includeInactive: true });

  if (!shift || !shift.startTime) {
    return {
      canCheckIn: false,
      reason: 'schedule_pending',
      openTime: null,
      closeTime: null,
      message: 'Jadwal check-in untuk shift ini tidak tersedia.',
    };
  }

  if (shift.isActive === false) {
    return {
      canCheckIn: false,
      reason: 'inactive',
      openTime: null,
      closeTime: null,
      message: 'Shift ini sedang ditutup oleh Manajer/HR.',
    };
  }

  const [startH, startM] = String(shift.startTime).split(':').map(Number);
  const startMinutes = startH * 60 + startM;
  const customOpen = normalizeHHMM(shift.checkinOpenTime);
  const customClose = normalizeHHMM(shift.checkinCloseTime);
  const openMinutes = customOpen
    ? Number(customOpen.slice(0, 2)) * 60 + Number(customOpen.slice(3, 5))
    : Math.max(0, startMinutes - CHECKIN_OPEN_BEFORE_MINUTES);
  const closeMinutes = customClose
    ? Number(customClose.slice(0, 2)) * 60 + Number(customClose.slice(3, 5))
    : Math.min(23 * 60 + 59, startMinutes + CHECKIN_CLOSE_AFTER_MINUTES);
  const { hour: nowHour, minute: nowMinute } = getWitaParts(nowDate);
  const nowMinutes = nowHour * 60 + nowMinute;

  const openTime = formatMinutesHHMM(openMinutes);
  const closeTime = formatMinutesHHMM(closeMinutes);
  const openDisplay = formatMinutesDisplay(openMinutes);
  const closeDisplay = formatMinutesDisplay(closeMinutes);

  if (nowMinutes < openMinutes) {
    return {
      canCheckIn: false,
      reason: 'too_early',
      openTime,
      closeTime,
      message: `Check-in shift ini baru dibuka pukul ${openDisplay} (batas tutup pukul ${closeDisplay}).`,
    };
  }

  if (nowMinutes > closeMinutes) {
    return {
      canCheckIn: false,
      reason: 'closed',
      openTime,
      closeTime,
      message: `Check-in shift ${shift.label} ditutup pukul ${closeDisplay}. Ajukan Izin Terlambat untuk persetujuan HR.`,
    };
  }

  return {
    canCheckIn: true,
    reason: 'ready',
    openTime,
    closeTime,
    message: `Jendela check-in aktif hingga pukul ${closeDisplay}.`,
  };
}

export function getCheckoutAvailability(shiftOrCode, nowDate = new Date(), officeId = null, dbShifts = []) {
  const shift =
    shiftOrCode && typeof shiftOrCode === 'object'
      ? resolveShiftForDate(shiftOrCode, nowDate)
      : getShiftByCode(officeId, shiftOrCode, dbShifts, nowDate, { includeInactive: true });

  if (!shift || !shift.checkoutTime) {
    return {
      canCheckout: false,
      reason: 'schedule_pending',
      checkoutTime: null,
      unlockTime: null,
      closeTime: null,
      message: 'Jadwal check-out untuk shift ini tidak tersedia.',
    };
  }

  const { hour: nowHour, minute: nowMinute } = getWitaParts(nowDate);
  const nowMinutes = nowHour * 60 + nowMinute;
  const unlockSource = normalizeHHMM(shift.effectiveCheckoutOpenTime || shift.checkoutTime);
  const [unlockH, unlockM] = String(unlockSource || shift.checkoutTime).split(':').map(Number);
  const rawUnlockMinutes = unlockH * 60 + unlockM;
  const unlockMinutes = Math.max(0, rawUnlockMinutes - CHECKOUT_EARLY_TOLERANCE_MINUTES);
  const customClose = normalizeHHMM(shift.checkoutCloseTime);
  const closeMinutes = customClose
    ? Number(customClose.slice(0, 2)) * 60 + Number(customClose.slice(3, 5))
    : 23 * 60 + 59;
  const unlockTime = formatMinutesHHMM(unlockMinutes);
  const closeTime = formatMinutesHHMM(closeMinutes);
  const unlockDisplay = formatMinutesDisplay(unlockMinutes);
  const closeDisplay = formatMinutesDisplay(closeMinutes);

  if (nowMinutes < unlockMinutes) {
    return {
      canCheckout: false,
      reason: 'locked_until_time',
      checkoutTime: shift.checkoutTime,
      unlockTime,
      closeTime,
      message: `Tombol Check-out terkunci sampai pukul ${unlockDisplay} WITA.`,
    };
  }

  if (nowMinutes > closeMinutes) {
    return {
      canCheckout: false,
      reason: 'closed',
      checkoutTime: shift.checkoutTime,
      unlockTime,
      closeTime,
      message: `Batas waktu check-out shift ini sudah tutup pukul ${closeDisplay} WITA. Hubungi Manajer/HR.`,
    };
  }

  return {
    canCheckout: true,
    reason: 'ready',
    checkoutTime: shift.checkoutTime,
    unlockTime,
    closeTime,
    message: customClose
      ? `Check-out tersedia pukul ${unlockDisplay}–${closeDisplay} WITA.`
      : `Check-out sudah tersedia sejak pukul ${unlockDisplay} WITA.`,
  };
}
