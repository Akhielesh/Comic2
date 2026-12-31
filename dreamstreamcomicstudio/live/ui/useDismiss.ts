// A panel opened by a button: Escape and a press outside `box` close it. A touch has no "mouse left".
import { useEffect, useRef, type RefObject } from 'react';

export function useDismiss(open: boolean, close: () => void, box: RefObject<HTMLElement | null>): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && latest.current();
    const onPress = (e: PointerEvent) => !box.current?.contains(e.target as Node) && latest.current();
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPress);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPress);
    };
  }, [open, box]);
}
