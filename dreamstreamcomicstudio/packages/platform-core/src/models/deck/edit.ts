/**
 * Changes a person makes to a story in the card: the words of one field, and the order, copies and hiding of slides.
 * Each answers a new story and leaves the old one as it was, so an undo is the story from before.
 */
import type { DeckStory, StorySlide } from './story.js';
import { kindOf } from './story.js';

type Bag = Record<string, unknown> | unknown[];
const isBag = (v: unknown): v is Bag => !!v && typeof v === 'object';

/** The words at a field like `points.2.text`; empty when there are none. */
export const readField = (slide: StorySlide, field: string): string => {
  let at: unknown = slide;
  for (const key of field.split('.')) {
    if (!isBag(at)) return '';
    at = (at as Record<string, unknown>)[key];
  }
  return typeof at === 'string' ? at : '';
};

const FIELD = /^(title|say|notes|(points|figures|steps)\.\d+\.(text|detail|value|label|note|name|when)|sides\.\d+\.(name|points\.\d+)|chart\.reading|table\.(head\.\d+|rows\.\d+\.\d+)|quote\.(text|who))$/;

/** The words at a field changed. An emptied line of a list goes; an emptied title keeps its old words. */
export const writeField = (slide: StorySlide, field: string, value: string): StorySlide => {
  if (!FIELD.test(field)) return slide;
  const text = value.replace(/\r/g, '').replace(field === 'notes' ? /\u0000/g : /\s*\n\s*/g, field === 'notes' ? '' : ' ').trim();
  if (text === readField(slide, field)) return slide;
  const keys = field.split('.');
  if (keys[0] === 'title' && !text) return slide;
  const copy = (v: unknown, depth: number): unknown => {
    const key = keys[depth];
    if (depth === keys.length) return text;
    if (Array.isArray(v)) {
      const i = Number(key);
      if (!(i in v)) return v;
      const list = v.slice();
      const removes = !text && (depth === keys.length - 1 ? keys[0] !== 'table' : keys[depth + 1] === 'text' || keys[depth + 1] === 'name' || keys[depth + 1] === 'value') && list.length > 1;
      if (removes && (keys[0] !== 'sides' || depth === keys.length - 1)) {
        list.splice(i, 1);
        return list;
      }
      list[i] = copy(list[i], depth + 1);
      return list;
    }
    const bag: Record<string, unknown> = { ...(isBag(v) ? (v as Record<string, unknown>) : {}) };
    if (depth === keys.length - 1 && !text) {
      // A line that must be there keeps its old words when it is emptied.
      if (key === 'text' || key === 'name' || key === 'value' || key === 'label') return bag;
      delete bag[key];
      return bag;
    }
    bag[key] = copy(bag[key], depth + 1);
    return bag;
  };
  return copy(slide, 0) as StorySlide;
};

const at = (story: DeckStory, id: string): number => {
  for (let i = 0; i < story.slides.length; i++) if (story.slides[i].id === id) return i;
  return -1;
};
const withSlides = (story: DeckStory, slides: StorySlide[]): DeckStory => ({ ...story, slides });

export const editSlide = (story: DeckStory, id: string, change: (slide: StorySlide) => StorySlide): DeckStory => {
  const i = at(story, id);
  if (i === -1) return story;
  const next = change(story.slides[i]);
  if (next === story.slides[i]) return story;
  return withSlides(story, story.slides.slice(0, i).concat([next], story.slides.slice(i + 1)));
};

/** Move a slide to a place (0 is first). */
export const moveSlide = (story: DeckStory, id: string, to: number): DeckStory => {
  const i = at(story, id);
  const j = Math.max(0, Math.min(story.slides.length - 1, to));
  if (i === -1 || i === j) return story;
  const slides = story.slides.slice();
  const [slide] = slides.splice(i, 1);
  slides.splice(j, 0, slide);
  return withSlides(pinKinds(story), slides.map((s) => pinned(story, s)));
};

/** An id no slide of the deck has. */
export const freshId = (story: DeckStory, from: string): string => {
  const base = from.replace(/~.*$/, '').replace(/-\d+$/, '') || 's';
  let n = 2;
  while (at(story, `${base}-${n}`) !== -1) n++;
  return `${base}-${n}`;
};

export const copySlide = (story: DeckStory, id: string): { story: DeckStory; id: string } => {
  const i = at(story, id);
  if (i === -1) return { story, id };
  const next = freshId(story, id);
  return { story: withSlides(story, story.slides.slice(0, i + 1).map((s) => pinned(story, s)).concat([{ ...pinned(story, story.slides[i]), id: next }], story.slides.slice(i + 1).map((s) => pinned(story, s)))), id: next };
};

/** Take a slide out. The last one stays: a deck without slides is not a deck. */
export const removeSlide = (story: DeckStory, id: string): DeckStory => (story.slides.length < 2 || at(story, id) === -1 ? story : withSlides(story, story.slides.map((s) => pinned(story, s)).filter((s) => s.id !== id)));

export const hideSlide = (story: DeckStory, id: string, hidden: boolean): DeckStory =>
  editSlide(story, id, (s) => {
    const { hidden: _was, ...rest } = s;
    return hidden ? { ...rest, hidden: true } : rest;
  });

/** Put slides in the place of one, or after it. New slides get ids of their own. */
export const placeSlides = (story: DeckStory, slides: StorySlide[], index: number, how: 'replace' | 'after'): DeckStory => {
  const i = Math.max(0, Math.min(story.slides.length - 1, index));
  let grown = story;
  const added = slides.map((s) => {
    const id = freshId(grown, story.slides[i].id);
    const next = { ...s, id };
    grown = withSlides(grown, grown.slides.concat([next]));
    return next;
  });
  const kept = story.slides.map((s) => pinned(story, s));
  return withSlides(story, kept.slice(0, how === 'replace' ? i : i + 1).concat(added, kept.slice(i + 1)));
};

// The first and the last slide are the opening and the closing by where they stand. Before slides move, what a slide
// is by its place is written on it, so a slide does not change its layout because another one moved.
const pinned = (story: DeckStory, slide: StorySlide): StorySlide => {
  if (slide.kind) return slide;
  const i = at(story, slide.id);
  const kind = kindOf(slide, { index: i, count: story.slides.length });
  return kind === 'opening' || kind === 'closing' ? { ...slide, kind } : slide;
};
const pinKinds = (story: DeckStory): DeckStory => withSlides(story, story.slides.map((s) => pinned(story, s)));
