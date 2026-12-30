import { supabase } from '../utils/supabase.js';

const EMPLOYEE_COLUMNS =
  'id, nip, name, initials, role, division, email, phone, join_date, work_schedule, off_weekdays, leave_quota, used_leave, office_id, trusted_device_id, trusted_device_label, trusted_device_bound_at';
const ATTENDANCE_COLUMNS =
  'id, employee_id, employee_name, attendance_date, status, check_in_time, check_out_time, office_id, office_name, shift_code, shift_label, source, note, check_in_accuracy, check_in_distance_meters, check_out_accuracy, check_out_distance_meters, fraud_flags';
const LEGACY_ATTENDANCE_COLUMNS =
  'id, employee_id, employee_name, attendance_date, status, check_in_time, check_out_time, office_id, office_name, shift_code, shift_label, source, note';
const AUDIT_LOG_COLUMNS =
  'id, attendance_record_id, employee_id, attendance_date, action, actor_user_id, old_data, new_data, created_at';
const LEAVE_REQUEST_COLUMNS =
  'id, employee_id, employee_name, division, type, start_date, end_date, reason, status, submitted_at, decision_note, decided_by, decided_at, created_at';
const DEVICE_REQUEST_COLUMNS =
  'id, employee_id, employee_name, division, current_device_label, requested_device_id, requested_device_label, conflict_employee_id, conflict_employee_name, reason, status, decision_note, decided_at, created_at';
const PASSWORD_REQUEST_COLUMNS =
  'id, user_id, employee_id, employee_name, division, reason, status, decision_note, decided_at, expires_at, used_at, created_at';
const LATE_REQUEST_COLUMNS =
  'id, user_id, employee_id, employee_name, division, attendance_date, office_id, office_name, shift_code, shift_label, requested_time, reason, status, decision_note, decided_by, decided_at, created_at';
const OFFICE_SHIFT_COLUMNS =
  'id, office_id, shift_code, label, start_time, end_time, weekend_end_time, is_active, checkin_open_time, checkin_close_time, checkout_open_time, weekend_checkout_open_time, checkout_close_time, sort_order';
const OFFICE_SHIFT_LEGACY_WEEKEND_COLUMNS =
  'id, office_id, shift_code, label, start_time, end_time, weekend_end_time, sort_order';
const OFFICE_SHIFT_MINIMAL_COLUMNS =
  'id, office_id, shift_code, label, start_time, end_time, sort_order';

const ATTENDANCE_PAGE_SIZE = 1000;
const ATTENDANCE_MAX_PAGES = 10;

function isMissingGeoColumnsError(err) {
  const msg = String(err?.message || '').toLowerCase();
  return (
    err?.code === '42703' ||
    msg.includes('latitude') ||
    msg.includes('longitude') ||
    msg.includes('radius_meters')
  );
}

function isMissingDeviceSchemaError(err) {
  const msg = String(err?.message || '').toLowerCase();
  const code = String(err?.code || '');
  return (
    code === '42P01' ||
    code === '42703' ||
    code === '42883' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    msg.includes('trusted_device') ||
    msg.includes('device_change_requests') ||
    msg.includes('register_first_trusted_device')
  );
}

function isMissingPasswordSchemaError(err) {
  const msg = String(err?.message || '').toLowerCase();
  const code = String(err?.code || '');
  return (
    code === '42P01' ||
    code === '42703' ||
    code === '42883' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    msg.includes('password_change_requests') ||
    msg.includes('decide_password_change_request')
  );
}

function isMissingLateSchemaError(err) {
  const msg = String(err?.message || '').toLowerCase();
  const code = String(err?.code || '');
  return (
    code === '42P01' ||
    code === '42703' ||
    code === '42883' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    msg.includes('late_checkin_requests') ||
    msg.includes('decide_late_checkin_request') ||
    msg.includes('submit_late_checkin_request')
  );
}

function isMissingSelfOffSchemaError(err) {
  const msg = String(err?.message || '').toLowerCase();
  const code = String(err?.code || '');
  return (
    code === '42883' ||
    code === 'PGRST202' ||
    code === '23514' ||
    msg.includes('set_self_off_day') ||
    msg.includes('cancel_self_off_day') ||
    msg.includes('attendance_records_source_check')
  );
}

function isValidIsoDateString(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || '').trim());
}

function isMissingShiftWindowColumnsError(err) {
  const msg = String(err?.message || '').toLowerCase();
  return (
    err?.code === '42703' ||
    msg.includes('is_active') ||
    msg.includes('checkin_open_time') ||
    msg.includes('checkin_close_time') ||
    msg.includes('checkout_open_time') ||
    msg.includes('weekend_checkout_open_time') ||
    msg.includes('checkout_close_time')
  );
}

function mapOfficeShiftFromDb(
  row,
  { hasWeekendEndColumn = true, hasCustomWindowColumns = true } = {}
) {
  return {
    id: row.id,
    officeId: row.office_id,
    shiftCode: row.shift_code,
    label: row.label,
    startTime: row.start_time,
    endTime: row.end_time,
    ...(hasWeekendEndColumn ? { weekendEndTime: row.weekend_end_time || null } : {}),
    ...(hasCustomWindowColumns
      ? {
          isActive: row.is_active !== false,
          checkinOpenTime: row.checkin_open_time || null,
          checkinCloseTime: row.checkin_close_time || null,
          checkoutOpenTime: row.checkout_open_time || null,
          weekendCheckoutOpenTime: row.weekend_checkout_open_time || null,
          checkoutCloseTime: row.checkout_close_time || null,
        }
      : {
          isActive: true,
          checkinOpenTime: null,
          checkinCloseTime: null,
          checkoutOpenTime: null,
          weekendCheckoutOpenTime: null,
          checkoutCloseTime: null,
        }),
    sortOrder: row.sort_order,
  };
}

