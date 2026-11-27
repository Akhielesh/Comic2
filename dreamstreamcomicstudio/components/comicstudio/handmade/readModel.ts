// The Read and Check steps' view model (pure, tested): the step rail, the Read button and its line, what each tile
// says while and after it is read, the cover's figures, the words left to check, the order strip with a reason for
// each join, the gaps, the speakers and the Confirm bar. Every price is worded through the studio's CostFormat (a
// governed person never sees a dollar), and the quote is the same function the server gates and charges with.

import type { HandmadeBook, HandmadePhoto, JoinWhy, ReadLine } from '../../../shared/comic/handmade/types';
import { currentFlat, orderedPhotos } from '../../../shared/comic/handmade/book';
import { quoteHandmadeRead, type HandmadeReadQuote } from '../../../shared/comic/handmade/readQuote';
import { isPicturePage, NARRATOR_ID, readIsCurrent, readKeyOf, storyPhotos } from '../../../shared/comic/handmade/reading';
import { buildSource, sourceHashOf, tagCount, tidyList, wordsToCheck, type SourceBook, type WordToCheck } from '../../../shared/comic/handmade/source';
import { blockedCopy, pagesWords, secondLookOffered } from '../../../shared/comic/handmade/copy';

export { blockedCopy, pagesWords, secondLookOffered };
import type { CostFormat } from '../conversation/cost';
import { amountInSentence } from '../../../services/costDisplay';

export type BenchStep = 'photos' | 'read' | 'check' | 'cast' | 'storyboard' | 'draw';

export interface StepView {
  id: BenchStep;
  label: string;
  /** The step can be opened (the one before it is done). */
  reachable: boolean;
}

/** A page of the storyboard has a drawing, or is drawing, or is waiting on its approval (the Draw step's work). */
const drawStarted = (pages: readonly { render: { status: string; asset?: { path?: string } } }[]): boolean =>
  pages.some((p) => !!p.render.asset?.path || p.render.status === 'queued' || p.render.status === 'rendering');

/** The step the bench opens on: where the book is (`pages`: the storyboard's, so a book being drawn opens on Draw). */
export const stepOfBook = (book: HandmadeBook | undefined, pages: readonly { render: { status: string; asset?: { path?: string } } }[] = []): BenchStep => {
  if (!book) return 'photos';
  if (book.pilot || drawStarted(pages)) return 'draw';
  if (book.status === 'reading' || book.status === 'interrupted') return 'read';
  if (book.status === 'planned') return 'storyboard';
  if (book.status === 'confirmed') return book.build ? 'storyboard' : 'cast';
  if (book.status === 'review') return 'check';
  return storyPhotos(book).some((p) => p.read?.status === 'ready') ? 'check' : 'photos';
};

/**
 * The rail: a step opens once the one before it is done (the words confirmed open Cast & look; the cast built, the
 * Storyboard; a storyboard with pages, Draw). `pages`: the comic's pages (Draw appears once the storyboard has them).
 */
export const stepsOf = (book: HandmadeBook | undefined, pages: readonly { panels: readonly unknown[] }[] = []): StepView[] => {
  const photos = (book?.photos.length ?? 0) > 0;
  const read = !!book && storyPhotos(book).some((p) => p.read?.status === 'ready');
  const confirmed = !!book?.text?.confirmedAt;
  const storyboard = confirmed && (!!book?.build || book?.status === 'planned');
  const steps: StepView[] = [
    { id: 'photos', label: 'Photos', reachable: true },
    { id: 'read', label: 'Read', reachable: photos },
    { id: 'check', label: 'Check', reachable: read },
    { id: 'cast', label: 'Cast & look', reachable: confirmed },
    { id: 'storyboard', label: 'Storyboard', reachable: storyboard }
  ];
  if (storyboard && pages.some((p) => p.panels.length > 0)) steps.push({ id: 'draw', label: 'Draw', reachable: true });
  return steps;
};

