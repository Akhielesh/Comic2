// Pure board view-model helpers: what state a page/sheet is in, what a click would draw
// and what it would cost, labels. Kept free of React so the decisions are unit-tested.
// Targeting comes from the ONE shared core (shared/comic/plan.ts), the same functions the
// server's gate uses, so the board can never quote a page the server would not draw.

import {
  findCharacter,
  findPlace,
  isPageStale,
  type AspectRatio,
  type Character,
  type ComicDoc,
  type ComicKind,
  type Gate,
  type LineKind,
  type Page,
  type PanelSize,
  type RenderState,
  type ShotType,
  type SpendKind,
  type StyleBible
} from '../../../shared/comic/doc';
import type { DocOp } from '../../../shared/comic/ops';
import { progressState } from '../../../shared/comic/renderOutcome';
import {
  getImageModel,
  resolveImageJob,
  type ImageJobKind,
  type ImageModelSpec,
  type SpendEstimate
} from '../../../shared/comic/models';
import type { PriceBook } from '../../../shared/comic/modelLock';
import { estimateDocJobs, missingSheetsFor, pageTargets, quoteLockOf, withDrawingsRefs } from '../../../shared/comic/plan';
import { styleDirectionsQuoteUsd } from '../../../shared/comic/priceBook';
import type { StylePreset } from '../../../shared/comic/stylePresets';
import type { StudioController } from '../types';

// ── Render states ────────────────────────────────────────────────────────────

export type VisualStatus = 'planned' | 'queued' | 'rendering' | 'ready' | 'stale' | 'failed' | 'empty';

export const isBusy = (render?: RenderState | null) => render?.status === 'queued' || render?.status === 'rendering';

/**
 * The open approval that would draw pages (a `render_pages` gate), or null. Only that approval prices drawing pages, so
 * only it holds back a page's own draw button and price (the Pages tab) or the storyboard's Approve; an approval for a
 * translation, a cover or an edit does not draw these pages.
 */
export const openPageRenderGate = (doc: Pick<ComicDoc, 'gate'>): Gate | null =>
  doc.gate?.status === 'open' && doc.gate.action.type === 'render_pages' ? doc.gate : null;

/** What a page card shows: its render state, with "drawn from an older script" surfaced as stale. */
export const pageVisualStatus = (doc: ComicDoc, page: Page): VisualStatus => {
  switch (page.render.status) {
    case 'queued':
      return 'queued';
    case 'rendering':
      return 'rendering';
    case 'failed':
      return 'failed';
    case 'stale':
      return 'stale';
    case 'ready':
      return isPageStale(doc, page) ? 'stale' : 'ready';
    default:
      return page.panels.length ? 'planned' : 'empty';
  }
};

/** Sheet (character/place) state; `none` reads as planned. */
export const sheetVisualStatus = (render: RenderState): VisualStatus => {
  switch (render.status) {
    case 'queued':
    case 'rendering':
    case 'failed':
    case 'stale':
    case 'ready':
      return render.status;
    default:
      return 'planned';
  }
};

export const hasImage = (render?: RenderState | null) => !!render?.asset?.path;

/** Renders that landed this recently "develop" in; older ones show statically. */
export const DEVELOP_WINDOW_MS = 15_000;
export const isFreshRender = (render?: RenderState | null, now = Date.now()) =>
  !!render && render.status === 'ready' && !!render.updatedAt && now - render.updatedAt < DEVELOP_WINDOW_MS;

// ── Spend targeting (shared/comic/plan.ts — the server's own pageTargets / missingSheetsFor) ──

/** Pages "render all" would draw now: planned, failed or out of date — never ones already drawing. */
export const pagesToDraw = (doc: ComicDoc): Page[] => pageTargets(doc);

/** Forced redraw of specific pages (Render selected / Re-render): everything chosen that isn't already drawing. */
export const pagesForIds = (doc: ComicDoc, ids: Iterable<string>): Page[] => {
  const pageIds = [...new Set(ids)];
  // An empty selection draws nothing (pageTargets treats "no ids" as the whole book).
  return pageIds.length ? pageTargets(doc, { pageIds, force: true }) : [];
};

