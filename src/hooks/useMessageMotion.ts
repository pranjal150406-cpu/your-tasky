import { useState } from 'react';
import { GLIDE, reducedMotion } from '../utils/motion';

/** Our own animations (others, like the typing dots' bounce, are left alone). */
const MOVE = 'chat-move';

/** Opening a chat: how far each message slides in from (less where the chat is narrow), and for how long. */
const OPEN_FROM_PX = 150;
const OPEN_MS = 320;
/** Each starts this long after the one under it, and all have started by OPEN_SPREAD_MS, however many fit on the screen. */
const OPEN_STEP_MS = 16;
const OPEN_SPREAD_MS = 160;

/** A new message: how long it takes, with the others making room. */
const NEW_MS = 260;
/** Yours starts behind the box you wrote it in; in a chat that doesn't fill the screen, at most this much lower. */
const SHORT_FROM_PX = 80;
/** Theirs comes from this far to the left, once the others have started to make room. */
const SIDE_PX = 70;
const SIDE_DELAY_MS = 50;

/** A file's message comes a moment after its "Uploading" bubble went: until then, the next file of yours is that one. */
const FILE_WAIT_MS = 5000;
/** New messages come at the end, so only the places of the last lines matter (more than fit on any screen). */
const LAST_LINES = 60;

/** Whose message a line of the chat is (null: a day, "2 new messages", a heading). While you select, each sits in a line with a tick box. */
function sideOf(line: Element): 'mine' | 'theirs' | null {
  const message = line.matches('.chat-msg') ? line : line.querySelector(':scope > .chat-msg');
  return !message ? null : message.classList.contains('mine') ? 'mine' : 'theirs';
}
/** One of yours that isn't saved yet: "sending", uploading, or it failed. */
const onItsWay = (line: Element) => line.matches('.sending, .failed');
const hasFiles = (line: Element) => Boolean(line.querySelector('.chat-files-bubble, .chat-file-bubble'));

/** The lines on the screen, the lowest first; `above`: also those up to this far over the top edge (sliding out of sight). */
function linesInView(body: HTMLElement, above = 0): HTMLElement[] {
  const box = body.getBoundingClientRect();
  const lines: HTMLElement[] = [];
  for (let el = body.lastElementChild as HTMLElement | null; el; el = el.previousElementSibling as HTMLElement | null) {
    const { top, bottom } = el.getBoundingClientRect();
    if (bottom < box.top - above) break;
    if (top < box.bottom) lines.push(el);
  }
  return lines;
}

/**
 * How tall the chat is. While a message slides up from under it, the browser counts how far down it reaches
 * (scrollHeight), so the end would seem further away than it is: then the lines' own places are used, which don't move.
 */
export function chatHeight(body: HTMLElement): number {
  const last = body.lastElementChild as HTMLElement | null;
  if (!last || !body.getAnimations({ subtree: true }).some((a) => a.id === MOVE)) return body.scrollHeight;
  const under = parseFloat(getComputedStyle(last).marginBottom) + parseFloat(getComputedStyle(body).paddingBottom);
  return Math.max(body.clientHeight, last.offsetTop + last.offsetHeight + under);
}

/** Scrolls the chat to its end. */
export function scrollToEnd(body: HTMLElement): void {
  body.scrollTop = chatHeight(body) - body.clientHeight + 1; // (+ 1: heights are rounded; the browser stops at the end)
}

