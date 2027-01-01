import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

/** The arrow keys move the edge this far. */
const STEP_PX = 16;
/** A press that moves less than this is a click (half of a double-click), not a drag. */
const STILL_PX = 3;

interface Props {
  className: string;
  /** For screen readers: "Width of the menu". */
  label: string;
  /** Shown when the mouse rests on it: what you can do with it. */
  title: string;
  /** How wide the box on its left is, and how thin and wide it can be. */
  width: number;
  min: number;
  max: number;
  /** It's never between these two widths (the menu: only its icons, or at least so wide): the arrow keys jump over it. */
  gap?: [number, number];
  /** How wide it is on the screen at this moment. */
  now: () => number;
  /** The width you're dragging it to, for each step of the mouse; `done`: you let go. */
  onResize: (wanted: number, done: boolean) => void;
  /** A double-click (or Enter): as thin as it gets, or back to its normal width. */
  onToggle: () => void;
}

/**
 * The edge between two boxes, with a small grip on it (asked by the user 27 Dec 2026): drag it to make the box on its
 * left thinner or wider; the one on its right gets the rest. With the keyboard: Tab to it, then ← and →.
 */
export default function BoxEdge({ className, label, title, width, min, max, gap, now, onResize, onToggle }: Props) {
  /** Where the mouse was pressed, how wide the box was then, and the width dragged to (null: it hasn't moved yet). */
  const drag = useRef<{ x: number; from: number; wanted: number | null } | null>(null);
  const [dragging, setDragging] = useState(false);
  // (For the mouse's ↔, all over the page: see styles.css.)
  useEffect(() => {
    if (!dragging) return;
    const page = document.documentElement.classList;
    page.add('dragging-edge');
    return () => page.remove('dragging-edge');
  }, [dragging]);

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId); // its moves come here until you let go, wherever the mouse is
    drag.current = { x: e.clientX, from: now(), wanted: null };
  }
  function onPointerMove(e: PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const moved = e.clientX - d.x;
    if (d.wanted === null) {
      if (Math.abs(moved) < STILL_PX) return;
      setDragging(true);
    }
    d.wanted = d.from + moved;
    onResize(d.wanted, false);
  }
  function onLetGo() {
    const wanted = drag.current?.wanted;
    drag.current = null;
    setDragging(false);
    if (wanted != null) onResize(wanted, true);
  }
  function step(by: number) {
    const to = now() + by;
    onResize(gap && to > gap[0] && to < gap[1] ? gap[by < 0 ? 0 : 1] : to, true);
  }
  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'ArrowLeft') step(-STEP_PX);
    else if (e.key === 'ArrowRight') step(STEP_PX);
    else if (e.key === 'Enter') onToggle();
    else return;
    e.preventDefault();
  }

  return (
    <div
      className={`box-edge ${className} ${dragging ? 'dragging' : ''}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      title={title}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onLostPointerCapture={onLetGo}
      onMouseDown={(e) => e.preventDefault()} // the cursor stays in the message you're writing
      onDoubleClick={onToggle}
      onKeyDown={onKeyDown}
    />
  );
}
