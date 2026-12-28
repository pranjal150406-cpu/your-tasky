import { useId } from 'react';

/** The hand he points with, on the button's side (degrees: 0 is right, 90 down). `rest`: the other one hangs down. */
const RIGHT = { x: 81, y: 47, rest: 52 };
const LEFT = { x: 15, y: 50, rest: 130 };
const between = (v: number, low: number, high: number) => Math.max(low, Math.min(v, high));

/**
 * Both arms' angles, for a button that's this way (-180 to 180). Straight up: his right hand, a little outwards.
 * No button yet: both hang down.
 */
function arms(towards: number | undefined) {
  if (towards === undefined) return { right: RIGHT.rest, left: LEFT.rest };
  const right = Math.abs(towards) <= 100;
  if (right) return { right: between(towards, -74, 60), left: LEFT.rest };
  return { right: RIGHT.rest, left: between((towards + 360) % 360, 120, 250) };
}

/**
 * Tasky: the app's logo come alive (picked by the user 28 Dec 2026, for the tour). The square and its colours are the
 * logo's, in both modes, and his smile is its tick. He looks and points towards the button he's talking about, or only
 * looks somewhere (`looks`), or waves; `cheer`: both hands up. He breathes and blinks by himself (styles.css).
 */
export default function Tasky({ towards, looks, waves = false, cheer = false }: { towards?: number; looks?: number; waves?: boolean; cheer?: boolean }) {
  const id = useId();
  const arm = cheer ? { right: -58, left: 238 } : waves ? { right: -58, left: LEFT.rest } : arms(towards);
  const eyes = cheer ? -90 : (towards ?? looks);
  const way = ((eyes ?? 0) * Math.PI) / 180;
  const far = eyes === undefined ? 0 : 3.6; // how far his eyes turn that way
  const pointing = cheer || towards === undefined ? null : Math.abs(towards) <= 100 ? 'right' : 'left';
  const Arm = ({ side, at }: { side: 'left' | 'right'; at: { x: number; y: number } }) => (
    <g className={`tasky-arm ${side} ${side === pointing ? 'pointing' : ''}`} style={{ transform: `translate(${at.x}px, ${at.y}px) rotate(${arm[side]}deg)` }}>
      <g className="tasky-hand">
        <path d={`M0 0Q11 ${side === 'right' ? 5 : -5} 20 0`} />
        <circle cx="21.5" r="5.2" />
      </g>
    </g>
  );
  return (
    <svg className={`tasky ${cheer ? 'cheer' : ''} ${waves ? 'waves' : ''}`} viewBox="0 0 96 96" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop className="tasky-1" />
          <stop className="tasky-2" offset="0.55" />
          <stop className="tasky-3" offset="1" />
        </linearGradient>
      </defs>
      <path className="tasky-legs" d="M37 76V88H30.5M59 76V88H65.5" />
      {Arm({ side: 'left', at: LEFT })}
      {Arm({ side: 'right', at: RIGHT })}
      <rect x="13" y="13" width="70" height="68" rx="21" fill={`url(#${id})`} />
      <path className="tasky-shine" d="M22 34a14 14 0 0 1 12-13" />
      <g className="tasky-eyes">
        <circle cx="37" cy="40" r="9.6" fill="#fff" />
        <circle cx="61" cy="40" r="9.6" fill="#fff" />
        <g className="tasky-look" style={{ transform: `translate(${(Math.cos(way) * far).toFixed(2)}px, ${(Math.sin(way) * far).toFixed(2)}px)` }}>
          <circle cx="37" cy="40" r="5" fill="#1f1b3a" />
          <circle cx="61" cy="40" r="5" fill="#1f1b3a" />
          <circle cx="38.8" cy="38" r="1.7" fill="#fff" />
          <circle cx="62.8" cy="38" r="1.7" fill="#fff" />
        </g>
      </g>
      <g className="tasky-cheeks">
        <circle cx="24.5" cy="54" r="4.6" />
        <circle cx="73" cy="53" r="4.6" />
      </g>
      <path className="tasky-smile" d="M36 60.5l9 8.2L63 56" />
    </svg>
  );
}

/** Only his face, the size of an icon: on the buttons that bring him back. */
export function TaskyFace({ size = 20 }: { size?: number }) {
  const id = useId();
  return (
    <svg className="tasky-face" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop className="tasky-1" />
          <stop className="tasky-2" offset="0.55" />
          <stop className="tasky-3" offset="1" />
        </linearGradient>
      </defs>
      <rect x="0.5" y="0.5" width="23" height="23" rx="7" fill={`url(#${id})`} />
      <circle cx="8" cy="9.3" r="2.9" fill="#fff" />
      <circle cx="16" cy="9.3" r="2.9" fill="#fff" />
      <circle cx="8.6" cy="9" r="1.5" fill="#1f1b3a" />
      <circle cx="16.6" cy="9" r="1.5" fill="#1f1b3a" />
      <path d="M8 16l3.2 2.9L17 14.6" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
