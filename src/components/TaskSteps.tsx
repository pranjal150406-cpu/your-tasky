import { Check, Eye, Flag, Play, Send, type LucideIcon } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { TaskStatus } from '../types';

const STEPS: { status: TaskStatus; name: string; icon: LucideIcon }[] = [
  { status: 'todo', name: 'Given', icon: Flag },
  { status: 'in_progress', name: 'Started', icon: Play },
  { status: 'submitted', name: 'To check', icon: Eye },
  { status: 'done', name: 'Done', icon: Check },
];

interface Props {
  status: TaskStatus;
  viewer: 'owner' | 'member';
  /** The owner: pressing the last circle marks it Done, from any step. */
  onDone?: () => void;
}

/**
 * Where a team task stands, as a line with four steps (picked by the user 27 Dec 2026): what's behind it is ticked,
 * where it is now glows, and the line runs on when it moves (styles.css). The last circle is a `.check`, like the one
 * on your own tasks: useListMotion makes it pop.
 */
export default function TaskSteps({ status, viewer, onDone }: Props) {
  const at = STEPS.findIndex((s) => s.status === status);
  return (
    <ol className="steps" style={{ '--at': at } as CSSProperties} aria-label="Where it stands">
      {STEPS.map(({ status: step, name, icon }, i) => {
        // For who handed it in it isn't "To check": the owner does that.
        const sent = step === 'submitted' && viewer === 'member';
        const Icon = i < at ? Check : sent ? Send : icon;
        return (
          <li key={step} className={i < at ? 'past' : i === at ? 'now' : undefined} aria-current={i === at ? 'step' : undefined}>
            {step === 'done' && onDone ? (
              <button type="button" className="check" onClick={onDone} title="Mark as done" aria-label="Mark as done">
                <Check size={15} strokeWidth={3} />
              </button>
            ) : (
              <span className={step === 'done' ? 'check check-static' : 'step-dot'} aria-hidden="true">
                {i <= at && <Icon size={14} strokeWidth={Icon === Check ? 3 : 2.4} />}
              </span>
            )}
            <span>{sent ? 'Handed in' : name}</span>
          </li>
        );
      })}
    </ol>
  );
}
