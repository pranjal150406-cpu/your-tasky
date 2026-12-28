import { useEffect, useSyncExternalStore } from 'react';
import { announceOnline, getOnlineIds, subscribeOnline, watchOnline } from '../services/presence';
import { useInternet } from './useInternet';

/** While `enabled`, tells your teammates you're online (see services/presence.ts). */
export function useAnnounceOnline(userId: string, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    return announceOnline(userId);
  }, [userId, enabled]);
}

const NOBODY: ReadonlySet<string> = new Set();

/** Which of these people are online right now (without internet you can't know). Updates by itself when someone comes or goes. */
export function useOnline(userIds: string[]): ReadonlySet<string> {
  const key = [...new Set(userIds)].sort().join(',');
  useEffect(() => {
    if (!key) return;
    return watchOnline(key.split(','));
  }, [key]);
  const online = useSyncExternalStore(subscribeOnline, getOnlineIds);
  return useInternet() ? online : NOBODY;
}
