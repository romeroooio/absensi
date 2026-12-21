/**
 * Deteksi konflik sebelum HR menyetujui Izin Terlambat.
 *
 * Approval izin terlambat menulis baris 'Terlambat' ke attendance_records
 * (ON CONFLICT per employee+tanggal). Karena itu catatan manual non-kehadiran
 * pada tanggal tersebut, check-in yang sudah ada, atau pengajuan cuti/izin
 * aktif harus memblokir persetujuan agar tidak ada data yang tertimpa.
 */
export function findLateApprovalConflict({
  request,
  attendanceRecords = [],
  remoteAttendanceRecord = null,
  requests = [],
} = {}) {
  if (!request || request.kind !== 'late') return null;
  const employeeId = request.employeeId;
  const date = request.attendanceDate;
  if (!employeeId || !date) return null;

  const attendanceCandidates = [];
  if (remoteAttendanceRecord) attendanceCandidates.push(remoteAttendanceRecord);
  for (const record of attendanceRecords || []) {
    if (!record || record.employeeId !== employeeId || record.date !== date) continue;
    const isDuplicateOfRemote =
      remoteAttendanceRecord &&
      (record === remoteAttendanceRecord ||
        (record.id && remoteAttendanceRecord.id && record.id === remoteAttendanceRecord.id));
    if (!isDuplicateOfRemote) attendanceCandidates.push(record);
  }

  const conflictingRecord = attendanceCandidates.find(
    (record) =>
      record.employeeId === employeeId &&
      record.date === date &&
      (record.status !== 'Terlambat' || Boolean(record.checkInTime))
  );
  if (conflictingRecord) {
    return { kind: 'attendance', record: conflictingRecord };
  }

  const conflictingLeave = (requests || []).find(
    (item) =>
      item &&
      item.employeeId === employeeId &&
      item.status !== 'Ditolak' &&
      date >= item.startDate &&
      date <= item.endDate
  );
  if (conflictingLeave) {
    return { kind: 'leave', request: conflictingLeave };
  }

  return null;
}
