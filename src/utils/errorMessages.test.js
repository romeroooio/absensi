import { describe, it, expect } from 'vitest';
import { mapUserError } from './errorMessages.js';

const RAW_SUBSTRINGS = [
  'Invalid login',
  'PGRST',
  'jwt',
  'Failed to fetch',
  '.env.local',
  'SQL',
  'does not exist',
];

function expectPlainIndonesian(output) {
  expect(typeof output).toBe('string');
  expect(output.trim().length).toBeGreaterThan(0);
  const lower = output.toLowerCase();
  for (const raw of RAW_SUBSTRINGS) {
    expect(lower).not.toContain(raw.toLowerCase());
  }
}

describe('mapUserError', () => {
  it('maps invalid login credentials to a plain Indonesian message', () => {
    const output = mapUserError(new Error('Invalid login credentials'));
    expectPlainIndonesian(output);
    expect(output).toContain('Email atau password tidak cocok');
  });

  it('maps email not confirmed to a plain Indonesian message', () => {
    const output = mapUserError(new Error('Email not confirmed'));
    expectPlainIndonesian(output);
    expect(output).toContain('belum dikonfirmasi');
  });

  it('maps rate-limit text to a plain Indonesian message', () => {
    const output = mapUserError(new Error('over_email_send_rate_limit'));
    expectPlainIndonesian(output);
    expect(output).toContain('Terlalu banyak percobaan');
  });

  it('maps a jwt expired message to the session-expired message', () => {
    const output = mapUserError(new Error('jwt expired'));
    expectPlainIndonesian(output);
    expect(output).toContain('Sesi Anda telah berakhir');
  });

  it('maps a { status: 401 } object to the session-expired message', () => {
    const output = mapUserError({ status: 401 });
    expectPlainIndonesian(output);
    expect(output).toContain('Sesi Anda telah berakhir');
  });

  it('maps Failed to fetch to the connection message', () => {
    const output = mapUserError(new TypeError('Failed to fetch'));
    expectPlainIndonesian(output);
    expect(output).toContain('Tidak dapat terhubung');
  });

  it('maps an RPC-code-prefixed LEAVE_OVERLAP error', () => {
    const output = mapUserError(new Error('LEAVE_OVERLAP: pengajuan tumpang tindih'));
    expectPlainIndonesian(output);
    expect(output).toContain('tumpang tindih');
  });

  it('maps an RPC-code-prefixed GPS_ACCURACY_TOO_LOW error', () => {
    const output = mapUserError(new Error('GPS_ACCURACY_TOO_LOW: akurasi rendah'));
    expectPlainIndonesian(output);
    expect(output).toContain('Akurasi GPS terlalu rendah');
  });

  it('maps an RPC-code-prefixed MANUAL_RECORD_EXISTS error', () => {
    const output = mapUserError(new Error('MANUAL_RECORD_EXISTS: sudah dicatat'));
    expectPlainIndonesian(output);
    expect(output).toContain('dicatat manual oleh HR');
  });

  it('maps a duplicate 23505 object to a plain Indonesian message', () => {
    const output = mapUserError({
      code: '23505',
      message: 'duplicate key value violates unique constraint "employees_email_key"',
    });
    expectPlainIndonesian(output);
    expect(output).toContain('sudah ada');
  });

  it('maps a PGRST202 schema error to the service-not-ready message', () => {
    const output = mapUserError({
      code: 'PGRST202',
      message: 'Could not find the function public.submit_qr_attendance in the schema cache',
    });
    expectPlainIndonesian(output);
    expect(output).toContain('belum siap');
  });

  it('respects the fallback message for an unknown error', () => {
    const fallback = 'Terjadi kesalahan tak dikenal. Silakan coba lagi.';
    const output = mapUserError(new Error('some totally unknown failure xyz'), fallback);
    expect(output).toBe(fallback);
    expectPlainIndonesian(output);
  });
});
