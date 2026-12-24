import { useEffect, useRef, useState } from 'react';

/** A short note at the bottom of the screen with one button: "Deleted “Buy milk” · Undo". */
export interface ToastNote {
  /** A new one for each note: its time starts again (and it slides in again). */
  key: string;
  text: string;
  /** The button. */
  action: string;
  onAction: () => void;
  /** How long it stays (ms). Its time stands still while the pointer is on it or it has the keyboard's focus. */
  time: number;
  onTimeUp: () => void;
  /** A line along its bottom edge shows the time left (for Undo: how long you have). */
  bar?: boolean;
  /** Ctrl+Z (⌘Z on a Mac) presses the button too, outside text boxes. */
  undoKey?: boolean;
}

/** How long it takes to slide away (the same as .toast.leaving in styles.css). */
const LEAVE_MS = 200;

/**
 * The note (or nothing). Taken away (null), it slides down out of sight first. One at a time: a new one takes the
 * old one's place. Screen readers read it out (role="status").
 */
export default function Toast({ note }: { note: ToastNote | null }) {
  // The note on screen: the last one given, kept for a moment while it slides away.
  const [last, setLast] = useState(note);
  if (note && note.key !== last?.key) setLast(note);
  const shown = note ?? last;
  const leaving = !note && Boolean(last);
  useEffect(() => {
    if (!leaving) return;
    const gone = setTimeout(() => setLast(null), LEAVE_MS);
    return () => clearTimeout(gone);
  }, [leaving]);

  // Its time: the line shrinking along the bottom (an animation, shown or not), so pausing the line pauses the time.
  const latest = useRef(note);
  useEffect(() => {
    latest.current = note;
  });
  const bar = useRef<HTMLElement>(null);
  const timer = useRef<Animation | null>(null);
  const key = note?.key;
  useEffect(() => {
    const line = bar.current;
    if (!key || !line) return;
    const a = line.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: latest.current!.time, fill: 'forwards' });
    timer.current = a;
    let live = true;
    a.finished.then(
      () => live && latest.current?.onTimeUp(),
      () => undefined, // stopped: a new note, or it was pressed
    );
    return () => {
      live = false;
      a.cancel();
    };
  }, [key]);
  const pause = () => timer.current?.pause();
  const resume = () => {
    if (timer.current?.playState === 'paused') timer.current.play();
  };

  // Ctrl+Z / ⌘Z: Undo (not while typing: there it undoes the typing).
  const undoKey = Boolean(note?.undoKey);
  useEffect(() => {
    if (!undoKey) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
      if (typing || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return;
      e.preventDefault();
      latest.current?.onAction();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undoKey]);

  return (
    <div className="toast-area" role="status" aria-live="polite">
      {shown && (
        <div
          key={shown.key}
          className={`toast ${leaving ? 'leaving' : ''}`}
          onPointerEnter={pause}
          onPointerLeave={resume}
          onFocus={pause}
          onBlur={resume}
        >
          <span className="toast-text">{shown.text}</span>
          <button type="button" className="toast-action" onClick={() => !leaving && shown.onAction()} tabIndex={leaving ? -1 : 0}>
            {shown.action}
          </button>
          <i ref={bar} className={`toast-bar ${shown.bar ? '' : 'hidden'}`} aria-hidden="true" />
        </div>
      )}
    </div>
  );
}
