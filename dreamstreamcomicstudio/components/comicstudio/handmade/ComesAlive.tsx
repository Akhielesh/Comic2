// Comes Alive: the reveal. Each handwritten page sits on its own paper; when its comic page lands (a stream `ops`
// event carries the render into the doc), the handwriting cross-fades into the drawing. MAKING_SWEEP runs on the one
// page being drawn and nowhere else; under reduced motion the swap is instant and the sweep is a still glint. The line
// reads "5 of 15 drawn". Nothing here polls or sets a timer: the doc the stream updates is the only clock.
//
//   Phone    one page at a time, a swipe row (scroll-snap) that keeps the page being drawn in view.
//   Tablet   Then and now: the handwritten page on the left, the comic page on the right, page by page.
//   Desktop  a grid of pages beside the conversation (the bench is a side sheet there).
//
// A page that drifted from the cover's style says so under it, with [Redraw closer to the cover · ≈0.5%] (a direct ask
// that states its cost). Ink only: no hue near the Redraw.

import React, { useEffect, useRef } from 'react';
import { CircleAlert, CircleCheck, Hourglass, PencilLine } from 'lucide-react';
import type { RevealPage, RevealView } from '../../../shared/comic/handmade/draw';
import { Button } from '../../ds/Button';
import { MAKING_SWEEP, MUTED, OVERLINE, RADIUS_CONTROL } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import type { PricedButton } from './drawModel';

export interface ComesAliveProps {
  view: RevealView;
  urlFor(path: string | undefined, width?: number): string | undefined;
  presentation: 'phone' | 'tablet' | 'desktop';
  /** A drifted page's priced redraw (null: none offered). */
  redrawOf?(pageId: string): (PricedButton & { pageId: string }) | null;
  onRedraw?(pageId: string): void;
  busy?: string | null;
  /** A page's drawing has finished fading in (its transition's end: an event, never a timer). */
  onRevealed?(pageId: string): void;
}

/** The cross-fade between the handwriting and the drawing (the motion tokens; reduced motion: instant). */
const FADE = 'transition-opacity duration-[var(--ds-motion-slow)] ease-[var(--ds-ease)] motion-reduce:transition-none';

const STATE_WORDS: Record<RevealPage['state'], string> = { waiting: 'Waiting', drawing: 'Drawing…', drawn: 'Drawn', failed: 'Didn’t finish' };

function Paper({ src, alt, shown, onShown }: { src?: string; alt: string; shown: boolean; onShown?: () => void }) {
  return src ? (
    <img
      src={src}
      alt={shown ? alt : ''}
      aria-hidden={!shown}
      className={cn('absolute inset-0 size-full object-contain', FADE, shown ? 'opacity-100' : 'opacity-0')}
      onTransitionEnd={onShown && shown ? (e) => e.propertyName === 'opacity' && onShown() : undefined}
    />
  ) : null;
}

/** A page's frame; the one page being drawn carries the making sweep (the only one in the stage). */
function Frame({ page, making, children }: { page: RevealPage; making: boolean; children: React.ReactNode }) {
  return (
    <div className={cn('relative aspect-[3/4] w-full overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-well)]', RADIUS_CONTROL, making && MAKING_SWEEP)} data-state={page.state} data-making={making || undefined}>
      {children}
    </div>
  );
}

/** One page: its handwriting, becoming the drawing in place (phone and desktop). */
function AliveTile({ page, current, urlFor, onRevealed }: { page: RevealPage; current: boolean; urlFor: ComesAliveProps['urlFor']; onRevealed?(pageId: string): void }) {
  const drawn = page.state === 'drawn' && !!page.art;
  return (
    <Frame page={page} making={current}>
      <Paper src={urlFor(page.then[0], 720)} alt={`The handwritten page ${page.n} came from`} shown={!drawn} />
      <Paper src={drawn ? urlFor(page.art, 720) : undefined} alt={`Page ${page.n}, drawn`} shown={drawn} onShown={onRevealed ? () => onRevealed(page.pageId) : undefined} />
      {!page.then.length && !drawn && <span className={cn('absolute inset-0 grid place-items-center px-3 text-center text-[13px]', MUTED)}>Page {page.n}</span>}
    </Frame>
  );
}