// ── Read ─────────────────────────────────────────────────────────────────────

export interface ReadBar {
  /** The button's words ("Read my book · ≈1% of your usage", "Read 8 photos · about $0.16"); null: nothing to read. */
  label: string | null;
  /** For screen readers (the price spoken). */
  spoken: string | null;
  disabled: boolean;
  /** "Waiting for 2 photos" while photos are still on their way. */
  waiting: string | null;
  quote: HandmadeReadQuote | null;
  /** A read is under way on the server. */
  running: boolean;
  /** It stopped part-way: "Pick up where it stopped". */
  resume: boolean;
}

/** The note under the Read button (privacy, in plain words). */
export const READ_NOTE = 'The photos are sent to our reading model to read the words.';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The Read step's bottom bar. `onTheirWay`: photos this device is still preparing or sending (or the server straightening). */
export const readBarOf = (book: HandmadeBook | undefined, opts: { byok: boolean; cost: CostFormat; onTheirWay: number; now?: number }): ReadBar => {
  const none: ReadBar = { label: null, spoken: null, disabled: true, waiting: null, quote: null, running: false, resume: false };
  if (!book || !book.photos.length) return none;
  const now = opts.now ?? Date.now();
  const running = book.status === 'reading' && (book.read?.leaseUntil ?? 0) > now;
  const quote = quoteHandmadeRead(book, { byok: opts.byok });
  const waitingCount = Math.max(opts.onTheirWay, quote.waiting.length);
  const resume = book.status === 'interrupted' || (book.status === 'reading' && !running);
  const photos = quote.pageIds.length + (quote.cover ? 1 : 0);
  if (running) return { ...none, quote, running: true, label: 'Reading…', spoken: 'Reading your book' };
  if (waitingCount > 0) {
    const waiting = `Waiting for ${plural(waitingCount, 'photo')}`;
    return { ...none, quote, waiting, label: waiting, spoken: waiting };
  }
  if (!photos && !quote.work.orderPages) return { ...none, quote };
  // "≈1% of your usage" (or "a little of your usage" while the share is unknown) for the allowance; "about $0.16" else.
  const usd = quote.estimate.usd;
  const price = opts.cost.governed ? amountInSentence(opts.cost.approx(usd)) : usd > 0 && usd < 0.01 ? 'under $0.01' : `about ${opts.cost.exact(usd)}`;
  const label = resume
    ? `Pick up where it stopped · ${opts.cost.governed ? price : opts.cost.approx(quote.estimate.usd)}`
    : !photos
      ? `Put the pages in order · ${price}`
      : opts.cost.governed
        ? `Read my book · ${price}`
        : `Read ${plural(photos, 'photo')} · ${price}`;
  return { label, spoken: `${resume ? 'Pick up where it stopped' : 'Read the book'}, ${opts.cost.spoken(quote.estimate.usd)}`, disabled: false, waiting: null, quote, running: false, resume };
};

/** One page's quote alone ("Read this page · ≈0.1%"), or the cover's ("Read the cover again · ≈0.1%"). */
export const pageReadLabel = (book: HandmadeBook, photoId: string, opts: { byok: boolean; cost: CostFormat }): { label: string; usd: number } => {
  const usd = quoteHandmadeRead(book, { byok: opts.byok, photoIds: [photoId] }).estimate.usd;
  const what = photoId === book.coverPhotoId ? 'Read the cover again' : 'Read this page';
  return { label: `${what} · ${opts.cost.governed ? amountInSentence(opts.cost.approx(usd)) : opts.cost.approx(usd)}`, usd };
};

/** The read running now reads this photo (its lease names it; an older lease: any photo whose reading is not current). */
export const readingNow = (book: HandmadeBook, photo: HandmadePhoto, now = Date.now()): boolean => {
  if (book.status !== 'reading' || (book.read?.leaseUntil ?? 0) <= now) return false;
  const ids = book.read?.photoIds;
  if (ids) return ids.includes(photo.id);
  return photo.id === book.coverPhotoId ? !book.cover || book.cover.photoId !== photo.id || book.cover.key !== readKeyOf(photo, book.cover.model) || !!book.cover.failed : !readIsCurrent(photo);
};

