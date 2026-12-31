// `deck_create`'s deck: what the model wrote, checked, given ids and a look, and with a picture found for the slides
// that asked for one. No positions are decided here: the card and the files lay the same story out
// (platform-core `layoutStory`).
//
// Pictures come from the app's own picture search, only from collections that state a licence allowing reuse, and each
// one carries its credit onto the slide. Nothing is drawn, and nothing is spent. A deck never waits long for pictures
// or fails because of them: a slide without one is laid out without one, and the model and the person are told.
import type { DeckDraftArtifact } from '../../../../apiTypes.js';
import type { CheckError } from '../../../../packages/platform-core/src/contract/schema.js';
import { checkStoryInput, lookFor, type DeckStory, type StoryInput, type StoryPicture, type StorySlide } from '../../../../packages/platform-core/src/models/deck/index.js';
import { imageSearch, type ImageResult } from './imageSearch.js';

/** Looks for a picture that may be reused. */
export type FindPictures = (query: string, signal: AbortSignal) => Promise<ImageResult[]>;

const findFree: FindPictures = async (query, signal) => (await imageSearch(query, signal, 8, { freeToUse: true })).results;

/** At most this many pictures a deck, asked for this many at a time, in this long. */
const PICTURES = 8;
const AT_ONCE = 4;
const PICTURES_MS = 7_000;
/** A smaller picture would look soft on a slide. */
const MIN_WIDTH = 640;

/** The credit as it is printed on the slide: who made it, where it is from, and under which licence. */
export const creditOf = (r: ImageResult): string => {
  const page = r.pageUrl ?? r.source ?? '';
  const from = /wikimedia\.org/i.test(page) || /wikimedia\.org/i.test(r.url) ? 'Wikimedia Commons' : (/^https?:\/\/(?:www\.)?([^/]+)/i.exec(page)?.[1] ?? '');
  const by = (r.author ?? '').replace(/\s+/g, ' ').trim();
  const who = by.length > 60 ? `${by.slice(0, 57).trimEnd()}...` : by;
  return `Picture: ${[who, from, r.license].filter(Boolean).join(', ')}`;
};

/** The first picture that is large enough, may be cut to fit, and is not in the deck yet. */
export const choosePicture = (results: readonly ImageResult[], full: boolean, used: ReadonlySet<string>): ImageResult | undefined =>
  results.find((r) => {
    if (!/^https:\/\//i.test(r.url) || !r.license || used.has(r.url)) return false;
    // "No derivatives" does not allow a picture to be cut to its frame. A drawing in a format a slide file cannot hold is left out.
    if (/\bnd\b|noderiv/i.test(r.license) || /\.(?:svg|gif|tiff?)(?:[?#]|$)/i.test(r.url)) return false;
    if (!r.width || !r.height) return true;
    const shape = r.width / r.height;
    return r.width >= MIN_WIDTH && shape >= (full ? 1.2 : 0.55) && shape <= 2.6;
  });

const withPicture = (asked: StoryPicture, r: ImageResult): StoryPicture => ({
  ...asked,
  url: r.url,
  ...(r.thumbnail ? { thumb: r.thumbnail } : {}),
  ...(r.width && r.height ? { width: r.width, height: r.height } : {}),
  credit: creditOf(r),
  ...(r.pageUrl ?? r.source ? { page: r.pageUrl ?? r.source } : {})
});

/** The picture goes on the slide only when nothing stronger is there to be shown. */
const hasRoom = (s: StorySlide): boolean => !s.chart && !s.table && !s.steps?.length && !s.sides?.length && !s.quote;

const addPictures = async (slides: StorySlide[], find: FindPictures, signal?: AbortSignal): Promise<{ slides: StorySlide[]; missing: string[] }> => {
  const wanted = slides.filter((s) => s.picture?.search && hasRoom(s)).slice(0, PICTURES);
  const out = slides.map((s): StorySlide => {
    if (!s.picture || wanted.includes(s)) return s;
    const { picture: _none, ...rest } = s;
    return rest;
  });
  if (!wanted.length) return { slides: out, missing: [] };
  const limit = AbortSignal.timeout(PICTURES_MS);
  const stop = signal ? AbortSignal.any([signal, limit]) : limit;
  const found = new Map<string, ImageResult[]>();
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, wanted.length) }, async () => {
      while (next < wanted.length && !stop.aborted) {
        const slide = wanted[next++];
        // A search that does not listen to the signal is not waited for either.
        const results = await Promise.race([
          find(slide.picture?.search ?? '', stop).catch(() => []),
          new Promise<ImageResult[]>((done) => (stop.aborted ? done([]) : stop.addEventListener('abort', () => done([]), { once: true })))
        ]);
        found.set(slide.id, results);
      }
    })
  );
  const used = new Set<string>();
  const missing: string[] = [];
  const placed = out.map((s) => {
    if (!s.picture || !wanted.some((w) => w.id === s.id)) return s;
    const pick = choosePicture(found.get(s.id) ?? [], s.picture.full === true || s === out[0], used);
    if (!pick) {
      missing.push(s.id);
      return s;
    }
    used.add(pick.url);
    return { ...s, picture: withPicture(s.picture, pick) };
  });
  return { slides: placed, missing };
};

