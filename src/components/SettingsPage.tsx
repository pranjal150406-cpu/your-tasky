import { Check, Crown, KeyRound, LogOut, Mail, MonitorSmartphone, Moon, Palette, ShieldCheck, Sun, Trash2, UserRound, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { NAME_MAX } from '../constants';
import { useAuth } from '../context/AuthContext';
import { useTheme, type ThemeChoice } from '../context/ThemeContext';
import { teamService } from '../services/teams';
import type { Team, TeamMember, User } from '../types';
import { circleReveal } from '../utils/circleReveal';
import { shake } from '../utils/dom';
import Avatar, { initials } from './Avatar';
import FieldMessage from './FieldMessage';
import GoogleIcon from './GoogleIcon';
import PasswordInput from './PasswordInput';
import PasswordStrength from './PasswordStrength';

const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong.');

interface Props {
  user: User;
  /** The teams you're in (null while loading). The ones you own must be handed over before deleting the account. */
  teams: Team[] | null;
  /** Reloads the teams (after handing one over or deleting it). */
  onTeamsChanged: () => Promise<void>;
  /** Guests: opens "Save your account". */
  onSaveAccount: () => void;
}

/** Settings: your profile, the look, your password, logging out everywhere, and deleting the account. */
export default function SettingsPage({ user, teams, onTeamsChanged, onSaveAccount }: Props) {
  return (
    <div className="team-home settings">
      <ProfileCard user={user} />
      <AppearanceCard />
      <PasswordCard user={user} onSaveAccount={onSaveAccount} />
      {!user.isGuest && <SessionsCard />}
      <DeleteCard user={user} teams={teams} onTeamsChanged={onTeamsChanged} />
    </div>
  );
}

/** One card with a title. */
function Card({ id, icon, title, danger, children }: { id: string; icon: ReactNode; title: string; danger?: boolean; children: ReactNode }) {
  return (
    <section className={`team-card settings-card ${danger ? 'settings-danger' : ''}`} aria-labelledby={id}>
      <h2 id={id} className="team-card-title">
        {icon}
        <span>{title}</span>
      </h2>
      {children}
    </section>
  );
}

/** A green "done" note that goes away by itself after a few seconds. */
function useFlash(): [string, (message: string) => void] {
  const [message, setMessage] = useState('');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return [
    message,
    (next: string) => {
      setMessage(next);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setMessage(''), 6000);
    },
  ];
}

