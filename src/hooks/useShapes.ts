import { useLayoutEffect, useState } from 'react';

/** The shapes come in after this long (styles.css, `sk-in`): what loads faster never shows them. */
const COME_MS = 200;

// The shapes on the screen (components/Skeletons.tsx): how many, since when, and when the last ones went.
let many = 0;
let since = 0;
let until = 0;

/** There are shapes on the screen, or there were until just now. */
export const shapesSeen = () => performance.now() - since > COME_MS && (many > 0 || performance.now() - until < 100);

/** For the real thing: true if it takes the place of shapes. Then it doesn't come in from nothing (styles.css: `from-shape`, `at-once`). */
export const useFollows = (): boolean => useState(shapesSeen)[0];

/**
 * For shapes: true if they follow others. (The app has opened, and now its page loads; your teams are there, and now a
 * team's tasks load.) Then they're there at once: coming in once more, the page would blink.
 */
export function useShapes(): boolean {
  const [follow] = useState(shapesSeen);
  useLayoutEffect(() => {
    if (many++ === 0 && !follow) since = performance.now();
    return () => {
      if (--many === 0) until = performance.now();
    };
  }, [follow]);
  return follow;
}
