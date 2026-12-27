import { useEffect, useState } from 'react';

/**
 * False until the browser has drawn the page once with `ready` true; from then on, true. For what may come a moment
 * after the rest, like a big decoration: the first time, a browser needs a while to draw it, and nobody should wait for
 * the rest because of that.
 */
export function useAfterPaint(ready: boolean) {
  const [after, setAfter] = useState(false);
  useEffect(() => {
    if (!ready || after) return;
    // The first call comes just before that picture is drawn, the second one just before the next.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setAfter(true));
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, after]);
  return after;
}