/** Lead/support cast on these pages with no usable sheet yet (the server draws those first, billed too). */
export const sheetsNeededFor = (doc: ComicDoc, pages: Page[]): Character[] => missingSheetsFor(doc, pages);

/** A guess at whether image spend is on the user's own key: the most recent image spend says so (offline fallback). */
export const byokFromDoc = (doc: ComicDoc): boolean => {
  const IMAGE_KINDS = new Set<SpendKind>(['style', 'sheet', 'page', 'edit', 'cover']);
  return doc.spend.entries.find((e) => IMAGE_KINDS.has(e.kind))?.byok ?? false;
};

/**
 * Whether this person's image spend is on their own key, as every board button prices and binds it: the studio's own
 * answer (useStudio `byok`: the server's caps.byok, the latest image spend only while no caps have arrived). A spend
 * entry from an earlier key is never the payer now, so a bound quote names the price the server re-checks.
 */
export const studioByok = (studio: Pick<StudioController, 'caps'> & { byok?: boolean }, doc: ComicDoc): boolean =>
  typeof studio.byok === 'boolean' ? studio.byok : byokFromDoc(doc);

export interface DrawPlan {
  pages: Page[];
  sheets: Character[];
  estimate: SpendEstimate;
}

/**
 * What drawing these pages costs (and the sheets they need first). Lock-aware (plan.ts estimateDocJobs): a locked comic
 * prices on its locked model, as the server draws it; `prices` is the person's PriceBook (the studio's price sheet), so
 * the button names the price its approval will. A comic its drawings lead adds their extra references on the
 * "extra references" line, as the gate's quote does (plan.ts withDrawingsRefs).
 */
export const estimateDraw = (doc: ComicDoc, pages: Page[], byok: boolean, prices?: PriceBook): DrawPlan => {
  const sheets = sheetsNeededFor(doc, pages);
  const jobs = estimateDocJobs(
    doc,
    [
      { kind: 'page', count: pages.length, label: 'pages' },
      { kind: 'sheet', count: sheets.length, label: 'character sheets' }
    ],
    { byok, ...(prices ? { prices } : {}) }
  );
  return { pages, sheets, estimate: withDrawingsRefs(doc, jobs, pages, sheets, { byok }) };
};

/**
 * What drawing (or redrawing) one page costs now: the page and any character sheets it still needs first, which the
 * server draws and bills in the same run (quoteRenderPages). The page card, its ⋯ menu row and the timeline's menu
 * show this one price and bind it as the quote. A page that is drawing right now is priced as its next draw.
 */
export const pageDrawUsd = (doc: ComicDoc, pageId: string, byok: boolean, prices?: PriceBook): number => {
  const targets = pagesForIds(doc, [pageId]);
  const pages = targets.length ? targets : doc.pages.filter((p) => p.id === pageId && p.panels.length > 0);
  return estimateDraw(doc, pages, byok, prices).estimate.usd;
};

/** Estimate for one image job of a kind (edit, cover, a sheet, style options), on the comic's locked model if any. */
export const estimateOne = (doc: ComicDoc, kind: ImageJobKind, byok: boolean, count = 1, prices?: PriceBook): SpendEstimate =>
  estimateDocJobs(doc, [{ kind, count, label: kind }], { byok, ...(prices ? { prices } : {}) });

/**
 * The same quote the server gate makes for `render_style_options` (jobs.ts estimateSpendAction): the style boards on
 * the comic's locked model (else its tier/override), plus the writer call that proposes directions when none are
 * passed — both at the person's PriceBook when given (the studio's price sheet). Shown on the buttons (the Style tab's
 * Draw and Try again, the look card) and sent as quotedUsd. `kind`: a page's looks are that page, drawn on the comic's
 * own page model at its size ('page'); small samples are the quick kind.
 */
