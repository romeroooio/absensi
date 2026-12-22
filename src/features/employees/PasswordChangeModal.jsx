import { useRef, useState } from 'react';
import Modal from '../../components/common/Modal.jsx';
import { mapUserError } from '../../utils/errorMessages.js';

export default function PasswordChangeModal({
  mode = 'request',
  isOpen,
  onClose,
  activeRequest = null,
  onSubmitRequest,
  onChangePassword,
}) {
  const isChangeMode = mode === 'change';

  const [reason, setReason] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting || submittingRef.current) return;
    setError('');

    if (!isChangeMode) {
      const trimmedReason = reason.trim();
      if (trimmedReason.length < 5) {
        setError('Masukkan alasan minimal 5 karakter.');
        return;
      }
      submittingRef.current = true;
      setSubmitting(true);
      try {
        await onSubmitRequest?.(trimmedReason);
        onClose();
      } catch (err) {
        setError(mapUserError(err, 'Gagal mengirim permintaan izin ganti password. Coba lagi.'));
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
      return;
    }

    if (!currentPassword) {
      setError('Password saat ini wajib diisi.');
      return;
    }
    if (
      newPassword.length < 8 ||
      newPassword.length > 128 ||
      !/[A-Za-z]/.test(newPassword) ||
      !/[0-9]/.test(newPassword)
    ) {
      setError('Password baru harus 8–128 karakter dan mengandung huruf serta angka.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('Password baru tidak boleh sama dengan password saat ini.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Konfirmasi password baru tidak cocok.');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onChangePassword?.({
        requestId: activeRequest?.id,
        currentPassword,
        newPassword,
      });
      onClose();
    } catch (err) {
      setError(mapUserError(err, 'Gagal memperbarui password akun. Coba lagi.'));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const hasUnsavedChanges =
    !submitting &&
    (isChangeMode
      ? Boolean(currentPassword || newPassword || confirmPassword)
      : reason.trim() !== '');

  return (
    <Modal
      isOpen={isOpen}
      onClose={submitting ? () => {} : onClose}
      hasUnsavedChanges={hasUnsavedChanges}
      title={isChangeMode ? 'Atur Password Baru' : 'Ajukan Izin Ganti Password'}
      subtitle={
        isChangeMode
          ? 'Izin Anda telah disetujui HR (sekali pakai). Masukkan password lama dan password baru.'
          : 'Permintaan ini akan dikirim ke Manajer/HR. Setelah disetujui, Anda dapat mengatur password baru di sini.'
      }
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={submitting}>
            Batal
          </button>
          <button
            type="submit"
            form="password-change-form"
            className={`btn btn-primary${submitting ? ' btn--loading' : ''}`}
            disabled={submitting}
          >
            {submitting
              ? 'Menyimpan...'
              : isChangeMode
                ? 'Simpan Password Baru'
                : 'Kirim Permintaan'}
          </button>
        </>
      }
    >
      <form id="password-change-form" onSubmit={handleSubmit} noValidate>
        {!isChangeMode ? (
          <div className="form-field">
            <label htmlFor="pwd-req-reason">Alasan Ganti Password *</label>
            <textarea
              id="pwd-req-reason"
              rows={3}
              placeholder="Contoh: Ingin mengganti password awal dari HR demi keamanan akun."
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setError('');
              }}
            />
            <p className="modal-info-meta">
              Jangan menuliskan password di kolom alasan. Password baru hanya dimasukkan setelah izin disetujui.
            </p>
          </div>
        ) : (
          <div className="modal-stack">
            <div className="form-field">
              <label htmlFor="pwd-current">Password Saat Ini *</label>
              <div className="input-with-action">
                <input
                  id="pwd-current"
                  type={showCurrent ? 'text' : 'password'}
                  autoComplete="current-password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="Masukkan password saat ini"
                  value={currentPassword}
                  onChange={(e) => {
                    setCurrentPassword(e.target.value);
                    setError('');
                  }}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setShowCurrent((prev) => !prev)}
                  aria-pressed={showCurrent}
                  aria-label={
                    showCurrent ? 'Sembunyikan password saat ini' : 'Tampilkan password saat ini'
                  }
                >
                  {showCurrent ? 'Tutup' : 'Lihat'}
                </button>
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="pwd-new">Password Baru *</label>
              <div className="input-with-action">
                <input
                  id="pwd-new"
                  type={showNew ? 'text' : 'password'}
                  autoComplete="new-password"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="Minimal 8 karakter, kombinasi huruf & angka"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    setError('');
                  }}
                />
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setShowNew((prev) => !prev)}
                  aria-pressed={showNew}
                  aria-label={
                    showNew ? 'Sembunyikan password baru' : 'Tampilkan password baru'
                  }
                >
                  {showNew ? 'Tutup' : 'Lihat'}
                </button>
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="pwd-confirm">Konfirmasi Password Baru *</label>
              <input
                id="pwd-confirm"
                type={showNew ? 'text' : 'password'}
                autoComplete="new-password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="Ulangi password baru"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  setError('');
                }}
              />
            </div>
          </div>
        )}

        {error && (
          <div id="password-change-error" role="alert" className="modal-alert-error modal-alert-error--spaced">
            {error}
          </div>
        )}
      </form>
    </Modal>
  );
}
