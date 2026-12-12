import { Eye, EyeOff } from 'lucide-react';
import { useState, type InputHTMLAttributes, type KeyboardEvent, type Ref } from 'react';
import FieldMessage from './FieldMessage';

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** Show the characters instead of dots. */
  visible: boolean;
  /** Adds the eye button. Leave out on a "repeat password" box that follows the first one. */
  onToggleVisible?: () => void;
  inputRef?: Ref<HTMLInputElement>;
}

/** A password box with a show/hide eye and a "Caps Lock is on" warning. */
export default function PasswordInput({ visible, onToggleVisible, inputRef, onKeyDown, onKeyUp, onBlur, ...rest }: Props) {
  const [capsLock, setCapsLock] = useState(false);
  const checkCapsLock = (e: KeyboardEvent<HTMLInputElement>) => setCapsLock(e.getModifierState('CapsLock'));

  return (
    <>
      <div className="input-wrap">
        <input
          {...rest}
          ref={inputRef}
          className="input"
          type={visible ? 'text' : 'password'}
          onKeyDown={(e) => {
            checkCapsLock(e);
            onKeyDown?.(e);
          }}
          onKeyUp={(e) => {
            checkCapsLock(e);
            onKeyUp?.(e);
          }}
          onBlur={(e) => {
            setCapsLock(false);
            onBlur?.(e);
          }}
        />
        {onToggleVisible && (
          <button
            type="button"
            className="input-action"
            onClick={onToggleVisible}
            onMouseDown={(e) => e.preventDefault()} // keep the cursor (and phone keyboard) in the box
            aria-label={visible ? 'Hide password' : 'Show password'}
            aria-pressed={visible}
          >
            {/* key restarts the little flip animation each time the icon changes */}
            <span key={String(visible)} className="icon-swap">
              {visible ? <EyeOff size={16} /> : <Eye size={16} />}
            </span>
          </button>
        )}
      </div>
      <FieldMessage message={capsLock ? 'Caps Lock is on' : ''} tone="warn" />
    </>
  );
}
