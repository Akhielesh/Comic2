// What the deck card says, from what the deck holds.
import { kindOf, slideInWords, type DeckScenes, type DeckStory, type SlideKind, type StorySlide } from '../../../../packages/platform-core/src/models/deck';

export const slides = (n: number): string => `${n} slide${n === 1 ? '' : 's'}`;

export const listed = (parts: readonly string[]): string => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);

/** "8 slides", "8 slides, 2 left out of the show". */
export const countWords = (deck: DeckScenes): string => {
  const hidden = deck.scenes.filter((s) => s.hidden).length;
  return hidden ? `${slides(deck.scenes.length)}, ${hidden} left out of the show` : slides(deck.scenes.length);
};

const HOLDS: Partial<Record<SlideKind, [string, string]>> = {
  chart: ['a chart', 'charts'], table: ['a table', 'tables'], timeline: ['a timeline', 'timelines'], comparison: ['a comparison', 'comparisons'], quote: ['a quote', 'quotes'],
};

/** What is in it besides words: "With 2 charts, a table and a timeline". */
export const insideWords = (story: DeckStory): string => {
  const n: Partial<Record<SlideKind, number>> = {};
  story.slides.forEach((s, index) => {
    const kind = kindOf(s, { index, count: story.slides.length });
    n[kind] = (n[kind] ?? 0) + 1;
  });
  const parts = (Object.keys(HOLDS) as SlideKind[]).flatMap((k) => (n[k] ? [n[k] === 1 ? HOLDS[k]![0] : `${n[k]} ${HOLDS[k]![1]}`] : []));
  return parts.length ? `With ${listed(parts)}` : '';
};

/** "8 slides with a chart and a table", "8 slides, 2 left out of the show. With a chart". */
export const holdsWords = (story: DeckStory, deck: DeckScenes): string => {
  const count = countWords(deck);
  const inside = insideWords(story);
  return !inside ? count : count.includes(',') ? `${count}. ${inside}` : `${count} ${inside.toLowerCase()}`;
};

/** What the deck argues in one line: its own words, else the first thing it says. */
export const arguesWords = (story: DeckStory): string => {
  const first = story.slides[0];
  const second = story.slides[1];
  return story.argues?.trim() || first?.say?.trim() || (second && second.title.trim() !== story.title.trim() ? second.title.trim() : '');
};

export interface DeckSource {
  name: string;
  url?: string;
  /** The numbers of the slides that rest on it. */
  on: number[];
}

/** Every source of the deck once, with the slides that name it. */
export const deckSources = (story: DeckStory, deck: DeckScenes): DeckSource[] => {
  const out = new Map<string, DeckSource>();
  story.slides.forEach((s) =>
    (s.sources ?? []).forEach((source) => {
      const key = `${source.name.trim().toLowerCase()} ${source.url ?? ''}`;
      const was = out.get(key) ?? { ...source, on: [] };
      was.on.push(...deck.scenes.filter((x) => x.of === s.id).map((x) => x.number));
      out.set(key, was);
    }),
  );
  return Array.from(out.values());
};

const FIGURES: ReadonlySet<SlideKind> = new Set(['figures', 'chart', 'table', 'quote']);

/** Slides that show figures or a quote and do not say where they come from. */
export const unsourcedSlides = (story: DeckStory, deck: DeckScenes): number[] =>
  story.slides.flatMap((s, index) => {
    if (s.sources?.length || !FIGURES.has(kindOf(s, { index, count: story.slides.length }))) return [];
    const scene = deck.scenes.find((x) => x.of === s.id);
    return scene ? [scene.number] : [];
  });

const onSlides = (n: readonly number[]): string => (n.length === 1 ? `Slide ${n[0]}` : `Slides ${listed(n.map(String))}`);

export const unsourcedWords = (n: readonly number[]): string => (n.length ? `${onSlides(n)} ${n.length === 1 ? 'shows' : 'show'} figures or a quote without saying where ${n.length === 1 ? 'it comes' : 'they come'} from.` : '');

/** Pictures the slides asked for: none was found, or the one found did not arrive. */
export const pictureWords = (none: readonly number[], lost: readonly number[]): string[] => [
  ...(none.length ? [`No picture that may be used freely was found for ${onSlides(none).toLowerCase()}.`] : []),
  ...(lost.length ? [`The picture${lost.length === 1 ? '' : 's'} for ${onSlides(lost).toLowerCase()} did not load, so ${lost.length === 1 ? 'it is' : 'they are'} laid out without ${lost.length === 1 ? 'it' : 'them'}.`] : []),
];

/** A speaker says about 130 words a minute. Null until at least half the slides have notes: less would mislead. */
export const minutesToSay = (story: DeckStory): number | null => {
  const shown = story.slides.filter((s) => !s.hidden);
  const noted = shown.filter((s) => s.notes?.trim());
  if (!shown.length || noted.length * 2 < shown.length) return null;
  const words = noted.reduce((n, s) => n + (s.notes as string).trim().split(/\s+/).length, 0);
  return Math.max(1, Math.round(words / 130));
};

export const clock = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  const two = (n: number): string => String(n).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
};

// ── What is asked in the chat ───────────────────────────────────────────────────────────────────────────────────

const SAYS_MAX = 1200;
const says = (slide: StorySlide): string => {
  const words = slideInWords({ ...slide, sources: slide.sources });
  return words.length > SAYS_MAX ? `${words.slice(0, SAYS_MAX).trimEnd()} …` : words;
};
const ended = (t: string): string => (/[.!?\u3002\uff01\uff1f]$/.test(t.trim()) ? t.trim() : `${t.trim()}.`);

export const redoAsk = (story: DeckStory, slide: StorySlide, number: number, wish: string): string =>
  `Redo slide ${number} of the deck "${story.title}"${wish.trim() ? `: ${ended(wish)}` : '.'}\n\nIt says now:\n${says(slide)}`;

export const addAsk = (story: DeckStory, after: StorySlide, number: number, about: string): string => `Add a slide to the deck "${story.title}", after slide ${number} ("${after.title}"), about ${ended(about)}`;

/** Quick wishes that suit what the slide holds now. */
export const redoWishes = (slide: StorySlide): string[] => {
  const out = ['Make it shorter'];
  if (!slide.sources?.length && (slide.figures || slide.chart || slide.table || slide.quote)) out.push('Find the source and put it on the slide');
  if (!slide.chart && (slide.figures?.length || slide.table)) out.push('Show it as a chart');
  if (!slide.picture?.url) out.push('Add a picture');
  if (!slide.notes) out.push('Write notes for it');
  return out.slice(0, 4);
};