export type TileReadState = 'unread' | 'reading' | 'read' | 'picture' | 'failed' | 'changed';

export interface TileRead {
  state: TileReadState;
  /** The first words of the page as read (the tile types them in). */
  words?: string;
  /** A failed, changed or picture page, in words. */
  message?: string;
}

const FAILURE_WORDS: Record<string, string> = {
  blurry: "it's very blurry",
  dark: "it's too dark",
  error: 'the reading model did not answer'
};

/** A page with a picture and no writing (read, nothing to check). */
export const PICTURE_PAGE = 'A picture page, no words';

/** What a story photo says about its reading. `pageNumber` is its place in the story (1-based); `reading`: the read running now reads it. */
export const tileReadOf = (photo: HandmadePhoto, book: HandmadeBook, pageNumber: number, reading: boolean): TileRead => {
  if (reading) return { state: 'reading' };
  const r = photo.read;
  if (!r) return { state: 'unread' };
  if (r.key !== readKeyOf(photo, r.model)) return { state: 'changed', message: 'Corners changed. Read this page again?' };
  // An older reading said "no writing" as a failure: it is a picture page.
  if (isPicturePage(r) || (r.status === 'unreadable' && r.why === 'no_text')) return { state: 'picture', message: PICTURE_PAGE };
  if (r.status !== 'ready') {
    const why = FAILURE_WORDS[r.why ?? 'error'] ?? FAILURE_WORDS.error;
    return { state: 'failed', message: `I couldn't read page ${pageNumber}, ${why}. Retake it?` };
  }
  const words = r.lines
    .filter((l) => l.kind === 'text' || l.kind === 'the_end')
    .map((l) => l.text)
    .join(' ');
  return { state: 'read', words };
};

const COUNTED: { kinds: string[]; one: string; many: string }[] = [
  { kinds: ['person'], one: 'person', many: 'people' },
  { kinds: ['animal'], one: 'animal', many: 'animals' },
  { kinds: ['creature'], one: 'creature', many: 'creatures' },
  { kinds: ['robot'], one: 'robot', many: 'robots' },
  { kinds: ['toy'], one: 'toy', many: 'toys' },
  { kinds: ['vehicle'], one: 'vehicle', many: 'vehicles' }
];

