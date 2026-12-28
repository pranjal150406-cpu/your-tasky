import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/** A short note at the bottom of the screen with one button: "Deleted “Buy milk” · Undo". */
export interface ToastNote {
  /** A new one for each note: its time starts again (and it slides in again). */
  key: string;
  text: string;
  /** The button. A note without one is small and quiet: "From 2 hours ago · updating…". */
  action?: string;
  onAction?: () => void;
  /** How long it stays (ms). Its time stands still while the pointer is on it or it has the keyboard's focus. */
  time?: number;
  onTimeUp?: () => void;
  /** A line along its bottom edge shows the time left (for Undo: how long you have). */
  bar?: boolean;
  /** Ctrl+Z (⌘Z on a Mac) presses the button too, outside text boxes. */
  undoKey?: boolean;
  /** It stands at the bottom of this box, if it's open (a selector: the bell's list), and not of the page. */
  near?: string;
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
  // (In a layout effect, like Ctrl+Z below: from the moment the note is there, not a blink later.)
  const latest = useRef(note);
  useLayoutEffect(() => {
    latest.current = note;
  });
  const bar = useRef<HTMLElement>(null);
  const timer = useRef<Animation | null>(null);
  const key = note?.key;
  useEffect(() => {
    const line = bar.current;
    const time = latest.current?.time;
    if (!key || !line || !time) return;
    const a = line.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: time, fill: 'forwards' });
    timer.current = a;
    let live = true;
    a.finished.then(
      () => live && latest.current?.onTimeUp?.(),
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
  useLayoutEffect(() => {
    if (!undoKey) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
      if (typing || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return;
      e.preventDefault();
      latest.current?.onAction?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undoKey]);

  // At the bottom of a box: it goes along when that grows or gets shorter. When the box closes, the note stays there.
  const area = useRef<HTMLDivElement>(null);
  const near = shown?.near;
  const shownKey = shown?.key; // (still there while it slides away)
  useLayoutEffect(() => {
    const el = area.current;
    const box = near ? document.querySelector<HTMLElement>(near) : null;
    if (!el || !box) return;
    const place = () => {
      if (!box.offsetWidth) return; // (closed)
      el.style.left = `${box.offsetLeft + box.offsetWidth / 2}px`;
      el.style.bottom = `calc(${Math.max(0, window.innerHeight - box.offsetTop - box.offsetHeight) + 12}px + env(safe-area-inset-bottom, 0px))`;
      el.style.width = `min(440px, ${box.offsetWidth - 24}px)`;
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(box);
    window.addEventListener('resize', place);
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', place);
      el.style.left = el.style.bottom = el.style.width = '';
    };
  }, [near, shownKey]);

  return (
    <div ref={area} className="toast-area" role="status" aria-live="polite">
      {shown && (
        <div
          key={shown.key}
          className={`toast ${shown.action ? '' : 'quiet'} ${leaving ? 'leaving' : ''}`}
          onPointerEnter={pause}
          onPointerMove={pause} // (React hears no "enter" for a note that took another one's place under the mouse)
          onPointerLeave={resume}
          onFocus={pause}
          onBlur={resume}
        >
          <span className="toast-text">{shown.text}</span>
          {shown.action && (
            <button type="button" className="toast-action" onClick={() => !leaving && shown.onAction?.()} tabIndex={leaving ? -1 : 0}>
              {shown.action}
            </button>
          )}
          <i ref={bar} className={`toast-bar ${shown.bar ? '' : 'hidden'}`} aria-hidden="true" />
        </div>
      )}
    </div>
  );
}
