import { describe, expect, it } from 'vitest';
import { validateLeaveQuotaFields } from './EmployeeFormModal.jsx';

describe('validasi kuota cuti form karyawan', () => {
  it('menerima bilangan bulat 0 atau lebih dengan terpakai <= kuota', () => {
    expect(validateLeaveQuotaFields({ leaveQuota: '12', usedLeave: '0' })).toEqual({});
    expect(validateLeaveQuotaFields({ leaveQuota: '0', usedLeave: '0' })).toEqual({});
    expect(validateLeaveQuotaFields({ leaveQuota: '12', usedLeave: '12' })).toEqual({});
  });

  it('menolak pecahan, negatif, kosong, dan NaN', () => {
    for (const bad of ['1.5', '-1', '', 'abc', 'NaN']) {
      expect(validateLeaveQuotaFields({ leaveQuota: bad, usedLeave: '0' }).leaveQuota).toBeTruthy();
      expect(validateLeaveQuotaFields({ leaveQuota: '10', usedLeave: bad }).usedLeave).toBeTruthy();
    }
  });

  it('menolak cuti terpakai melebihi jatah cuti', () => {
    const errors = validateLeaveQuotaFields({ leaveQuota: '5', usedLeave: '6' });
    expect(errors.usedLeave).toBe('Cuti terpakai tidak boleh melebihi jatah cuti.');
  });
});
