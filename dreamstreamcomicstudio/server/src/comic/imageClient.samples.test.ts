// "Your drawings lead" (style-from-drawings.md) on the wire, with a fake fetch (no network, nothing spent): the chat
// transport labels each image when a drawing rides ("Image 2: THE ARTIST'S OWN DRAWING 1"), any other request keeps
// today's body byte for byte, and a route cap that would cut a drawing throws ReferenceCapError before anything is sent.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getImageModel } from '../../../shared/comic/models.js';
import { __resetSharedKeyCircuit } from '../ai/providerCircuit.js';
import { __resetImageClientForTests, chatContentOf, createImageGenerator, isReferenceCapError, prepareImageRequest, ReferenceCapError } from './imageClient.js';
import { __setModelHealthForTests } from './models/health.js';
import { fakeModelHealth } from './models/health.fakes.js';
import type { ImageReference, ImageRequest, StudioKeys } from './types.js';

const NB21 = getImageModel('nano-banana-2.1')!;
const OR: StudioKeys = { openrouter: { key: 'sk-or-platform', byok: false } };
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const req = (references: ImageReference[], over: Partial<ImageRequest> = {}): ImageRequest => ({ spec: NB21, resolution: '1K', aspect: '2:3', prompt: 'Draw a comic page.', references, ...over });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const chatOk = () => json({ model: 'm', choices: [{ finish_reason: 'stop', message: { content: '', images: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,WFla' } }] } }], usage: { cost: 0.05 } });

const setup = (responses: Response[]) => {
  const queue = [...responses];
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
    const next = queue.shift();
    if (!next) throw new Error('unexpected fetch');
    return next;
  });
  const generate = createImageGenerator(OR, { fetch: fetchMock as unknown as typeof fetch, sleep: async () => undefined, createGemini: () => ({ generateContent: vi.fn() }), now: () => Date.now(), imageEndpoints: async () => null });
  return { generate, fetchMock, bodyOf: (i: number) => JSON.parse(String(fetchMock.mock.calls[i][1]?.body)) };
};

beforeEach(() => {
  __resetImageClientForTests();
  __resetSharedKeyCircuit();
  __setModelHealthForTests(fakeModelHealth({ now: Date.now() }));
});

describe('chatContentOf', () => {
  it('without a drawing: today\'s body, byte for byte (the prompt, then the images)', () => {
    const refs: ImageReference[] = [{ label: 'MEERA', dataUrl: PNG }, { label: 'STYLE BOARD', dataUrl: PNG }];
    expect(JSON.stringify(chatContentOf('P', refs))).toBe(JSON.stringify([{ type: 'text', text: 'P' }, { type: 'image_url', image_url: { url: PNG } }, { type: 'image_url', image_url: { url: PNG } }]));
  });

  it('with a drawing: every image is named just before it', () => {
    const refs: ImageReference[] = [{ label: 'MEERA', dataUrl: PNG }, { label: "THE ARTIST'S OWN DRAWING 1", dataUrl: PNG, sample: true }];
    expect(chatContentOf('P', refs)).toEqual([
      { type: 'text', text: 'P' },
      { type: 'text', text: 'Image 1: MEERA' },
      { type: 'image_url', image_url: { url: PNG } },
      { type: 'text', text: "Image 2: THE ARTIST'S OWN DRAWING 1" },
      { type: 'image_url', image_url: { url: PNG } }
    ]);
  });
});

describe('the chat transport (fake fetch)', () => {
  it('sends the labelled body when a drawing rides, and today\'s body otherwise', async () => {
    const { generate, bodyOf } = setup([json({ error: { message: 'Not Found' } }, 404), chatOk(), chatOk()]);
    await generate(req([{ label: 'MEERA', dataUrl: PNG }, { label: "THE ARTIST'S OWN DRAWING 1", dataUrl: PNG, sample: true }]));
    expect(bodyOf(1).messages[0].content.map((c: { type: string; text?: string }) => c.text ?? c.type)).toEqual(['Draw a comic page.', 'Image 1: MEERA', 'image_url', "Image 2: THE ARTIST'S OWN DRAWING 1", 'image_url']);
    await generate(req([{ label: 'MEERA', dataUrl: PNG }]));
    expect(bodyOf(2).messages[0].content).toEqual([{ type: 'text', text: 'Draw a comic page.' }, { type: 'image_url', image_url: { url: PNG } }]);
  });
});

describe('a cap that would cut a drawing', () => {
  const over = (n: number, sampleAt: number): ImageReference[] => Array.from({ length: n }, (_, i) => ({ label: `REF ${i + 1}`, dataUrl: PNG, ...(i === sampleAt ? { sample: true as const } : {}) }));

  it('throws ReferenceCapError (with the cap) before anything is sent', () => {
    const cap = NB21.refs.total;
    let thrown: unknown;
    try {
      prepareImageRequest(req(over(cap + 2, cap + 1)));
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(ReferenceCapError);
    expect(isReferenceCapError(thrown)).toBe(true);
    expect((thrown as ReferenceCapError).cap).toBe(cap);
  });

  it('a drawing within the cap, or no drawing at all: trimmed as today', () => {
    const cap = NB21.refs.total;
    expect(prepareImageRequest(req(over(cap + 2, 0))).droppedReferences).toBe(2);
    expect(prepareImageRequest(req(over(cap + 2, -1))).droppedReferences).toBe(2);
  });

  it('the generator never fetches when the cap would cut a drawing', async () => {
    const { generate, fetchMock } = setup([]);
    await expect(generate(req(over(NB21.refs.total + 1, NB21.refs.total)))).rejects.toBeInstanceOf(ReferenceCapError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
