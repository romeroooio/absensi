import { beforeEach, describe, it, expect, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  invoke: vi.fn(),
  getSession: vi.fn(),
  signInWithPassword: vi.fn(),
  channel: vi.fn(),
  removeChannel: vi.fn(),
}));

vi.mock('../utils/supabase.js', () => ({
  supabase: {
    from: (...args) => mocks.from(...args),
    rpc: (...args) => mocks.rpc(...args),
    functions: { invoke: (...args) => mocks.invoke(...args) },
    channel: (...args) => mocks.channel(...args),
    removeChannel: (...args) => mocks.removeChannel(...args),
    auth: {
      getSession: (...args) => mocks.getSession(...args),
      signInWithPassword: (...args) => mocks.signInWithPassword(...args),
    },
  },
  isSupabaseConfigured: true,
  supabaseConfigError: '',
}));

import {
  cancelSelfOffDayInDb,
  changeOwnPasswordInDb,
  createEmployeeWithAccountInDb,
  createLateCheckinRequestInDb,
  createLeaveRequestInDb,
  decideLateCheckinRequestInDb,
  decideLeaveRequestInDb,
  fetchAttendanceAuditLogs,
  fetchAttendanceRecordForDate,
  fetchAttendanceRecords,
  fetchEmployeeSelfOffRecords,
  fetchEmployees,
  fetchOfficesAndShifts,
  recordQrCheckInToDb,
  recordQrCheckOutToDb,
  setSelfOffDayInDb,
  subscribeToAbsenChanges,
  subscribeToWorkspaceChanges,
  updateOfficeLocationInDb,
  upsertAttendanceRecordToDb,
  upsertOfficeShiftInDb,
  verifyOrRegisterTrustedDeviceInDb,
} from './supabaseRepository.js';

let queryHandler = () => ({ data: [], error: null });

function createQuery(table) {
  const query = { table, operations: [] };
  const chainable = [
    'select',
    'order',
    'range',
    'gte',
    'lte',
    'eq',
    'limit',
    'insert',
    'update',
    'upsert',
    'delete',
  ];
  for (const method of chainable) {
    query[method] = (...args) => {
      query.operations.push({ method, args });
      return query;
    };
  }
  for (const method of ['single', 'maybeSingle']) {
    query[method] = (...args) => {
      query.operations.push({ method, args });
      return Promise.resolve(queryHandler(query, method));
    };
  }
  query.then = (onFulfilled, onRejected) =>
    Promise.resolve().then(() => queryHandler(query)).then(onFulfilled, onRejected);
  return query;
}

function opArgs(query, method) {
  const op = query.operations.find((item) => item.method === method);
  return op ? op.args : null;
}

function makeAttendanceRow(overrides = {}) {
  return {
    id: 'att-1',
    employee_id: 'emp-1',
    employee_name: 'Made Wirawan',
    attendance_date: '2026-12-19',
    status: 'Hadir',
    check_in_time: '08:00',
    check_out_time: null,
    office_id: 'tanah-lot-1',
    office_name: 'Tanah Lot 1',
    shift_code: 'pagi',
    shift_label: 'Pagi (08.00–16.00)',
    source: 'qr-absen',
    note: '',
    check_in_accuracy: 12,
    check_in_distance_meters: 20,
    check_out_accuracy: null,
    check_out_distance_meters: null,
    fraud_flags: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  queryHandler = () => ({ data: [], error: null });
  mocks.from.mockImplementation((table) => createQuery(table));
  mocks.getSession.mockResolvedValue({ data: { session: null } });
  mocks.signInWithPassword.mockResolvedValue({ data: {}, error: null });
});

