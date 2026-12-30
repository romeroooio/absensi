import { afterEach, describe, it, expect } from 'vitest';
import { mapUserError } from './errorMessages.js';

const RAW_SUBSTRINGS = [
  'Invalid login',
  'PGRST',
  'jwt',
  'Failed to fetch',
  '.env.local',
  'SQL',
  'does not exist',
  'P0001',
  'TypeError',
  'NetworkError',
  'duplicate key',
  'permission denied',
  'row-level security',
  'schema cache',
  'Failed to send a request',
];

const ORIGINAL_NAVIGATOR = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

afterEach(() => {
  if (ORIGINAL_NAVIGATOR) {
    Object.defineProperty(globalThis, 'navigator', ORIGINAL_NAVIGATOR);
  } else {
    delete globalThis.navigator;
  }
});

function expectPlainIndonesian(output) {
  expect(typeof output).toBe('string');
  expect(output.trim().length).toBeGreaterThan(0);
  const lower = output.toLowerCase();
  for (const raw of RAW_SUBSTRINGS) {
    expect(lower).not.toContain(raw.toLowerCase());
  }
}

describe('mapUserError — authentication and network', () => {
  it('maps invalid login credentials to a plain Indonesian message', () => {
    for (const text of [
      'Invalid login credentials',
      'Invalid credentials',
      'User not found',
      'Wrong password',
      'invalid email or password',
    ]) {
      const output = mapUserError(new Error(text));
      expectPlainIndonesian(output);
      expect(output).toContain('Email atau password tidak cocok');
    }
  });

  it('maps email not confirmed to a plain Indonesian message', () => {
    const output = mapUserError(new Error('Email not confirmed'));
    expectPlainIndonesian(output);
    expect(output).toContain('belum dikonfirmasi');
  });

  it('maps rate-limit texts to a plain Indonesian message', () => {
    for (const text of ['over_email_send_rate_limit', 'too many requests', 'rate limit exceeded']) {
      const output = mapUserError(new Error(text));
      expectPlainIndonesian(output);
      expect(output).toContain('Terlalu banyak percobaan');
    }
  });

  it('maps session-expiry signals to the session-expired message', () => {
    for (const err of [
      new Error('jwt expired'),
      new Error('token expired'),
      new Error('Token is expired'),
      new Error('session expired'),
      new Error('session_not_found'),
      new Error('invalid jwt'),
      { status: 401 },
      { code: 'UNAUTHORIZED' },
    ]) {
      const output = mapUserError(err);
      expectPlainIndonesian(output);
      expect(output).toContain('Sesi Anda telah berakhir');
    }
  });

  it('maps network failures to the connection message', () => {
    for (const text of [
      'Failed to fetch',
      'NetworkError when attempting to fetch resource',
      'Network request failed',
      'Load failed',
      'fetchfailed',
      'timeout of 10000ms exceeded',
    ]) {
      const output = mapUserError(new TypeError(text));
      expectPlainIndonesian(output);
      expect(output).toContain('Tidak dapat terhubung');
    }
  });

  it('prioritizes offline state over other error text', () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: false },
      configurable: true,
      writable: true,
    });
    expect(mapUserError(new Error('Invalid login credentials'))).toContain('Tidak dapat terhubung');
    expectPlainIndonesian(mapUserError(new Error('whatever')));
  });
});