export const quoteStyleOptions = (doc: ComicDoc, count: number, byok: boolean, withDirections = false, prices?: PriceBook, kind: 'style_option' | 'page' = 'style_option'): number => {
  const est = estimateDocJobs(doc, [{ kind, count, label: 'looks' }], { byok, ...(prices ? { prices } : {}) });
  const text = withDirections ? 0 : styleDirectionsQuoteUsd(byok, prices);
  return Math.round((est.usd + text) * 10000) / 10000;
};

// ── Models ───────────────────────────────────────────────────────────────────

/** The registry model a job of this kind runs on right now: the comic's locked model, else tier + override. */
export const jobModel = (doc: ComicDoc, kind: ImageJobKind): ImageModelSpec =>
  resolveImageJob(kind, doc.settings.quality, doc.settings.imageModelOverride, quoteLockOf(doc)).spec;

/** Friendly model name for a render: what drew it, else what will. */
export const renderModelNickname = (doc: ComicDoc, render: RenderState | undefined, kind: ImageJobKind): string =>
  getImageModel(render?.model)?.nickname || jobModel(doc, kind).nickname;

// ── Labels ───────────────────────────────────────────────────────────────────

export const SHOT_LABEL: Record<ShotType, string> = {
  establishing: 'Establishing',
  wide: 'Wide',
  full: 'Full shot',
  medium: 'Medium',
  close_up: 'Close-up',
  extreme_close_up: 'Extreme close-up',
  over_shoulder: 'Over the shoulder',
  insert: 'Insert',
  pov: 'POV'
};

export const SIZE_LABEL: Record<PanelSize, string> = {
  small: 'Small',
  medium: 'Medium',
  large: 'Large',
  wide: 'Wide',
  tall: 'Tall',
  splash: 'Splash'
};

export const LINE_KIND_LABEL: Record<LineKind, string> = {
  speech: 'Speech',
  thought: 'Thought',
  whisper: 'Whisper',
  shout: 'Shout',
  caption: 'Caption',
  sfx: 'Sound effect'
};

export const LINE_KINDS: LineKind[] = ['speech', 'thought', 'whisper', 'shout', 'caption', 'sfx'];

export const KIND_LABEL: Record<ComicKind, string> = {
  comic: 'Comic',
  manga: 'Manga',
  webtoon: 'Webtoon',
  strip: 'Strip',
  storybook: 'Storybook'
};

export const SPEND_KIND_LABEL: Record<SpendKind, string> = {
  chat: 'Director',
  plan: 'Page plans',
  style: 'Looks',
  sheet: 'Character sheets',
  page: 'Pages',
  edit: 'Page edits',
  cover: 'Cover',
  qc: 'Quality checks',
  translate: 'Translations',
  read: 'Reading the book',
  style_read: 'Reading your drawings',
  table_read: 'Table reads'
};

export const cssAspect = (ratio: AspectRatio | string): string => String(ratio || '2:3').replace(':', ' / ');

export const castName = (doc: ComicDoc, id?: string): string => findCharacter(doc, id)?.name || 'Unknown';
export const placeName = (doc: ComicDoc, id?: string): string | undefined => findPlace(doc, id)?.name;

