// NavigationRail (mobile.md §3.2): phones in landscape (height < 480) put the Chat · Board · Read
// items in a 72 px left rail — beside the keyboard, never under it — with Back at the top, so the
// 44 px header can drop its own Back. Labels collapse while the keyboard is open. `footer` sits at the
// rail's foot, clear of the home indicator: the Director Dock's pill while the Board shows (dr-dock).

import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { NavItemButton, type StudioNavItem } from './MobileTabBar';

import { FOCUS_RING } from '../../../chat/studioDesign';
export const NavigationRail: React.FC<{ items: StudioNavItem[]; onBack: () => void; footer?: React.ReactNode }> = ({ items, onBack, footer }) => (
  <nav
    aria-label="Studio views"
    data-rail
    className="flex w-[var(--rail-w,72px)] shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-[var(--ds-hairline-soft)] bg-[var(--ds-surface-strong)] py-1.5 [scrollbar-width:none]"
  >
    <button
      type="button"
      onClick={onBack}
      aria-label="Back to My comics"
      title="My comics"
      className={`press mb-1 grid h-11 w-11 shrink-0 place-items-center rounded-full text-[var(--ds-muted)] transition-colors hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] ${FOCUS_RING}`}
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
    </button>
    {items.map((item) => (
      <NavItemButton key={item.id} item={item} orientation="rail" />
    ))}
    {footer ? (
      <div data-rail-footer className="mt-auto flex shrink-0 flex-col items-center pt-1" style={{ paddingBottom: 'var(--sa-bottom-eff, 0px)' }}>
        {footer}
      </div>
    ) : null}
  </nav>
);

export default NavigationRail;
