import { X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useCloseRef, type CloseRef } from '../hooks/useBackCloses';
import { useClosing } from '../hooks/useClosing';
import { useScrollLock } from '../hooks/useScrollLock';

interface Props {
  icon: ReactNode;
  title: string;
  /** What it says. Without it there are only the buttons, under each other (and no ✕: Cancel is one of them). */
  children?: ReactNode;
  /** The button that does it, and its icon. */
  confirmLabel: string;
  confirmIcon: ReactNode;
  cancelLabel?: string;
  /** A second way to do it, in red, over the first ("Delete for everyone"; without a text only). */
  other?: { label: string; icon: ReactNode; onConfirm: () => Promise<void> };
  /** Something you'd be sorry about: the icon is a big warning sign over the question, the button is red, and the cursor starts on Cancel. */
  warning?: boolean;
  /** Does it. The window stays open meanwhile, and shows the error if this throws; done, it closes. */
  onConfirm: () => Promise<void>;
  onClose: () => void;
  /** Gets the window's close (true: it closed), for Back (see useBackCloses). */
  closeRef?: CloseRef;
}

/** A question in the app's own window, instead of the browser's grey box (Settings review #8 and #11). */
export default function ConfirmWindow({ icon, title, children, confirmLabel, confirmIcon, cancelLabel = 'Cancel', other, warning = false, onConfirm, onClose, closeRef }: Props) {
  useScrollLock(); // the page behind the window doesn't scroll
  const [busyWith, setBusyWith] = useState<'main' | 'other' | null>(null);
  const busy = busyWith !== null;
  const [error, setError] = useState('');
  const firstRef = useRef<HTMLButtonElement>(null);
  const { closing, close } = useClosing(onClose);
  const stacked = warning || !children; // (the buttons)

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
    firstRef.current?.focus();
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

  const cancelButton = (
    <button ref={warning ? firstRef : undefined} type="button" className="btn btn-ghost" onClick={requestClose} disabled={busy}>
      {cancelLabel}
    </button>
  );
  const mainButton = (
    <button
      ref={warning ? undefined : firstRef}
      type="button"
      className={`btn ${warning ? 'btn-danger' : 'btn-primary'}`}
      onClick={() => void confirm()}
      disabled={busy}
    >
      {busyWith === 'main' ? <span className="btn-spinner" /> : confirmIcon}
      <span>{confirmLabel}</span>
    </button>
  );

  return createPortal(
    <div className={`modal-overlay ${closing ? 'closing' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && requestClose()}>
      <div
        className={`modal modal-narrow ${stacked ? 'modal-choices' : ''} ${warning ? 'modal-warns' : ''}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby={children ? 'confirm-text' : undefined}
      >
        <header className="modal-header">
          {warning && (
            <span className="modal-warn-sign" aria-hidden="true">
              {icon}
            </span>
          )}
          <h2 id="confirm-title" className="modal-clock">
            {!warning && icon}
            <span>{title}</span>
          </h2>
          {!stacked && (
            <button type="button" className="icon-btn" onClick={requestClose} aria-label="Close" disabled={busy}>
              <X size={18} />
            </button>
          )}
        </header>
        {(children || error) && (
          <div className="modal-body">
            {children && <div id="confirm-text" className="muted">{children}</div>}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
          </div>
        )}
        {stacked ? (
          <footer className="modal-footer stacked">
            {other && (
              <button type="button" className="btn btn-danger" onClick={() => void confirm('other')} disabled={busy}>
                {busyWith === 'other' ? <span className="btn-spinner" /> : other.icon}
                <span>{other.label}</span>
              </button>
            )}
            {mainButton}
            {cancelButton}
          </footer>
        ) : (
          <footer className="modal-footer">
            <span className="spacer" />
            {cancelButton}
            {mainButton}
          </footer>
        )}
      </div>
    </div>,
    document.body,
  );
}