describe('mapUserError — RPC codes', () => {
  const cases = [
    ['GPS_ACCURACY_TOO_LOW', 'Akurasi GPS terlalu rendah'],
    ['GPS_INVALID', 'Lokasi GPS tidak terbaca'],
    ['OUTSIDE_GEOFENCE', 'di luar area kantor'],
    ['CHECKIN_NOT_OPEN', 'belum dibuka'],
    ['CHECKIN_CLOSED', 'Izin Terlambat'],
    ['CHECKOUT_LOCKED', 'Check-out belum dibuka'],
    ['CHECKOUT_CLOSED', 'Batas waktu check-out'],
    ['ALREADY_CHECKED_IN', 'sudah check-in'],
    ['ALREADY_CHECKED_OUT', 'sudah tercatat'],
    ['CHECKIN_NOT_FOUND', 'belum ditemukan'],
    ['OFFICE_MISMATCH', 'kantor lain'],
    ['SHIFT_INVALID', 'Shift tidak tersedia'],
    ['SHIFT_INACTIVE', 'ditutup sementara'],
    ['OFFICE_INVALID', 'tidak dikenali'],
    ['NO_EMPLOYEE', 'belum terhubung'],
    ['ACTION_INVALID', 'tidak valid'],
    ['OFF_DATE_INVALID', 'Tanggal OFF tidak valid'],
    ['OFF_CONFLICT', 'catatan absensi lain'],
    ['OFF_NOT_FOUND', 'tidak ditemukan'],
    ['OFF_CANCEL_FORBIDDEN', 'Anda buat sendiri'],
    ['MANUAL_RECORD_EXISTS', 'dicatat manual oleh HR'],
    ['NON_ATTENDANCE_RECORD_EXISTS', 'izin/sakit/cuti/OFF'],
    ['LEAVE_OVERLAP', 'tumpang tindih'],
    ['LEAVE_QUOTA_INSUFFICIENT', 'Kuota cuti'],
    ['LATE_REQUEST_NOT_ALLOWED', 'Jendela check-in QR masih terbuka'],
    ['LATE_REQUEST_EXPIRED', 'Jam selesai shift sudah lewat'],
    ['LATE_REQUEST_INVALID', 'tidak valid'],
    ['ATTENDANCE_CONFLICT', 'Sudah ada catatan kehadiran'],
    ['ATTENDANCE_DATE_FUTURE', 'tanggal yang akan datang'],
    ['REASON_INVALID', '5 karakter'],
    ['REQUEST_ALREADY_DECIDED', 'sudah diputuskan'],
    ['REQUEST_NOT_FOUND', 'tidak ditemukan'],
    ['DECISION_INVALID', 'Keputusan tidak valid'],
    ['FORBIDDEN', 'tidak memiliki akses'],
    ['DEVICE_MISMATCH', 'belum disetujui'],
    ['DEVICE_CONFLICT', 'sudah terdaftar'],
    ['DEVICE_REQUIRED', 'tidak dikenali'],
  ];

  it.each(cases)('maps %s to an Indonesian message containing "%s"', (code, expected) => {
    const output = mapUserError(new Error(`${code}: pesan server`));
    expectPlainIndonesian(output);
    expect(output).toContain(expected);
  });

  it('maps a direct error.code without a message prefix', () => {
    const output = mapUserError({ code: 'NON_ATTENDANCE_RECORD_EXISTS', message: 'raw' });
    expectPlainIndonesian(output);
    expect(output).toContain('izin/sakit/cuti/OFF');
  });

  it('maps LATE_REQUEST_NOT_ALLOWED and ATTENDANCE_DATE_FUTURE from direct error.code', () => {
    const lateNotAllowed = mapUserError({
      code: 'LATE_REQUEST_NOT_ALLOWED',
      message: 'raw',
    });
    expectPlainIndonesian(lateNotAllowed);
    expect(lateNotAllowed).toContain('Jendela check-in QR masih terbuka');

    const futureDate = mapUserError({
      code: 'ATTENDANCE_DATE_FUTURE',
      message: 'raw',
    });
    expectPlainIndonesian(futureDate);
    expect(futureDate).toContain('tanggal yang akan datang');
  });

  it('maps an RPC message carrying generic Postgres code P0001 via its prefix', () => {
    const output = mapUserError({
      code: 'P0001',
      message: 'CHECKIN_CLOSED: Batas waktu check-in sudah lewat 30 menit.',
    });
    expectPlainIndonesian(output);
    expect(output).toContain('Izin Terlambat');
  });

  it('maps GPS_ACCURACY_TOO_LOW prefixed message', () => {
    const output = mapUserError(new Error('GPS_ACCURACY_TOO_LOW: akurasi rendah'));
    expectPlainIndonesian(output);
    expect(output).toContain('Akurasi GPS terlalu rendah');
  });

  it('maps MANUAL_RECORD_EXISTS prefixed message', () => {
    const output = mapUserError(new Error('MANUAL_RECORD_EXISTS: sudah dicatat'));
    expectPlainIndonesian(output);
    expect(output).toContain('dicatat manual oleh HR');
  });
});

