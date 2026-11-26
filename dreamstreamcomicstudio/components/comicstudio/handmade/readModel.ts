// The Read and Check steps' view model (pure, tested): the step rail, the Read button and its line, what each tile
// says while and after it is read, the cover's figures, the words left to check, the order strip with a reason for
// each join, the gaps, the speakers and the Confirm bar. Every price is worded through the studio's CostFormat (a
// governed person never sees a dollar), and the quote is the same function the server gates and charges with.

import type { HandmadeBook, HandmadePhoto, JoinWhy, ReadLine } from '../../../shared/comic/handmade/types';
import { currentFlat, orderedPhotos } from '../../../shared/comic/handmade/book';
import { quoteHandmadeRead, type HandmadeReadQuote } from '../../../shared/comic/handmade/readQuote';
import { NARRATOR_ID, readKeyOf, storyPhotos } from '../../../shared/comic/handmade/reading';
import { buildSource, sourceHashOf, tagCount, tidyList, wordsToCheck, type SourceBook, type WordToCheck } from '../../../shared/comic/handmade/source';
import type { CostFormat } from '../conversation/cost';
import { amountInSentence } from '../../../services/costDisplay';

export type BenchStep = 'photos' | 'read' | 'check';

export interface StepView {
  id: BenchStep;
  label: string;
  /** The step can be opened (the one before it is done). */
  reachable: boolean;
}

/** The step the bench opens on: where the book is. */
export const stepOfBook = (book: HandmadeBook | undefined): BenchStep => {
  if (!book) return 'photos';
  if (book.status === 'reading' || book.status === 'interrupted') return 'read';
  if (book.status === 'review' || book.status === 'confirmed' || book.status === 'planned') return 'check';
  return storyPhotos(book).some((p) => p.read?.status === 'ready') ? 'check' : 'photos';
};

export const stepsOf = (book: HandmadeBook | undefined): StepView[] => {
  const photos = (book?.photos.length ?? 0) > 0;
  const read = !!book && storyPhotos(book).some((p) => p.read?.status === 'ready');
  return [
    { id: 'photos', label: 'Photos', reachable: true },
    { id: 'read', label: 'Read', reachable: photos },
    { id: 'check', label: 'Check', reachable: read }
  ];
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

/** One page's quote alone ("Read this page · ≈0.1%"). */
export const pageReadLabel = (book: HandmadeBook, photoId: string, opts: { byok: boolean; cost: CostFormat }): { label: string; usd: number } => {
  const usd = quoteHandmadeRead(book, { byok: opts.byok, photoIds: [photoId] }).estimate.usd;
  return { label: `Read this page · ${opts.cost.governed ? amountInSentence(opts.cost.approx(usd)) : opts.cost.approx(usd)}`, usd };
};

export type TileReadState = 'unread' | 'reading' | 'read' | 'failed' | 'changed';

export interface TileRead {
  state: TileReadState;
  /** The first words of the page as read (the tile types them in). */
  words?: string;
  /** A failed or changed page, in words. */
  message?: string;
}

const FAILURE_WORDS: Record<string, string> = {
  blurry: "it's very blurry",
  dark: "it's too dark",
  no_text: "I can't find any writing on it",
  error: 'the reading model did not answer'
};

/** What a story photo says about its reading. `pageNumber` is its place in the story (1-based). */
export const tileReadOf = (photo: HandmadePhoto, book: HandmadeBook, pageNumber: number, running: boolean): TileRead => {
  const r = photo.read;
  if (!r) return { state: running ? 'reading' : 'unread' };
  if (r.key !== readKeyOf(photo, r.model)) return { state: running ? 'reading' : 'changed', message: 'Corners changed. Read this page again?' };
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

/** "Found 2 people and 3 things" (null until the cover is read). */
export const coverFoundOf = (book: HandmadeBook | undefined): string | null => {
  const c = book?.cover;
  if (!c || c.photoId !== book?.coverPhotoId) return null;
  const people = c.figures.filter((f) => f.kind === 'person').length;
  const others = c.figures.length - people;
  const things = c.objects.length;
  const parts = [people ? plural(people, 'person', 'people') : '', others ? plural(others, 'animal or creature', 'animals or creatures') : '', things ? plural(things, 'thing') : ''].filter(Boolean);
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
  failed: boolean;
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
  /** The text check stopped these story pages (for these very words). */
  blocked: { pages: number[]; second: boolean } | null;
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
  const pages: CheckPage[] = story.map((photo, i) => ({
    photo,
    number: i + 1,
    failed: photo.read?.status !== 'ready',
    lines: (photo.read?.status === 'ready' ? photo.read.lines : []).map((line) => {
      const m = source.lines[`${photo.id}:${line.id}`];
      return { photoId: photo.id, line, spans: m?.spans ?? [], breakLine: !!m?.breakLine, title: !!m?.title, theEnd: !!m?.theEnd };
    })
  }));
  const toCheck = wordsToCheck(book);
  const all = orderedPhotos(book);
  const order: OrderItem[] = [];
  let prevStory: HandmadePhoto | null = null;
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
      // A sentence join is checked against the pages as they sit now (the family may have moved them).
      const sentence = stored === 'sentence' && prevStory?.read?.endsMid && p.read?.startsMid;
      why = stored ? JOIN_WORDS(stored === 'sentence' && !sentence ? 'family' : stored, prevN) : undefined;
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
  const check = book.check && book.check.hash === hash ? { pages: book.check.blockedPages, second: !!book.check.second } : null;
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
    hash
  };
};

/** "pages 5, 6 and 7" / "page 5". */
export const pagesWords = (pages: number[]): string => (pages.length === 1 ? `page ${pages[0]}` : `pages ${pages.slice(0, -1).join(', ')} and ${pages[pages.length - 1]}`);

/** The words the check's answer says, with its next steps. */
export const blockedCopy = (b: { pages: number[]; second: boolean }): string =>
  b.second
    ? `The second look agrees: some words on ${pagesWords(b.pages)} can't be made into a comic here. Change those words and confirm again.`
    : `Some words on ${pagesWords(b.pages)} can't be made into a comic here. Change those words, or ask for a second look.`;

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