function mapOfficeFromDb(row) {
  return {
    id: row.id,
    name: row.name,
    latitude: row.latitude ?? null,
    longitude: row.longitude ?? null,
    radiusMeters: row.radius_meters ?? null,
  };
}

function assertClient() {
  if (!supabase) {
    throw new Error('Layanan belum siap. Hubungi Manajer/HR.');
  }
  return supabase;
}

function mapEmployeeFromDb(row) {
  return {
    id: row.id,
    nip: row.nip || '',
    name: row.name,
    initials: row.initials,
    role: row.role || 'Karyawan',
    division: row.division || 'Umum',
    email: row.email || '',
    phone: row.phone || '',
    joinDate: row.join_date || null,
    workSchedule: row.work_schedule || '-',
    offWeekdays: Array.isArray(row.off_weekdays) ? row.off_weekdays : [],
    leaveQuota: Number(row.leave_quota) || 0,
    usedLeave: Number(row.used_leave) || 0,
    officeId: row.office_id || null,
    trustedDeviceId: row.trusted_device_id || null,
    trustedDeviceLabel: row.trusted_device_label || '',
    trustedDeviceBoundAt: row.trusted_device_bound_at || null,
  };
}

function mapDeviceChangeRequestFromDb(row) {
  return {
    id: row.id,
    kind: 'device',
    employeeId: row.employee_id,
    employeeName: row.employee_name,
    division: row.division || 'Umum',
    type: 'Izin Perangkat',
    currentDeviceLabel: row.current_device_label || '',
    requestedDeviceId: row.requested_device_id,
    requestedDeviceLabel: row.requested_device_label || '',
    conflictEmployeeId: row.conflict_employee_id || null,
    conflictEmployeeName: row.conflict_employee_name || '',
    reason: row.reason || '',
    status: row.status || 'Menunggu',
    decisionNote: row.decision_note || '',
    decidedAt: row.decided_at || null,
    submittedAt: row.created_at ? String(row.created_at).slice(0, 10) : '',
    createdAt: row.created_at || '',
  };
}

function mapPasswordChangeRequestFromDb(row) {
  return {
    id: row.id,
    kind: 'password',
    userId: row.user_id,
    employeeId: row.employee_id,
    employeeName: row.employee_name,
    division: row.division || 'Umum',
    type: 'Ganti Password',
    reason: row.reason || '',
    status: row.status || 'Menunggu',
    decisionNote: row.decision_note || '',
    decidedAt: row.decided_at || null,
    expiresAt: row.expires_at || null,
    usedAt: row.used_at || null,
    submittedAt: row.created_at ? String(row.created_at).slice(0, 10) : '',
    createdAt: row.created_at || '',
  };
}

function mapLateCheckinRequestFromDb(row) {
  return {
    id: row.id,
    kind: 'late',
    userId: row.user_id,
    employeeId: row.employee_id,
    employeeName: row.employee_name,
    division: row.division || 'Umum',
    type: 'Izin Terlambat',
    attendanceDate: row.attendance_date,
    startDate: row.attendance_date,
    endDate: row.attendance_date,
    officeId: row.office_id,
    officeName: row.office_name || '',
    shiftCode: row.shift_code,
    shiftLabel: row.shift_label || '',
    requestedTime: row.requested_time || '',
    reason: row.reason || '',
    status: row.status || 'Menunggu',
    decisionNote: row.decision_note || '',
    decidedBy: row.decided_by || null,
    decidedAt: row.decided_at || null,
    submittedAt: row.attendance_date || (row.created_at ? String(row.created_at).slice(0, 10) : ''),
    createdAt: row.created_at || '',
  };
}

function mapUserProfileFromDb(row) {
  if (!row) return null;
  return {
    userId: row.user_id,
    role: row.role,
    employeeId: row.employee_id || null,
    displayName: row.display_name || '',
  };
}

function mapTelemetryNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function mapAttendanceFromDb(row) {
  return {
    id: row.id,
    employeeId: row.employee_id,
    employeeName: row.employee_name,
    date: row.attendance_date,
    time: row.check_in_time || '',
    checkInTime: row.check_in_time || null,
    checkOutTime: row.check_out_time || null,
    officeId: row.office_id || null,
    office: row.office_name || '',
    shiftId: row.shift_code || null,
    shiftLabel: row.shift_label || '',
    status: row.status,
    source: row.source || 'manual',
    note: row.note || '',
    // Telemetri Anti-Fraud Fase 1: aman untuk record historis/pre-migrasi (default []/null).
    fraudFlags: Array.isArray(row.fraud_flags)
      ? row.fraud_flags.filter((flag) => typeof flag === 'string')
      : [],
    checkInDistanceMeters: mapTelemetryNumber(row.check_in_distance_meters),
    checkOutDistanceMeters: mapTelemetryNumber(row.check_out_distance_meters),
    checkInAccuracy: mapTelemetryNumber(row.check_in_accuracy),
    checkOutAccuracy: mapTelemetryNumber(row.check_out_accuracy),
  };
}

function mapAttendanceAuditLogFromDb(row) {
  return {
    id: row.id,
    attendanceRecordId: row.attendance_record_id || null,
    employeeId: row.employee_id || null,
    attendanceDate: row.attendance_date || null,
    action: row.action || '',
    actorUserId: row.actor_user_id || null,
    oldData: row.old_data || null,
    newData: row.new_data || null,
    createdAt: row.created_at || '',
  };
}

function isMissingTelemetryColumnsError(err) {
  const msg = String(err?.message || '').toLowerCase();
  return (
    err?.code === '42703' ||
    msg.includes('fraud_flags') ||
    msg.includes('check_in_distance_meters') ||
    msg.includes('check_out_distance_meters') ||
    msg.includes('check_in_accuracy') ||
    msg.includes('check_out_accuracy')
  );
}

