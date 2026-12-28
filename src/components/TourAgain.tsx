import { hint } from './MenuTip';
import { TaskyFace } from './Tasky';

/**
 * "Take the tour again", at the bottom of the left bar for the first days (asked by the user 28 Dec 2026: "there will be
 * a button to tour again for some days in the left side bar"; how many: services/tour.ts). At the end of the tour, Tasky
 * goes in there. After those days it's only in Settings.
 */
export default function TourAgain({ small, onPress }: { small?: boolean; onPress: (button: Element) => void }) {
  return (
    <button type="button" className="nav-item nav-tour" {...hint(small ? 'Take the tour again' : 'Tasky shows you the buttons once more', small)} onClick={(e) => onPress(e.currentTarget)}>
      <TaskyFace size={20} />
      <span>Take the tour again</span>
    </button>
  );
}
