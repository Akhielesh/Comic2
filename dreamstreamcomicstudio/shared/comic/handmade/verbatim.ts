// The verbatim storyboard: every word of the child's book, in order, in balloons and captions; each scene on a new page.
// Pure. The planner (server writer.ts, VERBATIM) only says where each span of words goes; it never writes a line. Code
// fills every line's text from the source's own tokens (assembleLines), so a plan can never hold a word the book does not.
//
//   validate()   coverage in order (every token once, nothing outside the source), every scene starts a page; then the
//                code repairs: a span over 25 words split at a clause, else a word, into chained balloons; at most three
//                balloons a panel (a fuller panel splits); then the page budget (about 160 words) and the speakers. The
//                problems that remain go back to the planner once; after that the fallback adapter lays it out simply.
//   fallbackPlan quotes become speech for the attributed speaker, narration becomes captions, panels are cut by sentence
//                count, and each scene starts a page. It always covers every word.
//   coverageOf   the badge: "Every word is here: n of n", or honestly "k words changed".

import { emptyRender, type ComicDoc, type Line, type LineKind, type Page, type Panel, type PanelSize, type ShotType } from '../doc.js';
import { buildSource, wordsOf, type SourceBook, type SourceSegment } from './source.js';

/** The longest balloon (lineLengthRule's Latin limit); a longer span is split by code. */
export const VERBATIM_SPLIT_WORDS = 25;
/** About this many words a page (below the 210 default: a child's page holds big drawings). */
export const VERBATIM_PAGE_WORDS = 160;
/** A page over this many words goes back to the planner. */
export const VERBATIM_PAGE_MAX = 200;
export const VERBATIM_BALLOONS_PER_PANEL = 3;
/** Panels a page holds in this book (3-5; a short scene may have fewer). */
export const VERBATIM_PANELS = { min: 1, max: 5 } as const;

export type PlanShot = 'full' | 'waist' | 'face' | 'object';
export const PLAN_SHOTS: readonly PlanShot[] = ['full', 'waist', 'face', 'object'];
export type PlanLineKind = 'speech' | 'thought' | 'whisper' | 'shout' | 'caption';
export const PLAN_LINE_KINDS: readonly PlanLineKind[] = ['speech', 'thought', 'whisper', 'shout', 'caption'];

/** One span of the source on a panel: words [from, to) of segment `seg` (word offsets inside it; to 0 = to its end). */
export interface PlanLine {
  seg: string;
  from: number;
  to: number;
  kind: PlanLineKind;
  /** A cast id ("" for a caption). */
  speakerId: string;
}
export interface PlanPanel {
  description: string;
  castIds: string[];
  shot: PlanShot;
  lines: PlanLine[];
}
export interface PlanPage {
  panels: PlanPanel[];
}
export interface VerbatimPlan {
  pages: PlanPage[];
}

/** A line placed on a panel, resolved to global token positions. */
export interface PlacedLine {
  segmentId: string;
  from: number;
  to: number;
  kind: PlanLineKind;
  speakerId?: string;
}
export interface PlacedPanel {
  description: string;
  castIds: string[];
  shot: PlanShot;
  lines: PlacedLine[];
}
export interface PlacedPage {
  panels: PlacedPanel[];
}

/** What the planner and the adapter need besides the source: the cast's ids and who each source speaker is. */
export interface VerbatimContext {
  src: SourceBook;
  /** Cast ids a panel and a balloon may name. */
  castIds: ReadonlySet<string>;
  /** A source speaker id (a name id, or "narrator") → its cast id. */
  speakerCast: (speakerId: string | undefined) => string | undefined;
  /** Only these tokens [from, to) are planned (one part of the book); default the whole book. */
  range?: { from: number; to: number };
  /** Cast names by id (the adapter puts the named ones in a panel). */
  castNames?: ReadonlyMap<string, string>;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const WORDY = /[\p{L}\p{N}]/u;
const countWords = (tokens: readonly string[], from: number, to: number) => {
  let n = 0;
  for (let i = from; i < to; i += 1) if (WORDY.test(tokens[i] ?? '')) n += 1;
  return n;
};
const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);

// ── Segments ─────────────────────────────────────────────────────────────────