function mapLeaveRequestFromDb(row) {
  return {
    id: row.id,
    employeeId: row.employee_id,
    employeeName: row.employee_name,
    division: row.division || 'Umum',
    type: row.type,
    startDate: row.start_date,
    endDate: row.end_date,
    reason: row.reason,
    status: row.status,
    submittedAt: row.submitted_at,
    createdAt: row.created_at || '',
    decisionNote: row.decision_note || '',
    decidedBy: row.decided_by || null,
    decidedAt: row.decided_at || null,
  };
}

export async function getSession() {
  const client = assertClient();
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  return data?.session || null;
}

export function onAuthStateChange(callback) {
  const client = assertClient();
  const { data } = client.auth.onAuthStateChange((_event, session) => {
    callback(session || null);
  });
  return () => data.subscription.unsubscribe();
}

export async function signInWithPassword(email, password) {
  const client = assertClient();
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signOut() {
  const client = assertClient();
  const { error } = await client.auth.signOut();
  if (error) throw error;
}

export async function fetchUserProfile(userId) {
  const client = assertClient();
  const { data, error } = await client
    .from('user_profiles')
    .select('user_id, role, employee_id, display_name')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw error;
  return mapUserProfileFromDb(data);
}

export async function fetchOfficesAndShifts() {
  const client = assertClient();
  const { data: sessionData } = await client.auth.getSession();
  const hasAuthenticatedSession = Boolean(sessionData?.session?.access_token);

  // Anon hanya di-GRANT kolom id & name pada offices; jangan minta kolom geofence sebelum login.
  let officesRes = hasAuthenticatedSession
    ? await client
        .from('offices')
        .select('id, name, latitude, longitude, radius_meters')
        .order('name', { ascending: true })
    : await client
        .from('offices')
        .select('id, name')
        .order('name', { ascending: true });

  if (
    officesRes.error &&
    (isMissingGeoColumnsError(officesRes.error) || officesRes.error.code === '42501')
  ) {
    officesRes = await client
      .from('offices')
      .select('id, name')
      .order('name', { ascending: true });
  }

  let hasWeekendEndColumn = true;
  let hasCustomWindowColumns = true;
  let shiftsRes = await client
    .from('office_shifts')
    .select(OFFICE_SHIFT_COLUMNS)
    .order('sort_order', { ascending: true });

  if (
    shiftsRes.error &&
    (isMissingShiftWindowColumnsError(shiftsRes.error) || shiftsRes.error.code === '42501')
  ) {
    hasCustomWindowColumns = false;
    shiftsRes = await client
      .from('office_shifts')
      .select(OFFICE_SHIFT_LEGACY_WEEKEND_COLUMNS)
      .order('sort_order', { ascending: true });
  }

  if (
    shiftsRes.error &&
    (shiftsRes.error.code === '42703' || shiftsRes.error.code === '42501')
  ) {
    hasWeekendEndColumn = false;
    hasCustomWindowColumns = false;
    shiftsRes = await client
      .from('office_shifts')
      .select(OFFICE_SHIFT_MINIMAL_COLUMNS)
      .order('sort_order', { ascending: true });
  }

  if (officesRes.error) throw officesRes.error;
  if (shiftsRes.error) throw shiftsRes.error;

  const offices = (officesRes.data || []).map(mapOfficeFromDb);

  const shifts = (shiftsRes.data || []).map((row) =>
    mapOfficeShiftFromDb(row, { hasWeekendEndColumn, hasCustomWindowColumns })
  );

  return {
    offices,
    shifts,
    authMode: hasAuthenticatedSession ? 'auth' : 'anon',
  };
}

export async function upsertOfficeShiftInDb(payload) {
  const client = assertClient();
  const row = {
    office_id: payload.officeId,
    shift_code: payload.shiftCode,
    label: payload.label,
    start_time: payload.startTime,
    end_time: payload.endTime,
    weekend_end_time: payload.weekendEndTime || null,
    is_active: payload.isActive !== false,
    checkin_open_time: payload.checkinOpenTime || null,
    checkin_close_time: payload.checkinCloseTime || null,
    checkout_open_time: payload.checkoutOpenTime || null,
    weekend_checkout_open_time: payload.weekendCheckoutOpenTime || null,
    checkout_close_time: payload.checkoutCloseTime || null,
    sort_order: Number(payload.sortOrder) || 0,
  };

  const { data, error } = await client
    .from('office_shifts')
    .upsert(row, { onConflict: 'office_id,shift_code' })
    .select(OFFICE_SHIFT_COLUMNS)
    .single();

  if (error) {
    if (isMissingShiftWindowColumnsError(error)) {
      const err = new Error(
        'Pengaturan jadwal shift belum siap di database. Jalankan migrasi terbaru lalu coba lagi.'
      );
      err.userFacing = true;
      throw err;
    }
    throw error;
  }

  return mapOfficeShiftFromDb(data, {
    hasWeekendEndColumn: true,
    hasCustomWindowColumns: true,
  });
}

export async function updateOfficeLocationInDb({
  officeId,
  latitude,
  longitude,
  radiusMeters,
}) {
  const client = assertClient();
  const { data, error } = await client
    .from('offices')
    .update({
      latitude: latitude ?? null,
      longitude: longitude ?? null,
      radius_meters: radiusMeters ?? null,
    })
    .eq('id', officeId)
    .select('id, name, latitude, longitude, radius_meters')
    .single();

  if (error) {
    if (isMissingGeoColumnsError(error)) {
      throw new Error('Layanan lokasi GPS kantor belum siap. Hubungi Manajer/HR.');
    }
    throw error;
  }

  return mapOfficeFromDb(data);
}

export async function fetchEmployees({ employeeId } = {}) {
  const client = assertClient();
  let query = client
    .from('employees')
    .select(EMPLOYEE_COLUMNS)
    .order('name', { ascending: true });

  if (employeeId) {
    query = query.eq('id', employeeId);
  }

  const { data, error } = await query;

  if (error) throw error;
  return (data || []).map(mapEmployeeFromDb);
}

export async function saveEmployeeToDb(employeeData) {
  const client = assertClient();
  const payload = {
    nip: employeeData.nip?.trim() || '',
    name: employeeData.name,
    initials: employeeData.initials,
    role: employeeData.role || 'Karyawan',
    division: employeeData.division || 'Umum',
    email: employeeData.email?.trim() ? employeeData.email.trim() : null,
    phone: employeeData.phone || '',
    join_date: employeeData.joinDate || null,
    work_schedule: employeeData.workSchedule || '-',
    off_weekdays: Array.isArray(employeeData.offWeekdays) ? employeeData.offWeekdays : [],
    leave_quota: Math.max(0, Number(employeeData.leaveQuota) || 0),
    used_leave: Math.max(0, Number(employeeData.usedLeave) || 0),
    office_id: employeeData.officeId || null,
  };

  if (employeeData.id) {
    const { data, error } = await client
      .from('employees')
      .update(payload)
      .eq('id', employeeData.id)
      .select()
      .single();
    if (error) throw error;
    return mapEmployeeFromDb(data);
  }

  const { data, error } = await client
    .from('employees')
    .insert(payload)
    .select()
    .single();
  if (error) throw error;
  return mapEmployeeFromDb(data);
}

async function extractEdgeFunctionErrorMessage(error) {
  try {
    const errorBody = await error.context?.json?.();
    return typeof errorBody?.error === 'string' ? errorBody.error.trim() : '';
  } catch {
    return '';
  }
}

function throwUserFacingError(message) {
  const err = new Error(message);
  err.userFacing = true;
  throw err;
}

export async function createEmployeeWithAccountInDb(employeeData) {
  const client = assertClient();
  const { data, error } = await client.functions.invoke('create-employee-account', {
    body: {
      nip: employeeData.nip?.trim() || '',
      name: employeeData.name,
      initials: employeeData.initials,
      role: employeeData.role || 'Karyawan',
      division: employeeData.division || 'Umum',
      email: employeeData.email?.trim() || '',
      phone: employeeData.phone || '',
      joinDate: employeeData.joinDate || null,
      workSchedule: employeeData.workSchedule || '-',
      offWeekdays: Array.isArray(employeeData.offWeekdays) ? employeeData.offWeekdays : [],
      leaveQuota: Math.max(0, Number(employeeData.leaveQuota) || 0),
      usedLeave: Math.max(0, Number(employeeData.usedLeave) || 0),
      officeId: employeeData.officeId || null,
      password: employeeData.accountPassword || '',
      accountRole: employeeData.accountRole || 'employee',
    },
  });

  if (error) {
    const serverMessage = await extractEdgeFunctionErrorMessage(error);
    if (serverMessage) {
      throwUserFacingError(serverMessage);
    }

    throw new Error(
      error.message?.includes('Failed to send a request to the Edge Function')
        ? 'Layanan pembuatan akun belum siap. Hubungi Manajer/HR.'
        : error.message || 'Gagal membuat akun karyawan.'
    );
  }

  if (!data?.employee) {
    throw new Error('Respons pembuatan akun karyawan dari server tidak lengkap.');
  }

  return {
    employee: mapEmployeeFromDb(data.employee),
    account: data.account,
  };
}

export async function fetchAttendanceRecords({
  startDate,
  endDate,
  employeeId,
  onTruncated,
  includeTelemetry = true,
} = {}) {
  const client = assertClient();
  const rows = [];
  let lastBatchLength = 0;
  // Degradasi graceful pra-migrasi 20261228 atau saat pemanggil tidak memerlukan telemetri (karyawan/absen).
  let useLegacyColumns = !includeTelemetry;

  const buildPageQuery = (from, to) => {
    let query = client
      .from('attendance_records')
      .select(useLegacyColumns ? LEGACY_ATTENDANCE_COLUMNS : ATTENDANCE_COLUMNS)
      .order('attendance_date', { ascending: false })
      .order('created_at', { ascending: false })
      .range(from, to);

    if (startDate) query = query.gte('attendance_date', startDate);
    if (endDate) query = query.lte('attendance_date', endDate);
    if (employeeId) query = query.eq('employee_id', employeeId);
    return query;
  };

  for (let page = 0; page < ATTENDANCE_MAX_PAGES; page += 1) {
    const from = page * ATTENDANCE_PAGE_SIZE;
    const to = from + ATTENDANCE_PAGE_SIZE - 1;

    let { data, error } = await buildPageQuery(from, to);
    if (error && !useLegacyColumns && isMissingTelemetryColumnsError(error)) {
      useLegacyColumns = true;
      ({ data, error } = await buildPageQuery(from, to));
    }
    if (error) throw error;

    const batch = data || [];
    rows.push(...batch);
    lastBatchLength = batch.length;
    if (batch.length < ATTENDANCE_PAGE_SIZE) break;
  }

  // Batas muat tercapai dengan batch terakhir penuh: data bisa terpotong, beri tahu pemanggil.
  if (lastBatchLength === ATTENDANCE_PAGE_SIZE) {
    onTruncated?.();
  }

  return rows.map(mapAttendanceFromDb);
}

// Riwayat edit manual HR (Anti-Fraud Fase 1). Gagal-lembut ke [] hanya bila tabel
// audit belum ada (pra-migrasi 20261228) atau akses ditolak; error jaringan nyata
// dilempar agar UI tidak menampilkan "belum ada riwayat" secara keliru.
export async function fetchAttendanceAuditLogs({ limit = 50 } = {}) {
  try {
    const client = assertClient();
    const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));
    const { data, error } = await client
      .from('attendance_audit_logs')
      .select(AUDIT_LOG_COLUMNS)
      .order('created_at', { ascending: false })
      .limit(safeLimit);

    if (error) {
      const code = String(error.code || '').trim().toUpperCase();
      if (code === '42P01' || code === 'PGRST205' || code === '42501') return [];
      throw error;
    }
    return (data || []).map(mapAttendanceAuditLogFromDb);
  } catch (err) {
    const code = String(err?.code || '').trim().toUpperCase();
    const message = String(err?.message || '');
    if (
      code === '42P01' ||
      code === 'PGRST205' ||
      code === '42501' ||
      message.includes('does not exist')
    ) {
      return [];
    }
    throw err;
  }
}

