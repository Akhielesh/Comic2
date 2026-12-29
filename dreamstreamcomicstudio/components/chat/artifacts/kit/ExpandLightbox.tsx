import React from 'react';
import { cn } from '../../../../lib/utils';
import { Dialog, DialogContent, DialogTitle } from '../../../ds/Dialog';

// Expand in place: a card opens full size over the page it is on, instead of taking the side panel. The ds Dialog
// supplies the layer, the focus, Esc, the back gesture and the scroll lock.

export const ExpandLightbox: React.FC<{
  title?: string;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ title, onClose, children }) => (
  <Dialog
    open
    onOpenChange={(open) => {
      if (!open) onClose();
    }}
  >
    <DialogContent
      aria-describedby={undefined}
      className={cn('flex max-w-5xl flex-col gap-0 overflow-hidden bg-[var(--ds-canvas)] p-0')}
      scrimClassName="p-3 sm:p-8"
    >
      <div className="flex min-h-12 shrink-0 items-center border-b border-[var(--ds-hairline)] pl-4 pr-14">
        <DialogTitle className="truncate text-[length:var(--ds-text-md)] leading-6">{title || 'Expanded'}</DialogTitle>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4">{children}</div>
    </DialogContent>
  </Dialog>
);
