import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { isStep, keepPlaceOnFirst, stepIsLeaving } from './useBackCloses';

/** What React Router keeps in the browser's history with each step. */
interface Step {
  usr: Record<string, unknown> | null;
  key?: string;
  idx: number;
}
const stepNow = () => window.history.state as Step | null;
const addressNow = () => window.location.pathname + window.location.search + window.location.hash;

/** What's on each step of the history, as far as it's known (after a refresh nothing is). */
let steps: string[] = [];

/** Set while the browser goes to the first step without the page hearing of it: what to do once it's there. */
let arrived: (() => void) | null = null;
window.addEventListener(
  'popstate',
  (e) => {
    if (!arrived) return;
    e.stopImmediatePropagation(); // (as a capturing listener, this comes before React Router's)
    const then = arrived;
    arrived = null;
    then();
  },
  true,
);

/** The steps that belong under the page: nothing under the mode's first page. */
let wanted: string[] = [];
/** How far the first page was scrolled down when you left it: there it is again when you come back. */
let firstTop = 0;
/** The step that's on the screen, to see from where Back came. */
let shown = { idx: 0, state: null as unknown, pathname: '', search: '' };

/** Puts the steps right: `wanted` from the first one on, and the page that's on the screen on top. Nothing on it changes. */
function putRight(): void {
  const page = stepNow();
  if (!page || arrived) return;
  if (page.idx === wanted.length && wanted.every((path, i) => steps[i] === path)) return;
  const address = addressNow();
  const build = () => {
    const all = [...wanted.map((path): [Step, string] => [{ usr: null, key: Math.random().toString(36).slice(2, 10), idx: 0 }, path]), [page, address] as [Step, string]];
    if (steps[0] !== all[0][1]) firstTop = 0;
    steps = all.map(([, path]) => path);
    all.forEach(([step, path], idx) => {
      if (idx === 0) window.history.replaceState({ ...step, idx }, '', path);
      else window.history.pushState({ ...step, idx }, '', path);
    });
    shown.idx = wanted.length;
  };
  if (page.idx === 0) return build();
  arrived = build;
  window.history.go(-page.idx);
  setTimeout(() => {
    if (arrived === build) arrived = null; // (it never came)
  }, 2000);
}

/** Long enough for a page that has just opened to be there first. */
const SOON_MS = 90;

interface PhoneBack {
  /** Only on phones: on computers Back goes where you were, as everywhere. */
  on: boolean;
  /** The pages that belong under this one, the mode's first page first. None: this is the first page itself. */
  under: string[];
  /** A chat is open over the page. */
  over: boolean;
  /** Back was pressed on a page: to the mode's first page, and there to where you were (px from its top). */
  toFirst: (top: number) => void;
}

/**
 * Where Back leads on a phone (asked by the user 28 Dec 2026, who got to see every page they had been on again): what's
 * open closes first (a chat, a window, the menu: useBackCloses), then you come to the mode's first page (All tasks, or
 * Team's Overview), and from there out of the app. Never through old pages.
 *
 * So the history has at most: the first page, the page you're on, and what's open over it. Going from page to page
 * leaves more steps than that, or fewer (Personal's pages all have the same address): they're put right a moment later.
 * For that the browser goes back to the first step, and from there the steps are made anew; the page doesn't hear of
 * it, so nothing on the screen changes.
 */
export function usePhoneBack({ on, under, over, toFirst }: PhoneBack): void {
  const location = useLocation();
  const how = useNavigationType();
  const belongs = under.join();

  const onFirst = useRef(false);
  useLayoutEffect(() => {
    onFirst.current = !belongs;
  });
  useLayoutEffect(() => {
    const step = stepNow();
    if (!step || (step.key ?? 'default') !== location.key) return; // (another page is coming already)
    const before = shown;
    shown = { idx: step.idx, state: location.state as unknown, pathname: location.pathname, search: location.search };
    steps[step.idx] = location.pathname + location.search;
    steps.length = step.idx + 1;
    if (!on || how !== 'POP' || step.idx >= before.idx) return;
    if (step.idx === 0 && before.pathname !== location.pathname) window.scrollTo(0, firstTop);
    // Back, from a page: not from something over it, and not up to the page it belongs to (a team, from its members).
    if (isStep(before.state) || /[?&](chat|dm)=/.test(before.search)) return;
    if (!before.pathname.startsWith(`${location.pathname}/`)) toFirst(firstTop);
  }, [location.key]); // (the rest is read as it is then)

  useEffect(() => {
    if (!on) return;
    const now = () => {
      const step = stepNow();
      if (!step || (step.key ?? 'default') !== location.key || isStep(step.usr) || stepIsLeaving()) return;
      if (over && step.idx > 0) return; // it closes, and then it's the page's turn
      wanted = belongs ? belongs.split(',') : [];
      putRight();
    };
    let timer = 0;
    const soon = () => {
      timer = window.setTimeout(now, SOON_MS);
    };
    // Steps added before you've touched the page don't count for the browser: it would skip them.
    if (navigator.userActivation?.hasBeenActive === false) {
      window.addEventListener('pointerup', soon, { once: true });
      window.addEventListener('keydown', soon, { once: true });
    } else soon();
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerup', soon);
      window.removeEventListener('keydown', soon);
    };
  }, [on, belongs, over, location.key]);

  // Going to the first step like that must not move the page to where it was scrolled to on that step: so there the
  // browser leaves the scrolling to us.
  useEffect(() => {
    if (!on) return;
    const keep = () => keepPlaceOnFirst(true);
    const back = () => keepPlaceOnFirst(false); // (loaded again, the page is where it was)
    const scrolled = () => {
      if (onFirst.current) firstTop = window.scrollY;
    };
    window.addEventListener('pointerdown', keep, { capture: true });
    window.addEventListener('pagehide', back);
    window.addEventListener('scroll', scrolled, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', keep, { capture: true });
      window.removeEventListener('pagehide', back);
      window.removeEventListener('scroll', scrolled);
      back();
      steps = [];
    };
  }, [on]);
}
