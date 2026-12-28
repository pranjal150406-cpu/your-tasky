// How Tasky gets from one button to the next (components/Tour.tsx): in small hops, like a ball with legs. The browser
// moves him by itself (Web Animations on transform and opacity), so it stays smooth on a slow phone too.

/** Where he stands: the middle of his feet, and how big he is. */
export interface Stand {
  x: number;
  y: number;
  size: number;
}

/** The boxes he's in, from the outside in: along the ground, up and down, and squashed and stretched. */
export interface TaskyParts {
  walk: HTMLElement;
  jump: HTMLElement;
  body: HTMLElement;
  shade: HTMLElement;
  /** The dots he leaves behind (computers only: on phones the ways are short). */
  trail: HTMLElement | null;
}

/** Bending his knees first. */
const CROUCH = 110;
const SETTLE = 300;
const UP = 'cubic-bezier(0.25, 0.6, 0.45, 1)';
const DOWN = 'cubic-bezier(0.55, 0, 0.75, 0.4)';

/** Puts him there (`size`: the size he's drawn in; smaller or bigger ones are scaled). */
const standing = (s: Stand, size: number) => `translate(${(s.x - size / 2).toFixed(2)}px, ${(s.y - size).toFixed(2)}px) scale(${(s.size / size).toFixed(4)})`;

export function putTasky({ walk }: TaskyParts, at: Stand): void {
  walk.style.width = walk.style.height = `${at.size}px`;
  walk.style.transform = standing(at, at.size);
}

/** Where he is on the screen right now, also in the middle of a hop. */
export function whereTasky({ walk, jump }: TaskyParts): Stand {
  const box = jump.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.bottom, size: walk.getBoundingClientRect().width };
}

/**
 * Hops from one place to the other: one hop, two or three, however far it is. `landing` settles as he touches the ground
 * for the last time; after it he only sways a little. Stopped (`stop`), he's at the end at once.
 */
