import { useEffect, useRef, type RefObject } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/** How a window closes when Back is pressed: true when it closed, false when it stays open (it asked, and was kept). */
export type CloseRef = RefObject<(() => boolean) | null>;

/**
 * A window tells whoever opened it how to close it (asking first, if it needs to), for Back: the opener's
 * useBackCloses calls `closeRef.current()`. Emptied once the window is gone.
 */
export function useCloseRef(closeRef: CloseRef | undefined, requestClose: () => boolean) {
  useEffect(() => {
    if (closeRef) closeRef.current = requestClose;
  });
  useEffect(
    () => () => {
      if (closeRef) closeRef.current = null; // closed: nothing to ask any more
    },
    [closeRef],
  );
}

/** The mark of the step a chat's Files panel adds on phones (the page counts it when it closes the chat). */
export const FILES_STEP = 'chatFiles';
/** The mark of the step the question "Delete the whole chat?" adds. */
export const DELETE_CHAT_STEP = 'deleteChat';
/** The mark of the step the New chat box adds (the chat you pick in it takes that step's place). */
export const NEW_CHAT_STEP = 'newChat';

type Marks = Record<string, unknown> | null;
/** We asked for our step, and it hasn't landed yet. */
const ADDING = 'adding';
/**
 * The history entry one of these is going Back from (its step closed with a button), until that has landed. Another
 * one opening at the same moment (the phone menu's "New team": the menu closes, the window opens) waits for it, then
 * adds its own step: both at once would trip over each other, and Back would leave the page.
 */
let goingBack: string | null = null;
export const stepIsLeaving = (): boolean => goingBack !== null;

/** A step's state says it's something open over the page (one of the marks): a window, the menu, a chat's files. */
export const isStep = (state: unknown): boolean =>
  Object.entries((state as Marks) ?? {}).some(([mark, on]) => on === true && mark !== 'chatOpened' && mark !== 'overList');

/** The browser puts a page back where it was when you come back to it. On phones not the first step's (usePhoneBack). */
let firstKeepsPlace = false;
const usualRestoration = () => (firstKeepsPlace && !(window.history.state as { idx?: number } | null)?.idx ? 'manual' : 'auto');
export function keepPlaceOnFirst(on: boolean): void {
  firstKeepsPlace = on;
  window.history.scrollRestoration = usualRestoration();
}

/**
 * Lets Back (the phone's back button or gesture, or the browser's) close something that covers the page, like a
 * window or the phone menu, instead of leaving the page under it (asked by the user 24 Dec 2026).
 *
 * Opening it adds a step to the browser's history: the same address, with a mark (`mark` in the history entry's
 * state, so the address doesn't change). Back takes that step away: then `onBack` is called, which closes it and
 * says true, or keeps it open and says false ("Discard this task?" → Keep editing): then the step goes back on.
 * Closed any other way (✕, Save, Esc), the step is taken away too, so the next Back goes where it went before.
 * Going to another page while it's open should replace the step (`navigate(to, { replace: true })`), or Back
 * from there would come back to it; an old step that's left (after a refresh, say) is taken away when it's reached.
 */
export function useBackCloses(mark: string, open: boolean, onBack: () => boolean) {
  const location = useLocation();
  const navigate = useNavigate();
  const state = location.state as Marks;
  const marked = Boolean(state?.[mark]);
  // The history entry we added (its key), or ADDING, or null.
  const ours = useRef<string | null>(null);
  // The entry we've asked to go back from (once: React runs effects twice while developing).
  const leaving = useRef<string | null>(null);
  const onBackRef = useRef(onBack);
  useEffect(() => {
    onBackRef.current = onBack;
  });

  useEffect(() => {
    const here = { pathname: location.pathname, search: location.search, hash: location.hash };
    const others = Object.fromEntries(Object.entries(state ?? {}).filter(([k]) => k !== mark));
    if (leaving.current !== location.key) leaving.current = null;
    if (goingBack && goingBack !== location.key) goingBack = null; // it has landed
    if (open && marked) {
      if (ours.current === ADDING) ours.current = location.key; // our step has landed
      return;
    }
    if (open) {
      // Not marked: our step was taken away (Back), or it was never added (it has just opened).
      if (ours.current && ours.current !== ADDING) {
        ours.current = null;
        if (onBackRef.current()) return;
      }
      if (ours.current === ADDING) return; // asked already (React runs effects twice while developing)
      if (goingBack === location.key) return; // another one's step is going: this runs again once it's gone
      ours.current = ADDING;
      // Coming back to this step (the window closed), the browser would put the page back where it was now: but
      // it can't move while the window is open, and something may have started moving it since (a new task's
      // card being shown). So: left where it is, for this step only (set back below, once we're back on it).
      window.history.scrollRestoration = 'manual';
      navigate(here, { state: { ...others, [mark]: true } });
      return;
    }
    if (marked) {
      // Closed, on a step with the mark: ours (closed with a button), or an old one (after a refresh, or back from a
      // page it was left for). Under it is always the same page without the mark (that's where it was added): back
      // to that, so no empty step is left for Back to waste a press on.
      ours.current = null;
      if (leaving.current === location.key) return;
      if (goingBack === location.key) return; // (another one closed in the same moment: its step goes first, then this runs again)
      leaving.current = location.key;
      if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) {
        goingBack = location.key;
        navigate(-1);
      } else navigate(here, { replace: true, state: Object.keys(others).length ? others : null }); // nothing under it
      return;
    }
    // Closed, and our step gone (or replaced by another page's). (Still ADDING: it's on its way, and goes once it lands.)
    if (ours.current !== ADDING) ours.current = null;
    window.history.scrollRestoration = usualRestoration();
  }, [open, marked, location.key]); // (navigate and the state are read as they are then)
}