describe('fetchAttendanceRecords', () => {
  it('paginates through 1000-row pages and stops on a short page', async () => {
    const page0 = Array.from({ length: 1000 }, (_, i) =>
      makeAttendanceRow({ id: `att-${i}`, employee_id: `emp-${i}` })
    );
    const page1 = [makeAttendanceRow({ id: 'att-last', employee_id: 'emp-last' })];
    const seenRanges = [];
    queryHandler = (query) => {
      const range = opArgs(query, 'range');
      seenRanges.push(range);
      return { data: range[0] === 0 ? page0 : page1, error: null };
    };
    const onTruncated = vi.fn();

    const rows = await fetchAttendanceRecords({
      startDate: '2026-11-28',
      endDate: '2026-12-27',
      employeeId: 'emp-1',
      onTruncated,
    });

    expect(mocks.from).toHaveBeenCalledTimes(2);
    expect(seenRanges).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
    expect(rows).toHaveLength(1001);
    expect(onTruncated).not.toHaveBeenCalled();
    expect(rows[0]).toMatchObject({
      id: 'att-0',
      employeeId: 'emp-0',
      date: '2026-12-19',
      checkInTime: '08:00',
      shiftId: 'pagi',
      fraudFlags: [],
      checkInAccuracy: 12,
      checkInDistanceMeters: 20,
    });
  });

  it('applies date and employee filters and ordering to the query', async () => {
    let captured = null;
    queryHandler = (query) => {
      captured = query;
      return { data: [], error: null };
    };
    await fetchAttendanceRecords({
      startDate: '2026-11-28',
      endDate: '2026-12-27',
      employeeId: 'emp-1',
      includeTelemetry: false,
    });
    expect(opArgs(captured, 'gte')).toEqual(['attendance_date', '2026-11-28']);
    expect(opArgs(captured, 'lte')).toEqual(['attendance_date', '2026-12-27']);
    expect(opArgs(captured, 'eq')).toEqual(['employee_id', 'emp-1']);
    expect(captured.operations.filter((op) => op.method === 'order')).toHaveLength(2);
    const selectColumns = opArgs(captured, 'select')[0];
    expect(selectColumns).not.toContain('fraud_flags');
  });

  it('flags truncation when the 10-page safety cap is reached with full pages', async () => {
    queryHandler = () => ({
      data: Array.from({ length: 1000 }, (_, i) => makeAttendanceRow({ id: `att-${i}` })),
      error: null,
    });
    const onTruncated = vi.fn();
    const rows = await fetchAttendanceRecords({ startDate: '2026-11-28', onTruncated });
    expect(mocks.from).toHaveBeenCalledTimes(10);
    expect(rows).toHaveLength(10000);
    expect(onTruncated).toHaveBeenCalledTimes(1);
  });

  it('does not flag truncation for an exact 1000-row dataset followed by an empty page', async () => {
    let page = 0;
    queryHandler = () => {
      const current = page;
      page += 1;
      return {
        data:
          current === 0
            ? Array.from({ length: 1000 }, (_, i) => makeAttendanceRow({ id: `att-${i}` }))
            : [],
        error: null,
      };
    };
    const onTruncated = vi.fn();
    const rows = await fetchAttendanceRecords({ startDate: '2026-11-28', onTruncated });
    expect(mocks.from).toHaveBeenCalledTimes(2);
    expect(rows).toHaveLength(1000);
    expect(onTruncated).not.toHaveBeenCalled();
  });

  it('falls back to legacy columns when telemetry columns are missing', async () => {
    let call = 0;
    queryHandler = (query) => {
      call += 1;
      const columns = opArgs(query, 'select')[0];
      if (columns.includes('fraud_flags')) {
        return {
          data: null,
          error: { code: '42703', message: 'column "fraud_flags" does not exist' },
        };
      }
      return { data: [makeAttendanceRow({ fraud_flags: undefined })], error: null };
    };
    const rows = await fetchAttendanceRecords({ startDate: '2026-11-28' });
    expect(call).toBe(2);
    expect(rows).toHaveLength(1);
    expect(rows[0].fraudFlags).toEqual([]);
  });

  it('sanitizes telemetry flags and numeric telemetry fields', async () => {
    queryHandler = () => ({
      data: [
        makeAttendanceRow({
          fraud_flags: ['SHARED_DEVICE_SAME_DAY', 123, null, 'IDENTICAL_COORDS'],
          check_in_accuracy: '12.5',
          check_in_distance_meters: '20',
          check_out_accuracy: 'abc',
          check_out_distance_meters: '',
        }),
      ],
      error: null,
    });
    const [row] = await fetchAttendanceRecords({ startDate: '2026-11-28' });
    expect(row.fraudFlags).toEqual(['SHARED_DEVICE_SAME_DAY', 'IDENTICAL_COORDS']);
    expect(row.checkInAccuracy).toBe(12.5);
    expect(row.checkInDistanceMeters).toBe(20);
    expect(row.checkOutAccuracy).toBeNull();
    expect(row.checkOutDistanceMeters).toBeNull();
  });

  it('throws database errors that are not missing telemetry columns', async () => {
    queryHandler = () => ({ data: null, error: { code: '500', message: 'boom' } });
    await expect(fetchAttendanceRecords({ startDate: '2026-11-28' })).rejects.toThrow('boom');
  });
});

