import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, LayoutDashboard, MessageSquarePlus } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { Badge } from '../../ds/Badge';
import { Button } from '../../ds/Button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../ds/Dialog';
import { IconButton } from '../../ds/IconButton';
import { Segmented } from '../../ds/Segmented';
import { useMakesRoom } from '../../reader/readerStore';
import { ArtifactBoundary } from '../artifacts/ArtifactBoundary';
import { ACTING_ARTIFACT_TYPES, DENSITY_AWARE_TYPES } from '../artifacts/ChatArtifacts';
import type { WidgetDensity } from '../artifacts/kit';
import { WidgetFrame } from '../artifacts/WidgetFrame';
import { INK, MUTED } from '../studioDesign';
import { AddToDashboard } from './AddToDashboard';
import { boardWidgetFor } from './boardTile';
import type { WallItem } from './wallItems';

const SIZES = [
  { value: 'compact', label: 'Compact' },
  { value: 'detailed', label: 'Detailed' }
] as const;

interface WidgetDetailProps {
  item: WallItem;
  /** The neighbours in the list the person came from. */
  previous?: WallItem;
  next?: WallItem;
  onShow: (item: WallItem) => void;
  onTry: (prompt: string) => void;
  onClose: () => void;
  /** Leaving the gallery altogether (Open dashboard). */
  onLeave: () => void;
}

/**
 * A sample must not act for real. Cards that answer in the chat post `dreamstream:send`; while one is on show here that
 * event stops at the window, before the chat behind can send it. Practice prompts (`dreamstream:compose`) become Try it.
 * A sample file is not put into the next message either (`dreamstream:attach`). What was held back is said.
 */
const useSampleOnly = (onTry: (prompt: string) => void): 'sent' | 'added to your message' | null => {
  const [blocked, setBlocked] = useState<'sent' | 'added to your message' | null>(null);
  const tryRef = useRef(onTry);
  tryRef.current = onTry;
  useEffect(() => {
    let passing = false;
    const stopSend = (e: Event) => {
      e.stopImmediatePropagation();
      setBlocked('sent');
    };
    const stopAttach = (e: Event) => {
      e.stopImmediatePropagation();
      setBlocked('added to your message');
    };
    const takeCompose = (e: Event) => {
      const text = (e as CustomEvent<{ text?: string }>).detail?.text;
      if (passing || !text) return;
      e.stopImmediatePropagation();
      passing = true;
      tryRef.current(text);
      passing = false;
    };
    window.addEventListener('dreamstream:send', stopSend, true);
    window.addEventListener('dreamstream:attach', stopAttach, true);
    window.addEventListener('dreamstream:compose', takeCompose, true);
    return () => {
      window.removeEventListener('dreamstream:send', stopSend, true);
      window.removeEventListener('dreamstream:attach', stopAttach, true);
      window.removeEventListener('dreamstream:compose', takeCompose, true);
    };
  }, []);
  return blocked;
};

/** A file opened from the example is read over the gallery; the example is back when the file is closed. */
export const WidgetDetail: React.FC<WidgetDetailProps> = (props) => (useMakesRoom(props.item.id) ? null : <Example {...props} />);

