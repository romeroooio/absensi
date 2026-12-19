import { useEffect, useId, useState } from 'react';
import { CloseIcon } from './Icons.jsx';

let openModalCount = 0;
let savedScrollY = 0;
let previousBodyStyles = null;
let modalResizeHandler = null;

function updateModalViewportHeight() {
  if (typeof window === 'undefined' || !window.visualViewport) return;
  document.documentElement.style.setProperty(
    '--modal-vvh',
    `${window.visualViewport.height}px`
  );
}

function lockBodyScroll() {
  savedScrollY = window.scrollY;
  const bodyStyle = document.body.style;
  previousBodyStyles = {
    position: bodyStyle.position,
    top: bodyStyle.top,
    left: bodyStyle.left,
    right: bodyStyle.right,
    width: bodyStyle.width,
    overflow: bodyStyle.overflow,
  };
  bodyStyle.position = 'fixed';
  bodyStyle.top = `-${savedScrollY}px`;
  bodyStyle.left = '0';
  bodyStyle.right = '0';
  bodyStyle.width = '100%';
  bodyStyle.overflow = 'hidden';

  modalResizeHandler = updateModalViewportHeight;
  updateModalViewportHeight();
  window.visualViewport?.addEventListener('resize', modalResizeHandler);
}

function unlockBodyScroll() {
  if (window.visualViewport && modalResizeHandler) {
    window.visualViewport.removeEventListener('resize', modalResizeHandler);
  }
  modalResizeHandler = null;
  document.documentElement.style.removeProperty('--modal-vvh');

  if (previousBodyStyles && document.body) {
    const bodyStyle = document.body.style;
    bodyStyle.position = previousBodyStyles.position;
    bodyStyle.top = previousBodyStyles.top;
    bodyStyle.left = previousBodyStyles.left;
    bodyStyle.right = previousBodyStyles.right;
    bodyStyle.width = previousBodyStyles.width;
    bodyStyle.overflow = previousBodyStyles.overflow;
    previousBodyStyles = null;
  }
  window.scrollTo({ top: savedScrollY, left: 0, behavior: 'instant' });
}

export default function Modal({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  footer,
  hasUnsavedChanges = false,
}) {
  const titleId = useId();
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

  useEffect(() => {
    if (!isOpen || !hasUnsavedChanges) {
      setShowDiscardConfirm(false);
    }
  }, [isOpen, hasUnsavedChanges]);

  const requestClose = () => {
    if (hasUnsavedChanges) {
      setShowDiscardConfirm(true);
      return;
    }
    onClose();
  };

  const confirmDiscardAndClose = () => {
    setShowDiscardConfirm(false);
    onClose();
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        if (hasUnsavedChanges) {
          setShowDiscardConfirm(true);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, hasUnsavedChanges]);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return undefined;

    if (openModalCount === 0) {
      lockBodyScroll();
    }
    openModalCount += 1;

    return () => {
      openModalCount = Math.max(0, openModalCount - 1);
      if (openModalCount === 0) {
        unlockBodyScroll();
      }
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div className="modal-dialog">
        <div className="modal-header">
          <div>
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="modal-close" onClick={requestClose} aria-label="Tutup dialog">
            <CloseIcon />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {showDiscardConfirm && hasUnsavedChanges && (
          <div className="modal-unsaved-confirm" role="alert">
            <p>Perubahan belum disimpan. Buang perubahan dan tutup dialog?</p>
            <div className="modal-unsaved-confirm__actions">
              <button type="button" className="btn btn-danger" onClick={confirmDiscardAndClose}>
                Buang perubahan
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setShowDiscardConfirm(false)}
              >
                Kembali
              </button>
            </div>
          </div>
        )}
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}
