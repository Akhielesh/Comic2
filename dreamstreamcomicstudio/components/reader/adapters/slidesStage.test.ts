// The slides under each other: a mark lies on its words, also when the renderer sets them in another size a moment later.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readPptx } from '../../../packages/platform-read/src/pptxText';
import { box, para, pptx, title } from '../../../packages/platform-read/src/slides.testkit';
import type { ReaderClient } from '../../../services/reader/readerClient';
import type { OpenFile, ReaderMark } from '../../../services/reader/types';
import { SlideBook } from './slidesBook';
import { SlideStage } from './slidesStage';

const client = { run: async () => null, end: () => undefined } as unknown as ReaderClient;
const quiet = { move: () => undefined, zoom: () => undefined, link: () => undefined, mark: () => undefined, select: () => undefined };

afterEach(() => vi.unstubAllGlobals());

describe('a mark on a slide', () => {
  it('follows its words when they are measured again after they are drawn', async () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    const nextFrame = async () => {
      frames.splice(0).forEach((run) => run(0));
      await new Promise((done) => setTimeout(done, 0));
    };
    let wide = 40;
    const rect = (width: number) => ({ left: 0, top: 0, right: width, bottom: 10, width, height: 10, x: 0, y: 0 }) as DOMRect;
    const range = Range.prototype as unknown as { getClientRects?: () => DOMRect[] };
    const had = range.getClientRects;
    range.getClientRects = () => [rect(wide)];
    const area = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => rect(100));
    try {
      const deck = readPptx(pptx({ slides: [{ body: title('Two rivers') + box(para('Water and stone'), [80, 200, 400, 100]) }] }));
      const host = document.createElement('div');
      const stage = new SlideStage(host, new SlideBook({ name: 'rivers.pptx' } as OpenFile, deck, [], null, client, [], {}, false), quiet, { zoom: 'width' });
      stage.setMarks([{ id: 'shown', as: 'shown', passage: { text: 'Water and stone', from: { in: 'slide', slide: 1 } } } as ReaderMark]);
      stage.begin();
      const mark = () => host.querySelector<HTMLElement>('[data-mark="shown"]')?.style.width;
      await vi.waitFor(() => expect(mark()).toBe('40%'));
      // Its words are set in the size they keep, one or two frames later.
      wide = 60;
      await nextFrame();
      await nextFrame();
      await vi.waitFor(() => expect(mark()).toBe('60%'));
      stage.end();
    } finally {
      area.mockRestore();
      if (had) range.getClientRects = had;
      else delete range.getClientRects;
    }
  });
});
