import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { GLIDE, reducedMotion } from '../utils/motion';

/**
 * What's about to happen to the list (asked by the user 24 Dec 2026, ideas A and B of the animation preview):
 * - tick: its circle pops and a line crosses out its name; then it glides down to the finished ones (or, on a list
 *   it isn't on any more, like Today, it slides away and the cards under it close the gap). A task that repeats: it
 *   slides away too, and the next one comes in at its place
 * - untick, reorder (another order, or a task saved with new dates): the cards glide to their new places
 * - delete: the cards slide away, and the ones under them move up into the gap
 * - restore (Undo), add: the cards under make room, and it comes in
 * - news: the newest tasks came from the server, and some are different: those that are gone slide away, the others make
 *   room, and new ones come in
 */
export type ListChange = { kind: 'tick' | 'untick'; id: string } | { kind: 'delete' | 'restore' | 'add' | 'reorder' | 'news' };

/** Called just before a list changes (what `useListMotion` gives back). */
export type PrepareMove = (change: ListChange | null) => void;

interface Card {
  el: HTMLElement;
  box: DOMRect;
  /** Its colours then (an overdue card's change as it "breathes"): a copy of it, sliding away, keeps them. */
  background: string;
  border: string;
}

/** The list just before the change (measured where the cards showed). */
interface Before {
  change: ListChange;
  /** "Reduce motion" is on: nothing moves, only the page stays where it was. */
  still: boolean;
  area: DOMRect;
  /** How far down the page was. */
  scroll: number;
  cards: Map<string, Card>;
  /** The rows between the cards ("Show all 5 tasks", "Done 3"), where they were. */
  rows: Map<string, Card>;
  /** The cards and rows there were, one after the other. */
  order: string;
  /** Given up after this: the change never came (a new task that went to another list, say). */
  until: number;
}

/** The task cards (each has its task's id in data-id; of a task that repeats, data-turn says which one of them it is). */
const CARDS = '.task-list > li[data-id]';
const nameOf = ({ dataset }: HTMLElement) => (dataset.turn ? `${dataset.id} ${dataset.turn}` : dataset.id!);
/**
 * Rows in the list that aren't cards ("Show all 5 tasks", the "Done" row, on the team lists; the days on Upcoming; the
 * finished tasks on All tasks): they move with the cards (or they'd jump to their new place at once, over the cards still
 * gliding), and fade in when they're new. Each has its own name in data-move.
 */
const ROWS = '[data-move]';
/** Our own animations (the cards' CSS ones, like the overdue "breathing", are left alone). */
const MOVE = 'list-move';

/** When things happen (ms): the cards leave, the others start to move (and for how long), new ones come in. */
interface Times {
  leave: number;
  move: number;
  moveFor: number;
  enter: number;
}
const TIMES: Record<ListChange['kind'], Times> = {
  tick: { leave: 420, move: 460, moveFor: 480, enter: 0 },
  untick: { leave: 0, move: 60, moveFor: 420, enter: 0 },
  delete: { leave: 0, move: 140, moveFor: 380, enter: 0 },
  restore: { leave: 0, move: 0, moveFor: 340, enter: 120 },
  add: { leave: 0, move: 0, moveFor: 380, enter: 100 },
  reorder: { leave: 0, move: 0, moveFor: 450, enter: 0 },
  news: { leave: 0, move: 160, moveFor: 420, enter: 340 },
};
/**
 * The cards in colour (Today, Upcoming, Overdue, Completed: big ones, or on the line): the others start once the one that
 * goes is nearly gone, or their words would run through each other.
 */
const COLOUR_TIMES: Partial<typeof TIMES> = {
  tick: { leave: 390, move: 560, moveFor: 470, enter: 0 },
  untick: { leave: 0, move: 160, moveFor: 420, enter: 0 },
  delete: { leave: 0, move: 160, moveFor: 380, enter: 0 },
};
/** How a card goes, and comes back with Undo (WAYS_OUT). */
const wayOf = (el: HTMLElement) => (el.classList.contains('big-card') ? 'shrink' : el.classList.contains('on-line') ? 'off' : 'slide');