function PageStatus({ page, redraw, onRedraw, busy }: { page: RevealPage; redraw: (PricedButton & { pageId: string }) | null; onRedraw?(pageId: string): void; busy?: string | null }) {
  const check = page.check;
  const Icon = page.state === 'drawn' ? (check?.ok === false ? CircleAlert : check?.ok ? CircleCheck : Hourglass) : page.state === 'drawing' ? PencilLine : page.state === 'failed' ? CircleAlert : Hourglass;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <p className="m-0 flex items-center gap-1.5 text-[13px] leading-5 text-[var(--ds-ink)]">
        <Icon className="size-3.5 shrink-0" aria-hidden />
        <span className="font-medium">Page {page.n}</span>
        <span className={MUTED}>· {STATE_WORDS[page.state]}</span>
      </p>
      {check?.ok === false && <p className={cn('m-0 text-[12.5px] leading-5', MUTED)}>{check.text}</p>}
      {check?.ok === false && redraw && onRedraw && (
        <div>
          <Button size="sm" variant="outline" onClick={() => onRedraw(page.pageId)} loading={busy === page.pageId} disabled={!!busy} aria-label={redraw.spoken}>
            {redraw.label}
          </Button>
        </div>
      )}
    </div>
  );
}

export function ComesAlive({ view, urlFor, presentation, redrawOf, onRedraw, busy, onRevealed }: ComesAliveProps) {
  // The page being drawn stays in view on a phone (a scroll, never a timer): when the stream moves it on.
  const row = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (presentation !== 'phone' || !view.current) return;
    const el = row.current?.querySelector<HTMLElement>(`[data-page="${view.current}"]`);
    el?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, [presentation, view.current]);
  const line = (
    <p className="m-0 text-[14px] font-medium leading-5 text-[var(--ds-ink)] tabular-nums" role="status" aria-live="polite">
      {view.line}
    </p>
  );
  if (presentation === 'tablet') {
    return (
      <section className="flex min-w-0 flex-col gap-3" aria-label="Then and now" data-slot="handmade-comes-alive" data-presentation="tablet">
        <div className="flex items-baseline justify-between gap-3">
          <p className={OVERLINE}>Then and now</p>
          {line}
        </div>
        <ol className="m-0 flex list-none flex-col gap-4 p-0">
          {view.pages.map((page) => {
            const drawn = page.state === 'drawn' && !!page.art;
            const current = page.pageId === view.current;
            return (
              <li key={page.pageId} className="grid min-w-0 grid-cols-2 gap-3" data-page={page.pageId}>
                <figure className="m-0 flex min-w-0 flex-col gap-1.5">
                  <figcaption className={OVERLINE}>Then</figcaption>
                  <Frame page={page} making={false}>
                    <Paper src={urlFor(page.then[0], 720)} alt={`The handwritten page ${page.n} came from`} shown />
                  </Frame>
                </figure>
                <figure className="m-0 flex min-w-0 flex-col gap-1.5">
                  <figcaption className={OVERLINE}>Now</figcaption>
                  <Frame page={page} making={current}>
                    <Paper src={drawn ? urlFor(page.art, 720) : undefined} alt={`Page ${page.n}, drawn`} shown={drawn} onShown={onRevealed ? () => onRevealed(page.pageId) : undefined} />
                  </Frame>
                  <PageStatus page={page} redraw={redrawOf?.(page.pageId) ?? null} onRedraw={onRedraw} busy={busy} />
                </figure>
              </li>
            );
          })}
        </ol>
      </section>
    );
  }
  const phone = presentation === 'phone';
  return (
    <section className="flex min-w-0 flex-col gap-3" aria-label="Your book comes alive" data-slot="handmade-comes-alive" data-presentation={presentation}>
      {line}
      <ol
        ref={row}
        className={cn('m-0 list-none p-0', phone ? '-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none]' : 'grid grid-cols-2 gap-4 xl:grid-cols-3')}
        aria-label={phone ? 'Swipe through the pages' : undefined}
      >
        {view.pages.map((page) => (
          <li key={page.pageId} data-page={page.pageId} className={cn('flex min-w-0 flex-col gap-2', phone && 'w-[82%] shrink-0 snap-center')}>
            <AliveTile page={page} current={page.pageId === view.current} urlFor={urlFor} onRevealed={onRevealed} />
            <PageStatus page={page} redraw={redrawOf?.(page.pageId) ?? null} onRedraw={onRedraw} busy={busy} />
          </li>
        ))}
      </ol>
    </section>
  );
}

export default ComesAlive;
