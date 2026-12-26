import { ArrowLeft, ArrowRight, Check, MailCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import AuthLayout from '../components/AuthLayout';
import FieldMessage from '../components/FieldMessage';
import { EMAIL_RE } from '../constants';
import { useAuth } from '../context/AuthContext';
import { hasFinePointer, shake } from '../utils/dom';

/** A button that opens the user's webmail, for the most common providers. */
function webmailFor(email: string): { name: string; url: string } | null {
  const domain = email.split('@')[1]?.toLowerCase() ?? '';
  if (['gmail.com', 'googlemail.com'].includes(domain)) return { name: 'Gmail', url: 'https://mail.google.com/' };
  if (['outlook.com', 'hotmail.com', 'live.com', 'msn.com'].includes(domain)) {
    return { name: 'Outlook', url: 'https://outlook.live.com/mail/' };
  }
  if (domain.startsWith('yahoo.')) return { name: 'Yahoo Mail', url: 'https://mail.yahoo.com/' };
  return null;
}

/** Step 1 of resetting a password: ask for the email and send the reset link. */
export default function ForgotPasswordPage() {
  const { user, sendPasswordReset } = useAuth();
  // The log-in page passes along whatever email was already typed there.
  const { state } = useLocation() as { state: { email?: string } | null };
  const [email, setEmail] = useState(state?.email ?? '');
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState('');
  const [errorKey, setErrorKey] = useState(0); // changes on every failure so the shake replays
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState('');
  /** Briefly true after "send it again" works, to confirm it without a second screen. */
  const [resent, setResent] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const trimmed = email.trim();
  const emailError = !trimmed ? 'Please enter your email.' : !EMAIL_RE.test(trimmed) ? 'That doesn’t look like an email address.' : '';

  useEffect(() => {
    if (hasFinePointer()) inputRef.current?.focus();
  }, [sentTo]);

  async function send(address: string) {
    setError('');
    setResent(false);
    setSubmitting(true);
    try {
      await sendPasswordReset(address);
      if (sentTo) setResent(true);
      setSentTo(address);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setErrorKey((k) => k + 1);
    }
    setSubmitting(false);
  }

  function submit() {
    setTouched(true);
    if (emailError) {
      shake(inputRef.current);
      inputRef.current?.focus();
      return;
    }
    void send(trimmed);
  }

  const errorBox = error && (
    <p key={errorKey} className="form-error shake" role="alert">
      {error}
    </p>
  );
  const backLink = (
    <Link to={user ? '/' : '/login'} state={user ? null : { email: sentTo || trimmed }} className="auth-back">
      <ArrowLeft size={14} /> {user ? 'Back to my tasks' : 'Back to log in'}
    </Link>
  );

  if (sentTo) {
    const webmail = webmailFor(sentTo);
    return (
      <AuthLayout>
        <div className="auth-card">
          <div className="auth-success">
            <span className="success-icon">
              <MailCheck size={28} />
            </span>
            <h2>Check your inbox</h2>
            <p className="muted">
              If there’s an account for <strong>{sentTo}</strong>, we’ve emailed it a link to choose a new password.
              The link works once.
            </p>
          </div>

          {webmail && (
            <a className="btn btn-primary btn-block auth-submit" href={webmail.url} target="_blank" rel="noreferrer">
              Open {webmail.name}
              <ArrowRight size={16} className="btn-arrow" />
            </a>
          )}

          {resent && (
            <p className="form-notice" role="status">
              <Check size={16} />
              <span>Sent again. Give it a minute to arrive.</span>
            </p>
          )}
          {errorBox}

          <p className="auth-hint">
            Nothing after a few minutes? Check your spam folder, or{' '}
            <button type="button" className="link-btn" onClick={() => void send(sentTo)} disabled={submitting}>
              {submitting ? 'sending…' : 'send it again'}
            </button>
            . Wrong address?{' '}
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                setSentTo('');
                setError('');
                setResent(false);
              }}
            >
              Use another email
            </button>
          </p>

          {backLink}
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
          if (!submitting) submit();
        }}
      >
        <div className="auth-heading">
          <h2>Forgot your password?</h2>
          <p className="muted">Enter your email and we’ll send you a link to choose a new one.</p>
        </div>

        <div className="field">
          <label className="label" htmlFor="forgot-email">Email</label>
          <div className="input-wrap">
            <input
              id="forgot-email"
              ref={inputRef}
              className="input"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onBlur={() => trimmed && setTouched(true)}
              placeholder="you@example.com"
              aria-invalid={touched && Boolean(emailError)}
              aria-describedby="forgot-email-msg"
            />
            <span className={`input-status ${emailError ? '' : 'show'}`} aria-hidden="true">
              <Check size={15} strokeWidth={3} />
            </span>
          </div>
          <FieldMessage id="forgot-email-msg" message={touched ? emailError : ''} />
        </div>

        {errorBox}

        <button type="submit" className="btn btn-primary btn-block auth-submit" disabled={submitting}>
          {submitting ? (
            <>
              <span className="btn-spinner" />
              Sending…
            </>
          ) : (
            <>
              Send reset link
              <ArrowRight size={16} className="btn-arrow" />
            </>
          )}
        </button>

        {backLink}
      </form>
    </AuthLayout>
  );
}