/** The cards and the rows, one after the other. */
const orderOf = (cards: Iterable<string>, rows: Iterable<string>) => [...cards, ...rows].join();

/** The tick in a finished task's circle (the same as lucide's Check icon, which the card shows). */
const TICK =
  '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';

/** A card moved in the page by React plays its CSS way in again (one of these): not wanted, it's moving here. */
const COME_IN = ['fade-in', 'big-in', 'line-in'];
/**
 * Stops the earlier moves that are still going, and the ways in. All of them are asked for at once: a browser takes as
 * long for the animations of one card as for those of the whole list.
 */
function stopMoves(area: HTMLElement, movers: HTMLElement[]) {
  const ours = new Set<Element | null>(movers);
  for (const a of area.getAnimations({ subtree: true })) {
    const effect = a.effect as KeyframeEffect | null;
    if (!effect || effect.pseudoElement) continue;
    if (a.id === MOVE ? effect.target === area || ours.has(effect.target) : COME_IN.includes((a as CSSAnimation).animationName) && ours.has(effect.target)) a.cancel();
  }
}

/** Is it on the screen, or at most `more` above or below it? */
const inSight = (top: number, bottom: number, more = 0) => bottom >= -more && top <= window.innerHeight + more;

/**
 * From where it was to where it is now (big cards lie side by side, so that can be sideways too). `from`, `to`: how far
 * from the list's corner.
 */
function glide(el: HTMLElement, from: { x: number; y: number }, to: { x: number; y: number }, t: { move: number; moveFor: number }) {
  const dx = from.x - to.x;
  const dy = from.y - to.y;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
  el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
    id: MOVE,
    duration: t.moveFor,
    delay: t.move,
    easing: GLIDE,
    fill: 'backwards',
  });
}
/** How far a box is from the list's corner. */
const inside = (box: DOMRect, area: DOMRect) => ({ x: box.left - area.left, y: box.top - area.top });

/** Ticked: the circle pops, the line draws itself across the name from left to right, the card's text fades (a big card turns green). */
function markDone(card: HTMLElement) {
  card.querySelector('.check')?.animate(
    [{ transform: 'scale(0.5)' }, { transform: 'scale(1.25)', offset: 0.55 }, { transform: 'scale(1)' }],
    { duration: 340, easing: 'ease-out' },
  );
  const title = card.querySelector<HTMLElement>('.task-title');
  if (title) {
    // The line is the name's background (see .task-title in styles.css): from no width to all of it.
    const full = getComputedStyle(title).backgroundSize;
    title.animate([{ backgroundSize: full.replace(/^\S+/, '0%') }, { backgroundSize: full }], {
      duration: 320,
      delay: 120,
      easing: 'ease-in-out',
      fill: 'backwards',
    });
  }
  const plate = card.querySelector('.big-plate');
  if (plate) plate.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: 60, fill: 'backwards', pseudoElement: '::after' });
  // (Only where it starts: it ends as the card looks when it's done.)
  else card.querySelector('.task-body')?.animate([{ opacity: 1, offset: 0 }], { duration: 360, delay: 160, fill: 'backwards' });
  // A team task's line of steps runs on from where it was (--at) to "Done" (TaskSteps).
  const steps = card.querySelector<HTMLElement>('.steps');
  steps?.animate([{ transform: `scaleX(${Number(steps.style.getPropertyValue('--at')) / 3})` }, { transform: 'scaleX(1)' }], {
    duration: 260,
    easing: 'ease-in-out',
    pseudoElement: '::after',
  });
}

