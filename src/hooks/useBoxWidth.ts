import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { read, write } from '../services/storage';
import { reducedMotion } from '../utils/motion';

/** Gliding back to its normal width (or as thin as it gets) after a double-click: how long it takes. */
const GLIDE_MS = 240;

interface Options {
  /** What it's called in this browser's storage: "tm.<key>". */
  key: string;
  /** The CSS variable with the width, for styles.css ("--list-width"), and the element it's put on. */
  cssVar: string;
  el: () => HTMLElement;
  /** The boxes whose width or place this is. While you drag, it's put straight on them, as "--list-width-now". */
  boxes: () => Iterable<HTMLElement>;
  /** The least, and the width it has until you drag it. */
  min: number;
  normal: number;
  /** The most there's room for now (it depends on the window). styles.css has the same limit, for a window made smaller. */
  most: () => number;
}

/**
 * How wide you made a box by dragging its edge (components/BoxEdge.tsx), kept in this browser. While you drag, only a
 * CSS variable on the few boxes it moves changes: React doesn't draw the page again for every step of the mouse, and the
 * browser doesn't go through everything inside `el` again (for the menu, that's the whole page), so it stays smooth, also
 * with a long chat open.
 */
export function useBoxWidth({ key, cssVar, el, boxes, min, normal, most }: Options) {
  const [width, setWidth] = useState(() => {
    const saved = read<unknown>(key, normal);
    return typeof saved === 'number' && saved >= min ? saved : normal;
  });
  const shown = useRef(width); // while you drag, ahead of `width`
  const glide = useRef(0);

  /** Not moving any more: the width goes on `el`, for everything in it, also a box that's only opened later. */
  function settle(w: number) {
    shown.current = w;
    el().style.setProperty(cssVar, `${w}px`);
    for (const box of boxes()) box.style.removeProperty(`${cssVar}-now`);
  }
  useLayoutEffect(() => {
    const on = el();
    settle(width);
    return () => {
      on.style.removeProperty(cssVar);
    };
  }, []); // (from then on, whoever changes the width puts it there)
  useEffect(() => () => cancelAnimationFrame(glide.current), []);

  /** How wide it is on the screen now. */
  const now = () => Math.min(shown.current, most());

  function put(wanted: number, done: boolean) {
    const w = Math.round(Math.max(min, Math.min(most(), wanted)));
    if (!done) {
      shown.current = w;
      for (const box of boxes()) box.style.setProperty(`${cssVar}-now`, `${w}px`);
      return;
    }
    settle(w);
    setWidth(w);
    write(key, w);
  }
  /** While you drag, for each step; `done`: you let go, so it's kept. */
  function resize(wanted: number, done: boolean) {
    cancelAnimationFrame(glide.current);
    put(wanted, done);
  }
  /** Glides there by itself. */
  function glideTo(to: number) {
    cancelAnimationFrame(glide.current);
    if (reducedMotion()) return put(to, true);
    const from = now();
    const start = performance.now();
    const step = (time: number) => {
      const part = Math.min(1, Math.max(0, (time - start) / GLIDE_MS));
      put(from + (to - from) * (1 - (1 - part) ** 3), part === 1); // quick at first, then settling
      if (part < 1) glide.current = requestAnimationFrame(step);
    };
    glide.current = requestAnimationFrame(step);
  }

  /** Back to the width it had before this drag. */
  const undo = () => settle(width);

  return { width, now, resize, glideTo, undo };
}
