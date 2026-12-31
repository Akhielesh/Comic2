/**
 * The code behind a menu button (the studio menu, the account menu, Stream Studio's), kept in a file of its own so a
 * first load carries just the button. It is fetched when the button is pointed at or focused, or on the press.
 *
 * It is not React.lazy: a file that cannot be fetched (the connection dropped, or a release replaced it) would throw
 * while drawing and take the whole screen down, a reply being written or a call included. Here the menu simply says so
 * (`onFail`), and the next press asks again.
 */
import { useEffect, useRef, useState } from 'react';

export function useMenuCode<M>(load: () => Promise<M>, open: boolean, onFail: () => void): { code: M | null; preload: () => void } {
  const [code, setCode] = useState<M | null>(null);
  const failed = useRef(onFail);
  failed.current = onFail;
  useEffect(() => {
    if (!open || code) return undefined;
    let wanted = true;
    load().then(
      (module) => wanted && setCode(() => module),
      () => wanted && failed.current()
    );
    return () => {
      wanted = false;
    };
  }, [open, code, load]);
  const preload = () => {
    if (!code) load().then((module) => setCode(() => module), () => undefined);
  };
  return { code, preload };
}
