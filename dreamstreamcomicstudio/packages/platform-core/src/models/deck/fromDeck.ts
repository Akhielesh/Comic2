/**
 * An older deck (`DeckSpec`: elements placed by hand) read as a story, so a deck saved before the layouts existed gets
 * them too. Words, tables, charts and pictures are kept; positions, sizes and loose shapes are not.
 */
import type { DeckElement, DeckParagraph, DeckSpec, DeckText, Slide } from '../../contract/deck.js';
import type { DeckStory, StoryPoint, StorySlide } from './story.js';
import { lookFor } from './looks.js';

const plain = (p: DeckParagraph): string => (p.runs || []).map((r) => r.text).join('').replace(/\s+/g, ' ').trim();
const oneLine = (el: DeckText): string => el.paragraphs.map(plain).filter(Boolean).join(' ');

const slideOf = (slide: Slide, index: number, deck: DeckSpec): StorySlide[] => {
  const texts = slide.elements.filter((e): e is DeckText => e.kind === 'text');
  const titled = texts.filter((t) => t.role === 'title')[0];
  const head = titled || texts[0];
  const title = (head && (titled ? oneLine(head) : plain(head.paragraphs[0] || { runs: [] }))) || deck.title;
  const out: StorySlide = { id: slide.id, title: title.slice(0, 400) };
  if (slide.notes) out.notes = slide.notes;
  if (slide.layout === 'title' && index === 0) out.kind = 'opening';
  else if (slide.layout === 'section') out.kind = 'section';
  else if (slide.layout === 'end') out.kind = 'closing';
  const say: string[] = [];
  const points: StoryPoint[] = [];
  texts.forEach((t) => {
    if (t === titled) return;
    const list = t === head ? t.paragraphs.slice(1) : t.paragraphs;
    if (t.role === 'quote' && !out.quote) {
      out.quote = { text: list.map(plain).filter(Boolean).join(' ') };
      return;
    }
    if (t.role === 'subtitle') {
      say.push(list.map(plain).filter(Boolean).join(' '));
      return;
    }
    if (t.role === 'caption' && slide.elements.some((e) => e.kind === 'chart')) {
      say.push(list.map(plain).filter(Boolean).join(' '));
      return;
    }
    const words = list.map((p) => ({ text: plain(p), bullet: !!p.bullet })).filter((p) => p.text);
    if (words.length === 1 && !words[0].bullet && !say.length) say.push(words[0].text);
    else words.forEach((w) => points.push({ text: w.text }));
  });
  if (say.filter(Boolean).length) out.say = say.filter(Boolean).join(' ');
  if (points.length) out.points = points;
  const extra: StorySlide[] = [];
  const place = (key: 'chart' | 'table' | 'picture', value: unknown, id: string): void => {
    if (!out[key]) (out as unknown as Record<string, unknown>)[key] = value;
    else extra.push({ id: `${slide.id}-${id}`, title, [key]: value } as StorySlide);
  };
  slide.elements.forEach((el: DeckElement) => {
    if (el.kind === 'chart' && el.categories.length && el.series.length) {
      place('chart', { type: el.chart === 'pie' ? 'share' : el.chart, labels: el.categories, series: el.series, ...(el.title ? { reading: el.title } : {}) }, el.id);
    } else if (el.kind === 'table' && el.rows.length) {
      const rows = el.rows.map((r) => r.cells.map((c) => c.runs.map((x) => x.text).join('')));
      place('table', el.header ? { head: rows[0], rows: rows.slice(1) } : { head: [], rows }, el.id);
    } else if (el.kind === 'image' && el.ref.kind === 'data') {
      place('picture', { alt: el.alt, url: el.ref.dataUri, ...(slide.layout === 'image-full' ? { full: true } : {}) }, el.id);
    }
  });
  return [out].concat(extra);
};

export const storyFromDeck = (deck: DeckSpec): DeckStory => {
  const slides = deck.slides.map((s, i) => slideOf(s, i, deck)).reduce((a, b) => a.concat(b), [] as StorySlide[]);
  const all = `${deck.title} ${slides.map((s) => `${s.title} ${s.say || ''}`).join(' ')}`;
  const first = slides[0];
  return { v: 1, title: deck.title, ...(first && first.say && first.say.length < 240 ? { argues: first.say } : {}), size: deck.size, look: deck.theme.preset === 'dark' ? 'midnight' : lookFor(all), slides };
};
