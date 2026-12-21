import { useState } from 'react';
import Modal from '../../components/common/Modal.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import { countDurationDays, formatFullDateId, formatShortDateId } from '../../services/attendanceService.js';
import { mapUserError } from '../../utils/errorMessages.js';

export default function ApprovalDetailModal({
  request,
  isOpen,
  onClose,
  onDecision,
  attendanceRecords = [],
}) {
  const [note, setNote] = useState(request?.decisionNote || '');
  const [error, setError] = useState('');
  const [submittingDecision, setSubmittingDecision] = useState(null);

  if (!request) return null;

  const isSubmitting = Boolean(submittingDecision);
  const isDeviceRequest = request.kind === 'device';
  const isPasswordRequest = request.kind === 'password';
  const isLateRequest = request.kind === 'late';
  const duration =
    isDeviceRequest || isPasswordRequest || isLateRequest
      ? 0
      : countDurationDays(request.startDate, request.endDate);
  const dateRangeText =
    isDeviceRequest || isPasswordRequest
      ? formatFullDateId(request.submittedAt)
      : isLateRequest
        ? formatFullDateId(request.attendanceDate)
        : request.startDate === request.endDate
          ? formatFullDateId(request.startDate)
          : `${formatShortDateId(request.startDate)} – ${formatShortDateId(request.endDate)}`;

  // Approval izin terlambat menulis baris 'Terlambat' lewat ON CONFLICT. Bila HR
  // sudah punya catatan manual lain pada tanggal itu (Cuti/Izin/Sakit/OFF/Tidak Hadir/Hadir),
  // jangan sampai catatan tersebut tertimpa.
  const conflictingAttendanceRecord = isLateRequest
    ? (attendanceRecords || []).find(
        (record) =>
          record.employeeId === request.employeeId &&
          record.date === request.attendanceDate &&
          (record.status !== 'Terlambat' || Boolean(record.checkInTime))
      )
    : null;
  const isLateApprovalBlocked = Boolean(conflictingAttendanceRecord);

  const handleApprove = async () => {
    if (isSubmitting) return;
    if (isLateApprovalBlocked) {
      setError(
        `Tidak dapat menyetujui: sudah ada catatan ${conflictingAttendanceRecord.status} pada tanggal tersebut. Ubah/hapus catatan di Matriks Absensi terlebih dahulu.`
      );
      return;
    }
    setError('');
    setSubmittingDecision('approve');
    try {
      const defaultApproveNote = isDeviceRequest
        ? 'Perangkat baru disetujui oleh HR.'
        : isPasswordRequest
          ? 'Izin ganti password disetujui oleh HR (berlaku 24 jam).'
          : isLateRequest
            ? 'Izin terlambat disetujui oleh HR (tercatat Terlambat).'
            : 'Disetujui oleh HR.';
      await onDecision(request.id, 'Disetujui', note.trim() || defaultApproveNote);
    } catch (err) {
      setError(mapUserError(err, 'Gagal menyimpan keputusan. Coba lagi.'));
    } finally {
      setSubmittingDecision(null);
    }
  };

  const handleReject = async () => {
    if (isSubmitting) return;
    if (!note.trim()) {
      setError('Alasan penolakan wajib diisi agar karyawan mengetahui pertimbangannya.');
      return;
    }
    setError('');
    setSubmittingDecision('reject');
    try {
      await onDecision(request.id, 'Ditolak', note.trim());
    } catch (err) {
      setError(mapUserError(err, 'Gagal menyimpan keputusan. Coba lagi.'));
    } finally {
      setSubmittingDecision(null);
    }
  };

  const hasUnsavedChanges =
    !isSubmitting &&
    request.status === 'Menunggu' &&
    note.trim() !== String(request?.decisionNote || '').trim();

  return (
    <Modal
      isOpen={isOpen}
      onClose={isSubmitting ? () => {} : onClose}
      hasUnsavedChanges={hasUnsavedChanges}
      title={
        isDeviceRequest
          ? 'Tinjau Izin Perangkat Baru'
          : isPasswordRequest
            ? 'Tinjau Izin Ganti Password'
            : isLateRequest
              ? 'Tinjau Izin Terlambat'
              : 'Tinjau Pengajuan'
      }
      subtitle={`Diajukan oleh ${request.employeeName} · ${request.division}`}
      footer={
        request.status === 'Menunggu' ? (
          <>
            <button type="button" className="btn" onClick={onClose} disabled={isSubmitting}>
              Tutup
            </button>
            <button
              type="button"
              className={`btn btn-danger${submittingDecision === 'reject' ? ' btn--loading' : ''}`}
              onClick={handleReject}
              disabled={isSubmitting}
            >
              {submittingDecision === 'reject' ? 'Menyimpan...' : 'Tolak'}
            </button>
            <button
              type="button"
              className={`btn btn-success${submittingDecision === 'approve' ? ' btn--loading' : ''}`}
              onClick={handleApprove}
              disabled={isSubmitting || isLateApprovalBlocked}
              title={
                isLateApprovalBlocked
                  ? 'Ubah atau hapus catatan absensi hari tersebut terlebih dahulu'
                  : undefined
              }
            >
              {submittingDecision === 'approve'
                ? 'Menyimpan...'
                : isLateApprovalBlocked
                  ? 'Setujui (Terblokir)'
                  : 'Setujui'}
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Tutup
          </button>
        )
      }
    >
      <div className="modal-stack">
        <div className="modal-info-card modal-info-card--muted modal-info-card--row">
          <div>
            <span className="modal-info-label">Jenis Pengajuan</span>
            <span className="modal-info-value modal-info-value--lg">{request.type}</span>
          </div>
          <StatusBadge status={request.status} />
        </div>

        {isDeviceRequest ? (
          <>
            {request.conflictEmployeeName && (
              <div className="device-conflict-alert" role="alert">
                <strong>Peringatan Indikasi Titip Absen</strong>
                <p>
                  Perangkat baru ini sebelumnya terdaftar milik{' '}
                  <strong>{request.conflictEmployeeName}</strong>. Setujui hanya jika benar-benar
                  pengalihan/pergantian HP resmi; bila disetujui, perangkat lama{' '}
                  {request.conflictEmployeeName} akan dilepas otomatis.
                </p>
              </div>
            )}

            <div className="form-row-2">
              <div className="modal-info-card">
                <span className="modal-info-label">Perangkat Terdaftar Sebelumnya</span>
                <span className="modal-info-value">
                  {request.currentDeviceLabel || 'Belum terdaftar'}
                </span>
              </div>

              <div className="modal-info-card">
                <span className="modal-info-label">Perangkat Baru yang Mengajukan</span>
                <span className="modal-info-value">
                  {request.requestedDeviceLabel || '-'}
                </span>
                <div className="modal-info-meta">
                  Diajukan: {formatShortDateId(request.submittedAt)}
                </div>
              </div>
            </div>
          </>
        ) : isPasswordRequest ? (
          <div className="form-row-2">
            <div className="modal-info-card">
              <span className="modal-info-label">Tanggal Pengajuan</span>
              <span className="modal-info-value">{dateRangeText}</span>
              <div className="modal-info-meta">
                Password baru diatur sendiri oleh karyawan setelah disetujui (tidak disimpan di database).
              </div>
            </div>

            <div className="modal-info-card">
              <span className="modal-info-label">Masa Berlaku Izin</span>
              <span className="modal-info-value">
                {request.status === 'Menunggu'
                  ? 'Sekali pakai (24 jam setelah disetujui)'
                  : request.status === 'Ditolak'
                    ? 'Ditolak oleh HR'
                    : request.usedAt
                      ? 'Sudah dipakai karyawan'
                      : request.expiresAt && Date.parse(request.expiresAt) <= Date.now()
                        ? 'Kedaluwarsa (lewat 24 jam)'
                        : 'Aktif (belum dipakai)'}
              </span>
            </div>
          </div>
        ) : isLateRequest ? (
          <>
            <div className="form-row-2">
              <div className="modal-info-card">
                <span className="modal-info-label">Kantor &amp; Shift</span>
                <span className="modal-info-value">
                  {request.officeName || '-'} · {request.shiftLabel || request.shiftCode || '-'}
                </span>
              </div>

              <div className="modal-info-card">
                <span className="modal-info-label">Tanggal &amp; Jam Ajuan</span>
                <span className="modal-info-value">
                  {dateRangeText}
                </span>
                <div className="modal-info-meta">
                  Jam pengajuan: {String(request.requestedTime || '-').replace(':', '.')} WITA
                </div>
              </div>
            </div>
            {request.status === 'Menunggu' && !isLateApprovalBlocked && (
              <p className="modal-info-meta" style={{ margin: 0 }}>
                Menyetujui pengajuan ini akan otomatis mencatat status{' '}
                <strong>Terlambat</strong> pada hari tersebut agar karyawan dapat melakukan
                check-out.
              </p>
            )}
            {isLateApprovalBlocked && (
              <div className="device-conflict-alert" role="alert">
                <strong>Catatan Absensi Sudah Ada</strong>
                <p>
                  Tanggal {formatFullDateId(request.attendanceDate)} sudah memiliki catatan{' '}
                  <strong>{conflictingAttendanceRecord.status}</strong>. Menyetujui izin
                  terlambat akan menimpa catatan tersebut, sehingga tombol Setujui dikunci. Ubah
                  atau hapus catatan di Matriks Absensi terlebih dahulu, lalu tinjau ulang
                  pengajuan ini.
                </p>
              </div>
            )}
          </>
        ) : (
          <div className="form-row-2">
            <div className="modal-info-card">
              <span className="modal-info-label">Tanggal / Durasi</span>
              <span className="modal-info-value">{dateRangeText}</span>
              <div className="modal-info-meta">Durasi: {duration} hari</div>
            </div>

            <div className="modal-info-card">
              <span className="modal-info-label">Tanggal Pengajuan</span>
              <span className="modal-info-value">{formatShortDateId(request.submittedAt)}</span>
            </div>
          </div>
        )}

        <div className="modal-info-card modal-info-card--muted">
          <span className="modal-info-label">Keterangan Karyawan</span>
          <p className="modal-info-text">{request.reason}</p>
        </div>

        {request.status === 'Menunggu' ? (
          <div className="form-field approval-note-field">
            <label htmlFor="approval-note">
              Catatan / Alasan Keputusan{' '}
              <span className="label-optional">(wajib diisi jika menolak)</span>
            </label>
            <textarea
              id="approval-note"
              placeholder="Tuliskan catatan persetujuan atau alasan penolakan..."
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                setError('');
              }}
            />
            {error && (
              <div className="field-error" role="alert">
                {error}
              </div>
            )}
          </div>
        ) : (
          request.decisionNote && (
            <div className="modal-info-card">
              <span className="modal-info-label">Catatan HR</span>
              <p className="modal-info-text">{request.decisionNote}</p>
            </div>
          )
        )}
      </div>
    </Modal>
  );
}
