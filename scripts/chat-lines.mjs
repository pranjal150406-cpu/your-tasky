// Draws the diagonal-line pattern behind the chats on the Chats page (picked by the user 22 Dec 2026, from their own
// picture): lines solid at the box's edge, breaking into dashes that get shorter and further apart, vanishing toward
// the middle in soft cloudy patches. It prints the two pieces as CSS mask images for src/styles.css
// (".chat-tab-panel .chat-row::after"). Run: node scripts/chat-lines.mjs
// The same seeds give the same lines every time, so running it again changes nothing unless a number below changes.

import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** One W×H piece of lines, as a CSS url(). `side`: which edge is solid; `shape(x, y)`: 0..1, instead of `side`. */
export function hatchSvg({ W = 190, H = 72, gap = 6, w = 1.1, side = 'right', seed = 1, solid = 0.2, cloud = 0.35, shape = null } = {}) {
  let s = seed >>> 0;
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const hash = (i, j) => {
    let h = (i * 374761393 + j * 668265263 + seed * 2654435761) >>> 0;
    h = ((h ^ (h >>> 13)) * 1274126177) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const fade = (t) => t * t * (3 - 2 * t);
  const noise = (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), fx = fade(x - i), fy = fade(y - j);
    const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  // How much line there is at (x, y): 1 near the edge (the last `solid` part), down to 0 at the inner side,
  // with cloudy patches on top.
  const density = (x, y) => {
    if (shape) {
      const base = Math.min(1, Math.max(0, shape(x, y)));
      const n = (noise(x / 26, y / 18) - 0.5) * 2 * cloud;
      return Math.min(1, Math.max(0, base * base * 1.05 + n * base));
    }
    const t = side === 'right' ? x / W : 1 - x / W;
    const base = Math.min(1, Math.max(0, t / (1 - solid)));
    const n = (noise(x / 26, y / 18) - 0.5) * 2 * cloud;
    return Math.min(1, Math.max(0, base * base * 1.05 + n * base));
  };
  const r = (v) => Math.round(v * 10) / 10;
  let d = '';
  const K = Math.SQRT1_2;
  for (let c = -H; c < W; c += gap) {
    // Walk down the line y = x - c, alternating dash and gap; their lengths follow the density there.
    const x0 = Math.max(0, c), x1 = Math.min(W, c + H);
    let x = x0 + rand() * 3 * K;
    while (x < x1) {
      const dn = density(x, x - c);
      if (dn > 0.97) {
        const dash = 30 * K;
        const end = Math.min(x1, x + dash);
        d += `M${r(x)} ${r(x - c)}L${r(end)} ${r(end - c)}`;
        x = end;
        continue;
      }
      const dash = (2 + dn * (6 + rand() * 16)) * K;
      const space = (1 + (1 - dn) * (3 + rand() * 22)) * K;
      if (rand() < 0.25 + dn) {
        const end = Math.min(x1, x + dash);
        if (end - x > 1) d += `M${r(x)} ${r(x - c)}L${r(end)} ${r(end - c)}`;
        x = end;
      }
      x += space;
    }
  }
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${W}' height='${H}' viewBox='0 0 ${W} ${H}'>` +
    `<path d='${d}' stroke='black' stroke-width='${w}' stroke-linecap='round' fill='none'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

// The two pieces in use. Right: 200 px, solid at the right edge. Left: smaller (asked by the user), from the left edge,
// behind the avatar, ending in a curve where the name starts.
export const RIGHT = hatchSvg({ side: 'right', seed: 3, W: 200, H: 72, gap: 6, w: 1.1 });
export const LEFT = hatchSvg({ seed: 11, W: 120, H: 72, gap: 6, w: 1.1, cloud: 0.32,
  shape: (x, y) => (145 - Math.hypot(x + 30, (y - 36) * 1.6)) / 70 });

// Run by itself (not imported): print the two lines for styles.css.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(`  -webkit-mask-image: ${RIGHT}, ${LEFT};\n  mask-image: ${RIGHT}, ${LEFT};`);
}