/** "MAYA" style initials for an avatar placeholder. */
export const initials = (name: string): string => {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

/** Stable soft hue for a name (avatar tint). */
export const nameHue = (name: string): number => {
  let h = 0;
  for (let i = 0; i < name.length; i += 1) h = (h * 31 + name.charCodeAt(i)) % 360;
  return h;
};

export const plural = (n: number, word: string, pluralWord = `${word}s`) => `${n} ${n === 1 ? word : pluralWord}`;

/** "Page 3" · "Pages 2–4" · "Pages 1, 3 and 5" · "6 pages" (the server's wording for page sets). */
export const pagesPhrase = (ns: readonly number[]): string => {
  const sorted = [...new Set(ns)].sort((a, b) => a - b);
  if (sorted.length === 1) return `Page ${sorted[0]}`;
  const consecutive = sorted.every((n, i) => i === 0 || n === sorted[i - 1] + 1);
  if (consecutive) return `Pages ${sorted[0]}–${sorted[sorted.length - 1]}`;
  if (sorted.length <= 4) return `Pages ${sorted.slice(0, -1).join(', ')} and ${sorted[sorted.length - 1]}`;
  return `${sorted.length} pages`;
};

/**
 * The pages a "Render all" leaves out because their words do not fit their panels (the server's plan check, PD-1;
 * a quote's `heldBackIds`), in page order — and the plain sentence that says so ('' when none).
 */
export const heldBackPages = (doc: ComicDoc, ids: readonly string[] | undefined): { pages: Page[]; sentence: string } => {
  const wanted = new Set(ids ?? []);
  const pages = doc.pages.filter((p) => wanted.has(p.id)).sort((a, b) => a.n - b.n);
  if (!pages.length) return { pages, sentence: '' };
  const one = pages.length === 1;
  return { pages, sentence: `${pagesPhrase(pages.map((p) => p.n))} ${one ? 'is' : 'are'} held back: too much text for ${one ? 'its' : 'their'} panels` };
};

/** What a draw covers, in plain words: "12 pages and 3 pictures of your characters", "2 pages, 1 picture of your characters and the cover". */
export const drawWhat = (pages: number, characters: number, cover = false): string => {
  const parts = [pages ? plural(pages, 'page') : '', characters ? `${plural(characters, 'picture')} of your characters` : '', cover ? 'the cover' : ''].filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : (parts[0] ?? '');
};

/** "12s" / "1m 05s". */
export const formatElapsed = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
  const h = Math.floor(s / 3600);
  return h < 48 ? `${h}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m` : `${Math.floor(h / 24)}d`;
};

/** Money with enough precision for tiny per-call costs. */
export const formatSpend = (usd: number): string => {
  if (!Number.isFinite(usd) || usd <= 0) return '$0.00';
  if (usd < 0.01) return `$${usd.toFixed(3)}`;
  return `$${usd.toFixed(2)}`;
};

/**
 * Pages with nothing left to do (drawn, and as the comic is now) / total: shared/comic/stage.ts `current`. Never shown as
 * the count of drawn pages, which has the changed ones too (stage.ts `drawn`, the badges' pagesDrawnBadge). A picture the
 * content check withheld is stored as ready but is never shown, so it is not counted (progressState).
 */
export const pageProgress = (doc: ComicDoc): { ready: number; total: number } => ({
  ready: doc.pages.filter((p) => pageVisualStatus(doc, p) === 'ready' && progressState(p.render) === 'drawn').length,
  total: doc.pages.length
});

// ── Style presets ────────────────────────────────────────────────────────────

/**
 * Ops that make a preset the (drafted) style; a locked board from another look is dropped. While the person's drawings
 * lead the look (style-from-drawings.md), picking a preset hands the lead back to the words: the drawings stay in Style.
 */
export const presetOps = (doc: ComicDoc, preset: StylePreset): DocOp[] => {
  const patch: Partial<Omit<StyleBible, 'options'>> & { board?: null } = {
    status: 'drafted',
    presetId: preset.id,
    name: preset.name,
    spec: preset.spec,
    palette: preset.palette,
    linework: preset.linework,
    avoid: preset.avoid,
    chosen: true
  };
  // null clears it on the server (undefined would not survive JSON).
  if (doc.style.board) patch.board = null;
  const ops: DocOp[] = [{ op: 'style', patch: patch as Partial<Omit<StyleBible, 'options'>> }];
  const colorMode = preset.colorMode || 'color';
  if (doc.format.colorMode !== colorMode) ops.push({ op: 'format', patch: { colorMode } });
  if (doc.style.lead === 'samples') ops.push({ op: 'style_lead', lead: null });
  return ops;
};

/**
 * `null` clears an optional field on the server (its sanitizers map null → unset; an
 * `undefined` key would vanish in JSON and leave the old value). Typed as undefined so it
 * fits the Partial<> patch shapes.
 */
export const CLEAR = null as unknown as undefined;