/**
 * Ambil satu baris absensi untuk (employee, tanggal) langsung dari server.
 * Dipakai guard persetujuan Izin Terlambat karena daftar attendance yang
 * dimuat HR hanya mencakup periode rekap aktif.
 */
export async function fetchAttendanceRecordForDate(employeeId, attendanceDate) {
  const client = assertClient();
  const buildQuery = (columns) =>
    client
      .from('attendance_records')
      .select(columns)
      .eq('employee_id', employeeId)
      .eq('attendance_date', attendanceDate)
      .maybeSingle();

  let { data, error } = await buildQuery(ATTENDANCE_COLUMNS);
  if (error && isMissingTelemetryColumnsError(error)) {
    const retry = await buildQuery(LEGACY_ATTENDANCE_COLUMNS);
    data = retry.data;
    error = retry.error;
  }
  if (error) throw error;
  return data ? mapAttendanceFromDb(data) : null;
}

export async function upsertAttendanceRecordToDb(record) {
  const client = assertClient();
  const isAttendanceStatus = record.status === 'Hadir' || record.status === 'Terlambat';
  const row = {
    employee_id: record.employeeId,
    employee_name: record.employeeName,
    attendance_date: record.date,
    status: record.status,
    // Status non-kehadiran (Izin/Sakit/Cuti/Tidak Hadir/OFF) tidak punya jam masuk/keluar.
    check_in_time: isAttendanceStatus ? (record.checkInTime ?? (record.time || null)) : null,
    check_out_time: isAttendanceStatus ? (record.checkOutTime ?? null) : null,
    office_id: record.officeId || null,
    office_name: record.office || '',
    shift_code: record.shiftId || null,
    shift_label: record.shiftLabel || '',
    source: record.source || 'manual',
    note: record.note || '',
  };

  const { data, error } = await client
    .from('attendance_records')
    .upsert(row, { onConflict: 'employee_id,attendance_date' })
    .select()
    .single();

  if (error) throw error;
  return mapAttendanceFromDb(data);
}