/** How a copy goes: a card that's gone slides away; one only folded away sinks; a row that went fades where it was. */
const WAYS_OUT = {
  slide: { to: 'translateX(40px) scale(0.97)', duration: 260 },
  // A big card, where it lies: there's another one on its right.
  shrink: { to: 'scale(0.84)', duration: 200 },
  // Off the line, to the right.
  off: { to: 'translateX(34px)', duration: 200 },
  // Still on the list, only out of sight now (under "Show all", on the team lists: a card given or brought back above
  // it pushed it down): it sinks a little and fades, unlike a card that's gone.
  sink: { to: 'translateY(14px) scale(0.98)', duration: 240 },
  fade: { to: 'none', duration: 200 },
};

/** Leaving the list: a copy of the card, where it was, slides away to the right and fades (then it's removed). */
function leave(
  card: Card,
  ticked: boolean,
  at: { top: number; left: number },
  into: HTMLElement,
  delay: number,
  way: keyof typeof WAYS_OUT = wayOf(card.el),
) {
  const ghost = card.el.cloneNode(true) as HTMLElement;
  ghost.removeAttribute('data-id'); // (a copy isn't a card or a row of the list any more)
  ghost.removeAttribute('data-move');
  ghost.classList.remove('flash', 'reminders-open');
  ghost.querySelector('.reminder-popover')?.remove();
  ghost.setAttribute('aria-hidden', 'true');
  ghost.inert = true;
  Object.assign(ghost.style, {
    position: 'absolute',
    top: `${at.top}px`,
    left: `${at.left}px`,
    width: `${card.box.width}px`,
    height: `${card.box.height}px`,
    margin: '0',
    animation: 'none',
    backgroundColor: card.background,
    borderColor: card.border,
  });
  into.appendChild(ghost);
  if (ticked) {
    // (It went before it was drawn ticked: drawn so here.)
    ghost.classList.add('is-done', 'ticked');
    const check = ghost.querySelector('.check');
    if (check) {
      check.classList.add('checked');
      check.innerHTML = TICK;
    }
    markDone(ghost);
  }
  const out = ghost.animate(
    [
      { opacity: 1, transform: 'none' },
      { opacity: 0, transform: WAYS_OUT[way].to },
    ],
    { duration: WAYS_OUT[way].duration, delay, easing: 'ease-in', fill: 'both' },
  );
  out.finished.then(
    () => ghost.remove(),
    () => ghost.remove(),
  );
}

