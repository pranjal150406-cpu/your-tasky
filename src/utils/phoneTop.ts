// On a phone, the top of a page turns into a small bar while you scroll down, and back again (components/PhoneBar.tsx).
// Today, Upcoming, Overdue and Completed as a list have a coloured top (DayTop.tsx): it shrinks until only the bar is
// left of it, with its picture and its name. On every other page the heading shrinks, and a coloured bar comes behind it.
//
// What stays at the top does that by itself (`position: sticky` in styles.css). The rest is worked out here in advance:
// where everything stands is measured once, and from that comes how each part looks at every place of the page (`at`). The
// browser plays that along with your finger (a ScrollTimeline), also while the page is busy, so nothing lags or shakes.
// Browsers that don't have that yet get the same with every scroll event.

/** How high the bar is (--bar-h in styles.css), and where its words begin: after the menu button. */
const BAR = 56;
const AFTER_MENU = 58;
/** The page's name, the line under it, and the picture (or Today's ring) in the bar. */
const NAME_PX = 17;
const LINE_PX = 12;
const PICTURE_PX = 34;
const RING_PX = 32;
/** The light/dark button and its room, at the right end. */
const RIGHT_END = 60;
/** This many looks between the top and the bar; between two of them it goes straight. */
const LOOKS = 28;
/** Going back up, each state of the bar ends this much later than it began (a finger that trembles doesn't switch it). */
const LATER = 4;

/** How a part looks: moved, smaller, only wider (the coloured top grows to the screen's edges), paler, its end cut off. */
interface Look {
  x?: number;
  y?: number;
  scale?: number;
  wide?: number;
  opacity?: number;
  less?: number;
}
/** One part of the top, and how it looks once the page is scrolled by `y`, from here to there. */
interface Part {
  el: HTMLElement;
  pseudo?: '::before' | '::after';
  from: number;
  to: number;
  at: (y: number) => Look;
}
/**
 * The bar's states, and from where on each is there (data-bar on .app-shell has all that are, for styles.css).
 * near: it has come up to the menu button, and what's beside that button goes. over: its colour is behind the button.
 * edge: it has reached the screen's edge. small: what isn't in it is gone.
 */
type States = Record<'near' | 'over' | 'edge' | 'small', number>;
interface Plan {
  parts: Part[];
  states: States;
  /** Everything that was measured: while it's the same, nothing has to be made again. */
  key: string;
}

const cut = (x: number) => Math.min(1, Math.max(0, x));
const soft = (k: number) => k * k * (3 - 2 * k);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** Goes along with the page until it's at its place in the bar, and stays there. (It slows down over the last 14 px.) */
const stopAt = (along: number, place: number) => {
  const d = along - place;
  return place + (d > 14 ? d : d < -14 ? 0 : (d + 14) ** 2 / 56);
};
const quarter = (px: number) => Math.round(px * 4) / 4;
const px = (el: Element, what: 'fontSize' | 'width' | 'paddingTop' | 'paddingRight' | 'marginBottom' | 'lineHeight') => parseFloat(getComputedStyle(el)[what]);

/**
 * Where the page's name and the line under it stand in the bar. A line that doesn't fit isn't there, and of a team's
 * name that's very long only the first two lines are (`less`: how much of it isn't).
 */
function wordsInBar(name: HTMLElement, line: HTMLElement | null) {
  const scale = NAME_PX / px(name, 'fontSize');
  const lineScale = line ? LINE_PX / px(line, 'fontSize') : 1;
  const over = name.offsetHeight - 2 * px(name, 'lineHeight');
  const less = over > 2 ? over : 0;
  const nameH = (name.offsetHeight - less) * scale;
  const lineH = line ? line.offsetHeight * lineScale : 0;
  const oneLine = line !== null && line.offsetHeight < px(line, 'fontSize') * 2.4;
  const withLine = oneLine && nameH + lineH <= BAR - 6;
  const top = (BAR - nameH - (withLine ? lineH : 0)) / 2;
  return { scale, lineScale, withLine, top, lineTop: top + nameH, less };
}

