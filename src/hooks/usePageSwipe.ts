import { useEffect, useRef, type RefObject } from 'react';
import { noTap } from '../utils/dom';
import { GLIDE, reducedMotion } from '../utils/motion';
import { finishTurning, turnPage } from '../utils/turnPage';

/** From here on it's a swipe and not a tap (px). At the screen's edges later: a swipe from there is the phone's own Back. */
const STARTS = 12;
const STARTS_AT_EDGE = 26;
const EDGE = 28;
/** Faster than this (px a ms), it goes on when the finger lets go, however short it was. */
const FLICK = 0.4;
/** The menu, pulled out this far (of its width), comes all the way; pushed back this far, it goes. */
const MENU_GOES = 0.35;
/** What a finger starts on that has its own use for it. */
const NOT_ON = 'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="listbox"], [role="menu"], .notif-panel, .reminder-popover';

interface PageSwipe {
  /** Only on phones: on computers the menu is there all the time. */
  on: boolean;
  /** To the next page. null: there's none after this one. */
  next: (() => void) | null;
  menuOpen: boolean;
  openMenu: () => void;
  closeMenu: () => void;
}

interface Swipe {
  id: number;
  x0: number;
  y0: number;
  /** When the finger came down. */
  t0: number;
  /** What moves: the page goes to the left, the menu comes from the left, or the open menu goes back there. */
  what: 'page' | 'menu' | 'menu-back' | null;
  /** How far, so far (px; the page and the menu going back: below 0). */
  x: number;
  /** The finger's last places, for how fast it is. */
  trail: { x: number; t: number }[];
}

/**
 * Phones: a finger from right to left goes to the next page, in the order of the left bar, and after the last one to the
 * first; from left to right, the left bar comes (asked by the user 28 Dec 2026: "from right to left to swip and from left
 * to right the left bar should come"). The page and the menu go along with the finger. Let go early, they go back.
 * Up and down the browser scrolls, as always (`touch-action` in styles.css).
 */
