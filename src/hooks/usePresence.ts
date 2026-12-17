import { useEffect, useSyncExternalStore } from 'react';
import { announceOnline, getOnlineIds, subscribeOnline, watchOnline } from '../services/presence';

/** While `enabled`, tells your teammates you're online (see services/presence.ts). */
export function useAnnounceOnline(userId: string, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    return announceOnline(userId);
  }, [userId, enabled]);
}

/** Which of these people are online right now. Updates by itself when someone comes or goes. */
export function useOnline(userIds: string[]): ReadonlySet<string> {
  const key = [...new Set(userIds)].sort().join(',');
  useEffect(() => {
    if (!key) return;
    return watchOnline(key.split(','));
  }, [key]);
  return useSyncExternalStore(subscribeOnline, getOnlineIds);
}
