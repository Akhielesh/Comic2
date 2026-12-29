// Work receipts: the builder and the item states (docs/features/work-receipts.md). Pure and deterministic: no model
// call, no clock, no randomness. The stored shape is receiptDoc.ts.
//
// buildReceipt groups the ops a Director turn committed into one item per thing it changed (the story, a cast member,
// a page, the plan…), words each item from the doc before and after it, and gives each its own Undo: the inverse of its
// ops alone (shared undo.ts), plus a `check` that proves the change is still what the Director left. An item whose
// change cannot be undone exactly (a server-only op such as a written plan, too big to carry) keeps its words and has no
// Undo. The drawings the turn started become drawing items: never a money undo; a redraw of something
// that had a picture offers its previous version back (a free restore_render).
//
// receiptItemState reads an item against the live doc, so every device agrees without a stored "undone" flag:
//   live     the change is what the Director left, and Undo then Redo would give back this very doc: Undo.
//   undone   the doc holds what was there before, and Redo then Undo would give it back: Redo (the check ops).
//   changed  neither: something changed it since (or its Undo would reach past it, as removing a character someone
//            has since put in a panel would), so it is never partly undone.
//   waiting  the undo touches a picture that is drawing right now.
//   fixed    no Undo for this item.
// Drawing items: drawing, failed, drawn (Keep the previous version), previous, changed (redrawn or switched since),
// done, partial, gone.
//
// Labels quote the person's own words (names, titles, lines) exactly: a young voice's everyday words (plainCopy) only
// ever touch the studio's words around them.

import { findPage, getRender, renderTargetKey, trashOf, type Character, type ComicDoc, type Page, type PageLayer, type Place, type RefOwner, type RenderTarget } from './doc.js';
import { effectNameOf } from './assets/effects.js';
import { CLIENT_PATCHABLE_OPS, applyOp, type DocOp } from './ops.js';
import { compactOps, inverseOps, isNoopOn, isUndoable, sameWire, sendableOps, waitsOnDrawing } from './undo.js';
import { i18nOf } from './i18n.js';
import { languageName } from '../appLanguage.js';
import { plainCopy, type Voice } from './voice.js';
import { STRUCTURE_ITEM } from './structure/card.js';
import { failedSteps, itemCaps, receiptCount, RECEIPT_LIMITS, type Receipt, type ReceiptItem, type ReceiptKind, type ReceiptStep } from './receiptDoc.js';

export { failedSteps, normalizeReceipt, receiptCount, receiptShows, RECEIPT_LIMITS } from './receiptDoc.js';
export type { Receipt, ReceiptDraw, ReceiptItem, ReceiptKind, ReceiptStep } from './receiptDoc.js';

// ── Input ────────────────────────────────────────────────────────────────────

/** One Director commit of the turn, in order. */
export interface ReceiptCommit {
  /** The doc right before it. */
  before: ComicDoc;
  ops: DocOp[];
  /** False when another commit landed between `before` and this one: the item keeps its words but not its Undo. */
  exact?: boolean;
  /** The commit changed how pages are built (structure/edit.ts), in its own words ("Swapped panels 1 and 2 on page 3."):
   *  one row with one Undo, because half of a move between pages can't be undone. */
  structure?: string;
}

export interface ReceiptDrawInput {
  target: RenderTarget;
  /** The picture the target had when the turn queued it (absent for a first drawing). */
  prev?: string;
}

export interface BuildReceiptInput {
  commits: readonly ReceiptCommit[];
  /** The doc when the reply is committed. An item a later change of the same turn already overwrote keeps no Undo. */
  doc: ComicDoc;
  /** Kept on screen and never saved (a card's own Undo), so a change to the pages keeps its Undo however long it is. */
  unsaved?: boolean;
  /** What the turn queued for drawing, in order. */
  draws?: readonly ReceiptDrawInput[];
  /** The turn's tool steps, already named ("Updating the cast"). */
  steps?: readonly ReceiptStep[];
  /** The reader's voice: young labels go through plainCopy. */
  voice?: Voice;
  /** A last pass over every word (the server governs dollar amounts for governed people). */
  words?: (text: string) => string;
}

// ── Grouping ─────────────────────────────────────────────────────────────────

interface Entry {
  op: DocOp;
  before: ComicDoc;
  after: ComicDoc;
  exact: boolean;
  label?: string;
}

interface Group {
  key: string;
  kind: ReceiptKind;
  entries: Entry[];
}

const refKey = (owner: RefOwner | undefined): [string, ReceiptKind] | null => {
  switch (owner?.kind) {
    case 'character':
      return [`character:${owner.id}`, 'cast'];
    case 'place':
      return [`place:${owner.id}`, 'place'];
    case 'style':
      return ['style', 'look'];
    case 'inbox':
      return ['inbox', 'photos'];
    case 'handmade':
      return ['handmade', 'book'];
    // VIS-3: a doodle on a page is the page's.
    case 'page':
      return [`page:${owner.id}`, 'page'];
    default:
      return null;
  }
};

const renderKey = (t: RenderTarget | undefined): [string, ReceiptKind] | null => {
  switch (t?.kind) {
    case 'page':
      return [`page:${t.id}`, 'page'];
    case 'cover':
      return ['cover', 'cover'];
    case 'sheet':
      return [`character:${t.id}`, 'cast'];
    case 'place':
      return [`place:${t.id}`, 'place'];
    case 'style_option':
      return ['style', 'look'];
    default:
      return null;
  }
};

