import React, { useEffect, useRef } from 'react';
import { cn } from '../../../../lib/utils';
import { Dialog, DialogContent, DialogTitle } from '../../../ds/Dialog';
import { useMakesRoom } from '../../../reader/readerStore';

// Expand in place: a card opens full size over the page it is on, instead of taking the side panel. The ds Dialog
// supplies the layer, the focus, Esc, the back gesture and the scroll lock. A file opened from the card closes it: the
// reader stands beside the chat, where the card still is.

export const ExpandLightbox: React.FC<{
  title?: string;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ title, onClose, children }) => {
  const reading = useMakesRoom();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (reading) close.current();
  }, [reading]);
  return (
    <Dialog
      open={!reading}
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
};
