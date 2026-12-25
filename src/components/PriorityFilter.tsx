import { Flag } from 'lucide-react';
import { PRIORITIES, PRIORITY_LABELS } from '../constants';
import type { Priority } from '../types';
import FilterMenu, { type FilterOption } from './FilterMenu';

type Pick = Priority | 'any';

/** High first, each with its flag in the card's colour. */
const OPTIONS: FilterOption<Pick>[] = [
  { value: 'any', label: 'Any priority' },
  ...[...PRIORITIES].reverse().map((p) => ({ value: p, label: PRIORITY_LABELS[p], icon: <Flag size={14} className={`flag-${p}`} aria-hidden="true" /> })),
];

/** The priority filter over a task list, the same for Personal and Team. */
export default function PriorityFilter({ value, onChange }: { value: Pick; onChange: (value: Pick) => void }) {
  return <FilterMenu label="Filter by priority" icon={<Flag size={18} />} value={value} active={value !== 'any'} onChange={onChange} options={OPTIONS} />;
}
