import { ArrowLeft, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useOnline } from '../hooks/usePresence';
import { useTeamDetails } from '../hooks/useTeams';
import { teamService } from '../services/teams';
import type { Team, TeamMember, User } from '../types';
import { confirmRemove, MemberRow, OrderSelect, sortMembers, useMemberOrder } from './MemberList';
import PageBody from './PageBody';
import { MembersSkeleton } from './Skeletons';

interface Props {
  user: User;
  team: Team;
  /** Reloads the list of teams (the member count in the heading). */
  onTeamsChanged: () => Promise<void>;
  /** Opens your personal chat with someone (💬 on their row). */
  onChatWith?: (userId: string) => Promise<void>;
}

/**
 * /team/<id>/members: every member, one per line, opened from "See all … members" on the team page.
 * Only members: the owner has their own box on the team page.
 */
export default function TeamMembersPage({ user, team, onTeamsChanged, onChatWith }: Props) {
  const isOwner = team.role === 'owner';
  const { members, setMembers, error, setError, reload } = useTeamDetails(team.id, false);
  const [order, setOrder] = useMemberOrder();
  const sorted = members ? sortMembers(members, order) : [];
  const online = useOnline(sorted.map((m) => m.userId));
  const [chatting, setChatting] = useState<string | null>(null);

  async function chatWith(member: TeamMember) {
    setChatting(member.userId);
    setError('');
    try {
      await onChatWith!(member.userId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The chat couldn’t be opened.');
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
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      void reload();
    }
  }

  return (
    <PageBody>
      <Link to={`/team/${team.id}`} className="back-link">
        <ArrowLeft size={16} />
        <span>Back to {team.name}</span>
      </Link>

      {error && (
        <div className="form-error page-error" role="alert">
          <span>{error}</span>
          <button type="button" className="icon-btn" onClick={() => setError('')} aria-label="Dismiss">
            <X size={16} />
          </button>
        </div>
      )}

      <section className="team-card" aria-labelledby="all-members-title">
        <div className="people-head">
          <h2 id="all-members-title" className="team-card-title">
            Members <span className="team-count">{members ? sorted.length : '…'}</span>
          </h2>
          {(members ? sorted.length : team.memberCount - 1) > 1 && <OrderSelect order={order} onChange={setOrder} />}
        </div>
        {!members ? (
          <MembersSkeleton n={Math.min(team.memberCount - 1, 12)} page />
        ) : sorted.length === 0 ? (
          <p className="team-empty-note">Nobody has joined yet.</p>
        ) : (
          <ul className="member-list" aria-labelledby="all-members-title">
            {sorted.map((m) => (
              <MemberRow
                key={m.userId}
                member={m}
                isMe={m.userId === user.id}
                online={online.has(m.userId)}
                onChat={onChatWith ? () => void chatWith(m) : undefined}
                chatBusy={chatting === m.userId}
                onRemove={isOwner ? () => void removeMember(m) : undefined}
              />
            ))}
          </ul>
        )}
      </section>
    </PageBody>
  );
}
