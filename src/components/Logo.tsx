import { Check } from 'lucide-react';
import { APP_NAME } from '../constants';

export default function Logo() {
  return (
    <div className="logo">
      <span className="logo-mark">
        <Check size={16} strokeWidth={3} />
      </span>
      <span className="logo-text">{APP_NAME}</span>
    </div>
  );
}
