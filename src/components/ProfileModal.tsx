import { Check, UserRound, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NAME_MAX } from '../constants';
import { useAuth } from '../context/AuthContext';
import type { User } from '../types';
import { hasFinePointer, shake } from '../utils/dom';
import Avatar from './Avatar';
import FieldMessage from './FieldMessage';
import { useScrollLock } from '../hooks/useScrollLock';

/** "Your profile": change the name you're shown with, in the app and to teammates. */
export default function ProfileModal({ user, onClose }: { user: User; onClose: () => void }) {
  useScrollLock(); // the page behind the window doesn't scroll
  const { updateName } = useAuth();
  const [name, setName] = useState(user.name);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // With a mouse, start in the name box with it selected, ready to retype (on phones this would pop the keyboard).
    if (hasFinePointer()) inputRef.current?.select();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const trimmed = name.trim();
  const nameError = trimmed ? '' : 'Please enter your name.';
  const shownError = submitted ? nameError : '';

  async function submit() {
    setSubmitted(true);
    if (nameError) {
      shake(inputRef.current);
      inputRef.current?.focus();
      return;
    }
    if (trimmed === user.name) return onClose(); // nothing changed
    setError('');
    setSaving(true);
    try {
      await updateName(trimmed);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setSaving(false);
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="modal modal-narrow"
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-title"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!saving) void submit();
        }}
      >
        <header className="modal-header">
          <h2 id="profile-title" className="modal-clock">
            <UserRound size={18} />
            <span>Your profile</span>
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        <div className="modal-body">
          <div className="profile-card">
            <Avatar name={trimmed || user.name} size="lg" />
            <div className="profile-card-info">
              <strong>{trimmed || user.name}</strong>
              <span className="muted">{user.isGuest ? 'Guest account' : user.email}</span>
            </div>
          </div>

          <div className="field">
            <label className="label" htmlFor="profile-name">Your name</label>
            <input
              id="profile-name"
              className="input"
              autoComplete="name"
              maxLength={NAME_MAX}
              placeholder="Your name"
              ref={inputRef}
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={Boolean(shownError)}
              aria-describedby="profile-name-msg profile-name-hint"
            />
            <FieldMessage id="profile-name-msg" message={shownError} />
            <p id="profile-name-hint" className="field-hint">
              Shown at the top of your tasks, and to people in your teams. Your email stays private.
            </p>
          </div>

          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </div>

        <footer className="modal-footer">
          <span className="spacer" />
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <span className="btn-spinner" /> : <Check size={16} />}
            {saving ? 'Saving…' : 'Save'}
          </button>
        </footer>
      </form>
    </div>
  );
}
