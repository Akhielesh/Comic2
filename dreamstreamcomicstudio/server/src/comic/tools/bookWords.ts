// Director tool group "book" (docs/features/comic-studio-v4.md § A book with all its parts):
//
//   set_book          FREE  the parts of the book: page numbers, the maker's name, The End and its credits, the back
//                           cover, the title page, Meet the cast, no cover
//   set_cover_words   FREE  the words on the cover, a name and a date among them, lettered over the picture and never
//                           painted into it
//
// Its BOOK PARTS line and rule are there on every turn, with or without a seat for the two tools (extensions.ts
// `always`): the Director looks after the whole book, not only its pages, and the line tells it what is still missing in
// plain words and when to say so. Both tools commit through the patch sanitizer, the same validator the studio uses.

import { BOOK_NAME_MAX, bookName, bookOf, storedBookOf, type BookAutoPart, type BookSettings, type ComicDoc } from '../../../../shared/comic/doc.js';
import { authorPatch, bookHasCover, closingWords, coverStatus, versionList } from '../../../../shared/comic/book.js';
import { bookPageCount, bookPartsLine } from '../../../../shared/comic/bookWords.js';
import { numberable, pageNumbersShown } from '../../../../shared/comic/composition/designs.js';
import { DOC_LIMITS } from '../../../../shared/comic/limits.js';
import type { BookPatch, DocOp } from '../../../../shared/comic/ops.js';
import { youngCreatorOf } from '../../../../shared/comic/capabilities.js';
import { youngPersonIn } from '../../../../shared/comic/voiceDoc.js';
import { RELEASE_LIMITS, cleanLine } from '../../../../shared/comic/release/card.js';
import { COPY_PROBLEM_WORDS, copyCheck, copyFactsOf, type CopyProblem } from '../../../../shared/comic/release/copyCheck.js';
import { isSetDoc } from '../../../../shared/comic/release/set.js';
import { defineTool, toolArgError, type DirectorTool, type ToolGroup } from '../extensions.js';
import { sanitizeCtxFor, sanitizePatchOps } from '../jobs.js';
import type { DirectorTurn } from '../tools.js';
import type { StudioContext } from '../types.js';
import { commitGuarded } from './lettering.js';

// ── What the book has, and what it still lacks ───────────────────────────────

/** Below this a comic has no closing pages of its own (doc.ts bookOf), so none is missing. */
const wantsClosing = (doc: ComicDoc): boolean => numberable(doc) && bookPageCount(doc) >= 4;

/** A part the person switched off in a new comic is their choice: it left the automatic list. */
const theirChoice = (doc: ComicDoc, part: BookAutoPart): boolean => {
  const auto = storedBookOf(doc).auto;
  return auto !== undefined && !auto.includes(part);
};

export interface BookPartsStatus {
  /** "cover not drawn; “The End” and credits on; back cover on; page numbers on; no maker's name yet" */
  words: string;
  /** What is still missing and nobody has turned down, in the words an offer can use. */
  missing: string[];
}

/** The parts of the book as the Director reads them. The maker's name itself stays out: that it is there is enough. */
export function bookPartsStatus(doc: ComicDoc): BookPartsStatus {
  const book = bookOf(doc);
  const words: string[] = [];
  const missing: string[] = [];
  if (!bookHasCover(doc)) words.push('no cover (their choice)');
  else {
    const status = coverStatus(doc);
    const drawn = !!doc.cover.render.asset?.path;
    words.push(status === 'queued' || status === 'rendering' ? 'cover being drawn' : !drawn ? 'cover not drawn' : status === 'stale' ? 'cover drawn, out of date' : 'cover drawn');
    if (!drawn && status !== 'queued' && status !== 'rendering' && !doc.handmade) missing.push('a cover');
  }
  if (book.titlePage) words.push('title page on');
  const closing = closingWords(doc);
  words.push(`“${closing}” and credits ${book.endPage ? 'on' : theirChoice(doc, 'endPage') ? 'off (their choice)' : 'off'}`);
  if (!book.endPage && wantsClosing(doc) && !theirChoice(doc, 'endPage')) missing.push('“The End” with credits');
  words.push(`back cover ${book.backCover === 'auto' ? 'on' : theirChoice(doc, 'backCover') ? 'off (their choice)' : 'off'}`);
  if (book.backCover !== 'auto' && wantsClosing(doc) && !theirChoice(doc, 'backCover')) missing.push('a back cover');
  if (numberable(doc)) {
    const chosenOff = book.pageNumbers === false;
    words.push(`page numbers ${pageNumbersShown(doc) ? 'on' : chosenOff ? 'off (their choice)' : 'off'}`);
    if (!pageNumbersShown(doc) && !chosenOff) missing.push('page numbers');
  }
  if (bookName(book.author)) words.push("maker's name on it");
  else {
    words.push("no maker's name yet");
    if (!doc.handmade) missing.push("the maker's name in the credits");
  }
  return { words: words.join('; '), missing };
}

