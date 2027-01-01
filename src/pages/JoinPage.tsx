import { ArrowRight, Link2Off, LogIn, LogOut, RefreshCw, UserRound, UsersRound } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import AuthLayout from '../components/AuthLayout';
import { initials } from '../components/Avatar';
import ConfirmWindow from '../components/ConfirmWindow';
import FieldMessage from '../components/FieldMessage';
import GoogleIcon from '../components/GoogleIcon';
import { JoinSkeleton } from '../components/Skeletons';
import { NAME_MAX } from '../constants';
import { useAuth } from '../context/AuthContext';
import { useBackCloses } from '../hooks/useBackCloses';
import { usePageRestored } from '../hooks/usePageRestored';
import { useSteady } from '../hooks/useShapes';
import { TEAM_PEOPLE_MAX, teamService } from '../services/teams';
import { mayLogOut } from '../services/waiting';
import type { InvitePreview } from '../types';
import { hasFinePointer, shake } from '../utils/dom';
import { clearPendingInvite, savePendingInvite } from '../utils/pendingInvite';

const errorText = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong.');

/**
 * An invite link: /join/<code>. Shows which team it is and who made it, then lets you join:
 * straight away if you're logged in, or with Google, an email account, or as a guest (name first,
 * so the owner knows who you are).
 */
