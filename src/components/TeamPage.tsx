import { ArrowRight, Check, Copy, Crown, Link2, LogOut, MessageCircle, Pencil, RefreshCw, Share2, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useBackCloses } from '../hooks/useBackCloses';
import { useOnline } from '../hooks/usePresence';
import { useTeamDetails } from '../hooks/useTeams';
import { taskFileService } from '../services/taskFiles';
import { inviteUrl, teamService } from '../services/teams';
import type { Team, TeamInvite, TeamMember, User } from '../types';
import { initials } from './Avatar';
import HandOverModal from './HandOverModal';
import { confirmRemove, MemberRow, OnlineTag, OrderSelect, sortMembers, useMemberOrder, when } from './MemberList';
import PageBody from './PageBody';
import { InviteSkeleton, MembersSkeleton } from './Skeletons';
import TeamNameModal from './TeamNameModal';

/** How many members the team page shows; the rest are on the "all members" page. */
const PREVIEW_COUNT = 3;

const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong.');

interface Props {
  user: User;
  team: Team;
  /** Reloads the list of teams (after a rename, someone leaving, …). */
  onTeamsChanged: () => Promise<void>;
  /** Opens your personal chat with someone in the team (💬 next to them). */
  onChatWith?: (userId: string) => Promise<void>;
  /** The team's tasks (drawn by TasksPage, which also has the task windows). They come first on the page. */
  tasks: ReactNode;
}