function messageMotion() {
  /** Every line that has been on the page: any other one is new. */
  const seen = new WeakSet<Element>();
  /** After the last change: the lines, where the last ones were in the chat, and how far it was scrolled. */
  let shown: HTMLElement[] = [];
  let places = new Map<Element, number>();
  let top = 0;
  /** Our animations on each line (the browser forgets them when the line goes). */
  const moves = new WeakMap<Element, Animation[]>();
  /** Until when your uploaded files' messages are expected. */
  let filesDue: number[] = [];

  function move(line: HTMLElement, from: Keyframe, timing: KeyframeAnimationOptions) {
    const going = (moves.get(line) ?? []).filter((a) => a.playState === 'running');
    // Still moving (two messages in quick succession): the new move is added to the one going on, so nothing jumps.
    const composite = going.length ? 'add' : 'replace';
    const to: Keyframe = { transform: 'none' };
    if ('opacity' in from) to.opacity = 1;
    if ('transformOrigin' in from) to.transformOrigin = from.transformOrigin;
    moves.set(line, [...going, line.animate([from, to], { id: MOVE, easing: GLIDE, fill: 'backwards', composite, ...timing })]);
  }

  /** `now` took the place of `was`: if that one was still moving, `now` goes on from the same spot. */
  function goOn(was: Element, now: HTMLElement) {
    const place = places.get(was);
    if (place !== undefined) places.set(now, place); // (the day's first message brings the "Today" line: `now` is lower in the chat)
    for (const a of moves.get(was) ?? []) {
      const at = a.currentTime;
      if (at === null || a.playState !== 'running') continue;
      const effect = a.effect as KeyframeEffect;
      const on = now.animate(effect.getKeyframes(), { ...effect.getTiming(), composite: effect.composite, id: MOVE });
      on.currentTime = at;
      moves.set(now, [...(moves.get(now) ?? []), on]);
    }
  }

  return {
    /** The chat was opened, and its messages are in place. */
    open(body: HTMLElement) {
      if (reducedMotion()) return;
      const lines = linesInView(body);
      const from = Math.min(OPEN_FROM_PX, body.clientWidth * 0.3);
      const step = Math.min(OPEN_STEP_MS, OPEN_SPREAD_MS / Math.max(1, lines.length - 1));
      lines.forEach((line, i) => {
        const side = sideOf(line);
        const x = side === 'mine' ? from : side === 'theirs' ? -from : 0; // (a day's line only fades in)
        move(line, { opacity: 0, transform: `translateX(${x}px)` }, { duration: OPEN_MS, delay: i * step });
      });
    },

    /**
     * Something was added at the end, and the chat is scrolled down to it: the new lines come in, and the others glide
     * from where they were. (Not under an open menu, which the lines after it would cover while they move.)
     */
    add(body: HTMLElement) {
      const scrolled = body.scrollTop - top;
      const lines = linesInView(body, Math.max(0, scrolled));
      const isNew = (line: Element) => !seen.has(line);
      if (reducedMotion() || !lines.some(isNew) || body.querySelector('.chat-menu, .chat-react-bar')) return;
      // Sent from far up in the chat: the messages in between don't rush by.
      const near = Math.abs(scrolled) <= body.clientHeight;
      /** How much lower a line was on the screen (less than 0: higher). */
      const lower = (line: HTMLElement) => (places.get(line) ?? line.offsetTop) - line.offsetTop + scrolled;
      // Yours come from behind the box under the chat (several files at once: all from the same distance).
      const mine = lines.find((line) => isNew(line) && sideOf(line) === 'mine');
      const room = mine ? body.getBoundingClientRect().bottom - mine.getBoundingClientRect().bottom : 0;
      const under = (near ? Math.max(0, scrolled) : 0) + Math.min(SHORT_FROM_PX, room);
      for (const line of lines) {
        const side = sideOf(line);
        if (!isNew(line)) {
          const y = lower(line);
          if (near && Math.abs(y) >= 1) move(line, { transform: `translateY(${y}px)` }, { duration: NEW_MS });
        } else if (side === 'mine') {
          move(line, { opacity: 0.3, transform: `translateY(${under}px) scale(0.9)`, transformOrigin: '100% 100%' }, { duration: NEW_MS });
        } else if (side === 'theirs') {
          move(line, { opacity: 0, transform: `translateX(${-SIDE_PX}px)` }, { duration: NEW_MS, delay: SIDE_DELAY_MS });
        } else {
          move(line, { opacity: 0, transform: 'none' }, { duration: NEW_MS }); // a new day's line
        }
      }
    },

    /**
     * To call first when the messages change. Your message was saved, so its real bubble takes the place of the "sending"
     * one; or one more file joined those sent together, so their button was drawn again: not new, and not to come in twice.
     */
    replaced(body: HTMLElement) {
      const left = shown.filter((line) => !line.isConnected && line.matches('.chat-msg:not(.chat-typing), .chat-day'));
      filesDue = filesDue.filter((until) => until > performance.now());
      if (!left.length && !filesDue.length) return;
      for (const line of [...body.children] as HTMLElement[]) {
        const side = sideOf(line);
        if (seen.has(line) || onItsWay(line)) continue;
        // (The day's first message has its "Today" line with it, which is drawn again too.)
        const was = side
          ? left.find((x) => sideOf(x) === side && (onItsWay(x) || (hasFiles(x) && hasFiles(line))))
          : left.find((x) => x.matches('.chat-day') && line.matches('.chat-day') && x.textContent === line.textContent);
        if (was) {
          left.splice(left.indexOf(was), 1);
          goOn(was, line);
          seen.add(line);
        } else if (side === 'mine' && hasFiles(line) && filesDue.length) {
          filesDue.shift();
          seen.add(line);
        }
      }
      for (const line of left) if (line.matches('.chat-upload.sending')) filesDue.push(performance.now() + FILE_WAIT_MS);
    },

    /** After every change: what's on the page now isn't new the next time. */
    remember(body: HTMLElement) {
      shown = [...body.children] as HTMLElement[];
      for (const line of shown) seen.add(line);
      places = new Map(shown.slice(-LAST_LINES).map((line) => [line, line.offsetTop]));
      top = body.scrollTop;
    },

    /** You scrolled. */
    scrolled(body: HTMLElement) {
      top = body.scrollTop;
    },
  };
}

/**
 * How messages come into an open chat (picked by the user 26 Dec 2026, from GIFs):
 * - you open a chat: your messages slide in from the right and the other person's from the left, the newest first;
 * - you send one: it slides up from the box you wrote it in, and the ones above make room;
 * - one comes in: the ones above make room, and it slides in from the left.
 * Nothing moves when you're reading further up, when older messages load, or when one only changes (saved, read,
 * edited); nor at all when the phone or computer asks for less motion.
 */
export function useMessageMotion() {
  return useState(messageMotion)[0]; // one for as long as the chat is open
}
