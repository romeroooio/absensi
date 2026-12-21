export function parseIsoDate(dateStr) {
  const text = String(dateStr ?? '').slice(0, 10);
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return new Date(NaN);
  const [, year, month, day] = match.map(Number);
  return new Date(year, month - 1, day);
}

export function formatIsoDate(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const WITA_TIME_ZONE = 'Asia/Makassar';
const witaFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: WITA_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

/** Bagian tanggal/jam (WITA) dari sebuah Date, mengikuti zona waktu server. */
export function getWitaParts(dateObj = new Date()) {
  const parts = {};
  witaFormatter.formatToParts(dateObj).forEach((part) => {
    if (part.type !== 'literal') parts[part.type] = part.value;
  });
  // Beberapa browser melaporkan tengah malam WITA sebagai jam "24".
  const hour = Number(parts.hour) % 24;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour,
    minute: Number(parts.minute),
  };
}

export function getTodayIso() {
  const { year, month, day } = getWitaParts(new Date());
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function formatShortDateId(dateStr) {
  const dateObj = parseIsoDate(dateStr);
  return dateObj.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
  });
}

export function formatFullDateId(dateStr) {
  const dateObj = parseIsoDate(dateStr);
  return dateObj.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function getDateRange(startDateStr, countDays) {
  const start = parseIsoDate(startDateStr);
  const days = [];
  for (let i = 0; i < countDays; i += 1) {
    const next = new Date(start);
    next.setDate(start.getDate() + i);
    days.push({
      iso: formatIsoDate(next),
      dayNum: next.getDate(),
      weekdayShort: next.toLocaleDateString('id-ID', { weekday: 'short' }),
      weekdayIndex: next.getDay(),
    });
  }
  return days;
}

/**
 * The recap period runs from the 28th of a month through the 27th of the next month.
 * Returns the start date (the 28th) of the period containing the reference date.
 */
export function getRecapPeriodStartIso(referenceIso = getTodayIso()) {
  const reference = parseIsoDate(referenceIso);
  const startMonth = reference.getDate() >= 28 ? reference.getMonth() : reference.getMonth() - 1;
  return formatIsoDate(new Date(reference.getFullYear(), startMonth, 28));
}

export function getRecapPeriodRange(referenceIso = getTodayIso()) {
  const startIso = getRecapPeriodStartIso(referenceIso);
  const start = parseIsoDate(startIso);
  const end = new Date(start.getFullYear(), start.getMonth() + 1, 27);
  return {
    startIso,
    endIso: formatIsoDate(end),
  };
}

export function getRecapPeriodDays(referenceIso = getTodayIso()) {
  const { startIso } = getRecapPeriodRange(referenceIso);
  const start = parseIsoDate(startIso);
  const end = new Date(start.getFullYear(), start.getMonth() + 1, 27);
  const dayCount = Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1;
  return getDateRange(startIso, dayCount);
}

export const MIN_RECAP_PERIOD_START_ISO = '2026-11-28';

/**
 * Builds selectable 28–27 recap period options around the reference date.
 */
export function getRecapPeriodOptions(
  referenceIso = getTodayIso(),
  pastCount = 5,
  futureCount = 1,
  minStartIso = MIN_RECAP_PERIOD_START_ISO
) {
  const baseStart = parseIsoDate(getRecapPeriodStartIso(referenceIso));
  const options = [];

  for (let offset = -pastCount; offset <= futureCount; offset += 1) {
    const start = new Date(baseStart.getFullYear(), baseStart.getMonth() + offset, 28);
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 27);
    const startIso = formatIsoDate(start);
    if (offset !== 0 && minStartIso && startIso < minStartIso) {
      continue;
    }
    const endIso = formatIsoDate(end);
    const shortLabel = `${formatShortDateId(startIso)} – ${formatShortDateId(endIso)}`;
    const label =
      start.getFullYear() === end.getFullYear()
        ? `${shortLabel} ${end.getFullYear()}`
        : `${formatShortDateId(startIso)} ${start.getFullYear()} – ${formatShortDateId(endIso)} ${end.getFullYear()}`;

    options.push({
      value: startIso,
      startIso,
      endIso,
      label,
      shortLabel,
      isCurrent: offset === 0,
    });
  }

  return options;
}

/**
 * Summarizes an employee's attendance and daily statuses over a 28–27 recap period.
 */
