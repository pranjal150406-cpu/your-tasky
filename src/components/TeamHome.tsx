import { ClipboardCheck, Link2, Pencil, Sparkles, UsersRound, type LucideIcon } from 'lucide-react';
import type { User } from '../types';
import Avatar from './Avatar';

const STEPS: { icon: LucideIcon; title: string; text: string }[] = [
  { icon: UsersRound, title: 'Make a team', text: 'You’re its owner, so you’re the one who gives the tasks.' },
  { icon: Link2, title: 'Share the invite link', text: 'Friends join with an account, with Google, or as a guest.' },
  { icon: ClipboardCheck, title: 'Give tasks, check the work', text: 'They submit when they’re finished. You mark it Done or send it back.' },
];

/** Team mode's start page (Team mode step 1: teams themselves arrive in step 2). */
export default function TeamHome({ user, onEditName }: { user: User; onEditName: () => void }) {
  return (
    <div className="team-home">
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
        <p className="team-soon">
          <Sparkles size={16} />
          <span>Making a team is coming in the next update.</span>
        </p>
      </section>

      <section className="team-card team-name" aria-labelledby="team-name-title">
        <Avatar name={user.name} size="lg" />
        <div className="team-name-info">
          <h2 id="team-name-title" className="label">Your teammates will see you as</h2>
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
    </div>
  );
}
