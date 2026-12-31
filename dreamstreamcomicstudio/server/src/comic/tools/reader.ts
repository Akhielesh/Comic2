// Director tool group "reader" (contract §12.1/§12.2, reader.md §7.5). Owner: P1-READER.
//
//   set_reader_options   how the published comic reads: page-turn style,
//                        paper texture, ambient colour, End-card credits, inside-cover dedication,
//                        whether the reader opens with Read to me ready (fn-readaloud)              → `reader`
//   set_chapter          mark (or clear) a chapter start on a page (scrubber marks, End-card list) → `page {chapterTitle}`
//   offer_table_read     offer the cast Table read (TR-1, owner decision 23): ONE chip that opens the Read tab's Table read
//                        sheet, where the person sees the cast, the length and the cost and approves it themselves. It
//                        never records or spends anything, and it is refused while an approval, an unapproved plan of
//                        work or a draft is open, before the story is settled, or when no voice key can record for this
//                        person. Young and simple creators get the chip in plain words ("Hear your story").
//
// Both are FREE (software settings: no spend, no gate, no redraw) and never change a page's spec hash.
// Phase gate: the comic has a page plan. Readers' settings and chapter marks are part of planning the
// book too ("make page 3 the start of chapter 2" while planning), and the director must never be left
// without a way to do what the user asked; before any plan there is nothing to set.
// Results are honest sentences that say exactly what changed (or that nothing needed to), so the
// director always has something visible to tell the user.

import { creatorTurnOf, readAloudOf, readerOf, readerShowsParts, DEFAULT_READER, DEFAULT_TURN, type ComicDoc, type NextStep, type Page, type ReaderSettings } from '../../../../shared/comic/doc.js';
import { tableReadOn } from '../../../../shared/comic/capabilities.js';
import { tableReadOffered, tableReadStatus } from '../../../../shared/comic/tableRead.js';
import type { DocOp } from '../../../../shared/comic/ops.js';
import { DOC_LIMITS } from '../../../../shared/comic/limits.js';
import { defineTool, toolArgError, type DirectorTool, type ToolGroup } from '../extensions.js';
import { sanitizeCtxFor, sanitizePatchOps } from '../jobs.js';
import { prefilterText } from '../safety/index.js';
import type { DirectorTurn } from '../tools.js';
import type { StudioContext } from '../types.js';
import { tableReadKeyOf } from '../tableRead/run.js';
import { voiceFor } from '../voice.js';
import { READER_TURN_STYLES, cleanReaderText, sanitizeReaderPatch } from '../sanitize/reader.js';

const FREE_NOTE = 'Free — done by the editor, no AI cost.';
const TURN_WORD: Record<ReaderSettings['turn'], string> = {
  flip: 'the page flip (each new page swings in from the spine)',
  paper: 'paper page turns (the page curls like a real book)',
  slide: 'slide page turns',
  fade: 'gentle crossfades between pages'
};

const sortedPages = (doc: ComicDoc): Page[] => [...doc.pages].sort((a, b) => a.n - b.n);
const quote = (t: string, max = 60) => `“${t.length > max ? `${t.slice(0, max - 1)}…` : t}”`;
const int = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(/^page\s*/i, '')) : Number.NaN;
  return Number.isFinite(n) ? Math.round(n) : undefined;
};
const bool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : v === 'true' ? true : v === 'false' ? false : undefined);

/** Pages as "1–6" or "1, 3, 5" for honest error messages. */
const pageList = (doc: ComicDoc): string => {
  const ns = sortedPages(doc).map((p) => p.n);
  if (!ns.length) return 'no pages yet';
  const contiguous = ns.every((n, i) => i === 0 || n === ns[i - 1] + 1);
  return contiguous && ns.length > 2 ? `pages ${ns[0]}–${ns[ns.length - 1]}` : `pages ${ns.join(', ')}`;
};

/** Chapter marks in page order. */
export const chaptersOf = (doc: ComicDoc): { n: number; title: string }[] =>
  sortedPages(doc)
    .filter((p) => typeof p.chapterTitle === 'string' && p.chapterTitle.trim())
    .map((p) => ({ n: p.n, title: p.chapterTitle!.trim() }));

