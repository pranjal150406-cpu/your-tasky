import { Check, Eye, EyeOff, MailCheck } from 'lucide-react';
import { useEffect, useState, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import ThemeToggle from '../components/ThemeToggle';
import { APP_NAME } from '../constants';
import { useAuth } from '../context/AuthContext';
import { AuthError, type AuthErrorCode } from '../services/auth';
import { isCloud } from '../services/supabase';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STRENGTH_LABELS = ['Too weak', 'Weak', 'Fair', 'Good', 'Strong'];

/** 0–4: one point each for length, mixed case, a number and a symbol. */
function passwordScore(pw: string): number {
  const score = [pw.length >= 8, /[a-z]/.test(pw) && /[A-Z]/.test(pw), /\d/.test(pw), /[^A-Za-z0-9]/.test(pw)].filter(Boolean).length;
  return pw.length < 8 ? Math.min(score, 1) : score;
}

export default function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const { signIn, signUp } = useAuth();
  const isSignup = mode === 'signup';

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState<AuthErrorCode | null>(null);
  const [errorKey, setErrorKey] = useState(0); // changes on every failure so the shake replays
  const [submitting, setSubmitting] = useState(false);
  /** Set after sign-up when the account must be confirmed from the email we sent. */
  const [sentTo, setSentTo] = useState('');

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

  async function submit() {
    if (isSignup && !name.trim()) return fail('Please enter your name.');
    if (!EMAIL_RE.test(email.trim())) return fail('Please enter a valid email address.');
    if (isSignup && password.length < 8) return fail('Password must be at least 8 characters.');
    if (!isSignup && !password) return fail('Please enter your password.');
    if (isSignup && password !== confirm) return fail('Passwords don’t match.');

    setError('');
    setSentTo('');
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

  // Move the background glow to follow the mouse (no re-render needed).
  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
  };

  const score = passwordScore(password);

  return (
    <div className="auth-page" onMouseMove={handleMouseMove}>
      <div className="auth-bg" aria-hidden="true">
        <span className="blob b1" />
        <span className="blob b2" />
        <span className="blob b3" />
      </div>

      <ThemeToggle className="auth-theme" />

      <div className="auth-center">
        <h1 className="brand-title">
          <span className="brand-mark">
            <Check size={24} strokeWidth={3} />
          </span>
          <span className="brand-text">{APP_NAME}</span>
        </h1>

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
            <label className="label" htmlFor="auth-password">Password</label>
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
            <div className={`collapsible ${isSignup && password ? 'open' : ''}`} aria-live="polite">
              <div>
                <div className={`strength score-${score}`}>
                  <div className="strength-bars">
                    {[1, 2, 3, 4].map((i) => (
                      <span key={i} className={i <= score ? 'on' : ''} />
                    ))}
                  </div>
                  <span className="strength-label">{STRENGTH_LABELS[score]}</span>
                </div>
              </div>
            </div>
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
      </div>
    </div>
  );
}
