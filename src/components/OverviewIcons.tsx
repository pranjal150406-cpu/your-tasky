import { useId, type ReactNode } from 'react';

export type OverviewIconKind = 'check' | 'late' | 'today' | 'chat' | 'crown';

/** Colours that run from one corner to the other: [light, dark]. */
const COLOURS: Record<OverviewIconKind, [string, string][]> = {
  check: [['#ffdc70', '#f2a50c'], ['#4fe0ab', '#04996b'], ['#b9790a', '#875700']],
  late: [['#ff8297', '#d3264a'], ['#ffc0cb', '#f27a92']],
  today: [['#ff9d4a', '#e2560c'], ['#ffffff', '#ffeedd']],
  chat: [['#ffffff', '#c9f1f5'], ['#9aa5ff', '#5a55ec']],
  crown: [['#ffe07a', '#f0a10a'], ['#ff9db0', '#e23a5b']],
};

/**
 * The Overview's icons (picked by the user 27 Dec 2026), drawn for this page on a 64 x 64 sheet. The parts that move
 * when the mouse comes onto their box have a class of their own (styles.css, "act-…"). `day`: the calendar's number.
 */
export default function OverviewIcon({ kind, day }: { kind: OverviewIconKind; day?: number }) {
  // The same icon can be on the page more than once: each has its own names for its colours.
  const id = useId();
  const c = (n: number) => `url(#${id}${n})`;
  const drawings: Record<OverviewIconKind, () => ReactNode> = {
    // A clipboard with a green seal
    check: () => (
      <>
        <g className="icon-board">
          <rect x="8" y="9" width="41" height="50" rx="10" fill={c(0)} />
          <path d="M18 9h21a10 10 0 0 1 10 10v2a10 10 0 0 0-10-10H18A10 10 0 0 0 8 21v-2A10 10 0 0 1 18 9Z" fill="#fff" opacity=".45" />
          <rect x="13.5" y="17" width="30" height="36.5" rx="6" fill="#fffdf6" />
          <path d="M20 27h17M20 34h17M20 41h8" stroke="#f3d27c" strokeWidth="3.6" />
          <rect x="18" y="4" width="21" height="12.5" rx="6.2" fill={c(2)} />
          <circle cx="28.5" cy="10" r="2.3" fill="#ffe7a6" />
        </g>
        <path
          className="icon-spark"
          d="M46.5 27v-5.5M60.3 33.2l3.9-3.9M66 46.5h5.5M60.3 59.8l3.9 3.9M32.7 33.2l-3.9-3.9"
          stroke="#fff"
          strokeWidth="3"
        />
        <g className="icon-seal">
          <circle cx="46.5" cy="46.5" r="14" fill="#fff" />
          <circle cx="46.5" cy="46.5" r="11.8" fill={c(1)} />
          <path className="icon-tick" pathLength={1} d="m41 46.7 3.9 3.9 7.2-7.7" stroke="#fff" strokeWidth="3.7" />
        </g>
      </>
    ),
    // An alarm clock
    late: () => (
      <>
        <path
          className="icon-sound"
          d="M4.5 15.5 6.5 9.5M-1 11.5 1.2 5M59.5 15.5 57.5 9.5M65 11.5 62.8 5"
          stroke="#ffd7de"
          strokeWidth="3.4"
        />
        <g className="icon-clock">
          <path d="m19 51-5 7M45 51l5 7" stroke="#8f1230" strokeWidth="5.5" />
          <path d="M9 25a11 11 0 0 1 14-14Z" fill={c(1)} />
          <path d="M55 25a11 11 0 0 0-14-14Z" fill={c(1)} />
          <circle cx="32" cy="35" r="22" fill={c(0)} stroke="#fff" strokeOpacity=".55" strokeWidth="1.6" />
          <path d="M12.5 28a22 22 0 0 1 39 0A24 24 0 0 0 32 19a24 24 0 0 0-19.5 9Z" fill="#fff" opacity=".28" />
          <circle cx="32" cy="35" r="15.5" fill="#fffafb" />
          <path d="M32 35l6.5 4.5" stroke="#c22145" strokeWidth="4" />
          <path className="icon-minutes" d="M32 25.5V35" stroke="#c22145" strokeWidth="4" />
          <circle cx="32" cy="35" r="2.6" fill="#c22145" />
        </g>
      </>
    ),
    // A calendar with today's number (and one more page, which falls off when it moves)
    today: () => (
      <>
        <rect x="7" y="10" width="50" height="48" rx="12" fill={c(1)} />
        <text x="32" y="50">{day}</text>
        <g className="icon-page">
          <path d="M7 25h50v21a12 12 0 0 1-12 12H19A12 12 0 0 1 7 46Z" fill={c(1)} stroke="#f0bf98" />
          <text x="32" y="50">{day}</text>
        </g>
        <path d="M7 26v-4a12 12 0 0 1 12-12h26a12 12 0 0 1 12 12v4Z" fill={c(0)} />
        <path d="M7 22a12 12 0 0 1 12-12h26a12 12 0 0 1 12 12 14 14 0 0 0-12-7H19A14 14 0 0 0 7 22Z" fill="#fff" opacity=".35" />
        <g className="icon-rings" fill="#8f3a05">
          <rect x="17" y="5" width="6" height="12" rx="3" />
          <rect x="41" y="5" width="6" height="12" rx="3" />
        </g>
      </>
    ),
    // Two speech bubbles
    chat: () => (
      <>
        <path
          d="M18 7h21a14 14 0 0 1 14 14v5a14 14 0 0 1-14 14H22l-9.5 7.5a1.5 1.5 0 0 1-2.5-1.2V37A14 14 0 0 1 4 26v-5A14 14 0 0 1 18 7Z"
          fill={c(0)}
        />
        <g fill="#0b8fb0">
          <circle className="icon-dot" cx="18" cy="23.5" r="3.4" />
          <circle className="icon-dot" cx="28.5" cy="23.5" r="3.4" />
          <circle className="icon-dot" cx="39" cy="23.5" r="3.4" />
        </g>
        <g className="icon-answer">
          <path
            d="M36 30h13a11.5 11.5 0 0 1 11.5 11.5v2A11.5 11.5 0 0 1 56 52.6v6a1.4 1.4 0 0 1-2.3 1.1L47.5 55H36a11.5 11.5 0 0 1-11.5-11.5v-2A11.5 11.5 0 0 1 36 30Z"
            fill={c(1)}
            stroke="#fff"
            strokeWidth="3"
          />
          <path d="M34 39.5h17M34 46h10" stroke="#fff" strokeWidth="3.4" />
        </g>
      </>
    ),
    // For the teams you own
    crown: () => (
      <>
        <path d="M9 20.5a3 3 0 0 1 5-2.2l8.5 8.2 7-14a3 3 0 0 1 5.4 0l7 14 8.2-8a3 3 0 0 1 5 2.7l-4.6 24.3H13.3Z" fill={c(0)} />
        <rect x="12.5" y="47" width="39.5" height="8.5" rx="4" fill="#d98a05" />
        <circle cx="32" cy="37" r="4.6" fill={c(1)} />
        <circle cx="21" cy="39" r="2.9" fill="#fff" opacity=".85" />
        <circle cx="43.5" cy="39" r="2.9" fill="#fff" opacity=".85" />
      </>
    ),
  };
  return (
    <svg className="overview-icon" viewBox="0 0 64 64" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <defs>
        {COLOURS[kind].map(([from, to], i) => (
          <linearGradient key={i} id={`${id}${i}`} x1="0" y1="0" x2="1" y2="1">
            <stop stopColor={from} />
            <stop offset="1" stopColor={to} />
          </linearGradient>
        ))}
      </defs>
      {drawings[kind]()}
    </svg>
  );
}
