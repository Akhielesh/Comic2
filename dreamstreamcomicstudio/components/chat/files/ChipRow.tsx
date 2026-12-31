// What is attached to the message being written. On a phone it is one row that moves sideways, so ten files leave room to
// write; on anything wider it wraps.
import React, { useEffect, useRef } from 'react';
import { cn } from '../../../lib/utils';

/** On touch each ✕ is a 44 px target centred near its corner, so the chips stand far enough apart that none reaches a neighbour. */
const ROW = 'mb-1 flex gap-2 overflow-x-auto overscroll-x-contain px-2 pb-0.5 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:overflow-visible coarse:gap-5 coarse:pe-5 coarse:pt-[18px]';

export const ChipRow: React.FC<{ count: number; children: React.ReactNode }> = ({ count, children }) => {
  const row = useRef<HTMLDivElement>(null);
  const before = useRef(count);
  useEffect(() => {
    // The one that was just added is the one to see.
    if (count > before.current && row.current) row.current.scrollLeft = row.current.scrollWidth;
    before.current = count;
  }, [count]);
  return (
    <div ref={row} role="group" aria-label="Attachments" className={cn('ds-fade-edge-x sm:[animation:none] sm:[mask-image:none]', ROW)}>
      {children}
    </div>
  );
};
