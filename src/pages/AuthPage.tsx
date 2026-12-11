import { Eye, EyeOff, MailCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AuthLayout from '../components/AuthLayout';
import GoogleIcon from '../components/GoogleIcon';
import PasswordStrength from '../components/PasswordStrength';
import { EMAIL_RE } from '../constants';
import { useAuth } from '../context/AuthContext';
import { AuthError, clearSignedOutReason, getSignedOutReason, type AuthErrorCode } from '../services/auth';
import { isCloud, isGoogleSignInEnabled } from '../services/supabase';

export default function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const { signIn, signUp, signInWithGoogle } = useAuth();
  const isSignup = mode === 'signup';

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  /** Shown when the app logged the user out by itself (e.g. their account was deleted). */
  const [signedOutReason, setSignedOutReason] = useState(getSignedOutReason);
  const [errorCode, setErrorCode] = useState<AuthErrorCode | null>(null);
  const [errorKey, setErrorKey] = useState(0); // changes on every failure so the shake replays
  const [submitting, setSubmitting] = useState(false);
  /** Set after sign-up when the account must be confirmed from the email we sent. */
  const [sentTo, setSentTo] = useState('');
  /** The Google button only shows once Google sign-in is switched on in Supabase. */
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  useEffect(() => {
    let active = true;
    void isGoogleSignInEnabled().then((on) => active && setGoogleEnabled(on));
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => clearSignedOutReason(), []); // show it once: gone after a reload

  useEffect(() => {
    setError('');
    setErrorCode(null);
    setSentTo('');
  }, [mode]);

  const fail = (message: string, code: AuthErrorCode | null = null) => {
    setError(message);
    setErrorCode(code);
    setErrorKey((k) => k + 1);
  };

  async function continueWithGoogle() {
    setError('');
    setSignedOutReason('');
    setGoogleLoading(true);
    try {
      await signInWithGoogle(); // on success the browser leaves for Google, so nothing more to do
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Something went wrong.');
      setGoogleLoading(false);
    }
  }

  async function submit() {
    if (isSignup && !name.trim()) return fail('Please enter your name.');
    if (!EMAIL_RE.test(email.trim())) return fail('Please enter a valid email address.');
    if (isSignup && password.length < 8) return fail('Password must be at least 8 characters.');
    if (!isSignup && !password) return fail('Please enter your password.');
    if (isSignup && password !== confirm) return fail('Passwords don’t match.');

    setError('');
    setSentTo('');
    setSignedOutReason('');
    setSubmitting(true);
    try {
      if (isSignup) {
        if ((await signUp(name, email, password)) === 'check_email') {
          setSentTo(email.trim());
          setSubmitting(false);
        }
      } else await signIn(email, password);
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Something went wrong.', err instanceof AuthError ? err.code : null);
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout>
    <form
      className="auth-card"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className={`auth-tabs ${isSignup ? 'signup' : ''}`} role="tablist">
        <span className="auth-tab-indicator" />
        <Link to="/login" role="tab" aria-selected={!isSignup} className={!isSignup ? 'active' : ''}>
          Log in
        </Link>
        <Link to="/signup" role="tab" aria-selected={isSignup} className={isSignup ? 'active' : ''}>
          Sign up
        </Link>
      </div>

      <div key={mode} className="auth-heading">
        <h2>{isSignup ? 'Create your account' : 'Welcome back'}</h2>
        <p className="muted">{isSignup ? 'Start organizing your day in seconds.' : 'Log in to see your tasks.'}</p>
      </div>

      {googleEnabled && (
        <>
          <button
            type="button"
            className="btn btn-block btn-google"
            onClick={() => void continueWithGoogle()}
            disabled={googleLoading || submitting}
          >
            {googleLoading ? <span className="btn-spinner" /> : <GoogleIcon />}
            Continue with Google
          </button>
          <div className="auth-divider">
            <span>or {isSignup ? 'sign up' : 'log in'} with email</span>
          </div>
        </>
      )}

      <div className={`collapsible ${isSignup ? 'open' : ''}`} inert={!isSignup}>
        <div>
          <label className="field">
            <span className="label">Full name</span>
            <input className="input" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" />
          </label>
        </div>
      </div>

      <label className="field">
        <span className="label">Email</span>
        <input
          className="input"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
        />
      </label>

      <div className="field">
        <div className="label-row">
          <label className="label" htmlFor="auth-password">Password</label>
          {!isSignup && isCloud && (
            <Link to="/forgot-password" className="label-link">
              Forgot password?
            </Link>
          )}
        </div>
        <div className="password-wrap">
          <input
            id="auth-password"
            className="input"
            type={showPassword ? 'text' : 'password'}
            autoComplete={isSignup ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={isSignup ? 'At least 8 characters' : '••••••••'}
          />
          <button
            type="button"
            className="password-toggle"
            onClick={() => setShowPassword((s) => !s)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
        <PasswordStrength password={password} show={isSignup} />
      </div>

      <div className={`collapsible ${isSignup ? 'open' : ''}`} inert={!isSignup}>
        <div>
          <label className="field">
            <span className="label">Confirm password</span>
            <input
              className="input"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Repeat your password"
            />
          </label>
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

      {signedOutReason && !error && (
        <p className="form-error" role="alert">
          {signedOutReason}
        </p>
      )}

      {error && (
        <p key={errorKey} className="form-error shake" role="alert">
          {error}
          {errorCode === 'no_account' && (
            <>
              {' '}
              <Link to="/signup">Create an account</Link> first.
            </>
          )}
          {errorCode === 'email_taken' && (
            <>
              {' '}
              <Link to="/login">Log in instead</Link>.
            </>
          )}
        </p>
      )}

      <button type="submit" className="btn btn-primary btn-block auth-submit" disabled={submitting}>
        {submitting && <span className="btn-spinner" />}
        {submitting ? 'Please wait…' : isSignup ? 'Create account' : 'Log in'}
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
