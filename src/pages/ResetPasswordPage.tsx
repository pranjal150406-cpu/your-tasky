import { ArrowRight, CircleCheck, KeyRound, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthLayout from '../components/AuthLayout';
import FieldMessage from '../components/FieldMessage';
import PasswordInput from '../components/PasswordInput';
import PasswordStrength from '../components/PasswordStrength';
import { useAuth } from '../context/AuthContext';
import { AuthError } from '../services/auth';
import { clearRedirectError, getRedirectError } from '../services/supabase';
import { hasFinePointer, shake } from '../utils/dom';
import { getPendingInvite } from '../utils/pendingInvite';

/**
 * Step 2 of resetting a password: the page the emailed link opens.
 * Opening the link logs the user in, which is what lets them set a new password here. Only after that link: anyone
 * else who is logged in is sent to Settings, which asks for the current password first (small pages review #1).
 */
export default function ResetPasswordPage() {
  const { user, passwordRecovery, updatePassword } = useAuth();
  const navigate = useNavigate();
  /** Set when the link itself failed (expired or already used), or the login it gave has ended. */
  const [linkError, setLinkError] = useState(getRedirectError);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [touched, setTouched] = useState({ password: false, confirm: false });
  const [submitted, setSubmitted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [errorKey, setErrorKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    clearRedirectError();
    if (hasFinePointer()) passwordRef.current?.focus();
  }, []);

  const passwordError = !password
    ? 'Please choose a new password.'
    : password.length < 8
      ? `Use at least 8 characters (${8 - password.length} more).`
      : '';
  const confirmError = confirm === password ? '' : confirm ? 'Passwords don’t match yet.' : 'Please repeat your new password.';
  const shownPasswordError = submitted || touched.password ? passwordError : '';
  const shownConfirmError = submitted || touched.confirm ? confirmError : '';

  async function submit() {
    setSubmitted(true);
    const wrong = [passwordError && passwordRef.current, confirmError && confirmRef.current].filter(
      (el): el is HTMLInputElement => Boolean(el),
    );
    if (wrong.length) {
      wrong.forEach(shake);
      wrong[0].focus();
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await updatePassword(password);
      setDone(true);
    } catch (err) {
      if (err instanceof AuthError && err.code === 'logged_out') setLinkError(err.message); // they need a new link
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setErrorKey((k) => k + 1);
    }
    setSubmitting(false);
  }

  // No session, or the link failed: it was old, already used, or the page was opened directly.
  if (!user || linkError) {
    return (
      <AuthLayout>
        <div className="auth-card">
          <div className="auth-success">
            <span className="success-icon muted-icon">
              <KeyRound size={26} />
            </span>
            <h2>This link has expired</h2>
            <p className="muted">Reset links work once and only for a short time. Ask for a new one and try again.</p>
          </div>
          <Link to="/forgot-password" state={{ newLink: true, email: user?.email }} className="btn btn-primary btn-block auth-submit">
            Send a new link
            <ArrowRight size={16} className="btn-arrow" />
          </Link>
          <Link to={user ? '/' : '/login'} className="auth-back">
            {user ? 'Back to my tasks' : 'Back to log in'}
          </Link>
        </div>
      </AuthLayout>
    );
  }

  // Logged in, but not through a reset link. (Saving ends the "recovery", just before `done`.)
  if (!passwordRecovery && !submitting && !done) {
    return (
      <AuthLayout>
        <div className="auth-card">
          <div className="auth-success">
            <span className="success-icon muted-icon">
              <ShieldCheck size={26} />
            </span>
            <h2>Change your password in Settings</h2>
            <p className="muted">This page only opens from the link in a reset email. In Settings you can change it with your current password.</p>
          </div>
          <Link to="/settings" replace className="btn btn-primary btn-block auth-submit">
            Open Settings
            <ArrowRight size={16} className="btn-arrow" />
          </Link>
          <Link to="/" replace className="auth-back">
            Back to my tasks
          </Link>
        </div>
      </AuthLayout>
    );
  }

  if (done) {
    // Forgot it on the way into a team: on to the invite (it forgets itself once they're there).
    const invite = getPendingInvite();
    return (
      <AuthLayout>
        <div className="auth-card">
          <div className="auth-success">
            <span className="success-icon">
              <CircleCheck size={28} />
            </span>
            <h2>Password updated!</h2>
            <p className="muted">Use your new password the next time you log in.</p>
          </div>
          <button type="button" className="btn btn-primary btn-block auth-submit" onClick={() => navigate(invite ? `/join/${invite.code}` : '/', { replace: true })}>
            {!invite ? 'Go to my tasks' : invite.teamName ? `Continue to “${invite.teamName}”` : 'Continue to the invite'}
            <ArrowRight size={16} className="btn-arrow" />
          </button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <form
        className="auth-card"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!submitting) void submit();
        }}
      >
        <div className="auth-heading">
          <h2>Choose a new password</h2>
          <p className="muted">
            For <strong>{user.email}</strong>
          </p>
        </div>

        {/* Lets password managers save the new password under the right account. */}
        <input type="email" autoComplete="username" value={user.email} readOnly hidden />

        <div className="field">
          <label className="label" htmlFor="new-password">New password</label>
          <PasswordInput
            id="new-password"
            inputRef={passwordRef}
            visible={showPassword}
            onToggleVisible={() => setShowPassword((s) => !s)}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onBlur={() => password && setTouched((t) => ({ ...t, password: true }))}
            placeholder="At least 8 characters"
            aria-invalid={Boolean(shownPasswordError)}
            aria-describedby="new-password-msg"
          />
          <FieldMessage id="new-password-msg" message={shownPasswordError} />
          <PasswordStrength password={password} />
        </div>

        <div className="field">
          <label className="label" htmlFor="confirm-new-password">Confirm new password</label>
          <PasswordInput
            id="confirm-new-password"
            inputRef={confirmRef}
            visible={showPassword}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            onBlur={() => confirm && setTouched((t) => ({ ...t, confirm: true }))}
            placeholder="Repeat your new password"
            aria-invalid={Boolean(shownConfirmError)}
            aria-describedby="confirm-new-password-msg"
          />
          <FieldMessage
            id="confirm-new-password-msg"
            message={shownConfirmError || (confirm && !confirmError ? 'Passwords match' : '')}
            tone={shownConfirmError ? 'error' : 'ok'}
          />
        </div>

        {error && (
          <p key={errorKey} className="form-error shake" role="alert">
            {error}
          </p>
        )}

        <button type="submit" className="btn btn-primary btn-block auth-submit" disabled={submitting}>
          {submitting ? (
            <>
              <span className="btn-spinner" />
              Saving…
            </>
          ) : (
            <>
              Save new password
              <ArrowRight size={16} className="btn-arrow" />
            </>
          )}
        </button>
      </form>
    </AuthLayout>
  );
}