/** One-line description of the reader settings that differ from the defaults (empty when default). */
export function describeReader(settings: ReaderSettings, kind?: ComicDoc['format']['kind']): string[] {
  const out: string[] = [];
  const turn = creatorTurnOf(settings);
  if (turn !== DEFAULT_TURN) out.push(`${turn} turns`);
  if (settings.paperTexture !== DEFAULT_READER.paperTexture) out.push(`paper texture ${settings.paperTexture ? 'on' : 'off'}`);
  if (settings.ambient !== DEFAULT_READER.ambient) out.push(`ambient colour ${settings.ambient ? 'on' : 'off'}`);
  if (settings.credits) out.push(`credits ${quote(settings.credits, 40)}`);
  if (settings.dedication) out.push(`dedication ${quote(settings.dedication, 40)}`);
  // Read to me: said only when the creator's choice differs from what the book's kind gives (storybooks on).
  if (typeof settings.readAloud === 'boolean' && settings.readAloud !== (kind === 'storybook')) out.push(`Read to me ${settings.readAloud ? 'ready when the reader opens' : 'off when the reader opens'}`);
  return out;
}

/** What a change did, in words ("readers now get slide page turns; paper texture is off"). */
function changeSentence(before: ReaderSettings, after: ReaderSettings, format: ComicDoc['format']): string[] {
  const parts: string[] = [];
  const aloud = (r: ReaderSettings) => readAloudOf({ reader: r, format });
  // The style readers get (an old comic's stored 'paper' is the flip until the creator picks it).
  if (creatorTurnOf(before) !== creatorTurnOf(after)) parts.push(`readers now get ${TURN_WORD[creatorTurnOf(after)]}`);
  if (before.paperTexture !== after.paperTexture) parts.push(`paper texture is ${after.paperTexture ? 'on' : 'off'}`);
  if (before.ambient !== after.ambient) parts.push(`the reading room ${after.ambient ? 'glows with each page’s colours' : 'stays plain dark'}`);
  if (before.credits !== after.credits) parts.push(after.credits ? `the End card credits read ${quote(after.credits, 80)}` : 'the End card credits line is cleared');
  if (before.dedication !== after.dedication) parts.push(after.dedication ? `the inside cover reads ${quote(after.dedication, 80)}` : 'the dedication is cleared');
  if (aloud(before) !== aloud(after)) {
    parts.push(aloud(after) ? 'the reader opens with Read to me ready (the device reads the book aloud when the reader taps Play)' : 'the reader no longer opens with Read to me (readers can still choose it)');
  }
  return parts;
}

/** Validate through the shared sanitizer + safety screen (the UI's path) and commit as a director edit. */
const commit = (ctx: StudioContext, ops: DocOp[], label: string): ComicDoc => {
  const clean = sanitizePatchOps(ctx.session.doc, ops, sanitizeCtxFor(ctx));
  return ctx.session.commit(clean, { origin: 'director', label });
};