/** Every segment, by id, with its scene (0-based). */
export const segmentIndex = (src: SourceBook): Map<string, { seg: SourceSegment; scene: number }> => {
  const out = new Map<string, { seg: SourceSegment; scene: number }>();
  src.scenes.forEach((scene, k) => scene.segments.forEach((seg) => out.set(seg.id, { seg, scene: k })));
  return out;
};

/** The scene (0-based) a segment id belongs to (`s3_7` → 2), from the id alone; -1 when it is not one. */
export const sceneOfSegmentId = (id: string | undefined): number => {
  const m = /^s(\d+)_\d+$/.exec(id ?? '');
  return m ? Number(m[1]) - 1 : -1;
};

/** The scene a global token position falls in. */
const sceneAt = (src: SourceBook, at: number): number => {
  for (let k = 0; k < src.scenes.length; k += 1) {
    const segs = src.scenes[k].segments;
    if (segs.length && at >= segs[0].from && at < segs[segs.length - 1].to) return k;
  }
  return -1;
};

/** The segment holding a global token position. */
export const segmentAt = (src: SourceBook, at: number): SourceSegment | undefined => {
  for (const scene of src.scenes) for (const seg of scene.segments) if (at >= seg.from && at < seg.to) return seg;
  return undefined;
};

/** A segment as the planner sees it (its id, kind, speaker and exact words). */
export interface PromptSegment {
  id: string;
  kind: 'narration' | 'speech';
  speaker?: string;
  tag?: boolean;
  words: number;
  text: string;
}

export const promptSegmentsOf = (ctx: VerbatimContext): { scene: number; segments: PromptSegment[] }[] => {
  const { src } = ctx;
  const lo = ctx.range?.from ?? 0;
  const hi = ctx.range?.to ?? src.tokens.length;
  const out: { scene: number; segments: PromptSegment[] }[] = [];
  src.scenes.forEach((scene, k) => {
    const segments = scene.segments
      .filter((g) => g.from >= lo && g.to <= hi)
      .map((g): PromptSegment => {
        const speaker = g.kind === 'speech' ? ctx.speakerCast(g.speakerId) : undefined;
        return { id: g.id, kind: g.kind, ...(speaker ? { speaker } : {}), ...(g.tag ? { tag: true } : {}), words: countWords(src.tokens, g.from, g.to), text: src.tokens.slice(g.from, g.to).join(' ') };
      });
    if (segments.length) out.push({ scene: k, segments });
  });
  return out;
};

// ── Lines from spans ─────────────────────────────────────────────────────────

/** The text a placed line letters: the source's own tokens, never anything else. */
export const textOf = (src: SourceBook, line: Pick<PlacedLine, 'from' | 'to'>): string => src.tokens.slice(line.from, line.to).join(' ');

const SHOUT_TAG = /\b(shout(?:ed|s)?|yell(?:ed|s)?|scream(?:ed|s)?|roar(?:ed|s)?|cried|cries|exclaimed)\b/i;
const WHISPER_TAG = /\b(whisper(?:ed|s)?|mumbl(?:ed|es)|mutter(?:ed|s)?)\b/i;
const THOUGHT_TAG = /\b(thought|thinks|wondered|wonders)\b/i;

