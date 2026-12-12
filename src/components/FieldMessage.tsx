import { ArrowBigUp, Check, CircleAlert } from 'lucide-react';
import { useEffect, useRef } from 'react';

type Tone = 'error' | 'ok' | 'warn';

const ICONS = { error: CircleAlert, ok: Check, warn: ArrowBigUp };

/**
 * A one-line message under a form field that slides open and closed:
 * red for a problem, green when it's right, amber for a heads-up (e.g. Caps Lock).
 */
export default function FieldMessage({ id, message, tone = 'error' }: { id?: string; message: string; tone?: Tone }) {
  // Keep showing the last message while the box slides shut, instead of an empty box.
  const last = useRef({ message, tone });
  useEffect(() => {
    if (message) last.current = { message, tone };
  });
  const shown = message ? { message, tone } : last.current;
  const Icon = ICONS[shown.tone];

  return (
    <div className={`collapsible ${message ? 'open' : ''}`}>
      <div>
        <p id={id} className={`field-msg ${shown.tone}`} role={shown.tone === 'error' ? 'alert' : undefined}>
          <Icon size={13} strokeWidth={2.5} aria-hidden="true" />
          {shown.message}
        </p>
      </div>
    </div>
  );
}
