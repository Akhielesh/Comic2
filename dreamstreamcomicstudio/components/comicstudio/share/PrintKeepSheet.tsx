// Print & keep (PUB-4; docs/features/publishing-releases.md § Print & keep): one sheet, three ways to hold the book.
//   1. Print at home: a fold-and-staple booklet on A4 or Letter, with the three-step guide (kids: "Print my book").
//   2. Print shop PDF: a trim (Comic book, Digest, A5, Square), bleed, optional crop marks, a preflight per page and one
//      truth line above Download ("Print: Good at Digest size · RGB colour, ask your printer to convert").
//   3. Family keepsake (the owner's): the Family link, "Who is it for?" (the dedication), a QR card sheet and the booklet.
// Readers (a public link with downloads on) get the first two. Everything is made on this device, free: the host passes
// `run`, which builds the file from the owner's doc or the public snapshot (printSources.ts) and reports honest progress
// ("Page 7 of 24") with Cancel. Phone (and a phone on its side): a full-height sheet inside the safe areas, tiles
// stacked, the preflight folded, Download sticky at the bottom. From 768 px wide AND 600 px tall: two panes (the first
// page with its trim and bleed drawn on it, as it prints | the options), at most 960 px.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Check, Copy, Download, Printer, QrCode as QrIcon, Scissors, X } from 'lucide-react';
import type { Box } from '../../../shared/comic/doc';
import type { ReleasePrint } from '../../../shared/comic/release/extras';
import { dedicationFor, DEDICATION_CHARS } from '../../../shared/comic/finish';
import { BLEED_IN, fitArt, HOME_PAPERS, PAPER_SPECS, PRINT_TRIMS, SAFE_IN, TRIM_SPECS, defaultPaperFor, type HomePaper, type PrintTrim } from '../../../shared/comic/release/print';
import { EDGE_WORD, preflightBook, type PagePrintFacts } from '../../../shared/comic/release/preflight';
import { isRtl, nextRovingIndex } from '../../ds/roving';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, OVERLINE, RADIUS_CONTROL, RADIUS_PANEL, TONE_TEXT } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { Collapse } from '../../ds/Collapse';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../ds/Dialog';
import { Progress } from '../../ds/Progress';
import { Segmented } from '../../ds/Segmented';
import { Switch } from '../../ds/Switch';
import { useReducedMotion } from '../../ds/useReducedMotion';
import { friendlyExportError } from '../export/errors';
import type { ExportProgress } from '../export/batch';

export type PrintTile = 'home' | 'shop' | 'keepsake';

/** What the person asked to make. */
export type PrintJob = { kind: 'home'; paper: HomePaper } | { kind: 'shop'; trim: PrintTrim; marks: boolean } | { kind: 'cards'; paper: HomePaper; forWhom?: string };

export interface PrintKeepProps {
  /** 'owner': the studio (three tiles); 'reader': a public link with downloads on (home and shop only). */
  mode: 'owner' | 'reader';
  title: string;
  /** Kids' words ("Print my book"). */
  kids?: boolean;
  /** A handmade book: the booklet and the cards only (owner decision 19); no print-shop file. */
  handmade?: boolean;
  /** A whole collection: printed as one magazine. */
  collection?: boolean;
  /** Each page's print facts, for the preflight (absent: no per-page list, e.g. a collection). */
  facts?: readonly PagePrintFacts[];
  /** The first page's picture, for the preview with its trim and bleed. */
  previewUrl?: string;
  /** That picture's printed shape and, on a page-design plate, where the art sits on the paper (its print facts). */
  previewPage?: PreviewPage;
  /** The Family link the QR cards open (owner). */
  link?: string;
  /** The dedication already written ("Who is it for?"). */
  dedication?: string;
  /** The owner's last print choices (release.print). */
  remembered?: ReleasePrint;
  initial?: PrintTile;
  /** Make the file. Resolves with the line to show when it is saved. */
  run(job: PrintJob, ctl: { signal: AbortSignal; onProgress(p: ExportProgress): void }): Promise<string>;
  /** Owner: keep the print choice (free, release_print). */
  onRemember?(print: ReleasePrint): void;
  /** Owner: save "Who is it for?" (the dedication, ≤ 140). */
  onDedication?(text: string): void;
  /** Owner without a link yet: open the Share sheet to send it as a Family link. */
  onShareFirst?(): void;
}

