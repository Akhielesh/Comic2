// The Redraw tray (VIS-2; docs/features/direct.md § The Redraw tray): one slim ink bar above the page list and in the
// page editor whenever drawn art is out of date — "3 changes waiting · pages 3 and 5" — that opens into the jobs that
// bring it up to date (shared/comic/direct/tray.ts redrawTray: every change to one panel is one panel redraw; a page is
// one page redraw when that is cheaper or a panel can't be redrawn alone), each with its reasons in words, its own
// price, and Keep the old drawing (free) where this visit's picks can be reverted exactly.
//
//   one item tapped   the person's direct ask: it starts at once and states its cost (the server's balance check, the
//                     budget and a fresher price still stop it)
//   Redraw all        two or more jobs, past the big-spend line, under confirm 'always' or over the comic's budget:
//                     ONE Approve here first; then the jobs run one after another (each waits for the one before to
//                     finish: no timers), and the run stops at the first refusal, gate or failure and says so
//
// Above the list, the Change card for the newest directed take (ChangeCard). Phones: a 44 px bar that opens a bottom
// sheet; tablets and desktops expand inline. Prices in muted ink beside ink buttons (no colour on or beside a price);
// governed people read a share of their usage, never dollars. Progress is said in one polite live region.

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import type { ComicDoc } from '../../../../shared/comic/doc';
import type { PriceBook } from '../../../../shared/comic/modelLock';
import { panelBoxOf } from '../../../../shared/comic/assets/effects';
import { priceMoved } from '../../../../shared/comic/workPlan';
import { itemAction, itemWhy, keepOldDrawingOps, redrawTray, trayApproveReason, trayLine, type TrayApproveReason, type TrayItem } from '../../../../shared/comic/direct/tray';
import { kidsControlsOf } from '../../../../shared/comic/direct/profile';
import { MUTED, OVERLINE, RADIUS_PANEL } from '../../../chat/studioDesign';
import type { StudioActOutcome, StudioController } from '../../types';
import { actOutcomeOf } from '../../actOutcome';
import { useCostFormat } from '../../board/costFormat';
import { GhostButton, useClickGuard } from '../../board/ui';
import { useFormFactor } from '../../mobile/useFormFactor';
import { BottomSheet } from '../../mobile/sheets/BottomSheet';
import { panelFixKey, rememberPanelFixRun, settlePanelFixRun, type PanelFixRun } from '../panelFixModel';
import { PanelCrop } from './BeforeAfter';
import { ChangeCard, changedTakeOf } from './ChangeCard';

export interface RedrawTrayProps {
  studio: StudioController;
  doc: ComicDoc;
  byok: boolean;
  prices?: PriceBook;
  /** Only these pages (the page editor: its own page). */
  pageIds?: readonly string[];
  /** Open the list at once (the QA scene and the Gallery). */
  defaultOpen?: boolean;
  className?: string;
}

/** What the run of "Redraw all" says. */
interface RunState {
  total: number;
  done: number;
  /** The run is over: its closing words. */
  ended?: string;
}

const NOT_ENOUGH = 'BILLING_DENIED';

/** The closing words of an outcome that stopped a job (null: it started or finished). */
export const stopWords = (outcome: StudioActOutcome | null, kid = false): string | null => {
  if (!outcome || outcome.aborted) return null;
  if (outcome.gated) return 'Waiting for your Approve in the chat.';
  if (outcome.ok) return null;
  if (outcome.code === NOT_ENOUGH) return kid ? 'Not enough drawing time left. Ask a grown-up for more.' : 'Not enough left for this redraw. The chat says how to go on.';
  return `${outcome.error?.trim() || 'That redraw didn’t start.'}${outcome.retryable ? ' Try again when you’re ready.' : ''}`;
};

const approveWords = (reason: TrayApproveReason, count: number, where: string, kid: boolean): string => {
  const what = kid ? `Draw ${count === 1 ? 'this' : `these ${count}`} again on ${where}?` : `Redraw ${count === 1 ? 'this change' : `${count} changes`} on ${where}?`;
  if (reason === 'budget') return `${what} It goes over the budget set for this comic.`;
  if (reason === 'big') return `${what} It’s past the amount you asked to approve first.`;
  if (reason === 'always') return `${what} You asked to approve every spend first.`;
  return what;
};