/**
 * Whether this is the turn to bring the missing parts up: one page left to draw, or every page just drawn. Only the
 * person's first message since the newest page was first drawn counts, so it is said once, in any language, with nothing
 * stored; a page drawn again later does not bring it back.
 */
export function bookMoment(doc: ComicDoc): 'last_page' | 'ending' | null {
  if (doc.handmade || doc.pages.length < 2) return null;
  const drawn = doc.pages.filter((p) => !!p.render.asset?.path);
  const left = doc.pages.length - drawn.length;
  if (left > 1 || !drawn.length) return null;
  const since = Math.max(...drawn.map((p) => versionList(doc, { kind: 'page', id: p.id })[0]?.version.at ?? 0));
  const asks = doc.conversation.filter((m) => m.role === 'user' && m.at > since).length;
  return asks > 1 ? null : left === 1 ? 'last_page' : 'ending';
}

export function bookPartsSummary(doc: ComicDoc): string {
  const { words, missing } = bookPartsStatus(doc);
  const moment = bookMoment(doc);
  const tell =
    moment === 'ending'
      ? ` Every page is drawn: lead with how the book ends${missing.length ? `, then offer once ${missing.join(', ')}` : ''}.`
      : moment === 'last_page' && missing.length
        ? ` One page is left to draw: offer once ${missing.join(', ')}.`
        : '';
  return `BOOK PARTS: ${words}.${tell}`;
}

// ── Tools ────────────────────────────────────────────────────────────────────

const youngFor = (ctx: StudioContext): boolean => youngPersonIn(youngCreatorOf(ctx.caps), ctx.session.doc);

// ── A name nobody gave is never printed ──────────────────────────────────────

const plainWord = (w: string): string => w.normalize('NFKC').toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
const wordsOf = (v: string): string[] => v.split(/[\s·|/,\-‐–—]+/u).map(plainWord).filter(Boolean);
/** Writing without spaces between words: a name there is found inside a run of letters. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/** Scripts that write "to" and "and" onto the front of a name ("לדנה"). */
const JOINS = /[\p{Script=Hebrew}\p{Script=Arabic}]/u;
const personWrote = (doc: ComicDoc, turn: DirectorTurn): string =>
  [turn.userText ?? '', ...doc.conversation.filter((m) => m.role === 'user').map((m) => m.text ?? '')].join('\n').normalize('NFKC').toLowerCase();

/**
 * The words of `text` that nobody gave: not in anything the person wrote here, and not in the maker's name already on
 * the book. A name is said as a whole word ("Theo" is not in "theory"); in a language that bends its names an ending may
 * follow ("Minan").
 */
