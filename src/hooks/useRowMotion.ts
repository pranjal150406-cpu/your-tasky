import { useLayoutEffect, useRef, type RefObject } from 'react';
import { GLIDE, reducedMotion } from '../utils/motion';

const MOVE_MS = 360;
/** The shadow under the row that's moving: gone again as it settles. */
const SHADOW = '0 10px 22px -8px rgba(20, 50, 70, 0.5)';
const NO_SHADOW = '0 0 0 0 rgba(20, 50, 70, 0)';

/**
 * The list of chats (picked by the user 26 Dec 2026, from a GIF): a chat that gets a new message slides up to the top,
 * over the others, which move down to make room. One that wasn't in the list yet fades in there.
 * `view` is what you chose to see (a search, a filter): when that changes, the rows change at once. They do too when
 * you've scrolled down the list (the browser keeps the rows you're looking at in place), and with "reduce motion" on.
 */
export function useRowMotion(listRef: RefObject<HTMLElement | null>, view: string) {
  /** Where each row was after the last change (in the list, whatever is moving). */
  const before = useRef<{ view: string; tops: Map<HTMLElement, number> } | null>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    const was = before.current;
    before.current = null;
    if (!list?.offsetParent) return; // out of sight (on phones, a chat fills the screen)
    const rows = [...list.children] as HTMLElement[];
    const tops = new Map(rows.map((row) => [row, row.offsetTop]));
    before.current = { view, tops };
    if (!was || was.view !== view || list.scrollTop > 0 || reducedMotion()) return;

    const stayed = rows.filter((row) => was.tops.has(row));
    const order = [...stayed].sort((a, b) => was.tops.get(a)! - was.tops.get(b)!);
    const risen = new Set(stayed.filter((row, i) => i < order.indexOf(row)));
    const added = rows.filter((row) => !was.tops.has(row));
    if (!risen.size && !added.length) return;

    const height = list.clientHeight;
    for (const row of stayed) {
      const top = tops.get(row)!;
      const from = was.tops.get(row)! - top;
      if (!from || (top > height && top + from > height)) continue; // (out of sight all along)
      // From far down a long list: from its lower edge.
      const y = Math.min(from, height - top);
      const composite = row.getAnimations().length ? 'add' : 'replace'; // (still moving: on from there)
      row.animate([{ transform: `translateY(${y}px)` }, { transform: 'none' }], { duration: MOVE_MS, easing: GLIDE, composite });
      if (!risen.has(row)) continue;
      // The rows are see-through: over the others, it needs the list's own colour behind it.
      const over = { zIndex: 2, backgroundColor: getComputedStyle(list).getPropertyValue('--chat-card'), boxShadow: SHADOW };
      row.animate([over, { ...over, offset: 0.6 }, { ...over, boxShadow: NO_SHADOW }], { duration: MOVE_MS });
    }
    for (const row of added) {
      const from = { opacity: 0, transform: 'scale(0.97)' };
      row.animate([from, { opacity: 1, transform: 'none' }], { duration: 260, delay: 100, easing: GLIDE, fill: 'backwards' });
    }
  });
}
