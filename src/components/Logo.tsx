import { Check, ChevronsLeft } from 'lucide-react';
import { APP_NAME } from '../constants';

interface Props {
  /** When given, the tick becomes a button (used to hide the sidebar). */
  onMarkClick?: () => void;
}

export default function Logo({ onMarkClick }: Props) {
  return (
    <div className="logo">
      {onMarkClick ? (
        <button
          type="button"
          className="logo-mark logo-toggle"
          onClick={onMarkClick}
          aria-label="Hide sidebar"
          title="Hide sidebar"
        >
          <Check size={16} strokeWidth={3} className="icon-default" />
          <ChevronsLeft size={17} strokeWidth={2.5} className="icon-hover" />
        </button>
      ) : (
        <span className="logo-mark">
          <Check size={16} strokeWidth={3} />
        </span>
      )}
      <span className="logo-text">{APP_NAME}</span>
    </div>
  );
}