describe('fetchEmployees and fetchOfficesAndShifts', () => {
  it('maps employee rows with safe defaults', async () => {
    queryHandler = () => ({
      data: [
        {
          id: 'emp-1',
          name: 'Made Wirawan',
          initials: 'MW',
          division: 'Operasional',
          leave_quota: '12',
          used_leave: '2',
          off_weekdays: [0, 6],
        },
      ],
      error: null,
    });
    const rows = await fetchEmployees({ employeeId: 'emp-1' });
    expect(rows[0]).toMatchObject({
      id: 'emp-1',
      nip: '',
      name: 'Made Wirawan',
      role: 'Karyawan',
      division: 'Operasional',
      leaveQuota: 12,
      usedLeave: 2,
      offWeekdays: [0, 6],
      officeId: null,
    });
  });

  it('loads authenticated offices with geofence columns and shifts', async () => {
    mocks.getSession.mockResolvedValue({ data: { session: { access_token: 'token' } } });
    const queries = [];
    queryHandler = (query) => {
      queries.push(query);
      if (query.table === 'offices') {
        return {
          data: [
            {
              id: 'tanah-lot-1',
              name: 'Tanah Lot 1',
              latitude: -8.65,
              longitude: 115.21,
              radius_meters: 75,
            },
          ],
          error: null,
        };
      }
      return {
        data: [
          {
            id: 'shift-1',
            office_id: 'tanah-lot-1',
            shift_code: 'pagi',
            label: 'Pagi',
            start_time: '08:00',
            end_time: '16:00',
            sort_order: 1,
          },
        ],
        error: null,
      };
    };
    const result = await fetchOfficesAndShifts();
    expect(result.authMode).toBe('auth');
    expect(opArgs(queries[0], 'select')[0]).toContain('latitude');
    expect(result.offices[0]).toMatchObject({
      id: 'tanah-lot-1',
      latitude: -8.65,
      longitude: 115.21,
      radiusMeters: 75,
    });
    expect(result.shifts[0]).toMatchObject({
      officeId: 'tanah-lot-1',
      shiftCode: 'pagi',
      startTime: '08:00',
      endTime: '16:00',
      isActive: true,
      checkinOpenTime: null,
      checkoutCloseTime: null,
    });
  });

  it('falls back to legacy shift columns when custom window columns are missing', async () => {
    const selects = [];
    queryHandler = (query) => {
      if (query.table === 'offices') {
        return { data: [{ id: 'sanur', name: 'Sanur' }], error: null };
      }
      const columns = opArgs(query, 'select')[0];
      selects.push(columns);
      if (columns.includes('checkin_open_time')) {
        return { data: null, error: { code: '42703', message: 'column checkin_open_time does not exist' } };
      }
      return {
        data: [
          {
            id: 'shift-1',
            office_id: 'sanur',
            shift_code: 'pagi',
            label: 'Pagi',
            start_time: '07:00',
            end_time: '15:00',
            weekend_end_time: null,
            sort_order: 1,
          },
        ],
        error: null,
      };
    };
    const result = await fetchOfficesAndShifts();
    expect(selects).toHaveLength(2);
    expect(result.shifts[0]).toMatchObject({
      officeId: 'sanur',
      shiftCode: 'pagi',
      isActive: true,
      checkinOpenTime: null,
      checkoutOpenTime: null,
    });
  });

  it('loads anon offices with only id and name columns', async () => {
    let officesSelect = null;
    queryHandler = (query) => {
      if (query.table === 'offices') {
        officesSelect = opArgs(query, 'select')[0];
        return { data: [{ id: 'sanur', name: 'Sanur' }], error: null };
      }
      return { data: [], error: null };
    };
    const result = await fetchOfficesAndShifts();
    expect(result.authMode).toBe('anon');
    expect(officesSelect).toBe('id, name');
    expect(result.offices).toEqual([
      { id: 'sanur', name: 'Sanur', latitude: null, longitude: null, radiusMeters: null },
    ]);
  });

  it('falls back to id/name offices when geo columns are denied', async () => {
    mocks.getSession.mockResolvedValue({ data: { session: { access_token: 'token' } } });
    const selects = [];
    queryHandler = (query) => {
      if (query.table === 'offices') {
        const columns = opArgs(query, 'select')[0];
        selects.push(columns);
        if (columns.includes('latitude')) {
          return { data: null, error: { code: '42501', message: 'permission denied' } };
        }
        return { data: [{ id: 'sanur', name: 'Sanur' }], error: null };
      }
      return { data: [], error: null };
    };
    const result = await fetchOfficesAndShifts();
    expect(selects).toHaveLength(2);
    expect(result.offices[0].latitude).toBeNull();
  });
});

describe('updateOfficeLocationInDb and upsertOfficeShiftInDb', () => {
  it('maps a missing-geo-columns error to an Indonesian service message', async () => {
    queryHandler = () => ({
      data: null,
      error: { code: '42703', message: 'column "latitude" does not exist' },
    });
    await expect(
      updateOfficeLocationInDb({
        officeId: 'sanur',
        latitude: -8.7,
        longitude: 115.2,
        radiusMeters: 75,
      })
    ).rejects.toThrow('Layanan lokasi GPS kantor belum siap');
  });

  it('upserts office shift config and maps custom window columns', async () => {
    let captured = null;
    queryHandler = (query) => {
      captured = query;
      return {
        data: {
          id: 'shift-1',
          office_id: 'sanur',
          shift_code: 'pagi',
          label: 'Pagi (07.00–15.00)',
          start_time: '07:00:00',
          end_time: '15:00:00',
          weekend_end_time: null,
          is_active: true,
          checkin_open_time: '06:50:00',
          checkin_close_time: '07:45:00',
          checkout_open_time: '15:00:00',
          weekend_checkout_open_time: null,
          checkout_close_time: '20:00:00',
          sort_order: 1,
        },
        error: null,
      };
    };
    const saved = await upsertOfficeShiftInDb({
      officeId: 'sanur',
      shiftCode: 'pagi',
      label: 'Pagi (07.00–15.00)',
      startTime: '07:00',
      endTime: '15:00',
      isActive: true,
      checkinOpenTime: '06:50',
      checkinCloseTime: '07:45',
      checkoutOpenTime: '15:00',
      checkoutCloseTime: '20:00',
      sortOrder: 1,
    });
    expect(opArgs(captured, 'upsert')[1]).toEqual({ onConflict: 'office_id,shift_code' });
    expect(saved).toMatchObject({
      officeId: 'sanur',
      shiftCode: 'pagi',
      isActive: true,
      checkinOpenTime: '06:50:00',
      checkoutCloseTime: '20:00:00',
    });
  });

  it('maps missing custom shift columns error to a user-facing message', async () => {
    queryHandler = () => ({
      data: null,
      error: { code: '42703', message: 'column "checkin_open_time" does not exist' },
    });
    await expect(
      upsertOfficeShiftInDb({
        officeId: 'sanur',
        shiftCode: 'pagi',
        label: 'Pagi',
        startTime: '07:00',
        endTime: '15:00',
      })
    ).rejects.toMatchObject({ userFacing: true });
  });
});

