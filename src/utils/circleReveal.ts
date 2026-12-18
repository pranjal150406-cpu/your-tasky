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

  const root = document.documentElement;
  const id = ++latest;
  // Phones draw the animation on a layer that also covers the space behind the address bar, so its
  // top can sit higher than the page's top, and a circle placed by page position would land too high.
  // An invisible marker on the button's centre gets captured on its own; once the animation is
  // ready, the browser says where the marker sits on that layer, and the circle is centred there.
  const marker = document.createElement('div');
  marker.setAttribute('aria-hidden', 'true');
  marker.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:0;height:0;pointer-events:none`;
  marker.style.setProperty('view-transition-name', `reveal-origin-${id}`);
  document.body.appendChild(marker);

  root.classList.add('theme-switching'); // pause colour fades so the circle's edge stays crisp
  root.classList.toggle('reveal-shrink', shrink); // puts the old look on top (see styles.css)
  const transition = document.startViewTransition(() => {
    flushSync(update);
  });
  let circle: Animation | undefined;
  transition.ready
    .then(() => {
      const [cx, cy] = positionOnLayer(`reveal-origin-${id}`) ?? [x, y];
      // The layer can be a little bigger than the screen: grow the circle by the shift so it still covers it.
      const r = radius + Math.hypot(cx - x, cy - y);
      const small = `circle(0px at ${cx}px ${cy}px)`;
      const big = `circle(${r}px at ${cx}px ${cy}px)`;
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
    marker.remove();
    if (id !== latest) return; // a newer switch is running and tidies up after itself
    root.classList.remove('theme-switching', 'reveal-shrink');
  });
}

/**
 * Where an element with this view-transition-name sits on the animation layer, or null if the
 * browser doesn't say (then the page position is used, which is right on computers).
 */
function positionOnLayer(name: string): [number, number] | null {
  try {
    const transform = getComputedStyle(document.documentElement, `::view-transition-group(${name})`).transform;
    if (!transform || transform === 'none') return null;
    const m = new DOMMatrixReadOnly(transform);
    return Number.isFinite(m.m41) && Number.isFinite(m.m42) ? [m.m41, m.m42] : null;
  } catch {
    return null;
  }
}
