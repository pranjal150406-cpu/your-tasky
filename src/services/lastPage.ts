import type { Look } from '../utils/dayPages';
import type { SortKey, View } from '../utils/taskFilters';
import { read } from './storage';

// How you left the app in this browser, so a refresh, or the phone opening the app again, brings you back to it (asked
// by the user 24 Dec 2026): the list you were on, its order and its look, and the menu's width. Search and filters
// aren't kept. The page itself starts with it (pages/TasksPage.tsx), and so do its shapes while the app is still opening
// (components/AppSkeleton.tsx).

/** What's kept under this name, if it's one of these (else the first one). */
function kept<T extends string>(key: string, of: T[]): T {
  const v = read<T>(key, of[0]);
  return of.includes(v) ? v : of[0];
}
export const savedView = () => kept<View>('view', ['all', 'today', 'upcoming', 'overdue', 'completed']);
export const savedSort = () => kept<SortKey>('sort', ['due', 'priority', 'created']);
/** The look of Today, Upcoming, Overdue and Completed (one for all four), picked with the switch at the top right. */
export const savedLook = () => kept<Look>('look', ['list', 'cards']);

/** Phones, and windows as narrow as one: the menu slides in over the page. */
export const PHONE = '(max-width: 860px)';
/**
 * The menu's width on computers: its right edge can be dragged (asked by the user 27 Dec 2026). Dragged under `snap`,
 * it becomes `small`, a strip with only icons (the same in styles.css), as with the tick.
 */
export const MENU = { small: 66, snap: 130, min: 200, normal: 260, max: 360 };
/** For hooks/useBoxWidth.ts. */
export const MENU_WIDTH = {
  key: 'menuWidth',
  cssVar: '--menu-width',
  el: () => document.documentElement, // (the bell's list is next to the menu too, but outside the app's box)
  boxes: () => document.querySelectorAll<HTMLElement>('.sidebar, .menu-edge, .chat-page, .offline-bar'),
  min: MENU.min,
  normal: MENU.normal,
  /** Wider than normal only where the Chats page keeps room for its two cards (the same in styles.css: `--menu-w`). */
  most: () => Math.min(MENU.max, Math.max(MENU.normal, window.innerWidth - 780)),
};

const SMALL_KEY = 'tm.sidebarCollapsed'; // (named when the menu still went away completely)
export const menuWasSmall = () => localStorage.getItem(SMALL_KEY) === '1';
export const keepMenuSmall = (small: boolean) => localStorage.setItem(SMALL_KEY, small ? '1' : '0');