export async function deleteAttendanceRecordFromDb(recordId) {
  const client = assertClient();
  const { error } = await client
    .from('attendance_records')
    .delete()
    .eq('id', recordId);
  if (error) throw error;
  return recordId;
}

export async function fetchEmployeeSelfOffRecords(employeeId, { limit = 60 } = {}) {
  const client = assertClient();
  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 60));
  const buildQuery = (columns) =>
    client
      .from('attendance_records')
      .select(columns)
      .eq('employee_id', employeeId)
      .eq('status', 'OFF')
      .eq('source', 'self-off')
      .order('attendance_date', { ascending: false })
      .limit(safeLimit);

  let { data, error } = await buildQuery(ATTENDANCE_COLUMNS);
  if (error && isMissingTelemetryColumnsError(error)) {
    const retry = await buildQuery(LEGACY_ATTENDANCE_COLUMNS);
    data = retry.data;
    error = retry.error;
  }
  if (error) throw error;
  return (data || []).map(mapAttendanceFromDb);
}

export async function setSelfOffDayInDb(attendanceDate) {
  const trimmed = String(attendanceDate || '').trim();
  if (!isValidIsoDateString(trimmed)) {
    throwUserFacingError('Pilih tanggal OFF yang valid.');
  }

  const client = assertClient();
  const { data, error } = await client.rpc('set_self_off_day', {
    p_attendance_date: trimmed,
  });

  if (error) {
    const parsed = parseRpcAppError(error);
    if (parsed) throw createMappedRpcError(parsed);
    if (isMissingSelfOffSchemaError(error)) {
      throwUserFacingError('Layanan OFF mandiri belum siap di database. Hubungi Manajer/HR.');
    }
    throw error;
  }

  if (!data || typeof data !== 'object') {
    throw new Error('Respons pencatatan OFF dari server tidak valid.');
  }

  return mapAttendanceFromDb(data);
}

export async function cancelSelfOffDayInDb(attendanceDate) {
  const trimmed = String(attendanceDate || '').trim();
  if (!isValidIsoDateString(trimmed)) {
    throwUserFacingError('Pilih tanggal OFF yang valid.');
  }

  const client = assertClient();
  const { data, error } = await client.rpc('cancel_self_off_day', {
    p_attendance_date: trimmed,
  });

  if (error) {
    const parsed = parseRpcAppError(error);
    if (parsed) throw createMappedRpcError(parsed);
    if (isMissingSelfOffSchemaError(error)) {
      throwUserFacingError('Layanan OFF mandiri belum siap di database. Hubungi Manajer/HR.');
    }
    throw error;
  }

  if (!data || typeof data !== 'object') {
    throw new Error('Respons pembatalan OFF dari server tidak valid.');
  }

  return {
    deletedId: data.deleted_id || null,
    date: data.attendance_date || trimmed,
  };
}

function toFiniteNumberOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function parseRpcAppError(err) {
  const raw = String(err?.message || '').trim();
  const match = raw.match(/^([A-Z][A-Z0-9_]+):\s*([\s\S]+)$/);
  if (!match) return null;
  return { code: match[1], message: match[2].trim() };
}

function createMappedRpcError(parsed) {
  const mapped = new Error(parsed.message);
  mapped.code = parsed.code;
  return mapped;
}

function mapDuplicatePendingError(err, message) {
  if (err?.code === '23505') return new Error(message);
  return err;
}

