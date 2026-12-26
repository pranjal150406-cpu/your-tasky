import { X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useCloseRef, type CloseRef } from '../hooks/useBackCloses';
import { useClosing } from '../hooks/useClosing';
import { useScrollLock } from '../hooks/useScrollLock';

interface Props {
  icon: ReactNode;
  title: string;
  children: ReactNode;
  /** The button that does it, and its icon. */
  confirmLabel: string;
  confirmIcon: ReactNode;
  cancelLabel?: string;
  /** Does it. The window stays open meanwhile, and shows the error if this throws; done, it closes. */
  onConfirm: () => Promise<void>;
  onClose: () => void;
  /** Gets the window's close (true: it closed), for Back (see useBackCloses). */
  closeRef?: CloseRef;
}

/** A question in the app's own window, instead of the browser's grey box (Settings review #8 and #11). */
export default function ConfirmWindow({ icon, title, children, confirmLabel, confirmIcon, cancelLabel = 'Cancel', onConfirm, onClose, closeRef }: Props) {
  useScrollLock(); // the page behind the window doesn't scroll
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const confirmRef = useRef<HTMLButtonElement>(null);
  const { closing, close } = useClosing(onClose);

  // ✕, Cancel, Esc, a tap outside, Back; not while it's doing it.
  const requestClose = () => {
    if (busy) return false;
    close();
    return true;
  };
  useCloseRef(closeRef, requestClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close, busy]);

  // The keyboard starts in the window, and goes back to where it was.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    confirmRef.current?.focus();
    return () => before?.focus();
  }, []);

  async function confirm() {
    if (busy || closing) return;
    setError('');
    setBusy(true);
    try {
      await onConfirm();
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setBusy(false);
    }
  }

  return createPortal(
    <div className={`modal-overlay ${closing ? 'closing' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && requestClose()}>
      <div className="modal modal-narrow" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-text">
        <header className="modal-header">
          <h2 id="confirm-title" className="modal-clock">
            {icon}
            <span>{title}</span>
          </h2>
          <button type="button" className="icon-btn" onClick={requestClose} aria-label="Close" disabled={busy}>
            <X size={18} />
          </button>
        </header>
        <div className="modal-body">
          <div id="confirm-text" className="muted">{children}</div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <footer className="modal-footer">
          <span className="spacer" />
          <button type="button" className="btn btn-ghost" onClick={requestClose} disabled={busy}>
            {cancelLabel}
          </button>
          <button ref={confirmRef} type="button" className="btn btn-primary" onClick={() => void confirm()} disabled={busy}>
            {busy ? <span className="btn-spinner" /> : confirmIcon}
            <span>{confirmLabel}</span>
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
