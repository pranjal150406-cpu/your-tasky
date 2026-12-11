import { ArrowLeft, MailCheck } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import AuthLayout from '../components/AuthLayout';
import { EMAIL_RE } from '../constants';
import { useAuth } from '../context/AuthContext';

/** Step 1 of resetting a password: ask for the email and send the reset link. */
export default function ForgotPasswordPage() {
  const { sendPasswordReset } = useAuth();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [errorKey, setErrorKey] = useState(0); // changes on every failure so the shake replays
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState('');

  const fail = (message: string) => {
    setError(message);
    setErrorKey((k) => k + 1);
  };

  async function submit() {
    if (!EMAIL_RE.test(email.trim())) return fail('Please enter a valid email address.');
    setError('');
    setSubmitting(true);
    try {
      await sendPasswordReset(email);
      setSentTo(email.trim());
    } catch (err) {
      fail(err instanceof Error ? err.message : 'Something went wrong.');
    }
    setSubmitting(false);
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
          <h2>Forgot your password?</h2>
          <p className="muted">Enter your email and we’ll send you a link to choose a new one.</p>
        </div>

        <label className="field">
          <span className="label">Email</span>
          <input
            className="input"
            type="email"
            autoComplete="email"
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />
        </label>

        {sentTo && (
          <p className="form-notice" role="status">
            <MailCheck size={18} />
            <span>
              If an account exists for <strong>{sentTo}</strong>, a reset link is on its way. Check your spam folder if
              you don’t see it in a few minutes.
            </span>
          </p>
        )}

        {error && (
          <p key={errorKey} className="form-error shake" role="alert">
            {error}
          </p>
        )}

        <button type="submit" className="btn btn-primary btn-block auth-submit" disabled={submitting}>
          {submitting && <span className="btn-spinner" />}
          {submitting ? 'Sending…' : sentTo ? 'Send again' : 'Send reset link'}
        </button>

        <Link to="/login" className="auth-back">
          <ArrowLeft size={14} /> Back to log in
        </Link>
      </form>
    </AuthLayout>
  );
}
