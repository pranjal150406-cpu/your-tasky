import { useId, type ReactNode } from 'react';
import type { DayView } from '../utils/dayPages';

/** Colours that run from one corner to the other: [light, dark]. */
const COLOURS: Record<DayView, [string, string][]> = {
  today: [['#ffe07a', '#ff9d3c'], ['#5a2d0c', '#2f1503']],
  upcoming: [['#6fc3f7', '#2e66d8'], ['#ffffff', '#e4efff'], ['#ffe08a', '#ffa51f']],
  overdue: [['#ff9db0', '#dc3558'], ['#7c8cff', '#4a41c9']],
  completed: [['#12a679', '#047a55']],
};

/** The sun's twelve rays, every other one a little longer. */
const RAYS = Array.from({ length: 12 }, (_, i) => {
  const angle = (i * Math.PI) / 6;
  const at = (r: number) => `${(95 + r * Math.cos(angle)).toFixed(1)} ${(80 + r * Math.sin(angle)).toFixed(1)}`;
  return `M${at(60)}L${at(i % 2 ? 69 : 74)}`;
}).join('');

/** Drawn for the app, on a 190 x 170 sheet. What moves once as the page opens has a class ("none-…" in styles.css). */
function Picture({ view }: { view: DayView }) {
  const id = useId();
  const c = (n: number) => `url(#${id}${n})`;
  const drawings: Record<DayView, () => ReactNode> = {
    // The sun, with sunglasses
    today: () => (
      <>
        <path d={RAYS} stroke="#ffb648" strokeWidth="7" />
        <circle cx="95" cy="80" r="47" fill={c(0)} />
        <path d="M60 60a40 40 0 0 1 24-19" stroke="#fff" strokeWidth="6" opacity=".55" />
        <g fill="#8a3d05">
          <circle cx="78" cy="77" r="5" />
          <circle cx="112" cy="77" r="5" />
        </g>
        <g className="none-shades">
          <g fill={c(1)}>
            <path d="M62 68h28v9a13 13 0 0 1-13 13h-1a14 14 0 0 1-14-14Z" />
            <path d="M100 68h28v8a14 14 0 0 1-14 14h-1a13 13 0 0 1-13-13Z" />
            <rect x="55" y="66" width="80" height="6" rx="3" />
          </g>
          <path d="M70 73h7M108 73h7" stroke="#fff" strokeWidth="3.5" opacity=".65" />
        </g>
        <path d="M79 101c7 9 25 9 32 0" stroke="#8a3d05" strokeWidth="5.5" />
        <g fill="#ff7b54" opacity=".5">
          <circle cx="60" cy="96" r="6" />
          <circle cx="130" cy="96" r="6" />
        </g>
        <g className="none-cloud" fill="#fff">
          <circle cx="38" cy="132" r="17" />
          <circle cx="60" cy="125" r="21" />
          <circle cx="83" cy="134" r="16" />
          <rect x="24" y="132" width="74" height="18" rx="9" />
        </g>
        <g className="none-cloud right" fill="#ffe3cb">
          <circle cx="134" cy="140" r="12" />
          <circle cx="150" cy="135" r="15" />
          <circle cx="165" cy="142" r="10" />
          <rect x="122" y="140" width="54" height="13" rx="6.5" />
        </g>
      </>
    ),
    // An empty calendar, and a paper plane that has just landed
    upcoming: () => (
      <>
        <rect x="42" y="42" width="92" height="96" rx="20" fill="#cfe2fb" transform="rotate(-7 88 90)" />
        <rect x="44" y="36" width="92" height="98" rx="20" fill={c(1)} stroke="#cddff6" strokeWidth="2" />
        <path d="M44 66V56a20 20 0 0 1 20-20h52a20 20 0 0 1 20 20v10Z" fill={c(0)} />
        <g fill="#1c4fb2">
          <rect x="62" y="27" width="9" height="20" rx="4.5" />
          <rect x="109" y="27" width="9" height="20" rx="4.5" />
        </g>
        <g fill="#d5e4f8">
          {[76, 94, 112].flatMap((y) => [57, 75, 93, 111].map((x) => <rect key={`${x} ${y}`} x={x} y={y} width="12" height="11" rx="3.5" />))}
        </g>
        <path d="M30 146c22 14 52 8 62-12s-6-36-20-26 6 34 40 22" stroke="#7fb2ee" strokeWidth="3.5" strokeDasharray="1 9" />
        <g className="none-plane">
          <path d="m172 78-56 25 21 8 9 22Z" fill={c(2)} stroke="#fff" strokeWidth="4" />
          <path d="m137 111 35-33" stroke="#b86d00" strokeWidth="3.5" />
        </g>
      </>
    ),
    // An alarm clock, asleep
    overdue: () => (
      <>
        <path d="m66 132-11 16M124 132l11 16" stroke="#8f1230" strokeWidth="11" />
        <circle cx="95" cy="93" r="51" fill={c(0)} />
        <circle cx="95" cy="93" r="38" fill="#fff7f8" />
        <path d="M71 90c3 5 12 5 15 0M104 90c3 5 12 5 15 0" stroke="#7a1a33" strokeWidth="5" />
        <ellipse cx="95" cy="107" rx="5.5" ry="6.5" fill="#c22145" />
        <g fill="#ffb3c1">
          <circle cx="70" cy="103" r="6" />
          <circle cx="120" cy="103" r="6" />
        </g>
        <path d="M49 63C58 26 92 8 128 21c12 4 20 13 24 26-12-7-19-8-24-5 7 7 11 13 14 21-28-17-62-17-93 0Z" fill={c(1)} />
        <path d="M46 66c30-19 68-19 99 0" stroke="#fff" strokeWidth="12" />
        <circle cx="153" cy="51" r="9" fill="#fff" />
        <g className="none-z" stroke="#7c6bf5">
          <path d="M151 85h8l-8 11h8" strokeWidth="3.6" />
          <path d="M163 62h11l-11 15h11" strokeWidth="4.4" />
        </g>
      </>
    ),
    // A shelf, with room for a cup
    completed: () => (
      <>
        <rect x="34" y="118" width="122" height="14" rx="7" fill={c(0)} />
        <path d="M52 132v14M138 132v14" stroke="#047a55" strokeWidth="8" />
        <g stroke="#5bbf98" strokeWidth="4.5" strokeDasharray="9 8">
          <path d="M70 40h50v28a25 25 0 0 1-50 0Z" fill="#e6f7ef" />
          <path d="M70 48H58c0 17 6 25 17 28M120 48h12c0 17-6 25-17 28" />
          <path d="M95 93v12M78 114h34" />
        </g>
        <path className="none-spark" d="M95 14v9M58 22l5 7M132 22l-5 7M40 58h-8M158 58h-8" stroke="#ffc94d" strokeWidth="4.5" />
        <path className="none-tick" pathLength={1} d="m85 61 8 8 14-15" stroke="#2fa57b" strokeWidth="6" />
      </>
    ),
  };
  return (
    <svg viewBox="0 0 190 170" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <defs>
        {COLOURS[view].map(([from, to], i) => (
          <linearGradient key={i} id={`${id}${i}`} x1="0" y1="0" x2="1" y2="1">
            <stop stopColor={from} />
            <stop offset="1" stopColor={to} />
          </linearGradient>
        ))}
      </defs>
      {drawings[view]()}
    </svg>
  );
}

const WORDS: Record<DayView, [string, string]> = {
  today: ['Nothing due today', 'Enjoy it! What’s due today shows up here.'],
  upcoming: ['Nothing planned', 'Tasks that are due from tomorrow on show up here.'],
  overdue: ['Nothing is late', 'Well done. The clock can sleep.'],
  completed: ['Nothing finished yet', 'Tick a task, and it lands here.'],
};

/**
 * Today, Upcoming, Overdue or Completed with nothing on it: a drawing, and a word about it. No button to add a task:
 * that's on All tasks (asked by the user 27 Dec 2026). `finished`: Today, once everything due is done.
 */
export default function NothingHere({ view, finished }: { view: DayView; finished: boolean }) {
  const [title, text] = finished ? ['All done for today! 🎉', 'Enjoy the rest of the day.'] : WORDS[view];
  return (
    <div className="empty nothing-here">
      <Picture view={view} />
      <h2>{title}</h2>
      <p>{text}</p>
    </div>
  );
}