/** The dedication's length: the same field and limit fn-premiere's "Who is this book for?" writes (shared/comic/finish.ts). */
export const DEDICATION_MAX = DEDICATION_CHARS;

/** Words a reader sees for lettering near the edge: they can't move it, so it is said as a fact, not an instruction. */
export const READER_EDGE_WORD = 'Words sit close to the edge on this page';

/** The previewed page: its printed shape and, on a page-design plate, the art's box on the paper (0..1). */
export type PreviewPage = Pick<PagePrintFacts, 'aspect' | 'live'>;

/** The sheet's own width rule: two panes need room both ways (a phone on its side keeps the full-height sheet). */
export const PRINT_WIDE_QUERY = '(min-width: 768px) and (min-height: 600px)';
const TILE_WORDS: Record<PrintTile, { title: string; line: string; Icon: typeof Printer }> = {
  home: { title: 'Print at home', line: 'A booklet to fold and staple', Icon: Printer },
  shop: { title: 'Print shop PDF', line: 'Trim, bleed and crop marks', Icon: Scissors },
  keepsake: { title: 'Family keepsake', line: 'The Family link, QR cards, the booklet', Icon: QrIcon }
};

/** The three steps of a home booklet, drawn (a sheet, a fold, a staple). */
export const HomeGuide: React.FC = () => (
  <ol className="m-0 grid list-none grid-cols-3 gap-2 p-0" aria-label="How to make the booklet">
    {[
      { n: 1, words: 'Print on both sides, flip on the short edge', art: <><rect x="6" y="10" width="36" height="26" rx="2" /><line x1="24" y1="10" x2="24" y2="36" strokeDasharray="2 2" /></> },
      { n: 2, words: 'Fold the stack in half', art: <><path d="M8 34 L24 12 L40 34" /><line x1="24" y1="12" x2="24" y2="36" /></> },
      { n: 3, words: 'Staple twice on the fold', art: <><rect x="14" y="8" width="20" height="30" rx="2" /><line x1="14" y1="16" x2="18" y2="16" strokeWidth="3" /><line x1="14" y1="30" x2="18" y2="30" strokeWidth="3" /></> }
    ].map((s) => (
      <li key={s.n} className={cn('flex flex-col items-center gap-1.5 border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] p-2 text-center', RADIUS_CONTROL)}>
        <svg viewBox="0 0 48 44" className="h-11 w-12 text-[var(--ds-ink)]" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          {s.art}
        </svg>
        <span className="text-[12px] leading-4 text-[var(--ds-ink)]">
          <span className="font-semibold tabular-nums">{s.n}.</span> {s.words}
        </span>
      </li>
    ))}
  </ol>
);

/**
 * The first page as it prints: the page placed on the trim as the print file places it (fitArt), its art inside the page
 * (on its page-design paper when it has one), never stretched; the trim (solid) and the lettering safe area (dashed) over
 * it; the bleed is the frame. Its height is capped so the options and Download stay in reach.
 */
export const TrimPreview: React.FC<{ trim: PrintTrim; url?: string; page?: PreviewPage; title: string }> = ({ trim, url, page, title }) => {
  const t = TRIM_SPECS[trim];
  const W = t.w + 2 * BLEED_IN;
  const H = t.h + 2 * BLEED_IN;
  const fit = fitArt(page?.aspect ?? t.w / t.h, trim);
  const sheet = { x: BLEED_IN + fit.x * t.w, y: BLEED_IN + fit.y * t.h, w: fit.w * t.w, h: fit.h * t.h };
  const live: Box | undefined = page?.live;
  const art = live ? { x: sheet.x + live.x * sheet.w, y: sheet.y + live.y * sheet.h, w: live.w * sheet.w, h: live.h * sheet.h } : sheet;
  return (
    <figure className="m-0 min-w-0" data-part="trim-preview">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={cn('mx-auto block h-auto w-full bg-[var(--ds-raised)]', RADIUS_CONTROL)}
        style={{ maxWidth: `min(420px, calc(min(50vh, 560px) * ${(W / H).toFixed(4)}))` }}
        role="img"
        aria-label={`${title} at ${t.label} size, with the trim and the safe area for words`}
      >
        {url ? (
          <>
            {live && <rect data-part="trim-preview-paper" x={sheet.x} y={sheet.y} width={sheet.w} height={sheet.h} fill="var(--ds-surface)" />}
            <image href={url} x={art.x} y={art.y} width={art.w} height={art.h} preserveAspectRatio="xMidYMid meet" />
          </>
        ) : (
          <rect x={BLEED_IN} y={BLEED_IN} width={t.w} height={t.h} fill="var(--ds-well)" />
        )}
        <rect x={BLEED_IN} y={BLEED_IN} width={t.w} height={t.h} fill="none" stroke="var(--ds-ink)" strokeWidth={0.03} />
        <rect x={BLEED_IN + SAFE_IN} y={BLEED_IN + SAFE_IN} width={t.w - 2 * SAFE_IN} height={t.h - 2 * SAFE_IN} fill="none" stroke="var(--ds-ink)" strokeWidth={0.02} strokeDasharray="0.08 0.08" />
      </svg>
      <figcaption className="mt-1.5 text-[12px] text-[var(--ds-muted)]">
        {t.label} · {t.size} · solid line: where it’s cut · dashed: keep words inside
      </figcaption>
    </figure>
  );
};

