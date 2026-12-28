import { ArrowRight, Check } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useScrollLock } from '../hooks/useScrollLock';
import type { TourRun } from '../hooks/useTour';
import { confetti } from '../utils/confetti';
import { reducedMotion } from '../utils/motion';
import { hop, putTasky, whereTasky, type Stand, type TaskyParts } from '../utils/taskyHop';
import { shownOn, type TourNote } from '../utils/tourNotes';
import { placeTour, type Box, type Side, type Spot } from '../utils/tourPlace';
import Tasky from './Tasky';

interface Props {
  run: TourRun;
  /** The phone's page: the menu slides in from the left. */
  phone: boolean;
  /** A window is open over the page (New task, from the lit button): Tasky waits until it's closed. */
  waiting: boolean;
  /** Phones: opens or closes the menu. */
  onMenu: (open: boolean) => void;
  /** He's at this note. */
  onShown: (note: TourNote) => void;
  onLeave: (how: 'done' | 'ended') => void;
  /** The lit button itself was pressed: what it does. (The tour goes on after it.) */
  onPress: (press: NonNullable<TourNote['press']>) => void;
  /** He's home: the tour can go. */
  onGone: () => void;
}

/** The light on a button: its box in the window, and how round it is. */
interface Light {
  box: Box;
  round: number;
  win: Box;
}
/** The haze over the page, with a hole where the light is. (null: no light, as the phone's menu slides in or out.) */
interface Haze {
  n: number;
  light: Light | null;
}
/** The room between a button and the edge of its light. */
const PAD = 6;
/** How long the bubble takes to close (.closing in styles.css). */
const CLOSE_MS = 110;
/** He opens his eyes before his first hop, and waves before he goes home. */
const WAKE_MS = 420;
const WAVE_MS = 800;
/** In his drawing, the square is 70 of 96 wide, and 15 of 96 are under it (his legs). */
const SQUARE = 70 / 96;
const LEGS = 15 / 96;

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const standOf = (b: Box): Stand => ({ x: b.x + b.w / 2, y: b.y + b.h, size: b.w });
/** With his square around this point, `wide` px wide. */
const standAround = (x: number, y: number, wide: number): Stand => ({ x, y: y + (wide / SQUARE) * (SQUARE / 2 + LEGS), size: wide / SQUARE });
/** With his square exactly on this logo or button: where he comes out, and goes in again. null: it isn't in the window. */
function standOn(on: string): Stand | null {
  const r = shownOn(on)?.getBoundingClientRect();
  if (!r || r.right < 8 || r.bottom < 8 || r.left > window.innerWidth - 8 || r.top > window.innerHeight - 8) return null;
  return standAround(r.left + r.width / 2, r.top + r.height / 2, Math.min(r.width, r.height));
}

/**
 * The button, once it's in the window and stands still: the menu slides in for it (phones), and the page scrolls to it.
 * null: it isn't there.
 */
function whenStill(on: string, win: Box, live: () => boolean): Promise<HTMLElement | null> {
  return new Promise((done) => {
    const began = performance.now();
    let before = '';
    let still = 0;
    let scrolled = false;
    const look = () => {
      const el = live() ? shownOn(on) : null;
      const late = performance.now() - began > 1600;
      if (!el) return !live() || late ? done(null) : requestAnimationFrame(look);
      const r = el.getBoundingClientRect();
      const across = r.left > -1 && r.right < win.w + 1;
      const down = r.top > -1 && r.bottom < win.h + 1;
      if (across && !down && !scrolled) {
        scrolled = true;
        el.scrollIntoView({ block: el.closest('.sidebar') ? 'nearest' : 'center', behavior: reducedMotion() ? 'auto' : 'smooth' });
      }
      const now = `${r.left} ${r.top} ${r.width} ${r.height}`;
      still = now === before ? still + 1 : 0;
      before = now;
      // (Late: a window too small for all of it.)
      if (across && still >= 3 && (down || late)) return done(el);
      if (late) return done(null);
      requestAnimationFrame(look);
    };
    look();
  });
}

function lightOn(el: HTMLElement, win: Box): Light {
  const r = el.getBoundingClientRect();
  const box = { x: r.left - PAD, y: r.top - PAD, w: r.width + 2 * PAD, h: r.height + 2 * PAD };
  const corner = getComputedStyle(el).borderTopLeftRadius;
  const round = corner.endsWith('%') ? Infinity : (parseFloat(corner) || 8) + PAD;
  return { box, round: Math.min(round, box.w / 2, box.h / 2), win };
}