function setReaderOptionsTool(ctx: StudioContext): DirectorTool {
  return defineTool(
    'set_reader_options',
    'free',
    'Choose how the published comic reads: page-turn style (flip, paper curl, slide, or fade), paper texture, ambient room colour from the pages, the End-card credits line, an inside-cover dedication, and whether the reader opens with Read to me ready (the reader’s own device reads the book aloud, free). Use when the user talks about the reading experience.',
    {
      type: 'object',
      properties: {
        turn: { type: 'string', enum: [...READER_TURN_STYLES], description: 'flip = the new page swings in from the spine (default), paper = realistic page curl the reader can drag, slide = pages slide over each other, fade = crossfade.' },
        paperTexture: { type: 'boolean', description: 'Subtle paper grain and page edges.' },
        ambient: { type: 'boolean', description: 'Tint the dark reading room with the colours of the current page.' },
        credits: { type: 'string', description: `End-card credits line (≤ ${DOC_LIMITS.readerTextChars} characters). An empty string clears it.` },
        dedication: { type: 'string', description: `Inside-cover dedication (≤ ${DOC_LIMITS.readerTextChars} characters). An empty string clears it.` },
        readAloud: { type: 'boolean', description: 'Open the reader with Read to me ready: the reader’s device reads the book aloud when they tap Play (free, on their device). Storybooks have it on unless the creator turns it off; any reader can always choose it.' }
      },
      additionalProperties: false
    },
    (args) => {
      const doc = ctx.session.doc;
      const askedGuided = args.guidedDefault !== undefined || args.guided_default !== undefined || args.guidedOverview !== undefined;
      const guidedNote = askedGuided ? ' Guided View has been removed. Readers can turn pages or scroll.' : '';
      const raw: Record<string, unknown> = {};
      if (args.turn !== undefined) {
        raw.turn = typeof args.turn === 'string' ? args.turn.trim().toLowerCase() : args.turn;
        // The creator asked for this style: it is their choice from now on (an old comic's default 'paper' was not).
        raw.turnChosen = true;
      }
      for (const key of ['paperTexture', 'ambient', 'readAloud'] as const) {
        if (args[key] !== undefined) raw[key] = bool(args[key]) ?? args[key];
      }
      for (const key of ['credits', 'dedication'] as const) {
        if (args[key] !== undefined) raw[key] = args[key];
      }
      if (!Object.keys(raw).length) {
        if (askedGuided) return guidedNote.trim();
        const now = describeReader(readerOf(doc), doc.format.kind);
        return `No reader setting was given, so nothing changed. Current reader: ${now.length ? now.join(', ') : 'the defaults (the page flip, paper texture on, ambient colour on)'}.`;
      }
      // Validation errors come back to the model as "Error: …" with what to fix.
      const patch = sanitizeReaderPatch(raw);
      // In a comic made with all its parts the last page and the End card say the same credits, and they live with the
      // book (set_book). A line given here becomes that line, or it would show nowhere once the book has its own.
      let bookNote = '';
      if (raw.credits !== undefined && readerShowsParts(doc)) {
        const line = typeof patch.credits === 'string' ? patch.credits.trim().slice(0, DOC_LIMITS.bookCreditChars).trim() : '';
        delete patch.credits;
        const now = doc.book?.credits;
        const same = line ? now?.length === 1 && now[0] === line : Array.isArray(now) && !now.length;
        if (!same) {
          commit(ctx, [{ op: 'book', patch: { credits: line ? [line] : [] } }], 'Credits');
          bookNote = ` The credits ${line ? `read ${quote(line, 80)}` : 'are gone'} on the last page and on the End card. ${FREE_NOTE}`;
        }
        if (!Object.keys(patch).length) return bookNote.trim() || 'The credits already say that, so nothing changed.';
      }
      const before = readerOf(doc);
      // Readers already get that style (the page flip on a comic that never chose one): nothing to store, so no undo
      // step and no "Done" for a change nobody would see.
      if (patch.turn !== undefined && patch.turn === creatorTurnOf(before)) {
        delete patch.turn;
        delete patch.turnChosen;
      }
      if (!Object.keys(patch).length) return bookNote.trim() || `Those reader settings were already in place — nothing changed.${guidedNote}`;
      // Read to me already where the creator wants it (a storybook asked to read aloud): nothing to store.
      if (patch.readAloud !== undefined && patch.readAloud === readAloudOf(doc) && typeof before.readAloud !== 'boolean') delete patch.readAloud;
      if (!Object.keys(patch).length) return bookNote.trim() || `Those reader settings were already in place — nothing changed.${guidedNote}`;
      const after = readerOf(commit(ctx, [{ op: 'reader', patch }], 'Reader settings'));
      const changed = changeSentence(before, after, doc.format);
      if (!changed.length) return bookNote.trim() || `Those reader settings were already in place — nothing changed.${guidedNote}`;
      return `Done — ${changed.join('; ')}. ${FREE_NOTE}${bookNote}${guidedNote} Readers can still pick their own turn style and layout in the reader.`;
    }
  );
}