/** The balloon a speech segment letters as: from its speech tag, else a "!" at its end. */
export const speechKindOf = (src: SourceBook, seg: SourceSegment): PlanLineKind => {
  const segs = src.scenes.flatMap((s) => s.segments);
  const i = segs.findIndex((g) => g.id === seg.id);
  const tagText = [segs[i - 1], segs[i + 1]].filter((g) => g && g.tag).map((g) => textOf(src, g!)).join(' ');
  if (WHISPER_TAG.test(tagText)) return 'whisper';
  if (THOUGHT_TAG.test(tagText)) return 'thought';
  if (SHOUT_TAG.test(tagText)) return 'shout';
  const last = src.tokens[seg.to - 1] ?? '';
  return /!["'”’)]*$/.test(last) ? 'shout' : 'speech';
};

const CLAUSE_END = /[,;:—–-]["'”’)]*$|[.!?]["'”’)]*$/;

/**
 * A span split into pieces of at most `max` words: at the clause end nearest the middle of each over-long piece, else
 * at the middle word. Pieces keep the order and every token; together they are the span exactly.
 */
export const splitSpan = (tokens: readonly string[], from: number, to: number, max = VERBATIM_SPLIT_WORDS): { from: number; to: number }[] => {
  if (countWords(tokens, from, to) <= max) return [{ from, to }];
  const mid = from + Math.floor((to - from) / 2);
  let cut = -1;
  for (let d = 0; d < to - from; d += 1) {
    for (const at of [mid + d, mid - d]) {
      if (at <= from || at >= to) continue;
      if (CLAUSE_END.test(tokens[at - 1] ?? '') && countWords(tokens, from, at) >= 3 && countWords(tokens, at, to) >= 3) {
        cut = at;
        break;
      }
    }
    if (cut > 0) break;
  }
  if (cut < 0) cut = mid > from ? mid : from + 1;
  return [...splitSpan(tokens, from, cut, max), ...splitSpan(tokens, cut, to, max)];
};

// ── Validate ─────────────────────────────────────────────────────────────────

export interface VerbatimCheck {
  /** The plan placed and code-repaired (absent when it could not be read at all). */
  pages?: PlacedPage[];
  /** Plain sentences the planner can act on (empty: usable as it is). */
  problems: string[];
}

const asInt = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : d);

/** The planner's reply read into placed pages (span offsets → global positions). Unknown segments are problems. */
const placeRaw = (raw: unknown, ctx: VerbatimContext, problems: string[]): PlacedPage[] | undefined => {
  if (!isObject(raw) || !Array.isArray(raw.pages)) {
    problems.push('Return one JSON object with a "pages" array.');
    return undefined;
  }
  const index = segmentIndex(ctx.src);
  const pages: PlacedPage[] = [];
  raw.pages.forEach((rp, pi) => {
    if (!isObject(rp) || !Array.isArray(rp.panels)) {
      problems.push(`Page ${pi + 1} has no panels.`);
      return;
    }
    const panels: PlacedPanel[] = [];
    for (const rpan of rp.panels) {
      if (!isObject(rpan)) continue;
      const lines: PlacedLine[] = [];
      for (const rl of Array.isArray(rpan.lines) ? rpan.lines : []) {
        if (!isObject(rl) || typeof rl.seg !== 'string') continue;
        const hit = index.get(rl.seg);
        if (!hit) {
          problems.push(`There is no segment "${clip(String(rl.seg), 20)}": use only the segment ids given.`);
          continue;
        }
        const len = hit.seg.to - hit.seg.from;
        const a = Math.min(len, asInt(rl.from));
        const bRaw = asInt(rl.to);
        const b = bRaw === 0 || bRaw > len ? len : bRaw;
        if (b <= a) {
          problems.push(`Segment ${rl.seg}: "to" must be after "from".`);
          continue;
        }
        const kind = (PLAN_LINE_KINDS as readonly unknown[]).includes(rl.kind) ? (rl.kind as PlanLineKind) : hit.seg.kind === 'speech' ? 'speech' : 'caption';
        const speakerId = typeof rl.speakerId === 'string' && rl.speakerId ? rl.speakerId : undefined;
        // Speakers are cast members (the code names a quote's own speaker when the planner gave nobody).
        if (speakerId && !ctx.castIds.has(speakerId)) problems.push(`"${clip(speakerId, 24)}" is not in the cast: use a cast id for speakerId, or "" for a caption.`);
        lines.push({ segmentId: hit.seg.id, from: hit.seg.from + a, to: hit.seg.from + b, kind, ...(speakerId ? { speakerId } : {}) });
      }
      const castIds = (Array.isArray(rpan.castIds) ? rpan.castIds : []).filter((c): c is string => typeof c === 'string' && ctx.castIds.has(c));
      const shot = (PLAN_SHOTS as readonly unknown[]).includes(rpan.shot) ? (rpan.shot as PlanShot) : 'full';
      const description = typeof rpan.description === 'string' ? rpan.description.trim().slice(0, 400) : '';
      panels.push({ description, castIds: [...new Set(castIds)].slice(0, 3), shot, lines });
    }
    if (panels.length) pages.push({ panels });
  });
  return pages;
};

/** The code's own repairs: balloon kinds that fit their words, known speakers, long spans split, full panels split. */
const repair = (pages: PlacedPage[], ctx: VerbatimContext): PlacedPage[] => {
  const index = segmentIndex(ctx.src);
  return pages.map((page) => ({
    panels: page.panels.flatMap((panel) => {
      const lines: PlacedLine[] = [];
      for (const l of panel.lines) {
        const seg = index.get(l.segmentId)?.seg;
        let kind = l.kind;
        let speakerId = l.speakerId && ctx.castIds.has(l.speakerId) ? l.speakerId : undefined;
        if (seg?.kind === 'narration') {
          kind = 'caption';
          speakerId = undefined;
        } else if (seg?.kind === 'speech') {
          if (kind === 'caption') kind = speechKindOf(ctx.src, seg);
          speakerId = speakerId ?? ctx.speakerCast(seg.speakerId);
        }
        for (const piece of splitSpan(ctx.src.tokens, l.from, l.to)) lines.push({ segmentId: l.segmentId, from: piece.from, to: piece.to, kind, ...(speakerId ? { speakerId } : {}) });
      }
      // A speaker is in the panel (unless the words are a caption).
      const castIds = [...new Set([...panel.castIds, ...lines.flatMap((l) => (l.speakerId ? [l.speakerId] : []))])].slice(0, 3);
      if (lines.length <= VERBATIM_BALLOONS_PER_PANEL) return [{ ...panel, castIds, lines }];
      const out: PlacedPanel[] = [];
      for (let i = 0; i < lines.length; i += VERBATIM_BALLOONS_PER_PANEL) out.push({ ...panel, castIds, lines: lines.slice(i, i + VERBATIM_BALLOONS_PER_PANEL) });
      return out;
    })
  }));
};

/** Words lettered on a placed page. */
export const pageWordsOf = (src: SourceBook, page: PlacedPage): number => page.panels.reduce((n, p) => n + p.lines.reduce((m, l) => m + countWords(src.tokens, l.from, l.to), 0), 0);

/** Coverage and scenes: every token of the range once, in order; each page within one scene; each scene on a new page. */
const orderProblems = (pages: PlacedPage[], ctx: VerbatimContext): string[] => {
  const { src } = ctx;
  const lo = ctx.range?.from ?? 0;
  const hi = ctx.range?.to ?? src.tokens.length;
  const problems: string[] = [];
  let at = lo;
  const lines = pages.flatMap((p) => p.panels.flatMap((pan) => pan.lines));
  for (const l of lines) {
    if (l.from !== at) {
      if (l.from > at) {
        const seg = segmentAt(src, at);
        problems.push(`Words are missing before segment ${l.segmentId}: segment ${seg?.id ?? '?'} (from word ${at - (seg?.from ?? 0)}) must come first. Every word goes in, once, in the order given.`);
      } else problems.push(`Segment ${l.segmentId} repeats words already placed. Use each word once, in order.`);
      if (problems.length > 12) break;
    }
    at = Math.max(at, l.to);
  }
  if (at < hi && problems.length <= 12) {
    const seg = segmentAt(src, at);
    problems.push(`The plan stops early: segment ${seg?.id ?? '?'} and everything after it are missing.`);
  }
  // Scenes: with the words in order, a scene starts a page exactly when no page holds two scenes.
  pages.forEach((p, i) => {
    const scenes = new Set(p.panels.flatMap((pan) => pan.lines.map((l) => sceneAt(src, l.from))));
    if (scenes.size > 1) problems.push(`Page ${i + 1} holds the end of one scene and the start of the next: every scene starts a new page.`);
  });
  return problems;
};

/**
 * Validates and repairs a planner reply for `ctx` (one part of the book, or all of it). `pages` is the repaired plan;
 * `problems` what must go back to the planner (none: it is usable as it is).
 */
export function validateVerbatim(raw: unknown, ctx: VerbatimContext): VerbatimCheck {
  const problems: string[] = [];
  const placed = placeRaw(raw, ctx, problems);
  if (!placed) return { problems };
  const pages = repair(placed, ctx);
  problems.push(...orderProblems(pages, ctx));
  pages.forEach((p, i) => {
    const words = pageWordsOf(ctx.src, p);
    if (words > VERBATIM_PAGE_MAX) problems.push(`Page ${i + 1} holds ${words} words: keep a page to about ${VERBATIM_PAGE_WORDS} (split it into two pages).`);
    if (!p.panels.some((pan) => pan.lines.length)) problems.push(`Page ${i + 1} has no words: every page carries some of the book's words.`);
  });
  return { pages, problems: [...new Set(problems)] };
}

// ── The fallback adapter ─────────────────────────────────────────────────────

const PANEL_WORDS = 48;
const PANEL_SENTENCES = 2;

/** Cast ids whose names appear in some words (a panel shows who it is about). */
const namedIn = (text: string, names: ReadonlyMap<string, string> | undefined): string[] => {
  if (!names?.size) return [];
  const words = new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
  const out: string[] = [];
  for (const [id, name] of names) {
    const first = name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)[0];
    if (first && words.has(first)) out.push(id);
  }
  return out;
};