function mapAttendanceRpcError(err) {
  const parsed = parseRpcAppError(err);
  if (parsed) return createMappedRpcError(parsed);

  if (isMissingDeviceSchemaError(err)) {
    return new Error(
      'Layanan absensi belum siap. Hubungi Manajer/HR.'
    );
  }

  return new Error('Gagal mencatat absensi. Silakan periksa koneksi lalu coba lagi.');
}

function mapDecisionRpcError(err, fallbackMessage) {
  const parsed = parseRpcAppError(err);
  if (parsed) return createMappedRpcError(parsed);

  if (err?.code === 'PGRST202' || isMissingDeviceSchemaError(err)) {
    return new Error(
      'Layanan persetujuan belum siap. Hubungi Manajer/HR.'
    );
  }

  return new Error(fallbackMessage || 'Gagal memperbarui status pengajuan. Silakan coba lagi.');
}

async function callSubmitQrAttendance(client, {
  officeId,
  shiftCode,
  action,
  coords,
  deviceId,
}) {
  const { data, error } = await client.rpc('submit_qr_attendance', {
    p_office_id: officeId || null,
    p_shift_code: shiftCode || null,
    p_action: action,
    p_latitude: toFiniteNumberOrNull(coords?.latitude),
    p_longitude: toFiniteNumberOrNull(coords?.longitude),
    p_accuracy_meters: toFiniteNumberOrNull(coords?.accuracy),
    p_device_id: deviceId || null,
  });

  if (error) throw mapAttendanceRpcError(error);
  if (!data || typeof data !== 'object') {
    throw new Error('Respons absensi dari server tidak valid.');
  }
  return data;
}

export async function recordQrCheckInToDb(record) {
  const client = assertClient();
  const data = await callSubmitQrAttendance(client, {
    officeId: record.officeId,
    shiftCode: record.shiftId ?? record.shiftCode,
    action: 'check_in',
    coords: record.coords,
    deviceId: record.deviceId,
  });
  return mapAttendanceFromDb(data);
}

export async function recordQrCheckOutToDb({
  officeId,
  coords,
  deviceId,
  shiftCode,
}) {
  const client = assertClient();
  const data = await callSubmitQrAttendance(client, {
    officeId,
    shiftCode: shiftCode || null,
    action: 'check_out',
    coords,
    deviceId,
  });
  return mapAttendanceFromDb(data);
}

export async function fetchLeaveRequests({ employeeId } = {}) {
  const client = assertClient();
  let query = client
    .from('leave_requests')
    .select(LEAVE_REQUEST_COLUMNS)
    .order('created_at', { ascending: false });

  if (employeeId) {
    query = query.eq('employee_id', employeeId);
  }

  const { data, error } = await query;

  if (error) throw error;
  return (data || []).map(mapLeaveRequestFromDb);
}

export async function createLeaveRequestInDb(payload) {
  const client = assertClient();
  const row = {
    employee_id: payload.employeeId,
    employee_name: payload.employeeName,
    division: payload.division || 'Umum',
    type: payload.type,
    start_date: payload.startDate,
    end_date: payload.endDate,
    reason: payload.reason,
    status: 'Menunggu',
  };

  const { data, error } = await client
    .from('leave_requests')
    .insert(row)
    .select()
    .single();

  if (error) {
    const parsed = parseRpcAppError(error);
    if (parsed) throw createMappedRpcError(parsed);
    if (String(error?.message || '').includes('LEAVE_OVERLAP')) {
      throw new Error(
        'Tanggal cuti/izin ini tumpang tindih dengan pengajuan lain yang masih aktif untuk karyawan yang sama.'
      );
    }
    throw error;
  }
  return mapLeaveRequestFromDb(data);
}

export async function decideLeaveRequestInDb({ requestId, nextStatus, decisionNote }) {
  const client = assertClient();
  const { data, error } = await client.rpc('decide_leave_request', {
    p_request_id: requestId,
    p_decision: nextStatus,
    p_note: decisionNote || null,
  });

  if (error) {
    throw mapDecisionRpcError(
      error,
      'Gagal memperbarui status pengajuan cuti. Silakan coba lagi.'
    );
  }
  if (!data?.request) {
    throw new Error('Respons persetujuan cuti dari server tidak valid.');
  }

  return {
    request: mapLeaveRequestFromDb(data.request),
    quotaDeductedDays: Math.max(0, Number(data.quota_deducted_days) || 0),
  };
}

export async function fetchDeviceChangeRequests({ employeeId } = {}) {
  const client = assertClient();
  let query = client
    .from('device_change_requests')
    .select(DEVICE_REQUEST_COLUMNS)
    .order('created_at', { ascending: false });

  if (employeeId) {
    query = query.eq('employee_id', employeeId);
  }

  const { data, error } = await query;

  if (error) {
    if (isMissingDeviceSchemaError(error)) return [];
    throw error;
  }

  return (data || []).map(mapDeviceChangeRequestFromDb);
}

export async function verifyOrRegisterTrustedDeviceInDb({ deviceId, deviceLabel }) {
  const client = assertClient();
  const { data, error } = await client.rpc('register_first_trusted_device', {
    p_device_id: deviceId,
    p_device_label: deviceLabel || 'Browser',
  });

  if (error) {
    if (isMissingDeviceSchemaError(error)) {
      return { status: 'unconfigured' };
    }
    throw error;
  }

  return {
    status: data?.status || 'trusted',
    trustedDeviceId: data?.trusted_device_id || null,
    trustedDeviceLabel: data?.trusted_device_label || '',
    conflictEmployeeId: data?.conflict_employee_id || null,
    conflictEmployeeName: data?.conflict_employee_name || '',
  };
}