export const RedrawTray: React.FC<RedrawTrayProps> = ({ studio, doc, byok, prices, pageIds, defaultOpen, className }) => {
  const cost = useCostFormat(studio.caps);
  // The big-picture words follow the Panel sheet's one rule (kidsControlsOf = LAY's layoutAudienceOf).
  const kid = kidsControlsOf(doc, studio.caps ?? undefined);
  const ff = useFormFactor();
  const phone = ff.widthClass === 'compact';
  const listId = useId();
  const barRef = useRef<HTMLButtonElement>(null);
  const { busyKey, fire } = useClickGuard(2500);
  const [open, setOpen] = useState(!!defaultOpen);
  const [approving, setApproving] = useState<{ reason: TrayApproveReason; ids: string[]; usd: Record<string, number>; total: number } | null>(null);
  const [run, setRun] = useState<RunState | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [, bump] = useState(0);
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  const docRef = useRef(doc);
  docRef.current = doc;
  const studioRef = useRef(studio);
  studioRef.current = studio;

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  const opts = useMemo(() => ({ byok, ...(prices ? { prices } : {}), ...(pageIds ? { pageIds } : {}) }), [byok, prices, pageIds]);
  const tray = useMemo(() => redrawTray(doc, opts), [doc, opts]);
  const take = changedTakeOf(doc, pageIds);
  const running = !!run && run.ended === undefined;
  const entries = studio.undoEntries ? studio.undoEntries() : null;
  const neverOff = cost.governed || studio.caps?.youngCreator === true;

  if (!tray.items.length && !tray.busy.length && !take && !run?.ended) return null;

  const pageOf = (id: string) => doc.pages.find((p) => p.id === id);

  /** Send one job (the panel's run is remembered so its Panel sheet shows it too). */
  const send = async (item: TrayItem): Promise<StudioActOutcome | null> => {
    const page = docRef.current.pages.find((p) => p.id === item.pageId);
    const from = page?.render.asset?.path;
    const panelRun: PanelFixRun | null =
      item.kind === 'panel' && from ? { fixId: 'direct', from, usd: item.usd, errorBefore: page?.render.error, updatedBefore: page?.render.updatedAt } : null;
    const key = item.kind === 'panel' ? panelFixKey(docRef.current.id, item.pageId, item.panelIds[0]) : '';
    if (panelRun) rememberPanelFixRun(key, panelRun);
    let outcome: StudioActOutcome | null = null;
    try {
      outcome = actOutcomeOf(await studioRef.current.act(item.action));
    } catch {
      outcome = { ok: false, aborted: false, retryable: true, gated: false };
    }
    if (panelRun) rememberPanelFixRun(key, settlePanelFixRun(panelRun, outcome));
    return outcome;
  };

  const redrawOne = (item: TrayItem) => {
    if (!online || running) return;
    setNotes((n) => {
      const next = { ...n };
      delete next[item.id];
      return next;
    });
    fire(item.id, async () => {
      const words = stopWords(await send(item), kid);
      if (words) setNotes((n) => ({ ...n, [item.id]: words }));
    });
  };

  /** The approved jobs, one after another: each is read fresh (the doc moved), and a price past the approved one stops it. */
  const runAll = async (ids: string[], approved: Record<string, number>) => {
    setRun({ total: ids.length, done: 0 });
    let done = 0;
    for (const id of ids) {
      const fresh = redrawTray(docRef.current, opts).items.find((i) => i.id === id);
      if (!fresh) continue; // already up to date (drawn by an earlier job, or kept as it was)
      if (priceMoved(approved[id] ?? fresh.usd, fresh.usd)) {
        setRun({ total: ids.length, done, ended: `The price moved since you approved, so ${plural(ids.length - done, 'redraw')} didn’t start. Nothing more was used.` });
        return;
      }
      const words = stopWords(await send(fresh), kid);
      if (words) {
        setRun({ total: ids.length, done, ended: `${done ? `${done} of ${ids.length} redrawn. ` : ''}${words}` });
        return;
      }
      done += 1;
      setRun({ total: ids.length, done });
    }
    setRun({ total: ids.length, done, ended: kid ? 'All drawn again!' : `${done === ids.length ? 'All' : `${done} of ${ids.length}`} redrawn.` });
  };

  const redrawAll = () => {
    if (!online || running || !tray.items.length) return;
    const reason = trayApproveReason(doc, tray.items, neverOff);
    const usd = Object.fromEntries(tray.items.map((i) => [i.id, i.usd]));
    if (reason) {
      setApproving({ reason, ids: tray.items.map((i) => i.id), usd, total: tray.usd });
      return;
    }
    void runAll(tray.items.map((i) => i.id), usd);
  };

  const approve = () => {
    const a = approving;
    setApproving(null);
    if (a) void runAll(a.ids, a.usd);
  };

  const keepOld = (item: TrayItem, ops: NonNullable<ReturnType<typeof keepOldDrawingOps>>) => {
    const which = item.kind === 'panel' ? `panel ${item.panelNs[0]}` : `page ${item.pageN}`;
    void studio.patch(ops, { undo: true, label: `Keep the old drawing of ${which}` });
    bump((n) => n + 1);
  };

  const where = tray.pageNs.length === 1 ? `page ${tray.pageNs[0]}` : `pages ${tray.pageNs.join(', ')}`;
  const line = tray.items.length
    ? trayLine(tray, kid)
    : tray.busy.length
      ? `Page ${tray.busy[0].n} is being drawn · its changes wait`
      : take
        ? kid
          ? 'A new drawing is ready'
          : `Page ${take.n} redrawn · before and after`
        : kid
          ? 'All drawn'
          : 'Everything is up to date';
  const status = running ? `Redrawing ${run!.done + 1} of ${run!.total}…` : run?.ended ?? (online ? '' : 'You’re offline. Redraw when you’re back online.');

  const itemRow = (item: TrayItem) => {
    const page = pageOf(item.pageId);
    const r = page?.render;
    const imgAspect = r?.asset?.w && r.asset.h ? r.asset.w / r.asset.h : 2 / 3;
    const box = page && item.kind === 'panel' ? panelBoxOf(doc, page, item.panelIds[0]) : null;
    const revert = entries ? keepOldDrawingOps(doc, item, entries) : null;
    const why = itemWhy(item);
    const name = item.kind === 'panel' ? `Panel ${item.panelNs[0]} · page ${item.pageN}` : `Page ${item.pageN}`;
    return (
      <li key={item.id} className="flex min-w-0 gap-2.5 py-2" data-testid="tray-item" data-kind={item.kind}>
        <div className="w-14 shrink-0">
          <PanelCrop url={r?.asset ? studio.urlFor(r.asset, { width: 160 }) : undefined} box={box} imgAspect={imgAspect} alt={`${name} as drawn`} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="m-0 text-[13px] font-medium text-[var(--ds-ink)]">{name}</p>
          <p className={cn('m-0 text-[12px] leading-snug [overflow-wrap:anywhere]', MUTED)}>{item.reasons.join(' · ')}</p>
          {why && <p className={cn('m-0 text-[11px] leading-snug', MUTED)}>{why}</p>}
          {item.light && <p className={cn('m-0 text-[11px] leading-snug', MUTED)}>A free light filter shows the new light until it’s redrawn.</p>}
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <GhostButton
              size="sm"
              className="min-w-0 coarse:min-h-11"
              busy={busyKey === item.id}
              keepFocusWhileBusy
              disabled={!online || running}
              onClick={() => redrawOne(item)}
              data-testid="tray-redraw"
            >
              <span className="min-w-0 truncate">{itemAction(item, kid)}</span>{' '}
              <span className={cn('shrink-0 font-normal tabular-nums', MUTED)}>· {cost.quote(item.usd)}</span>
            </GhostButton>
            {revert && (
              <GhostButton size="sm" className="min-w-0 coarse:min-h-11" disabled={running} onClick={() => keepOld(item, revert)} data-testid="tray-keep">
                <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden /> <span className="min-w-0 truncate">{kid ? 'Keep it how it was' : 'Keep the old drawing'}</span>{' '}
                <span className={cn('shrink-0 font-normal', MUTED)}>· free</span>
              </GhostButton>
            )}
          </div>
          {!revert && entries && item.kind === 'panel' && !kid && (
            <p className={cn('m-0 text-[11px] leading-snug', MUTED)}>Keep the old drawing isn’t offered here: change it back in the Panel sheet, or redraw it.</p>
          )}
          {notes[item.id] && (
            <p role="status" className="m-0 text-[12px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">
              {notes[item.id]}
            </p>
          )}
        </div>
      </li>
    );
  };

  const list = (
    <div id={listId} className="flex min-w-0 flex-col gap-2" data-testid="tray-list">
      {take && <ChangeCard studio={studio} doc={doc} page={take} byok={byok} {...(prices ? { prices } : {})} phone={phone} kid={kid} onKeep={() => bump((n) => n + 1)} />}
      {tray.busy.length > 0 && (
        <p className={cn('m-0 text-[12px] leading-snug', MUTED)}>
          {tray.busy.map((b) => `Page ${b.n} is being drawn`).join(' · ')}. Its changes wait until it finishes.
        </p>
      )}
      {tray.items.length > 0 && <ul className="m-0 flex min-w-0 list-none flex-col divide-y divide-[var(--ds-hairline)] p-0">{tray.items.map(itemRow)}</ul>}
      {approving ? (
        <div className={cn('flex min-w-0 flex-col gap-2 border border-[var(--ds-hairline)] p-2.5', RADIUS_PANEL)} data-testid="tray-approve" role="group" aria-label="Approve the redraws">
          <p className="m-0 text-[13px] leading-snug text-[var(--ds-ink)]">{approveWords(approving.reason, approving.ids.length, where, kid)}</p>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <GhostButton size="sm" className="coarse:min-h-11" onClick={approve} data-testid="tray-approve-go">
              Approve <span className={cn('font-normal tabular-nums', MUTED)}>· {cost.quote(approving.total)}</span>
            </GhostButton>
            <GhostButton size="sm" className="coarse:min-h-11" onClick={() => setApproving(null)}>
              Not now
            </GhostButton>
          </div>
        </div>
      ) : (
        tray.items.length > 1 && (
          <div className="flex min-w-0 justify-end">
            <GhostButton size="sm" className="min-w-0 coarse:min-h-11" disabled={!online || running} onClick={redrawAll} data-testid="tray-redraw-all">
              <span className="shrink-0">{kid ? 'Draw them all again' : 'Redraw all'}</span>{' '}
              <span className={cn('min-w-0 truncate font-normal tabular-nums', MUTED)}>· {cost.quote(tray.usd)}</span>
            </GhostButton>
          </div>
        )
      )}
    </div>
  );

  return (
    <section aria-label="Redraw tray" data-testid="redraw-tray" data-state={running ? 'running' : approving ? 'approve' : tray.items.length ? (tray.items.length > 1 ? 'many' : 'one') : tray.busy.length ? 'drawing' : 'take'} className={cn('min-w-0', className)}>
      <div className={cn('flex min-w-0 items-center gap-2 border border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] px-2.5 py-1', RADIUS_PANEL)}>
        <button
          ref={barRef}
          type="button"
          aria-expanded={open}
          aria-controls={phone ? undefined : listId}
          aria-haspopup={phone ? 'dialog' : undefined}
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left text-[13px] text-[var(--ds-ink)]"
          data-testid="tray-bar"
        >
          <span className={cn('shrink-0', OVERLINE)}>{kid ? 'To draw' : 'Redraw'}</span>
          <span className="min-w-0 flex-1 truncate" data-testid="tray-line">
            {line}
          </span>
          {!phone && (open ? <ChevronUp className="h-4 w-4 shrink-0" aria-hidden /> : <ChevronDown className="h-4 w-4 shrink-0" aria-hidden />)}
        </button>
        {!phone && !open && tray.items.length > 0 && (
          <GhostButton size="sm" className="shrink-0" disabled={!online || running} onClick={tray.items.length > 1 ? () => { setOpen(true); redrawAll(); } : () => redrawOne(tray.items[0])} data-testid="tray-quick">
            {tray.items.length > 1 ? (kid ? 'Draw all' : 'Redraw all') : itemAction(tray.items[0], kid)}{' '}
            <span className={cn('font-normal tabular-nums', MUTED)}>· {cost.quote(tray.items.length > 1 ? tray.usd : tray.items[0].usd)}</span>
          </GhostButton>
        )}
      </div>
      <p role="status" aria-live="polite" className={cn('m-0 mt-1 text-[12px] leading-snug empty:hidden', running || run?.ended ? 'text-[var(--ds-ink)]' : MUTED)} data-testid="tray-status">
        {status}
      </p>
      {phone ? (
        <BottomSheet open={open} onClose={() => setOpen(false)} label="Changes waiting to be redrawn" title={kid ? 'To draw' : 'Changes waiting'} anchorRef={barRef} detents={['half', 'full']}>
          <div className="min-w-0 px-4 pb-4">{list}</div>
        </BottomSheet>
      ) : (
        open && <div className="mt-2 min-w-0">{list}</div>
      )}
    </section>
  );
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export default RedrawTray;