function madeUp(doc: ComicDoc, turn: DirectorTurn, text: string, alsoFine: readonly string[] = []): string[] {
  const wrote = personWrote(doc, turn);
  const said = new Set([...wordsOf(wrote), ...wordsOf(wrote.replace(/['’]s(?!\p{L})/gu, '')), ...wordsOf(bookName(storedBookOf(doc).author) ?? ''), ...alsoFine]);
  const bends = !/^en\b/i.test(doc.format.language || 'en');
  const given = (w: string): boolean =>
    said.has(w) || (UNSPACED.test(w) && wrote.includes(w)) || (bends && w.length > 2 && [...said].some((s) => (s.startsWith(w) && s.length <= w.length + 3) || (JOINS.test(w) && s.endsWith(w) && s.length <= w.length + 2)));
  return wordsOf(text).filter((w) => !given(w));
}

/** The small words of a cover line ("A comic by …"): they name nobody. */
const LINE_WORDS = ['a', 'an', 'the', 'of', 'by', 'and', 'for', 'comic', 'story', 'book', 'written', 'drawn', 'words', 'art'];

/**
 * The date words a cover line may use: today's date, the one date the studio can know by itself, and any month the
 * person wrote, in its other spellings ("3/2027" may print as "March 2027"). In English and the comic's language.
 */
function dateWords(doc: ComicDoc, turn: DirectorTurn, now = new Date()): string[] {
  const wrote = new Set(wordsOf(personWrote(doc, turn)).flatMap((w) => [w, ...w.split(/[.-]/)]).map((w) => w.replace(/^0/, '')));
  const out = new Set<string>([String(now.getUTCDate()), String(now.getUTCFullYear())]);
  for (let m = 0; m < 12; m += 1) {
    const names = new Set<string>([String(m + 1), String(m + 1).padStart(2, '0')]);
    for (const lang of ['en', doc.format.language || 'en'])
      for (const month of ['long', 'short'] as const) {
        try {
          for (const w of wordsOf(new Intl.DateTimeFormat(lang, { day: 'numeric', month, timeZone: 'UTC' }).format(new Date(Date.UTC(2024, m, 1))))) if (!/^\d+$/.test(w)) names.add(w);
        } catch {
          /* a language this server has no dates for: the English words stay */
        }
      }
    if (m === now.getUTCMonth() || [...names].some((n) => wrote.has(n))) for (const n of names) out.add(n);
  }
  return [...out];
}

/** Who a credit line names: what follows its colon or its "by". Null for a line that names nobody that way. */
const CREDITED = /(?::|(?<!\p{L})(?:by|von|par|por|di|door|av)(?!\p{L}))\s*(.+)$/iu;

function setBookTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  const young = youngFor(ctx);
  return defineTool(
    'set_book',
    'free',
    'Set up the parts of the book: page numbers, the maker’s name, “The End” or “To be continued” with credits, a back cover, a title page, a “Meet the cast” page, or no cover at all. Laid out by software ($0) in the book and its files; in a comic made with all its parts the title page and the back cover show in the reader too. Pass only what changes, the rest goes on following the book.',
    {
      type: 'object',
      properties: {
        pageNumbers: { type: 'boolean', description: 'A number in the corner of every page.' },
        author: {
          type: 'string',
          description: `The maker’s name as it prints in the credits and on the title page (≤ ${BOOK_NAME_MAX} characters): exactly as the person gave it here, never guessed.${young ? ' A first name or a pen name only.' : ''} "" takes it off.`
        },
        endPage: { type: 'boolean', description: 'The last page with the credits.' },
        closing: { type: 'string', enum: ['the_end', 'to_be_continued'], description: 'What the last page says.' },
        credits: { type: 'array', items: { type: 'string' }, description: `The person’s own credit lines (≤ ${DOC_LIMITS.bookCredits}). Leave out to keep the automatic ones (the name, the cast, the month); [] prints none.` },
        backCover: { type: 'string', enum: ['none', 'auto'] },
        blurb: { type: 'string', description: `Back-cover words (≤ ${DOC_LIMITS.bookBlurbChars} characters; default: the logline).` },
        titlePage: { type: 'boolean' },
        castPage: { type: 'boolean', description: '“Meet the cast” after the title page (shows only characters already drawn).' },
        noCover: { type: 'boolean', description: 'true: the book starts at page 1 and no cover is drawn. false: it has one again.' }
      },
      additionalProperties: false
    },
    (args) => {
      const doc = ctx.session.doc;
      const patch: BookPatch = {};
      if (typeof args.titlePage === 'boolean') patch.titlePage = args.titlePage;
      if (typeof args.castPage === 'boolean') patch.castPage = args.castPage;
      if (typeof args.endPage === 'boolean') patch.endPage = args.endPage;
      if (args.backCover === 'none' || args.backCover === 'auto') patch.backCover = args.backCover;
      if (typeof args.blurb === 'string') patch.blurb = args.blurb.slice(0, DOC_LIMITS.bookBlurbChars);
      if (Array.isArray(args.credits)) {
        patch.credits = args.credits
          .filter((c): c is string => typeof c === 'string' && !!c.trim())
          .slice(0, DOC_LIMITS.bookCredits)
          .map((c) => c.slice(0, DOC_LIMITS.bookCreditChars));
        const known = [...LINE_WORDS, 'me', 'us', 'my', 'with', 'software', ...dateWords(doc, turn), ...wordsOf([doc.brief?.title ?? '', doc.cover?.title ?? '', ...doc.cast.map((c) => c.name), 'DreamStream Comic Studio AI'].join(' '))];
        const guessed = patch.credits.find((c) => madeUp(doc, turn, c.match(CREDITED)?.[1] ?? '', known).length > 0);
        if (guessed) throw toolArgError(`Nobody gave the name in “${guessed}” here. Ask who to credit, then pass it exactly as they write it.`);
      }
      if (args.closing === 'the_end' || args.closing === 'to_be_continued') patch.closing = args.closing === 'to_be_continued' ? args.closing : null;
      if (typeof args.noCover === 'boolean') patch.cover = args.noCover ? 'none' : null;
      if (typeof args.pageNumbers === 'boolean') {
        if (args.pageNumbers && !numberable(doc)) throw toolArgError('This kind of comic has no page numbers (a webtoon, a strip or a handmade book). Say so in a few words.');
        patch.pageNumbers = args.pageNumbers;
      }
      if (typeof args.author === 'string') {
        const name = bookName(args.author);
        if (name && madeUp(doc, turn, name).length) throw toolArgError('Nobody gave that name here. Ask which name to print, then pass it exactly as they write it.');
        const after: Pick<ComicDoc, 'book' | 'reader'> = patch.credits ? { ...doc, book: { ...storedBookOf(doc), credits: patch.credits } } : doc;
        Object.assign(patch, authorPatch(after, name ?? null));
      }
      if (!Object.keys(patch).length) throw toolArgError('Pass at least one of pageNumbers, author, endPage, closing, credits, backCover, blurb, titlePage, castPage, noCover.');
      const g = commitGuarded(ctx, turn, sanitizePatchOps(doc, [{ op: 'book', patch: patch as Partial<BookSettings> }], sanitizeCtxFor(ctx)), 'Change book pages');
      if (!g.allowed.length) return g.note || 'Nothing changed.';
      const book = bookOf(g.after);
      const notes: string[] = [];
      if (patch.author) {
        notes.push(book.endPage || book.titlePage ? `The name prints ${[book.titlePage ? 'on the title page' : '', book.endPage ? 'in the credits' : ''].filter(Boolean).join(' and ')}.` : 'The name prints once “The End” or the title page is on.');
        if (young) notes.push('A shared link does not show the name: say so.');
      } else if (patch.author === null) notes.push('The name is off the book.');
      if (young && patch.credits?.length && !patch.author) notes.push('Credit lines show on a shared link: keep the person’s name out of them and pass it as author, which stays off the link.');
      return [`In the book now: ${bookPartsLine(g.after)}`, ...notes, 'All free, made by software.', g.note].filter(Boolean).join(' ');
    }
  );
}

function setCoverWordsTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return defineTool(
    'set_cover_words',
    'free',
    'Change the words on the cover: the title, the tagline, the small line above the title (“Book one”), the badge (“No. 2”), and one line for a name and a date (“Mina Vale · March 2027”). The last three are lettered over the picture at once, on any cover. Never draws and never spends; a name, a date or an issue number goes here, never into the picture.',
    {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'The title as the cover prints it.' },
        tagline: { type: 'string', description: 'A short line under the title; "" removes it.' },
        line_above: { type: 'string', description: `The line above the title (≤ ${RELEASE_LIMITS.kickerChars} characters); "" removes it.` },
        badge: { type: 'string', description: `The badge (≤ ${RELEASE_LIMITS.badgeChars} characters); "" removes it.` },
        name_and_date: { type: 'string', description: `The maker’s name, a date, or both (≤ ${BOOK_NAME_MAX} characters), as the person gave them; "" removes it.` }
      },
      additionalProperties: false
    },
    (args) => {
      const doc = ctx.session.doc;
      if (doc.handmade) return 'A handmade book keeps its cover exactly as it was drawn, so no words go on it. Say so kindly; nothing changed.';
      if (!bookHasCover(doc)) return 'This book has no cover (their choice), so there is nothing to letter. If they want one again, set_book {noCover:false} brings it back.';
      const kids = youngFor(ctx) || doc.brief?.audience === 'kids';
      const facts = copyFactsOf(doc, { kids });
      const check = (text: string, what: string, max: number, only?: readonly CopyProblem[]): string => {
        if (Array.from(text).length > max) throw toolArgError(`${what} is at most ${max} characters.`);
        const problems = copyCheck(text, facts, { max, needName: false }).problems.filter((p) => !only || only.includes(p));
        if (problems.length) throw toolArgError(`${what}: ${problems.map((p) => COPY_PROBLEM_WORDS[p]).join(' ')}`);
        return text;
      };
      const words: Record<string, unknown> = {};
      const said: string[] = [];
      const put = (key: string, value: unknown, shown: string | undefined, name: string) => {
        words[key] = value;
        said.push(shown ? `${name} “${shown}”` : `no ${name}`);
      };
      if (typeof args.title === 'string') {
        const title = cleanLine(args.title, 200);
        if (!title) throw toolArgError('A cover needs its title: pass the words.');
        put('title', title, title, 'title');
      }
      if (typeof args.tagline === 'string') put('tagline', cleanLine(args.tagline, 200), cleanLine(args.tagline, 200), 'tagline');
      if (typeof args.line_above === 'string') {
        const line = cleanLine(args.line_above, 200);
        put('kicker', line ? check(line, 'The line above the title', RELEASE_LIMITS.kickerChars) : null, line, 'line above the title');
      }
      if (typeof args.badge === 'string') {
        const badge = cleanLine(args.badge, 200);
        put('badge', badge ? { kind: 'text', text: check(badge, 'The badge', RELEASE_LIMITS.badgeChars) } : null, badge, 'badge');
      }
      if (typeof args.name_and_date === 'string') {
        const line = cleanLine(args.name_and_date, 200);
        const checked = line ? check(line, 'The name and date', BOOK_NAME_MAX, kids ? ['link', 'price', 'handle'] : ['link', 'price']) : null;
        const guessed = madeUp(doc, turn, line.replace(/(\d)(?:st|nd|rd|th)(?!\p{L})/giu, '$1'), [...LINE_WORDS, ...dateWords(doc, turn)]);
        if (guessed.length) throw toolArgError(`Nobody gave “${guessed.join(' ')}” here. Ask which name or date to print, then pass it exactly as they write it (today's date is fine when they ask for the date).`);
        put('byline', checked, line, 'name and date');
      }
      if (!said.length) throw toolArgError('Pass at least one of title, tagline, line_above, badge, name_and_date.');
      const ops = sanitizePatchOps(doc, [{ op: 'cover', patch: words } as DocOp], sanitizeCtxFor(ctx));
      const g = commitGuarded(ctx, turn, ops, 'Cover words');
      if (!g.allowed.length) return g.note || 'Nothing changed.';
      const cover = g.after.cover;
      const drawn = !!cover.render.asset?.path;
      const painted = drawn && (cover.lettering ?? 'in_art') !== 'overlay' && ('title' in words || 'tagline' in words);
      return [
        `On the cover now: ${said.join(', ')}. Free, no drawing.`,
        !drawn ? 'It shows once the cover is drawn.' : '',
        painted ? 'The title and tagline are painted into this cover, so those new words show the next time it is drawn (paid): offer that only if they ask.' : '',
        words.byline && youngFor(ctx) ? 'A shared link does not show the name: say so.' : '',
        g.note
      ]
        .filter(Boolean)
        .join(' ');
    }
  );
}

// ── The group ────────────────────────────────────────────────────────────────

export const bookToolGroup: ToolGroup = {
  id: 'book',
  priority: 44,
  // Its line and rule stay without a seat, so unless the words name it, it is seated last (tools.ts seatRank).
  always: true,
  when: (ctx) => !isSetDoc(ctx.session.doc),
  tools: (ctx, turn) => [setBookTool(ctx, turn), setCoverWordsTool(ctx, turn)],
  promptRules: (doc, ctx) => {
    // A handmade book is the child's own: its parts are theirs to bring up.
    if (doc.handmade) return '';
    return [
      'BOOK PARTS: a finished book has more than pages: a cover, “The End” with credits, a back cover, page numbers and its maker’s name. Look after them without being asked. All are free but drawing the cover (set_book for the parts, set_cover_words for the words on the cover; a name, a date or an issue number is lettered there, never painted into the picture).',
      'The first offer’s card shows the parts, so do not list them in that reply. When the BOOK PARTS line below says one page is left, or that every page is drawn, say in one short sentence what is still missing and offer it, once; then drop it. When every page is drawn, start with the ending, never with one more page. What is their choice stays so: never bring it up again.',
      ctx && youngFor(ctx) ? 'For the name, ask for a first name or a pen name, and say that a shared link does not show it.' : ''
    ]
      .filter(Boolean)
      .join(' ');
  },
  summaryLines: (doc) => [bookPartsSummary(doc)],
  activity: { set_book: 'Setting up the book', set_cover_words: 'Writing the cover words' }
};
