// Where everything stands during the tour (components/Tour.tsx): Tasky, his speech bubble, and which way he points.
// Only numbers go in and out, so a test can try it on every window, from the smallest phone to the widest screen.

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type Side = 'above' | 'below' | 'left' | 'right';

export interface Spot {
  /** Tasky's drawing: a square. */
  tasky: Box;
  bubble: Box;
  /** The side of the bubble its tail is on (towards Tasky), and how far along that side (px). */
  tail: { side: Side; at: number };
  /** The way from Tasky to the button, in degrees: 0 is right, 90 down, 180 left, -90 up. */
  towards: number;
}

/** What stays free at the window's edges, between the light and Tasky, and between him and the bubble (for its tail). */
const EDGE = 8;
const GAP = 5;
const TAIL = 13;
/** Tasky is as big as fits (on phones from 104). */
const SIZES = [128, 104, 88, 72, 60];

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(v, Math.max(low, high)));
const touch = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (a: Box, b: Box) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w + 0.01 && a.y + a.h <= b.y + b.h + 0.01;

/**
 * `light`: the lit box around the button. `win`: the part of the window that can be used. `bubble`: how big the bubble is.
 * `first`: where Tasky stands if it fits there; on the right, he stands past `past` (the menu's edge). Nothing is on top
 * of anything else: he takes the biggest size for which that works, on the first side where it does.
 */
export function placeTour(light: Box, win: Box, bubble: { w: number; h: number }, { phone = false, first = 'below' as Side, past = 0 } = {}): Spot {
  const room: Box = { x: win.x + EDGE, y: win.y + EDGE, w: win.w - 2 * EDGE, h: win.h - 2 * EDGE };
  const cx = light.x + light.w / 2;
  const cy = light.y + light.h / 2;
  const sides = [first, ...(['below', 'above', 'right', 'left'] as const).filter((s) => s !== first)];

  for (const size of SIZES) {
    if (phone && size > 104) continue;
    // A little left of the button's middle: the hand he points with is on his right.
    const x = clamp(cx - size * 0.62, room.x, room.x + room.w - size);
    const y = clamp(cy - size / 2, room.y, room.y + room.h - size);
    for (const side of sides) {
      const tasky: Box = {
        x: side === 'right' ? Math.max(light.x + light.w, past) + GAP : side === 'left' ? light.x - GAP - size : x,
        y: side === 'below' ? light.y + light.h + GAP : side === 'above' ? light.y - GAP - size : y,
        w: size,
        h: size,
      };
      if (!inside(tasky, room)) continue;
      for (const where of bubbleSides(side, tasky, room)) {
        const said = beside(where, tasky, bubble, room);
        if (inside(said, room) && !touch(said, light) && !touch(said, tasky)) return spot(tasky, said, where, light);
      }
    }
  }

  // Nothing fits (a tiny window): the bubble at the end of the window that's further from the button, with a small Tasky
  // on its edge.
  const low = cy < room.y + room.h / 2;
  const said: Box = { x: clamp(cx - bubble.w / 2, room.x, room.x + room.w - bubble.w), y: low ? room.y + room.h - bubble.h : room.y, ...bubble };
  const tasky: Box = { x: said.x + 6, y: low ? said.y - TAIL - 52 : said.y + bubble.h + TAIL, w: 52, h: 52 };
  return spot(tasky, said, low ? 'below' : 'above', light);
}

/** Where the bubble can be, seen from Tasky, best first: next to him where there's more room, or further from the button. */
function bubbleSides(side: Side, tasky: Box, room: Box): Side[] {
  if (side === 'left' || side === 'right') return [side, 'below', 'above'];
  const more = tasky.x - room.x > room.x + room.w - tasky.x - tasky.w ? 'left' : 'right';
  return [more, more === 'left' ? 'right' : 'left', side];
}

function beside(where: Side, tasky: Box, { w, h }: { w: number; h: number }, room: Box): Box {
  if (where === 'left' || where === 'right') {
    const y = clamp(tasky.y + tasky.h * 0.24, room.y, room.y + room.h - h);
    return { x: where === 'left' ? tasky.x - TAIL - w : tasky.x + tasky.w + TAIL, y, w, h };
  }
  const x = clamp(tasky.x + tasky.w / 2 - w / 2, room.x, room.x + room.w - w);
  return { x, y: where === 'above' ? tasky.y - TAIL + 6 - h : tasky.y + tasky.h + TAIL - 4, w, h };
}

const OTHER: Record<Side, Side> = { above: 'below', below: 'above', left: 'right', right: 'left' };

function spot(tasky: Box, bubble: Box, where: Side, light: Box): Spot {
  const sideways = where === 'left' || where === 'right';
  // From his mouth, or from under his feet.
  const at = sideways ? clamp(tasky.y + tasky.h * 0.6 - bubble.y, 24, bubble.h - 24) : clamp(tasky.x + tasky.w / 2 - bubble.x, 28, bubble.w - 28);
  const body = { x: tasky.x + tasky.w / 2, y: tasky.y + tasky.h * 0.48 };
  const near = { x: clamp(body.x, light.x, light.x + light.w), y: clamp(body.y, light.y, light.y + light.h) };
  return { tasky, bubble, tail: { side: OTHER[where], at }, towards: (Math.atan2(near.y - body.y, near.x - body.x) * 180) / Math.PI };
}
