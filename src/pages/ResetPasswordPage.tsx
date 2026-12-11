import { CircleCheck, Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthLayout from '../components/AuthLayout';
import PasswordStrength from '../components/PasswordStrength';
import { useAuth } from '../context/AuthContext';

/**
 * Step 2 of resetting a password: the page the emailed link opens.
 * Opening the link logs the user in for a short time, which is what lets them set a new password here.
 */
export default function ResetPasswordPage() {
  const { user, updatePassword } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [errorKey, setErrorKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  const fail = (message: string) => {
    setError(message);
    setErrorKey((k) => k + 1);
  };

  async function submit() {
    if (password.length < 8) return fail('Password must be at least 8 characters.');
    if (password !== confirm) return fail('Passwords don’t match.');
    setError('');
    setSubmitting(true);
    try {
      await updatePassword(password);
      setDone(true);
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Something went wrong.');
    }
    setSubmitting(false);
  }

  // No session: the link was old, already used, or the page was opened directly.
  if (!user) {
    return (
      <AuthLayout>
        <div className="auth-card">
          <div className="auth-heading">
            <h2>This link has expired</h2>
            <p className="muted">Reset links work once and only for a short time. Ask for a new one and try again.</p>
          </div>
          <Link to="/forgot-password" className="btn btn-primary btn-block auth-submit">
            Send a new link
          </Link>
          <Link to="/login" className="auth-back">
            Back to log in
          </Link>
        </div>
      </AuthLayout>
    );
  }

  if (done) {
    return (
      <AuthLayout>
        <div className="auth-card">
          <p className="form-notice" role="status">
            <CircleCheck size={18} />
            <span>
              <strong>Password updated!</strong> Use your new password the next time you log in.
            </span>
          </p>
          <button type="button" className="btn btn-primary btn-block auth-submit" onClick={() => navigate('/', { replace: true })}>
            Go to my tasks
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
          void submit();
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
          <div className="password-wrap">
            <input
              id="new-password"
              className="input"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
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
          <PasswordStrength password={password} />
        </div>

        <label className="field">
          <span className="label">Confirm new password</span>
          <input
            className="input"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="Repeat your new password"
          />
        </label>

        {error && (
          <p key={errorKey} className="form-error shake" role="alert">
            {error}
          </p>
        )}

        <button type="submit" className="btn btn-primary btn-block auth-submit" disabled={submitting}>
          {submitting && <span className="btn-spinner" />}
          {submitting ? 'Saving…' : 'Save new password'}
        </button>
      </form>
    </AuthLayout>
  );
}
