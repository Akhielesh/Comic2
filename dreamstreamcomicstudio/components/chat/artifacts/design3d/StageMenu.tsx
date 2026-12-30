import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { IconButton, MENU_ROW, MENU_ROW_CHOICE, MENU_ROW_INK, MENU_ROW_MARK, MENU_SEPARATOR } from '../../../ds';
import { nextRovingIndex } from '../../../ds/roving';
import { OVERLAY, SCALE_IN, Z } from '../../studioDesign';

// A menu and a small panel that open INSIDE the 3D instrument, not in a layer on the page. The app's own Menu
// and Popover are drawn at the end of the page, and a browser in full screen shows only the element that went
// full screen: there they would open where nobody can see them. These hang from the bar they are in (the
// nearest positioned parent), look like the app's menus (the same row and panel recipes) and keep the same
// keys: the arrows move, Home and End jump, Escape closes and gives the keyboard back to the button.

const FlyoutContext = createContext<() => void>(() => undefined);

const PANEL = cn(OVERLAY, Z.popover, SCALE_IN, 'absolute right-0 top-full mt-1 max-h-[16rem] w-max min-w-[11rem] max-w-[min(18rem,calc(100cqw-1rem))] origin-top-right overflow-y-auto p-1');

interface StageFlyoutProps {
  /** The button's name. */
  label: string;
  icon: React.ReactNode;
  /** `menu`: a list of actions. `panel`: something to read. */
  kind?: 'menu' | 'panel';
  busy?: boolean;
  className?: string;
  children: React.ReactNode;
}

export const StageFlyout: React.FC<StageFlyoutProps> = ({ label, icon, kind = 'menu', busy, className, children }) => {
  const id = useId();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  }, []);
  const closeFromItem = useCallback(() => close(true), [close]);

  // Opening moves the keyboard in: to the first row of a menu, to the panel itself for something to read.
  useEffect(() => {
    if (!open) return;
    const el = panel.current;
    const first = kind === 'menu' ? el?.querySelector<HTMLElement>('[role^="menuitem"]') : el;
    first?.focus();
  }, [open, kind]);

  // A press anywhere else closes it and leaves the keyboard where the person put it.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      const at = e.target as Node;
      if (!panel.current?.contains(at) && !trigger.current?.contains(at)) close(false);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [open, close]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === 'Tab') {
      close(false);
      return;
    }
    if (kind !== 'menu') return;
    const rows = Array.from(panel.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []);
    const next = nextRovingIndex(e.key, rows.indexOf(document.activeElement as HTMLElement), rows.map(() => true));
    if (next === null) return;
    e.preventDefault();
    rows[next].focus();
  };

  return (
    <>
      <IconButton
        ref={trigger}
        label={label}
        size="sm"
        aria-haspopup={kind === 'menu' ? 'menu' : 'dialog'}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-busy={busy || undefined}
        className={className}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {icon}
      </IconButton>
      {open && (
        <div ref={panel} id={id} role={kind === 'menu' ? 'menu' : 'group'} aria-label={label} tabIndex={-1} onKeyDown={onKeyDown} className={cn(PANEL, 'outline-none', kind === 'panel' && 'p-3')}>
          <FlyoutContext.Provider value={closeFromItem}>{children}</FlyoutContext.Provider>
        </div>
      )}
    </>
  );
};

interface StageMenuItemProps {
  onSelect: () => void;
  /** Set for a row that is on or off; the tick shows which. */
  checked?: boolean;
  /** The key that does the same from the 3D view. */
  hint?: string;
  children: React.ReactNode;
}

export const StageMenuItem: React.FC<StageMenuItemProps> = ({ onSelect, checked, hint, children }) => {
  const close = useContext(FlyoutContext);
  const choice = checked !== undefined;
  return (
    <button
      type="button"
      role={choice ? 'menuitemcheckbox' : 'menuitem'}
      aria-checked={choice ? checked : undefined}
      tabIndex={-1}
      onClick={() => {
        close();
        onSelect();
      }}
      className={cn(MENU_ROW, MENU_ROW_INK.default, 'hover:bg-[var(--ds-overlay-hover)]', choice && MENU_ROW_CHOICE)}
    >
      {choice && (
        <span className={MENU_ROW_MARK} aria-hidden="true">
          {checked && <Check className="size-4" />}
        </span>
      )}
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</span>
      {hint && (
        <kbd aria-hidden="true" className="hidden shrink-0 font-sans text-[11px] leading-4 text-[var(--ds-muted)] can-hover:inline">
          {hint}
        </kbd>
      )}
    </button>
  );
};

export const StageMenuSeparator: React.FC = () => <div role="separator" className={MENU_SEPARATOR} />;