export function usePageSwipe(shellRef: RefObject<HTMLElement | null>, pageSwipe: PageSwipe): void {
  const latest = useRef(pageSwipe);
  useEffect(() => {
    latest.current = pageSwipe;
  });
  const { on } = pageSwipe;
  useEffect(() => {
    const shell = shellRef.current;
    if (!on || !shell) return;
    const find = (q: string) => shell.querySelector<HTMLElement>(q);
    let swipe: Swipe | null = null;
    /** What goes along with the finger. (The light/dark button isn't in the page, but looks as if it were.) */
    let moved: HTMLElement[] = [];
    let menu: HTMLElement | null = null;
    let shade: HTMLElement | null = null;

    /** This far, and the next page comes. */
    const far = () => Math.min(130, Math.max(80, window.innerWidth * 0.26));

    const down = (e: PointerEvent) => {
      if (swipe) return e.pointerId === swipe.id ? undefined : release(false); // a second finger: it's something else
      if (e.pointerType === 'mouse' || !e.isPrimary || !(e.target instanceof Element)) return;
      const again = finishTurning(); // (then the finger is on the picture of the page, which says nothing)
      const { menuOpen } = latest.current;
      const on = menuOpen ? '.sidebar, .sidebar-backdrop' : find('.chat-page') ? '.chat-page.nothing-open' : '.main';
      if (!again && (!e.target.closest(on) || e.target.closest(NOT_ON))) return;
      if (again && !find(on)) return;
      swipe = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, what: null, x: 0, trail: [] };
    };

    const start = (dx: number) => {
      const { menuOpen } = latest.current;
      if (menuOpen && dx > 0) return null;
      const what = menuOpen ? 'menu-back' : dx < 0 ? 'page' : 'menu';
      if (reducedMotion()) return what; // (nothing goes along; it's there once the finger lets go)
      if (what === 'page') {
        const chats = find('.chat-page');
        moved = (chats ? [chats] : [find('.main'), find('.page-theme')]).filter((el) => el !== null);
        moved.forEach((el) => (el.style.willChange = 'translate'));
        shell.dataset.swipe = chats ? 'chats' : 'page';
      } else {
        menu = find('.sidebar');
        shade = find('.sidebar-backdrop');
        for (const el of [menu, shade]) if (el) el.style.transition = 'none';
        shell.dataset.swipe = 'menu';
      }
      return what;
    };

    const move = (e: PointerEvent) => {
      if (!swipe || e.pointerId !== swipe.id) return;
      const dx = e.clientX - swipe.x0;
      const dy = e.clientY - swipe.y0;
      if (!swipe.what) {
        const starts = swipe.x0 < EDGE || swipe.x0 > window.innerWidth - EDGE ? STARTS_AT_EDGE : STARTS;
        if (Math.abs(dy) > STARTS && Math.abs(dy) > Math.abs(dx)) {
          swipe = null; // up or down: the page scrolls
          return;
        }
        if (Math.abs(dx) < starts || Math.abs(dx) < Math.abs(dy) * 1.3) return;
        // (Held down first, and some text is picked: the finger is picking more of it.)
        const picking = e.timeStamp - swipe.t0 > 400 && window.getSelection()?.isCollapsed === false;
        const what = picking ? null : start(dx);
        if (!what) {
          swipe = null;
          return;
        }
        swipe.what = what;
        swipe.x0 += Math.sign(dx) * starts; // (it begins to move from where it is)
      }
      const x = e.clientX - swipe.x0;
      swipe.trail.push({ x: e.clientX, t: e.timeStamp });
      while (swipe.trail.length > 2 && e.timeStamp - swipe.trail[0].t > 90) swipe.trail.shift();
      if (swipe.what === 'page') {
        const pushed = Math.max(0, -x);
        // With no page after this one it only gives a little.
        swipe.x = latest.current.next ? -pushed : -Math.min(36, pushed / 4);
        moved.forEach((el) => (el.style.translate = `${swipe!.x}px`));
        const sign = find('.next-page');
        sign?.style.setProperty('--near', `${Math.min(1, pushed / far())}`);
        sign?.classList.toggle('there', pushed >= far());
      } else if (menu) {
        const width = menu.offsetWidth;
        swipe.x = swipe.what === 'menu' ? Math.min(width, Math.max(0, x)) : Math.max(-width, Math.min(0, x));
        const out = swipe.what === 'menu' ? swipe.x : width + swipe.x;
        menu.style.transform = `translateX(${out - width}px)`;
        menu.style.boxShadow = 'var(--shadow-lg)';
        if (shade) shade.style.opacity = `${out / width}`;
      } else swipe.x = x;
    };

    /** The finger is gone (`goes`: not because the browser or a second finger took over). */
    function release(goes: boolean): void {
      const s = swipe;
      swipe = null;
      if (!s?.what) return;
      noTap(60); // (a very short one may still count as a tap for the browser)
      const first = s.trail[0];
      const last = s.trail[s.trail.length - 1];
      const speed = last && last.t > first.t ? (last.x - first.x) / (last.t - first.t) : 0;
      const { next, openMenu, closeMenu } = latest.current;
      if (s.what === 'page') {
        const turns = goes && next && speed < FLICK && (-s.x >= far() || (speed < -FLICK && -s.x > 20));
        const tidy = () => {
          for (const el of moved) {
            el.style.translate = '';
            el.style.willChange = '';
          }
          moved = [];
          delete shell!.dataset.swipe;
          const sign = find('.next-page');
          sign?.style.removeProperty('--near');
          sign?.classList.remove('there');
        };
        if (turns) {
          turnPage(-s.x, () => {
            tidy();
            next();
          });
          return;
        }
        // Back to its place.
        const from = moved.map((el) => el.style.translate);
        const back = moved;
        tidy();
        back.forEach((el, i) => from[i] && el.animate({ translate: [from[i], '0px'] }, { duration: 220, easing: GLIDE }));
        return;
      }
      const width = menu?.offsetWidth ?? 260;
      const out = s.what === 'menu' ? s.x : -s.x;
      const fast = s.what === 'menu' ? speed : -speed;
      const done = goes && fast > -FLICK && (out >= width * MENU_GOES || (fast > FLICK && out > 0));
      if (done) (s.what === 'menu' ? openMenu : closeMenu)();
      // From here on styles.css moves it, from where the finger left it.
      for (const el of [menu, shade]) for (const what of ['transition', 'transform', 'box-shadow', 'opacity']) el?.style.removeProperty(what);
      menu = shade = null;
      delete shell!.dataset.swipe;
    }

    const up = (e: PointerEvent) => {
      if (e.pointerId === swipe?.id) release(true);
    };
    const cancel = (e: PointerEvent) => {
      if (e.pointerId === swipe?.id) release(false);
    };
    const away = () => release(false);

    document.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('blur', away);
    window.addEventListener('resize', away);
    return () => {
      release(false);
      document.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('blur', away);
      window.removeEventListener('resize', away);
    };
  }, [on, shellRef]);
}
