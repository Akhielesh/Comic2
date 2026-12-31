// Several live cards in one (docs/design/widgets.md). A line for each says what it says now, all of them at once: nothing
// takes turns, so nothing is gone when someone looks. The lines stay together at the top; the one picked shows its card
// under them, and "Read again" asks every source once more.
import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import type { ChatArtifact, WidgetStackArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { announce } from '../../ds/announce';
import { Icon } from '../../icons';
import { FADE_IN, FOCUS_RING, INK, MUTED, RADIUS_CONTROL, STATUS_INK, TRANSITION, WIDGET_BODY, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_VALUE, WRAP_TEXT } from '../studioDesign';
import { DensityProvider, GlanceMeta, LiveDataContext, Surface, SurfaceBody, SurfaceTitle, useCompact, useWidgetView } from './kit';
import { WidgetViewProvider } from './kit/viewState';
import type { StackLine } from './data/stackModel';
import { listWords } from './data/figures';
import { whenText } from './marketWords';
import './data/data.css';

interface WidgetStackProps {
  data: WidgetStackArtifact;
  /** Draws a card the way the chat does (handed in, so this file and the list of cards do not need each other). */
  renderEmbedded: (artifact: ChatArtifact) => React.ReactNode;
}

type Read = (item: ChatArtifact, label: string | undefined, now: Date) => StackLine;
/** Reading what a card says knows every card there is, so it is loaded with the first of these cards, not with the chat. */
const useReader = (): Read | null => {
  const [read, setRead] = useState<Read | null>(null);
  useEffect(() => {
    let gone = false;
    void import('./data/stackModel').then((m) => { if (!gone) setRead(() => m.lineOf); });
    return () => { gone = true; };
  }, []);
  return read;
};

interface Slot {
  item: ChatArtifact;
  asOf?: string;
  busy?: boolean;
  /** The last reading did not work; the card still shows the one before. */
  failed?: boolean;
}
const FAILED = 'could not be read again, so this is what was there before.';

export const WidgetStack: React.FC<WidgetStackProps> = ({ data, renderEmbedded }) => {
  const compact = useCompact();
  const panel = useId();
  const read = useReader();
  const [slots, setSlots] = useState<Slot[]>(() => (data.items ?? []).filter((i) => i?.type).map((item) => ({ item })));
  const [open, setOpen] = useWidgetView<number>('open', 0);
  const lines = useMemo(() => (read ? slots.map((s, i) => read(s.item, data.labels?.[i], new Date())) : []), [read, slots, data.labels]);
  const put = useCallback((at: number, next: Partial<Slot>) => setSlots((all) => all.map((s, i) => (i === at ? { ...s, ...next } : s))), []);
  const again = useCallback(async (at: number, item: ChatArtifact, patch?: Record<string, unknown>): Promise<boolean> => {
    if (!item.origin) return true;
    put(at, { busy: true, failed: false });
    try {
      const { refreshArtifact } = await import('../../../services/chatApi');
      const result = await refreshArtifact(item.origin.tool, { ...item.origin.args, ...(patch ?? {}) });
      const next = result.artifacts.find((a) => a.type === item.type) ?? result.artifacts[0];
      if (!next) throw new Error('empty');
      put(at, { item: { ...next, origin: item.origin }, asOf: result.asOf, busy: false });
      return true;
    } catch {
      put(at, { busy: false, failed: true });
      return false;
    }
  }, [put]);
  if (!slots.length) return null;

  const nameOf = (i: number): string => lines[i]?.name ?? (data.labels?.[i] || `Card ${i + 1}`);
  const latest = slots.map((s) => s.asOf ?? '').sort().pop() || data.readAt;
  const time = latest ? `As of ${whenText(latest)}` : null;
  const title = data.label ?? 'Several things at once';
  const busy = slots.some((s) => s.busy);
  const failed = slots.flatMap((s, i) => (s.failed ? [nameOf(i)] : []));
  const chosen = slots[open];

  if (compact) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <div className="data-box">
            <ul aria-label={title} className="stack-parts m-0 list-none p-0" style={{ '--stack-parts': Math.min(4, slots.length) } as React.CSSProperties}>
              {slots.map((_, i) => (
                <li key={i} className="flex min-w-0 items-start gap-2.5">
                  <Icon name={lines[i]?.icon ?? 'dashboard'} size={20} className={cn('shrink-0', MUTED)} />
                  <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2.5">
                    <span className={WIDGET_LABEL}><bdi>{nameOf(i)}</bdi></span>
                    {lines[i]?.says ? <span className={cn(WIDGET_VALUE, WRAP_TEXT)}><bdi>{lines[i].says}</bdi></span> : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <GlanceMeta className="mt-1.5" items={[data.label, time]} />
        </SurfaceBody>
      </Surface>
    );
  }

  const readAll = async () => {
    const worked = await Promise.all(slots.map((s, i) => again(i, s.item)));
    announce(worked.every(Boolean) ? 'Everything was read again.' : 'Not everything could be read again.');
  };
  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <div className="flex flex-wrap items-start justify-between gap-x-3">
          <div className="min-w-0">
            <SurfaceTitle>{title}</SurfaceTitle>
            <GlanceMeta items={[time]} />
          </div>
          {slots.some((s) => s.item.origin) ? <Button size="sm" variant="ghost" className="-me-2.5" disabled={busy} onClick={() => void readAll()}><Icon name="refresh" size={16} motion={busy ? 'working' : 'none'} />{busy ? 'Reading' : 'Read again'}</Button> : null}
        </div>
        <ul className="m-0 mt-2 list-none p-0">
          {slots.map((_, i) => (
            <li key={i} className={cn('border-0 border-solid border-[var(--ds-hairline-soft)]', i > 0 && 'border-t')}>
              <button type="button" aria-expanded={open === i} aria-controls={panel} onClick={() => setOpen(open === i ? -1 : i)} className={cn('flex w-full min-w-0 items-center gap-3 py-2.5 text-start can-hover:hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, TRANSITION, FOCUS_RING)}>
                <Icon name={lines[i]?.icon ?? 'dashboard'} size={20} className={cn('shrink-0', open === i ? INK : MUTED)} />
                <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4">
                  <span className={cn(WIDGET_BODY, WRAP_TEXT, open === i && 'font-semibold')}><bdi>{nameOf(i)}</bdi></span>{' '}
                  {lines[i]?.says ? <span className={cn(WIDGET_VALUE, WRAP_TEXT)}><bdi>{lines[i].says}</bdi></span> : null}
                </span>
                <Icon name="chevron-down" size={16} className={cn('shrink-0', MUTED, TRANSITION, open === i && 'rotate-180')} />
              </button>
            </li>
          ))}
        </ul>
        {failed.length ? <p role="status" className={cn(WIDGET_LABEL_SIZE, STATUS_INK.attention, 'mt-1')}>{`${listWords(failed)} ${FAILED}`}</p> : null}
        <div id={panel}>
          {chosen ? (
            <section key={open} aria-label={nameOf(open)} className={cn('mt-3 border-0 border-t border-solid border-[var(--ds-hairline)] pt-3 [&>[data-surface]]:[--widget-pad:0px] [&>[data-surface]>[data-surface-body]:not(:last-child)]:pb-3', FADE_IN, TRANSITION, chosen.busy && 'opacity-60')}>
              <LiveDataContext.Provider value={{ canRefresh: !!chosen.item.origin, refreshing: !!chosen.busy, asOf: chosen.asOf, refresh: async (patch) => void (await again(open, chosen.item, patch)), error: chosen.failed ? `${nameOf(open)} ${FAILED}` : undefined }}>
                {/* A view of its own: two cards in here may both have an "open" or a "sort". */}
                <WidgetViewProvider><DensityProvider value="detailed">{renderEmbedded(chosen.item)}</DensityProvider></WidgetViewProvider>
              </LiveDataContext.Provider>
            </section>
          ) : null}
        </div>
      </SurfaceBody>
    </Surface>
  );
};
