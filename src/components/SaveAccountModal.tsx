import { Check, ShieldCheck, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { EMAIL_RE, NAME_MAX } from '../constants';
import { useAuth } from '../context/AuthContext';
import { hasFinePointer, shake } from '../utils/dom';
import FieldMessage from './FieldMessage';
import PasswordInput from './PasswordInput';
import PasswordStrength from './PasswordStrength';
import { useScrollLock } from '../hooks/useScrollLock';

type Field = 'name' | 'email' | 'password';

/**
 * Turns a guest into a normal account: they add a name, email and password,
 * and keep every task they made as a guest.
 */
export default function SaveAccountModal({ onClose }: { onClose: () => void }) {
  useScrollLock(); // the page behind the window doesn't scroll
  const { saveGuestAccount } = useAuth();
  const [values, setValues] = useState<Record<Field, string>>({ name: '', email: '', password: '' });
  const [submitted, setSubmitted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [sentTo, setSentTo] = useState('');
  const refs = { name: useRef<HTMLInputElement>(null), email: useRef<HTMLInputElement>(null), password: useRef<HTMLInputElement>(null) };

  useEffect(() => {
    // With a mouse, start in the first box (on phones this would pop the keyboard over the window).
    if (hasFinePointer()) refs.name.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const email = values.email.trim();
  const errors: Record<Field, string> = {
    name: values.name.trim() ? '' : 'Please enter your name.',
    email: !email ? 'Please enter your email.' : EMAIL_RE.test(email) ? '' : 'That doesn’t look like an email address.',
    password: !values.password
      ? 'Please choose a password.'
      : values.password.length < 8
        ? `Use at least 8 characters (${8 - values.password.length} more).`
        : '',
  };
  const shown = (f: Field) => (submitted ? errors[f] : '');
  const fieldProps = (f: Field) => ({
    value: values[f],
    onChange: (e: { target: { value: string } }) => setValues((v) => ({ ...v, [f]: e.target.value })),
    'aria-invalid': Boolean(shown(f)),
    'aria-describedby': `save-${f}-msg`,
  });

  async function submit() {
    setSubmitted(true);
    const wrong = (Object.keys(errors) as Field[]).filter((f) => errors[f]);
    if (wrong.length) {
      wrong.forEach((f) => shake(refs[f].current));
      refs[wrong[0]].current?.focus();
      return;
    }
    setError('');
    setSaving(true);
    try {
      const result = await saveGuestAccount(values.name, email, values.password);
      // 'saved': the app is no longer in guest mode, so the page drops the banner and this window.
      if (result === 'check_email') setSentTo(email);
      else onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    }
    setSaving(false);
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="modal modal-narrow"
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-account-title"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!saving) void submit();
        }}
      >
        <header className="modal-header">
          <h2 id="save-account-title" className="modal-clock">
            <ShieldCheck size={18} />
            <span>Save your account</span>
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        <div className="modal-body">
          <p className="muted save-intro">
            Add an email and password to keep your tasks for good and open them on any device. Everything you’ve made so far stays.
          </p>

          <div className="field">
            <label className="label" htmlFor="save-name">Full name</label>
            <input id="save-name" className="input" autoComplete="name" maxLength={NAME_MAX} placeholder="Your name" ref={refs.name} {...fieldProps('name')} />
            <FieldMessage id="save-name-msg" message={shown('name')} />
          </div>

          <div className="field">
            <label className="label" htmlFor="save-email">Email</label>
            <div className="input-wrap">
              <input
                id="save-email"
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
              <span className={`input-status ${errors.email ? '' : 'show'}`} aria-hidden="true">
                <Check size={15} strokeWidth={3} />
              </span>
            </div>
            <FieldMessage id="save-email-msg" message={shown('email')} />
          </div>

          <div className="field">
            <label className="label" htmlFor="save-password">Password</label>
            <PasswordInput
              id="save-password"
              {...fieldProps('password')}
              inputRef={refs.password}
              visible={showPassword}
              onToggleVisible={() => setShowPassword((s) => !s)}
              autoComplete="new-password"
              placeholder="At least 8 characters"
            />
            <FieldMessage id="save-password-msg" message={shown('password')} />
            <PasswordStrength password={values.password} show />
          </div>

          {sentTo && (
            <p className="form-notice" role="status">
              <Check size={18} />
              <span>
                Almost done! We sent a link to <strong>{sentTo}</strong>. Open it to confirm your email.
              </span>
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
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Not now
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <span className="btn-spinner" /> : <ShieldCheck size={16} />}
            {saving ? 'Saving…' : 'Save account'}
          </button>
        </footer>
      </form>
    </div>
  );
}
