// Helper murni Anti-Fraud Fase 1: memetakan flag server (dan turunan client)
// menjadi label, severity, dan panduan HR berbahasa Indonesia yang dapat dibaca
// tanpa mengetahui kode flag mentah. Semua fungsi aman untuk record historis
// (fraudFlags/telemetri null atau belum ada).

export const ANOMALY_DEFINITIONS = Object.freeze({
  SHARED_DEVICE_SAME_DAY: Object.freeze({
    code: 'SHARED_DEVICE_SAME_DAY',
    label: 'Perangkat Sama · Lebih dari 1 Karyawan',
    severity: 'high',
    description:
      'Perangkat yang sama dipakai untuk check-in oleh lebih dari satu karyawan pada hari yang sama.',
    guidance: 'Periksa langsung dengan karyawan yang terlibat sebelum menindaklanjuti.',
  }),
  IDENTICAL_COORDS: Object.freeze({
    code: 'IDENTICAL_COORDS',
    label: 'Koordinat Check-in & Check-out Identik',
    severity: 'medium',
    description: 'Koordinat check-out persis sama dengan koordinat check-in.',
    guidance: 'Periksa riwayat lokasi pada hari itu dan konfirmasi kehadiran karyawan terkait.',
  }),
  NO_GPS_VERIFICATION: Object.freeze({
    code: 'NO_GPS_VERIFICATION',
    label: 'Tanpa GPS',
    severity: 'info',
    description:
      'Kantor belum memiliki pengaturan GPS sehingga jarak check-in tidak dapat terverifikasi.',
    guidance: 'Lengkapi pengaturan lokasi kantor agar check-in dapat terverifikasi jaraknya.',
  }),
  MISSING_CHECKOUT: Object.freeze({
    code: 'MISSING_CHECKOUT',
    label: 'Lupa Check-out',
    severity: 'medium',
    description: 'Sudah check-in tetapi belum ada catatan check-out sampai hari ini.',
    guidance: 'Konfirmasi kehadiran pada hari tersebut, lalu lengkapi catatan bila diperlukan.',
  }),
});

const ANOMALY_CODE_ORDER = [
  'SHARED_DEVICE_SAME_DAY',
  'IDENTICAL_COORDS',
  'NO_GPS_VERIFICATION',
  'MISSING_CHECKOUT',
];

const SEVERITY_RANK = { info: 1, medium: 2, high: 3 };

export function getAnomalyInfo(code) {
  return ANOMALY_DEFINITIONS[code] || null;
}

function recordDateIso(record) {
  const raw = record?.date || record?.attendanceDate || '';
  return typeof raw === 'string' ? raw.slice(0, 10) : '';
}

function hasCheckIn(record) {
  return Boolean(record?.checkInTime || record?.check_in_time || record?.time);
}

function hasCheckOut(record) {
  return Boolean(record?.checkOutTime || record?.check_out_time);
}

const NON_ATTENDANCE_STATUSES = new Set(['Izin', 'Sakit', 'Cuti', 'Tidak Hadir', 'OFF']);

function isQrAttendanceRecord(record) {
  return record?.source === 'qr-absen' || record?.source === 'qr';
}

export function getRecordAnomalyCodes(record, todayIso = '') {
  if (!record) return [];

  const serverFlags = Array.isArray(record.fraudFlags) ? record.fraudFlags : [];
  const codes = new Set(serverFlags.filter((code) => ANOMALY_DEFINITIONS[code]));

  const dateIso = recordDateIso(record);
  if (
    todayIso &&
    dateIso &&
    dateIso < todayIso &&
    isQrAttendanceRecord(record) &&
    !NON_ATTENDANCE_STATUSES.has(record.status) &&
    hasCheckIn(record) &&
    !hasCheckOut(record)
  ) {
    codes.add('MISSING_CHECKOUT');
  }

  return ANOMALY_CODE_ORDER.filter((code) => codes.has(code));
}

export function getRecordAnomalyDetails(record, todayIso = '') {
  return getRecordAnomalyCodes(record, todayIso).map((code) => ANOMALY_DEFINITIONS[code]);
}

export function getRecordSeverity(record, todayIso = '') {
  let highest = null;
  for (const detail of getRecordAnomalyDetails(record, todayIso)) {
    if (!highest || SEVERITY_RANK[detail.severity] > SEVERITY_RANK[highest]) {
      highest = detail.severity;
    }
  }
  return highest;
}

function toFiniteNumberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

export function summarizeAnomalies(records, todayIso = '') {
  const countsByFlag = Object.fromEntries(ANOMALY_CODE_ORDER.map((code) => [code, 0]));
  const countsBySeverity = { high: 0, medium: 0, info: 0 };
  const items = [];

  for (const record of Array.isArray(records) ? records : []) {
    const anomalies = getRecordAnomalyDetails(record, todayIso);
    if (anomalies.length === 0) continue;

    const severity = anomalies.reduce(
      (acc, detail) =>
        !acc || SEVERITY_RANK[detail.severity] > SEVERITY_RANK[acc] ? detail.severity : acc,
      null
    );

    for (const detail of anomalies) {
      countsByFlag[detail.code] += 1;
    }
    if (severity) countsBySeverity[severity] += 1;

    items.push({
      record,
      recordId: record?.id ?? null,
      employeeId: record?.employeeId ?? null,
      employeeName: record?.employeeName || '',
      date: recordDateIso(record),
      officeName: record?.office || record?.officeName || '',
      codes: anomalies.map((detail) => detail.code),
      anomalies,
      severity,
      checkInDistanceMeters: toFiniteNumberOrNull(record?.checkInDistanceMeters),
      checkOutDistanceMeters: toFiniteNumberOrNull(record?.checkOutDistanceMeters),
      checkInAccuracy: toFiniteNumberOrNull(record?.checkInAccuracy),
      checkOutAccuracy: toFiniteNumberOrNull(record?.checkOutAccuracy),
    });
  }

  return {
    totalFlagged: items.length,
    countsByFlag,
    countsBySeverity,
    items,
  };
}

export function formatMeters(value) {
  const num = toFiniteNumberOrNull(value);
  if (num === null || num < 0) return null;

  if (num >= 1000) {
    const km = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(num / 1000);
    return `${km} km`;
  }

  const meters = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(num);
  return `${meters} m`;
}
