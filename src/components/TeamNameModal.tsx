import { Check, UsersRound, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { TEAM_NAME_MAX } from '../services/teams';
import { hasFinePointer, shake } from '../utils/dom';
import FieldMessage from './FieldMessage';
import { useCloseRef, type CloseRef } from '../hooks/useBackCloses';
import { useScrollLock } from '../hooks/useScrollLock';

interface Props {
  /** Rename: the current name. Leave out to make a new team. */
  initialName?: string;
  /** Saves the name. Throws to show an error in the window. */
  onSave: (name: string) => Promise<void>;
  onClose: () => void;
  /** Gets the window's close (true: it closed), for Back (see useBackCloses: the page closes it when Back is pressed). */
  closeRef?: CloseRef;
}

/** "New team" and "Rename team": one box for the team's name. */
export default function TeamNameModal({ initialName, onSave, onClose, closeRef }: Props) {
  useScrollLock(); // the page behind the window doesn't scroll
  const renaming = initialName !== undefined;
  const [name, setName] = useState(initialName ?? '');
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // With a mouse, start in the box (on phones this would pop the keyboard over the window).
    if (hasFinePointer()) inputRef.current?.select();
  }, []);

  // Back: closes it, except while it's saving (it closes by itself once that's done).
  useCloseRef(closeRef, () => {
    if (saving) return false;
    onClose();
    return true;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const trimmed = name.trim();
  const nameError = trimmed ? '' : 'Please give your team a name.';
  const shownError = submitted ? nameError : '';

  async function submit() {
    setSubmitted(true);
    if (nameError) {
      shake(inputRef.current);
      inputRef.current?.focus();
      return;
    }
    if (renaming && trimmed === initialName) return onClose(); // nothing changed
    setError('');
    setSaving(true);
    try {
      await onSave(trimmed);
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
        aria-labelledby="team-name-modal-title"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!saving) void submit();
        }}
      >
        <header className="modal-header">
          <h2 id="team-name-modal-title" className="modal-clock">
            <UsersRound size={18} />
            <span>{renaming ? 'Rename team' : 'New team'}</span>
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        <div className="modal-body">
          {!renaming && (
            <p className="save-intro muted">
              You’ll be the team’s owner: you invite people with a link and give them tasks.
            </p>
          )}
          <div className="field">
            <label className="label" htmlFor="team-name-input">Team name</label>
            <input
              id="team-name-input"
              className="input"
              autoComplete="off"
              maxLength={TEAM_NAME_MAX}
              placeholder="e.g. Study group, Flat chores, Design club"
              ref={inputRef}
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={Boolean(shownError)}
              aria-describedby="team-name-msg team-name-hint"
            />
            <FieldMessage id="team-name-msg" message={shownError} />
            <p id="team-name-hint" className="field-hint">
              Everyone in the team sees this name, and so does anyone you send the invite link to.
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
            {saving ? 'Saving…' : renaming ? 'Save' : 'Make team'}
          </button>
        </footer>
      </form>
    </div>
  );
}