describe('recordQrCheckInToDb / recordQrCheckOutToDb', () => {
  it('calls submit_qr_attendance for check-in with normalized coordinates', async () => {
    mocks.rpc.mockResolvedValue({ data: makeAttendanceRow(), error: null });
    const result = await recordQrCheckInToDb({
      officeId: 'tanah-lot-1',
      shiftId: 'pagi',
      coords: { latitude: '-8.65', longitude: '115.21', accuracy: '12.5' },
      deviceId: 'dev-1',
    });
    expect(mocks.rpc).toHaveBeenCalledWith('submit_qr_attendance', {
      p_office_id: 'tanah-lot-1',
      p_shift_code: 'pagi',
      p_action: 'check_in',
      p_latitude: -8.65,
      p_longitude: 115.21,
      p_accuracy_meters: 12.5,
      p_device_id: 'dev-1',
    });
    expect(result).toMatchObject({ id: 'att-1', employeeId: 'emp-1', status: 'Hadir' });
  });

  it('converts NaN, null, and empty coordinates to null', async () => {
    mocks.rpc.mockResolvedValue({ data: makeAttendanceRow(), error: null });
    await recordQrCheckInToDb({
      officeId: 'tanah-lot-1',
      shiftId: 'pagi',
      coords: { latitude: Number.NaN, longitude: null, accuracy: '' },
      deviceId: '',
    });
    expect(mocks.rpc).toHaveBeenCalledWith(
      'submit_qr_attendance',
      expect.objectContaining({
        p_latitude: null,
        p_longitude: null,
        p_accuracy_meters: null,
        p_device_id: null,
      })
    );
  });

  it('calls submit_qr_attendance for check-out with optional shift code', async () => {
    mocks.rpc.mockResolvedValue({
      data: makeAttendanceRow({ check_out_time: '16:00', check_out_accuracy: 10 }),
      error: null,
    });
    const result = await recordQrCheckOutToDb({
      officeId: 'tanah-lot-1',
      coords: { latitude: -8.65, longitude: 115.21, accuracy: 10 },
      deviceId: 'dev-1',
    });
    expect(mocks.rpc).toHaveBeenCalledWith(
      'submit_qr_attendance',
      expect.objectContaining({ p_action: 'check_out', p_shift_code: null })
    );
    expect(result.checkOutTime).toBe('16:00');
    expect(result.checkOutAccuracy).toBe(10);
  });

  it('maps RPC application error prefixes and preserves their code', async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { code: 'P0001', message: 'CHECKIN_CLOSED: Batas waktu check-in sudah tutup.' },
    });
    await expect(
      recordQrCheckInToDb({ officeId: 'sanur', shiftId: 'pagi', coords: null, deviceId: 'd' })
    ).rejects.toMatchObject({
      code: 'CHECKIN_CLOSED',
      message: 'Batas waktu check-in sudah tutup.',
    });
  });

  it('maps NON_ATTENDANCE_RECORD_EXISTS and OFFICE_MISMATCH codes', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'NON_ATTENDANCE_RECORD_EXISTS: sudah dicatat HR sebagai Cuti.' },
    });
    await expect(
      recordQrCheckInToDb({ officeId: 'sanur', shiftId: 'pagi', coords: null, deviceId: 'd' })
    ).rejects.toMatchObject({ code: 'NON_ATTENDANCE_RECORD_EXISTS' });

    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'OFFICE_MISMATCH: sudah check-in di kantor lain.' },
    });
    await expect(
      recordQrCheckOutToDb({ officeId: 'sanur', coords: null, deviceId: 'd' })
    ).rejects.toMatchObject({ code: 'OFFICE_MISMATCH' });
  });

  it('maps missing schema and unknown network errors to Indonesian messages', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function submit_qr_attendance' },
    });
    await expect(
      recordQrCheckInToDb({ officeId: 'sanur', shiftId: 'pagi', coords: null, deviceId: 'd' })
    ).rejects.toThrow('Layanan absensi belum siap. Hubungi Manajer/HR.');

    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'some unexpected network failure' },
    });
    await expect(
      recordQrCheckInToDb({ officeId: 'sanur', shiftId: 'pagi', coords: null, deviceId: 'd' })
    ).rejects.toThrow('Gagal mencatat absensi. Silakan periksa koneksi lalu coba lagi.');
  });

  it('rejects invalid RPC response payloads', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    await expect(
      recordQrCheckInToDb({ officeId: 'sanur', shiftId: 'pagi', coords: null, deviceId: 'd' })
    ).rejects.toThrow('Respons absensi dari server tidak valid.');
  });

  it('handles rapid concurrent double-scan where the second call hits ALREADY_CHECKED_IN', async () => {
    mocks.rpc
      .mockResolvedValueOnce({ data: makeAttendanceRow(), error: null })
      .mockResolvedValueOnce({
        data: null,
        error: { message: 'ALREADY_CHECKED_IN: Anda sudah check-in hari ini.' },
      });
    const results = await Promise.allSettled([
      recordQrCheckInToDb({ officeId: 'sanur', shiftId: 'pagi', coords: null, deviceId: 'd' }),
      recordQrCheckInToDb({ officeId: 'sanur', shiftId: 'pagi', coords: null, deviceId: 'd' }),
    ]);
    expect(results[0].status).toBe('fulfilled');
    expect(results[1].status).toBe('rejected');
    expect(results[1].reason.code).toBe('ALREADY_CHECKED_IN');
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
  });
});

