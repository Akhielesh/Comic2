// The Layout sheet (LAY-1; docs/features/page-compositions.md § The Layout sheet): every layout this page can take, the
// Director's pick first, each with its fit word and a "Same as page N" note where it would repeat a neighbour. Free.
//
//   • An undrawn page changes on a tap (or Enter / Space): one page_composition op through studio.patch, with Undo.
//     Arrows and [ ] move through the layouts; Shuffle asks the chooser for another; Mirror and the star picture are
//     settings of the chosen layout. More layouts adds every other drawable one for the page's panel count.
//   • A drawn page keeps its art: picking a layout previews it, and "Redraw page N to this layout · price" is the
//     person's direct ask (it starts on the tap, states its cost, and the balance check and a stale price still stop it
//     at Approve). The layout is set, then the page redraws; a refusal puts the old layout back.
//   • A drawn page made editable (shown in its frames; LAY-2) re-crops on a tap: free, with Undo; the drawing, its words
//     and its cuts stay and only the frames move. Each layout says "Fits the drawing" or "Needs a redraw to fit"; on one
//     that needs it, "Redraw page N to fit this layout · price" is the person's direct ask, as above.
//   • Where cells pages are on (cellsOn), the cells layouts are among the choices.
//   • Kids (layoutAudienceOf) get three big cards and Shuffle, plain names and no fit jargon.
//
// Ink only: the cards, the price and the Redraw button carry no hue. People on DreamStream's allowance read a share of
// their usage (cost.quote), never dollars. No timers and no requests of its own.

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { FlipHorizontal2, RotateCcw, Shuffle } from 'lucide-react';
import type { CompositionParams } from '../../../shared/comic/doc';
import type { PriceBook } from '../../../shared/comic/modelLock';
import { youngCreatorOf } from '../../../shared/comic/capabilities';
import { layoutAudienceOf, youngLayoutsFor } from '../../../shared/comic/composition/audience';
import { cellsOn } from '../../../shared/comic/composition/cells';
import { layoutLockWords, pickComposition, rechoosePages } from '../../../shared/comic/composition/change';
import { aspectValue } from '../../../shared/comic/composition/family';
import { invertCompositionOp } from '../../../shared/comic/composition/ops';
import type { DocOp } from '../../../shared/comic/ops';
import { inverseOps } from '../../../shared/comic/undo';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, MUTED, OVERLINE, RADIUS_CONTROL, TRANSITION, Z } from '../../chat/studioDesign';
import { Segmented } from '../../ds/Segmented';
import { actOutcomeOf, mayBeDrawing, unsureWhy, whyNotDrawn } from '../actOutcome';
import { pageDrawUsd } from '../board/boardModel';
import { useCostFormat } from '../board/costFormat';
import { GhostButton, useClickGuard } from '../board/ui';
import { AdaptiveSheet } from '../mobile/sheets/AdaptiveSheet';
import type { StudioController } from '../types';
import { CompositionThumb } from './CompositionThumb';
import { layoutGroupsOf, layoutSheetView, spokenLabelOf, starChoicesFor, thumbFor, type LayoutOption } from './layoutModel';
import { pageArtOf } from './pageArt';

/** The sheet's words, plain or for kids (never "child", an age or a name). */
export const layoutCopy = (kids: boolean, n: number) => ({
  heading: kids ? `Panels on page ${n}` : `Layout · page ${n}`,
  group: kids ? `Ways to lay out page ${n}` : `Layouts for page ${n}`,
  pick: kids ? 'The Director picked this' : "The Director's pick",
  now: 'On the page now',
  open: `Pick a layout and page ${n} changes at once, free. Undo takes it back.`,
  drawn: kids ? `Page ${n} is drawn. Pick another way to place the panels, then draw it again.` : `Page ${n} is drawn. Pick a layout to see it, then redraw the page to it.`,
  redraw: `Redraw page ${n} to this layout`,
  recrop: kids
    ? `Page ${n} is drawn. Pick another way to place the panels and the picture is cut to fit, free.`
    : `Page ${n} is drawn and its panels are editable. A layout re-crops the drawing, free; Undo puts it back.`,
  recropped: (name: string) => `Page ${n} is re-cropped as ${name}.`,
  redrawFit: `Redraw page ${n} to fit this layout`,
  redrawFitFailed: (why: string) => `${why ? `${why} ` : ''}Page ${n} wasn't redrawn.`,
  shuffle: kids ? 'Try another' : 'Shuffle',
  mirror: 'Mirror',
  star: 'Star picture',
  more: (k: number) => `More layouts (${k})`,
  keys: 'Arrows or [ ] move through the layouts. Enter uses one.',
  done: (name: string) => `Page ${n} is now ${name}.`,
  gated: (name: string) => `Waiting for your Approve in the chat. Page ${n} shows ${name} until it is redrawn; Undo puts its old layout back.`,
  redrawing: (name: string) => `Redrawing page ${n} as ${name}.`,
  refused: (why: string) => `${why ? `${why} ` : ''}Page ${n} wasn't redrawn, so its layout is back as it was.`,
  refusedKept: (why: string) => `${why ? `${why} ` : ''}Page ${n} wasn't redrawn. It kept the new layout; Undo puts the old one back.`,
  unknown: (why: string) => `${why} Page ${n} may still be drawing. It shows here when it lands.`,
  failed: "That layout didn't save. Try again.",
  redrawFailed: `That layout didn't save, so page ${n} wasn't redrawn. Try again.`,
  nothing: kids ? 'Nothing else fits this page.' : 'No other layout fits this page.'
});