/** The sheet's body (the Gallery shows it on its own). */
export const PrintKeepPanel: React.FC<PrintKeepProps & { onClose?: () => void; wide?: boolean; phone?: boolean }> = (p) => {
  const tiles: PrintTile[] = p.mode === 'reader' || p.collection ? ['home', 'shop'] : p.handmade ? ['home', 'keepsake'] : ['home', 'shop', 'keepsake'];
  const [tile, setTile] = useState<PrintTile>(p.initial && tiles.includes(p.initial) ? p.initial : tiles[0]);
  const locale = typeof navigator !== 'undefined' ? navigator.language : undefined;
  const [paper, setPaper] = useState<HomePaper>(p.remembered?.paper ?? defaultPaperFor(locale));
  const [trim, setTrim] = useState<PrintTrim>(p.remembered?.trim ?? 'comic');
  const [marks, setMarks] = useState(!!p.remembered?.marks);
  const [forWhom, setForWhom] = useState(p.dedication ?? '');
  const tileRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const tileTrack = useRef<HTMLDivElement>(null);
  const reader = p.mode === 'reader';
  const [busy, setBusy] = useState<PrintJob['kind'] | null>(null);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [checks, setChecks] = useState(false);
  const [copied, setCopied] = useState(false);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const summary = useMemo(() => (p.facts?.length ? preflightBook(p.facts, trim) : null), [p.facts, trim]);
  // The owner can move a caption; a reader can't, so a reader hears it as a fact.
  const edgeCount = summary?.edgePages.length ?? 0;
  const checkSummary = !edgeCount
    ? 'All set'
    : reader
      ? `${edgeCount} ${edgeCount === 1 ? 'page has' : 'pages have'} words near the edge`
      : `${edgeCount} ${edgeCount === 1 ? 'page needs' : 'pages need'} a look`;
  const remember = (next: Partial<ReleasePrint>) => p.onRemember?.({ trim, ...(marks ? { marks } : {}), paper, ...next } as ReleasePrint);

  const go = async (job: PrintJob) => {
    if (busy) return;
    const ctl = new AbortController();
    abort.current = ctl;
    setBusy(job.kind);
    setNotice(null);
    setProgress(null);
    try {
      const text = await p.run(job, { signal: ctl.signal, onProgress: setProgress });
      setNotice({ text });
    } catch (err) {
      setNotice({ text: friendlyExportError(err), error: !ctl.signal.aborted });
    } finally {
      setBusy(null);
      setProgress(null);
      abort.current = null;
    }
  };

  // A radio group that behaves like one (ds roving focus, as Segmented): one Tab stop, the arrow keys move and choose,
  // Home / End jump to the ends.
  const onTileKey = (e: React.KeyboardEvent, index: number) => {
    const next = nextRovingIndex(e.key, index, tiles.map(() => !busy), isRtl(tileTrack.current));
    if (next === null) return;
    e.preventDefault();
    tileRefs.current[next]?.focus();
    setTile(tiles[next]);
  };
  const tileRow = (
    <div ref={tileTrack} role="radiogroup" aria-label="How to print it" className={cn('grid gap-2', tiles.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2')}>
      {tiles.map((id, i) => {
        const w = TILE_WORDS[id];
        const on = tile === id;
        const title = id === 'home' && p.kids ? 'Print my book' : w.title;
        return (
          <button
            key={id}
            ref={(el) => {
              tileRefs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            disabled={!!busy}
            onClick={() => setTile(id)}
            onKeyDown={(e) => onTileKey(e, i)}
            className={cn(
              'flex min-h-14 w-full items-start gap-3 border p-3 text-left transition-colors',
              RADIUS_CONTROL,
              FOCUS_RING,
              on ? 'border-[var(--ds-ink)] bg-[var(--ds-surface)]' : 'border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] hover:bg-[var(--ds-hover)]',
              p.kids && 'min-h-[72px]'
            )}
            data-tile={id}
          >
            <w.Icon className="mt-0.5 h-5 w-5 shrink-0 text-[var(--ds-ink)]" aria-hidden />
            <span className="min-w-0">
              <span className="block text-[14px] font-semibold text-[var(--ds-ink)]">{title}</span>
              <span className="block text-[12px] leading-4 text-[var(--ds-muted)]">{w.line}</span>
            </span>
          </button>
        );
      })}
    </div>
  );

  const paperPick = (
    <Segmented<HomePaper>
      label="Paper"
      value={paper}
      onChange={(v) => {
        setPaper(v);
        remember({ paper: v });
      }}
      options={HOME_PAPERS.map((id) => ({ value: id, label: PAPER_SPECS[id].label }))}
      disabled={!!busy}
    />
  );

  const homeBody = (
    <div className="space-y-3" data-part="print-home">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] text-[var(--ds-muted)]">Paper</span>
        {paperPick}
      </div>
      <HomeGuide />
      <p className="m-0 text-[12px] text-[var(--ds-muted)]">Pages come in fours; any space left at the end becomes “My notes” pages to write or draw on.</p>
    </div>
  );

  const shopBody = (
    <div className="space-y-3" data-part="print-shop">
      <div className="space-y-1.5">
        <span className={cn(OVERLINE, 'block')}>Size</span>
        <Segmented<PrintTrim>
          label="Print size"
          value={trim}
          onChange={(v) => {
            setTrim(v);
            remember({ trim: v });
          }}
          options={PRINT_TRIMS.map((id) => ({ value: id, label: TRIM_SPECS[id].label }))}
          fullWidth
          // Each size keeps its own word's width and they share what is left: equal shares cut "Comic book" short on a phone.
          className="[&>[role=radio]]:flex-auto"
          disabled={!!busy}
        />
        <p className="m-0 text-[12px] text-[var(--ds-muted)]">
          {TRIM_SPECS[trim].size} · 0.125 in (3 mm) bleed on every side
        </p>
      </div>
      <label className="flex min-h-11 items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-[14px] text-[var(--ds-ink)]">Crop marks</span>
          <span className="block text-[12px] text-[var(--ds-muted)]">Lines at the corners showing where to cut</span>
        </span>
        <Switch
          checked={marks}
          disabled={!!busy}
          aria-label="Crop marks"
          onCheckedChange={(v) => {
            setMarks(v);
            remember({ marks: v });
          }}
        />
      </label>
      {summary && (
        <div className="space-y-2">
          {/* From the two-pane width the list is always open: a heading, not a button that would do nothing. */}
          {p.wide ? (
            <h3 className="m-0 flex min-h-11 w-full items-center justify-between gap-2 text-[14px] font-medium text-[var(--ds-ink)]">
              <span>Check each page</span>
              <span className="text-[12px] font-normal text-[var(--ds-muted)]">{checkSummary}</span>
            </h3>
          ) : (
            <button type="button" aria-expanded={checks} aria-controls="print-preflight" onClick={() => setChecks((v) => !v)} className={cn('flex min-h-11 w-full items-center justify-between gap-2 text-left text-[14px] font-medium text-[var(--ds-ink)]', FOCUS_RING, RADIUS_CONTROL)}>
              <span>Check each page</span>
              <span className="text-[12px] font-normal text-[var(--ds-muted)]">{checkSummary}</span>
            </button>
          )}
          <Collapse open={checks || !!p.wide} id="print-preflight">
            {/* A long book scrolls inside this list: it takes a Tab stop of its own so the arrow keys can scroll it. */}
            <ul tabIndex={0} className={cn('m-0 max-h-64 list-none space-y-1 overflow-y-auto p-0', FOCUS_RING, RADIUS_CONTROL)} aria-label="Each page as it will print">
              {summary.rows.map((r) => (
                <li key={r.n} className={cn('border border-[var(--ds-hairline-soft)] px-3 py-2', RADIUS_CONTROL)}>
                  <h4 className="m-0 text-[13px] font-semibold text-[var(--ds-ink)]">Page {r.n}</h4>
                  <p className={cn('m-0 text-[12px]', r.quality === 'soft' ? TONE_TEXT.warning : 'text-[var(--ds-muted)]')}>
                    {r.label} <span className="tabular-nums">· {r.dpi} dpi</span>
                  </p>
                  {r.edge > 0 && <p className={cn('m-0 text-[12px]', reader ? 'text-[var(--ds-muted)]' : TONE_TEXT.warning)}>{reader ? READER_EDGE_WORD : EDGE_WORD}</p>}
                </li>
              ))}
            </ul>
          </Collapse>
          <p className="m-0 text-[13px] text-[var(--ds-ink)]" data-part="print-truth">
            {summary.truth}
          </p>
        </div>
      )}
    </div>
  );

  // The same words fn-premiere writes for the same field: "Grandma" is kept as "For Grandma" (shared/comic/finish.ts).
  const cleanFor = dedicationFor(forWhom);
  const keepsakeBody = (
    <div className="space-y-3" data-part="print-keepsake">
      {p.link ? (
        <div className={cn('flex min-w-0 items-center gap-2 border border-[var(--ds-hairline)] px-3 py-2', RADIUS_CONTROL)}>
          <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--ds-ink)]" dir="ltr">
            {p.link}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              void navigator.clipboard?.writeText(p.link!).then(() => setCopied(true), () => undefined);
            }}
          >
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
      ) : (
        <div className={cn('space-y-2 border border-[var(--ds-hairline)] p-3', RADIUS_CONTROL)}>
          <p className="m-0 text-[13px] text-[var(--ds-ink)]">The cards open the Family link. Send it as a Family link first.</p>
          {p.onShareFirst && (
            <Button variant="outline" size="sm" onClick={p.onShareFirst}>
              Share as a Family link
            </Button>
          )}
        </div>
      )}
      <div className="space-y-1.5">
        <label htmlFor="print-for-whom" className="block text-[14px] font-medium text-[var(--ds-ink)]">
          Who is it for?
        </label>
        <div className="flex gap-2">
          <input
            id="print-for-whom"
            value={forWhom}
            maxLength={DEDICATION_MAX}
            onChange={(e) => setForWhom(e.currentTarget.value)}
            onBlur={() => {
              if (cleanFor !== (p.dedication ?? '').trim()) p.onDedication?.(cleanFor);
              setForWhom(cleanFor);
            }}
            placeholder="For Grandma, with love"
            dir="auto"
            className={cn('min-h-11 min-w-0 flex-1 border border-[var(--ds-control-border)] bg-[var(--ds-surface)] px-3 text-[14px] text-[var(--ds-ink)]', RADIUS_CONTROL, FOCUS_RING)}
          />
        </div>
        <p className="m-0 text-[12px] text-[var(--ds-muted)]">
          It goes on the cards, and inside the cover when people read it online. <span className="tabular-nums">{forWhom.length}/{DEDICATION_MAX}</span>
        </p>
      </div>
      <Button variant="ghost" size="sm" onClick={() => setTile('home')}>
        <BookOpen aria-hidden /> Print the booklet too
      </Button>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] text-[var(--ds-muted)]">Four cards on one sheet</span>
        {paperPick}
      </div>
    </div>
  );

  const action =
    tile === 'home'
      ? { label: p.kids ? 'Print my book' : 'Download booklet', job: { kind: 'home', paper } as PrintJob }
      : tile === 'shop'
        ? { label: 'Download print PDF', job: { kind: 'shop', trim, marks } as PrintJob }
        : { label: 'Download QR cards', job: { kind: 'cards', paper, ...(cleanFor ? { forWhom: cleanFor } : {}) } as PrintJob, off: !p.link };

  const footer = (
    <div
      data-part="print-footer"
      className={cn('space-y-2', p.phone && 'sticky bottom-0 border-t border-[var(--ds-hairline)] bg-[var(--ds-surface)] pb-[max(12px,var(--sa-bottom,0px))] pt-3')}
    >
      {busy && progress && (
        <div className="space-y-1" role="status" aria-live="polite">
          <Progress value={progress.done} max={Math.max(1, progress.total)} label="Making the file" valueText={progress.label} size="sm" />
          <p className="m-0 text-[12px] tabular-nums text-[var(--ds-muted)]">{progress.label}</p>
        </div>
      )}
      {notice && (
        <p role={notice.error ? 'alert' : 'status'} className={cn('m-0 text-[13px]', notice.error ? TONE_TEXT.danger : 'text-[var(--ds-ink)]')}>
          {notice.text}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {busy ? (
          <Button variant="outline" onClick={() => abort.current?.abort()}>
            Cancel
          </Button>
        ) : (
          p.onClose && (
            <Button variant="ghost" onClick={p.onClose}>
              Done
            </Button>
          )
        )}
        <Button onClick={() => void go(action.job)} disabled={!!busy || !!action.off} aria-busy={!!busy || undefined} data-part="print-download">
          <Download aria-hidden /> {busy ? 'Making it…' : action.label}
        </Button>
      </div>
      <p className="m-0 text-[12px] text-[var(--ds-muted)]">Made on this device. Free.</p>
    </div>
  );

  const body = (
    <div className="min-w-0 space-y-4">
      {tileRow}
      {tile === 'home' ? homeBody : tile === 'shop' ? shopBody : keepsakeBody}
      {footer}
    </div>
  );
  if (!p.wide) return body;
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-6">
      <TrimPreview trim={trim} url={p.previewUrl} page={p.previewPage} title={p.title} />
      {body}
    </div>
  );
};

