import { Link } from 'react-router-dom';
import { reducedMotion } from '../utils/motion';

/** The sea's surface: waves of 76px, long enough for the widest page and one wave more (it moves by one). */
const WAVES = `M0 9q19-9 38 0${'t38 0'.repeat(25)}V100H0Z`;

/* The banner behind the plane: 172 by 32, with a notch at its end. */
const BANNER = { width: 172, height: 32, wave: 4 };
/** Its outline at one moment (0 to 1) of its waving. The waves run from the plane to the end, where they're biggest. */
function bannerAt(moment: number): string {
  const { width, height, wave } = BANNER;
  const lift = (x: number) => Math.sin(x / 26 + moment * 2 * Math.PI) * wave * Math.min(1, (width - x) / 70);
  const point = (x: number, y: number) => `${x.toFixed(1)} ${(y + lift(x)).toFixed(1)}`;
  const across = Array.from({ length: 21 }, (_, i) => (width / 20) * i);
  const top = across.map((x) => point(x, 0));
  const bottom = across.map((x) => point(x, height)).reverse();
  return `M${[...top, ...bottom, point(12, height / 2)].join('L')}Z`;
}
/** Every moment of it, for the browser to go through by itself (12 are enough: it fills in what's between them). */
const WAVING = Array.from({ length: 13 }, (_, i) => bannerAt(i / 12)).join(';');

function Palm({ x, y, flip = false }: { x: number; y: number; flip?: boolean }) {
  return (
    <g transform={`translate(${x} ${y})${flip ? ' scale(-1 1)' : ''}`}>
      <path d="M0 0C4-22 2-42 14-62" stroke="#9a6a3c" strokeWidth="7" fill="none" strokeLinecap="round" />
      <g fill="#16936f">
        <path d="M14-62C-4-80-24-74-32-58C-16-64-2-64 14-62Z" />
        <path d="M14-62C32-82 52-74 58-56C44-64 30-64 14-62Z" />
        <path d="M14-62C6-86 20-98 36-98C26-88 20-78 14-62Z" />
        <path d="M14-62C-2-58-12-44-10-32C-4-46 4-54 14-62Z" />
        <path d="M14-62C30-56 38-44 36-30C30-44 24-54 14-62Z" />
      </g>
    </g>
  );
}

/** Someone of your team (no names: with no internet the app doesn't know who's in it). */
function Friend({ x, y, colour }: { x: number; y: number; colour: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle className="isles-ring" r="20" />
      <circle r="17" fill={colour} />
      <g fill="#fff">
        <circle cx="-5.5" cy="-3" r="2.2" />
        <circle cx="5.5" cy="-3" r="2.2" />
      </g>
      <path d="M-6.5 4.5Q0 10.5 6.5 4.5" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" />
    </g>
  );
}

/**
 * Team mode with no internet: you're on one island, your team is on the other, and a plane flies past with "You're
 * offline" (picked by the user 27 Dec 2026, from pictures and a film). In dark mode it's night. The browser moves it all
 * by itself, the page has nothing to do; with less motion set on the device, everything stands still and the plane is in
 * the middle. The page's heading says that you're offline too: for a moment in each round the plane is out of sight.
 * `chats`: they're on this device, so the way to them is here (asked by the user 28 Dec 2026).
 */
export default function OfflineTeam({ chats }: { chats: boolean }) {
  return (
    <section className="offline-team">
      <div className="isles" aria-hidden="true">
        <svg className="isles-land" viewBox="196 0 378 270" preserveAspectRatio="xMidYMax meet">
          <circle className="isles-sun" cx="380" cy="118" r="26" />
          <g className="isles-clouds">
            <path d="M80 80a15 15 0 0 1 29-5a12 12 0 0 1 17 11a9 9 0 0 1-3 8h-42a8 8 0 0 1-1-14Z" />
            <path d="M640 62a15 15 0 0 1 29-5a12 12 0 0 1 17 11a9 9 0 0 1-3 8h-42a8 8 0 0 1-1-14Z" />
          </g>
          <path d="M196 200C212 166 244 158 266 160C292 162 310 178 322 200Z" fill="#f0cf8e" />
          <path d="M430 200C444 160 480 152 508 153C538 154 560 170 574 200Z" fill="#f0cf8e" />
          <Palm x={222} y={176} />
          <Palm x={552} y={170} flip />
          <g transform="translate(276 146)">
            <circle className="isles-ring" r="24" />
            <circle r="21" fill="#0a7d76" />
            <text y="6" textAnchor="middle" fontSize="17" fontWeight="700" fill="#fff">You</text>
          </g>
          <Friend x={465} y={143} colour="#3d6ff2" />
          <Friend x={497} y={134} colour="#8a5cf0" />
          <Friend x={527} y={146} colour="#d9578f" />
        </svg>
        <svg className="isles-wave" width="988" height="100"><path d={WAVES} /></svg>
        {/* A message in a bottle, on its way to them. */}
        <svg className="isles-bottle" width="56" height="24" viewBox="-25 -12 56 24">
          <rect x="-24" y="-10" width="38" height="20" rx="9" fill="#dff7f1" stroke="#7cc9bd" strokeWidth="2" />
          <rect x="13" y="-5" width="11" height="10" rx="2" fill="#dff7f1" stroke="#7cc9bd" strokeWidth="2" />
          <rect x="23" y="-4.5" width="6" height="9" rx="2" fill="#b5804b" />
          <rect x="-16" y="-5" width="22" height="10" rx="2" fill="#fff6dc" stroke="#d8b978" strokeWidth="1.5" />
        </svg>
        <svg className="isles-wave near" width="988" height="100"><path d={WAVES} /></svg>
        <div className="isles-flight">
          <svg width="284" height="60" viewBox="0 0 284 60">
            <path className="isles-rope" d="M172 30L218 26" />
            <g transform="translate(0 14)">
              <path className="isles-banner" d={bannerAt(0)}>
                {!reducedMotion() && <animate attributeName="d" values={WAVING} dur="1.1s" repeatCount="indefinite" />}
              </path>
              <text x="91" y="22" textAnchor="middle" fontSize="17" fontWeight="800" fill="#fff">You’re offline</text>
            </g>
            <g transform="translate(214 8)">
              <path d="M2 18C4 10 20 8 38 8C54 8 62 13 62 19C62 26 50 29 34 28C18 27 4 25 2 18Z" fill="#fff" stroke="#9db8c2" strokeWidth="1.5" />
              <path d="M3 17L-3 2H7L16 11Z" fill="#3d6ff2" />
              <path d="M22 20H44L36 34H27Z" fill="#3d6ff2" />
              <path d="M36 9Q42 1 50 10Z" fill="#8fd9f0" />
              <ellipse className="isles-propeller" cx="65" cy="19" rx="2.5" ry="14" />
            </g>
          </svg>
        </div>
      </div>
      <div className="offline-team-words">
        <h2>Your team is across the water</h2>
        {chats ? (
          <>
            <p>But your chats are here. Read them, and write: your messages are sent as soon as you’re back online. Tasks and members need the internet.</p>
            <div className="offline-team-ways">
              <Link to="/team/chats" className="btn btn-primary">Open my chats</Link>
              <Link to="/" className="btn btn-ghost">Go to my Personal tasks</Link>
            </div>
          </>
        ) : (
          <>
            <p>Tasks, chats and members need the internet. You’ll be back together as soon as you’re online.</p>
            <Link to="/" className="btn btn-primary">Go to my Personal tasks</Link>
          </>
        )}
      </div>
    </section>
  );
}