/** Moves the cards from where they were (`b`) to where they are now. `folded`: cards still on the list, out of sight. */
function play(area: HTMLElement, ghosts: HTMLElement, b: Before, folded: ReadonlySet<string>) {
  const kind = b.change.kind;
  const inColour = [...b.cards.values()].some((c) => wayOf(c.el) !== 'slide');
  const t = (inColour && COLOUR_TIMES[kind]) || TIMES[kind];
  const cards = [...area.querySelectorAll<HTMLElement>(CARDS)];
  const rows = [...area.querySelectorAll<HTMLElement>(ROWS)];
  // Earlier moves still going: stopped, so the new places are measured without them (`b` was measured where the
  // cards showed, mid-move, so they carry on smoothly from there). The ways in too: their 4 px would be measured (a
  // card new here gets its own, below).
  stopMoves(area, [...cards, ...rows]);
  // All measured first, then moved (at the end of the page, a card that moves can already make the page scroll).
  const box = area.getBoundingClientRect();
  const room = ghosts.getBoundingClientRect();
  const now = new Map(cards.map((el) => [el.dataset.id!, el]));
  const places = new Map([...cards, ...rows].map((el) => [el, el.getBoundingClientRect()]));
  const ticked = b.change.kind === 'tick' ? b.change.id : null;
  /** Ticked, and here is the next one already (a task that repeats). */
  const isNext = (id: string) => id === ticked && b.cards.has(id) && now.has(id) && nameOf(b.cards.get(id)!.el) !== nameOf(now.get(id)!);
  // A card far from the screen, before and after, is just in its new place: nobody sees it move, and every one that
  // moves costs the browser time (on a slow phone, a tick on a long list took most of a second). "Far": more than a
  // screen away, in case somebody scrolls meanwhile. (The page goes back to `b.scroll` after this.)
  const top = box.top + window.scrollY - b.scroll;
  const near = (place: DOMRect, list: DOMRect) => {
    const y = top + place.top - list.top;
    return inSight(y, y + place.height, window.innerHeight);
  };
  /** From where it was to where it is, if that can be seen. */
  const moveIt = (el: HTMLElement, old: DOMRect) => {
    const place = places.get(el)!;
    if (near(old, b.area) || near(place, box)) glide(el, inside(old, b.area), inside(place, box), t);
  };

  for (const [id, el] of now) {
    const old = b.cards.get(id);
    if (!old || isNext(id)) {
      if (!near(places.get(el)!, box)) continue;
      // New here: Undo brought it back (it comes from where it went), or it was just added; or it comes into sight
      // (on the team lists, the 4th card, when one of the 3 above "Show all" goes): it fades in.
      const coming = kind === 'restore' || kind === 'add' || kind === 'news';
      const back = WAYS_OUT[wayOf(el)].to;
      el.animate(
        [
          { opacity: 0, transform: kind === 'restore' ? back : coming ? 'translateY(-6px) scale(0.97)' : 'scale(0.97)' },
          { opacity: 1, transform: 'none' },
        ],
        { id: MOVE, duration: 320, delay: coming ? t.enter : t.move + 100, easing: GLIDE, fill: 'backwards' },
      );
      continue;
    }
    if (id === ticked) markDone(el);
    moveIt(el, old.box);
  }

  // The rows glide with the cards; a new one fades in once the cards have made room.
  const atOld = (old: DOMRect) => ({ top: old.top - b.area.top - (room.top - box.top), left: old.left - b.area.left - (room.left - box.left) });
  const rowsNow = new Set(rows.map((el) => el.dataset.move));
  for (const el of rows) {
    const old = b.rows.get(el.dataset.move!)?.box;
    if (!old) {
      if (!near(places.get(el)!, box)) continue;
      el.animate(
        [
          { opacity: 0, transform: 'scale(0.97)' },
          { opacity: 1, transform: 'none' },
        ],
        { id: MOVE, duration: 320, delay: t.leave + 160, easing: GLIDE, fill: 'backwards' },
      );
      continue;
    }
    moveIt(el, old);
  }

  // (Only the ones in sight get a copy: a long list can't show the rest.)
  const outOfSight = (old: Card) => !inSight(old.box.top, old.box.bottom);
  // A row that went (the "Done" row, its last task deleted): a copy fades where it was, with the cards going.
  for (const [name, old] of b.rows) {
    if (!rowsNow.has(name) && !outOfSight(old)) leave(old, false, atOld(old.box), ghosts, t.leave, 'fade');
  }

  // Gone from the list: a copy slides away where it was. Folded away (still on the list): it sinks and fades. A ticked one
  // going to the folded "Done" slides away, ticked.
  for (const [id, old] of b.cards) {
    if ((now.has(id) && !isNext(id)) || outOfSight(old)) continue;
    if (folded.has(id) && id !== ticked) leave(old, false, atOld(old.box), ghosts, t.move, 'sink');
    else leave(old, id === ticked, atOld(old.box), ghosts, t.leave);
  }

  // Shorter now: the space it took closes with the cards, so what's under the list doesn't jump up. (Not when the list
  // ends far below the screen: this one makes the browser lay out the page for every frame.)
  if (b.area.height - box.height > 1 && top + b.area.height < 2 * window.innerHeight) {
    area.animate([{ minHeight: `${b.area.height}px` }, { minHeight: `${box.height}px` }], {
      id: MOVE,
      duration: t.moveFor,
      delay: t.move,
      easing: GLIDE,
      fill: 'backwards',
    });
  }
  // The last card gone: "Nothing due today…" comes in once it has slid away.
  const empty = area.querySelector<HTMLElement>(':scope > .empty');
  if (empty && b.cards.size) {
    empty.animate(
      [
        { opacity: 0, transform: 'scale(0.97)' },
        { opacity: 1, transform: 'none' },
      ],
      { id: MOVE, duration: 320, delay: t.leave + 160, easing: GLIDE, fill: 'backwards' },
    );
  }
}

