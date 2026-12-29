// What is on its way while the old screen stays: the pressed item says so (usePendingView), and after a moment a thin
// ink line runs along the top edge.

import React, { createContext, useContext, useEffect, useState } from 'react';
import { cn } from '../../lib/utils';
import { INK, Z } from '../chat/studioDesign';

/** The view asked for and not on screen yet (App provides it). */
export const PendingViewContext = createContext<string | null>(null);
export const usePendingView = (): string | null => useContext(PendingViewContext);

/** A quick change shows no line at all. */
export const PROGRESS_AFTER_MS = 120;

export function TopProgress({ active }: { active: boolean }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!active) {
      setShown(false);
      return;
    }
    const timer = setTimeout(() => setShown(true), PROGRESS_AFTER_MS);
    return () => clearTimeout(timer);
  }, [active]);
  if (!active || !shown) return null;
  return (
    <div role="progressbar" aria-label="Opening" data-slot="top-progress" className={cn('pointer-events-none fixed inset-x-0 top-[var(--sa-top,0px)] h-0.5', INK, Z.toast)}>
      <div className="ds-progress-indeterminate h-full motion-reduce:bg-current" />
    </div>
  );
}