/**
 * The deterministic layout: each scene on new pages; narration as captions, quotes as speech for their speaker; a panel
 * every two sentences (or three lines, or about 48 words); a page every four panels or about 160 words. Covers every word.
 */
export function fallbackPlan(ctx: VerbatimContext, opts: { panelsPerPage?: number } = {}): PlacedPage[] {
  const { src } = ctx;
  const lo = ctx.range?.from ?? 0;
  const hi = ctx.range?.to ?? src.tokens.length;
  const perPage = Math.max(3, Math.min(VERBATIM_PANELS.max, opts.panelsPerPage ?? 4));
  const pages: PlacedPage[] = [];
  for (const scene of src.scenes) {
    const segs = scene.segments.filter((g) => g.from >= lo && g.to <= hi);
    if (!segs.length) continue;
    let page: PlacedPage = { panels: [] };
    let pageWords = 0;
    let panel: PlacedPanel | null = null;
    let panelWords = 0;
    let panelSentences = 0;
    const closePanel = () => {
      if (!panel || !panel.lines.length) return;
      const text = panel.lines.map((l) => textOf(src, l)).join(' ');
      const speakers = panel.lines.flatMap((l) => (l.speakerId ? [l.speakerId] : []));
      panel.castIds = [...new Set([...speakers, ...namedIn(text, ctx.castNames)])].filter((id) => ctx.castIds.has(id)).slice(0, 3);
      panel.description = `Draw what these words tell: ${clip(text, 220)}`;
      panel.shot = panel.castIds.length ? (panel.lines.some((l) => l.kind !== 'caption') ? 'waist' : 'full') : 'object';
      page.panels.push(panel);
      panel = null;
      panelWords = 0;
      panelSentences = 0;
    };
    const closePage = () => {
      closePanel();
      if (page.panels.length) pages.push(page);
      page = { panels: [] };
      pageWords = 0;
    };
    for (const seg of segs) {
      const kind: PlanLineKind = seg.kind === 'speech' ? speechKindOf(src, seg) : 'caption';
      const speakerId = seg.kind === 'speech' ? ctx.speakerCast(seg.speakerId) : undefined;
      for (const piece of splitSpan(src.tokens, seg.from, seg.to)) {
        const words = countWords(src.tokens, piece.from, piece.to);
        if (panel && (panel.lines.length >= VERBATIM_BALLOONS_PER_PANEL || panelWords + words > PANEL_WORDS || panelSentences >= PANEL_SENTENCES)) closePanel();
        if (!panel && (page.panels.length >= perPage || (pageWords + words > VERBATIM_PAGE_WORDS && pageWords > 0))) closePage();
        if (!panel) panel = { description: '', castIds: [], shot: 'full', lines: [] };
        panel.lines.push({ segmentId: seg.id, from: piece.from, to: piece.to, kind, ...(speakerId ? { speakerId } : {}) });
        panelWords += words;
        pageWords += words;
        if (/[.!?]["'”’)]*$/.test(src.tokens[piece.to - 1] ?? '')) panelSentences += 1;
      }
    }
    closePage();
  }
  return pages;
}

// ── Lengths ──────────────────────────────────────────────────────────────────

export type PlanLength = 'roomier' | 'balanced' | 'fewer';
export const PLAN_LENGTHS: readonly PlanLength[] = ['roomier', 'balanced', 'fewer'];
export const PLAN_LENGTH_LABELS: Readonly<Record<PlanLength, string>> = { roomier: 'Roomier', balanced: 'Balanced', fewer: 'Fewer' };
const WORDS_PER_PAGE: Readonly<Record<PlanLength, number>> = { roomier: 100, balanced: 120, fewer: 150 };

/** The page counts the length control offers (every scene keeps at least one page; a page holds ≤ ~160 words). */
export const pageOptionsOf = (src: Pick<SourceBook, 'words' | 'scenes'>, maxPages = 60): Record<PlanLength, number> => {
  const scenes = Math.max(1, src.scenes.length);
  const floor = Math.max(scenes, Math.ceil(src.words / VERBATIM_PAGE_WORDS));
  const of = (l: PlanLength) => Math.min(maxPages, Math.max(floor, Math.ceil(src.words / WORDS_PER_PAGE[l])));
  return { roomier: of('roomier'), balanced: of('balanced'), fewer: of('fewer') };
};

/** Pages a part holds at most: what one planner reply can arrange within VERBATIM_MAX_TOKENS (models.ts). */
export const VERBATIM_PART_PAGES = 4;

/**
 * The book in parts the planner arranges one at a time (each lands as it is ready): whole scenes, about four pages a
 * part, each with its share of `pages`. A scene longer than a part is cut into parts of about four pages at segment
 * boundaries (a page break may fall inside a scene; only a scene break forces one), so no reply outgrows its cap.
 */
export const planPartsOf = (src: SourceBook, pages: number, perPart = VERBATIM_PART_PAGES): { from: number; to: number; pages: number; scenes: number[] }[] => {
  const total = Math.max(1, src.words);
  const shares = src.scenes.map((scene) => {
    const from = scene.segments[0]?.from ?? 0;
    const to = scene.segments[scene.segments.length - 1]?.to ?? from;
    return { from, to, words: countWords(src.tokens, from, to) };
  });
  const want = shares.map((s) => Math.max(1, Math.round((s.words / total) * pages)));
  const parts: { from: number; to: number; pages: number; scenes: number[] }[] = [];
  shares.forEach((s, k) => {
    const last = parts[parts.length - 1];
    if (want[k] > perPart) {
      // A long scene: pieces of about `perPart` pages, each a run of whole segments with its share of the words.
      const segs = src.scenes[k].segments;
      const pieces = Math.ceil(want[k] / perPart);
      const target = s.words / pieces;
      let start = 0;
      let words = 0;
      let assigned = 0;
      let made = 0;
      for (let i = 0; i < segs.length; i += 1) {
        words += countWords(src.tokens, segs[i].from, segs[i].to);
        const lastSeg = i === segs.length - 1;
        if (!lastSeg && (made === pieces - 1 || words < target * (made + 1))) continue;
        // The pages the scene's words so far are worth, less those the earlier pieces took.
        const upTo = lastSeg ? want[k] : Math.round((want[k] * words) / Math.max(1, s.words));
        const piecePages = Math.max(1, upTo - assigned);
        assigned += piecePages;
        parts.push({ from: segs[start].from, to: segs[i].to, pages: piecePages, scenes: [k] });
        made += 1;
        start = i + 1;
      }
      return;
    }
    if (last && last.pages + want[k] <= perPart) {
      last.to = s.to;
      last.pages += want[k];
      last.scenes.push(k);
    } else parts.push({ from: s.from, to: s.to, pages: want[k], scenes: [k] });
  });
  return parts;
};

// ── Pages ────────────────────────────────────────────────────────────────────

const SHOT_OF: Readonly<Record<PlanShot, ShotType>> = { full: 'full', waist: 'medium', face: 'close_up', object: 'insert' };

/** A blueprint for 1-6 panels in reading order, and each panel's size under it. */
export const blueprintOf = (n: number): { layout: string; sizes: PanelSize[] } => {
  switch (Math.max(1, Math.min(6, n))) {
    case 1:
      return { layout: 'Row 1: one wide panel.', sizes: ['wide'] };
    case 2:
      return { layout: 'Row 1: one wide panel. Row 2: one wide panel.', sizes: ['wide', 'wide'] };
    case 3:
      return { layout: 'Row 1: one wide panel. Row 2: two equal panels.', sizes: ['wide', 'medium', 'medium'] };
    case 4:
      return { layout: 'Row 1: two equal panels. Row 2: two equal panels.', sizes: ['medium', 'medium', 'medium', 'medium'] };
    case 5:
      return { layout: 'Row 1: one wide panel. Row 2: two equal panels. Row 3: two equal panels.', sizes: ['wide', 'medium', 'medium', 'medium', 'medium'] };
    default:
      return { layout: 'Row 1: two equal panels. Row 2: two equal panels. Row 3: two equal panels.', sizes: ['medium', 'medium', 'medium', 'medium', 'medium', 'medium'] };
  }
};

/**
 * Placed pages as the comic's pages: every line's text from the source's tokens, each line bound to its words (`src`).
 * `idOf` makes the ids (the caller's; pure here). Pages over six panels keep their panels (the plan check says so).
 */
export function pagesOfPlan(placed: PlacedPage[], src: SourceBook, idOf: (kind: 'page' | 'panel' | 'line') => string, startN = 1): Page[] {
  return placed.map((p, i) => {
    const { layout, sizes } = blueprintOf(p.panels.length);
    const panels: Panel[] = p.panels.map((pan, j) => ({
      id: idOf('panel'),
      n: j + 1,
      size: sizes[j] ?? 'medium',
      shot: SHOT_OF[pan.shot],
      action: clip(pan.description || 'Draw what the words tell.', 400),
      castIds: pan.castIds.slice(),
      lines: pan.lines.map((l): Line => ({
        id: idOf('line'),
        kind: l.kind as LineKind,
        ...(l.kind !== 'caption' && l.speakerId ? { speakerId: l.speakerId } : {}),
        text: textOf(src, l),
        src: { segmentId: l.segmentId, from: l.from, to: l.to }
      }))
    }));
    const firstWords = p.panels.flatMap((pan) => pan.lines).slice(0, 2).map((l) => textOf(src, l)).join(' ');
    return { id: idOf('page'), n: startN + i, summary: clip(firstWords, 140), layout: p.panels.length <= 6 ? layout : '', panels, render: emptyRender(), balloons: [] };
  });
}

// ── The badge ────────────────────────────────────────────────────────────────

export interface Coverage {
  /** Words in the book's source. */
  words: number;
  /** Of those, lettered exactly as written. */
  here: number;
  /** Words changed, missing or added in the lettering since the plan. */
  changed: number;
}

/**
 * What the storyboard's badge says: every lettered word compared with the words it is bound to, in reading order. A
 * line whose words come before words already read (a line moved past its neighbours) counts as changed: the book's
 * words are no longer in order there.
 */
export const coverageOf = (doc: Pick<ComicDoc, 'pages' | 'handmade'>, src?: SourceBook): Coverage | null => {
  if (!doc.handmade) return null;
  const source = src ?? buildSource(doc.handmade);
  const seen = new Uint8Array(source.tokens.length);
  let changed = 0;
  let added = 0;
  let bound = false;
  let reach = 0;
  for (const page of [...doc.pages].sort((a, b) => a.n - b.n)) {
    for (const panel of page.panels) {
      for (const line of panel.lines) {
        if (!line.src) {
          // A line the family or the director added (anywhere, the first panel included): its words are not the book's.
          added += wordsOf(line.text).length;
          continue;
        }
        bound = true;
        const want = source.tokens.slice(line.src.from, line.src.to).filter((t) => WORDY.test(t));
        const got = wordsOf(line.text);
        for (let i = line.src.from; i < Math.min(line.src.to, seen.length); i += 1) seen[i] = 1;
        if (line.src.from < reach) {
          // Out of order: these words are read after words that follow them in the book.
          changed += Math.max(want.length, got.length);
          continue;
        }
        reach = Math.max(reach, line.src.to);
        const n = Math.max(want.length, got.length);
        for (let i = 0; i < n; i += 1) if (want[i] !== got[i]) changed += 1;
      }
    }
  }
  if (!bound) return null;
  changed += added;
  let missing = 0;
  for (let i = 0; i < source.tokens.length; i += 1) if (!seen[i] && WORDY.test(source.tokens[i])) missing += 1;
  const total = source.words;
  const changedAll = changed + missing;
  return { words: total, here: Math.max(0, total - changedAll), changed: changedAll };
};

/** The badge in words. */
export const badgeOf = (c: Coverage, arranged?: 'simply'): { text: string; note?: string; ok: boolean } => {
  const n = c.words.toLocaleString('en-US');
  if (c.changed > 0) return { text: `${c.changed.toLocaleString('en-US')} ${c.changed === 1 ? 'word' : 'words'} changed`, ok: false };
  return { text: `Every word is here: ${n} of ${n}`, ...(arranged ? { note: 'Arranged simply' } : {}), ok: true };
};

// ── Fixing a word after the storyboard ───────────────────────────────────────

/** Bound lines waiting for the next confirm, at most (a book's lettering is far smaller). */
export const REFILL_MAX = 600;

/** Every lettered line of the doc, mapped (identity kept for pages and panels nothing changed in). */
const mapLines = (doc: ComicDoc, fn: (line: Line) => Line): ComicDoc => {
  let changed = false;
  const pages = doc.pages.map((page) => {
    let pageChanged = false;
    const panels = page.panels.map((panel) => {
      let panelChanged = false;
      const lines = panel.lines.map((line) => {
        const next = fn(line);
        if (next !== line) panelChanged = true;
        return next;
      });
      if (!panelChanged) return panel;
      pageChanged = true;
      return { ...panel, lines };
    });
    if (!pageChanged) return page;
    changed = true;
    return { ...page, panels };
  });
  return changed ? { ...doc, pages } : doc;
};

const withRefill = (doc: ComicDoc, refill: Record<string, string>): ComicDoc => {
  const book = { ...doc.handmade! };
  if (Object.keys(refill).length) book.refill = refill;
  else delete book.refill;
  return { ...doc, handmade: book };
};

/**
 * After a word is fixed in Check (one line of the book edited), the lettering bound to the book's words follows it:
 * token positions before the change stay, after it shift by the change, inside it scale. Only the lines whose words the
 * fix touched, and that still letter exactly their old words, take the fixed words, and not now: the words have not
 * passed the text check yet, so those lines wait in `book.refill` for the next confirm (refillConfirmed). A line the
 * family or the director re-lettered by hand keeps its text, and every line elsewhere keeps its text. Overlay text only
 * (free): nothing is drawn. `before` and `after` differ only in that one edit.
 */
export function remapBoundLines(before: ComicDoc, after: ComicDoc): ComicDoc {
  if (!after.handmade || !before.handmade || !after.pages.some((p) => p.panels.some((pan) => pan.lines.some((l) => l.src)))) return after;
  const a = buildSource(before.handmade).tokens;
  const srcAfter = buildSource(after.handmade);
  const b = srcAfter.tokens;
  if (a.length === b.length && a.every((t, i) => t === b[i])) return after;
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p += 1;
  let q = 0;
  while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q += 1;
  const oldMid = a.length - q - p;
  const newMid = b.length - q - p;
  const map = (i: number, end: boolean): number => {
    if (i <= p) return i;
    if (i >= a.length - q) return i + (b.length - a.length);
    if (oldMid <= 0) return p + (end ? newMid : 0);
    return p + Math.round(((i - p) * newMid) / oldMid);
  };
  const refill: Record<string, string> = { ...(after.handmade.refill ?? {}) };
  const out = mapLines(after, (line) => {
    if (!line.src) return line;
    const from = map(line.src.from, false);
    const to = map(line.src.to, true);
    if (to <= from) return line;
    const seg = segmentAt(srcAfter, from);
    const was = a.slice(line.src.from, line.src.to).join(' ');
    const now = b.slice(from, to).join(' ');
    // The fix touched this line's words and it letters them as they were: it takes the fixed words at the next confirm.
    if (now !== was && line.text === was && !(line.id in refill) && Object.keys(refill).length < REFILL_MAX) refill[line.id] = line.text;
    if (from === line.src.from && to === line.src.to && seg?.id === line.src.segmentId) return line;
    return { ...line, src: { segmentId: seg?.id ?? line.src.segmentId, from, to } };
  });
  // A line whose words are its own again (the fix undone) waits for nothing.
  const lines = new Map(out.pages.flatMap((pg) => pg.panels.flatMap((pan) => pan.lines)).map((l) => [l.id, l]));
  for (const id of Object.keys(refill)) {
    const l = lines.get(id);
    if (!l?.src || b.slice(l.src.from, l.src.to).join(' ') === l.text) delete refill[id];
  }
  const same = JSON.stringify(refill) === JSON.stringify(after.handmade.refill ?? {});
  return same ? out : withRefill(out, refill);
}

/**
 * The words were confirmed again: each bound line waiting in `book.refill` takes its words from the confirmed source,
 * unless it was re-lettered by hand meanwhile. Nothing else changes.
 */
export function refillConfirmed(doc: ComicDoc): ComicDoc {
  const pending = doc.handmade?.refill;
  if (!pending || !Object.keys(pending).length) return doc;
  const tokens = buildSource(doc.handmade!).tokens;
  const out = mapLines(doc, (line) => {
    if (!line.src || !(line.id in pending) || pending[line.id] !== line.text) return line;
    const text = tokens.slice(line.src.from, line.src.to).join(' ');
    return text && text !== line.text ? { ...line, text } : line;
  });
  return withRefill(out, {});
}
