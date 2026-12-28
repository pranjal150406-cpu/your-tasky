import { Plus } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { DmChat } from '../types';
import { initials } from './Avatar';

/** A place on one of the three rings (1 is the smallest), and where on it: how far round, in degrees. */
type Place = [ring: 1 | 2 | 3, at: number];

/** The people's places: whoever wrote last is the nearest to the middle. */
const PEOPLE: Place[] = [[1, 225], [2, 315], [2, 75], [3, 150], [3, 294], [3, 78]];
/** What goes round with them. */
const TOYS: [toy: string, ...Place][] = [['👋', 1, 45], ['🎉', 2, 195], ['💬', 3, 222], ['❤️', 3, 6]];

interface Props {
  /** Your personal chats, newest message first (null: they couldn't be loaded, or are still on their way: `coming`). */
  chats: DmChat[] | null;
  coming: boolean;
  /** Who's online now. */
  online: ReadonlySet<string>;
  onPick: (chat: DmChat) => void;
  /** "New chat" (none: the app runs without accounts, so there's nobody to write to). */
  onNew?: () => void;
}

/** Something on a ring, going round with it. It stays upright (styles.css, `orbit-round`). */
function Arm({ place: [ring, at], as: Tag = 'span', children }: { place: Place; as?: 'span' | 'li'; children: ReactNode }) {
  return (
    <Tag className={`orbit-arm on-${ring}`} style={{ '--at': `${at}deg` } as CSSProperties}>
      {children}
    </Tag>
  );
}

/**
 * The empty side of the Chats page (picked by the user from three moving pictures, 27 Dec 2026): the people you chat
 * with go round slowly, and a press on a face opens that chat. Come to a face with the mouse or the keyboard and
 * everyone waits for you, and its name shows. Only drawn on computers: phones show the list or a chat (styles.css).
 */
export default function ChatOrbit({ chats, coming, online, onPick, onNew }: Props) {
  // Everyone keeps their place while you look: a new message changes the order in the list, but nobody jumps to another
  // ring. Someone new gets a place that's still free.
  const [ids, setIds] = useState<string[]>([]);
  const there = (chats ?? []).filter((c) => !c.otherGone);
  const stay = ids.filter((id) => there.some((c) => c.id === id));
  const come = there.filter((c) => !ids.includes(c.id)).slice(0, PEOPLE.length - stay.length);
  if (come.length > 0 || stay.length < ids.length) setIds([...stay, ...come.map((c) => c.id)]);
  const people = stay.map((id) => there.find((c) => c.id === id)!);
  const colours = [...stay].sort(); // (not by place: so each keeps their colour when, next time, someone else wrote last)

  // Everyone's round has the same start, also for who comes in later: starting their own, they could end up right on top
  // of somebody else on the same ring. (Left to the browser, a round starts once it's drawn, sooner for one than another.)
  const orbit = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const [first, ...others] = [...orbit.current!.querySelectorAll('.orbit-arm')].flatMap((arm) => arm.getAnimations());
    if (!first) return; // nothing goes round: less motion set on the device, or a phone
    const waiting = first.playState === 'paused'; // you're at a face
    if (!waiting) first.startTime ??= document.timeline.currentTime;
    for (const round of others) {
      if (waiting) round.currentTime = first.currentTime;
      else round.startTime = first.startTime;
    }
  }, [ids]);

  return (
    <>
      <div ref={orbit} className="orbit">
        <div aria-hidden="true">
          <span className="orbit-ring on-1" />
          <span className="orbit-ring on-2" />
          <span className="orbit-ring on-3" />
          <span className="orbit-wave" />
          <span className="orbit-wave late" />
          <span className="orbit-sun">
            <svg viewBox="0 0 48 48">
              <path
                d="M12 7h24a9 9 0 0 1 9 9v11a9 9 0 0 1-9 9H23l-9 7.5V36h-2a9 9 0 0 1-9-9V16a9 9 0 0 1 9-9Z"
                fill="#fff"
              />
            </svg>
            {/* (Not drawn in the picture: moving in there, they'd make the browser lay out the page again at every step.) */}
            <span className="orbit-dots">
              <i />
              <i />
              <i />
            </span>
          </span>
          {TOYS.map(([toy, ...place]) => (
            <Arm key={toy} place={place}>
              <span className="orbit-toy">{toy}</span>
            </Arm>
          ))}
          {/* The places nobody has yet: small coloured balls. */}
          {PEOPLE.slice(people.length).map((place) => (
            <Arm key={place.join()} place={place}>
              <span className="orbit-ball" />
            </Arm>
          ))}
        </div>
        {people.length > 0 && (
          <ul aria-label="People you chat with">
            {people.map((c, i) => {
              const isOnline = Boolean(c.otherId && online.has(c.otherId));
              return (
                <Arm key={c.id} as="li" place={PEOPLE[i]}>
                  <button
                    type="button"
                    className={`orbit-face face-${colours.indexOf(c.id) + 1}`}
                    style={{ '--nth': i } as CSSProperties}
                    onClick={() => onPick(c)}
                    aria-label={`${c.otherName}${isOnline ? ', online' : ''}${c.unread ? `, ${c.unread} new` : ''}`}
                  >
                    <span className="orbit-disc">{initials(c.otherName) || '?'}</span>
                    {isOnline && <span className="online-dot" />}
                    {/* (By its key it's a new one each time it changes: so it pops.) */}
                    {c.unread > 0 && <span key={c.unread} className="orbit-count">{c.unread > 99 ? '99+' : c.unread}</span>}
                    <span className="orbit-name">{c.otherName}</span>
                  </button>
                </Arm>
              );
            })}
          </ul>
        )}
      </div>
      <h2 className="orbit-title">{people.length > 0 || chats === null ? 'Pick a chat' : 'Say hello!'}</h2>
      <p>{people.length > 0 ? 'press a face, or start a new one' : coming ? 'your people are on their way…' : 'start a chat with someone in your teams'}</p>
      {onNew && (
        <button type="button" className="btn btn-primary orbit-new" onClick={onNew} aria-haspopup="dialog">
          <Plus size={17} />
          <span>New chat</span>
        </button>
      )}
    </>
  );
}
