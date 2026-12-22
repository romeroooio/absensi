import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

function getFocusableElements(container) {
  if (!container) return [];
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter((el) => {
    if (el.disabled) return false;
    if (el instanceof HTMLInputElement && el.type === 'hidden') return false;
    if (typeof el.tabIndex === 'number' && el.tabIndex < 0) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    return el.getClientRects().length > 0;
  });
}

function focusElement(el) {
  if (!el || typeof el.focus !== 'function') return;
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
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
  const dialogRef = useRef(null);
  const returnFocusRef = useRef(null);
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
        return;
      }
      if (event.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusables = getFocusableElements(dialog);
      if (focusables.length === 0) {
        event.preventDefault();
        focusElement(dialog);
        return;
      }
      const activeIndex = focusables.indexOf(document.activeElement);
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey) {
        if (activeIndex <= 0) {
          event.preventDefault();
          focusElement(last);
        }
      } else if (activeIndex === -1 || activeIndex === focusables.length - 1) {
        event.preventDefault();
        focusElement(first);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, hasUnsavedChanges]);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return undefined;

    const rootEl = document.getElementById('root');
    if (openModalCount === 0) {
      lockBodyScroll();
      // Aplikasi di belakang modal tidak boleh menerima fokus/klik; modal
      // dirender lewat portal di document.body sehingga tetap interaktif.
      rootEl?.setAttribute('inert', '');
    }
    openModalCount += 1;

    return () => {
      openModalCount = Math.max(0, openModalCount - 1);
      if (openModalCount === 0) {
        unlockBodyScroll();
        document.getElementById('root')?.removeAttribute('inert');
      }
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return undefined;
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    const activeElement = document.activeElement;
    if (
      activeElement instanceof HTMLElement &&
      activeElement !== document.body &&
      !dialog.contains(activeElement)
    ) {
      returnFocusRef.current = activeElement;
    }

    const focusables = getFocusableElements(dialog);
    focusElement(focusables[0] || dialog);

    return () => {
      const target = returnFocusRef.current;
      returnFocusRef.current = null;
      if (target && document.contains(target) && typeof target.focus === 'function') {
        try {
          target.focus({ preventScroll: true });
        } catch {
          target.focus();
        }
      }
    };
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div className="modal-dialog" ref={dialogRef} tabIndex={-1}>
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
        {footer && (
          <div className="modal-footer">
            {typeof footer === 'function' ? footer({ requestClose, onClose }) : footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
