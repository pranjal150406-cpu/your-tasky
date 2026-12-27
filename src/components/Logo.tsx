import { Check, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { APP_NAME } from '../constants';
import { hint } from './MenuTip';

interface Props {
  /** When given, the tick becomes a button: it makes the menu small and wide again (on phones, it closes it). */
  onMarkClick?: () => void;
  /** What pressing it does. */
  label?: string;
  /** The menu is small: the arrows point the other way. */
  small?: boolean;
}

export default function Logo({ onMarkClick, label = '', small }: Props) {
  const Arrows = small ? ChevronsRight : ChevronsLeft;
  return (
    <div className="logo">
      {onMarkClick ? (
        <button
          type="button"
          className="logo-mark logo-toggle"
          onClick={onMarkClick}
          aria-label={label}
          {...hint(label, small)}
        >
          <Check size={16} strokeWidth={3} className="icon-default" />
          <Arrows size={17} strokeWidth={2.5} className="icon-hover" />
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