describe('employee account and leave requests', () => {
  it('maps create-employee-account success response', async () => {
    mocks.invoke.mockResolvedValue({
      data: {
        employee: { id: 'emp-1', name: 'Budi', initials: 'BU' },
        account: { email: 'budi@example.com', role: 'employee' },
      },
      error: null,
    });
    const result = await createEmployeeWithAccountInDb({
      name: 'Budi',
      initials: 'BU',
      email: 'budi@example.com',
      accountPassword: 'abc12345',
    });
    expect(result.employee).toMatchObject({ id: 'emp-1', name: 'Budi', division: 'Umum' });
    expect(result.account).toEqual({ email: 'budi@example.com', role: 'employee' });
  });

  it('surfaces the server error message from the Edge Function JSON body', async () => {
    mocks.invoke.mockResolvedValue({
      data: null,
      error: {
        message: 'Edge Function returned a non-2xx status code',
        context: { json: async () => ({ error: 'Email sudah dipakai akun lain.' }) },
      },
    });
    await expect(createEmployeeWithAccountInDb({ name: 'Budi' })).rejects.toMatchObject({
      message: 'Email sudah dipakai akun lain.',
      userFacing: true,
    });
  });

  it('marks change-own-password server errors as user-facing', async () => {
    mocks.invoke.mockResolvedValue({
      data: null,
      error: {
        message: 'Edge Function returned a non-2xx status code',
        context: { json: async () => ({ error: 'Password lama tidak sesuai.' }) },
      },
    });
    await expect(
      changeOwnPasswordInDb({
        requestId: 'req-1',
        email: 'budi@example.com',
        currentPassword: 'lama',
        newPassword: 'baru12345',
      })
    ).rejects.toMatchObject({ message: 'Password lama tidak sesuai.', userFacing: true });
  });

  it('maps unreachable Edge Function and incomplete responses', async () => {
    mocks.invoke.mockResolvedValueOnce({
      data: null,
      error: {
        message: 'Failed to send a request to the Edge Function',
        context: { json: async () => { throw new Error('no body'); } },
      },
    });
    await expect(createEmployeeWithAccountInDb({ name: 'Budi' })).rejects.toThrow(
      'Layanan pembuatan akun belum siap. Hubungi Manajer/HR.'
    );

    mocks.invoke.mockResolvedValueOnce({ data: {}, error: null });
    await expect(createEmployeeWithAccountInDb({ name: 'Budi' })).rejects.toThrow(
      'Respons pembuatan akun karyawan dari server tidak lengkap.'
    );
  });

  it('maps LEAVE_OVERLAP RPC prefix to its parsed code and message', async () => {
    queryHandler = () => ({
      data: null,
      error: { code: 'P0001', message: 'LEAVE_OVERLAP: bentrok dengan cuti lain.' },
    });
    await expect(
      createLeaveRequestInDb({
        employeeId: 'emp-1',
        employeeName: 'Budi',
        type: 'Cuti',
        startDate: '2026-12-20',
        endDate: '2026-12-21',
        reason: 'Liburan',
      })
    ).rejects.toMatchObject({
      code: 'LEAVE_OVERLAP',
      message: 'bentrok dengan cuti lain.',
    });
  });

  it('maps LEAVE_OVERLAP text without an RPC prefix', async () => {
    queryHandler = () => ({
      data: null,
      error: { message: 'trigger failed with LEAVE_OVERLAP in body' },
    });
    await expect(
      createLeaveRequestInDb({ employeeId: 'emp-1', type: 'Cuti', startDate: '2026-12-20', endDate: '2026-12-21', reason: 'x' })
    ).rejects.toThrow('tumpang tindih');
  });
});

