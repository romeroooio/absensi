import { getWitaParts } from '../../services/attendanceService.js';

export const CHECKIN_OPEN_BEFORE_MINUTES = 10;
export const CHECKIN_CLOSE_AFTER_MINUTES = 30;
export const LATE_GRACE_MINUTES = 30;
export const CHECKOUT_EARLY_TOLERANCE_MINUTES = 20;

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
    { id: 'pagi', code: 'pagi', label: 'Pagi (08.00–16.00)', startTime: '08:00', checkoutTime: '16:00' },
    { id: 'sore', code: 'sore', label: 'Sore (11.00–19.00)', startTime: '11:00', checkoutTime: '19:00' },
    {
      id: 'pagi-sore',
      code: 'pagi-sore',
      label: 'Pagi dan Sore (08.00–19.00)',
      startTime: '08:00',
      checkoutTime: '19:00',
    },
  ],
  'tanah-lot-2': [
    { id: 'sore', code: 'sore', label: 'Sore (11.00–19.00)', startTime: '11:00', checkoutTime: '19:00' },
  ],
  sanur: [
    { id: 'pagi', code: 'pagi', label: 'Pagi (07.00–15.00)', startTime: '07:00', checkoutTime: '15:00' },
  ],
  'tanjung-benoa': [
    { id: 'pagi', code: 'pagi', label: 'Pagi (08.00–16.00)', startTime: '08:00', checkoutTime: '16:00' },
    {
      id: 'sore',
      code: 'sore',
      label: 'Sore (15.00–23.00)',
      startTime: '15:00',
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
    { id: 'pagi', code: 'pagi', label: 'Pagi (08.00–16.00)', startTime: '08:00', checkoutTime: '16:00' },
    { id: 'sore', code: 'sore', label: 'Sore (15.00–22.00)', startTime: '15:00', checkoutTime: '22:00' },
    {
      id: 'pagi-sore',
      code: 'pagi-sore',
      label: 'Pagi dan Sore (08.00–22.00)',
      startTime: '08:00',
      checkoutTime: '22:00',
    },
  ],
  semat: [
    { id: 'pagi', code: 'pagi', label: 'Pagi (08.00–16.00)', startTime: '08:00', checkoutTime: '16:00' },
    { id: 'mid', code: 'mid', label: 'Mid (10.00–18.00)', startTime: '10:00', checkoutTime: '18:00' },
    { id: 'sore', code: 'sore', label: 'Sore (15.00–22.00)', startTime: '15:00', checkoutTime: '22:00' },
    {
      id: 'pagi-sore',
      code: 'pagi-sore',
      label: 'Pagi dan Sore (08.00–22.00)',
      startTime: '08:00',
      checkoutTime: '22:00',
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
  const weekendEnd = shift.weekendCheckoutTime
    ? String(shift.weekendCheckoutTime).slice(0, 5)
    : null;
  if (weekendEnd && isWitaWeekend(dateObj)) {
    const endDisplay = weekendEnd.replace(':', '.');
    const updatedLabel = String(shift.label || '').replace(/–\d{2}\.\d{2}\)/, `–${endDisplay})`);
    return {
      ...shift,
      checkoutTime: weekendEnd,
      label: updatedLabel,
    };
  }
  return shift;
}

export function getShiftsForOffice(officeId, dbShifts = [], nowDate = new Date()) {
  if (!officeId) return [];
  const localShifts = OFFICE_SHIFTS_BY_OFFICE[officeId] || [];
  const matchingDbShifts = Array.isArray(dbShifts)
    ? dbShifts.filter((shift) => shift.officeId === officeId)
    : [];

  if (matchingDbShifts.length > 0) {
    return matchingDbShifts.map((shift) => {
      const localMatch = localShifts.find(
        (item) => item.code === shift.shiftCode || item.id === shift.shiftCode
      );
      const weekendCheckoutTime =
        shift.weekendEndTime !== undefined
          ? shift.weekendEndTime
            ? String(shift.weekendEndTime).slice(0, 5)
            : null
          : localMatch?.weekendCheckoutTime || null;
      return resolveShiftForDate(
        {
          id: shift.shiftCode,
          code: shift.shiftCode,
          label: shift.label,
          startTime: String(shift.startTime || '').slice(0, 5),
          checkoutTime: String(shift.endTime || '').slice(0, 5),
          ...(weekendCheckoutTime ? { weekendCheckoutTime } : {}),
        },
        nowDate
      );
    });
  }

  return localShifts.map((shift) => resolveShiftForDate(shift, nowDate));
}

export function getShiftByCode(officeId, shiftCode, dbShifts = [], nowDate = new Date()) {
  if (!officeId || !shiftCode) return null;
  const shifts = getShiftsForOffice(officeId, dbShifts, nowDate);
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
      ? shiftOrCode
      : getShiftByCode(officeId, shiftOrCode, dbShifts);

  if (!shift || !shift.startTime) {
    return {
      canCheckIn: false,
      reason: 'schedule_pending',
      openTime: null,
      closeTime: null,
      message: 'Jadwal check-in untuk shift ini tidak tersedia.',
    };
  }

  const [startH, startM] = String(shift.startTime).split(':').map(Number);
  const startMinutes = startH * 60 + startM;
  const openMinutes = Math.max(0, startMinutes - CHECKIN_OPEN_BEFORE_MINUTES);
  const closeMinutes = Math.min(23 * 60 + 59, startMinutes + CHECKIN_CLOSE_AFTER_MINUTES);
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
      message: `Check-in shift ${shift.label} ditutup pukul ${closeDisplay} (maksimal ${CHECKIN_CLOSE_AFTER_MINUTES} menit setelah jam mulai). Ajukan Izin Terlambat untuk persetujuan HR.`,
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
      : getShiftByCode(officeId, shiftOrCode, dbShifts, nowDate);

  if (!shift || !shift.checkoutTime) {
    return {
      canCheckout: false,
      reason: 'schedule_pending',
      checkoutTime: null,
      unlockTime: null,
      message: 'Jadwal check-out untuk shift ini tidak tersedia.',
    };
  }

  const [targetH, targetM] = String(shift.checkoutTime).split(':').map(Number);
  const { hour: nowHour, minute: nowMinute } = getWitaParts(nowDate);
  const nowMinutes = nowHour * 60 + nowMinute;
  const targetMinutes = targetH * 60 + targetM;
  const unlockMinutes = Math.max(0, targetMinutes - CHECKOUT_EARLY_TOLERANCE_MINUTES);
  const unlockTime = formatMinutesHHMM(unlockMinutes);
  const unlockDisplay = formatMinutesDisplay(unlockMinutes);
  const targetDisplay = String(shift.checkoutTime).slice(0, 5).replace(':', '.');

  if (nowMinutes >= unlockMinutes) {
    return {
      canCheckout: true,
      reason: 'ready',
      checkoutTime: shift.checkoutTime,
      unlockTime,
      message: `Check-out sudah tersedia sejak pukul ${unlockDisplay} (toleransi ${CHECKOUT_EARLY_TOLERANCE_MINUTES} menit sebelum pukul ${targetDisplay}).`,
    };
  }

  return {
    canCheckout: false,
    reason: 'locked_until_time',
    checkoutTime: shift.checkoutTime,
    unlockTime,
    message: `Tombol Check-out terkunci sampai pukul ${unlockDisplay} (${CHECKOUT_EARLY_TOLERANCE_MINUTES} menit sebelum pukul ${targetDisplay}).`,
  };
}
