import { useLayoutEffect, useRef, type RefObject } from 'react';
import { GLIDE, reducedMotion } from '../utils/motion';

// How the boxes in the bell's list go and come (see NotificationList): a cleared one slides away and the ones under it
// close up; with Undo it comes back from there, and a new one makes itself room at the top. With "reduce motion" on,
// everything changes at once.

const ASIDE = 'translateX(60px) scale(0.97)';
const CLOSE_MS = 260;
/** Between one box and the next, when many go or come. */
const STEP_MS = 24;

/** What closes up: the box, or its whole day with the heading if nothing else is left there. */
const partOf = (row: HTMLElement) =>
  [...row.parentElement!.children].some((other) => other !== row && !(other as HTMLElement).inert) ? row : row.closest<HTMLElement>('section')!;
/** Its full height, and none (nor the gap next to it). */
const open = (part: HTMLElement) => ({ height: `${part.offsetHeight}px`, marginBottom: '0px', opacity: 1, overflow: 'hidden' });
const shut = (part: HTMLElement) => ({ height: '0px', marginBottom: `-${getComputedStyle(part.parentElement!).rowGap}`, opacity: 0, overflow: 'hidden' });
const boxOf = (row: HTMLElement) => row.querySelector<HTMLElement>('.notif-item')!;
/** The boxes and headings you can see (the others don't need to move). */
function inSight(panel: HTMLElement, rows: HTMLElement[]) {
  const view = panel.querySelector('.notif-body')!.getBoundingClientRect();
  return rows.filter((row) => {
    const { top, bottom } = row.getBoundingClientRect();
    return bottom > view.top && top < view.bottom;
  });
}

/** One is cleared: it slides away (to the left from where a finger pushed it), its place closes, then `done`. */
export function slideAway(row: HTMLElement, to: 'left' | 'right', done: () => void) {
  if (reducedMotion()) return done();
  const part = partOf(row);
  row.inert = true;
  const box = boxOf(row);
  const delay = to === 'left' ? 110 : 40;
  box.animate([{ transform: getComputedStyle(box).transform }, { transform: to === 'left' ? 'translateX(-110%)' : ASIDE }], { duration: 240, easing: GLIDE, fill: 'forwards' });
  part.animate([open(part), shut(part)], { duration: CLOSE_MS, delay, easing: GLIDE, fill: 'both' });
  setTimeout(done, delay + CLOSE_MS);
}

/** The bin: all of them slide away, one after the other, then `done`. */
export function sweepAway(panel: HTMLElement, done: () => void) {
  if (reducedMotion()) return done();
  const list = panel.querySelector<HTMLElement>('.notif-days')!;
  list.inert = true;
  const rows = inSight(panel, [...panel.querySelectorAll<HTMLElement>('.notif-day, .notif')]);
  rows.forEach((row, i) =>
    row.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: ASIDE }], { duration: 200, delay: i * STEP_MS, easing: 'ease-in', fill: 'forwards' }),
  );
  const over = () => {
    list.inert = false; // (it's still there if a new one came in just now)
    done();
  };
  setTimeout(over, 200 + rows.length * STEP_MS);
}

/**
 * Boxes that weren't there a moment ago come in. `ids`: the ones in the list now (null: the list is closed), `view`:
 * the filter; another one shows its boxes at once.
 */
export function useNotificationMotion(panel: RefObject<HTMLElement | null>, ids: string[] | null, view: string) {
  const before = useRef<{ view: string; ids: Set<string> } | null>(null);
  const key = ids?.join();
  useLayoutEffect(() => {
    const was = before.current;
    before.current = key === undefined ? null : { view, ids: new Set(key.split(',')) };
    if (key === undefined || !was || was.view !== view || reducedMotion()) return;
    const added = [...panel.current!.querySelectorAll<HTMLElement>('.notif')].filter((row) => !was.ids.has(row.dataset.id!));
    const few = added.length < 4 && added.length < ids!.length;
    (few ? added : inSight(panel.current!, added)).forEach((row, i) => {
      if (few) {
        const part = partOf(row);
        part.animate([shut(part), open(part)], { duration: 320, easing: GLIDE });
        boxOf(row).animate([{ transform: ASIDE }, { transform: 'none' }], { duration: 340, easing: GLIDE });
      } else {
        row.animate([{ opacity: 0, transform: ASIDE }, { opacity: 1, transform: 'none' }], { duration: 300, delay: i * STEP_MS, easing: GLIDE, fill: 'backwards' });
      }
    });
    // (`ids` is in `key`)
  }, [panel, key, view]);
}