describe('late check-in requests', () => {
  const existingLate = {
    id: 'late-1',
    user_id: 'user-1',
    employee_id: 'emp-1',
    employee_name: 'Budi',
    division: 'Operasional',
    attendance_date: '2026-12-19',
    office_id: 'sanur',
    office_name: 'Sanur',
    shift_code: 'pagi',
    shift_label: 'Pagi',
    requested_time: '08:45',
    reason: 'Macet',
    status: 'Menunggu',
    created_at: '2026-12-19T00:45:00Z',
  };

  it('submits through submit_late_checkin_request RPC with trimmed inputs and maps the row', async () => {
    mocks.rpc.mockResolvedValue({ data: existingLate, error: null });
    const result = await createLateCheckinRequestInDb({
      userId: 'user-spoofed',
      employeeId: 'emp-spoofed',
      attendanceDate: '2099-01-01',
      officeId: ' sanur ',
      shiftCode: 'pagi',
      reason: '  Macet parah di jalan  ',
    });
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc).toHaveBeenCalledWith('submit_late_checkin_request', {
      p_office_id: 'sanur',
      p_shift_code: 'pagi',
      p_reason: 'Macet parah di jalan',
    });
    expect(mocks.from).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      id: 'late-1',
      kind: 'late',
      type: 'Izin Terlambat',
      attendanceDate: '2026-12-19',
      startDate: '2026-12-19',
      endDate: '2026-12-19',
      officeName: 'Sanur',
      requestedTime: '08:45',
      status: 'Menunggu',
    });
  });

  it('returns the existing Menunggu row from the server without any direct table write', async () => {
    mocks.rpc.mockResolvedValue({ data: existingLate, error: null });
    const first = await createLateCheckinRequestInDb({
      officeId: 'sanur',
      shiftCode: 'pagi',
      reason: 'Macet',
    });
    const second = await createLateCheckinRequestInDb({
      officeId: 'sanur',
      shiftCode: 'pagi',
      reason: 'Macet',
    });
    expect(first.id).toBe('late-1');
    expect(second.id).toBe('late-1');
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it('maps RPC app error prefixes to coded errors for errorMessages', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: {
        code: 'P0001',
        message: 'LATE_REQUEST_NOT_ALLOWED: Jendela check-in QR masih terbuka hingga pukul 08:30.',
      },
    });
    await expect(
      createLateCheckinRequestInDb({ officeId: 'sanur', shiftCode: 'pagi', reason: 'Macet' })
    ).rejects.toMatchObject({ code: 'LATE_REQUEST_NOT_ALLOWED' });

    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: {
        code: 'P0001',
        message: 'LEAVE_OVERLAP: Anda memiliki pengajuan Cuti yang masih aktif untuk hari ini.',
      },
    });
    await expect(
      createLateCheckinRequestInDb({ officeId: 'sanur', shiftCode: 'pagi', reason: 'Macet' })
    ).rejects.toMatchObject({ code: 'LEAVE_OVERLAP' });
  });

  it('maps a missing submit_late_checkin_request function to service-not-ready', async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: {
        code: 'PGRST202',
        message: 'Could not find the function public.submit_late_checkin_request in the schema cache',
      },
    });
    await expect(
      createLateCheckinRequestInDb({ officeId: 'sanur', shiftCode: 'pagi', reason: 'Macet' })
    ).rejects.toMatchObject({
      message: 'Layanan izin terlambat belum siap. Hubungi Manajer/HR.',
      userFacing: true,
    });
  });

  it('validates office, shift, and reason before calling the RPC', async () => {
    await expect(
      createLateCheckinRequestInDb({ shiftCode: 'pagi', reason: 'Macet' })
    ).rejects.toMatchObject({ userFacing: true });
    await expect(
      createLateCheckinRequestInDb({ officeId: 'sanur', shiftCode: 'pagi', reason: ' x ' })
    ).rejects.toThrow('minimal 5 karakter');
    await expect(
      createLateCheckinRequestInDb({
        officeId: 'sanur',
        shiftCode: 'pagi',
        reason: 'a'.repeat(501),
      })
    ).rejects.toThrow('maksimal 500 karakter');
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('rejects an invalid RPC response payload', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    await expect(
      createLateCheckinRequestInDb({ officeId: 'sanur', shiftCode: 'pagi', reason: 'Macet' })
    ).rejects.toThrow('Respons izin terlambat dari server tidak valid.');
  });

  it('maps decide_late_checkin_request responses and errors', async () => {
    mocks.rpc.mockResolvedValue({
      data: {
        request: { ...existingLate, status: 'Disetujui', decided_at: '2026-12-19T01:00:00Z' },
        attendance_record: makeAttendanceRow({ status: 'Terlambat', check_in_time: '08:45' }),
      },
      error: null,
    });
    const result = await decideLateCheckinRequestInDb({
      requestId: 'late-1',
      nextStatus: 'Disetujui',
      decisionNote: 'OK',
    });
    expect(mocks.rpc).toHaveBeenCalledWith('decide_late_checkin_request', {
      p_request_id: 'late-1',
      p_decision: 'Disetujui',
      p_note: 'OK',
    });
    expect(result.request.status).toBe('Disetujui');
    expect(result.attendanceRecord).toMatchObject({ status: 'Terlambat', checkInTime: '08:45' });

    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'REQUEST_ALREADY_DECIDED: sudah diputuskan.' },
    });
    await expect(
      decideLateCheckinRequestInDb({ requestId: 'late-1', nextStatus: 'Ditolak' })
    ).rejects.toMatchObject({ code: 'REQUEST_ALREADY_DECIDED' });

    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: {
        code: 'P0001',
        message: 'ATTENDANCE_DATE_FUTURE: Pengajuan izin terlambat untuk tanggal yang akan datang tidak dapat disetujui.',
      },
    });
    await expect(
      decideLateCheckinRequestInDb({ requestId: 'late-1', nextStatus: 'Disetujui' })
    ).rejects.toMatchObject({ code: 'ATTENDANCE_DATE_FUTURE' });
  });

  it('rejects invalid decide_late_checkin_request payloads', async () => {
    mocks.rpc.mockResolvedValue({ data: {}, error: null });
    await expect(
      decideLateCheckinRequestInDb({ requestId: 'late-1', nextStatus: 'Disetujui' })
    ).rejects.toThrow('Respons persetujuan izin terlambat dari server tidak valid.');
  });
});