/** The coloured top. `y0`: where it begins on the page; `edge`: where the bar begins on the screen. */
function colouredTop(card: HTMLElement, bar: HTMLElement, y0: number, edge: number): Plan | null {
  const find = (q: string) => card.querySelector<HTMLElement>(q);
  const [pic, name, line, more, side, ring] = ['.day-pic', 'h1', '.day-words p:not(.day-more)', '.day-more', '.day-week, .day-oldest', '.day-ring'].map(find);
  if (!pic || !name) return null;
  const h = card.offsetHeight;
  const aside = parseFloat(getComputedStyle(card.closest('.main')!).translate) || 0; // (a finger is pushing the page: usePageSwipe)
  const left = quarter(card.getBoundingClientRect().left - aside);
  const width = document.documentElement.clientWidth;

  const from = y0 - edge - BAR; // its upper edge is at the bar's lower edge …
  const to = from + h; // … and here only its last 56 px are left: it stays there
  /** Its upper edge, seen from the bar's. */
  const top = (y: number) => Math.max(y0 - y - edge, BAR - h);
  const k = (y: number) => soft(cut((y - from) / (h * 0.8)));

  // The picture goes to the right of the menu button first, before it comes up to it. The words stay beside it.
  const picLeft = left + pic.offsetLeft;
  const picMid = pic.offsetTop + pic.offsetHeight / 2;
  const size = (y: number) => mix(pic.offsetWidth, PICTURE_PX, k(y));
  const picAt = (y: number) => mix(picLeft, AFTER_MENU, soft(cut((y - from) / (h * 0.24))));
  const wordsLeft = left + name.offsetLeft;
  const gap = wordsLeft - picLeft - pic.offsetWidth;
  const wordsAt = (y: number) => picAt(y) + size(y) + mix(gap, 10, k(y));
  const small = wordsInBar(name, line);
  const word = (el: HTMLElement, place: number, scale: number, opacity?: (y: number) => number): Part => ({
    el,
    from,
    to,
    at: (y) => ({
      x: wordsAt(y) - wordsLeft,
      y: stopAt(top(y) + el.offsetTop, place) - top(y) - el.offsetTop,
      scale: mix(1, scale, k(y)),
      opacity: opacity?.(y),
    }),
  });
  /** For what isn't in the bar: it goes while it comes up to the name. */
  const goes = (y: number) => cut((top(y) + 6) / 28);

  const parts: Part[] = [
    {
      el: pic,
      from,
      to,
      at: (y) => ({
        x: picAt(y) + size(y) / 2 - picLeft - pic.offsetWidth / 2,
        y: stopAt(top(y) + picMid, BAR / 2) - top(y) - picMid,
        scale: size(y) / pic.offsetWidth,
      }),
    },
    word(name, small.top, small.scale),
  ];
  if (line) parts.push(word(line, small.lineTop, small.lineScale, small.withLine ? undefined : goes));
  if (more) parts.push(word(more, small.lineTop + 5, small.lineScale, goes));
  // The seven days (or how late the oldest one is, where there's room for that) are gone when they come to the bar.
  const sideGone = side?.offsetHeight ? y0 - edge - 44 + side.offsetTop : Infinity;
  if (side) parts.push({ el: side, from, to, at: (y) => ({ opacity: cut((sideGone - y) / 30) }) });
  if (ring) {
    // Today's ring stays too, without its words.
    const w = px(ring, 'width');
    const midX = left + card.clientWidth - px(card, 'paddingRight') - w / 2;
    parts.push({
      el: ring,
      from,
      to,
      at: (y) => ({
        x: mix(0, width - RIGHT_END - RING_PX / 2 - midX, k(y)),
        y: stopAt(top(y) + h / 2, BAR / 2) - top(y) - h / 2,
        scale: mix(1, RING_PX / w, k(y)),
      }),
    });
    ring.querySelectorAll<HTMLElement>('text').forEach((el) => parts.push({ el, from, to, at: (y) => ({ opacity: 1 - cut((k(y) - 0.15) / 0.4) }) }));
  }
  // It grows to the screen's edges, and at last its upper end takes the colour of the phone's own strip over it.
  const wide = (y: number) => mix(1, width / card.offsetWidth, soft(cut((y - from) / BAR)));
  parts.push({ el: card, pseudo: '::before', from, to, at: (y) => ({ wide: wide(y) }) });
  parts.push({ el: card, pseudo: '::after', from, to, at: (y) => ({ wide: wide(y), opacity: soft(cut((k(y) - 0.7) / 0.3)) }) });
  // Until it's there, the bar's pale back is behind the menu button.
  parts.push({ el: bar, from: 0, to: y0 - edge + 8, at: (y) => ({ opacity: y > y0 - edge ? 0 : cut(y / 12) }) });

  card.style.setProperty('--top-h', `${h}px`);
  return {
    parts,
    states: { near: from, over: y0 - edge - BAR / 2, edge: y0 - edge, small: Math.min(sideGone, to - LATER) },
    key: [h, left, width, y0, edge, ...parts.flatMap(({ el }) => [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight])].join(),
  };
}

