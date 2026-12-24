import { Crown, Info, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useCloseRef, type CloseRef } from '../hooks/useBackCloses';
import { useClosing } from '../hooks/useClosing';
import { useScrollLock } from '../hooks/useScrollLock';
import { teamService } from '../services/teams';
import type { Team, TeamMember } from '../types';
import Avatar from './Avatar';
import { when } from './MemberList';

interface Props {
  team: Team;
  /** The team's members (not you, the owner): the people it can go to. */
  members: TeamMember[];
  onClose: () => void;
  /** After the hand-over: reload the teams (you're a member now). */
  onDone: () => Promise<void>;
  /** Gets the window's close (true: it closed), for Back (see useBackCloses: the team page closes it when Back is pressed). */
  closeRef?: CloseRef;
}

/**
 * "Hand over the team": pick a member, and they become the owner. They get the invite link,
 * Rename / Delete, and every task given in the team. You stay in the team as a member.
 * Opened from the "Team owner" box on the team page (decided 18 Dec 2026: one button, in one place).
 */
export default function HandOverModal({ team, members, onClose, onDone, closeRef }: Props) {
  useScrollLock(); // the page behind the window doesn't scroll
  const [pick, setPick] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const chosen = members.find((m) => m.userId === pick);

  // ✕, Cancel, Esc, a tap outside, Back: it fades and slides down, then goes (Team pages review #8, like the task
  // window); not while it's handing over (it closes by itself once that's done).
  const { closing, close } = useClosing(onClose);
  const requestClose = () => {
    if (saving) return false;
    close();
    return true;
  };
  useCloseRef(closeRef, requestClose);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !saving && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close, saving]);

  async function submit() {
    if (!chosen || saving || closing) return;
    setError('');
    setSaving(true);
    try {
      await teamService!.handOver(team.id, chosen.userId);
      await onDone();
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setSaving(false);
    }
  }

  return (
    <div className={`modal-overlay ${closing ? 'closing' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && requestClose()}>
      <form
        className="modal modal-narrow"
        role="dialog"
        aria-modal="true"
        aria-labelledby="handover-title"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <header className="modal-header">
          <h2 id="handover-title" className="modal-clock">
            <Crown size={18} />
            <span>Hand over “{team.name}”</span>
          </h2>
          <button type="button" className="icon-btn" onClick={requestClose} aria-label="Close" disabled={saving}>
            <X size={18} />
          </button>
        </header>

        <div className="modal-body">
          <p className="muted handover-intro">
            Pick who runs the team from now on. They get the invite link, Rename / Delete, and the tasks you gave (they check
            them now). You stay in the team as a member.
          </p>
          <fieldset className="handover-pick" disabled={saving}>
            <legend className="sr-only">New owner</legend>
            {members.map((m) => (
              <label key={m.userId} className={`handover-option ${pick === m.userId ? 'on' : ''}`}>
                <Avatar name={m.name} />
                <span className="member-info">
                  <strong>
                    <span className="member-name">{m.name}</span>
                  </strong>
                  <span className="muted">Joined {when(m.joinedAt)}</span>
                </span>
                <input type="radio" name="new-owner" value={m.userId} checked={pick === m.userId} onChange={() => setPick(m.userId)} />
              </label>
            ))}
          </fieldset>
          {chosen && (
            <p className="handover-warn">
              <Info size={15} />
              <span>Only {chosen.name} can make you the owner again.</span>
            </p>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </div>

        <footer className="modal-footer">
          <span className="spacer" />
          <button type="button" className="btn btn-ghost" onClick={requestClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={!chosen || saving}>
            {saving ? <span className="btn-spinner" /> : <Crown size={16} />}
            <span>{chosen ? `Make ${chosen.name} the owner` : 'Make owner'}</span>
          </button>
        </footer>
      </form>
    </div>
  );
}
