import { flushSync } from 'react-dom';

/** How long a switch takes (ms). Short, and moving from the first frame, so it never looks like a flicker. */
const DURATION = 450;
/** Ease-out: starts fast, slows down at the end. */
const EASING = 'cubic-bezier(0.33, 1, 0.68, 1)';

/** Counts switches, so a quick second click doesn't get its tidy-up done by the first one. */
let latest = 0;

/**
 * Changes the page with a circle animation centred on `from` (View Transitions API).
 * Used by the light/dark button and the Personal/Team switch.
 * - Normally the new look grows out of `from` as a circle until it covers the screen.
 * - With `shrink: true` it's the other way round: the old look stays on top and shrinks back
 *   into `from`, like a curtain being pulled away (the light/dark button uses this to go back to light).
 * Browsers without it, or people who prefer reduced motion, get an instant change instead.
 *
 * `update` must change the page straight away (no waiting), so the browser can capture the new look.
 */
export function circleReveal(from: Element, update: () => void, { shrink = false } = {}): void {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!document.startViewTransition || reduceMotion) {
    update();
    return;
  }

  // The circle is centred on the element and, at its biggest, reaches the farthest corner of the screen.
  const rect = from.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const small = `circle(0px at ${x}px ${y}px)`;
  const big = `circle(${radius}px at ${x}px ${y}px)`;

  const root = document.documentElement;
  const id = ++latest;
  root.classList.add('theme-switching'); // pause colour fades so the circle's edge stays crisp
  root.classList.toggle('reveal-shrink', shrink); // puts the old look on top (see styles.css)
  const transition = document.startViewTransition(() => {
    flushSync(update);
  });
  let circle: Animation | undefined;
  transition.ready
    .then(() => {
      circle = root.animate(
        { clipPath: shrink ? [big, small] : [small, big] },
        {
          duration: DURATION,
          easing: EASING,
          fill: 'forwards', // hold the last frame until the browser swaps in the real page
          pseudoElement: shrink ? '::view-transition-old(root)' : '::view-transition-new(root)',
        },
      );
    })
    .catch(() => {}); // a quick second click skips this switch, so there's nothing to animate
  transition.finished.finally(() => {
    // Remove the finished circle. Because it holds its last frame, it would otherwise
    // also clip the next switch (the next one would jump instead of animating).
    circle?.cancel();
    if (id !== latest) return; // a newer switch is running and tidies up after itself
    root.classList.remove('theme-switching', 'reveal-shrink');
  });
}