const PAGE_PART_OPS = new Set<string>([
  'panel', 'line', 'balloons', 'balloon', 'line_style', 'line_move', 'page_frames', 'page_cuts', 'panels_order',
  'panel_add', 'panel_remove', 'layer', 'continuity', 'finding', 'motion', 'page_motion', 'page_composition'
]);
const LANGUAGE_OPS = new Set<string>(['edition', 'translation', 'translations', 'edition_text', 'edition_balloon']);

/** The thing an op changed (one receipt item per key), or null for bookkeeping ops (messages, spend, renders…). */
export const receiptKeyOf = (op: DocOp): [string, ReceiptKind] | null => {
  if (!op || typeof op !== 'object') return null;
  const o = op as DocOp & Record<string, unknown>;
  if (PAGE_PART_OPS.has(op.op)) return typeof o.pageId === 'string' ? [`page:${o.pageId}`, 'page'] : null;
  if (LANGUAGE_OPS.has(op.op)) return typeof o.lang === 'string' ? [`lang:${o.lang}`, 'languages'] : null;
  if (op.op.startsWith('handmade_')) return CLIENT_PATCHABLE_OPS.has(op.op) ? ['handmade', 'book'] : null;
  switch (op.op) {
    case 'brief':
      return ['brief', 'story'];
    case 'note_add':
      return ['notes', 'notes'];
    case 'format':
      return ['format', 'format'];
    case 'settings':
      return ['settings', 'settings'];
    case 'source':
      return ['source', 'script'];
    case 'style':
    case 'style_option':
    case 'style_options_clear':
      return ['style', 'look'];
    case 'cover':
      return ['cover', 'cover'];
    case 'letter_style':
      return ['lettering', 'lettering'];
    case 'plan_status':
    case 'pages':
      return ['plan', 'plan'];
    case 'character':
    case 'character_remove':
      return [`character:${op.id}`, 'cast'];
    case 'place':
    case 'place_remove':
      return [`place:${op.id}`, 'place'];
    case 'page':
    case 'page_panels':
    case 'page_insert':
    case 'page_delete':
    case 'page_restore':
      return [`page:${op.id}`, 'page'];
    case 'page_duplicate':
      return [`page:${op.newId}`, 'page'];
    case 'pages_reorder':
      return ['pages', 'pages'];
    // The format and the pages changed together (reshape.ts): one row, one Undo, as any change to how pages are built.
    case 'pages_flow':
      return [STRUCTURE_ITEM, 'pages'];
    case 'ref_add':
    case 'ref_patch':
    case 'ref_move':
    case 'ref_remove':
      return refKey(op.owner);
    case 'ref_transfer':
      return refKey(op.to);
    case 'render_use':
      return renderKey(op.target);
    case 'version_star':
    case 'history_restore':
      return ['versions', 'other'];
    case 'glossary_term':
      return ['glossary', 'languages'];
    case 'book':
      return ['book', 'book'];
    case 'reader':
      return ['reader', 'book'];
    case 'scene':
      return ['scenes', 'script'];
    case 'consistency':
      return ['consistency', 'look'];
    default:
      return null;
  }
};

const groupCommits = (commits: readonly ReceiptCommit[]): Group[] => {
  const groups: Group[] = [];
  const byKey = new Map<string, Group>();
  for (const commit of commits) {
    if (!commit?.before || !Array.isArray(commit.ops)) continue;
    let cur = commit.before;
    const whole = !!commit.structure;
    for (const op of commit.ops) {
      const next = applyOp(cur, op);
      const own = receiptKeyOf(op);
      const key: [string, ReceiptKind] | null = own && whole ? [STRUCTURE_ITEM, 'pages'] : own;
      // An op that changed nothing is not a change.
      if (key && next !== cur) {
        let group = byKey.get(key[0]);
        if (!group) {
          group = { key: key[0], kind: key[1], entries: [] };
          byKey.set(key[0], group);
          groups.push(group);
        }
        group.entries.push({ op, before: cur, after: next, exact: commit.exact !== false, ...(commit.structure ? { label: commit.structure } : {}) });
      }
      cur = next;
    }
  }
  return groups;
};

// ── Words ────────────────────────────────────────────────────────────────────

