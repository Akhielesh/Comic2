import { useEffect, useState } from 'react';

/** Keeps the screen on while `on`, where the browser can, and lets it go after. Says whether it is held. */
export const useAwake = (on: boolean): boolean => {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!on || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let over = false;
    // The browser lets go by itself when the page is hidden, so it is asked again when the page is back.
    const ask = () => {
      if (document.hidden || (lock && !lock.released)) return;
      void navigator.wakeLock
        .request('screen')
        .then((got) => {
          if (over) return void got.release();
          lock = got;
          setHeld(true);
          got.addEventListener?.('release', () => !over && setHeld(false));
        })
        .catch(() => undefined);
    };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      over = true;
      document.removeEventListener('visibilitychange', ask);
      void lock?.release();
      setHeld(false);
    };
  }, [on]);
  return held;
};