/** Every other page: the heading shrinks and goes up a little, until it's at its place in the bar. */
function heading(header: HTMLElement, y0: number, edge: number): Plan | null {
  const name = header.querySelector<HTMLElement>('h1');
  const line = header.querySelector<HTMLElement>('.page-heading .muted');
  if (!name) return null;
  const small = wordsInBar(name, line);
  const lift = name.offsetTop - small.top; // the header stays where it is once this much of it is over the bar's edge
  const to = y0 - edge + lift;
  const k = (y: number) => soft(cut((y - 4) / (to + 10)));
  const parts: Part[] = [{ el: name, from: 0, to: to + 16, at: (y) => ({ scale: mix(1, small.scale, k(y)), less: small.less ? small.less * cut(k(y) * 1.4) : undefined }) }];
  if (line) {
    const up = small.lineTop + lift - line.offsetTop;
    parts.push({
      el: line,
      from: 0,
      to: to + 16,
      at: (y) => ({ y: mix(0, up, k(y)), scale: mix(1, small.lineScale, k(y)), opacity: small.withLine ? undefined : 1 - cut(k(y) * 1.6) }),
    });
  }

  header.style.setProperty('--lift', `${lift}px`);
  const there = to + 2;
  return {
    parts,
    states: { near: 8, over: there, edge: there, small: there },
    key: ['', lift, y0, edge, ...parts.flatMap(({ el }) => [el.offsetTop, el.offsetHeight, px(el, 'fontSize')])].join(),
  };
}

/** The looks as the browser wants them. */
function frames({ from, to, at }: Part): Keyframe[] {
  return Array.from({ length: LOOKS + 1 }, (_, i) => {
    const { x, y, scale, wide, opacity, less } = at(mix(from, to, i / LOOKS));
    return {
      offset: i / LOOKS,
      ...(x === undefined && y === undefined ? {} : { translate: `${x ?? 0}px ${y ?? 0}px` }),
      ...(scale === undefined ? {} : { scale: `${scale}` }),
      ...(wide === undefined ? {} : { scale: `${wide} 1` }),
      ...(opacity === undefined ? {} : { opacity }),
      ...(less === undefined ? {} : { clipPath: `inset(-2px -2px ${less}px)` }),
    };
  });
}

/** "rgb(100, 87, 240)" or "color(srgb 0.39 0.34 0.94)" as #6457f0: what every phone knows. */
function hex(colour: string): string | null {
  const parts = colour.match(/\d*\.?\d+(e-\d+)?/g)?.slice(0, 3).map(Number);
  if (!/^(rgb|color\(srgb )/.test(colour) || parts?.length !== 3) return null;
  const by = colour.startsWith('rgb') ? 1 : 255;
  return `#${parts.map((p) => Math.round(Math.min(255, p * by)).toString(16).padStart(2, '0')).join('')}`;
}

/** The phone's own strip over the app (the time, the battery) gets the colour of what's under it: --strip in styles.css. */
function colourStrip(shell: HTMLElement): void {
  const colour = hex(getComputedStyle(shell).getPropertyValue('--strip').trim());
  if (!colour) return;
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.append(meta);
  }
  if (meta.content !== colour) meta.content = colour;
}