const clip = (s: string | undefined, max = 48): string => {
  const t = (s || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

// The person's own words inside a label (a name, a quoted title or line) are marked while the label is built, so the
// voice pass leaves them exactly as written; `inVoice` drops the marks.
const KEEP_OPEN = '\uE000';
const KEEP_CLOSE = '\uE001';
const MARKS_RE = /[\uE000\uE001]/g;
const KEPT_RE = /\uE000([^\uE001]*)\uE001/g;
/** The person's own words, kept as written. */
const keep = (s: string): string => `${KEEP_OPEN}${s.replace(MARKS_RE, '')}${KEEP_CLOSE}`;
/** A label without its marks. */
const bare = (text: string): string => text.replace(MARKS_RE, '');
/** The studio's words in this voice (plainCopy); the person's marked words exactly as they are. */
const inVoice = (text: string, voice: Voice): string => {
  let out = '';
  let last = 0;
  for (const m of text.matchAll(KEPT_RE)) {
    out += plainCopy(text.slice(last, m.index), voice) + m[1];
    last = (m.index ?? 0) + m[0].length;
  }
  return bare(out + plainCopy(text.slice(last), voice));
};

const quote = (s: string | undefined): string => `“${keep(clip(s))}”`;
const cap = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const andList = (parts: readonly string[]): string =>
  parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
const possessive = (name: string): string => `${keep(name)}’s`;
const isShort = (v: unknown): v is string => typeof v === 'string' && !!v.trim() && v.trim().length <= 48;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Fields of `before` and `after` that differ (null ≡ unset), in `order`, then any others. */
const changedKeys = (before: object | undefined, after: object | undefined, order: readonly string[] = [], skip: readonly string[] = []): string[] => {
  const a = (before || {}) as Record<string, unknown>;
  const b = (after || {}) as Record<string, unknown>;
  const keys = new Set([...order, ...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter((k) => !skip.includes(k) && !same(a[k], b[k]));
};

const BRIEF_WORDS: Record<string, string> = {
  title: 'title', logline: 'pitch', premise: 'premise', genre: 'genre', tone: 'tone', audience: 'audience', setting: 'setting', themes: 'themes', notes: 'notes'
};
const FORMAT_WORDS: Record<string, string> = {
  kind: 'kind of comic', pageCount: 'page count', pageAspect: 'page shape', panelsPerPage: 'panels per page',
  readingDirection: 'reading direction', lettering: 'lettering', colorMode: 'colour', language: 'language'
};
// No amounts: the words name the setting, never its value.
const SETTINGS_WORDS: Record<string, string> = {
  quality: 'drawing quality', confirm: 'when to ask before spending', bigSpendUsd: 'the big-spend limit', budgetUsd: 'the budget',
  rating: 'the rating', reviewFirstRender: 'the first-drawing review', voice: 'how the Director talks', imageModelOverride: 'the drawing model'
};
const LOOK_WORDS: Record<string, string> = {
  summary: 'look', age: 'age', gender: 'gender', build: 'build', face: 'face', hair: 'hair', eyes: 'eyes', skin: 'skin', outfit: 'outfit',
  palette: 'colours', props: 'props', marks: 'marks', species: 'kind', markings: 'markings'
};
const CHARACTER_WORDS: Record<string, string> = {
  role: 'role', tier: 'part', personality: 'personality', voice: 'voice', kind: 'kind', count: 'number', likeness: 'likeness'
};
const KIND_WORDS: Record<string, string> = { comic: 'a comic', manga: 'a manga', webtoon: 'a webtoon', strip: 'a strip', storybook: 'a storybook' };

const storyLabel = (before: ComicDoc, after: ComicDoc): string => {
  const keys = changedKeys(before.brief, after.brief, Object.keys(BRIEF_WORDS), ['notes']);
  if (!keys.length) return 'Updated the story';
  if (keys.length === 1) {
    const k = keys[0];
    const v = (after.brief as unknown as Record<string, unknown>)[k];
    if (isShort(v)) return `${cap(BRIEF_WORDS[k] || k)} is now ${quote(v)}`;
  }
  return `Updated the ${andList(keys.map((k) => BRIEF_WORDS[k] || k))}`;
};

const notesLabel = (entries: readonly Entry[]): string => {
  const added = entries.filter((e) => e.op.op === 'note_add');
  if (added.length === 1 && added[0].op.op === 'note_add') return `Noted ${quote(added[0].op.text)}`;
  return `Added ${plural(added.length || 1, 'note')}`;
};

const formatLabel = (before: ComicDoc, after: ComicDoc): string => {
  const keys = changedKeys(before.format, after.format, Object.keys(FORMAT_WORDS));
  if (keys.length === 1 && keys[0] === 'pageCount') return `Now ${plural(after.format.pageCount, 'page')}`;
  if (keys.length === 1 && keys[0] === 'kind' && KIND_WORDS[after.format.kind]) return `Now ${KIND_WORDS[after.format.kind]}`;
  return keys.length ? `Updated the ${andList(keys.map((k) => FORMAT_WORDS[k] || k))}` : 'Updated the format';
};

const settingsLabel = (before: ComicDoc, after: ComicDoc): string => {
  const keys = changedKeys(before.settings, after.settings, Object.keys(SETTINGS_WORDS));
  return keys.length ? `Updated ${andList(keys.map((k) => SETTINGS_WORDS[k] || 'a setting'))}` : 'Updated the settings';
};

const styleLabel = (entries: readonly Entry[], before: ComicDoc, after: ComicDoc): string => {
  const options = entries.filter((e) => e.op.op === 'style_option' && !e.before.style.options.some((o) => o.id === (e.op as { id: string }).id)).length;
  if (options) return `Prepared ${plural(options, 'style option')}`;
  if (after.style.name && after.style.name !== before.style.name) return `Style is now ${quote(after.style.name)}`;
  if (after.style.status === 'locked' && before.style.status !== 'locked') return 'Locked the style';
  const refs = after.style.refs.length - before.style.refs.length;
  if (refs > 0) return `Added ${plural(refs, 'style photo')}`;
  if (entries.some((e) => e.op.op === 'style_options_clear')) return 'Cleared the style options';
  return 'Updated the style';
};

const refsChange = (before: { refs?: unknown[] } | undefined, after: { refs?: unknown[] } | undefined): number =>
  (after?.refs?.length ?? 0) - (before?.refs?.length ?? 0);

const castLabel = (id: string, before: ComicDoc, after: ComicDoc): string => {
  const was = before.cast.find((c) => c.id === id);
  const now = after.cast.find((c) => c.id === id);
  if (!was && now) {
    const photos = refsChange(undefined, now);
    return `Added ${keep(now.name)}${photos > 0 ? ` with ${plural(photos, 'photo')}` : ''}`;
  }
  if (was && !now) return `Removed ${keep(was.name)}`;
  if (!was || !now) return 'Updated the cast';
  return entityEditLabel(was, now, CHARACTER_WORDS, true);
};

const placeLabel = (id: string, before: ComicDoc, after: ComicDoc): string => {
  const was = before.places.find((p) => p.id === id);
  const now = after.places.find((p) => p.id === id);
  if (!was && now) return `Added ${keep(now.name)}`;
  if (was && !now) return `Removed ${keep(was.name)}`;
  if (!was || !now) return 'Updated the places';
  return entityEditLabel(was, now, {}, false);
};

/** "Maya is now called Mia", "Maya’s outfit is now “red jacket”", "Updated Maya’s hair and eyes", "Added 2 photos of Maya". */
const entityEditLabel = (was: Character | Place, now: Character | Place, words: Record<string, string>, character: boolean): string => {
  const parts: string[] = [];
  if (was.name !== now.name) return `${keep(was.name)} is now called ${keep(now.name)}`;
  if (character) {
    const look = changedKeys((was as Character).look, (now as Character).look, Object.keys(LOOK_WORDS));
    const fields = changedKeys(was, now, Object.keys(words), ['id', 'name', 'look', 'refs', 'sheet', 'artSource']);
    if (look.length === 1 && !fields.length) {
      const v = ((now as Character).look as unknown as Record<string, unknown>)[look[0]];
      if (isShort(v)) return `${possessive(now.name)} ${LOOK_WORDS[look[0]] || look[0]} is now ${quote(v)}`;
    }
    parts.push(...look.map((k) => LOOK_WORDS[k] || k), ...fields.map((k) => words[k] || k));
  } else if (!same((was as Place).look, (now as Place).look)) {
    parts.push('look');
  }
  const photos = refsChange(was, now);
  if (!parts.length && photos > 0) return `Added ${plural(photos, 'photo')} of ${keep(now.name)}`;
  if (!parts.length && photos < 0) return `Removed ${plural(-photos, 'photo')} of ${keep(now.name)}`;
  if (!parts.length && !same(was.sheet?.asset?.path, now.sheet?.asset?.path)) return `Switched ${possessive(now.name)} sheet to another version`;
  if (!parts.length && !same(was.refs, now.refs)) return `Updated the photos of ${keep(now.name)}`;
  return parts.length ? `Updated ${possessive(now.name)} ${andList([...new Set(parts)])}` : `Updated ${keep(now.name)}`;
};

interface LineAt {
  text: string;
  kind: string;
  speakerId?: string;
  panel: number;
  style?: unknown;
}
const linesOf = (page: Page | undefined): Map<string, LineAt> => {
  const out = new Map<string, LineAt>();
  for (const panel of page?.panels || []) for (const l of panel.lines) out.set(l.id, { text: l.text, kind: l.kind, speakerId: l.speakerId, panel: panel.n, style: l.style });
  return out;
};

const saysLabel = (doc: ComicDoc, line: LineAt): string => {
  if (line.kind === 'caption') return `The caption now reads ${quote(line.text)}`;
  if (line.kind === 'sfx') return `The sound is now ${quote(line.text)}`;
  const who = doc.cast.find((c) => c.id === line.speakerId)?.name;
  const verb = line.kind === 'thought' ? 'thinks' : line.kind === 'whisper' ? 'whispers' : line.kind === 'shout' ? 'shouts' : 'says';
  return who ? `${keep(who)} now ${verb} ${quote(line.text)}` : `A line now reads ${quote(line.text)}`;
};

const pageLabel = (id: string, entries: readonly Entry[], before: ComicDoc, after: ComicDoc): string => {
  const was = findPage(before, id);
  const now = findPage(after, id);
  if (!was && now) {
    const dup = entries.find((e) => e.op.op === 'page_duplicate');
    if (dup && dup.op.op === 'page_duplicate') {
      const from = findPage(dup.before, dup.op.id);
      return from ? `Copied page ${from.n}` : `Added page ${now.n}`;
    }
    return trashOf(before).some((t) => t.page.id === id) ? `Brought back page ${now.n}` : `Added page ${now.n}`;
  }
  if (was && !now) return trashOf(after).some((t) => t.page.id === id) ? `Moved page ${was.n} to the trash` : `Removed page ${was.n}`;
  if (!was || !now) return 'Updated the page';
  if (entries.some((e) => e.op.op === 'page_panels')) return `Rewrote page ${now.n}`;
  const parts: string[] = [];
  // Words first: what someone now says is what a writer looks for.
  const a = linesOf(was);
  const b = linesOf(now);
  const textChanged = [...b.entries()].filter(([lid, l]) => !a.has(lid) || a.get(lid)!.text !== l.text || a.get(lid)!.speakerId !== l.speakerId || a.get(lid)!.kind !== l.kind);
  const removed = [...a.keys()].filter((lid) => !b.has(lid));
  const lineCount = textChanged.length + removed.length;
  if (lineCount === 1 && textChanged.length === 1) parts.push(saysLabel(after, textChanged[0][1]));
  else if (lineCount === 1) parts.push('Removed a line');
  else if (lineCount > 1) {
    const panels = new Set([...textChanged.map(([, l]) => l.panel), ...removed.map((lid) => a.get(lid)!.panel)]);
    parts.push(panels.size === 1 ? `${lineCount} lines changed in panel ${[...panels][0]}` : `${lineCount} lines changed`);
  }
  if (was.panels.length !== now.panels.length) {
    const d = now.panels.length - was.panels.length;
    parts.push(d > 0 ? `Added ${plural(d, 'panel')}` : `Removed ${plural(-d, 'panel')}`);
  } else {
    const panelEdits = now.panels.filter((p, i) => {
      const old = was.panels[i];
      return !old || old.id !== p.id || !same({ ...old, lines: undefined }, { ...p, lines: undefined });
    });
    if (panelEdits.length === 1) parts.push(`Panel ${panelEdits[0].n} changed`);
    else if (panelEdits.length > 1) parts.push(`${panelEdits.length} panels changed`);
  }
  if (!lineCount) {
    const restyled = [...b.entries()].some(([lid, l]) => a.has(lid) && !same(a.get(lid)!.style, l.style));
    if (restyled) parts.push('Balloon style changed');
    else if (!same(was.balloons, now.balloons)) parts.push('Balloons moved');
  }
  // Effects (fn-effects): the one added or taken off by its name ("Added rain"), else how many.
  const fxWas = new Map((was.layers ?? []).filter((l) => l.kind === 'effect').map((l) => [l.id, l] as const));
  const fxNow = new Map((now.layers ?? []).filter((l) => l.kind === 'effect').map((l) => [l.id, l] as const));
  const fxAdded = [...fxNow.values()].filter((l) => !fxWas.has(l.id));
  const fxGone = [...fxWas.values()].filter((l) => !fxNow.has(l.id));
  const fxName1 = (l: PageLayer) => {
    const name = effectNameOf(l);
    return name ? name[0].toLowerCase() + name.slice(1) : 'an effect';
  };
  /** One effect by name; one effect in several panels ("make it rain" puts rain in each) by name and count; else a count. */
  const fxWords = (verb: 'Added' | 'Removed', items: readonly PageLayer[]): string => {
    if (items.length === 1) return `${verb} ${fxName1(items[0])}`;
    const names = new Set(items.map(fxName1));
    const panels = new Set(items.map((l) => l.clip));
    if (names.size === 1 && items.every((l) => l.clip) && panels.size === items.length) return `${verb} ${[...names][0]} ${verb === 'Added' ? 'to' : 'from'} ${plural(items.length, 'panel')}`;
    return `${verb} ${plural(items.length, 'effect')}`;
  };
  // One turn can add some and take others off ("swap the rain for snow"): both are said.
  if (fxAdded.length) parts.push(fxWords('Added', fxAdded));
  if (fxGone.length) parts.push(fxWords('Removed', fxGone));
  if (!fxAdded.length && !fxGone.length && [...fxNow].some(([lid, l]) => !same(fxWas.get(lid), l))) parts.push('Effects changed');
  const fields = changedKeys(was, now, ['summary', 'layout', 'chapterTitle'], ['panels', 'render', 'balloons', 'id', 'n', 'layers', 'motion', 'continuity', 'artMode', 'frameStyle']);
  if (fields.includes('summary')) parts.push('New page summary');
  if (fields.includes('layout')) parts.push('Layout changed');
  if (fields.includes('chapterTitle')) parts.push(isShort(now.chapterTitle) ? `Chapter is now ${quote(now.chapterTitle)}` : 'Chapter title changed');
  if (!same(was.render.asset?.path, now.render.asset?.path)) parts.push('Switched to another version');
  if (!parts.length) return 'Updated the page';
  return parts.length === 1 ? parts[0] : `${parts[0]} and ${plural(parts.length - 1, 'more change')}`;
};

const planLabel = (entries: readonly Entry[], before: ComicDoc, after: ComicDoc): string => {
  const pagesOp = entries.find((e) => e.op.op === 'pages');
  if (pagesOp) {
    if (!pagesOp.before.pages.length) return `Planned ${plural(after.pages.length, 'page')}`;
    const prev = new Map(pagesOp.before.pages.map((p) => [p.id, p]));
    const rewritten = pagesOp.after.pages.filter((p) => !same(prev.get(p.id)?.panels, p.panels) || prev.get(p.id)?.summary !== p.summary);
    if (rewritten.length === 1) return `Rewrote page ${rewritten[0].n}`;
    if (rewritten.length > 1) return `Rewrote ${plural(rewritten.length, 'page')}`;
    return 'Updated the page plan';
  }
  if (after.planStatus === 'approved' && before.planStatus !== 'approved') return 'Plan approved';
  if (after.planStatus === 'draft') return 'The plan is a draft again';
  return 'Updated the plan';
};

const coverLabel = (before: ComicDoc, after: ComicDoc): string => {
  const keys = changedKeys(before.cover, after.cover, ['title', 'tagline'], ['render']);
  if (keys.length === 1 && keys[0] === 'title' && isShort(after.cover.title)) return `Cover title is now ${quote(after.cover.title)}`;
  if (keys.length === 1 && keys[0] === 'tagline' && isShort(after.cover.tagline)) return `Tagline is now ${quote(after.cover.tagline)}`;
  if (!keys.length && !same(before.cover.render.asset?.path, after.cover.render.asset?.path)) return 'Switched the cover to another version';
  return 'Updated the cover text';
};

const languagesLabel = (key: string, before: ComicDoc, after: ComicDoc): string => {
  if (key === 'glossary') return 'Updated the glossary';
  const lang = key.slice('lang:'.length);
  const had = !!i18nOf(before).editions[lang];
  const has = !!i18nOf(after).editions[lang];
  if (!had && has) return `Added the ${languageName(lang)} edition`;
  if (had && !has) return `Removed the ${languageName(lang)} edition`;
  return `Updated the ${languageName(lang)} translation`;
};

const OTHER_LABELS: Record<string, string> = {
  source: 'Saved your script',
  lettering: 'Changed the lettering style',
  pages: 'Put the pages in a new order',
  book: 'Updated the book pages',
  reader: 'Updated the reader options',
  handmade: 'Updated your book',
  versions: 'Brought back an earlier version',
  scenes: 'Updated the scenes',
  consistency: 'Updated the consistency settings',
  inbox: 'Added photos'
};

const labelFor = (group: Group, before: ComicDoc, after: ComicDoc): string => {
  const [head, id] = splitKey(group.key);
  switch (head) {
    case 'brief':
      return storyLabel(before, after);
    case 'notes':
      return notesLabel(group.entries);
    case 'format':
      return formatLabel(before, after);
    case 'settings':
      return settingsLabel(before, after);
    case 'style':
      return styleLabel(group.entries, before, after);
    case 'character':
      return castLabel(id, before, after);
    case 'place':
      return placeLabel(id, before, after);
    case 'page':
      return pageLabel(id, group.entries, before, after);
    case 'plan':
      return planLabel(group.entries, before, after);
    case STRUCTURE_ITEM:
      return [...new Set(group.entries.flatMap((e) => e.label ?? []))].map((l) => l.replace(/\.$/, '')).join('. ') || 'Changed the panels';
    case 'cover':
      return coverLabel(before, after);
    case 'lang':
    case 'glossary':
      return languagesLabel(group.key, before, after);
    case 'versions':
      return group.entries.every((e) => e.op.op === 'version_star') ? 'Starred a version' : OTHER_LABELS.versions;
    case 'inbox': {
      const n = group.entries.filter((e) => e.op.op === 'ref_add').length;
      return n ? `Added ${plural(n, 'photo')}` : 'Updated your photos';
    }
    default:
      return OTHER_LABELS[head] || 'Updated the comic';
  }
};

const splitKey = (key: string): [string, string] => {
  const i = key.indexOf(':');
  return i < 0 ? [key, ''] : [key.slice(0, i), key.slice(i + 1)];
};

const TARGET_WORDS: Record<ReceiptKind, string> = {
  story: 'Story', notes: 'Notes', format: 'Format', settings: 'Settings', script: 'Script', look: 'Style', cast: 'Cast', place: 'Places',
  page: 'Page', pages: 'Pages', cover: 'Cover', lettering: 'Lettering', photos: 'Photos', languages: 'Languages', book: 'Book', plan: 'Plan',
  drawing: 'Drawing', other: 'Comic'
};

const targetFor = (group: Group, before: ComicDoc, after: ComicDoc): string => {
  if (group.kind !== 'page') return TARGET_WORDS[group.kind];
  const id = splitKey(group.key)[1];
  const n = findPage(after, id)?.n ?? findPage(before, id)?.n;
  return n ? `Page ${n}` : 'Page';
};

// ── Undo per item ────────────────────────────────────────────────────────────

const bytesOf = (ops: readonly DocOp[]): number => JSON.stringify(ops).length;

const applyAll = (doc: ComicDoc, ops: readonly DocOp[]): ComicDoc => ops.reduce((d, op) => applyOp(d, op), doc);

/**
 * True when `there` and then `back` leave `doc` exactly as it is (wire equality, the clock aside). This is the proof an
 * item's Undo touches only its own change: removing a character the turn added also takes them out of every panel, so
 * once someone has put them in one (this turn or later) the Redo would not put that back, and the item is not undone
 * from here.
 */
const roundTrips = (doc: ComicDoc, there: readonly DocOp[], back: readonly DocOp[]): boolean => {
  const out = applyAll(applyAll(doc, there), back);
  return out === doc || sameWire(timeless(out), timeless(doc));
};
/** The doc without its clock. A page in Trash carries the time of its latest delete, which the server stamps, so a Redo
 *  that puts one back there writes a new time (and its place in the list, newest first) and nothing else. */
const timeless = (doc: ComicDoc): ComicDoc => ({
  ...doc,
  updatedAt: 0,
  ...(doc.trash?.length ? { trash: doc.trash.map((t) => ({ ...t, deletedAt: 0 })).sort((a, b) => (a.page.id < b.page.id ? -1 : 1)) } : {})
});
/** An undo that takes a page the change added away again: for good, not to Trash (undo.ts page_insert). */
const removesAddedPage = (undo: readonly DocOp[]): boolean => undo.some((op) => op.op === 'page_delete' && !!op.purge);

/** An undo that ends by removing a cast member or place the turn added needs no patches of them before that. */
const withoutWorkOnRemoved = (undo: DocOp[]): DocOp[] =>
  undo.filter((op, i) => {
    if (op.op !== 'character' && op.op !== 'place') return true;
    const removal = op.op === 'character' ? 'character_remove' : 'place_remove';
    return !undo.slice(i + 1).some((later) => later.op === removal && later.id === op.id);
  });

/** The item's own undo and check, or null when it cannot be undone exactly on its own. */
const undoFor = (group: Group, doc: ComicDoc, unsaved?: boolean): { undo: DocOp[]; check: DocOp[] } | null => {
  const inverses: DocOp[][] = [];
  for (const e of group.entries) {
    // A server-only op (a written plan, a style option), a guessed `before`, or an op with no exact inverse.
    if (!e.exact || !CLIENT_PATCHABLE_OPS.has(e.op.op) || !isUndoable(e.before, [e.op])) return null;
    inverses.push(inverseOps(e.before, [e.op]));
  }
  const undo = withoutWorkOnRemoved(compactOps(sendableOps(inverses.reverse().flat())));
  const caps = unsaved ? { ops: Infinity, bytes: Infinity } : itemCaps(group.key, undo);
  const itemAfter = group.entries[group.entries.length - 1].after;
  if (!undo.length || undo.length > caps.ops || isNoopOn(itemAfter, undo)) return null;
  // A page removed for good has no inverse of its own, so the way forward again is the change itself. The round trip
  // below proves it as it proves the rest, and a page drawn or written on since fails it: that page is never removed.
  const added = removesAddedPage(undo);
  if (!added && !isUndoable(itemAfter, undo)) return null;
  const check = compactOps(sendableOps(added ? group.entries.map((e) => e.op) : inverseOps(itemAfter, undo)));
  if (!check.length || check.length > caps.ops) return null;
  // A later change of the same turn (the creator's, or another step's) already overwrote it, or builds on it (a panel
  // the added character now stands in): no Undo that would undo both.
  if (!isNoopOn(doc, check) || !roundTrips(doc, undo, check)) return null;
  if (bytesOf(undo) + bytesOf(check) > caps.bytes) return null;
  return { undo, check };
};

/** True when the item changed nothing that its own undo can see (a patch to the same value). */
const changedNothing = (group: Group): boolean => {
  if (!group.entries.every((e) => CLIENT_PATCHABLE_OPS.has(e.op.op))) return false;
  const inverses = group.entries.map((e) => inverseOps(e.before, [e.op]));
  const undo = sendableOps(inverses.reverse().flat());
  return !undo.length || isNoopOn(group.entries[group.entries.length - 1].after, undo);
};

// ── Drawings ─────────────────────────────────────────────────────────────────

const ranges = (nums: number[]): string => {
  const sorted = [...new Set(nums)].sort((x, y) => x - y);
  const out: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j += 1;
    out.push(j - i >= 2 ? `${sorted[i]}–${sorted[j]}` : j > i ? `${sorted[i]}, ${sorted[j]}` : String(sorted[i]));
    i = j + 1;
  }
  return out.join(', ');
};

/** "page 3", "the cover", "Maya’s character sheet", "the Docks place sheet". */
const oneTargetWords = (doc: ComicDoc, t: RenderTarget): string => {
  switch (t.kind) {
    case 'page': {
      const n = findPage(doc, t.id)?.n;
      return n ? `page ${n}` : 'a page';
    }
    case 'cover':
      return 'the cover';
    case 'sheet': {
      const name = doc.cast.find((c) => c.id === t.id)?.name;
      return name ? `${possessive(name)} character sheet` : 'a character sheet';
    }
    case 'place': {
      const name = doc.places.find((p) => p.id === t.id)?.name;
      return name ? `the ${keep(name)} place sheet` : 'a place sheet';
    }
    default:
      return 'a style option';
  }
};

/** "Pages 1–4 and the cover", "Maya’s character sheet", "Page 2, the cover and 3 character sheets" (names marked). */
const drawLabel = (doc: ComicDoc, targets: readonly RenderTarget[]): string => {
  const pages = targets.flatMap((t) => (t.kind === 'page' ? [findPage(doc, t.id)?.n ?? 0] : [])).filter((n) => n > 0);
  const sheets = targets.filter((t) => t.kind === 'sheet');
  const places = targets.filter((t) => t.kind === 'place');
  const parts: string[] = [];
  if (pages.length) parts.push(`${pages.length === 1 ? 'page' : 'pages'} ${ranges(pages)}`);
  if (targets.some((t) => t.kind === 'cover')) parts.push('the cover');
  if (sheets.length === 1) parts.push(oneTargetWords(doc, sheets[0]));
  else if (sheets.length > 1) parts.push(plural(sheets.length, 'character sheet'));
  if (places.length === 1) parts.push(oneTargetWords(doc, places[0]));
  else if (places.length > 1) parts.push(plural(places.length, 'place sheet'));
  return cap(andList(parts)) || 'Pictures';
};

/** What a group of drawings covers, in plain words. */
export const drawWords = (doc: ComicDoc, targets: readonly RenderTarget[]): string => bare(drawLabel(doc, targets));

const drawItems = (doc: ComicDoc, draws: readonly ReceiptDrawInput[]): ReceiptItem[] => {
  const seen = new Set<string>();
  const redraws: ReceiptItem[] = [];
  const fresh: RenderTarget[] = [];
  for (const d of draws) {
    // Style test drawings live in their own card; a target the doc no longer has is not listed.
    if (!d?.target || d.target.kind === 'style_option' || !getRender(doc, d.target)) continue;
    const key = renderTargetKey(d.target);
    if (seen.has(key)) continue;
    seen.add(key);
    if (d.prev) {
      redraws.push({
        id: `draw:${key}`,
        kind: 'drawing',
        target: TARGET_WORDS.drawing,
        label: `New version of ${oneTargetWords(doc, d.target)}`,
        undoable: false,
        draw: { targets: [d.target], prev: d.prev }
      });
    } else fresh.push(d.target);
  }
  const out: ReceiptItem[] = [];
  if (fresh.length) {
    out.push({ id: 'draw:new', kind: 'drawing', target: TARGET_WORDS.drawing, label: drawLabel(doc, fresh.slice(0, RECEIPT_LIMITS.drawTargets)), undoable: false, draw: { targets: fresh.slice(0, RECEIPT_LIMITS.drawTargets) } });
  }
  return [...out, ...redraws];
};

// ── Build ────────────────────────────────────────────────────────────────────

const mergeSteps = (steps: readonly ReceiptStep[] | undefined): ReceiptStep[] => {
  const out: ReceiptStep[] = [];
  for (const s of steps || []) {
    const label = clip(s?.label, RECEIPT_LIMITS.label);
    if (!label) continue;
    const last = out[out.length - 1];
    // Three cast edits in a row read as one "Updating the cast" step (a failure among them is kept).
    if (last && last.label === label) {
      last.ok = last.ok && s.ok !== false;
      continue;
    }
    out.push({ label, ok: s.ok !== false });
  }
  return out.slice(0, RECEIPT_LIMITS.steps);
};

/** The work receipt of one Director turn (undefined when it changed nothing and every step finished). */
export function buildReceipt(input: BuildReceiptInput): Receipt | undefined {
  const voice = input.voice ?? 'balanced';
  // The studio's words in this voice, the person's own words exactly as written; then the words pass over all of it.
  const say = (text: string): string => {
    const plain = inVoice(text, voice);
    return input.words ? input.words(plain) : plain;
  };
  const items: ReceiptItem[] = [];
  for (const group of groupCommits(input.commits)) {
    if (changedNothing(group)) continue;
    const before = group.entries[0].before;
    const after = group.entries[group.entries.length - 1].after;
    const undo = undoFor(group, input.doc, input.unsaved);
    items.push({
      id: group.key.slice(0, RECEIPT_LIMITS.id),
      kind: group.kind,
      target: say(targetFor(group, before, after)).slice(0, RECEIPT_LIMITS.target),
      label: say(labelFor(group, before, after)).slice(0, RECEIPT_LIMITS.label),
      undoable: !!undo,
      ...(undo ? undo : {})
    });
  }
  for (const item of drawItems(input.doc, input.draws || [])) items.push({ ...item, target: say(item.target), label: say(item.label).slice(0, RECEIPT_LIMITS.label) });
  const steps = mergeSteps(input.steps).map((s) => ({ ...s, label: say(s.label).slice(0, RECEIPT_LIMITS.label) }));
  const shown = items.slice(0, RECEIPT_LIMITS.items);
  // The receipt-wide cap: past it, the last items keep their words and lose their Undo.
  let bytes = 0;
  for (const item of shown) {
    if (!item.undoable || item.id === STRUCTURE_ITEM) continue;
    bytes += bytesOf(item.undo!) + bytesOf(item.check!);
    if (bytes > RECEIPT_LIMITS.receiptBytes) {
      item.undoable = false;
      delete item.undo;
      delete item.check;
    }
  }
  const more = items.length - shown.length;
  if (!shown.length && !steps.some((s) => !s.ok)) return undefined;
  return { items: shown, ...(steps.length ? { steps } : {}), ...(more > 0 ? { more } : {}) };
}

// ── Reading an item against the live doc ────────────────────────────────────

export type ReceiptEditState = 'live' | 'undone' | 'changed' | 'waiting' | 'fixed';
export type ReceiptDrawState = 'drawing' | 'failed' | 'drawn' | 'previous' | 'changed' | 'done' | 'partial' | 'gone';
export type ReceiptItemState = ReceiptEditState | ReceiptDrawState;

const isBusy = (status: string | undefined): boolean => status === 'queued' || status === 'rendering';

const drawState = (doc: ComicDoc, item: ReceiptItem): ReceiptDrawState => {
  const draw = item.draw!;
  const renders = draw.targets.map((t) => getRender(doc, t));
  const live = renders.filter((r): r is NonNullable<typeof r> => !!r);
  if (!live.length) return 'gone';
  if (live.some((r) => isBusy(r.status))) return 'drawing';
  if (draw.prev && draw.targets.length === 1) {
    const r = live[0];
    if (r.status === 'failed') return 'failed';
    if (r.asset?.path === draw.prev) return 'previous';
    // The picture in use is this turn's drawing only while the version right before it is the one the turn replaced:
    // a later redraw (or a switch to another version) means "Keep the previous version" would skip past newer work.
    if (r.history[0]?.path !== draw.prev) return 'changed';
    if (!isNoopOn(doc, [restoreOp(item)!])) return 'drawn';
    return 'done';
  }
  const failed = live.filter((r) => r.status === 'failed').length;
  if (failed === live.length) return 'failed';
  return failed ? 'partial' : 'done';
};

/** The state of one item in the doc as it is now (see the header). Pure. */
export function receiptItemState(doc: ComicDoc, item: ReceiptItem): ReceiptItemState {
  if (item.draw) return drawState(doc, item);
  if (!item.undoable || !item.undo?.length || !item.check?.length) return 'fixed';
  if (waitsOnDrawing(doc, item.undo) || waitsOnDrawing(doc, item.check)) return 'waiting';
  const holds = isNoopOn(doc, item.check);
  const back = isNoopOn(doc, item.undo);
  // Each way is proven by the round trip, so a press never reaches past the item (or lands on a newer edit).
  if (holds && !back) return roundTrips(doc, item.undo, item.check) ? 'live' : 'changed';
  if (back && !holds) return roundTrips(doc, item.check, item.undo) ? 'undone' : 'changed';
  return 'changed';
}

/** The free `render_use` that keeps a redraw's previous version (the same op the timeline's restore sends). */
export const restoreOp = (item: ReceiptItem, at = 0): DocOp | null =>
  item.draw?.prev && item.draw.targets.length === 1 ? { op: 'render_use', target: item.draw.targets[0], path: item.draw.prev, at } : null;

/**
 * The row's words (ReceiptRow): "Changed 4 things", plus "1 step couldn’t finish" when one failed; a receipt with no
 * change reads "One step couldn’t finish". Empty strings for the parts it has none of.
 */
export function receiptHeadline(r: Receipt): { changed: string; failed: string } {
  const n = receiptCount(r);
  const failed = failedSteps(r).length;
  return {
    changed: n ? `Changed ${plural(n, 'thing')}` : '',
    failed: failed ? (n ? `${plural(failed, 'step')} couldn’t finish` : failed === 1 ? 'One step couldn’t finish' : `${failed} steps couldn’t finish`) : ''
  };
}

/** The studio undo stack's label for pressing an item's Undo or Redo ("Undid: take back the cast change."; the stack's
 *  own Undo then reverses that press). */
export const receiptUndoLabel = (item: ReceiptItem, redo = false): string =>
  `${redo ? 'bring back' : 'take back'} the ${(item.target || 'last').replace(/^[A-Z](?![A-Z])/, (c) => c.toLowerCase())} change`;
