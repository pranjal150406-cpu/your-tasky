import { useSyncExternalStore } from 'react';
import { hasInternet, onInternetChange } from '../services/internet';

/** Whether the app can reach its server (services/internet.ts). Always true without cloud accounts. */
export const useInternet = (): boolean => useSyncExternalStore(onInternetChange, hasInternet);
