export default function StatusBadge({ status, text }) {
  const label = text || status;
  let variant = 'off';

  if (status === 'Hadir' || status === 'Disetujui' || status === 'present' || status === 'approved') {
    variant = 'approved';
  } else if (status === 'Terlambat' || status === 'late') {
    variant = 'late';
  } else if (status === 'Menunggu' || status === 'pending') {
    variant = 'pending';
  } else if (status === 'Cuti' || status === 'Izin' || status === 'leave') {
    variant = 'leave';
  } else if (status === 'Izin Sakit' || status === 'Sakit' || status === 'sick') {
    variant = 'sick';
  } else if (
    status === 'Ditolak' ||
    status === 'Tidak Hadir' ||
    status === 'absent' ||
    status === 'rejected'
  ) {
    variant = 'absent';
  } else if (
    status === 'Belum Absen' ||
    status === 'Belum Dicatat' ||
    status === 'Terjadwal' ||
    status === 'not-yet' ||
    status === 'OFF' ||
    status === 'off'
  ) {
    variant = 'off';
  }

  return <span className={`status-badge status-badge--${variant}`}>{label}</span>;
}
