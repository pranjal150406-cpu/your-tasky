import { useEffect, useState } from 'react';

/** The current time, refreshed exactly when each new minute starts. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let timer: number;
    const msToNextMinute = () => 60_000 - (Date.now() % 60_000);
    const tick = () => {
      setNow(new Date());
      timer = window.setTimeout(tick, msToNextMinute());
    };
    timer = window.setTimeout(tick, msToNextMinute());
    return () => window.clearTimeout(timer);
  }, []);

  return now;
}