/** The whole window, with a hole for the button. */
function withHole({ box: { x, y, w, h }, round: r, win }: Light): string {
  const n = (v: number) => v.toFixed(1);
  const corner = (cx: number, cy: number) => `A${n(r)} ${n(r)} 0 0 1 ${n(cx)} ${n(cy)}`;
  const button = `M${n(x + r)} ${n(y)}H${n(x + w - r)}${corner(x + w, y + r)}V${n(y + h - r)}${corner(x + w - r, y + h)}H${n(x + r)}${corner(x, y + h - r)}V${n(y + r)}${corner(x + r, y)}Z`;
  return `path(evenodd, "M0 0H${n(win.w)}V${n(win.h)}H0Z${button}")`;
}

/** What he says: the words in **stars** are bold. */
const words = (text: string) => text.split('**').map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));

/**
 * The tour for new people (asked by the user 27 Dec 2026, picked from pictures the day after: "Tasky guides you"). The
 * app's logo comes alive, hops from button to button and says in a speech bubble what each one does. The page lies under
 * a haze in the mode's colours, with a hole for the button he's at. Every note has "End tour"; Esc and Back end it too.
 * At the end he goes into the button that calls him again ("Take the tour again"), or back into the logo.
 *
 * When it comes is decided in hooks/useTour.ts; the notes are in utils/tourNotes.ts, where everything stands in
 * utils/tourPlace.ts, and how he moves in utils/taskyHop.ts. With less motion set on the device, he's just there.
 */