/** One team: its tasks, the people in it, its invite link (owner), and rename / delete / leave. */
export default function TeamPage({ user, team, onTeamsChanged, onChatWith, tasks }: Props) {
  const navigate = useNavigate();
  const isOwner = team.role === 'owner';
  const { members, setMembers, invite, setInvite, error, setError, reload } = useTeamDetails(team.id, isOwner);
  const [renaming, setRenaming] = useState(false);
  const [handingOver, setHandingOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [order, setOrder] = useMemberOrder();
  const owner = members?.find((m) => m.role === 'owner');
  const ownerName = owner?.name ?? team.ownerName;
  const sorted = members ? sortMembers(members, order) : [];
  const shown = sorted.slice(0, PREVIEW_COUNT);
  const memberCount = members ? sorted.length : Math.max(team.memberCount - 1, 0);
  const others = sorted.filter((m) => m.role === 'member'); // who the team can be handed to
  // Online dots for the people on screen: the owner and the members shown here.
  const online = useOnline([team.ownerId, ...shown.map((m) => m.userId)]);
  const ownerOnline = online.has(team.ownerId);
  const [chatting, setChatting] = useState<string | null>(null); // a chat on its way to opening
  // Back (the phone's back button or gesture) closes the Hand over or Rename window, not the page under it
  // (Team pages review #1). The window may stay open (it's saving): then it says so.
  const closeHandOver = useRef<(() => boolean) | null>(null);
  const closeRename = useRef<(() => boolean) | null>(null);
  useBackCloses('handOver', handingOver, () => {
    if (closeHandOver.current) return closeHandOver.current();
    setHandingOver(false);
    return true;
  });
  useBackCloses('renameTeam', renaming, () => {
    if (closeRename.current) return closeRename.current();
    setRenaming(false);
    return true;
  });

  async function chatWith(userId: string) {
    setChatting(userId);
    setError('');
    try {
      await onChatWith!(userId);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setChatting(null);
    }
  }

  async function removeMember(member: TeamMember) {
    if (!confirmRemove(team.name, member)) return;
    try {
      await teamService!.removeMember(team.id, member.userId);
      setMembers((prev) => prev?.filter((m) => m.userId !== member.userId) ?? prev);
      void onTeamsChanged();
    } catch (err) {
      setError(errorText(err));
      void reload();
    }
  }

  async function leave() {
    if (
      !window.confirm(
        `Leave “${team.name}”?\n\nTo come back, you’ll need the invite link again. The tasks ${team.ownerName} gave you stay in the team, and are yours again if you come back.`,
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await teamService!.removeMember(team.id, user.id);
      await onTeamsChanged();
      navigate('/team', { replace: true });
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  async function deleteTeam() {
    const others = (members?.length ?? team.memberCount) - 1;
    const who = others > 0 ? `${others} other ${others === 1 ? 'person' : 'people'} will lose access too. ` : '';
    if (!window.confirm(`Delete “${team.name}”?\n\n${who}This can’t be undone.`)) return;
    setBusy(true);
    try {
      // The files of the team's tasks first: the database can't remove stored files by itself.
      await taskFileService?.removeStored({ teamId: team.id });
      await teamService!.remove(team.id);
      await onTeamsChanged();
      navigate('/team', { replace: true });
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <PageBody>
      {error && (
        <div className="form-error page-error" role="alert">
          <span>{error}</span>
          <button type="button" className="icon-btn" onClick={() => setError('')} aria-label="Dismiss">
            <X size={16} />
          </button>
        </div>
      )}

      {/* Tasks first: they're what you come here for (decided 18 Dec 2026). */}
      {tasks}

      {/* The owner on the left (on top on phones), the members on the right. */}
      <section className="team-card team-people" aria-label="People in this team">
        <div className="owner-box">
          <span className="owner-avatar">
            <span className="avatar avatar-xl" aria-hidden="true">{initials(ownerName) || '?'}</span>
            <span className="owner-crown" aria-hidden="true">
              <Crown size={15} />
            </span>
            {ownerOnline && <span className="online-dot" aria-hidden="true" />}
          </span>
          <span className="owner-label">
            <Crown size={13} aria-hidden="true" />
            Team owner
          </span>
          <strong className="owner-name">
            <span>{ownerName}</span>
            {isOwner && <span className="you-tag">You</span>}
          </strong>
          <span className="owner-sub">Made the team {when(team.createdAt)}</span>
          {/* The one place to hand the team over (picked from a preview, 18 Dec 2026). Only once someone else is in it. */}
          {isOwner && others.length > 0 && (
            <button type="button" className="btn btn-ghost btn-sm owner-handover" onClick={() => setHandingOver(true)} disabled={busy}>
              <Crown size={14} />
              <span>Hand over</span>
            </button>
          )}
          {/* A member's way to write to the owner (picked from pictures, 21 Dec 2026: 💬 next to people). */}
          {!isOwner && onChatWith && (
            <button
              type="button"
              className="btn btn-ghost btn-sm owner-chat"
              onClick={() => void chatWith(team.ownerId)}
              disabled={chatting === team.ownerId}
              aria-label={`Chat with ${ownerName}`}
            >
              {chatting === team.ownerId ? <span className="btn-spinner" /> : <MessageCircle size={14} />}
              <span>Chat</span>
            </button>
          )}
          {ownerOnline && <OnlineTag />}
        </div>

        <div className="people-members">
          <div className="people-head">
            <h2 id="team-members-title" className="team-card-title">
              Members <span className="team-count">{memberCount}</span>
            </h2>
            {memberCount > 1 && <OrderSelect order={order} onChange={setOrder} />}
          </div>
          {!members ? (
            <MembersSkeleton n={Math.min(memberCount, PREVIEW_COUNT)} />
          ) : sorted.length === 0 ? (
            <p className="team-empty-note">
              {isOwner
                ? 'Nobody has joined yet. Send the invite link below to the people you want in the team.'
                : 'Nobody has joined yet.'}
            </p>
          ) : (
            <ul className="member-list" aria-labelledby="team-members-title">
              {shown.map((m) => (
                <MemberRow
                  key={m.userId}
                  member={m}
                  isMe={m.userId === user.id}
                  online={online.has(m.userId)}
                  onChat={onChatWith ? () => void chatWith(m.userId) : undefined}
                  chatBusy={chatting === m.userId}
                  onRemove={isOwner ? () => void removeMember(m) : undefined}
                />
              ))}
            </ul>
          )}
          {sorted.length > PREVIEW_COUNT && (
            <Link to={`/team/${team.id}/members`} className="btn btn-ghost see-all">
              <span>See all {sorted.length} members</span>
              <ArrowRight size={16} className="btn-arrow" />
            </Link>
          )}
        </div>
      </section>

      {/* The invite link sits near the bottom: the people come first (decided 17 Dec 2026). */}
      {isOwner && !invite && !members && <InviteSkeleton />}
      {isOwner && invite && (
        <InviteCard team={team} invite={invite} onChange={setInvite} onError={setError} />
      )}

      <section className="team-card team-settings" aria-label="Team settings">
        {isOwner ? (
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setRenaming(true)} disabled={busy}>
              <Pencil size={15} />
              <span>Rename team</span>
            </button>
            <button type="button" className="btn btn-ghost btn-danger-ghost" onClick={() => void deleteTeam()} disabled={busy}>
              <Trash2 size={15} />
              <span>Delete team</span>
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-ghost btn-danger-ghost" onClick={() => void leave()} disabled={busy}>
            <LogOut size={15} />
            <span>Leave team</span>
          </button>
        )}
      </section>

      {handingOver && (
        <HandOverModal
          team={team}
          members={others}
          closeRef={closeHandOver}
          onClose={() => setHandingOver(false)}
          onDone={async () => {
            await onTeamsChanged(); // you're a member now: the page redraws as a member's
            await reload();
          }}
        />
      )}

      {renaming && (
        <TeamNameModal
          initialName={team.name}
          closeRef={closeRename}
          onSave={async (name) => {
            await teamService!.rename(team.id, name);
            await onTeamsChanged();
          }}
          onClose={() => setRenaming(false)}
        />
      )}
    </PageBody>
  );
}

/** The owner's invite link: copy, share, switch off, or replace with a new one. */
function InviteCard({
  team,
  invite,
  onChange,
  onError,
}: {
  team: Team;
  invite: TeamInvite;
  onChange: (invite: TeamInvite) => void;
  onError: (message: string) => void;
}) {
  const url = inviteUrl(invite.code);
  const [copied, setCopied] = useState(false);
  const [working, setWorking] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // From "Invite someone" in New chat: this card comes into view and glows, its button ready to press.
  const pointedAt = useLocation().hash === '#invite';
  const cardRef = useRef<HTMLElement>(null);
  const copyRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!pointedAt) return;
    cardRef.current?.scrollIntoView({ block: 'center' });
    copyRef.current?.focus({ preventScroll: true });
  }, [pointedAt]);
  const copiedTimer = useRef<number>(undefined);
  const canShare = typeof navigator.share === 'function';

  useEffect(() => () => window.clearTimeout(copiedTimer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Clipboard blocked: select the link so Ctrl+C / long-press works.
      inputRef.current?.select();
      return;
    }
    setCopied(true);
    window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => setCopied(false), 2000);
  }

  async function share() {
    try {
      await navigator.share({ title: team.name, text: `Join my team “${team.name}” on Your Tasky:`, url });
    } catch {
      // Closed the share sheet: nothing to do.
    }
  }

  async function toggle() {
    const enabled = !invite.enabled;
    onChange({ ...invite, enabled }); // flip straight away; undo if the server says no
    try {
      await teamService!.setInviteEnabled(team.id, enabled);
    } catch (err) {
      onChange(invite);
      onError(errorText(err));
    }
  }

  async function makeNew() {
    if (!window.confirm('Make a new invite link?\n\nThe old link stops working. People already in the team stay in it.')) return;
    setWorking(true);
    try {
      const code = await teamService!.newInvite(team.id);
      onChange({ code, enabled: true });
    } catch (err) {
      onError(errorText(err));
    } finally {
      setWorking(false);
    }
  }

  return (
    <section ref={cardRef} className={`team-card invite-card ${invite.enabled ? '' : 'off'} ${pointedAt ? 'flash' : ''}`} aria-labelledby="invite-title">
      <h2 id="invite-title" className="team-card-title">
        <Link2 size={17} />
        <span>Invite people</span>
      </h2>
      <p className="invite-intro muted">
        {invite.enabled ? (
          <>
            Anyone with this link can join <strong>{team.name}</strong>. Send it on WhatsApp or wherever you chat.
          </>
        ) : (
          <>The link is switched off: nobody new can join. People already in the team stay in it.</>
        )}
      </p>

      <div className="invite-row">
        <input
          ref={inputRef}
          className="input invite-input"
          value={url}
          readOnly
          aria-label="Invite link"
          disabled={!invite.enabled}
          onFocus={(e) => e.currentTarget.select()}
        />
        <button ref={copyRef} type="button" className="btn btn-primary" onClick={() => void copy()} disabled={!invite.enabled}>
          {copied ? <Check size={16} /> : <Copy size={16} />}
          <span>{copied ? 'Copied!' : 'Copy link'}</span>
        </button>
        {canShare && (
          <button type="button" className="btn btn-ghost" onClick={() => void share()} disabled={!invite.enabled}>
            <Share2 size={16} />
            <span>Share</span>
          </button>
        )}
      </div>

      <div className="invite-controls">
        <label className="switch">
          <input type="checkbox" role="switch" checked={invite.enabled} onChange={() => void toggle()} />
          <span className="switch-track" aria-hidden="true" />
          <span>{invite.enabled ? 'Link is on' : 'Link is off'}</span>
        </label>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void makeNew()} disabled={working}>
          {working ? <span className="btn-spinner" /> : <RefreshCw size={14} />}
          <span>New link</span>
        </button>
      </div>
    </section>
  );
}