export function getPeriodSummary(
  employee,
  periodStartIso,
  requests,
  attendanceRecords = [],
  todayIso = getTodayIso()
) {
  const periodDays = getRecapPeriodDays(periodStartIso);
  let presentDays = 0;
  let offDays = 0;
  let approvedLeaveDays = 0;
  const calendarDays = [];

  periodDays.forEach((day, idx) => {
    const dateObj = parseIsoDate(day.iso);
    const status = getEmployeeDayStatus(
      employee,
      day.iso,
      requests,
      attendanceRecords,
      '23:59',
      todayIso
    );

    if (status.code === 'present' || status.code === 'late') presentDays += 1;
    if (status.code === 'off') offDays += 1;
    if (status.code === 'leave') approvedLeaveDays += 1;

    calendarDays.push({
      day: day.dayNum,
      iso: day.iso,
      weekday: day.weekdayIndex,
      monthShort: dateObj.toLocaleDateString('id-ID', { month: 'short' }),
      isMonthBoundary: idx === 0 || day.dayNum === 1,
      status,
    });
  });

  const leaveQuota = Number(employee.leaveQuota) || 0;
  const usedLeave = Number(employee.usedLeave) || 0;
  const remainingLeave = Math.max(0, leaveQuota - usedLeave);

  return {
    presentDays,
    offDays,
    remainingLeave,
    approvedLeaveDays,
    calendarDays,
    firstWeekday: periodDays[0]?.weekdayIndex ?? 0,
  };
}

export function countDurationDays(startDateStr, endDateStr) {
  const start = parseIsoDate(startDateStr);
  const end = parseIsoDate(endDateStr);
  const diff = Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1;
  return Math.max(1, diff);
}

export function isTimeBeforeOrEqual(timeA, timeB) {
  if (!timeA || !timeB) return false;
  return timeA <= timeB;
}

export function getInitials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'KR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function getPresentShiftLabel(record) {
  const rawCode = String(record?.shiftId || '').trim().toLowerCase();
  const rawLabel = String(record?.shiftLabel || '').trim().toLowerCase();
  const combined = `${rawCode} ${rawLabel}`;
  if (rawCode === 'pagi-sore' || (combined.includes('pagi') && combined.includes('sore'))) {
    return 'Pagi dan Sore';
  }
  if (rawCode === 'mid' || combined.includes('mid')) return 'Mid';
  if (rawCode === 'sore' || combined.includes('sore')) return 'Sore';
  if (rawCode === 'pagi' || combined.includes('pagi')) return 'Pagi';
  return 'Hadir';
}

// Indeks cache per array (WeakMap): array state React bersifat immutable, jadi
// matriks besar tidak perlu memindai ulang seluruh record untuk setiap sel.
const attendanceIndexCache = new WeakMap();
const requestIndexCache = new WeakMap();

function buildAttendanceIndex(records) {
  const index = new Map();
  for (const item of records) {
    if (!item?.employeeId || !item?.date) continue;
    const key = `${item.employeeId}|${String(item.date).slice(0, 10)}`;
    if (!index.has(key)) index.set(key, item);
  }
  return index;
}

function getAttendanceIndex(records) {
  if (!Array.isArray(records)) return null;
  let cached = attendanceIndexCache.get(records);
  if (!cached || cached.length !== records.length) {
    cached = { length: records.length, index: buildAttendanceIndex(records) };
    attendanceIndexCache.set(records, cached);
  }
  return cached.index;
}

function buildRequestIndex(requests) {
  const index = new Map();
  for (const req of requests) {
    if (!req?.employeeId) continue;
    const list = index.get(req.employeeId);
    if (list) list.push(req);
    else index.set(req.employeeId, [req]);
  }
  return index;
}

function getEmployeeRequests(requests, employeeId) {
  if (!Array.isArray(requests) || !employeeId) return [];
  let cached = requestIndexCache.get(requests);
  if (!cached || cached.length !== requests.length) {
    cached = { length: requests.length, index: buildRequestIndex(requests) };
    requestIndexCache.set(requests, cached);
  }
  return cached.index.get(employeeId) || [];
}

/**
 * Determine an employee's attendance/leave status for a given date and inspection time.
 */