export async function createDeviceChangeRequestInDb(payload) {
  const client = assertClient();
  const { data: existingPending, error: checkError } = await client
    .from('device_change_requests')
    .select('*')
    .eq('employee_id', payload.employeeId)
    .eq('requested_device_id', payload.requestedDeviceId)
    .eq('status', 'Menunggu')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (checkError) {
    if (isMissingDeviceSchemaError(checkError)) {
      throw new Error(
        'Layanan izin perangkat belum siap. Hubungi Manajer/HR.'
      );
    }
    throw checkError;
  }

  if (existingPending) {
    return mapDeviceChangeRequestFromDb(existingPending);
  }

  const row = {
    employee_id: payload.employeeId,
    employee_name: payload.employeeName,
    division: payload.division || 'Umum',
    current_device_label: payload.currentDeviceLabel || '',
    requested_device_id: payload.requestedDeviceId,
    requested_device_label: payload.requestedDeviceLabel || 'Perangkat Baru',
    conflict_employee_id: payload.conflictEmployeeId || null,
    conflict_employee_name: payload.conflictEmployeeName || '',
    reason: payload.reason,
    status: 'Menunggu',
  };

  const { data, error } = await client
    .from('device_change_requests')
    .insert(row)
    .select()
    .single();

  if (error) {
    if (isMissingDeviceSchemaError(error)) {
      throw new Error(
        'Layanan izin perangkat belum siap. Hubungi Manajer/HR.'
      );
    }
    throw mapDuplicatePendingError(
      error,
      'Sudah ada pengajuan izin perangkat yang masih Menunggu untuk karyawan ini. Tunggu keputusan Manajer/HR terlebih dahulu.'
    );
  }

  return mapDeviceChangeRequestFromDb(data);
}

export async function decideDeviceChangeRequestInDb({
  requestId,
  nextStatus,
  decisionNote,
}) {
  const client = assertClient();
  const { data, error } = await client.rpc('decide_device_change_request', {
    p_request_id: requestId,
    p_decision: nextStatus,
    p_note: decisionNote || null,
  });

  if (error) {
    throw mapDecisionRpcError(
      error,
      'Gagal memperbarui izin perangkat. Silakan coba lagi.'
    );
  }
  if (!data?.request) {
    throw new Error('Respons persetujuan perangkat dari server tidak valid.');
  }

  return {
    request: mapDeviceChangeRequestFromDb(data.request),
    updatedEmployee: data.updated_employee
      ? mapEmployeeFromDb(data.updated_employee)
      : null,
    clearedEmployeeId: data.cleared_employee_id || null,
  };
}

export async function fetchPasswordChangeRequests({ employeeId } = {}) {
  const client = assertClient();
  let query = client
    .from('password_change_requests')
    .select(PASSWORD_REQUEST_COLUMNS)
    .order('created_at', { ascending: false });

  if (employeeId) {
    query = query.eq('employee_id', employeeId);
  }

  const { data, error } = await query;

  if (error) {
    if (isMissingPasswordSchemaError(error)) return [];
    throw error;
  }

  return (data || []).map(mapPasswordChangeRequestFromDb);
}

export async function createPasswordChangeRequestInDb(payload) {
  const client = assertClient();
  const { data: existingPending, error: checkError } = await client
    .from('password_change_requests')
    .select('*')
    .eq('employee_id', payload.employeeId)
    .eq('status', 'Menunggu')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (checkError) {
    if (isMissingPasswordSchemaError(checkError)) {
      throw new Error(
        'Layanan izin ganti password belum siap. Hubungi Manajer/HR.'
      );
    }
    throw checkError;
  }

  if (existingPending) {
    return mapPasswordChangeRequestFromDb(existingPending);
  }

  const row = {
    user_id: payload.userId,
    employee_id: payload.employeeId,
    employee_name: payload.employeeName,
    division: payload.division || 'Umum',
    reason: payload.reason,
    status: 'Menunggu',
  };

  const { data, error } = await client
    .from('password_change_requests')
    .insert(row)
    .select()
    .single();

  if (error) {
    if (isMissingPasswordSchemaError(error)) {
      throw new Error(
        'Layanan izin ganti password belum siap. Hubungi Manajer/HR.'
      );
    }
    throw mapDuplicatePendingError(
      error,
      'Sudah ada pengajuan ganti password yang masih Menunggu untuk karyawan ini. Tunggu keputusan Manajer/HR terlebih dahulu.'
    );
  }

  return mapPasswordChangeRequestFromDb(data);
}

export async function decidePasswordChangeRequestInDb({
  requestId,
  nextStatus,
  decisionNote,
}) {
  const client = assertClient();
  const { data, error } = await client.rpc('decide_password_change_request', {
    p_request_id: requestId,
    p_decision: nextStatus,
    p_note: decisionNote || null,
  });

  if (error) {
    throw mapDecisionRpcError(
      error,
      'Gagal memperbarui izin ganti password. Silakan coba lagi.'
    );
  }
  if (!data?.request) {
    throw new Error('Respons persetujuan ganti password dari server tidak valid.');
  }

  return {
    request: mapPasswordChangeRequestFromDb(data.request),
  };
}

export async function changeOwnPasswordInDb({
  requestId,
  email,
  currentPassword,
  newPassword,
}) {
  const client = assertClient();
  const { data, error } = await client.functions.invoke('change-own-password', {
    body: {
      requestId,
      currentPassword,
      newPassword,
    },
  });

  if (error) {
    const serverMessage = await extractEdgeFunctionErrorMessage(error);
    if (serverMessage) {
      throwUserFacingError(serverMessage);
    }

    throw new Error(
      error.message?.includes('Failed to send a request to the Edge Function')
        ? 'Layanan ganti password belum siap. Hubungi Manajer/HR.'
        : error.message || 'Gagal mengganti password.'
    );
  }

  if (!data?.request) {
    throw new Error('Respons penggantian password dari server tidak lengkap.');
  }

  if (email) {
    await client.auth
      .signInWithPassword({ email, password: newPassword })
      .catch(() => {});
  }

  return mapPasswordChangeRequestFromDb(data.request);
}