describe('leave decisions, audit logs, and device verification', () => {
  it('maps decide_leave_request success and double-decision error', async () => {
    mocks.rpc.mockResolvedValue({
      data: {
        request: {
          id: 'req-1',
          employee_id: 'emp-1',
          employee_name: 'Budi',
          type: 'Cuti',
          start_date: '2026-12-20',
          end_date: '2026-12-21',
          reason: 'Liburan',
          status: 'Disetujui',
          submitted_at: '2026-12-19',
        },
        quota_deducted_days: 2,
      },
      error: null,
    });
    const result = await decideLeaveRequestInDb({
      requestId: 'req-1',
      nextStatus: 'Disetujui',
      decisionNote: 'OK',
    });
    expect(result.quotaDeductedDays).toBe(2);
    expect(result.request).toMatchObject({ id: 'req-1', status: 'Disetujui' });

    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'REQUEST_ALREADY_DECIDED: sudah diputuskan.' },
    });
    await expect(
      decideLeaveRequestInDb({ requestId: 'req-1', nextStatus: 'Ditolak' })
    ).rejects.toMatchObject({ code: 'REQUEST_ALREADY_DECIDED' });
  });

  it('returns an empty audit log list when the table is missing or access is denied', async () => {
    queryHandler = () => ({
      data: null,
      error: { code: '42P01', message: 'relation attendance_audit_logs does not exist' },
    });
    await expect(fetchAttendanceAuditLogs()).resolves.toEqual([]);

    queryHandler = () => ({
      data: null,
      error: { code: '42501', message: 'permission denied for table attendance_audit_logs' },
    });
    await expect(fetchAttendanceAuditLogs()).resolves.toEqual([]);
  });

  it('propagates real audit log errors instead of pretending the list is empty', async () => {
    queryHandler = () => ({
      data: null,
      error: { code: '08006', message: 'connection failure' },
    });
    await expect(fetchAttendanceAuditLogs()).rejects.toMatchObject({
      message: 'connection failure',
    });
  });

  it('subscribes to scoped absen tables and unsubscribes with a unique channel', () => {
    const channels = [];
    mocks.channel.mockImplementation((name) => {
      const channel = {
        name,
        handlers: [],
        on: vi.fn((type, filter, handler) => {
          channel.handlers.push({ type, filter, handler });
          return channel;
        }),
        subscribe: vi.fn(() => channel),
      };
      channels.push(channel);
      return channel;
    });

    const onAttendanceChange = vi.fn();
    const onLateRequestsChange = vi.fn();
    const onEmployeesChange = vi.fn();
    const unsubscribe = subscribeToAbsenChanges({
      onAttendanceChange,
      onLateRequestsChange,
      onEmployeesChange,
    });

    expect(channels).toHaveLength(1);
    expect(channels[0].name).toMatch(/^gsu-absen-realtime-/);
    expect(channels[0].handlers.map((h) => h.filter.table)).toEqual([
      'office_shifts',
      'employees',
      'attendance_records',
      'late_checkin_requests',
    ]);
    expect(channels[0].subscribe).toHaveBeenCalled();

    const attendanceHandler = channels[0].handlers[2].handler;
    attendanceHandler({
      eventType: 'UPDATE',
      new: makeAttendanceRow({ check_out_time: '16:00' }),
    });
    expect(onAttendanceChange).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'UPDATE',
        record: expect.objectContaining({ id: 'att-1', checkOutTime: '16:00' }),
      })
    );

    const lateHandler = channels[0].handlers[3].handler;
    lateHandler({
      eventType: 'UPDATE',
      new: {
        id: 'late-1',
        employee_id: 'emp-1',
        employee_name: 'Budi',
        attendance_date: '2026-12-19',
        office_id: 'sanur',
        shift_code: 'pagi',
        requested_time: '08:45',
        reason: 'Macet',
        status: 'Disetujui',
      },
    });
    expect(onLateRequestsChange).toHaveBeenCalledWith(
      expect.objectContaining({
        record: expect.objectContaining({ id: 'late-1', status: 'Disetujui', kind: 'late' }),
      })
    );

    unsubscribe();
    expect(mocks.removeChannel).toHaveBeenCalledWith(channels[0]);

    const unsub2 = subscribeToWorkspaceChanges({});
    expect(channels[1].name).toMatch(/^gsu-absensi-realtime-/);
    expect(channels[1].name).not.toBe(channels[0].name);
    expect(channels[1].handlers).toHaveLength(7);
    unsub2();
  });

  it('fetches one attendance row for an employee/date with telemetry fallback', async () => {
    queryHandler = () => ({
      data: makeAttendanceRow({ status: 'Cuti', check_in_time: null }),
      error: null,
    });
    const record = await fetchAttendanceRecordForDate('emp-1', '2026-11-27');
    expect(record).toMatchObject({ id: 'att-1', employeeId: 'emp-1', date: '2026-12-19', status: 'Cuti' });

    queryHandler = () => ({ data: null, error: null });
    await expect(fetchAttendanceRecordForDate('emp-1', '2026-11-27')).resolves.toBeNull();

    let call = 0;
    queryHandler = () => {
      call += 1;
      if (call === 1) {
        return { data: null, error: { code: '42703', message: 'column fraud_flags does not exist' } };
      }
      return { data: makeAttendanceRow({ fraud_flags: undefined }), error: null };
    };
    const legacy = await fetchAttendanceRecordForDate('emp-1', '2026-11-27');
    expect(call).toBe(2);
    expect(legacy.fraudFlags).toEqual([]);

    queryHandler = () => ({ data: null, error: { code: '08006', message: 'connection lost' } });
    await expect(fetchAttendanceRecordForDate('emp-1', '2026-11-27')).rejects.toThrow('connection lost');
  });

  it('clears check-out time for non-attendance manual statuses and preserves it for kehadiran', async () => {
    let captured = null;
    queryHandler = (query) => {
      captured = query;
      return { data: makeAttendanceRow(), error: null };
    };
    await upsertAttendanceRecordToDb({
      employeeId: 'emp-1',
      employeeName: 'Budi',
      date: '2026-12-19',
      status: 'Cuti',
      time: '08:00',
      checkInTime: '08:00',
      checkOutTime: '16:00',
      source: 'manual',
    });
    expect(opArgs(captured, 'upsert')[0]).toMatchObject({
      check_in_time: null,
      check_out_time: null,
      status: 'Cuti',
    });

    queryHandler = (query) => {
      captured = query;
      return { data: makeAttendanceRow(), error: null };
    };
    await upsertAttendanceRecordToDb({
      employeeId: 'emp-1',
      employeeName: 'Budi',
      date: '2026-12-19',
      status: 'Hadir',
      time: '08:00',
      checkOutTime: '16:00',
      source: 'manual',
    });
    expect(opArgs(captured, 'upsert')[0]).toMatchObject({
      check_in_time: '08:00',
      check_out_time: '16:00',
    });
  });

  it('maps verifyOrRegisterTrustedDeviceInDb success and missing schema', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: {
        status: 'trusted',
        trusted_device_id: 'dev-1',
        trusted_device_label: 'Android · Chrome',
      },
      error: null,
    });
    await expect(
      verifyOrRegisterTrustedDeviceInDb({ deviceId: 'dev-1', deviceLabel: 'Android · Chrome' })
    ).resolves.toMatchObject({ status: 'trusted', trustedDeviceId: 'dev-1' });

    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find function register_first_trusted_device' },
    });
    await expect(
      verifyOrRegisterTrustedDeviceInDb({ deviceId: 'dev-1', deviceLabel: 'x' })
    ).resolves.toEqual({ status: 'unconfigured' });
  });
});