/** "Found 2 people, a robot and 3 things" (null until the cover is read; the cover's own failure in words). */
export const coverFoundOf = (book: HandmadeBook | undefined): string | null => {
  const c = book?.cover;
  if (!c || c.photoId !== book?.coverPhotoId) return null;
  if (c.failed) return "I couldn't read the cover";
  const parts: string[] = [];
  for (const k of COUNTED) {
    const n = c.figures.filter((f) => k.kinds.includes(f.kind)).length;
    if (n) parts.push(plural(n, k.one, k.many));
  }
  // Figures of any other kind (an object drawn as a figure) are things, with the things found.
  const things = c.objects.length + c.figures.filter((f) => !COUNTED.some((k) => k.kinds.includes(f.kind))).length;
  if (things) parts.push(plural(things, 'thing'));
  if (!parts.length) return 'Found the cover';
  return `Found ${parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`}`;
};

// ── Check ────────────────────────────────────────────────────────────────────

export interface CheckLine {
  photoId: string;
  line: ReadLine;
  /** Spans of the line inside a quote, by quote id. */
  spans: SourceBook['lines'][string]['spans'];
  breakLine: boolean;
  title: boolean;
  theEnd: boolean;
}

export interface CheckPage {
  photo: HandmadePhoto;
  /** 1-based place in the story. */
  number: number;
  lines: CheckLine[];
  /** read: its lines; picture: read, no words; unread: not read yet (or its corners changed since); failed: could not be read. */
  state: 'read' | 'picture' | 'unread' | 'failed';
}

export interface OrderItem {
  key: string;
  photoId?: string;
  gapId?: string;
  gapState?: 'suspected' | 'dismissed' | 'continue';
  /** "Cover", "1", "2"… */
  label: string;
  /** Why it follows the one before it, in one line. */
  why?: string;
  isCover: boolean;
}

export interface CheckView {
  source: SourceBook;
  pages: CheckPage[];
  toCheck: WordToCheck[];
  counter: string;
  order: OrderItem[];
  gaps: { gapId: string; between: [number, number]; state: 'suspected' | 'dismissed' | 'continue' }[];
  names: { id: string; name: string }[];
  tags: number;
  tidy: ReturnType<typeof tidyList>;
  /** "These are the words" when every word is checked, else "Use the text as it is". */
  confirmLabel: string;
  confirmed: boolean;
  /** Words changed since the family confirmed them. */
  changedSinceConfirm: boolean;
  /** The text check stopped these story pages (0: the title) for these very words; `final` ones no second look can clear. */
  blocked: { pages: number[]; second: boolean; final: number[] } | null;
  /** The title the comic would carry comes from the cover (no line of the book is the title). */
  titleFromCover: boolean;
  hash: string;
}

const JOIN_WORDS = (why: JoinWhy, prev: number | null): string => {
  switch (why) {
    case 'sentence':
      return prev ? `continues the sentence from page ${prev}` : 'continues the sentence';
    case 'page_number':
      return 'its page number says so';
    case 'title':
      return 'starts with the title';
    case 'story':
      return prev ? `follows page ${prev} in the story` : 'starts the story';
    case 'blank_last':
      return 'a blank page goes last';
    case 'family':
      return 'where you put it';
    default:
      return 'in the order the photos were taken';
  }
};

export const checkViewOf = (book: HandmadeBook): CheckView => {
  const source = buildSource(book);
  const story = storyPhotos(book);
  const numberOf = new Map(story.map((p, i) => [p.id, i + 1]));
  const stateOf = (photo: HandmadePhoto): CheckPage['state'] => {
    const r = photo.read;
    if (!r || r.key !== readKeyOf(photo, r.model)) return 'unread';
    if (isPicturePage(r) || (r.status === 'unreadable' && r.why === 'no_text')) return 'picture';
    return r.status === 'ready' ? 'read' : 'failed';
  };
  const pages: CheckPage[] = story.map((photo, i) => ({
    photo,
    number: i + 1,
    state: stateOf(photo),
    lines: (photo.read?.status === 'ready' ? photo.read.lines : []).map((line) => {
      const m = source.lines[`${photo.id}:${line.id}`];
      return { photoId: photo.id, line, spans: m?.spans ?? [], breakLine: !!m?.breakLine, title: !!m?.title, theEnd: !!m?.theEnd };
    })
  }));
  const toCheck = wordsToCheck(book);
  const all = orderedPhotos(book);
  const order: OrderItem[] = [];
  let prevStory: HandmadePhoto | null = null;
  // The order the reasons were found for: a page whose page before it is another one now is where the family put it.
  const solved = book.solvedOrder;
  const solvedPrev = new Map((solved ?? []).map((id, i) => [id, i > 0 ? solved![i - 1] : null]));
  let prevSolved: string | null = null;
  for (const it of book.order) {
    if ('gapId' in it) {
      if (it.state === 'suspected') order.push({ key: `gap:${it.gapId}`, gapId: it.gapId, gapState: it.state, label: '?', isCover: false });
      continue;
    }
    const p = all.find((x) => x.id === it.photoId);
    if (!p) continue;
    const isCover = p.id === book.coverPhotoId;
    const n = numberOf.get(p.id);
    if (!isCover && n === undefined) continue; // a blank page or something else: not in the story
    let why: string | undefined;
    if (!isCover) {
      const stored = book.joins?.[p.id];
      const prevN = prevStory ? numberOf.get(prevStory.id) ?? null : null;
      let moved: boolean;
      if (solved) moved = solvedPrev.has(p.id) && solvedPrev.get(p.id) !== prevSolved;
      // An order found before the reasons kept their order: a sentence join is checked against the pages as they sit now.
      else moved = stored === 'sentence' && !(prevStory?.read?.endsMid && p.read?.startsMid);
      why = stored || moved ? JOIN_WORDS(moved ? 'family' : stored!, prevN) : undefined;
      if (solvedPrev.has(p.id)) prevSolved = p.id;
      prevStory = p;
    }
    order.push({ key: p.id, photoId: p.id, label: isCover ? 'Cover' : String(n), ...(why ? { why } : {}), isCover });
  }
  const gaps: CheckView['gaps'] = [];
  book.order.forEach((it, i) => {
    if (!('gapId' in it)) return;
    const before = [...book.order.slice(0, i)].reverse().find((x) => 'photoId' in x && numberOf.has(x.photoId)) as { photoId: string } | undefined;
    const after = book.order.slice(i + 1).find((x) => 'photoId' in x && numberOf.has(x.photoId)) as { photoId: string } | undefined;
    if (before && after) gaps.push({ gapId: it.gapId, between: [numberOf.get(before.photoId)!, numberOf.get(after.photoId)!], state: it.state });
  });
  const hash = sourceHashOf(source);
  const confirmed = !!book.text?.confirmedAt;
  const check = book.check && book.check.hash === hash ? { pages: book.check.blockedPages, second: !!book.check.second, final: book.check.finalPages ?? [] } : null;
  return {
    source,
    pages,
    toCheck,
    counter: toCheck.length ? `${plural(toCheck.length, 'word')} to check` : 'Every word is checked',
    order,
    gaps,
    names: book.names ?? [],
    tags: tagCount(book),
    tidy: tidyList(book),
    confirmLabel: toCheck.length ? 'Use the text as it is' : 'These are the words',
    confirmed,
    changedSinceConfirm: confirmed && !!book.text?.hash && book.text.hash !== hash,
    blocked: check,
    titleFromCover: !source.title && !!book.cover?.title?.text,
    hash
  };
};

/** Who a speaker id names ("Pip", "the storyteller"). */
export const speakerName = (id: string | undefined, names: { id: string; name: string }[], narratorId?: string): string | null => {
  if (!id) return null;
  if (id === NARRATOR_ID) return narratorId ? names.find((n) => n.id === narratorId)?.name ?? 'the storyteller' : 'the storyteller';
  return names.find((n) => n.id === id)?.name ?? null;
};

/** The story order after moving one item (a page or a gap) by one place, or to an index; null when nothing moves. */
export const orderMovedTo = (book: HandmadeBook, key: string, to: number): string[] | null => {
  const keys = book.order.map((it) => ('photoId' in it ? it.photoId : `gap:${it.gapId}`));
  const from = keys.indexOf(key);
  // The cover stays first.
  const lo = book.coverPhotoId && keys[0] === book.coverPhotoId ? 1 : 0;
  const target = Math.max(lo, Math.min(keys.length - 1, to));
  if (from < 0 || from < lo || from === target) return null;
  const next = keys.slice();
  next.splice(from, 1);
  next.splice(target, 0, key);
  return next;
};

/** Where a word sits on its line's box, for a zoomed strip of just that word (a share of the line by its letters). */
export const wordBoxOf = (line: ReadLine, start: number, end: number): [number, number, number, number] => {
  const len = Math.max(1, line.text.length);
  const [x, y, w, h] = line.box;
  const a = Math.max(0, (start - 1) / len);
  const b = Math.min(1, (end + 1) / len);
  return [Math.round(x + w * a), y, Math.max(1, Math.round(w * (b - a))), h];
};

/** A photo's flat (the page as it reads), for the strips and the pane. */
export const pageImageOf = (photo: HandmadePhoto) => currentFlat(photo);