function ErrorNote({ message, onClose }: { message: string; onClose: () => void }) {
  if (!message) return null;
  return (
    <div className="form-error page-error" role="alert">
      <span>{message}</span>
      <button type="button" className="icon-btn" onClick={onClose} aria-label="Dismiss">
        <X size={16} />
      </button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────── Profile ────

function ProfileCard({ user }: { user: User }) {
  const { updateName } = useAuth();
  const [name, setName] = useState(user.name);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, flashSaved] = useFlash();
  const inputRef = useRef<HTMLInputElement>(null);

  const trimmed = name.trim();
  const nameError = trimmed ? '' : 'Please enter your name.';
  const changed = trimmed !== user.name;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (nameError) {
      shake(inputRef.current);
      inputRef.current?.focus();
      return;
    }
    if (!changed || saving) return;
    setError('');
    setSaving(true);
    try {
      await updateName(trimmed);
      setName(trimmed);
      flashSaved('Name saved. Your teammates see it too.');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card id="settings-profile" icon={<UserRound size={17} />} title="Profile">
      <div className="settings-profile">
        <Avatar name={trimmed || user.name} size="lg" />
        <div className="settings-profile-info">
          <strong>{trimmed || user.name}</strong>
          <span className="muted">{user.isGuest ? 'Guest account' : user.email}</span>
        </div>
      </div>

      <form className="settings-form" noValidate onSubmit={(e) => void submit(e)}>
        <div className="field">
          <label className="label" htmlFor="settings-name">Your name</label>
          <div className="settings-inline">
            <input
              id="settings-name"
              className="input"
              autoComplete="name"
              maxLength={NAME_MAX}
              placeholder="Your name"
              ref={inputRef}
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={Boolean(submitted && nameError)}
              aria-describedby="settings-name-msg settings-name-hint"
            />
            <button type="submit" className="btn btn-primary" disabled={saving || !changed}>
              {saving ? <span className="btn-spinner" /> : <Check size={16} />}
              <span>Save</span>
            </button>
          </div>
          <FieldMessage id="settings-name-msg" message={submitted ? nameError : ''} />
          <p id="settings-name-hint" className="field-hint">
            Shown at the top of your tasks, and to people in your teams. Your email stays private.
          </p>
        </div>
        {saved && (
          <p className="form-notice" role="status">
            <Check size={16} />
            <span>{saved}</span>
          </p>
        )}
        <ErrorNote message={error} onClose={() => setError('')} />
      </form>

      <div className="settings-signin">
        <span className="label">How you log in</span>
        <div className="settings-chips">
          {user.isGuest && (
            <span className="settings-chip">
              <UserRound size={14} />
              Guest: no email or password yet
            </span>
          )}
          {user.hasPassword && (
            <span className="settings-chip">
              <Mail size={14} />
              Email and password
            </span>
          )}
          {user.usesGoogle && (
            <span className="settings-chip">
              <GoogleIcon size={14} />
              Google
            </span>
          )}
        </div>
      </div>
    </Card>
  );
}

// ──────────────────────────────────────────────────────────── Appearance ────

const THEME_CHOICES: { id: ThemeChoice; label: string; icon: ReactNode }[] = [
  { id: 'light', label: 'Light', icon: <Sun size={15} /> },
  { id: 'dark', label: 'Dark', icon: <Moon size={15} /> },
  { id: 'system', label: 'Match my device', icon: <MonitorSmartphone size={15} /> },
];

function AppearanceCard() {
  const { theme, choice, setChoice } = useTheme();

  function pick(e: MouseEvent<HTMLButtonElement>, next: ThemeChoice) {
    if (next === choice) return;
    const nextTheme = next === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : next;
    if (nextTheme === theme) {
      setChoice(next); // same colours: nothing to animate
      return;
    }
    // Like the light/dark button: dark grows out of the button pressed, light pulls back into it.
    circleReveal(e.currentTarget, () => setChoice(next), { shrink: theme === 'dark' });
  }

  return (
    <Card id="settings-appearance" icon={<Palette size={17} />} title="Appearance">
      <div className="segmented settings-theme" role="radiogroup" aria-labelledby="settings-appearance">
        {THEME_CHOICES.map((c) => (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={choice === c.id}
            className={choice === c.id ? 'active' : ''}
            onClick={(e) => pick(e, c.id)}
          >
            {c.icon}
            <span>{c.label}</span>
          </button>
        ))}
      </div>
      <p className="field-hint">
        {choice === 'system'
          ? `Follows your phone’s or computer’s own light/dark setting (${theme} right now), and changes with it.`
          : 'Match my device follows your phone’s or computer’s own light/dark setting. The round button at the top right switches too.'}
      </p>
    </Card>
  );
}

// ────────────────────────────────────────────────────────────── Password ────

function PasswordCard({ user, onSaveAccount }: { user: User; onSaveAccount: () => void }) {
  const { changePassword, updatePassword, sendPasswordReset } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [show, setShow] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [wrongCurrent, setWrongCurrent] = useState('');
  const [error, setError] = useState('');
  const [done, flashDone] = useFlash();
  const [sending, setSending] = useState(false);
  const currentRef = useRef<HTMLInputElement>(null);
  const nextRef = useRef<HTMLInputElement>(null);

  if (user.isGuest) {
    return (
      <Card id="settings-password" icon={<KeyRound size={17} />} title="Password">
        <p className="settings-text">
          Guest accounts don’t have a password. Save your account with an email and password to keep your tasks for good and
          open them on any device.
        </p>
        <div className="settings-actions">
          <button type="button" className="btn btn-primary" onClick={onSaveAccount}>
            <ShieldCheck size={16} />
            <span>Save account</span>
          </button>
        </div>
      </Card>
    );
  }

  // Signed up with Google only: no password yet, so there's nothing to check first.
  const adding = !user.hasPassword;
  const currentError = adding ? '' : wrongCurrent || (current ? '' : 'Enter your current password.');
  const nextError = !next
    ? 'Enter a new password.'
    : next.length < 8
      ? `Use at least 8 characters (${8 - next.length} more).`
      : !adding && next === current
        ? 'Pick a password different from your current one.'
        : '';

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (currentError || nextError) {
      const bad = currentError ? currentRef.current : nextRef.current;
      shake(bad);
      bad?.focus();
      return;
    }
    setError('');
    setSaving(true);
    try {
      if (adding) await updatePassword(next);
      else await changePassword(current, next);
      setCurrent('');
      setNext('');
      setSubmitted(false);
      flashDone(adding ? `Password added. You can now also log in with ${user.email} and this password.` : 'Password changed. Use the new one the next time you log in.');
    } catch (err) {
      const message = errorText(err);
      if (/current password/i.test(message)) {
        setWrongCurrent(message);
        shake(currentRef.current);
        currentRef.current?.focus();
      } else {
        setError(message);
      }
    } finally {
      setSaving(false);
    }
  }

  async function emailReset() {
    setSending(true);
    setError('');
    try {
      await sendPasswordReset(user.email);
      flashDone(`We’ve emailed a link to ${user.email}. Open it to pick a new password.`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <Card id="settings-password" icon={<KeyRound size={17} />} title="Password">
      {adding && (
        <p className="settings-text">
          You log in with Google. Add a password to also log in with your email ({user.email}) and a password. If you added
          one before, this replaces it.
        </p>
      )}
      <form className="settings-form settings-password" noValidate onSubmit={(e) => void submit(e)}>
        {/* Lets password managers know whose password this is. */}
        <input type="email" name="email" autoComplete="username" value={user.email} readOnly hidden />
        {!adding && (
          <div className="field">
            <label className="label" htmlFor="settings-current">Current password</label>
            <PasswordInput
              id="settings-current"
              inputRef={currentRef}
              visible={show}
              onToggleVisible={() => setShow((s) => !s)}
              autoComplete="current-password"
              value={current}
              onChange={(e) => {
                setCurrent(e.target.value);
                setWrongCurrent('');
              }}
              aria-invalid={Boolean(submitted && currentError)}
              aria-describedby="settings-current-msg"
            />
            <FieldMessage id="settings-current-msg" message={submitted ? currentError : ''} />
          </div>
        )}
        <div className="field">
          <label className="label" htmlFor="settings-new">{adding ? 'Password' : 'New password'}</label>
          <PasswordInput
            id="settings-new"
            inputRef={nextRef}
            visible={show}
            onToggleVisible={adding ? () => setShow((s) => !s) : undefined}
            autoComplete="new-password"
            placeholder="At least 8 characters"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            aria-invalid={Boolean(submitted && nextError)}
            aria-describedby="settings-new-msg"
          />
          <FieldMessage id="settings-new-msg" message={submitted ? nextError : ''} />
          <PasswordStrength password={next} show />
        </div>
        {done && (
          <p className="form-notice" role="status">
            <Check size={16} />
            <span>{done}</span>
          </p>
        )}
        <ErrorNote message={error} onClose={() => setError('')} />
        <div className="settings-actions">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <span className="btn-spinner" /> : <KeyRound size={16} />}
            <span>{adding ? 'Add password' : 'Change password'}</span>
          </button>
          {!adding && (
            <button type="button" className="link-btn settings-forgot" onClick={() => void emailReset()} disabled={sending}>
              {sending ? 'Sending…' : 'Forgot it? Email me a reset link'}
            </button>
          )}
        </div>
      </form>
    </Card>
  );
}

// ───────────────────────────────────────────────────── Log out everywhere ────

function SessionsCard() {
  const { signOutEverywhere } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run() {
    if (!window.confirm('Log out on every phone and computer, this one too?\n\nYou’ll need your password (or Google) to log in again.')) return;
    setBusy(true);
    setError('');
    try {
      await signOutEverywhere(); // then the log-in page shows
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <Card id="settings-sessions" icon={<MonitorSmartphone size={17} />} title="Logged-in devices">
      <p className="settings-text">
        Logs you out on every phone and computer where you’re logged in to Your Tasky, this one too. Handy if you logged in on
        someone else’s device. Others are logged out the next time they open the app.
      </p>
      <ErrorNote message={error} onClose={() => setError('')} />
      <div className="settings-actions">
        <button type="button" className="btn btn-ghost" onClick={() => void run()} disabled={busy}>
          {busy ? <span className="btn-spinner" /> : <LogOut size={16} />}
          <span>Log out everywhere</span>
        </button>
      </div>
    </Card>
  );
}

// ──────────────────────────────────────────────────────── Delete account ────

function DeleteCard({ user, teams, onTeamsChanged }: { user: User; teams: Team[] | null; onTeamsChanged: () => Promise<void> }) {
  const { deleteAccount } = useAuth();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const owned = teams?.filter((t) => t.role === 'owner') ?? [];
  const ready = typed.trim().toUpperCase() === 'DELETE';

  async function run(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    try {
      await deleteAccount(); // then the log-in page shows, with a note
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <Card id="settings-delete" icon={<Trash2 size={17} />} title={user.isGuest ? 'Delete this guest account' : 'Delete account'} danger>
      <p className="settings-text">
        {user.isGuest
          ? 'Deletes this guest account and its tasks, for good.'
          : 'Deletes your account for good: your personal tasks, your name, and your place in your teams.'}{' '}
        Tasks a team owner gave you stay in their team. This can’t be undone.
      </p>
      <ErrorNote message={error} onClose={() => setError('')} />

      {teams === null && teamService ? (
        <div className="center"><div className="spinner" /></div>
      ) : owned.length > 0 ? (
        <div className="handover">
          <p className="settings-text">
            <strong>First, hand over or delete {owned.length === 1 ? 'the team you own' : `the ${owned.length} teams you own`}.</strong>{' '}
            The person you pick becomes the owner, with the invite link and every task given in the team. You stay in as a member.
          </p>
          <ul className="handover-list">
            {owned.map((t) => (
              <HandOverRow key={t.id} team={t} onChanged={onTeamsChanged} onError={setError} />
            ))}
          </ul>
        </div>
      ) : (
        <form className="settings-form" noValidate onSubmit={(e) => void run(e)}>
          <div className="field">
            <label className="label" htmlFor="settings-delete-confirm">Type DELETE to confirm</label>
            <div className="settings-inline">
              <input
                id="settings-delete-confirm"
                className="input"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="DELETE"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
              />
              <button type="submit" className="btn btn-danger" disabled={!ready || busy}>
                {busy ? <span className="btn-spinner" /> : <Trash2 size={16} />}
                <span>{user.isGuest ? 'Delete guest account' : 'Delete my account'}</span>
              </button>
            </div>
          </div>
        </form>
      )}
    </Card>
  );
}

/** A team you own: hand it to one of its members, or delete it. */
function HandOverRow({ team, onChanged, onError }: { team: Team; onChanged: () => Promise<void>; onError: (message: string) => void }) {
  const [members, setMembers] = useState<TeamMember[] | null>(null);
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    teamService
      ?.members(team.id)
      .then((all) => live && setMembers(all.filter((m) => m.role === 'member')))
      .catch((err: unknown) => {
        if (!live) return;
        setMembers([]);
        onError(errorText(err));
      });
    return () => {
      live = false;
    };
  }, [team.id, onError]);

  const chosen = members?.find((m) => m.userId === pick);

  async function handOver() {
    if (!chosen) return;
    if (!window.confirm(`Make ${chosen.name} the owner of “${team.name}”?\n\nThey get the invite link and every task given in the team. You stay in the team as a member.`)) return;
    setBusy(true);
    try {
      await teamService!.handOver(team.id, chosen.userId);
      await onChanged(); // the team isn't yours any more, so it leaves this list
    } catch (err) {
      onError(errorText(err));
      setBusy(false);
    }
  }

  async function remove() {
    const others = team.memberCount - 1;
    const who = others > 0 ? `${others} other ${others === 1 ? 'person' : 'people'} will lose access too. ` : '';
    if (!window.confirm(`Delete “${team.name}”?\n\n${who}This can’t be undone.`)) return;
    setBusy(true);
    try {
      await teamService!.remove(team.id);
      await onChanged();
    } catch (err) {
      onError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <li className="handover-row">
      <span className="team-badge" aria-hidden="true">{initials(team.name) || '?'}</span>
      <div className="handover-info">
        <strong>{team.name}</strong>
        <span className="muted">
          {team.memberCount - 1 === 0 ? 'Only you' : `You and ${team.memberCount - 1} ${team.memberCount - 1 === 1 ? 'member' : 'members'}`}
        </span>
      </div>
      <div className="handover-actions">
        {members === null ? (
          <span className="btn-spinner" aria-label="Loading members" />
        ) : members.length > 0 ? (
          <>
            <select className="select" value={pick} onChange={(e) => setPick(e.target.value)} aria-label={`New owner of ${team.name}`} disabled={busy}>
              <option value="">Hand over to…</option>
              {members.map((m) => (
                <option key={m.userId} value={m.userId}>{m.name}</option>
              ))}
            </select>
            <button type="button" className="btn btn-primary" onClick={() => void handOver()} disabled={!chosen || busy}>
              <Crown size={15} />
              <span>Hand over</span>
            </button>
          </>
        ) : (
          <span className="muted handover-none">Nobody to hand it to</span>
        )}
        <button type="button" className="btn btn-ghost btn-danger-ghost" onClick={() => void remove()} disabled={busy}>
          <Trash2 size={15} />
          <span>Delete team</span>
        </button>
      </div>
    </li>
  );
}
