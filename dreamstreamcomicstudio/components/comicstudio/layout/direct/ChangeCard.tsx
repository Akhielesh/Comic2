// The Change card (VIS-2; docs/features/direct.md § The Change card): the page editor's and the board's card for the
// newest directed take (a panel redraw that drew the person's Panel sheet picks: VersionMeta.change, server-written).
//
//   "Panel 2 redrawn · ≈ $0.05"   what was spent, in the viewer's own money words (a share for governed people)
//   Before/After                  the panel then and now (BeforeAfter: side by side, a slider on phones, Blink, hold)
//   Followed: close-up ✓ · …      what the take's own page check read of the picks (owner decision 15; followed.ts),
//                                 in symbols and in words; absent until that check lands, or when it read nothing
//   [Keep]                        the card goes (this visit); the take stays
//   [Back to the earlier take · Free]
//                                 the take's own Undo when it is the newest edit (it brings the light filter back too,
//                                 and a spot fix's pins with their words and doodles, waiting in the tray again), else a
//                                 free switch of versions (restore_render). The new take stays in Versions.
//   [Try another · price]         the same panel drawn again from its plan, a direct ask at its price (fix_panel)
//
// Only for a take that landed while the studio was open (StudioController.takeLanded; an earlier visit's take is
// finished work) and that may show at the comic's rating; both pictures sit in the studio's SafetyVeil.
//
// Ink only: no colour on or beside a price or a control that spends. No timers, no requests of its own.

import React, { useCallback, useMemo, useState } from 'react';
import { Check, RotateCcw } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import type { AssetRef, ComicDoc, Page, Panel } from '../../../../shared/comic/doc';
import type { PriceBook } from '../../../../shared/comic/modelLock';
import { panelEditBounds } from '../../../../shared/comic/panelEdit';
import { canServeToOwner, safetyStatusOf, type ContentRating } from '../../../../shared/comic/safety';
import { showableTake, type TakeLanded } from '../../../../shared/comic/direct/trayGate';
import { panelBoxOf } from '../../../../shared/comic/assets/effects';
import { compileChangeInstruction } from '../../../../shared/comic/direct/instruction';
import { panelJobUsd } from '../../../../shared/comic/direct/tray';
import { sanitizePicks } from '../../../../shared/comic/direct/vocab';
import { followedItemsOf, followedLine } from '../../../../shared/comic/direct/followed';
import { DRAWINGS_OFF } from '../../../../shared/comic/direct/pins';
import { MUTED, RADIUS_PANEL } from '../../../chat/studioDesign';
import type { StudioController } from '../../types';
import { actOutcomeOf } from '../../actOutcome';
import { normalizeUndoLabel } from '../../useUndo';
import { useCostFormat } from '../../board/costFormat';
import { GhostButton, useClickGuard } from '../../board/ui';
import { panelFixKey, rememberPanelFixRun, settlePanelFixRun, type PanelFixRun } from '../panelFixModel';
import { SafetyVeil } from '../../safety/SafetyVeil';
import { BeforeAfter } from './BeforeAfter';
import { feelOnce } from '../../mobile/feedback';

// ── Which take the card speaks for ───────────────────────────────────────────

const kept = new Set<string>();
const keyOf = (docId: string, path: string) => `${docId}:${path}`;

/** Keep: the card for this take goes for the rest of the visit. */
export const keepTake = (docId: string, path: string): void => {
  kept.add(keyOf(docId, path));
};
/** The person kept this take's card in this visit (the chat's card reads it too). */
export const isTakeKept = (docId: string, path: string): boolean => kept.has(keyOf(docId, path));
/** Tests and the QA harness only. */
export const __resetKeptTakes = (): void => kept.clear();

/** The undo label a directed take lands under (jobs.ts panelFix takeUndo). */
export const takeUndoLabel = (panelN: number, pageN: number): string => `redraw of panel ${panelN} on page ${pageN}`;

/**
 * Every label this page's newest take can land under (jobs.ts takeUndo): a directed redraw of the panel, or (VIS-3) a fix
 * of pinned spots in the panel or across the page. Its own Undo brings back what the landing took away with it (the
 * light filter, the pins with their words and doodles), which a plain switch of versions cannot.
 */
export const takeUndoLabels = (panelN: number, pageN: number): string[] => [takeUndoLabel(panelN, pageN), `spot fix in panel ${panelN} on page ${pageN}`, `spot fix on page ${pageN}`];