export function getEmployeeDayStatus(
  employee,
  dateIso,
  requests,
  attendanceRecords = [],
  _checkTime = '09:00',
  todayIso = getTodayIso()
) {
  const dateObj = parseIsoDate(dateIso);
  const weekday = dateObj.getDay();

  const recordIndex = getAttendanceIndex(attendanceRecords);
  const record = recordIndex
    ? recordIndex.get(`${employee.id}|${String(dateIso).slice(0, 10)}`)
    : attendanceRecords.find((item) => item.date === dateIso && item.employeeId === employee.id);

  if (record) {
    if (record.status === 'Hadir') {
      return {
        code: 'present',
        label: getPresentShiftLabel(record),
        detail: '',
      };
    }

    if (record.status === 'Terlambat') {
      return {
        code: 'late',
        label: 'Terlambat',
        detail: '',
      };
    }

    if (record.status === 'Sakit') {
      return {
        code: 'sick',
        label: 'Sakit',
        detail: record.time || 'Dicatat',
      };
    }

    if (record.status === 'Izin' || record.status === 'Cuti') {
      return {
        code: 'leave',
        label: record.status,
        detail: record.time || 'Dicatat',
      };
    }

    if (record.status === 'Tidak Hadir') {
      return {
        code: 'absent',
        label: 'Tidak Hadir',
        detail: 'Dicatat',
      };
    }

    if (record.status === 'OFF') {
      return {
        code: 'off',
        label: 'OFF',
        detail: 'Dicatat',
      };
    }
  }

  // Check active approved or pending leave/sick request covering dateIso
  const matchingRequests = getEmployeeRequests(requests, employee.id).filter(
    (req) =>
      req.status !== 'Ditolak' && dateIso >= req.startDate && dateIso <= req.endDate
  );

  const approvedReq = matchingRequests.find((req) => req.status === 'Disetujui');
  if (approvedReq) {
    return {
      code: approvedReq.type === 'Izin Sakit' ? 'sick' : 'leave',
      label: approvedReq.type === 'Izin Sakit' ? 'Sakit' : 'Cuti',
      detail: 'Disetujui',
    };
  }

  const pendingReq = matchingRequests.find((req) => req.status === 'Menunggu');
  if (pendingReq) {
    return {
      code: 'pending',
      label: pendingReq.type === 'Izin Sakit' ? 'Izin Sakit' : 'Cuti',
      detail: 'Menunggu',
    };
  }

  // Weekly OFF day
  const offWeekdays = Array.isArray(employee.offWeekdays) ? employee.offWeekdays : [];
  if (offWeekdays.includes(weekday)) {
    return {
      code: 'off',
      label: 'OFF',
      detail: 'Libur',
    };
  }

  if (dateIso === todayIso) {
    return {
      code: 'not-yet',
      label: 'Belum',
      detail: '',
    };
  }

  if (dateIso < todayIso) {
    return {
      code: 'not-yet',
      label: 'Belum Dicatat',
      detail: '-',
    };
  }

  return {
    code: 'not-yet',
    label: 'Terjadwal',
    detail: 'Hari kerja',
  };
}

export function getMonthlySummary(
  employee,
  year,
  monthIndex,
  requests,
  attendanceRecords = [],
  todayIso = getTodayIso()
) {
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  let presentDays = 0;
  let offDays = 0;
  let approvedLeaveDays = 0;
  const calendarDays = [];

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dateObj = new Date(year, monthIndex, day);
    const iso = formatIsoDate(dateObj);
    const status = getEmployeeDayStatus(
      employee,
      iso,
      requests,
      attendanceRecords,
      '23:59',
      todayIso
    );

    if (status.code === 'present' || status.code === 'late') presentDays += 1;
    if (status.code === 'off') offDays += 1;
    if (
      status.code === 'leave' &&
      iso.startsWith(`${year}-${String(monthIndex + 1).padStart(2, '0')}`)
    ) {
      approvedLeaveDays += 1;
    }

    calendarDays.push({
      day,
      iso,
      weekday: dateObj.getDay(),
      status,
    });
  }

  const leaveQuota = Number(employee.leaveQuota) || 0;
  const usedLeave = Number(employee.usedLeave) || 0;
  const remainingLeave = Math.max(0, leaveQuota - usedLeave);

  return {
    presentDays,
    offDays,
    remainingLeave,
    approvedLeaveDays,
    calendarDays,
  };
}

function isValidIsoCalendarDate(dateStr) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) return false;
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

/** Menghitung masa kerja (Tahun, Bulan, Hari) secara kalender dari tanggal mulai kerja hingga tanggal referensi. */
export function calculateWorkTenure(joinDateIso, referenceDateIso = getTodayIso()) {
  if (!isValidIsoCalendarDate(joinDateIso) || !isValidIsoCalendarDate(referenceDateIso)) {
    return null;
  }
  if (joinDateIso > referenceDateIso) {
    return null;
  }

  const start = parseIsoDate(joinDateIso);
  const end = parseIsoDate(referenceDateIso);

  let years = end.getFullYear() - start.getFullYear();
  let months = end.getMonth() - start.getMonth();
  let days = end.getDate() - start.getDate();

  if (days < 0) {
    const prevMonthLastDay = new Date(end.getFullYear(), end.getMonth(), 0).getDate();
    days = end.getDate() + (prevMonthLastDay - Math.min(start.getDate(), prevMonthLastDay));
    months -= 1;
  }

  if (months < 0) {
    months += 12;
    years -= 1;
  }

  return {
    years,
    months,
    days,
    label: `${years} Tahun, ${months} Bulan, ${days} Hari`,
  };
}

export function formatWorkTenure(joinDateIso, referenceDateIso = getTodayIso()) {
  const result = calculateWorkTenure(joinDateIso, referenceDateIso);
  return result ? result.label : '';
}