export async function fetchLateCheckinRequests({ employeeId, attendanceDate } = {}) {
  const client = assertClient();
  let query = client
    .from('late_checkin_requests')
    .select(LATE_REQUEST_COLUMNS)
    .order('created_at', { ascending: false });

  if (employeeId) {
    query = query.eq('employee_id', employeeId);
  }
  if (attendanceDate) {
    query = query.eq('attendance_date', attendanceDate);
  }

  const { data, error } = await query;

  if (error) {
    if (isMissingLateSchemaError(error)) return [];
    throw error;
  }

  return (data || []).map(mapLateCheckinRequestFromDb);
}

export async function createLateCheckinRequestInDb(payload) {
  const client = assertClient();
  const officeId = String(payload?.officeId || '').trim();
  const shiftCode = String(payload?.shiftCode || '').trim();
  const reason = String(payload?.reason || '').trim();

  if (!officeId || !shiftCode) {
    throwUserFacingError('Data izin terlambat belum lengkap. Muat ulang halaman lalu coba lagi.');
  }
  if (reason.length < 5) {
    throwUserFacingError('Masukkan alasan keterlambatan minimal 5 karakter.');
  }
  if (reason.length > 500) {
    throwUserFacingError('Alasan keterlambatan maksimal 500 karakter.');
  }

  // Server-authoritative: RPC submit_late_checkin_request menurunkan tanggal, kantor,
  // shift, label, dan requested_time (WITA) dari DB; client hanya memilih shift + alasan.
  const { data, error } = await client.rpc('submit_late_checkin_request', {
    p_office_id: officeId,
    p_shift_code: shiftCode,
    p_reason: reason,
  });

  if (error) {
    const parsed = parseRpcAppError(error);
    if (parsed) throw createMappedRpcError(parsed);
    if (isMissingLateSchemaError(error)) {
      throwUserFacingError('Layanan izin terlambat belum siap. Hubungi Manajer/HR.');
    }
    throw error;
  }

  if (!data || typeof data !== 'object') {
    throw new Error('Respons izin terlambat dari server tidak valid.');
  }

  return mapLateCheckinRequestFromDb(data);
}

export async function decideLateCheckinRequestInDb({
  requestId,
  nextStatus,
  decisionNote,
}) {
  const client = assertClient();
  const { data, error } = await client.rpc('decide_late_checkin_request', {
    p_request_id: requestId,
    p_decision: nextStatus,
    p_note: decisionNote || '',
  });

  if (error) {
    throw mapDecisionRpcError(
      error,
      'Gagal memperbarui izin terlambat. Silakan coba lagi.'
    );
  }
  if (!data?.request) {
    throw new Error('Respons persetujuan izin terlambat dari server tidak valid.');
  }

  return {
    request: mapLateCheckinRequestFromDb(data.request),
    attendanceRecord: data.attendance_record
      ? mapAttendanceFromDb(data.attendance_record)
      : null,
  };
}

function buildRealtimeEvent(payload, mapper) {
  return {
    eventType: payload?.eventType || '',
    record: payload?.new && payload.new.id ? mapper(payload.new) : null,
    oldId: payload?.old && payload.old.id ? payload.old.id : null,
  };
}

let realtimeChannelSeq = 0;

function nextRealtimeChannelName(prefix) {
  realtimeChannelSeq += 1;
  return `${prefix}-${Date.now()}-${realtimeChannelSeq}`;
}

export function subscribeToWorkspaceChanges({
  onOfficeShiftsChange,
  onEmployeesChange,
  onAttendanceChange,
  onRequestsChange,
  onDeviceRequestsChange,
  onPasswordRequestsChange,
  onLateRequestsChange,
}) {
  const client = assertClient();
  const channel = client
    .channel(nextRealtimeChannelName('gsu-absensi-realtime'))
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'office_shifts' },
      (payload) => onOfficeShiftsChange?.(buildRealtimeEvent(payload, mapOfficeShiftFromDb))
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'employees' },
      (payload) => onEmployeesChange?.(buildRealtimeEvent(payload, mapEmployeeFromDb))
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'attendance_records' },
      (payload) => onAttendanceChange?.(buildRealtimeEvent(payload, mapAttendanceFromDb))
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'leave_requests' },
      (payload) => onRequestsChange?.(buildRealtimeEvent(payload, mapLeaveRequestFromDb))
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'device_change_requests' },
      (payload) =>
        onDeviceRequestsChange?.(buildRealtimeEvent(payload, mapDeviceChangeRequestFromDb))
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'password_change_requests' },
      (payload) =>
        onPasswordRequestsChange?.(buildRealtimeEvent(payload, mapPasswordChangeRequestFromDb))
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'late_checkin_requests' },
      (payload) =>
        onLateRequestsChange?.(buildRealtimeEvent(payload, mapLateCheckinRequestFromDb))
    )
    .subscribe();

  return () => {
    client.removeChannel(channel);
  };
}

/**
 * Langganan realtime ringan khusus halaman /absen (tanpa tabel persetujuan yang
 * tidak relevan). RLS membatasi event ke data milik karyawan yang login.
 */
export function subscribeToAbsenChanges({
  onOfficeShiftsChange,
  onEmployeesChange,
  onAttendanceChange,
  onLateRequestsChange,
} = {}) {
  const client = assertClient();
  const channel = client
    .channel(nextRealtimeChannelName('gsu-absen-realtime'))
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'office_shifts' },
      (payload) => onOfficeShiftsChange?.(buildRealtimeEvent(payload, mapOfficeShiftFromDb))
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'employees' },
      (payload) => onEmployeesChange?.(buildRealtimeEvent(payload, mapEmployeeFromDb))
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'attendance_records' },
      (payload) => onAttendanceChange?.(buildRealtimeEvent(payload, mapAttendanceFromDb))
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'late_checkin_requests' },
      (payload) =>
        onLateRequestsChange?.(buildRealtimeEvent(payload, mapLateCheckinRequestFromDb))
    )
    .subscribe();

  return () => {
    client.removeChannel(channel);
  };
}
