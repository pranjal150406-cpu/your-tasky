import { WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * The thin bar along the top while there's no internet (services/internet.ts): what you're looking at, and from when.
 * `short`: the same for phones, where there's less room.
 */
export default function OfflineBar({ children, short }: { children: ReactNode; short?: ReactNode }) {
  return (
    <div className="offline-bar" role="status">
      <WifiOff size={16} aria-hidden="true" />
      <span className={short ? 'offline-bar-long' : undefined}>{children}</span>
      {short && <span className="offline-bar-short">{short}</span>}
    </div>
  );
}
