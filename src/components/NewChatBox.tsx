import { Search, UserPlus } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useOnline } from '../hooks/usePresence';
import { useSteady } from '../hooks/useShapes';
import { dmService } from '../services/dmChat';
import type { DmPerson, Team } from '../types';
import Avatar, { initials } from './Avatar';
import { PeopleSkeleton } from './Skeletons';

/** Space between the + and the box (its arrow is in there), and between the box and the edges around it. */
const GAP = 10;
const EDGE = 8;
/** The search box shows once there are more people than this. */
const SEARCH_FROM = 5;
/** Green dots for this many people at most: each one is a live connection of its own (services/presence.ts). */
const DOTS_MOST = 50;

interface Props {
  /** The + it opens under. */
  button: RefObject<HTMLButtonElement | null>;
  /** The teams you own: you can invite people to them. */
  ownedTeams: Team[];
  /** Opens your chat with this person. Throws why it couldn't. */
  onPick: (person: DmPerson) => Promise<void>;
  onClose: () => void;
  /** The box is a step in the history (Back closes it, see useBackCloses): "Invite someone" takes that step's place. */
  replace: boolean;
}

/**
 * "New chat": everyone in a team with you, in a small box under the + (picked by the user from pictures, 27 Dec 2026).
 * It's only as tall as it needs; the list of chats stays in its place behind it, dimmed (ChatPage.tsx). A press outside,
 * Esc or Back closes it. It's put in <body>, so it also fits next to a list you made thin.
 */
export default function NewChatBox({ button, ownedTeams, onPick, onClose, replace }: Props) {
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [place, setPlace] = useState<CSSProperties>({});
  const [loaded, setPeople] = useState<DmPerson[] | null>(null);
  const people = useSteady(loaded);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [whichTeam, setWhichTeam] = useState(false); // "Invite someone" pressed, with several teams of your own
  const online = useOnline((people ?? []).slice(0, DOTS_MOST).map((p) => p.id));
  const touch = useMediaQuery('(hover: none) and (pointer: coarse)');

  useEffect(() => {
    let live = true;
    dmService!.people().then(
      (list) => live && setPeople(list),
      (err: unknown) => {
        if (!live) return;
        setError(err instanceof Error ? err.message : 'Couldn’t load the people in your teams.');
        setPeople([]);
      },
    );
    return () => {
      live = false;
    };
  }, []);

  // Under the +, over the list of chats. Where the list is thinner than the box, from the list's left edge.
  useLayoutEffect(() => {
    const put = () => {
      if (!button.current || !box.current) return;
      const plus = button.current.getBoundingClientRect();
      if (!plus.width) return onClose(); // (a tablet turned upright: now there's only the open chat)
      const list = button.current.closest('.chat-list')!.getBoundingClientRect();
      const width = box.current.offsetWidth;
      const left = Math.min(Math.max(plus.right + EDGE - width, list.left + EDGE), window.innerWidth - EDGE - width);
      const top = plus.bottom + GAP;
      setPlace({ left, top, maxHeight: window.innerHeight - top - EDGE, '--arrow': `${plus.left + plus.width / 2 - left}px` } as CSSProperties);
    };
    put();
    window.addEventListener('resize', put);
    return () => window.removeEventListener('resize', put);
  }, [button]);

  // The keyboard is in the box while it's open, and back on the + when it closes (not when that opened a chat).
  useLayoutEffect(() => {
    const el = box.current!;
    const plus = button.current;
    el.focus({ preventScroll: true });
    return () => {
      if (el.contains(document.activeElement)) plus?.focus({ preventScroll: true });
    };
  }, [button]);
  // Once the people are there: in the search box (not on touch, where a keyboard would come up), or on the first one.
  useEffect(() => {
    if (!people || document.activeElement !== box.current) return;
    const first = search.current ? !touch && search.current : box.current!.querySelector<HTMLElement>('.new-chat-row');
    if (first) first.focus({ preventScroll: true });
  }, [people, touch]);

  async function pick(person: DmPerson) {
    setBusy(person.id);
    setError('');
    try {
      await onPick(person);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The chat couldn’t be opened.');
      setBusy(null);
    }
  }

  const q = query.trim().toLowerCase();
  const shown = (people ?? []).filter((p) => !q || p.name.toLowerCase().includes(q) || p.teams.toLowerCase().includes(q));

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation(); // (not the chat behind it too)
      onClose();
      return;
    }
    // Tab and the arrow keys go round in the box.
    const step = e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey) ? 1 : e.key === 'ArrowUp' || e.key === 'Tab' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const items = [...box.current!.querySelectorAll<HTMLElement>('input, a, button:enabled')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[at < 0 && step < 0 ? items.length - 1 : (at + step + items.length) % items.length]?.focus();
  };

  return createPortal(
    // The clear sheet behind the box takes a press outside, so it only closes the box.
    // preventDefault on mousedown: the keyboard stays in the box until then.
    <div
      className="new-chat-sheet"
      onMouseDown={(e) => e.target === e.currentTarget && e.preventDefault()}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div ref={box} className="new-chat" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} style={place} onKeyDown={onKeyDown}>
        <h3 id={titleId}>New chat</h3>
        {people && people.length > SEARCH_FROM && (
          <label className="search new-chat-search">
            <Search size={16} />
            <input
              ref={search}
              placeholder="Search people"
              aria-label="Search people"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && q && shown[0] && !busy && void pick(shown[0])}
            />
          </label>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        {people === null ? (
          <PeopleSkeleton />
        ) : people.length === 0 ? (
          !error && <p className="new-chat-none">Nobody to chat with yet. You can chat with anyone who is in a team with you.</p>
        ) : shown.length === 0 ? (
          <p className="new-chat-none">Nobody called “{query.trim()}” in your teams.</p>
        ) : (
          <ul aria-label="People in your teams">
            {shown.map((p) => (
              <li key={p.id}>
                <button type="button" className="new-chat-row" onClick={() => void pick(p)} disabled={busy !== null} title={`Chat with ${p.name}`}>
                  <span className="avatar-wrap">
                    <Avatar name={p.name} />
                    {online.has(p.id) && <span className="online-dot" aria-hidden="true" />}
                  </span>
                  <span className="new-chat-who">
                    <b>{p.name}</b>
                    <small>
                      <span>{p.teams}</span>
                      {online.has(p.id) && ' · online'}
                    </small>
                  </span>
                  {busy === p.id && <span className="btn-spinner" />}
                </button>
              </li>
            ))}
          </ul>
        )}
        {/* Only a team's owner has its invite link. It's on the team's page. */}
        {ownedTeams.length > 0 && (
          <div className="new-chat-invite">
            {ownedTeams.length === 1 ? (
              <Link to={`/team/${ownedTeams[0].id}#invite`} replace={replace} className="new-chat-row" title={`Invite someone to ${ownedTeams[0].name}`}>
                <UserPlus size={20} />
                <span>Invite someone</span>
              </Link>
            ) : (
              <button type="button" className="new-chat-row" aria-expanded={whichTeam} onClick={() => setWhichTeam(!whichTeam)}>
                <UserPlus size={20} />
                <span>Invite someone{whichTeam && ' to…'}</span>
              </button>
            )}
            {whichTeam &&
              ownedTeams.map((t) => (
                <Link key={t.id} to={`/team/${t.id}#invite`} replace={replace} className="new-chat-row">
                  <span className="team-dot" aria-hidden="true">{initials(t.name) || '?'}</span>
                  <span>{t.name}</span>
                </Link>
              ))}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