const filled = (v: unknown): boolean => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length);

/** What the model wrote, without the empty fields it likes to send. */
const tidied = (slide: StoryInput['slides'][number], id: string): StorySlide => {
  const out: Record<string, unknown> = { id };
  for (const [k, v] of Object.entries(slide)) if (filled(v)) out[k] = v;
  return out as unknown as StorySlide;
};

export type DeckBuild =
  | { ok: true; artifact: DeckDraftArtifact & { story: DeckStory }; output: { draftId: string; slides: number; pictures: number } }
  | { ok: false; errors: CheckError[] };

export const buildDeckStory = async (input: unknown, opts: { draftId: string; governed: boolean; find?: FindPictures; signal?: AbortSignal }): Promise<DeckBuild> => {
  const checked = checkStoryInput(input);
  if (checked.ok === false) return { ok: false, errors: checked.errors };
  const said = checked.value;
  const written = said.slides.map((s, i) => tidied(s, `s${i + 1}`));
  const { slides, missing } = await addPictures(written, opts.find ?? findFree, opts.signal);
  const about = [said.title, said.argues ?? '', ...said.slides.map((s) => s.title)].join(' ');
  const story: DeckStory = { v: 1, title: said.title, ...(said.argues ? { argues: said.argues } : {}), size: said.size ?? '16:9', look: said.look ?? lookFor(about), slides };
  return {
    ok: true,
    artifact: { draftId: opts.draftId, story, ...(said.into ? { into: said.into } : {}), ...(missing.length ? { noPicture: missing } : {}), governed: opts.governed },
    output: { draftId: opts.draftId, slides: slides.length, pictures: slides.filter((s) => s.picture?.url).length }
  };
};

/** Slides that show figures, a table or a quote and do not say where they are from, by number. */
export const unsourced = (story: DeckStory): number[] =>
  story.slides.flatMap((s, i) => ((s.chart || s.table || s.quote || s.figures?.length) && !s.sources?.length ? [i + 1] : []));

const numbers = (xs: readonly number[]): string => (xs.length === 1 ? `slide ${xs[0]}` : `slides ${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** What the model reads back. */
export const deckSummary = (a: DeckDraftArtifact & { story: DeckStory }): string => {
  const { story, into } = a;
  const n = story.slides.length;
  const bare = unsourced(story);
  const pictures = story.slides.filter((s) => s.picture?.url).length;
  const missing = story.slides.flatMap((s, i) => (a.noPicture?.includes(s.id) ? [i + 1] : []));
  const quiet = story.slides.flatMap((s, i) => (s.notes ? [] : [i + 1]));
  return [
    into
      ? `Made ${n} slide${n === 1 ? '' : 's'} for the deck "${into.deck}" as a card. The person puts ${n === 1 ? 'it' : 'them'} ${into.how === 'replace' ? `in the place of slide ${into.slide}` : `after slide ${into.slide}`} with a button on the card; it is not in the deck yet.`
      : `Made the deck "${story.title}" (${n} slide${n === 1 ? '' : 's'}) as a card. The person can present it, read and change the words and notes, pick another look, reorder slides, and download it as PowerPoint or PDF.`,
    pictures ? `${pictures} picture${pictures === 1 ? '' : 's'} found, each with its credit on the slide.` : '',
    missing.length ? `No free picture was found for ${numbers(missing)}; laid out without one.` : '',
    bare.length ? `No source is named on ${numbers(bare)}, and the card says so. Tell the person, or look the facts up and send the slide${bare.length === 1 ? '' : 's'} again with into.` : '',
    !into && quiet.length && quiet.length < n ? `No speaker notes on ${numbers(quiet)}.` : '',
    'Do not repeat the slides in your reply: say in a sentence or two what the deck argues, and point to the card.'
  ]
    .filter(Boolean)
    .join('\n');
};