/**
 * The newest page (of `pageIds`, else every page) whose current drawing is a directed take that landed while this
 * studio was open, fit to show at the comic's rating (trayGate showableTake), and not yet kept.
 */
export function changedTakeOf(doc: ComicDoc, opts: { pageIds?: readonly string[]; landed?: TakeLanded; rating: ContentRating }): Page | null {
  let best: Page | null = null;
  for (const page of doc.pages) {
    if (opts.pageIds && !opts.pageIds.includes(page.id)) continue;
    if (!showableTake(page, opts.landed, opts.rating)) continue;
    const r = page.render;
    if (kept.has(keyOf(doc.id, r.asset!.path))) continue;
    if (!best || (r.updatedAt ?? 0) > (best.render.updatedAt ?? 0)) best = page;
  }
  return best;
}

/** How much a take needs the veil at this rating (the comparison is veiled by the take that needs it most). */
const veilRank = (asset: AssetRef, rating: ContentRating): number => {
  const status = safetyStatusOf(asset.safety, rating);
  return status === 'blocked' ? 3 : status === 'over_rating' ? 2 : status === 'pending' ? 1 : 0;
};

/** The earlier take's own record (its safety verdict), from the page's versions. */
const versionAt = (page: Page, path: string): AssetRef | undefined => page.render.history.find((v) => v.path === path);

export interface ChangeCardProps {
  studio: StudioController;
  doc: ComicDoc;
  page: Page;
  byok: boolean;
  prices?: PriceBook;
  phone: boolean;
  kid?: boolean;
  /** The comic's effective rating (the pictures sit in the studio's SafetyVeil at it, like the board's). */
  rating: ContentRating;
  /** The card was kept (the host stops showing it). */
  onKeep?: () => void;
}

/**
 * VIS-4: whose pose picture (the figure, or their own pose drawing) couldn't go with a directed redraw, by name: those
 * poses were drawn from their words. Null when every POSE GUIDE went (or none was meant to).
 */
export const posesDroppedLine = (doc: Pick<ComicDoc, 'cast'>, panel: Pick<Panel, 'direction'>, ids: readonly string[] | undefined): string | null => {
  const people = (ids ?? []).map((id) => ({ id, name: doc.cast.find((c) => c.id === id)?.name?.trim() })).filter((p): p is { id: string; name: string } => !!p.name);
  if (!people.length) return null;
  const room = 'couldn’t go with it (no room beside the page’s other pictures)';
  if (people.length > 1) {
    const names = `${people.slice(0, -1).map((p) => p.name).join(', ')} and ${people[people.length - 1].name}`;
    return `The pose pictures of ${names} ${room}, so their poses were drawn from their words.`;
  }
  const [one] = people;
  const drawing = !!panel.direction?.cast?.[one.id]?.poseGuide?.guide;
  return drawing
    ? `${one.name}’s pose drawing ${room}, so ${one.name}’s pose was drawn from the panel’s words.`
    : `${one.name}’s pose figure ${room}, so ${one.name}’s pose was drawn from its words.`;
};

/** VIS-3: the pins' doodles that waited (guide pictures off): those spots were drawn from the words. Null when none. */
export const guidesHeldLine = (n: number | undefined): string | null =>
  n && n > 0 ? `${n === 1 ? 'Your drawing for a spot' : `${n} of your drawings`} waited (${DRAWINGS_OFF}), so ${n === 1 ? 'that spot was' : 'those spots were'} drawn from your words.` : null;

/**
 * VIS-4: the people shown only by their own pose drawing whose drawing waited (guide pictures off): this take carried
 * nothing of their pose. Posing the figure says it in words, which always go. Null when none.
 */
export const posesHeldLine = (doc: Pick<ComicDoc, 'cast'>, ids: readonly string[] | undefined): string | null => {
  const names = (ids ?? []).map((id) => doc.cast.find((c) => c.id === id)?.name?.trim()).filter((n): n is string => !!n);
  if (!names.length) return null;
  const who = names.length === 1 ? `${names[0]}’s pose drawing` : `The pose drawings of ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${who} waited (${DRAWINGS_OFF}), so this redraw didn’t follow ${names.length === 1 ? 'it' : 'them'}. Pose the figure in the People tab and its words go with the next redraw.`;
};