/** The sheet: a full-height sheet on a phone, a two-pane dialog (≤ 960 px) from 768 px. */
export const PrintKeepSheet: React.FC<PrintKeepProps & { open: boolean; onClose(): void }> = ({ open, onClose, ...props }) => {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(PRINT_WIDE_QUERY).matches);
  useEffect(() => {
    const mq = typeof window !== 'undefined' ? window.matchMedia?.(PRINT_WIDE_QUERY) : undefined;
    if (!mq) return;
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  const reduce = useReducedMotion();
  const heading = props.kids ? 'Print my book' : props.collection ? 'Print the magazine' : 'Print & keep';
  // The full-height sheet on a wide but short screen (a phone on its side, a short window) keeps a readable column.
  const column = !wide && 'mx-auto w-full max-w-[720px]';
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent
        hideClose
        scrimClassName={cn(!wide && 'p-0 place-items-end')}
        className={cn(
          wide
            ? 'max-w-[960px]'
            : // The full-height sheet keeps its header out from under the status bar and the notch, and its sides inside the
              // safe areas; the footer below carries the bottom one.
              'flex h-[var(--app-h,100dvh)] max-h-none max-w-none flex-col overflow-y-auto rounded-none pb-0 pl-[max(1rem,var(--sa-left,0px))] pr-[max(1rem,var(--sa-right,0px))] pt-[max(1rem,var(--sa-top,0px))]',
          reduce && 'animate-none'
        )}
        aria-describedby="print-keep-desc"
        data-part="print-keep"
        data-layout={wide ? 'wide' : 'sheet'}
      >
        <div className={cn('flex items-start justify-between gap-3', column)}>
          <div className="min-w-0">
            <DialogTitle className="m-0 truncate">{heading}</DialogTitle>
            <DialogDescription id="print-keep-desc" className="m-0 truncate text-[13px] text-[var(--ds-muted)]">
              “{props.title}”
            </DialogDescription>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className={cn('inline-flex h-11 w-11 shrink-0 items-center justify-center text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]', RADIUS_CONTROL, FOCUS_RING)}>
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        {/* On a phone the panel is a column: this part scrolls, so the Download footer stays at the bottom of the screen. */}
        <div className={cn('min-h-0 overflow-y-auto overflow-x-hidden', !wide && 'flex-1', column, RADIUS_PANEL)}>
          <PrintKeepPanel {...props} wide={wide} phone={!wide} onClose={onClose} />
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default PrintKeepSheet;
