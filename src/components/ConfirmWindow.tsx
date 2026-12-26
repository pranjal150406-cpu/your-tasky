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
  /** A second way to do it, beside the first, in red ("Delete for everyone"). The buttons are then under each other. */
  other?: { label: string; icon: ReactNode; onConfirm: () => Promise<void> };
  /** Does it. The window stays open meanwhile, and shows the error if this throws; done, it closes. */
  onConfirm: () => Promise<void>;
  onClose: () => void;
  /** Gets the window's close (true: it closed), for Back (see useBackCloses). */
  closeRef?: CloseRef;
}

/** A question in the app's own window, instead of the browser's grey box (Settings review #8 and #11). */
export default function ConfirmWindow({ icon, title, children, confirmLabel, confirmIcon, cancelLabel = 'Cancel', other, onConfirm, onClose, closeRef }: Props) {
  useScrollLock(); // the page behind the window doesn't scroll
  const [busyWith, setBusyWith] = useState<'main' | 'other' | null>(null);
  const busy = busyWith !== null;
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

  async function confirm(which: 'main' | 'other' = 'main') {
    if (busy || closing) return;
    setError('');
    setBusyWith(which);
    try {
      await (which === 'other' ? other!.onConfirm() : onConfirm());
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setBusyWith(null);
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
        <footer className={`modal-footer ${other ? 'stacked' : ''}`}>
          <span className="spacer" />
          <button type="button" className="btn btn-ghost" onClick={requestClose} disabled={busy}>
            {cancelLabel}
          </button>
          <button ref={confirmRef} type="button" className="btn btn-primary" onClick={() => void confirm()} disabled={busy}>
            {busyWith === 'main' ? <span className="btn-spinner" /> : confirmIcon}
            <span>{confirmLabel}</span>
          </button>
          {other && (
            <button type="button" className="btn btn-danger" onClick={() => void confirm('other')} disabled={busy}>
              {busyWith === 'other' ? <span className="btn-spinner" /> : other.icon}
              <span>{other.label}</span>
            </button>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  );
}