export const ChangeCard: React.FC<ChangeCardProps> = ({ studio, doc, page, byok, prices, phone, kid, rating, onKeep }) => {
  const cost = useCostFormat(studio.caps);
  const { busyKey, fire } = useClickGuard(2500);
  const [note, setNote] = useState<string | null>(null);
  const r = page.render;
  const panelId = r.change?.panelIds?.[0];
  const panel = page.panels.find((p) => p.id === panelId);
  // Try another sends the take's picks again: a directed redraw, its longer check in the quote (owner decision 15).
  const directed = sanitizePicks(r.change?.picks).length > 0;
  const usd = useMemo(() => panelJobUsd(doc, { byok, ...(prices ? { prices } : {}) }, directed), [doc, byok, prices, directed]);
  const followed = followedLine(followedItemsOf(r.change));
  // The take landed (fn-feel's `ready`): once per take in this visit, as soon as the new take's picture has loaded and
  // decoded, it gets the one glow pass (never the card, which holds a price and Try another) and, on Android, 10-30-10.
  const readyKey = r.asset?.path ? `${doc.id}:${r.asset.path}` : null;
  const onAfterShown = useCallback((el: HTMLElement) => {
    if (readyKey) feelOnce('ready', readyKey, el);
  }, [readyKey]);
  if (!panel || !r.asset?.path || !r.parentPath) return null;
  const after = r.asset.path;
  const before = r.parentPath;
  const imgAspect = r.asset.w && r.asset.h ? r.asset.w / r.asset.h : 2 / 3;
  // VIS-3: a fix of pinned spots. Across panels the comparison shows the whole page; "Try another" is not offered (its
  // pins were drawn and cleared: pinning the spot again is the way to ask for another).
  const spots = r.change?.kind === 'pins' ? (r.change.spots ?? 0) : 0;
  const acrossPanels = spots > 0 && (r.change?.panelIds?.length ?? 0) > 1;
  const dropped = r.change?.guidesDropped ?? 0;
  const posesLeft = posesDroppedLine(doc, panel, r.change?.posesDropped);
  const guidesWaited = guidesHeldLine(r.change?.guidesHeld);
  const posesWaited = posesHeldLine(doc, r.change?.posesHeld);
  const box = acrossPanels ? null : (panelBoxOf(doc, page, panel.id) ?? null);
  const label = acrossPanels ? `Page ${page.n}` : `Panel ${panel.n}`;
  const spent = typeof r.costUsd === 'number' && r.costUsd > 0 ? cost.quote(r.costUsd) : null;
  const canTry = !spots && canServeToOwner(r.asset) && panelEditBounds(page, panel.n).ok === true;
  // Both takes sit in one SafetyVeil, judged by the one that needs it most: an earlier take over the comic's rating
  // blurs the comparison with the veil's own words (Show), a take still being checked says "Checking…".
  const beforeAsset = versionAt(page, before) ?? { path: before, source: 'generated' as const, at: 0 };
  const veilAsset = veilRank(beforeAsset, rating) > veilRank(r.asset, rating) ? beforeAsset : r.asset;

  const keep = () => {
    keepTake(doc.id, after);
    onKeep?.();
  };

  const back = () =>
    fire('back', async () => {
      setNote(null);
      // The take's own Undo while it is the newest edit (it puts the light filter back too, and a spot fix's pins with
      // their words and doodles); else a free version switch.
      if (studio.canUndo && takeUndoLabels(panel.n, page.n).some((l) => studio.undoLabel === normalizeUndoLabel(l))) {
        studio.undo();
        return;
      }
      const outcome = actOutcomeOf(await studio.act({ type: 'restore_render', target: { kind: 'page', id: page.id }, path: before }));
      if (outcome && !outcome.ok && !outcome.aborted) setNote(outcome.error?.trim() || 'That didn’t go through. Every version is still in History.');
    });

  const tryAnother = () =>
    fire('again', async () => {
      setNote(null);
      const picks = sanitizePicks(r.change?.picks);
      const instruction = compileChangeInstruction(doc, page, panel, []);
      const key = panelFixKey(doc.id, page.id, panel.id);
      const sent: PanelFixRun = { fixId: 'direct', from: after, usd, errorBefore: r.error, updatedBefore: r.updatedAt };
      rememberPanelFixRun(key, sent);
      let outcome: ReturnType<typeof actOutcomeOf> = null;
      try {
        outcome = actOutcomeOf(
          await studio.act({ type: 'fix_panel', pageId: page.id, panelId: panel.id, mode: 'redraw', instruction, ...(picks.length ? { picks } : {}), quotedUsd: usd })
        );
      } catch {
        outcome = { ok: false, aborted: false, retryable: true, gated: false };
      }
      rememberPanelFixRun(key, settlePanelFixRun(sent, outcome));
      if (outcome?.gated) setNote('Waiting for your Approve in the chat.');
      else if (outcome && !outcome.ok && !outcome.aborted) setNote(outcome.error?.trim() || 'That redraw didn’t start. Nothing was drawn.');
    });

  return (
    <section
      aria-label={`${label} redrawn`}
      data-testid="change-card"
      className={cn('flex min-w-0 max-w-[560px] flex-col gap-2 border border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] p-3', RADIUS_PANEL)}
    >
      <p className="m-0 text-[13px] font-medium text-[var(--ds-ink)] [overflow-wrap:anywhere]">
        {spots
          ? `${spots === 1 ? '1 spot' : `${spots} spots`} fixed ${acrossPanels ? `on page ${page.n}` : `in panel ${panel.n} on page ${page.n}`}`
          : kid
            ? `Panel ${panel.n} is drawn again!`
            : `${label} on page ${page.n} redrawn`}
        {spent && <span className={cn('font-normal tabular-nums', MUTED)}> · {spent}</span>}
      </p>
      <SafetyVeil asset={veilAsset} rating={rating}>
        <BeforeAfter
          beforeUrl={studio.urlFor(before, { width: 640 })}
          afterUrl={studio.urlFor(after, { width: 640 })}
          box={box}
          imgAspect={imgAspect}
          label={label}
          phone={phone}
          kid={kid}
          onAfterShown={onAfterShown}
        />
      </SafetyVeil>
      {followed && (
        <p className="m-0 text-[12px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]" data-testid="change-followed">
          <span aria-hidden="true">
            <span className={MUTED}>Followed: </span>
            {followed.text}
          </span>
          <span className="sr-only">{followed.spoken}</span>
        </p>
      )}
      {dropped > 0 && (
        <p className="m-0 text-[12px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]" data-testid="change-guides-dropped">
          {dropped === 1 ? 'Your drawing for a spot' : `${dropped} of your drawings`} couldn’t go with it (no room beside the page’s other
          pictures), so {dropped === 1 ? 'that spot was' : 'those spots were'} drawn from your words.
        </p>
      )}
      {posesLeft && (
        <p className="m-0 text-[12px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]" data-testid="change-poses-dropped">
          {posesLeft}
        </p>
      )}
      {guidesWaited && (
        <p className="m-0 text-[12px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]" data-testid="change-guides-held">
          {guidesWaited}
        </p>
      )}
      {posesWaited && (
        <p className="m-0 text-[12px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]" data-testid="change-poses-held">
          {posesWaited}
        </p>
      )}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <GhostButton size="sm" className="coarse:min-h-11" onClick={keep} data-testid="change-keep">
          <Check className="h-3.5 w-3.5 shrink-0" aria-hidden /> Keep
        </GhostButton>
        <GhostButton
          size="sm"
          className="min-w-0 coarse:min-h-11"
          busy={busyKey === 'back'}
          keepFocusWhileBusy
          onClick={back}
          aria-label={`Back to the earlier take of ${acrossPanels ? `page ${page.n}` : `panel ${panel.n}`} (free). The new take stays in Versions; what was spent stays spent.`}
          data-testid="change-back"
        >
          <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden /> <span className="min-w-0 truncate">{kid ? 'Go back' : 'Back to the earlier take'}</span>{' '}
          <span className={cn('shrink-0 font-normal', MUTED)}>· Free</span>
        </GhostButton>
        {canTry && (
          <GhostButton size="sm" className="min-w-0 coarse:min-h-11" busy={busyKey === 'again'} keepFocusWhileBusy onClick={tryAnother} data-testid="change-again">
            <span className="shrink-0">{kid ? 'Try again' : 'Try another'}</span>{' '}
            <span className={cn('min-w-0 truncate font-normal tabular-nums', MUTED)}>· {cost.quote(usd)}</span>
          </GhostButton>
        )}
      </div>
      <p className={cn('m-0 text-[11px] leading-snug', MUTED)}>The earlier take stays in Versions either way, and going back is free.</p>
      {note && (
        <p role="status" className="m-0 text-[12px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">
          {note}
        </p>
      )}
    </section>
  );
};

export default ChangeCard;
