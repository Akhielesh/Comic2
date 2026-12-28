// The site header over Chat, which fills the window: out of sight and out of reach (inert) until a mouse meets the top
// edge, or the keyboard asks for it. A touch screen has no hover, so nothing there can land on a header nobody can see.

import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { TRANSITION, Z } from '../chat/studioDesign';
import { Button } from '../ds/Button';

export function RevealHeader({ children }: { children: React.ReactNode }) {
  const [openedBy, setOpenedBy] = useState<'mouse' | 'keyboard' | null>(null);
  const open = openedBy !== null;
  const headerRef = useRef<HTMLDivElement>(null);
  const showRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (openedBy === 'keyboard') headerRef.current?.querySelector<HTMLElement>('a[href], button')?.focus();
  }, [openedBy]);
  return (
    <div
      data-slot="reveal-header"
      className={cn('sticky top-0 h-0', Z.header)}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') setOpenedBy(null);
      }}
      onBlur={(e) => {
        if (openedBy === 'keyboard' && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOpenedBy(null);
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open || e.defaultPrevented) return;
        setOpenedBy(null);
        showRef.current?.focus();
      }}
    >
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-3 coarse:hidden"
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse') setOpenedBy('mouse');
        }}
      />
      <Button ref={showRef} variant="secondary" size="sm" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2" onClick={() => setOpenedBy('keyboard')}>
        Show the site menu
      </Button>
      <div ref={headerRef} inert={!open} className={cn('absolute inset-x-0 top-0 motion-reduce:transition-none', TRANSITION, open ? 'translate-y-0 shadow-[shadow:var(--ds-shadow-panel)]' : '-translate-y-full')}>
        {children}
      </div>
    </div>
  );
}