/** One widget at full size, working, with the two things to do next: ask for a real one, or put it on a dashboard. */
const Example: React.FC<WidgetDetailProps> = ({ item, previous, next, onShow, onTry, onClose, onLeave }) => {
  const [density, setDensity] = useState<WidgetDensity>('detailed');
  const [adding, setAdding] = useState(false);
  const blocked = useSampleOnly(onTry);
  const body = useRef<HTMLDivElement>(null);
  const twoSizes = !!item.type && DENSITY_AWARE_TYPES.has(item.type);
  // A card whose buttons write to a calendar or answer for the person is only shown here.
  const showOnly = !!item.type && ACTING_ARTIFACT_TYPES.includes(item.type) && item.type !== 'clarify';
  const def = boardWidgetFor(item.type);

  useEffect(() => {
    setAdding(false);
    if (body.current) body.current.scrollTop = 0;
    // The arrow just pressed goes off at the first and last widget: keep the keyboard in the panel.
    const at = document.activeElement;
    if (at instanceof HTMLButtonElement && at.disabled) at.closest<HTMLElement>('[role="dialog"]')?.focus();
  }, [item.id]);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        size="lg"
        scrimClassName="place-items-end p-0 sm:place-items-center sm:p-4"
        // Start on the panel: the first control can be a button inside the sample.
        onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); }}
        // One height for every widget, so the arrows stay under the pointer while stepping through.
        className="flex h-[calc(var(--app-h,100dvh)-2rem)] flex-col gap-0 overflow-hidden rounded-b-none p-0 sm:h-[min(48rem,calc(var(--app-h,100dvh)-2rem))] sm:max-w-3xl sm:rounded-b-[var(--ds-radius-panel)]"
      >
        {/* On a phone held sideways the widget needs the height more than the words about it, which its tile has said. */}
        <div className="flex min-w-0 shrink-0 flex-col gap-1 px-4 pb-3 pt-4 pr-14 compact-h:pb-2 sm:px-6 sm:pr-16">
          <div className="flex min-w-0 items-center gap-2">
            <DialogTitle className="min-w-0 truncate">{item.label}</DialogTitle>
            <Badge variant="outline" className="shrink-0">Sample data</Badge>
          </div>
          <DialogDescription className="text-[13px] leading-5 compact-h:sr-only">{item.line || 'A widget the assistant can show you.'}</DialogDescription>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--ds-hairline-soft)] px-4 pb-3 sm:px-6">
          {twoSizes ? (
            <Segmented<WidgetDensity> label="Size" size="sm" className="w-48 shrink-0" value={density} onChange={setDensity} options={SIZES} />
          ) : (
            <span className={cn('text-[12px] leading-4', MUTED)}>One size</span>
          )}
          <div className="flex shrink-0 items-center gap-1">
            <IconButton label={previous ? `Previous: ${previous.label}` : 'Previous'} size="sm" disabled={!previous} onClick={() => previous && onShow(previous)}>
              <ChevronLeft />
            </IconButton>
            <IconButton label={next ? `Next: ${next.label}` : 'Next'} size="sm" disabled={!next} onClick={() => next && onShow(next)}>
              <ChevronRight />
            </IconButton>
          </div>
        </div>

        <div ref={body} data-widget-detail={item.id} className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain bg-[var(--ds-canvas)] px-4 py-4 sm:px-6">
          <div className="my-auto min-w-0 shrink-0">
            <ArtifactBoundary key={item.id} label={item.type}>
              <div inert={showOnly}>
                <WidgetFrame type={item.type ?? 'sample'} densityAware={twoSizes} forcedDensity={twoSizes ? density : 'detailed'}>
                  {item.node}
                </WidgetFrame>
              </div>
            </ArtifactBoundary>
          </div>
        </div>

        <div className="flex shrink-0 flex-col gap-3 border-t border-[var(--ds-hairline)] px-4 pb-[calc(var(--sa-bottom-eff,0px)+1rem)] pt-3 sm:px-6 sm:pb-4">
          {adding && def ? (
            <AddToDashboard key={item.id} item={item} def={def} onCancel={() => setAdding(false)} onLeave={onLeave} />
          ) : (
            <>
              {item.prompt ? (
                <p className={cn('m-0 text-[13px] leading-5 compact-h:hidden', INK)}>
                  <span className={MUTED}>Ask: </span>“{item.prompt}”
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                {item.prompt ? (
                  <Button onClick={() => onTry(item.prompt!)} className="flex-1 sm:flex-none">
                    <MessageSquarePlus aria-hidden="true" />
                    Try it
                  </Button>
                ) : null}
                {def ? (
                  <Button variant="outline" onClick={() => setAdding(true)} className="flex-1 sm:flex-none">
                    <LayoutDashboard aria-hidden="true" />
                    Add to dashboard
                  </Button>
                ) : null}
                {/* Here and not under the card: under a tall card nobody saw why the button they pressed did nothing. */}
                <p role="status" className={cn('m-0 w-full text-[12px] leading-4 sm:w-auto sm:min-w-0 sm:flex-1 sm:text-right', MUTED)}>
                  {blocked
                    ? `This is a sample, so nothing was ${blocked}.${item.prompt ? ' Use Try it to ask for a real one.' : ''}`
                    : showOnly
                      ? 'The buttons on this sample are switched off, so nothing reaches your calendar.'
                      : item.prompt
                        ? 'Try it fills the message box. You send it.'
                        : ''}
                </p>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