describe('self-service OFF (Libur)', () => {
  it('fetches employee self-off records with legacy telemetry fallback', async () => {
    let call = 0;
    const queries = [];
    queryHandler = (query) => {
      call += 1;
      queries.push(query);
      if (call === 1) {
        return { data: null, error: { code: '42703', message: 'column fraud_flags does not exist' } };
      }
      return {
        data: [
          makeAttendanceRow({
            id: 'att-off-1',
            attendance_date: '2026-12-31',
            status: 'OFF',
            source: 'self-off',
            check_in_time: null,
            check_out_time: null,
            office_id: null,
            office_name: '',
            shift_code: null,
            shift_label: '',
            fraud_flags: undefined,
          }),
        ],
        error: null,
      };
    };

    const rows = await fetchEmployeeSelfOffRecords('emp-1', { limit: 25 });
    expect(call).toBe(2);
    expect(opArgs(queries[0], 'eq')).toEqual(['employee_id', 'emp-1']);
    expect(queries[0].operations.filter((op) => op.method === 'eq').map((op) => op.args)).toEqual([
      ['employee_id', 'emp-1'],
      ['status', 'OFF'],
      ['source', 'self-off'],
    ]);
    expect(opArgs(queries[0], 'limit')).toEqual([25]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 'att-off-1', status: 'OFF', source: 'self-off', date: '2026-12-31' });
  });

  it('calls set_self_off_day and maps the returned attendance row', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: makeAttendanceRow({
        id: 'att-off-2',
        attendance_date: '2027-01-02',
        status: 'OFF',
        source: 'self-off',
        check_in_time: null,
        office_id: null,
        office_name: '',
        shift_code: null,
        shift_label: '',
      }),
      error: null,
    });

    const saved = await setSelfOffDayInDb(' 2027-01-02 ');
    expect(mocks.rpc).toHaveBeenCalledWith('set_self_off_day', {
      p_attendance_date: '2027-01-02',
    });
    expect(saved).toMatchObject({ id: 'att-off-2', date: '2027-01-02', status: 'OFF', source: 'self-off' });
  });

  it('rejects invalid dates and maps RPC / missing-schema errors for set and cancel', async () => {
    await expect(setSelfOffDayInDb('invalid-date')).rejects.toMatchObject({ userFacing: true });
    await expect(cancelSelfOffDayInDb('')).rejects.toMatchObject({ userFacing: true });

    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'P0001', message: 'OFF_CONFLICT: sudah ada catatan absensi.' },
    });
    await expect(setSelfOffDayInDb('2026-12-30')).rejects.toMatchObject({
      code: 'OFF_CONFLICT',
    });

    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function set_self_off_day' },
    });
    await expect(setSelfOffDayInDb('2026-12-30')).rejects.toMatchObject({
      userFacing: true,
      message: expect.stringContaining('belum siap'),
    });

    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'P0001', message: 'OFF_CANCEL_FORBIDDEN: bukan OFF mandiri.' },
    });
    await expect(cancelSelfOffDayInDb('2026-12-30')).rejects.toMatchObject({
      code: 'OFF_CANCEL_FORBIDDEN',
    });

    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: '23514', message: 'violates check constraint "attendance_records_source_check"' },
    });
    await expect(cancelSelfOffDayInDb('2026-12-30')).rejects.toMatchObject({
      userFacing: true,
      message: expect.stringContaining('belum siap'),
    });
  });

  it('calls cancel_self_off_day and maps deleted_id & attendance_date', async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: { deleted_id: 'att-off-2', attendance_date: '2027-01-02' },
      error: null,
    });
    const result = await cancelSelfOffDayInDb('2027-01-02');
    expect(mocks.rpc).toHaveBeenCalledWith('cancel_self_off_day', {
      p_attendance_date: '2027-01-02',
    });
    expect(result).toEqual({ deletedId: 'att-off-2', date: '2027-01-02' });
  });
});