export default function Tour({ run, phone, waiting, onMenu, onShown, onLeave, onPress, onGone }: Props) {
  /** Which note he's at. */
  const [at, setAt] = useState(0);
  const step = (by: 1 | -1) => setAt((n) => Math.max(0, Math.min(n + by, run.notes.length - 1)));
  const note = run.notes[at];
  const last = at === run.notes.length - 1;
  const layer = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const walk = useRef<HTMLDivElement>(null);
  const jump = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const shade = useRef<HTMLSpanElement>(null);
  const trail = useRef<HTMLDivElement>(null);
  const parts = (): TaskyParts => ({ walk: walk.current!, jump: jump.current!, body: body.current!, shade: shade.current!, trail: phone ? null : trail.current });

  const [spot, setSpot] = useState<Spot | null>(null);
  // The note he has come to: his bubble is only there then.
  const [cameTo, setCameTo] = useState(-1);
  const [closing, setClosing] = useState(false);
  // The haze that's there, and the one before it, which goes.
  const [hazes, setHazes] = useState<Haze[]>([]);
  const change = (light: Light | null) => setHazes((all) => [...all.slice(-1), { n: (all.at(-1)?.n ?? 0) + 1, light }]);
  /** Where everything was when his place was found (`placeOf`): if that changes, he needs another one. */
  const placed = useRef('');
  /** Where he was, if he was stopped in the middle of a hop. */
  const stopped = useRef<Stand | null>(null);
  const awake = useRef(false);

  /** The page is his: it can't be used, and it doesn't scroll. */
  const holds = !waiting && !run.leaving;
  const here = holds && cameTo === at;
  useScrollLock(holds);
  // (In a layout effect: a window that opens from the lit button takes the keyboard's focus as it opens, and it couldn't
  // while the page is inert.)
  useLayoutEffect(() => {
    if (!holds) return;
    const root = document.getElementById('root')!;
    const before = document.activeElement as HTMLElement | null;
    root.inert = true;
    return () => {
      root.inert = false;
      if (before?.isConnected && (document.activeElement ?? document.body) === document.body) before.focus({ preventScroll: true });
    };
  }, [holds]);

  // A window came over it: when he's back, he goes on to the next button, and this one's light is off.
  useEffect(() => {
    if (waiting) setHazes([]);
  }, [waiting]);

  // He begins in the logo's place, or in the button that was pressed for him.
  useLayoutEffect(() => {
    const start = run.from ? standAround(run.from.x, run.from.y, 22) : (standOn('.sidebar .logo-mark') ?? standOn('.menu-btn'));
    putTasky(parts(), start ?? standAround(window.innerWidth / 2, 60, 28));
  }, []);

  /** The window, and the part of it that nothing covers (a phone's notch or bar: .tour has those as its padding). */
  const sizes = () => {
    const { offsetWidth: w, offsetHeight: h } = layer.current!;
    const pad = getComputedStyle(layer.current!);
    const [top, right, bottom, left] = [pad.paddingTop, pad.paddingRight, pad.paddingBottom, pad.paddingLeft].map(parseFloat);
    return { win: { x: 0, y: 0, w, h }, room: { x: left, y: top, w: w - left - right, h: h - top - bottom } };
  };
  const placeOf = (el: HTMLElement) => {
    const { left, top, width, height } = el.getBoundingClientRect();
    const [win, says] = [layer.current!, bubble.current!];
    return [left, top, width, height, win.offsetWidth, win.offsetHeight, says.offsetWidth, says.offsetHeight].join();
  };
  const spotFor = (light: Light) => {
    const menu = note.inMenu && !phone ? document.querySelector('.sidebar')!.getBoundingClientRect().right : 0;
    const size = { w: bubble.current!.offsetWidth, h: bubble.current!.offsetHeight };
    return placeTour(light.box, sizes().room, size, { phone, first: menu ? 'right' : 'below', past: menu });
  };

  // To the note: the menu opens for it (phones), the page scrolls to it, and Tasky hops there.
  useEffect(() => {
    if (!holds) return;
    let live = true;
    let stop: (() => void) | undefined;
    const go = async () => {
      if (phone && Boolean(note.inMenu) !== Boolean(document.querySelector('.sidebar.open'))) {
        if (hazes.length) change(null); // (or the last button's light would lie across the menu)
        onMenu(Boolean(note.inMenu));
      }
      const moves = !reducedMotion();
      const [el] = await Promise.all([whenStill(note.on, sizes().win, () => live), moves && !awake.current && pause(WAKE_MS)]);
      if (!live) return;
      if (!el) return last ? onLeave('ended') : step(1); // it isn't on the page (any more)
      awake.current = true;
      const light = lightOn(el, sizes().win);
      const next = spotFor(light);
      placed.current = placeOf(el);
      setSpot(next);
      if (moves) {
        const way = hop(parts(), stopped.current ?? whereTasky(parts()), standOf(next.tasky));
        stopped.current = null;
        stop = () => {
          stopped.current = whereTasky(parts());
          way.stop();
        };
        await pause(way.ms * 0.4); // the button lights up while he's on his way to it
        if (!live) return;
        change(light);
        await way.landing;
        if (!live) return;
        stop = undefined;
      } else {
        putTasky(parts(), standOf(next.tasky));
        change(light);
      }
      setCameTo(at);
      onShown(note);
    };
    void go();
    return () => {
      live = false;
      stop?.();
    };
  }, [at, holds]);

  // While he's there: the keyboard is in his bubble, and he stays with the button (the window gets another size, a phone
  // is turned).
  useEffect(() => {
    if (here) bubble.current!.focus({ preventScroll: true });
  }, [here]);
  useEffect(() => {
    if (!here) return;
    const look = () => {
      const el = shownOn(note.on);
      if (!el) return last ? onLeave('ended') : step(1);
      if (placeOf(el) !== placed.current) {
        placed.current = placeOf(el);
        const light = lightOn(el, sizes().win);
        const next = spotFor(light);
        setSpot(next);
        setHazes((all) => all.slice(-1).map(({ n }) => ({ n, light })));
        putTasky(parts(), standOf(next.tasky));
      }
      id = requestAnimationFrame(look);
    };
    let id = requestAnimationFrame(look);
    return () => cancelAnimationFrame(id);
  }, [here, phone]);
  useEffect(() => {
    if (holds && phone) onMenu(Boolean(note.inMenu)); // (the window became as thin as a phone's)
  }, [phone]);

  // The end: he waves (all the notes were read), and goes home.
  useEffect(() => {
    if (!run.leaving) return;
    let live = true;
    const go = async () => {
      await pause(0); // (React runs effects twice while developing)
      if (!live) return;
      if (waiting) return onGone(); // a window has opened over him ("New team")
      const moves = !reducedMotion();
      if (moves && run.leaving === 'done') {
        const at = body.current!.getBoundingClientRect();
        confetti(at.left + at.width / 2, at.top + at.height / 2);
        await pause(WAVE_MS);
        if (!live) return;
      }
      const home = standOn('.nav-tour .tasky-face') ?? standOn('.sidebar .logo-mark') ?? standOn('.menu-btn');
      if (moves && home) await hop(parts(), stopped.current ?? whereTasky(parts()), home).landing;
      else await pause(220);
      if (live) onGone();
    };
    void go();
    return () => {
      live = false;
    };
  }, [run.leaving]);

  /** The bubble closes, then this. */
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const close = (then: () => void) => {
    if (closing) return;
    setClosing(true);
    timer.current = setTimeout(
      () => {
        setClosing(false);
        then();
      },
      reducedMotion() ? 0 : CLOSE_MS,
    );
  };
  const next = () => close(() => (last ? onLeave('done') : step(1)));
  useEffect(() => {
    if (!holds) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        close(() => onLeave('ended'));
      } else if (!here) return;
      else if (e.key === 'ArrowRight' || (e.key === 'Enter' && !(e.target as Element).closest('button'))) next();
      else if (e.key === 'ArrowLeft' && at > 0) close(() => step(-1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /** Pressed beside it: nothing happens, but he points at his bubble with a little jump. */
  const nudge = () => {
    if (!here || reducedMotion()) return;
    jump.current!.animate([{ transform: 'none' }, { transform: 'translateY(-14px)', easing: 'ease-in' }, { transform: 'none' }], { duration: 300, easing: 'ease-out' });
    bubble.current!.animate([{ scale: '1' }, { scale: '1.035' }, { scale: '1' }], { duration: 260, easing: 'ease-out' });
  };

  const lit = hazes.at(-1)?.light;
  const more = note.more && shownOn(note.more.on) ? ` ${note.more.says}` : '';
  return createPortal(
    <div ref={layer} className={`tour ${phone ? 'phone' : ''} ${here ? 'here' : ''} ${waiting ? 'waiting' : ''} ${run.leaving ? 'leaving' : ''}`} onClick={nudge}>
      {hazes.map(({ n, light }, i) => (
        <div key={n} className={`tour-light ${i === hazes.length - 1 && holds ? '' : 'out'}`}>
          <div className="tour-haze" style={light ? { clipPath: withHole(light) } : undefined} />
          {light && <span className="tour-ring" style={ringStyle(light)} />}
        </div>
      ))}
      <div ref={trail} className="tour-trail" aria-hidden="true" />
      {here && lit && (
        <div
          className="tour-button"
          style={{ left: lit.box.x, top: lit.box.y, width: lit.box.w, height: lit.box.h }}
          onClick={(e) => {
            e.stopPropagation();
            if (!note.press) return next();
            step(1);
            onPress(note.press);
          }}
        />
      )}
      <div ref={walk} className="tour-walk" aria-hidden="true">
        <span ref={shade} className="tour-shade" />
        <div ref={jump}>
          <div ref={body} className="tour-body">
            <Tasky towards={spot?.towards} cheer={run.leaving === 'done'} />
          </div>
        </div>
      </div>
      <div
        key={at} // (each note's bubble opens anew)
        ref={bubble}
        className={`tour-bubble ${here ? 'here' : ''} ${closing ? 'closing' : ''}`}
        style={spot ? bubbleStyle(spot) : undefined}
        role="dialog"
        aria-modal="true"
        aria-label={`Tour, note ${at + 1} of ${run.notes.length}`}
        aria-describedby="tour-says"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        {spot && <Tail side={spot.tail.side} at={spot.tail.at} />}
        <p id="tour-says">
          {at === 0 && <span className={note.says.startsWith('**') ? 'tour-hello' : undefined}>{words(run.hello)} </span>}
          {words(note.says + more)}
        </p>
        <div className="tour-row">
          <span className="tour-dots" aria-hidden="true">
            {run.notes.map((n, i) => (
              <i key={n.id} className={i === at ? 'on' : i < at ? 'was' : ''} />
            ))}
          </span>
          {!last && (
            <button type="button" className="btn tour-end" onClick={() => close(() => onLeave('ended'))}>
              End tour
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={next}>
            <span>{last ? 'Done' : 'Next'}</span>
            {last ? <Check size={17} /> : <ArrowRight size={17} />}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** The ring around the light. It sends out waves: how much wider and higher they get is the same in px on every button. */
function ringStyle({ box, round }: Light): CSSProperties {
  return {
    left: box.x,
    top: box.y,
    width: box.w,
    height: box.h,
    borderRadius: round,
    '--wide': (1 + 26 / box.w).toFixed(3),
    '--high': (1 + 26 / box.h).toFixed(3),
  } as CSSProperties;
}

/** Where the bubble is. It opens out of its tail. */
function bubbleStyle({ bubble, tail: { side, at } }: Spot): CSSProperties {
  const origin = side === 'left' ? `-12px ${at}px` : side === 'right' ? `calc(100% + 12px) ${at}px` : side === 'above' ? `${at}px -12px` : `${at}px calc(100% + 12px)`;
  return { left: bubble.x, top: bubble.y, transformOrigin: origin };
}

/** The bubble's tail, towards Tasky. Drawn pointing up, and turned to its side. */
function Tail({ side, at }: { side: Side; at: number }) {
  return (
    <svg className={`tour-tail ${side}`} style={side === 'left' || side === 'right' ? { top: at } : { left: at }} viewBox="0 0 26 18" aria-hidden="true">
      <path d="M1.5 18L13 2.5L24.5 18" />
    </svg>
  );
}