export interface LayoutPickerProps {
  studio: StudioController;
  pageId: string;
  /** The person's own key (prices in dollars, BYOK rates). */
  byok: boolean;
  /** The person's PriceBook: the Redraw price is the one the server's gate names. */
  prices?: PriceBook;
  /** Focus the chosen card when it opens (a sheet). */
  autoFocus?: boolean;
  /** In the page editor's Layout panel: every layout at once, in groups, each drawn with the page's own pictures. The
   *  page beside it is the preview, so only a drawn page (which waits for its redraw) keeps one here. */
  inline?: boolean;
  className?: string;
}

export const LayoutPicker: React.FC<LayoutPickerProps> = ({ studio, pageId, byok, prices, autoFocus, inline = false, className }) => {
  const doc = studio.doc;
  const page = doc?.pages.find((p) => p.id === pageId);
  const forKids = doc ? layoutAudienceOf(doc, studio.caps) : false;
  // Beside the page there is room for every layout, so only a young creator gets the three big cards there.
  const kids = inline ? !!doc && youngLayoutsFor(doc, studio.caps) : forKids;
  const cost = useCostFormat(studio.caps);
  const { busyKey, fire } = useClickGuard(2500);
  const [more, setMore] = useState(false);
  // Cells layouts where cells pages are on for this person and book (LAY-2).
  const cells = doc ? cellsOn(doc, studio.caps) : false;
  const view = useMemo(() => (doc && page ? layoutSheetView(doc, page, { kids, calm: forKids, more: more || inline, cells }) : null), [doc, page, kids, forKids, more, inline, cells]);
  const groups = useMemo(() => (inline && !kids && view ? layoutGroupsOf(view.options) : null), [inline, kids, view]);
  // The arrows walk the cards in the order they are seen.
  const options = useMemo(() => (groups ? groups.flatMap((g) => g.options) : view?.options ?? []), [groups, view]);
  // In the editor's panel nothing is picked until the person picks: the page beside it is what they have now.
  const startKey = (options.find((o) => o.current) ?? (inline ? undefined : options[0]))?.key;
  const [selected, setSelected] = useState<string | undefined>(startKey);
  const [mirror, setMirror] = useState<boolean | undefined>(undefined);
  const [star, setStar] = useState<number | undefined>(undefined);
  const [note, setNote] = useState<string | null>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const keysId = useId();
  const priceId = useId();

  const chosen = options.find((o) => o.key === selected) ?? options.find((o) => o.current) ?? (inline ? undefined : options[0]);
  const tabStop = chosen?.key ?? options[0]?.key;
  useEffect(() => {
    if (!autoFocus) return;
    groupRef.current?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')?.focus({ preventScroll: true });
    // Once, when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!doc || !page || !view) return null;
  const n = page.n;
  const copy = layoutCopy(kids, n);
  // A drawn page previews and redraws; a drawn page in its frames re-crops on a tap (free).
  const recrop = view.recrop;
  const drawn = view.lock === 'drawn' && !recrop;
  if (view.lock === 'frames' || view.lock === 'empty' || view.lock === 'drawing') {
    return <p className={cn('m-0 text-[12.5px]', MUTED, className)}>{layoutLockWords(view.lock, n)}</p>;
  }

  const paramsOf = (o: LayoutOption): CompositionParams | undefined => {
    if (o.key !== chosen?.key) return o.params;
    const m = mirror ?? !!o.params?.mirror;
    const h = star ?? o.params?.hero;
    const p: CompositionParams = { ...(m && o.entry.params.mirror ? { mirror: true as const } : {}), ...(h && o.entry.params.hero ? { hero: h } : {}) };
    return Object.keys(p).length ? p : undefined;
  };
  const sameParams = (a?: CompositionParams, b?: CompositionParams) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});
  const opFor = (o: LayoutOption, params = paramsOf(o)): DocOp | null => pickComposition(doc, page, o.entry, params, cells);

  /** An undrawn page takes the layout now; a drawn page in its frames is re-cropped to it (free, with Undo). */
  const apply = (o: LayoutOption, params = paramsOf(o)) => {
    if (drawn) return;
    if (o.current && sameParams(params, page.composition?.params)) return;
    const op = opFor(o, params);
    if (!op) return;
    setNote(recrop ? copy.recropped(o.name) : copy.done(o.name));
    void studio.patch([op], { label: `Undo layout on page ${n}`, onFailed: () => setNote(copy.failed) });
  };

  const select = (o: LayoutOption, use = false) => {
    if (o.key !== chosen?.key) {
      setMirror(undefined);
      setStar(undefined);
    }
    setSelected(o.key);
    if (use) apply(o, o.key === chosen?.key ? paramsOf(o) : o.params);
  };

  const step = (by: number) => {
    if (!options.length) return;
    const at = Math.max(0, options.findIndex((o) => o.key === chosen?.key));
    const next = options[(at + by + options.length) % options.length];
    select(next);
    groupRef.current?.querySelector<HTMLElement>(`[data-key="${next.key}"]`)?.focus({ preventScroll: true });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === ']') step(1);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === '[') step(-1);
    else if (e.key === 'Home') step(-Math.max(0, options.findIndex((o) => o.key === chosen?.key)));
    else if (e.key === 'End') step(options.length - 1 - Math.max(0, options.findIndex((o) => o.key === chosen?.key)));
    else if ((e.key === 'Enter' || e.key === ' ') && chosen && (e.target as HTMLElement).getAttribute('role') === 'radio') apply(chosen);
    else return;
    e.preventDefault();
  };

  const shuffle = () => {
    if (drawn) {
      const next = options.find((o) => o.key !== chosen?.key && !o.current && o.sameAs === null) ?? options.find((o) => o.key !== chosen?.key);
      if (next) select(next);
      return;
    }
    if (recrop) {
      // Another layout the drawing fits (the chooser lays out open pages; a drawn one keeps its drawing).
      const next =
        options.find((o) => o.key !== chosen?.key && !o.current && o.drawing?.word === 'Fits the drawing' && o.sameAs === null) ??
        options.find((o) => o.key !== chosen?.key && !o.current);
      if (!next) return setNote(copy.nothing);
      select(next, true);
      return;
    }
    const [choice] = rechoosePages(doc, [page.id], { kids: forKids, shuffle: true, cells });
    if (!choice) return setNote(copy.nothing);
    setSelected(choice.composition.id);
    setMirror(undefined);
    setStar(undefined);
    const o = options.find((x) => x.key === choice.composition.id);
    setNote(copy.done(o?.name ?? choice.composition.id));
    void studio.patch([{ op: 'page_composition', pageId: page.id, composition: choice.composition }], { label: `Undo layout on page ${n}`, onFailed: () => setNote(copy.failed) });
  };

  const usd = drawn || recrop ? pageDrawUsd(doc, page.id, byok, prices) : 0;
  /**
   * The note after a layout was saved and its redraw was asked for. The old layout goes back only when the server said
   * no: with no answer the page may be drawing, and its picture belongs to the new layout.
   */
  const redrawEnded = async (out: ReturnType<typeof actOutcomeOf>, name: string, back: DocOp[]) => {
    if (out?.gated) return setNote(copy.gated(name));
    if (!out || out.ok) return setNote(copy.redrawing(name));
    if (mayBeDrawing(out)) return setNote(copy.unknown(unsureWhy(out)));
    let putBack = true;
    if (back.length) await studio.patch(back, { undo: false, onFailed: () => (putBack = false) });
    const why = whyNotDrawn(out, youngCreatorOf(studio.caps));
    setNote(putBack ? copy.refused(why) : copy.refusedKept(why));
  };
  /**
   * A re-crop that needs a redraw to fit: the page drawn again to the layout it now has. Where cells pages are on, the
   * drawing follows the page's cells (its frames). Elsewhere it follows the page's sentence, which a re-crop leaves as it
   * was, so the page first leaves its frames and takes the layout's sentence (one Undo puts both back; a refused redraw
   * puts them back at once), and the redraw draws the layout the person picked, not the old one.
   */
  const redrawToFit = () =>
    fire('redraw', async () => {
      if (!cells) {
        const op = chosen ? opFor(chosen) : null;
        if (!chosen || !op) return;
        const ops: DocOp[] = [{ op: 'page_frames', pageId: page.id, artMode: null }, op];
        const back = inverseOps(doc, ops);
        let saved = true;
        await studio.patch(ops, { label: `Undo layout on page ${n}`, onFailed: () => (saved = false) });
        if (!saved) return setNote(copy.redrawFailed);
        await redrawEnded(actOutcomeOf(await studio.act({ type: 'render_pages', pageIds: [page.id], force: true, quotedUsd: usd })), chosen.name, back);
        return;
      }
      const out = actOutcomeOf(await studio.act({ type: 'render_pages', pageIds: [page.id], force: true, quotedUsd: usd }));
      if (out?.gated) setNote(copy.gated(chosen?.name ?? ''));
      else if (mayBeDrawing(out)) setNote(copy.unknown(unsureWhy(out)));
      else if (out && !out.ok) setNote(copy.redrawFitFailed(whyNotDrawn(out, youngCreatorOf(studio.caps))));
      else if (chosen) setNote(copy.redrawing(chosen.name));
    });
  const redraw = (o: LayoutOption) =>
    fire('redraw', async () => {
      const op = opFor(o);
      if (!op) return;
      const back = invertCompositionOp(doc, op as Extract<DocOp, { op: 'page_composition' }>) ?? [];
      // The redraw spends only on a layout that saved: a refused or lost save never draws the old layout at a price.
      let saved = true;
      await studio.patch([op], { label: `Undo layout on page ${n}`, onFailed: () => (saved = false) });
      if (!saved) return setNote(copy.redrawFailed);
      await redrawEnded(actOutcomeOf(await studio.act({ type: 'render_pages', pageIds: [page.id], force: true, quotedUsd: usd })), o.name, back);
    });

  const aspect = aspectValue(doc.format.pageAspect);
  const stars = chosen && !kids ? starChoicesFor(doc, chosen.entry) : [];
  const chosenParams = chosen ? paramsOf(chosen) : undefined;
  const preview = chosen ? thumbFor(doc, chosen.entry, chosenParams) : { cells: [] };
  const changed = chosen && (!chosen.current || !sameParams(chosenParams, page.composition?.params));
  const art = inline ? pageArtOf(studio, doc, page) : undefined;
  const showPreview = !inline || recrop || (drawn && changed);

  const card = (o: LayoutOption) => {
    const on = o.key === chosen?.key;
    return (
      <button
        key={o.key}
        type="button"
        role="radio"
        aria-checked={on}
        tabIndex={o.key === tabStop ? 0 : -1}
        data-key={o.key}
        data-same={o.sameAs ?? undefined}
        data-drawing={o.drawing ? (o.drawing.word === 'Fits the drawing' ? 'fits' : 'redraw') : undefined}
        aria-label={spokenLabelOf(o, kids)}
        onClick={() => select(o, true)}
        className={cn(
          'flex min-w-0 flex-col items-stretch gap-1 border p-1.5 text-left',
          RADIUS_CONTROL,
          TRANSITION,
          FOCUS_RING,
          on ? 'border-[var(--ds-ink)] bg-[var(--ds-surface-strong)]' : 'border-[var(--ds-hairline)] bg-[var(--ds-surface)] hover:bg-[var(--ds-hover)]',
          kids && 'p-2.5'
        )}
      >
        {/* A repeat of the page before recedes by its picture only: dimming the whole card would take its
            words under the 4.5:1 contrast floor. */}
        <CompositionThumb cells={o.thumb.cells} shadow={o.thumb.shadow} aspect={aspect} {...(art ? { art } : inline ? { numbered: true } : {})} className={cn(o.sameAs !== null && !on && 'opacity-60')} />
        {/* The name and its note wrap: a card never cuts the words that tell two layouts apart. */}
        <span className={cn('min-w-0 font-medium leading-tight text-[var(--ds-ink)] [overflow-wrap:anywhere]', kids ? 'text-[13px]' : 'text-[11.5px]')}>{o.name}</span>
        <span className={cn('min-w-0 text-[10.5px] leading-tight [overflow-wrap:anywhere]', MUTED)} aria-hidden>
          {o.drawing && o.drawing.word !== 'Fits the drawing'
            ? 'Needs a redraw'
            : o.pick
              ? copy.pick
              : o.sameAs !== null
                ? `Same as page ${o.sameAs}`
                : !kids && o.fit && o.fit !== 'Fits'
                  ? o.fit
                  : o.current
                    ? copy.now
                    : o.drawing
                      ? 'Fits the drawing'
                      : ' '}
        </span>
      </button>
    );
  };
  const redrawRow = drawn && chosen && changed && (
    <div className="flex flex-wrap items-center gap-2" data-testid="layout-redraw">
      <GhostButton size="sm" busy={busyKey === 'redraw'} onClick={() => redraw(chosen)} aria-describedby={priceId}>
        <RotateCcw className="h-3.5 w-3.5" aria-hidden /> {copy.redraw}
      </GhostButton>
      <span id={priceId} className={cn('text-[12px] tabular-nums', MUTED)}>
        {cost.quote(usd)}
      </span>
    </div>
  );

  return (
    <div
      // Under reduced motion no button here eases: the popover's measure-then-show reveal and the focus ring on the
      // first card would otherwise start a transition (as in PanelFixes).
      className={cn('flex min-w-0 flex-col gap-3 motion-reduce:[&_button]:transition-none', className)}
      data-testid="layout-picker"
      data-kids={kids || undefined}
      // [ and ] step through the layouts from anywhere in the sheet (the cards handle their own keys first).
      onKeyDown={(e) => {
        if (e.defaultPrevented || (e.key !== '[' && e.key !== ']')) return;
        e.preventDefault();
        step(e.key === ']' ? 1 : -1);
      }}
    >
      {/* The editor's panel has its own title above this. */}
      {!inline && (
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="m-0 text-[13.5px] font-semibold text-[var(--ds-ink)]">{copy.heading}</h3>
          {!kids && <span className={OVERLINE}>Free</span>}
        </div>
      )}
      {inline && !drawn && !recrop && <p className={cn('m-0 text-[12px] leading-snug', MUTED)}>{copy.open}</p>}
      {drawn && <p className={cn('m-0 text-[12px] leading-snug', MUTED)}>{copy.drawn}</p>}
      {recrop && <p className={cn('m-0 text-[12px] leading-snug', MUTED)}>{copy.recrop}</p>}

      {chosen && showPreview && (
        // In the panel it stays in view while the layouts scroll under it: the button that spends is never out of sight.
        <div className={cn('flex items-start gap-3', inline && cn('sticky top-0 -mx-1 border-b border-[var(--ds-hairline)] bg-[var(--ds-surface)] px-1 py-2', Z.stage))} data-testid="layout-preview">
          <div className={cn('shrink-0', inline ? 'w-16 sm:w-[112px]' : 'w-[88px]')}>
            <CompositionThumb {...preview} aspect={aspect} star={chosenParams?.hero} numbered morph {...(art ? { art } : {})} />
          </div>
          <div className="min-w-0 flex-1 text-[12.5px] leading-snug">
            <p className="m-0 font-semibold text-[var(--ds-ink)]">{chosen.name}</p>
            {/* On a phone the panel is half the screen: the button keeps its room. */}
            <p className={cn('m-0 mt-0.5', MUTED, inline && 'max-sm:hidden')}>{chosen.reason}</p>
            <p className={cn('m-0 mt-1 text-[11.5px]', MUTED)}>
              {[chosen.drawing ? (chosen.drawing.word === 'Needs a redraw to fit' ? `${chosen.drawing.word} · ${cost.quote(usd)}` : chosen.drawing.word) : '', chosen.pick ? copy.pick : '', !kids && chosen.fit ? chosen.fit : '', chosen.sameAs !== null ? `Same as page ${chosen.sameAs}` : ''].filter(Boolean).join(' · ')}
            </p>
            {!kids && chosen.entry.note && <p className={cn('m-0 mt-1 text-[11.5px]', MUTED)}>{chosen.entry.note}</p>}
            {inline && redrawRow && <div className="mt-2">{redrawRow}</div>}
          </div>
        </div>
      )}

      {options.length ? (
        <div
          ref={groupRef}
          role="radiogroup"
          aria-label={copy.group}
          aria-describedby={kids ? undefined : keysId}
          onKeyDown={onKeyDown}
          className={groups ? 'flex min-w-0 flex-col gap-4' : cn('grid gap-2', kids ? 'grid-cols-3' : 'grid-cols-3 sm:grid-cols-4')}
          data-testid="layout-options"
        >
          {groups
            ? groups.map((g) => (
                <div key={g.id} role="group" aria-label={g.name} data-layout-group={g.id} className="min-w-0">
                  <h4 className="m-0 mb-1.5 text-[12.5px] font-semibold text-[var(--ds-ink)]" aria-hidden>
                    {g.name}
                  </h4>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-2">{g.options.map(card)}</div>
                </div>
              ))
            : options.map(card)}
        </div>
      ) : (
        <p className={cn('m-0 text-[12px]', MUTED)}>{copy.nothing}</p>
      )}
      {!kids && <p id={keysId} className="sr-only">{copy.keys}</p>}

      {chosen && !kids && (chosen.entry.params.mirror || stars.length > 1) && (
        <div className="flex flex-wrap items-center gap-2">
          {chosen.entry.params.mirror && (
            <GhostButton
              size="xs"
              aria-pressed={!!chosenParams?.mirror}
              onClick={() => {
                const m = !chosenParams?.mirror;
                setMirror(m);
                const p: CompositionParams = { ...(m ? { mirror: true as const } : {}), ...(chosenParams?.hero ? { hero: chosenParams.hero } : {}) };
                apply(chosen, Object.keys(p).length ? p : undefined);
              }}
            >
              <FlipHorizontal2 className="h-3 w-3" aria-hidden /> {copy.mirror}
            </GhostButton>
          )}
          {stars.length > 1 && (
            <Segmented
              size="sm"
              label={copy.star}
              value={String(chosenParams?.hero ?? stars[0])}
              options={stars.map((h) => ({ value: String(h), label: `Panel ${h}` }))}
              onChange={(v) => {
                const h = Number(v);
                setStar(h);
                apply(chosen, { ...(chosenParams?.mirror ? { mirror: true as const } : {}), hero: h });
              }}
            />
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <GhostButton size="xs" onClick={shuffle} data-testid="layout-shuffle">
          <Shuffle className="h-3 w-3" aria-hidden /> {copy.shuffle}
        </GhostButton>
        {!kids && view.more > 0 && (
          <GhostButton size="xs" onClick={() => setMore(true)} aria-expanded={false}>
            {copy.more(view.more)}
          </GhostButton>
        )}
      </div>

      {!inline && redrawRow}

      {recrop && chosen?.current && chosen.drawing?.word === 'Needs a redraw to fit' && (
        <div className="flex flex-wrap items-center gap-2" data-testid="layout-redraw-fit">
          <GhostButton size="sm" busy={busyKey === 'redraw'} onClick={redrawToFit} aria-describedby={priceId}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden /> {copy.redrawFit}
          </GhostButton>
          <span id={priceId} className={cn('text-[12px] tabular-nums', MUTED)}>
            {cost.quote(usd)}
          </span>
        </div>
      )}

      <p role="status" aria-live="polite" className={cn('m-0 min-h-[1em] text-[12px]', MUTED)}>
        {note}
      </p>
    </div>
  );
};

export interface LayoutSheetProps extends Omit<LayoutPickerProps, 'autoFocus' | 'className'> {
  open: boolean;
  onClose: () => void;
  /** The button that opened it (the popover sits below it on wider screens). */
  anchorRef?: React.RefObject<HTMLElement | null>;
}

/** The Layout sheet: a popover under the Layout button on tablets and desktops, a bottom sheet on phones. */
export const LayoutSheet: React.FC<LayoutSheetProps> = ({ open, onClose, anchorRef, ...picker }) => {
  const page = picker.studio.doc?.pages.find((p) => p.id === picker.pageId);
  return (
    <AdaptiveSheet
      open={open}
      onClose={onClose}
      label={page ? `Layout for page ${page.n}` : 'Layout'}
      {...(anchorRef ? { anchorRef, strategy: 'fixed' as const } : {})}
      placement="below"
      align="start"
      detents={['content']}
      className="w-[min(440px,calc(100vw-24px))]"
    >
      <div className="p-3" data-testid="layout-sheet">
        <LayoutPicker {...picker} autoFocus />
      </div>
    </AdaptiveSheet>
  );
};

export default LayoutSheet;
