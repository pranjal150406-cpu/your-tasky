import { ArrowUpDown, MessageCircle, UserMinus } from 'lucide-react';
import { useState } from 'react';
import type { TeamMember } from '../types';
import { formatDate } from '../utils/dates';
import Avatar from './Avatar';

/** "today" / "yesterday" / "Dec 15", to read well after "Joined" or "made the team". */
export function when(iso: string): string {
  const d = formatDate(iso);
  return d === 'Today' || d === 'Yesterday' ? d.toLowerCase() : d;
}

export type MemberOrder = 'newest' | 'oldest' | 'name';

const ORDER_KEY = 'tm.memberOrder';
const ORDER_LABELS: Record<MemberOrder, string> = {
  newest: 'Newest joined',
  oldest: 'Oldest joined',
  name: 'Name A–Z',
};

/**
 * The order of the members lists (team page and "all members" page share it).
 * Remembered on this device; each page reads it when it opens, so a change on one shows on the other.
 */
export function useMemberOrder() {
  const [order, setOrder] = useState<MemberOrder>(() => {
    try {
      const saved = localStorage.getItem(ORDER_KEY);
      return saved === 'oldest' || saved === 'name' ? saved : 'newest';
    } catch {
      return 'newest';
    }
  });
  const change = (next: MemberOrder) => {
    setOrder(next);
    try {
      localStorage.setItem(ORDER_KEY, next);
    } catch {
      // Storage blocked: the order still changes, it just isn't remembered.
    }
  };
  return [order, change] as const;
}

/** The members (everyone except the owner) in the chosen order. */
export function sortMembers(people: TeamMember[], order: MemberOrder): TeamMember[] {
  return people
    .filter((m) => m.role !== 'owner')
    .sort((a, b) => {
      if (order === 'name') return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      const diff = Date.parse(a.joinedAt) - Date.parse(b.joinedAt);
      return order === 'oldest' ? diff : -diff;
    });
}

/** The small "Newest joined ▾" menu next to the Members heading. */
export function OrderSelect({ order, onChange }: { order: MemberOrder; onChange: (order: MemberOrder) => void }) {
  return (
    <label className="order-select" title="Order of members">
      <ArrowUpDown size={14} aria-hidden="true" />
      <select className="select" aria-label="Order of members" value={order} onChange={(e) => onChange(e.target.value as MemberOrder)}>
        {(Object.keys(ORDER_LABELS) as MemberOrder[]).map((o) => (
          <option key={o} value={o}>{ORDER_LABELS[o]}</option>
        ))}
      </select>
    </label>
  );
}

/** Asks the owner before removing someone. */
export function confirmRemove(teamName: string, member: TeamMember): boolean {
  return window.confirm(
    `Remove ${member.name} from “${teamName}”?\n\nThe tasks you gave them stay in the team: you can give them to someone else. If they still have the invite link, they could join again (and get those tasks back). Press “New link” on the team page afterwards to stop that.`,
  );
}

/** "● Online". In member rows on phones only the dot on the avatar shows (screen readers still hear "Online"). */
export function OnlineTag() {
  return (
    <span className="online-tag">
      <span className="online-tag-dot" aria-hidden="true" />
      Online
    </span>
  );
}

/** 💬 next to someone: opens your personal chat with them. */
export function ChatWithButton({ name, busy, onClick }: { name: string; busy: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className="icon-btn chat-with-btn"
      onClick={onClick}
      disabled={busy}
      title={`Chat with ${name}`}
      aria-label={`Chat with ${name}`}
    >
      {busy ? <span className="btn-spinner" /> : <MessageCircle size={17} />}
    </button>
  );
}

/**
 * One member: avatar, name ("You" for yourself), when they joined, online or not, a chat button (not on your own
 * row), and a remove button for the owner.
 */
export function MemberRow({
  member,
  isMe,
  online = false,
  onChat,
  chatBusy = false,
  onRemove,
}: {
  member: TeamMember;
  isMe: boolean;
  /** They have the app open right now. */
  online?: boolean;
  /** Opens your personal chat with them. */
  onChat?: () => void;
  /** …which is on its way. */
  chatBusy?: boolean;
  /** Only passed for the owner. */
  onRemove?: () => void;
}) {
  return (
    <li className="member-row">
      <span className="avatar-wrap">
        <Avatar name={member.name} />
        {online && <span className="online-dot" aria-hidden="true" />}
      </span>
      <div className="member-info">
        <strong>
          <span className="member-name">{member.name}</span>
          {isMe && <span className="you-tag">You</span>}
        </strong>
        <span className="muted">Joined {when(member.joinedAt)}</span>
      </div>
      {online && <OnlineTag />}
      {onChat && !isMe && <ChatWithButton name={member.name} busy={chatBusy} onClick={onChat} />}
      {onRemove && (
        <button
          type="button"
          className="icon-btn danger"
          onClick={onRemove}
          title={`Remove ${member.name} from the team`}
          aria-label={`Remove ${member.name} from the team`}
        >
          <UserMinus size={17} />
        </button>
      )}
    </li>
  );
}
