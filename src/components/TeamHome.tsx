import { ChevronRight, ClipboardCheck, Link2, Pencil, Plus, UsersRound, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useSteady } from '../hooks/useShapes';
import type { Team, User } from '../types';
import Avatar, { initials } from './Avatar';
import OverviewIcon from './OverviewIcons';
import PageBody from './PageBody';
import { TeamsSkeleton } from './Skeletons';

const STEPS: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: UsersRound, title: 'Make a team', text: 'You’re its owner, so you’re the one who gives the tasks.' },
  { icon: Link2, title: 'Share the invite link', text: 'Friends join with an account, with Google, or as a guest.' },
  { icon: ClipboardCheck, title: 'Give tasks, check the work', text: 'They submit when they’re finished. You mark it Done or send it back.' },
];

interface Props {
  user: User;
  /** null while loading. */
  teams: Team[] | null;
  /** How many there were the last time the app was open here (null: not known). */
  teamsBefore: number | null;
  /** What needs you (TeamWaiting), above your teams. */
  waiting: ReactNode;
  onNewTeam: () => void;
  onEditName: () => void;
}

/** Team mode's start page (/team): what's waiting for you and your teams, or how it works and a button to make the first one. */
export default function TeamHome({ user, teams: loaded, teamsBefore, waiting, onNewTeam, onEditName }: Props) {
  const teams = useSteady(loaded);
  const none = (teams?.length ?? teamsBefore) === 0; // (none the last time: then this page has nothing to wait for)
  return (
    <PageBody>
      {!none && waiting}
      {none ? (
        <section className="team-card" aria-labelledby="team-how">
          <h2 id="team-how" className="team-card-title">How Team mode works</h2>
          <ol className="team-steps">
            {STEPS.map(({ icon: Icon, title, text }) => (
              <li key={title} className="team-step">
                <span className="team-step-icon">
                  <Icon size={18} />
                </span>
                <div>
                  <strong>{title}</strong>
                  <p>{text}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="team-start">
            <button type="button" className="btn btn-primary" onClick={onNewTeam}>
              <Plus size={17} />
              <span>Make your first team</span>
            </button>
            <span className="muted">Got an invite link from a friend? Just open it.</span>
          </div>
        </section>
      ) : teams === null ? (
        <TeamsSkeleton n={Math.min(teamsBefore ?? 2, 6)} />
      ) : (
        <section className="team-card" aria-labelledby="team-list-title">
          <h2 id="team-list-title" className="team-card-title">
            Your teams <span className="team-count">{teams.length}</span>
          </h2>
          <ul className="team-grid">
            {teams.map((t) => (
              <li key={t.id}>
                <Link to={`/team/${t.id}`} className="team-tile">
                  <span className="team-badge" aria-hidden="true">{initials(t.name) || '?'}</span>
                  <span className="team-tile-info">
                    <strong>{t.name}</strong>
                    <span className="muted">
                      {t.role === 'owner' ? 'You own it' : `${t.ownerName}’s team`} · {t.memberCount}{' '}
                      {t.memberCount === 1 ? 'person' : 'people'}
                    </span>
                  </span>
                  {t.role === 'owner' && (
                    <span className="team-tile-crown" aria-hidden="true">
                      <OverviewIcon kind="crown" />
                    </span>
                  )}
                  <ChevronRight size={18} className="team-tile-arrow" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="team-card team-name" aria-labelledby="team-name-title">
        <Avatar name={user.name} size="lg" />
        <div className="team-name-info">
          <h2 id="team-name-title" className="label">Your teammates see you as</h2>
          <strong className="team-name-value">{user.name}</strong>
          {user.name === 'Guest' && (
            <span className="team-name-tip">Add your real name, so the team owner knows who you are.</span>
          )}
        </div>
        <button type="button" className="btn btn-ghost" onClick={onEditName}>
          <Pencil size={15} />
          <span>Change name</span>
        </button>
      </section>
    </PageBody>
  );
}
