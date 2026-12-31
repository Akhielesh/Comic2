// The reader's bar lies over the page on a phone and goes away while somebody reads. The headings of a sheet stay in view,
// so they have to know: how much room to leave at the top (`pad`), and how far down the bar reaches at the moment (`now`).
import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';

export interface Bar {
  pad: number;
  now: number;
}
const NONE: Bar = { pad: 0, now: 0 };

export const useBar = (scroller: RefObject<HTMLElement | null>): Bar => {
  const [bar, setBar] = useState<Bar>(NONE);
  const read = (): void => {
    const el = scroller.current;
    const chrome = el?.closest('[data-reader-root]')?.querySelector<HTMLElement>('[data-reader-chrome]');
    // The shell writes the room it needs on the element that scrolls; sheet.css keeps it from moving anything.
    const pad = el && chrome && parseFloat(el.style.paddingTop) > 0 ? chrome.offsetHeight : 0;
    const now = pad && !chrome?.hasAttribute('inert') ? pad : 0;
    setBar((was) => (was.pad === pad && was.now === now ? was : { pad, now }));
  };
  useLayoutEffect(read);
  useEffect(() => {
    const el = scroller.current;
    const chrome = el?.closest('[data-reader-root]')?.querySelector<HTMLElement>('[data-reader-chrome]');
    if (!el || !chrome || typeof MutationObserver === 'undefined') return;
    const watch = new MutationObserver(read);
    watch.observe(el, { attributes: true, attributeFilter: ['style'] });
    watch.observe(chrome, { attributes: true, attributeFilter: ['inert', 'class'] });
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    sizes?.observe(chrome);
    return () => {
      watch.disconnect();
      sizes?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return bar;
};
