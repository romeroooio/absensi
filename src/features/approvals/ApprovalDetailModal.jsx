import { useState } from 'react';
import Modal from '../../components/common/Modal.jsx';
import StatusBadge from '../../components/common/StatusBadge.jsx';
import { countDurationDays, formatFullDateId, formatShortDateId } from '../../services/attendanceService.js';

export default function ApprovalDetailModal({ request, isOpen, onClose, onDecision }) {
  const [note, setNote] = useState(request?.decisionNote || '');
  const [error, setError] = useState('');
  const [submittingDecision, setSubmittingDecision] = useState(null);

  if (!request) return null;

  const isSubmitting = Boolean(submittingDecision);
  const isDeviceRequest = request.kind === 'device';
  const isPasswordRequest = request.kind === 'password';
  const duration =
    isDeviceRequest || isPasswordRequest ? 0 : countDurationDays(request.startDate, request.endDate);
  const dateRangeText =
    isDeviceRequest || isPasswordRequest
      ? formatFullDateId(request.submittedAt)
      : request.startDate === request.endDate
        ? formatFullDateId(request.startDate)
        : `${formatShortDateId(request.startDate)} – ${formatShortDateId(request.endDate)}`;

  const handleApprove = async () => {
    if (isSubmitting) return;
    setError('');
    setSubmittingDecision('approve');
    try {
      const defaultApproveNote = isDeviceRequest
        ? 'Perangkat baru disetujui oleh HR.'
        : isPasswordRequest
          ? 'Izin ganti password disetujui oleh HR (berlaku 24 jam).'
          : 'Disetujui oleh HR.';
      await onDecision(request.id, 'Disetujui', note.trim() || defaultApproveNote);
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
    } finally {
      setSubmittingDecision(null);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={isSubmitting ? () => {} : onClose}
      title={
        isDeviceRequest
          ? 'Tinjau Izin Perangkat Baru'
          : isPasswordRequest
            ? 'Tinjau Izin Ganti Password'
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
              disabled={isSubmitting}
            >
              {submittingDecision === 'approve' ? 'Menyimpan...' : 'Setujui'}
            </button>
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
