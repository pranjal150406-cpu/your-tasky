import { flushSync } from 'react-dom';

/**
 * Changes the page with the new look growing as a circle from the middle of `from`
 * (View Transitions API). Used by the light/dark button and the Personal/Team switch.
 * Browsers without it, or people who prefer reduced motion, get an instant change instead.
 *
 * `update` must change the page straight away (no waiting), so the browser can capture the new look.
 */
export function circleReveal(from: Element, update: () => void): void {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!document.startViewTransition || reduceMotion) {
    update();
    return;
  }

  // Circle starts at the centre of the element and grows to cover the farthest corner.
  const rect = from.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));

  const root = document.documentElement;
  root.classList.add('theme-switching'); // pause colour fades so the circle edge stays crisp
  const transition = document.startViewTransition(() => {
    flushSync(update);
  });
  transition.ready.then(() => {
    root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 600, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', pseudoElement: '::view-transition-new(root)' },
    );
  });
  transition.finished.finally(() => root.classList.remove('theme-switching'));
}
