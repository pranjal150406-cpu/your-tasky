import type { ReactNode } from 'react';
import { useFollows } from '../hooks/useShapes';

/** What's under the heading of a Team page or of Settings. It comes in softly; in the place of shapes it's there at once. */
export default function PageBody({ className = '', children }: { className?: string; children: ReactNode }) {
  return <div className={`team-home ${className} ${useFollows() ? 'at-once' : ''}`}>{children}</div>;
}
