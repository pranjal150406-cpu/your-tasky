import { useEffect, useState } from 'react';
import { reducedMotion } from '../utils/motion';

/**
 * For something that closes at once but goes away smoothly. `open` is false right away, so Back, Esc and its button
 * already work as if it's gone; it only stays on the page (`shown`) for `ms` more, with `leaving` on, to slide out
 * (styles.css). Opened again meanwhile, it turns around where it is. With "reduce motion" on, it's gone at once.
 */
export function useLeaving(open: boolean, ms: number) {
  const [there, setThere] = useState(open);
  if (open && !there) setThere(true);
  const leaving = there && !open;
  useEffect(() => {
    if (!leaving) return;
    const gone = setTimeout(() => setThere(false), ms);
    return () => clearTimeout(gone);
  }, [leaving, ms]);
  return { shown: open || (leaving && !reducedMotion()), leaving };
}
