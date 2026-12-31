/**
 * Popover — Atlas `ui-generated/popover.tsx` on Radix (`@radix-ui/react-popover`) and the `--ds-*` tokens: a small
 * non-modal panel anchored to its trigger (a filter, a quick setting, a "what is this" explanation with a link).
 *
 * Radix supplies the behaviour: the trigger toggles it (it reports `aria-expanded` and controls the panel); on open
 * focus moves into the panel, Tab leaves it, a press outside closes it and focus returns to the trigger. It is
 * portalled, flips to stay on screen and scrolls inside when the space left is short. Unlike a Tooltip it may hold
 * controls, and it opens on a press only, so it works the same on touch; what should show on rest (the words behind a
 * link) is a HoverPanel (./HoverPanel), which is this panel opened another way. While open it is the top layer
 * (./overlayLayer): Esc closes it and nothing beneath it, and a sheet that opened it stands down, so a press on one of
 * its controls never reads as a press outside the sheet.
 *
 * Mapped onto the recipes: OVERLAY on the Z.popover layer (above sheets, below toasts and tooltips), Atlas's 288 px
 * width and 16 px padding, never wider than the screen; it enters with `ds-scale-in` from the trigger's side (none
 * under reduced motion).
 */
import React from 'react';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import { cn } from '../../lib/utils';
// Not in components/ds/recipes.ts yet (a wave note adds it); from the single source.
import { OVERLAY } from '../chat/studioDesign';
import { Z } from './recipes';
import { NO_OVERLAY, useOpenState, useOverlayLayer, type OverlayState } from './overlayLayer';
import { useReducedMotion } from './useReducedMotion';

export const POPOVER_PANEL = `${OVERLAY} ${Z.popover} w-72 max-w-[calc(100vw-1rem)] max-h-[var(--radix-popover-content-available-height)] overflow-y-auto p-4 outline-none origin-[var(--radix-popover-content-transform-origin)] [overflow-wrap:anywhere]`;

export { Anchor as PopoverAnchor } from '@radix-ui/react-popover';

const PopoverState = /* @__PURE__ */ React.createContext<OverlayState>(NO_OVERLAY);

export type PopoverProps = React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Root>;

/** The popover root: open with `open` + `onOpenChange`, or on its own (`defaultOpen`). */
export function Popover({ open, defaultOpen, onOpenChange, ...props }: PopoverProps): React.ReactElement {
  const [isOpen, setOpen] = useOpenState(open, defaultOpen, onOpenChange);
  const state = React.useMemo(() => ({ open: isOpen, setOpen }), [isOpen, setOpen]);
  return (
    <PopoverState.Provider value={state}>
      <PopoverPrimitive.Root {...props} open={isOpen} onOpenChange={setOpen} />
    </PopoverState.Provider>
  );
}

export const PopoverTrigger = /* @__PURE__ */ React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Trigger>
>(function PopoverTrigger(props, ref) {
  return <PopoverPrimitive.Trigger ref={ref} data-slot="popover-trigger" {...props} />;
});

export const PopoverClose = /* @__PURE__ */ React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Close>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Close>
>(function PopoverClose(props, ref) {
  return <PopoverPrimitive.Close ref={ref} data-slot="popover-close" {...props} />;
});

export const PopoverContent = /* @__PURE__ */ React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>
>(function PopoverContent({ className, align = 'center', sideOffset = 6, collisionPadding = 8, onEscapeKeyDown, ...props }, ref) {
  const reduce = useReducedMotion();
  const { open, setOpen } = React.useContext(PopoverState);
  const close = React.useCallback(() => setOpen(false), [setOpen]);
  useOverlayLayer(open, close, { onEscapeKeyDown });
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        ref={ref}
        data-slot="popover-content"
        align={align}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        onEscapeKeyDown={onEscapeKeyDown}
        className={cn(POPOVER_PANEL, reduce ? '' : 'ds-scale-in', className)}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
});