function setChapterTool(ctx: StudioContext): DirectorTool {
  return defineTool(
    'set_chapter',
    'free',
    `Mark (or clear) a chapter start on a page. The title shows as a chapter mark on the reader's page scrubber and on the End card. title ≤ ${DOC_LIMITS.chapterTitleChars} characters; an empty title clears the mark.`,
    {
      type: 'object',
      properties: {
        page: { type: 'integer', minimum: 1, description: '1-based page number where the chapter starts.' },
        title: { type: 'string', description: 'Chapter title, e.g. "Chapter 2: The Lake". An empty string removes the mark.' }
      },
      required: ['page', 'title'],
      additionalProperties: false
    },
    (args) => {
      const doc = ctx.session.doc;
      const n = int(args.page ?? args.pageN ?? args.page_n);
      if (n === undefined) throw toolArgError(`page must be a page number (${pageList(doc)}).`);
      const page = sortedPages(doc).find((p) => p.n === n);
      if (!page) throw toolArgError(`There is no page ${n} — the comic has ${pageList(doc)}.`);
      const rawTitle = args.title;
      const clearing = rawTitle === null || rawTitle === undefined || (typeof rawTitle === 'string' && !cleanReaderText(rawTitle));
      if (!clearing && typeof rawTitle !== 'string') throw toolArgError('title must be text, or null to clear the chapter mark.');
      if (clearing) {
        if (!page.chapterTitle) return `Page ${n} has no chapter mark, so nothing changed.${chaptersOf(doc).length ? ` Chapters: ${chaptersOf(doc).map((c) => `p${c.n} ${quote(c.title, 40)}`).join(', ')}.` : ''}`;
        // Shallow-merge op: null is stored and every consumer treats it as unset (contract R4).
        ctx.session.commit([{ op: 'page', id: page.id, patch: { chapterTitle: null as unknown as undefined } }], { origin: 'director', label: `Clear chapter on page ${n}` });
        return `Removed the chapter mark from page ${n}. ${FREE_NOTE}`;
      }
      const title = cleanReaderText(rawTitle as string);
      if (title.length > DOC_LIMITS.chapterTitleChars) {
        throw toolArgError(`Chapter titles are at most ${DOC_LIMITS.chapterTitleChars} characters (that one has ${title.length}). Use a shorter title.`);
      }
      const rating = sanitizeCtxFor(ctx).rating;
      const screen = prefilterText(title, rating);
      if (screen.decision === 'block') throw toolArgError('That chapter title can’t be used in this comic. Suggest a different, gentler title.');
      if (screen.decision === 'ambiguous') throw toolArgError(`That chapter title may be too strong for a ${rating} comic. Suggest a softer title.`);
      if (page.chapterTitle === title) return `Page ${n} already starts the chapter ${quote(title)} — nothing changed.`;
      ctx.session.commit([{ op: 'page', id: page.id, patch: { chapterTitle: title } }], { origin: 'director', label: `Chapter on page ${n}` });
      const all = chaptersOf(ctx.session.doc);
      return `Done — page ${n} now starts the chapter ${quote(title)}; readers see it on the page scrubber${all.length > 1 ? ` (chapters: ${all.map((c) => `p${c.n} ${quote(c.title, 30)}`).join(', ')})` : ''}. ${FREE_NOTE}`;
    }
  );
}

/** The chip the Director offers (it opens the sheet; the person approves there). */
export const TABLE_READ_STEP: NextStep = { label: 'Hear a table read', client: { type: 'open_reader', tableRead: true } };
/** The same chip in plain words, for young and simple creators. */
export const TABLE_READ_STEP_PLAIN: NextStep = { label: 'Hear your story', client: { type: 'open_reader', tableRead: true } };

/** The chip for this person's voice. */
export const tableReadStepFor = (ctx: StudioContext): NextStep => {
  const voice = voiceFor(ctx, ctx.session.doc);
  return voice === 'young' || voice === 'simple' ? TABLE_READ_STEP_PLAIN : TABLE_READ_STEP;
};

