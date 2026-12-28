import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useWait, type Wait } from '../hooks/useShapes';
import { reducedMotion } from '../utils/motion';
import Tasky from './Tasky';

/** He comes when it takes longer than this: before, the shapes alone will do. */
const COMES_MS = 2000;

// Where his eyes go (degrees: 0 is right, 90 down). Left is where his words are.
const LEFT = 180;
const RIGHT = 10;
const UP = -108;

/** Two eyes over the edge, a look around, a hop, and he stands on it. */
const COME: Keyframe[] = [
  { transform: 'translateY(104%)', easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.2)' },
  { transform: 'translateY(50%)', offset: 0.24 },
  { transform: 'translateY(50%)', offset: 0.6, easing: 'ease-in' },
  { transform: 'translateY(60%) scale(1.06, 0.94)', offset: 0.68, easing: 'cubic-bezier(0.2, 0.8, 0.4, 1)' },
  { transform: 'translateY(-32%) scale(0.95, 1.06)', offset: 0.84, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' },
  { transform: 'translateY(0) scale(1.13, 0.85)', offset: 0.93, easing: 'ease-out' },
  { transform: 'translateY(0) scale(0.97, 1.04)', offset: 0.97 },
  { transform: 'none' },
];
const COME_MS = 1500;
const HOPS_AT = 1020; // (from here on he's over the edge)
interface Step {
  at: number;
  looks: number;
  says?: boolean;
  waves?: boolean;
}
const WAITS: Step = { at: 2700, looks: LEFT, says: true };
/** What he does, and when. After that he goes on looking around. */
const STEPS: Step[] = [{ at: 420, looks: RIGHT }, { at: 860, looks: UP }, { at: 1480, looks: LEFT, says: true, waves: true }, WAITS];
const LOOKS = [145, -165, RIGHT, LEFT, 145, UP];
const LOOK_MS = 1900;

/**
 * Slow internet: after two seconds of shapes, Tasky peeks over the first card (in a chat: over the box you write in), hops
 * onto it, waves and says what's on its way. Once it's there, he throws his hands up and drops behind the edge (picked by
 * the user 28 Dec 2026, from a film of three). Pressing goes through him, to what's under him. `off`: he's out on a tour.
 */
export default function TaskyWaits({ off }: { off: boolean }) {
  const next = useWait();
  const wait = off ? null : next;
  const [here, setHere] = useState<Wait | null>(null); // what he's waiting for, until he has left
  const [going, setGoing] = useState(false);
  useEffect(() => {
    if (!wait || here) return;
    const comes = setTimeout(() => {
      if (wait.on.getBoundingClientRect().width) setHere(wait); // (not on something that's hidden just now)
    }, Math.max(0, wait.since + COMES_MS - performance.now()));
    return () => clearTimeout(comes);
  }, [wait, here]);
  if (here && !going && wait !== here) {
    if (wait) setHere(wait); // there's something else to wait for now: he goes along
    else setGoing(true);
  }
  if (!here) return null;
  return (
    <Waiting
      wait={here}
      going={going}
      onGone={() => {
        setHere(null);
        setGoing(false);
      }}
    />
  );
}

function Waiting({ wait, going, onGone }: { wait: Wait; going: boolean; onGone: () => void }) {
  const [calm] = useState(reducedMotion); // then he's just there, with his words, and just goes
  const [does, setDoes] = useState<Step>(calm ? WAITS : { at: 0, looks: LEFT });
  const spot = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const came = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined); // for the next thing he does
  const { on } = wait;
  const inChat = on.closest('.chat-page') !== null; // (that page lies over the others, and stands still)

  // On the right end of what he's waiting at. He goes along when that moves: a bigger window, or the phone's keyboard opens.
  useLayoutEffect(() => {
    const place = () => {
      const edge = on.getBoundingClientRect();
      if (!edge.width) return; // (gone: he leaves from where he is)
      spot.current!.style.transform = `translate(${edge.right + (inChat ? 0 : window.scrollX)}px, ${edge.top + (inChat ? 0 : window.scrollY)}px)`;
    };
    place();
    const sizes = new ResizeObserver(place);
    for (const el of [on, on.parentElement!, document.body]) sizes.observe(el);
    window.addEventListener('resize', place);
    return () => {
      sizes.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [on, inChat]);

  useLayoutEffect(() => {
    came.current = performance.now();
    if (calm) return;
    const coming = body.current!.animate(COME, COME_MS);
    let n = 0;
    const next = () => {
      const step = STEPS[n] ?? { ...WAITS, looks: LOOKS[(n - STEPS.length) % LOOKS.length] };
      setDoes(step);
      const then = STEPS[++n];
      timer.current = setTimeout(next, then ? then.at - step.at : LOOK_MS);
    };
    timer.current = setTimeout(next, STEPS[0].at);
    return () => {
      coming.cancel();
      clearTimeout(timer.current);
    };
  }, [calm]);

  const gone = useRef(onGone);
  useEffect(() => {
    gone.current = onGone;
  });
  useLayoutEffect(() => {
    if (!going) return;
    clearTimeout(timer.current);
    const el = body.current!;
    const now = getComputedStyle(el).transform;
    const up = performance.now() - came.current > HOPS_AT;
    const leaves = calm
      ? spot.current!.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' })
      : up
        ? el.animate(
            [
              { transform: now, easing: 'cubic-bezier(0.2, 0.8, 0.4, 1)' },
              { transform: 'translateY(-34%) scale(0.95, 1.06)', offset: 0.36, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' },
              { transform: 'translateY(0) scale(1.08, 0.9)', offset: 0.62, easing: 'ease-in' },
              { transform: 'translateY(108%)' },
            ],
            { duration: 780, fill: 'forwards' },
          )
        : el.animate([{ transform: now }, { transform: 'translateY(108%)' }], { duration: 200, easing: 'ease-in', fill: 'forwards' });
    leaves.finished.then(
      () => gone.current(),
      () => undefined, // (stopped: the page went away)
    );
    return () => leaves.cancel();
  }, [going, calm]);

  return (
    <div ref={spot} className={`wait ${inChat ? 'in-chat' : ''} ${going ? 'going' : ''} ${calm ? 'calm' : ''}`} aria-hidden="true">
      <div className="wait-behind">
        <div ref={body} className="wait-tasky">
          <Tasky looks={does.looks} waves={does.waves} cheer={going} />
        </div>
      </div>
      {does.says && (
        <p className="wait-says">
          {wait.says}
          <br />
          on their way
          <i />
          <i />
          <i />
        </p>
      )}
    </div>
  );
}