/**
 * Cards that move instead of jumping (the "FLIP" way): `prepare(change)` is called just before the list changes,
 * and measures where each card is; once the page shows the change, each card is put back where it was and glides
 * to its new place. Cards that left are copied, where they were, into `ghosts` (an empty box over the list, that
 * React never fills), and slide away from there. Changes from elsewhere (another device) that aren't prepared just show.
 * With "reduce motion" on, nothing moves; the page still stays where it was.
 * `folded` (the team lists): the cards that are still on the list but don't show now (under "Show all", or a folded
 * "Done"), as they are after the change.
 */
export function useListMotion(
  area: RefObject<HTMLElement | null>,
  ghosts: RefObject<HTMLElement | null>,
  folded?: RefObject<ReadonlySet<string>>,
): PrepareMove {
  const before = useRef<Before | null>(null);

  const prepare = useCallback(
    (change: ListChange | null) => {
      const el = area.current;
      before.current = null; // (null: what was prepared isn't coming after all)
      if (!change || !el) return;
      const measure = (card: HTMLElement): Card => {
        const box = card.getBoundingClientRect();
        // (Its colours are for the copy that slides away, and only a card in sight gets one.)
        const style = inSight(box.top, box.bottom) ? getComputedStyle(card) : null;
        return { el: card, box, background: style?.backgroundColor ?? '', border: style?.borderColor ?? '' };
      };
      const cards = new Map<string, Card>();
      for (const card of el.querySelectorAll<HTMLElement>(CARDS)) cards.set(card.dataset.id!, measure(card));
      const rows = new Map<string, Card>();
      for (const row of el.querySelectorAll<HTMLElement>(ROWS)) rows.set(row.dataset.move!, measure(row));
      before.current = {
        change,
        still: reducedMotion(),
        area: el.getBoundingClientRect(),
        scroll: window.scrollY,
        cards,
        rows,
        order: orderOf([...cards.values()].map((c) => nameOf(c.el)), rows.keys()),
        until: performance.now() + (change.kind === 'add' ? 10_000 : 1500),
      };
    },
    [area],
  );

  // Scrolled while the change is on its way (a new task waits for the server): then that's where the page stays.
  useEffect(() => {
    const onScroll = () => {
      if (before.current) before.current.scroll = window.scrollY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // After each change the page shows (before it's painted): has the prepared one come? Then the cards move.
  useLayoutEffect(() => {
    const b = before.current;
    if (!b) return;
    const el = area.current;
    const room = ghosts.current;
    if (!el || !room || performance.now() > b.until) {
      before.current = null;
      return;
    }
    const cards = [...el.querySelectorAll<HTMLElement>(CARDS)];
    const rows = [...el.querySelectorAll<HTMLElement>(ROWS)];
    const c = b.change;
    const came =
      orderOf(cards.map(nameOf), rows.map((x) => x.dataset.move!)) !== b.order ||
      ((c.kind === 'tick' || c.kind === 'untick') &&
        cards.find((x) => x.dataset.id === c.id)?.classList.contains('is-done') === (c.kind === 'tick'));
    if (!came) return;
    before.current = null;
    if (!b.still) play(el, room, b, folded?.current ?? new Set());
    // The page stays where it was. Chrome scrolls along with a card it had in sight, also with one that has just gone
    // far up the list (its "scroll anchoring"); and at the end of the page, any browser has pulled it up by now, as for
    // a moment there was less to show (it comes along as the space closes, see play).
    if (window.scrollY !== b.scroll) window.scrollTo({ top: b.scroll, behavior: 'instant' });
  });

  return prepare;
}
