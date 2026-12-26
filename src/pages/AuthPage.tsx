import { ArrowRight, Check, Info, MailCheck, UserRound, UsersRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import AuthLayout from '../components/AuthLayout';
import FieldMessage from '../components/FieldMessage';
import GoogleIcon from '../components/GoogleIcon';
import PasswordInput from '../components/PasswordInput';
import PasswordStrength from '../components/PasswordStrength';
import { EMAIL_RE, NAME_MAX } from '../constants';
import { useAuth } from '../context/AuthContext';
import { usePageRestored } from '../hooks/usePageRestored';
import { AuthError, clearSignedOutReason, getSignedOutReason, type AuthErrorCode } from '../services/auth';
import { clearRedirectError, getRedirectError, isCloud } from '../services/supabase';
import { hasFinePointer, shake } from '../utils/dom';
import { getPendingInvite } from '../utils/pendingInvite';

type Field = 'name' | 'email' | 'password' | 'confirm';
type Values = Record<Field, string>;

/** What's wrong with each box right now ('' = fine). */
function fieldErrors(v: Values, isSignup: boolean): Values {
  const email = v.email.trim();
  let password = '';
  if (!v.password) password = isSignup ? 'Please choose a password.' : 'Please enter your password.';
  else if (isSignup && v.password.length < 8) password = `Use at least 8 characters (${8 - v.password.length} more).`;
  return {
    name: isSignup && !v.name.trim() ? 'Please enter your name.' : '',
    email: !email ? 'Please enter your email.' : !EMAIL_RE.test(email) ? 'That doesn’t look like an email address.' : '',
    password,
    confirm: !isSignup || v.confirm === v.password ? '' : v.confirm ? 'Passwords don’t match yet.' : 'Please repeat your password.',
  };
}

export default function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const { signIn, signUp, signInWithGoogle, signInAsGuest } = useAuth();
  const isSignup = mode === 'signup';
  // Back from "Forgot password": the email typed there.
  const { state } = useLocation() as { state: { email?: string } | null };
  const fields: Field[] = isSignup ? ['name', 'email', 'password', 'confirm'] : ['email', 'password'];

  const [values, setValues] = useState<Values>({ name: '', email: state?.email ?? '', password: '', confirm: '' });
  /** Boxes the user has typed in and left: their mistakes show from then on ("tell me late, praise me early"). */
  const [touched, setTouched] = useState<Partial<Record<Field, boolean>>>({});
  /** After pressing the button every mistake shows, even in boxes never touched. */
  const [submitted, setSubmitted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState<AuthErrorCode | null>(null);
  const [errorKey, setErrorKey] = useState(0); // changes on every failure so the shake replays
  /** Why the user is here: logged out automatically, or Google / an email link didn't work. */
  const [notice, setNotice] = useState(() => getSignedOutReason() || getRedirectError());
  /** Came here from an invite link: after logging in they go back to it (App.tsx). */
  const [invite] = useState(getPendingInvite);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [guestLoading, setGuestLoading] = useState(false);
  usePageRestored(() => setGoogleLoading(false)); // back from Google without logging in
  /** Set after sign-up when the account must be confirmed from the email we sent. */
  const [sentTo, setSentTo] = useState('');

  const refs = {
    name: useRef<HTMLInputElement>(null),
    email: useRef<HTMLInputElement>(null),
    password: useRef<HTMLInputElement>(null),
    confirm: useRef<HTMLInputElement>(null),
  };

  const errors = fieldErrors(values, isSignup);
  const shownError = (f: Field) => (submitted || touched[f] ? errors[f] : '');
  const busy = submitting || googleLoading || guestLoading;

  useEffect(() => {
    // Show these once: gone after a reload.
    clearSignedOutReason();
    clearRedirectError();
    // With a mouse, start in the first box (on phones this would pop the keyboard over the page).
    if (hasFinePointer()) (isSignup ? refs.name : refs.email).current?.focus();
  }, []); // on first load only, not when switching between Log in and Sign up

  useEffect(() => {
    setError('');
    setErrorCode(null);
    setSentTo('');
    setSubmitted(false);
    setTouched({});
  }, [mode]);

  const set = (f: Field) => (value: string) => setValues((v) => ({ ...v, [f]: value }));
  const touch = (f: Field) => () => values[f] && setTouched((t) => ({ ...t, [f]: true }));
  const fieldProps = (f: Field) => ({
    value: values[f],
    onChange: (e: { target: { value: string } }) => set(f)(e.target.value),
    onBlur: touch(f),
    'aria-invalid': Boolean(shownError(f)),
    'aria-describedby': `${f}-msg`,
  });

  const fail = (message: string, code: AuthErrorCode | null = null) => {
    setError(message);
    setErrorCode(code);
    setErrorKey((k) => k + 1);
  };

  async function continueWithGoogle() {
    setError('');
    setNotice('');
    setGoogleLoading(true);
    try {
      await signInWithGoogle(); // on success the browser leaves for Google, so nothing more to do
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Something went wrong.');
      setGoogleLoading(false);
    }
  }

  async function continueAsGuest() {
    setError('');
    setNotice('');
    setGuestLoading(true);
    try {
      await signInAsGuest(); // on success the app opens the tasks page
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Something went wrong.');
      setGuestLoading(false);
    }
  }

  async function submit() {
    setSubmitted(true);
    const wrong = fields.filter((f) => errors[f]);
    if (wrong.length) {
      wrong.forEach((f) => shake(refs[f].current));
      refs[wrong[0]].current?.focus();
      return;
    }

    setError('');
    setSentTo('');
    setNotice('');
    setSubmitting(true);
    try {
      if (isSignup) {
        if ((await signUp(values.name, values.email, values.password)) === 'check_email') {
          setSentTo(values.email.trim());
          setSubmitting(false);
        }
      } else await signIn(values.email, values.password); // on success the app opens the tasks page
    } catch (err) {
      const code = err instanceof AuthError ? err.code : null;
      fail(err instanceof Error ? err.message : 'Something went wrong.', code);
      setSubmitting(false);
      if (code === 'wrong_password') {
        refs.password.current?.select(); // ready to retype
        shake(refs.password.current);
      }
    }
  }

  const emailValid = !errors.email;
  const passwordsMatch = isSignup && values.confirm.length > 0 && !errors.confirm;

  return (
    <AuthLayout>
      <form
        className="auth-card"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void submit();
        }}
      >
        <div className={`auth-tabs ${isSignup ? 'signup' : ''}`} role="tablist">
          <span className="auth-tab-indicator" />
          <Link to="/login" replace role="tab" aria-selected={!isSignup} className={!isSignup ? 'active' : ''}>
            Log in
          </Link>
          <Link to="/signup" replace role="tab" aria-selected={isSignup} className={isSignup ? 'active' : ''}>
            Sign up
          </Link>
        </div>

        <div key={mode} className="auth-heading">
          <h2>{isSignup ? 'Create your account' : 'Welcome back'}</h2>
          <p className="muted">{isSignup ? 'Start organizing your day in seconds.' : 'Log in to see your tasks.'}</p>
        </div>

        {notice && (
          <p className="form-info" role="status">
            <Info size={16} />
            <span>{notice}</span>
          </p>
        )}
        {invite && !notice && (
          <p className="form-info" role="status">
            <UsersRound size={16} />
            <span>
              {isSignup ? 'Sign up' : 'Log in'} to join{' '}
              {invite.teamName ? <strong>{invite.teamName}</strong> : 'the team'}. You’ll go straight back to the invite.
            </span>
          </p>
        )}

        {isCloud && (
          <>
            <button type="button" className="btn btn-block btn-google" onClick={() => void continueWithGoogle()} disabled={busy}>
              {googleLoading ? <span className="btn-spinner" /> : <GoogleIcon />}
              {googleLoading ? 'Opening Google…' : 'Continue with Google'}
            </button>
            <button type="button" className="btn btn-block btn-google btn-guest" onClick={() => void continueAsGuest()} disabled={busy}>
              {guestLoading ? <span className="btn-spinner" /> : <UserRound size={18} />}
              {guestLoading ? 'Opening Your Tasky…' : 'Continue as guest'}
            </button>
            <div className="auth-divider">
              <span>or {isSignup ? 'sign up' : 'log in'} with email</span>
            </div>
          </>
        )}

        <div className={`collapsible ${isSignup ? 'open' : ''}`} inert={!isSignup}>
          <div>
            <div className="field">
              <label className="label" htmlFor="auth-name">Full name</label>
              <input id="auth-name" className="input" autoComplete="name" maxLength={NAME_MAX} placeholder="Your name" ref={refs.name} {...fieldProps('name')} />
              <FieldMessage id="name-msg" message={shownError('name')} />
            </div>
          </div>
        </div>

        <div className="field">
          <label className="label" htmlFor="auth-email">Email</label>
          <div className="input-wrap">
            <input
              id="auth-email"
              className="input"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="you@example.com"
              ref={refs.email}
              {...fieldProps('email')}
            />
            <span className={`input-status ${emailValid ? 'show' : ''}`} aria-hidden="true">
              <Check size={15} strokeWidth={3} />
            </span>
          </div>
          <FieldMessage id="email-msg" message={shownError('email')} />
        </div>

        <div className="field">
          <div className="label-row">
            <label className="label" htmlFor="auth-password">Password</label>
            {!isSignup && isCloud && (
              <Link to="/forgot-password" state={{ email: values.email.trim() }} className="label-link">
                Forgot password?
              </Link>
            )}
          </div>
          <PasswordInput
            id="auth-password"
            {...fieldProps('password')}
            inputRef={refs.password}
            visible={showPassword}
            onToggleVisible={() => setShowPassword((s) => !s)}
            autoComplete={isSignup ? 'new-password' : 'current-password'}
            placeholder={isSignup ? 'At least 8 characters' : 'Your password'}
          />
          <FieldMessage id="password-msg" message={shownError('password')} />
          <PasswordStrength password={values.password} show={isSignup} />
        </div>

        <div className={`collapsible ${isSignup ? 'open' : ''}`} inert={!isSignup}>
          <div>
            <div className="field">
              <label className="label" htmlFor="auth-confirm">Confirm password</label>
              <PasswordInput
                id="auth-confirm"
                {...fieldProps('confirm')}
                inputRef={refs.confirm}
                visible={showPassword}
                autoComplete="new-password"
                placeholder="Repeat your password"
              />
              <FieldMessage
                id="confirm-msg"
                message={shownError('confirm') || (passwordsMatch ? 'Passwords match' : '')}
                tone={shownError('confirm') ? 'error' : 'ok'}
              />
            </div>
          </div>
        </div>

        {sentTo && (
          <p className="form-notice" role="status">
            <MailCheck size={18} />
            <span>
              Almost done! We sent a link to <strong>{sentTo}</strong>. Open it to confirm your email, then{' '}
              <Link to="/login">log in</Link>.
            </span>
          </p>
        )}

        {error && (
          <p key={errorKey} className="form-error shake" role="alert">
            {error}
            {errorCode === 'wrong_password' && isCloud && <> Signed up with Google? Use the Google button above.</>}
            {errorCode === 'no_account' && (
              <>
                {' '}
                <Link to="/signup">Create an account</Link> first.
              </>
            )}
            {errorCode === 'email_taken' && (
              <>
                {' '}
                <Link to="/login">Log in instead</Link>
                {isCloud ? ' (or use Continue with Google).' : '.'}
              </>
            )}
          </p>
        )}

        <button type="submit" className="btn btn-primary btn-block auth-submit" disabled={busy}>
          {submitting ? (
            <>
              <span className="btn-spinner" />
              {isSignup ? 'Creating your account…' : 'Logging in…'}
            </>
          ) : (
            <>
              {isSignup ? 'Create account' : 'Log in'}
              <ArrowRight size={16} className="btn-arrow" />
            </>
          )}
        </button>

        <p className="auth-note">
          {isCloud
            ? 'Your tasks are saved securely in the cloud and sync across your devices.'
            : 'For now, accounts and tasks are saved only in this browser on this device.'}
        </p>
      </form>
    </AuthLayout>
  );
}