describe('mapUserError — database, schema, and fallbacks', () => {
  it('maps a duplicate 23505 object to a plain Indonesian message', () => {
    const output = mapUserError({
      code: '23505',
      message: 'duplicate key value violates unique constraint "employees_email_key"',
    });
    expectPlainIndonesian(output);
    expect(output).toContain('sudah ada');
  });

  it('maps unique pending-request errors to a plain Indonesian message', () => {
    const output = mapUserError({
      message: 'duplicate key value violates unique constraint "one_pending_per_employee"',
    });
    expectPlainIndonesian(output);
    expect(output).toContain('sudah ada');
  });

  it('maps permission/RLS errors to an access message', () => {
    for (const err of [
      { code: '42501', message: 'permission denied for table employees' },
      { message: 'new row violates row-level security policy' },
    ]) {
      const output = mapUserError(err);
      expectPlainIndonesian(output);
      expect(output).toContain('tidak memiliki akses');
    }
  });

  it('maps schema/function/edge-function errors to service-not-ready', () => {
    for (const err of [
      { code: 'PGRST202', message: 'Could not find the function public.submit_qr_attendance in the schema cache' },
      { code: 'PGRST205' },
      { code: '42703' },
      { code: '42P01' },
      { code: '42883' },
      { message: 'Could not find the function public.decide_leave_request' },
      { message: 'relation "late_checkin_requests" does not exist' },
      { message: 'Edge Function deploy failed' },
      { message: 'Failed to send a request to the Edge Function' },
    ]) {
      const output = mapUserError(err);
      expectPlainIndonesian(output);
      expect(output).toContain('belum siap');
    }
  });

  it('respects the fallback message for an unknown error', () => {
    const fallback = 'Terjadi kesalahan tak dikenal. Silakan coba lagi.';
    const output = mapUserError(new Error('some totally unknown failure xyz'), fallback);
    expect(output).toBe(fallback);
    expectPlainIndonesian(output);
  });

  it('preserves safe user-facing Edge Function messages and rejects technical ones', () => {
    const friendly = new Error('Email sudah dipakai akun lain.');
    friendly.userFacing = true;
    expect(mapUserError(friendly)).toBe('Email sudah dipakai akun lain.');

    const technical = new Error('duplicate key value violates unique constraint');
    technical.userFacing = true;
    expect(mapUserError(technical)).toContain('sudah ada');

    const unsafeFlagged = new Error('PGRST202: could not find function');
    unsafeFlagged.userFacing = true;
    const output = mapUserError(unsafeFlagged, 'Fallback.');
    expectPlainIndonesian(output);
    expect(output).not.toContain('PGRST202');
  });

  it('prefers the RPC prefix code over a generic P0001 code', () => {
    const err = {
      code: 'P0001',
      message: 'LEAVE_QUOTA_INSUFFICIENT: kuota habis',
    };
    expect(mapUserError(err)).toContain('Kuota cuti tidak mencukupi');
  });

  it('returns a generic Indonesian message without a fallback', () => {
    const output = mapUserError(new Error('some totally unknown failure xyz'));
    expectPlainIndonesian(output);
    expect(output).toContain('Terjadi kesalahan');
  });

  it('handles null, undefined, strings, and objects safely', () => {
    expectPlainIndonesian(mapUserError(null, 'Fallback aman.'));
    expectPlainIndonesian(mapUserError(undefined, 'Fallback aman.'));
    expectPlainIndonesian(mapUserError('Invalid login credentials'));
    expectPlainIndonesian(mapUserError({ error_description: 'jwt expired' }));
    expect(mapUserError(null, 'Fallback aman.')).toBe('Fallback aman.');
  });
});
