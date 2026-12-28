import { ShieldCheck, UserRound } from 'lucide-react';
import { useFollows } from '../hooks/useShapes';

/** Over the pages of a guest: their account is only in this browser, until they save it. */
export default function GuestBanner({ onSave }: { onSave?: () => void }) {
  return (
    <div className={`guest-banner ${useFollows() ? 'at-once' : ''}`} role="status">
      <UserRound size={18} className="guest-banner-icon" />
      <p>
        <strong>You’re using a guest account.</strong> Your tasks are saved, but only this browser can open them. Save your
        account to keep them for good.
      </p>
      <button type="button" className="btn btn-primary" onClick={onSave}>
        <ShieldCheck size={16} />
        <span>Save account</span>
      </button>
    </div>
  );
}
