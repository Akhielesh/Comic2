// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { READ_CAPS } from './caps.js';
import { deckMedia, deckPicture, openDeck, slideParts } from './pptxParts.js';
import { box, chartXml, frame, para, picture, pptx, title, type DeckParts } from './slides.testkit.js';
import { png } from './words.testkit.js';

const CHART = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const chartFrame = frame(CHART, `<c:chart xmlns:c="${CHART}" r:id="rChart"/>`, [80, 320, 500, 100]);
const deck = (chart: string): DeckParts => ({
  slides: [
    { body: title('First') + chartFrame + picture('rPic', [80, 440, 100, 100], 'A heron'), rels: [['rChart', 'chart', '../charts/chart1.xml'], ['rPic', 'image', '../media/image1.png'], ['rOut', 'image', 'https://spy.example/x.png', true], ['rLink', 'hyperlink', 'https://rivers.example/', true]] },
    { body: title('Second') + box(para('Words')) }
  ],
  parts: [{ name: 'ppt/charts/chart1.xml', data: chart }, { name: 'ppt/media/image1.png', data: png(8, 6) }, { name: 'ppt/media/film.mp4', data: new Uint8Array([1, 2, 3]) }]
});
const names = (parts: { name: string }[]): string[] => parts.map((p) => p.name.replace(/^ppt\//, '')).sort();

describe('the parts a slide is drawn from', () => {
  const bytes = pptx(deck(chartXml('Fish', ['2016'], { Upper: [120] })));
  it('are the slide, and what it stands on, once', () => {
    const first = slideParts(bytes, READ_CAPS, 1);
    expect(names(first)).toEqual(['charts/chart1.xml', 'slideLayouts/slideLayout1.xml', 'slideMasters/slideMaster1.xml', 'slides/slide1.xml', 'theme/theme1.xml']);
    expect(names(slideParts(bytes, READ_CAPS, 2, first.map((p) => p.name)))).toEqual(['slides/slide2.xml']);
    expect(slideParts(bytes, READ_CAPS, 9)).toEqual([]);
  });
  it('hold no picture from outside, keep a link for the person to choose, and name a picture by its part', () => {
    const all = slideParts(bytes, READ_CAPS, 1).map((p) => p.xml + (p.relations ?? '')).join('');
    expect(all).not.toContain('spy.example');
    expect(all).toContain('rivers.example');
    expect(slideParts(bytes, READ_CAPS, 1)[0].relations).toContain('Target="/ppt/media/image1.png"');
  });
  it('a chart that is damaged is left out and the slide stays', () => {
    const cut = pptx(deck('<c:chartSpace><c:chart>'));
    expect(names(slideParts(cut, READ_CAPS, 1))).not.toContain('charts/chart1.xml');
    expect(openDeck(cut, READ_CAPS).deck.slides[0].title).toBe('First');
  });
  it('the formats of its charts travel with the slide', () => {
    const withCode = chartXml('Fish', ['2016'], { Upper: [120] }).replace('<c:numCache>', '<c:numCache><c:formatCode>0&quot; fish&quot;</c:formatCode>');
    const [slide] = slideParts(pptx(deck(withCode)), READ_CAPS, 1);
    expect(slide.formats).toEqual(['0" fish"']);
  });
});

describe('what is asked for by name', () => {
  const bytes = pptx(deck(chartXml('Fish', ['2016'], { Upper: [120] })));
  it('a picture is a picture by its bytes', () => {
    expect(deckPicture(bytes, READ_CAPS, 'ppt/media/image1.png')?.mime).toBe('image/png');
    expect(deckPicture(bytes, READ_CAPS, 'ppt/media/film.mp4')).toBeNull();
  });
  it('a film comes from the media of the file and from nowhere else in it', () => {
    expect(deckMedia(bytes, READ_CAPS, 'ppt/media/film.mp4')).toHaveLength(3);
    expect(deckMedia(bytes, READ_CAPS, 'ppt/presentation.xml')).toBeNull();
  });
});

it('the opened deck has the words of every slide and the shared parts', () => {
  const { deck: words, shared, left } = openDeck(pptx(deck(chartXml('Fish', ['2016'], { Upper: [120] }))), READ_CAPS);
  expect(words.slides.map((s) => s.title)).toEqual(['First', 'Second']);
  expect(shared[0].kind).toBe('presentation');
  expect(left).toEqual(['1 picture from the web']);
});