export function hop(parts: TaskyParts, from: Stand, to: Stand): { landing: Promise<void>; ms: number; stop: () => void } {
  const { walk, jump, body, shade, trail } = parts;
  const far = Math.hypot(to.x - from.x, to.y - from.y);
  const hops = far < 240 ? 1 : far < 620 ? 2 : 3;
  const each = 270 + Math.min(110, (far / hops) * 0.3);
  const ms = CROUCH + hops * each;
  /** A moment (0 to `hops`, counted in hops) as a part of the whole time. */
  const at = (t: number) => (CROUCH + t * each) / ms;
  const along = (t: number): Stand => ({
    x: from.x + ((to.x - from.x) * t) / hops,
    y: from.y + ((to.y - from.y) * t) / hops,
    size: from.size + ((to.size - from.size) * t) / hops,
  });
  const lean = Math.sign(to.x - from.x) * (Math.abs(to.x - from.x) > 40 ? 8 : 0);

  const steps: Keyframe[] = [{ transform: standing(from, to.size), offset: 0 }];
  const arcs: Keyframe[] = [{ transform: 'none', offset: 0 }];
  const shapes: Keyframe[] = [{ transform: 'none', offset: 0, easing: 'ease-out' }];
  const shades: Keyframe[] = [{ transform: 'none', opacity: 1, offset: 0 }];
  const heights: number[] = [];
  for (let i = 0; i < hops; i++) {
    const [a, b] = [along(i), along(i + 1)];
    // As high as the way is long, but not out of the window: he stays in sight under its top.
    const room = Math.min(a.y - a.size, b.y - b.size);
    const height = Math.max(16, Math.min(96, (far / hops) * 0.36, room + 10));
    heights.push(height);
    steps.push({ transform: standing(a, to.size), offset: at(i) });
    arcs.push({ transform: 'none', offset: at(i), easing: UP }, { transform: `translateY(${-height}px)`, offset: at(i + 0.5), easing: DOWN });
    shapes.push(
      { transform: 'scale(1.14, 0.84)', offset: at(i), easing: 'ease-out' },
      { transform: `scale(0.93, 1.09) rotate(${lean}deg)`, offset: at(i + 0.22), easing: 'ease-in-out' },
      { transform: `rotate(${lean / 2}deg)`, offset: at(i + 0.55), easing: 'ease-in' },
      { transform: `scale(0.95, 1.07) rotate(${-lean / 3}deg)`, offset: at(i + 0.88), easing: 'ease-in' },
    );
    shades.push({ transform: 'none', opacity: 1, offset: at(i), easing: UP }, { transform: 'scale(0.55)', opacity: 0.4, offset: at(i + 0.5), easing: DOWN });
  }
  steps.push({ transform: standing(to, to.size), offset: 1 });
  arcs.push({ transform: 'none', offset: 1 });
  shades.push({ transform: 'none', opacity: 1, offset: 1 });
  // He lands, and sways: this one goes on a little longer than the way.
  const total = ms + SETTLE;
  const swaying: Keyframe[] = [
    ...shapes.map((k) => ({ ...k, offset: ((k.offset as number) * ms) / total })),
    { transform: 'scale(1.15, 0.82)', offset: ms / total, easing: 'ease-out' },
    { transform: 'scale(0.96, 1.05)', offset: (ms + SETTLE * 0.42) / total, easing: 'ease-in-out' },
    { transform: 'scale(1.02, 0.985)', offset: (ms + SETTLE * 0.75) / total, easing: 'ease-in-out' },
    { transform: 'none', offset: 1 },
  ];

  // What stays when the movement is over, or is stopped: standing there.
  putTasky(parts, to);
  const moves = [
    walk.animate(steps, { duration: ms }),
    jump.animate(arcs, { duration: ms }),
    body.animate(swaying, { duration: total }),
    shade.animate(shades, { duration: ms }),
  ];
  const dots = trail ? leaveDots(trail, along, heights, each, to.size) : null;
  return {
    landing: moves[0].finished.then(
      () => undefined,
      () => undefined,
    ),
    ms,
    stop: () => {
      moves.forEach((m) => m.cancel());
      dots?.remove();
    },
  };
}

/** A dotted line along the way: each dot comes as he passes, and once he's there they go, the first ones first. */
function leaveDots(trail: HTMLElement, along: (t: number) => Stand, heights: number[], each: number, size: number): HTMLElement {
  const line = document.createElement('div');
  trail.append(line);
  const place = (t: number) => {
    const s = along(t);
    const [i, part] = [Math.min(Math.floor(t), heights.length - 1), t - Math.min(Math.floor(t), heights.length - 1)];
    return { x: s.x, y: s.y - s.size * 0.5 - 4 * part * (1 - part) * heights[i] };
  };
  const whole = CROUCH + heights.length * each;
  const last = along(heights.length);
  let before = place(0);
  let gone = 0;
  const ends: Promise<unknown>[] = [];
  for (let t = 0; t <= heights.length; t += 0.01) {
    const p = place(t);
    if (Math.hypot(p.x - before.x, p.y - before.y) < 15) continue;
    before = p;
    if (Math.hypot(p.x - last.x, p.y - (last.y - size / 2)) < size * 0.5) break; // (behind him)
    const dot = document.createElement('i');
    dot.style.left = `${p.x}px`;
    dot.style.top = `${p.y}px`;
    line.append(dot);
    const start = CROUCH + t * each + 40;
    const end = whole + 260 + gone++ * 14;
    const life = end + 260 - start;
    ends.push(
      dot.animate(
        [
          { opacity: 0, transform: 'scale(0.2)' },
          { opacity: 0.95, transform: 'none', offset: 110 / life },
          { opacity: 0.95, transform: 'none', offset: (end - start) / life },
          { opacity: 0, transform: 'scale(0.4)' },
        ],
        { duration: life, delay: start, fill: 'both' },
      ).finished,
    );
  }
  void Promise.allSettled(ends).then(() => line.remove());
  return line;
}
