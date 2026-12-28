import { useLayoutEffect, useRef } from 'react';
import { followTop } from '../utils/phoneTop';

/**
 * Phones: while you scroll down, the top of the page turns into a small bar, and back again at the top (asked by the
 * user 28 Dec 2026, who had to go all the way up for the menu; picked from three ways: "It turns into a small bar").
 *
 * This is only the bar's back. The menu button, the page's name and the light/dark button are the page's own: they stay
 * at the top by themselves (see "Phones: the top turns into a small bar" in styles.css), and utils/phoneTop.ts makes them
 * small on the way. `card`: the page has a coloured top (DayTop.tsx), which becomes the bar itself; until it's there,
 * what goes by under the menu button melts into the page's colour.
 */
export default function PhoneBar({ card }: { card: boolean }) {
  const back = useRef<HTMLDivElement>(null);
  const top = useRef<ReturnType<typeof followTop> | null>(null);
  useLayoutEffect(() => {
    top.current = followTop(back.current!.closest<HTMLElement>('.app-shell')!);
    return () => top.current!.stop();
  }, []);
  // After every change of the page: another page, other words, one line more. (If nothing moved, it stops there.)
  useLayoutEffect(() => top.current!.measure());
  // (Each kind is an element of its own: one that changed into the other would slide away as the page opens.)
  return <div key={card ? 'card' : 'heading'} className={`phone-bar ${card ? 'pale' : ''}`} ref={back} aria-hidden="true" />;
}