type Timeline = new (o: { source: Element }) => AnimationTimeline;

/**
 * Lets the top of the page in `shell` turn into the bar while it scrolls. `measure`: look again where everything stands
 * (after the page has changed).
 */
export function followTop(shell: HTMLElement): { measure: () => void; stop: () => void } {
  // (Only where it can be told from where to where, too: without that, everything would go on until the page's end.)
  const Scroll = 'rangeStart' in Animation.prototype ? (window as { ScrollTimeline?: Timeline }).ScrollTimeline : undefined;
  const timeline = Scroll ? new Scroll({ source: document.documentElement }) : null;
  let plan: Plan | null = null;
  let playing: { a: Animation; part: Part }[] = [];

  const follow = () => {
    if (!plan) return;
    const { states } = plan;
    const y = window.scrollY;
    const was = shell.dataset.bar ?? '';
    const now = (Object.keys(states) as (keyof States)[]).filter((s) => y >= states[s] - (was.includes(s) ? LATER : 0)).join(' ');
    if (now !== was) {
      shell.dataset.bar = now;
      colourStrip(shell);
    }
    if (!timeline) for (const { a, part } of playing) a.currentTime = cut((y - part.from) / (part.to - part.from)) * 1000;
  };

  const measure = () => {
    colourStrip(shell);
    const main = shell.querySelector<HTMLElement>('.main');
    const header = main?.querySelector<HTMLElement>('.page-header');
    const bar = main?.querySelector<HTMLElement>('.phone-bar');
    if (!main || !header || !bar) return;
    const edge = shell.querySelector<HTMLElement>('.offline-bar')?.offsetHeight ?? 0;
    const card = main.querySelector<HTMLElement>('.day-top');
    const next = card?.nextElementSibling;
    const placeOf = (el: Element) => el.getBoundingClientRect().top + window.scrollY;
    // (Where the card itself is says nothing once it stays at the top: so it's what comes after it that is asked.)
    const made =
      card && next
        ? colouredTop(card, bar, quarter(placeOf(next) - px(card, 'marginBottom') - card.offsetHeight), edge)
        : heading(header, quarter(placeOf(main) + px(main, 'paddingTop')), edge);
    if (!made || (plan?.key === made.key && plan.parts.every((p, i) => p.el === made.parts[i].el))) return;
    plan = made;
    playing.forEach(({ a }) => a.cancel());
    playing = made.parts.map((part) => {
      const how = timeline ? { timeline, rangeStart: `${part.from}px`, rangeEnd: `${part.to}px` } : { duration: 1000 };
      const a = part.el.animate(frames(part), { ...how, fill: 'both', pseudoElement: part.pseudo } as KeyframeAnimationOptions);
      if (!timeline) a.pause();
      return { a, part };
    });
    follow();
  };

  /** The bar about the internet has come or gone: the page has moved down or up for it (.main in styles.css). */
  const settled = (e: TransitionEvent) => {
    if (e.propertyName === 'margin-top') measure();
  };

  window.addEventListener('scroll', follow, { passive: true });
  // The phone turned on its side, or a longer page: things may stand elsewhere.
  const sizes = new ResizeObserver(measure);
  sizes.observe(shell);
  shell.addEventListener('transitionend', settled);
  const colours = new MutationObserver(() => colourStrip(shell));
  colours.observe(document.documentElement, { attributeFilter: ['data-theme', 'data-mode'] });
  return {
    measure,
    stop: () => {
      window.removeEventListener('scroll', follow);
      sizes.disconnect();
      shell.removeEventListener('transitionend', settled);
      colours.disconnect();
      playing.forEach(({ a }) => a.cancel());
      delete shell.dataset.bar;
      document.querySelector('meta[name="theme-color"]')?.remove();
    },
  };
}