export default function JoinPage() {
  // Only letters and digits: a dot or bracket copied along with the link ("…/join/k7m2qx9d4p).") isn't part of it.
  const code = (useParams().code ?? '').trim().replace(/[^a-z0-9].*$/i, '');
  const { user, signInWithGoogle, signInAsGuest, updateName, signOut } = useAuth();
  const navigate = useNavigate();
  /** undefined while loading, null when no team has this link. */
  const [preview, setPreview] = useState<InvitePreview | null | undefined>(undefined);
  const shown = useSteady(preview === undefined ? null : true);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0); // "Try again" after a failed load
  const [name, setName] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState<'' | 'join' | 'guest' | 'google'>('');
  const [error, setError] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);
  usePageRestored(() => setBusy('')); // back from Google without logging in

  // Load (again when someone logs in here: "already in this team" depends on who's asking).
  useEffect(() => {
    if (!teamService) return;
    let active = true;
    setLoadError('');
    teamService.preview(code).then(
      (p) => active && setPreview(p),
      (err: unknown) => active && setLoadError(errorText(err)),
    );
    return () => {
      active = false;
    };
  }, [code, user?.id, attempt]);

  // They're back from logging in (or were logged in already): no need to remember the link any more.
  // Start the name box with their name ("Guest" doesn't count: the owner needs a real one).
  useEffect(() => {
    if (user) clearPendingInvite();
    setName(user && user.name !== 'Guest' ? user.name : '');
  }, [user?.id]);

  const trimmed = name.trim();
  const nameError = trimmed ? '' : 'Please enter your name, so the team knows who you are.';
  const shownNameError = submitted ? nameError : '';
  const joining = busy === 'join' || busy === 'guest'; // (a guest is logged in halfway through)
  const teamName = preview?.teamName ?? '';

  function checkName(): boolean {
    setSubmitted(true);
    if (!nameError) return true;
    shake(nameRef.current);
    nameRef.current?.focus();
    return false;
  }

  async function join() {
    if (!user || !teamService || !checkName()) return;
    setError('');
    setBusy('join');
    try {
      // The name first, so the owner hears "<new name> joined". It didn't work: the old name goes back.
      const renamed = trimmed !== user.name;
      if (renamed) await updateName(trimmed);
      const teamId = await teamService.join(code).catch(async (err: unknown) => {
        if (renamed) await updateName(user.name).catch(() => {});
        throw err;
      });
      navigate(`/team/${teamId}`, { replace: true });
    } catch (err) {
      setError(errorText(err));
      setBusy('');
    }
  }

  async function joinAsGuest() {
    if (!teamService || !checkName()) return;
    setError('');
    setBusy('guest');
    try {
      await signInAsGuest(trimmed);
      const teamId = await teamService.join(code);
      navigate(`/team/${teamId}`, { replace: true });
    } catch (err) {
      setError(errorText(err));
      setBusy('');
    }
  }

  async function continueWithGoogle() {
    setError('');
    setBusy('google');
    // Google brings them back to the log-in page; App.tsx then sends them back here.
    savePendingInvite({ code, teamName });
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(errorText(err));
      setBusy('');
    }
  }

  // "Use another account": logs out and stays here, where you can then pick how to join. A guest is asked first:
  // nobody can log back in to a guest account.
  const [leaving, setLeaving] = useState(false);
  const closeLeaving = useRef<(() => boolean) | null>(null);
  useBackCloses('leaveGuest', leaving, () => {
    if (closeLeaving.current) return closeLeaving.current();
    setLeaving(false);
    return true;
  });
  async function switchAccount() {
    setError('');
    setSubmitted(false);
    if (user && !(await mayLogOut(user.id))) return; // (changes made offline that weren't sent yet)
    await signOut();
  }

  const remember = () => savePendingInvite({ code, teamName });

  let body;
  if (!teamService) {
    body = (
      <Message
        icon={<UsersRound size={28} />}
        title="Team mode needs cloud accounts"
        text="This copy of Your Tasky saves everything in the browser only, so it can’t have teams."
      />
    );
  } else if (loadError) {
    body = (
      <Message icon={<RefreshCw size={28} />} title="Couldn’t open this invite" text={loadError}>
        <button type="button" className="btn btn-primary btn-block" onClick={() => setAttempt((a) => a + 1)}>
          Try again
        </button>
      </Message>
    );
  } else if (preview === undefined || !shown) {
    body = <JoinSkeleton loggedIn={Boolean(user)} />;
  } else if (preview === null || (!preview.enabled && !preview.joined)) {
    const off = preview !== null;
    body = (
      <Message
        icon={<Link2Off size={28} />}
        title={off ? 'This invite link is switched off' : 'This invite link doesn’t work'}
        text={
          off
            ? 'The team owner has switched this link off. Ask them to switch it back on, or to send you a new one.'
            : 'It may have been replaced with a new one, or the team was deleted. Ask the person who sent it for a new link.'
        }
      >
        <Link to="/" className="btn btn-ghost btn-block">Go to Your Tasky</Link>
      </Message>
    );
  } else if (preview.joined) {
    body = (
      <>
        <TeamHero preview={preview} />
        <p className="form-info join-info" role="status">
          <UsersRound size={16} />
          <span>You’re already in this team.</span>
        </p>
        <Link to={`/team/${preview.teamId}`} className="btn btn-primary btn-block auth-submit">
          Open team
          <ArrowRight size={16} className="btn-arrow" />
        </Link>
      </>
    );
  } else if (preview.memberCount >= TEAM_PEOPLE_MAX) {
    // Said before anything is typed, or a guest account made for nothing.
    body = (
      <>
        <TeamHero preview={preview} />
        <p className="form-info join-info" role="status">
          <UsersRound size={16} />
          <span>This team is full: a team can have up to {TEAM_PEOPLE_MAX} people. Ask {preview.ownerName} to make room, then open the link again.</span>
        </p>
        <Link to="/" className="btn btn-ghost btn-block">Go to Your Tasky</Link>
      </>
    );
  } else {
    const nameField = (
      <div className="field">
        <label className="label" htmlFor="join-name">Your name</label>
        <input
          id="join-name"
          ref={nameRef}
          className="input"
          autoComplete="name"
          maxLength={NAME_MAX}
          placeholder="So the team knows who you are"
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={Boolean(shownNameError)}
          aria-describedby="join-name-msg join-name-hint"
          autoFocus={hasFinePointer() && Boolean(user)}
        />
        <FieldMessage id="join-name-msg" message={shownNameError} />
        <p id="join-name-hint" className="field-hint">
          Everyone in the team sees this name{user && !user.isGuest ? '. Your email stays private.' : '.'}
          {user && trimmed && trimmed !== user.name && ' This changes your name everywhere in Your Tasky, in your other teams too.'}
        </p>
      </div>
    );

    body = (
      <form
        className="join-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void (user ? join() : joinAsGuest());
        }}
      >
        <TeamHero preview={preview} />

        {user ? (
          <>
            {nameField}
            {error && <p className="form-error shake" role="alert">{error}</p>}
            <button type="submit" className="btn btn-primary btn-block auth-submit" disabled={Boolean(busy)}>
              {joining ? <span className="btn-spinner" /> : null}
              {joining ? 'Joining…' : 'Join team'}
              {!joining && <ArrowRight size={16} className="btn-arrow" />}
            </button>
            <p className="auth-hint">
              Logged in as {user.isGuest ? 'a guest' : <strong>{user.email}</strong>} · <Link to="/">Not now</Link>
              <br />
              <button
                type="button"
                className="link-btn"
                disabled={Boolean(busy)}
                onClick={() => (user.isGuest ? setLeaving(true) : void switchAccount().catch((err: unknown) => setError(errorText(err))))}
              >
                Use another account
              </button>
            </p>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-block btn-google" onClick={() => void continueWithGoogle()} disabled={Boolean(busy)}>
              {busy === 'google' ? <span className="btn-spinner" /> : <GoogleIcon />}
              {busy === 'google' ? 'Opening Google…' : 'Join with Google'}
            </button>
            <div className="join-auth-row">
              <Link to="/login" className="btn btn-ghost" onClick={remember}>
                <LogIn size={16} />
                <span>Log in</span>
              </Link>
              <Link to="/signup" className="btn btn-ghost" onClick={remember}>
                <UserRound size={16} />
                <span>Sign up</span>
              </Link>
            </div>
            <div className="auth-divider">
              <span>or join as a guest</span>
            </div>
            {nameField}
            {error && <p className="form-error shake" role="alert">{error}</p>}
            <button type="submit" className="btn btn-primary btn-block auth-submit" disabled={Boolean(busy)}>
              {busy === 'guest' ? <span className="btn-spinner" /> : null}
              {busy === 'guest' ? 'Joining…' : 'Join as guest'}
              {busy !== 'guest' && <ArrowRight size={16} className="btn-arrow" />}
            </button>
            <p className="auth-note">
              No email needed. A guest account works in this browser only, until you save it with an email.
            </p>
          </>
        )}
      </form>
    );
  }

  return (
    <AuthLayout>
      <div className="auth-card join-card">{body}</div>
      {leaving && (
        <ConfirmWindow
          icon={<LogOut size={18} />}
          title="Leave this guest account?"
          confirmLabel="Log out"
          confirmIcon={<LogOut size={16} />}
          onConfirm={switchAccount}
          onClose={() => setLeaving(false)}
          closeRef={closeLeaving}
        >
          You can’t log back in to a guest account, so its tasks and teams would be lost. To keep them, press Cancel, then save the account with an email in Settings.
        </ConfirmWindow>
      )}
    </AuthLayout>
  );
}

/** The team's badge, name, owner and size, at the top of the invite. */
function TeamHero({ preview }: { preview: InvitePreview }) {
  const people = preview.memberCount;
  return (
    <div className="join-hero">
      <span className="team-badge team-badge-lg" aria-hidden="true">{initials(preview.teamName ?? '') || '?'}</span>
      <p className="muted">{preview.joined ? 'Team' : `${preview.ownerName} invited you to join`}</p>
      <h2>{preview.teamName}</h2>
      <p className="join-meta">
        <UsersRound size={15} />
        <span>
          {people} {people === 1 ? 'person' : 'people'} in the team
        </span>
      </p>
    </div>
  );
}

/** A full-card message: an icon, a heading, a line of text, then any buttons. */
function Message({ icon, title, text, children }: { icon: ReactNode; title: string; text: string; children?: ReactNode }) {
  return (
    <div className="auth-success join-message">
      <span className="success-icon muted-icon">{icon}</span>
      <h2>{title}</h2>
      <p className="auth-hint">{text}</p>
      {children}
    </div>
  );
}