/** Why the Director may not offer a Table read now, or null. */
export const tableReadOfferBlocked = (ctx: StudioContext): string | null => {
  const doc = ctx.session.doc;
  if (!tableReadOn(ctx.caps)) return 'The cast Table read isn’t available, so don’t offer it. Read to me (the device’s own voice, free) is always in the reader.';
  if (!tableReadOffered(doc)) return 'Not yet: a Table read comes once the story is settled (the page plan approved, or a page drawn). Don’t offer it now.';
  if (!tableReadKeyOf(ctx)) return 'No voice key can record a Table read for this person, so don’t offer it. Read to me (the device’s own voice, free) is always in the reader.';
  if (doc.gate?.status === 'open') return 'Not now: an approval is waiting for the person. Offer the Table read after it is answered.';
  if (doc.workPlan?.status === 'proposed') return 'Not now: the plan of work is waiting for Approve. Offer the Table read after it is answered.';
  if (doc.directorDraft?.status === 'planning' || doc.directorDraft?.status === 'review') return 'Not now: the draft is still being written or reviewed.';
  return null;
};

function offerTableReadTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return defineTool(
    'offer_table_read',
    'free',
    'Offer a Table read: a cast of AI voices (a narrator and one voice per character) performs the finished script so the person can hear how it plays. Use when the person asks to hear the story, the script, the dialogue or a read-through, or once a story is settled and hearing it would help. It only adds a chip that opens the Table read sheet (the cast, the length and the cost, and Approve): it never records or spends anything. Only the person starts a recording.',
    { type: 'object', properties: {}, additionalProperties: false },
    () => {
      const blocked = tableReadOfferBlocked(ctx);
      if (blocked) return blocked;
      const step = tableReadStepFor(ctx);
      if (!turn.nextSteps.some((s) => s.client?.type === 'open_reader' && s.client.tableRead) && turn.nextSteps.length < DOC_LIMITS.nextSteps) turn.nextSteps.push(step);
      const status = tableReadStatus(ctx.session.doc);
      const state = status.current.length && !status.changed.length && !status.missing.length
        ? 'Their table read is already recorded and up to date: the chip opens it to listen.'
        : status.current.length
          ? `${status.changed.length + status.missing.length} lines changed since the last table read: the sheet offers to record only those, with the cost.`
          : `It would be ${status.script.length} lines read by ${status.cast.length} voices.`;
      return `Offered: a "${step.label}" chip opens the Table read sheet, where the person sees the cast, the length and the cost and approves it themselves. ${state} Say so in one sentence; never say it is recording.`;
    }
  );
}

export const readerToolGroup: ToolGroup = {
  id: 'reader',
  priority: 70,
  when: (ctx: StudioContext) => ctx.session.doc.pages.length > 0,
  tools: (ctx: StudioContext, turn: DirectorTurn): DirectorTool[] => [setReaderOptionsTool(ctx), setChapterTool(ctx), ...(tableReadOfferBlocked(ctx) === null ? [offerTableReadTool(ctx, turn)] : [])],
  promptRules: () =>
    'READER (free): how the finished comic reads — page-turn style (flip / paper curl / slide / fade), paper texture, ambient colour, End-card credits, an inside-cover dedication and whether it opens with Read to me ready — is set with set_reader_options; chapter marks with set_chapter. Confirm every change in one visible sentence. TABLE READ: when the person wants to hear the story performed, offer_table_read adds the chip to the sheet; you never start a recording and never say one is running.',
  summaryLines: (doc: ComicDoc) => {
    const lines: string[] = [];
    const changed = describeReader(readerOf(doc), doc.format.kind);
    if (changed.length) lines.push(`Reader: ${changed.join(', ')}.`);
    const chapters = chaptersOf(doc);
    if (chapters.length) lines.push(`Chapters: ${chapters.map((c) => `p${c.n} ${quote(c.title, 30)}`).join(', ')}.`);
    return lines;
  },
  activity: {
    set_reader_options: 'Setting up the reader',
    set_chapter: 'Marking a chapter',
    offer_table_read: 'Offering a table read'
  }
};
