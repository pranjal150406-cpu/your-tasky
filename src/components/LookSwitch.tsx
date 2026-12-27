import { LayoutGrid, LayoutList, type LucideIcon } from 'lucide-react';
import type { Look } from '../utils/dayPages';

const LOOKS: { look: Look; label: string; Icon: LucideIcon }[] = [
  { look: 'list', label: 'Show as a list', Icon: LayoutList },
  { look: 'cards', label: 'Show as big cards', Icon: LayoutGrid },
];

/**
 * Between the two looks of Today, Upcoming, Overdue and Completed (asked by the user 27 Dec 2026: "I like both"). It
 * stands where All tasks has its "New task" button. The pill, in the page's colour, slides under the one that's on; on
 * the narrowest phones there's only the button for the other one.
 */
export default function LookSwitch({ look, onLook }: { look: Look; onLook: (look: Look) => void }) {
  return (
    <div className={`look-switch ${look}`} role="group" aria-label="Look of the page">
      <span className="look-pill" aria-hidden="true" />
      {LOOKS.map(({ look: its, label, Icon }) => (
        <button key={its} type="button" aria-pressed={look === its} aria-label={label} title={label} onClick={() => look !== its && onLook(its)}>
          <Icon size={18} />
        </button>
      ))}
    </div>
  );
}
