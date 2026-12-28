import type { Mode } from '../components/ModeSwitch';

/** One button (or part of the page) Tasky shows, and what he says about it. */
export interface TourNote {
  id: string;
  /** Where it is on the page: the first of these that shows. */
  on: string;
  /** It's in the left bar: on phones the menu opens for it. */
  inMenu?: boolean;
  /** Words in **stars** are bold. */
  says: string;
  /** Said after it, if this is on the page too. */
  more?: { on: string; says: string };
  /** Pressing the lit button itself does what it does, and the tour goes on after it. (Any other: the next note.) */
  press?: 'newTask' | 'newTeam' | 'give';
}

/** The two short tours (picked by the user 28 Dec 2026). What isn't on the page is left out. */
export const TOUR_NOTES: Record<Mode, TourNote[]> = {
  personal: [
    { id: 'add', on: '.page-header > .btn-primary', press: 'newTask', says: 'Press here to add a task, with a day and a reminder.' },
    { id: 'find', on: '.main > .toolbar', says: '**Lots of tasks?** Search here, or show only some of them.' },
    // (On phones the menu opens here, and stays open to the end.)
    { id: 'pages', on: '.sidebar > .nav', inMenu: true, says: '**Your tasks sort themselves:** what’s for today, what’s coming, what’s late and what’s done.' },
    { id: 'bell', on: '.sidebar .bell-btn', inMenu: true, says: '**The bell** tells you when a reminder goes off, and what’s new in your teams.' },
    { id: 'mode', on: '.sidebar .mode-switch', inMenu: true, says: '**Personal** is just for you. In **Team** you give each other tasks and chat.' },
    { id: 'you', on: '.sidebar .user-chip', inMenu: true, says: '**Your Settings** are here: your name, the colours and more.', more: { on: '.nav-tour', says: 'Need me again? I’ll be in the button above it.' } },
  ],
  team: [
    // With no team yet: the first two and the last.
    { id: 'first-team', on: '.team-start .btn-primary', press: 'newTeam', says: 'Make a team here, then send your friends its link. You give the tasks, they do them.' },
    { id: 'invite', on: '.invite-row', says: '**Send this link** to your friends. Whoever opens it can join your team.' },
    { id: 'give', on: '.team-give', press: 'give', says: '**Give someone a task** here: what to do, and until when.' },
    { id: 'name', on: '.team-name', says: '**Your friends see this name** next to your tasks and messages. You can change it here.' },
    { id: 'to-me', on: '.sidebar a[href="/team/to-me"]', inMenu: true, says: '**Given to me:** what friends ask you to do. Press Start, then Submit when you’re finished.' },
    { id: 'chats', on: '.sidebar a[href="/team/chats"]', inMenu: true, says: '**Chats:** write to one person, or talk about a task.' },
    { id: 'by-me', on: '.sidebar a[href="/team/by-me"]', inMenu: true, says: '**Tasks I gave:** see how far they are, and check what’s handed in.' },
    { id: 'new-team', on: '.sidebar .nav-add', inMenu: true, says: '**Make a team of your own** here. You can have more than one.' },
    { id: 'back', on: '.sidebar .mode-switch', inMenu: true, says: '**Back to your own tasks?** Press Personal.' },
  ],
};

/** The first of `on` that shows on the page (or in the phone's closed menu). */
export function shownOn(on: string): HTMLElement | null {
  return [...document.querySelectorAll<HTMLElement>(on)].find((e) => e.getClientRects().length > 0) ?? null;
}

/**
 * What the tour shows now: the notes whose button is on the page. By itself (not `again`) only the ones this person
 * hasn't seen, so Tasky comes back when there's something new: you made or joined your first team, and there are buttons
 * for it. Not for a single one.
 */
export function notesFor(mode: Mode, seen: readonly string[], again: boolean): TourNote[] {
  const inTeam = shownOn('.sidebar a[href="/team/to-me"]') !== null;
  const notes = TOUR_NOTES[mode].filter((n) => {
    if (n.id === 'back' && inTeam) return false; // (only when there's little else to show)
    if (n.id === 'new-team' && (!inTeam || seen.includes('first-team'))) return false; // the page's own button says it
    return shownOn(n.on) !== null && (again || !seen.includes(n.id));
  });
  return again || notes.length > 1 ? notes : [];
}
