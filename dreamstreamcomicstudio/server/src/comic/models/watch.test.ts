// @vitest-environment node
// What the admin model console says is new or retiring: from OpenRouter's list, our registry and the dated shutdowns.
// It only reports: nothing here can offer a model or set a price.
import { describe, expect, it } from 'vitest';
import { IMAGE_MODELS } from '../../../../shared/comic/models.js';
import type { OrImageModel } from './catalog.js';
import { buildModelWatch } from './watch.js';

const NOW = Date.parse('2026-12-28T12:00:00Z');
const seconds = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 1000;
const ours: OrImageModel[] = IMAGE_MODELS.map((m) => ({ id: m.routes.openrouter!, name: m.label, created: seconds('2026-01-01') }));
const listOf = (...models: OrImageModel[]) => new Map(models.map((m) => [m.id, m] as const));
const find = (w: ReturnType<typeof buildModelWatch>, id: string) => w.models.find((m) => m.id === id);

describe('buildModelWatch', () => {
  it('a model we have no entry for is New, with what the list says and what a person must check', () => {
    const fresh: OrImageModel = {
      id: 'maker/new-image',
      name: 'Maker: New Image',
      created: seconds('2026-12-20'),
      supported_parameters: { resolution: { type: 'enum', values: ['1K', '2K'] }, aspect_ratio: { type: 'enum', values: ['1:1', '2:3'] }, input_references: { type: 'range', min: 0, max: 8 } }
    } as OrImageModel;
    const w = buildModelWatch(listOf(...ours, fresh, { id: 'maker/old', name: 'Maker: Old', created: seconds('2026-03-01') } as OrImageModel), { now: NOW });
    expect(find(w, 'maker/new-image')).toEqual({
      id: 'maker/new-image', name: 'Maker: New Image', status: 'new', listedOn: '2026-12-20',
      known: ['Sizes 1K, 2K', 'Up to 8 reference pictures', 'Draws 2:3 pages'],
      check: ['Price for each size', 'Terms on using your pictures', 'One test page']
    });
    expect(w.alsoListed).toEqual(['Maker: Old']);
    expect(w.read).toBe(true);
  });

  it('says what is missing when the list is silent, and never fills it in', () => {
    const w = buildModelWatch(listOf(...ours, { id: 'maker/bare', created: seconds('2026-12-20') } as OrImageModel), { now: NOW });
    expect(find(w, 'maker/bare')).toMatchObject({ name: 'maker/bare', known: [], check: ['Price for each size', 'Sizes', 'Reference pictures', 'Terms on using your pictures', 'One test page'] });
  });

  it('a dated shutdown, a deprecated model and one that left the list are Retiring, each for its own reason', () => {
    const gone = 'google/gemini-3-pro-image';
    const w = buildModelWatch(listOf(...ours.filter((m) => m.id !== gone)), { now: NOW });
    expect(find(w, 'google/gemini-2.5-flash-image')).toMatchObject({ status: 'retiring', known: ['Google shuts it down on March 15, 2027.', 'Only comics already drawn with it'], check: ['Replacement: Nano Banana 3', 'Comics locked to it, before that day'] });
    expect(find(w, 'google/gemini-3.1-flash-image')!.known[0]).toBe('Its maker calls it deprecated and gives no date yet.');
    expect(find(w, gone)).toMatchObject({ status: 'retiring', known: ['OpenRouter no longer lists it.', 'Offered in the picker'] });
    expect(find(w, 'google/gemini-nano-banana-3')).toBeUndefined();
  });

  it('a list that could not be read calls nothing gone or new, and says so', () => {
    const w = buildModelWatch(undefined, { now: NOW });
    expect(w.read).toBe(false);
    expect(w.models.every((m) => m.status === 'retiring' && !m.known.includes('OpenRouter no longer lists it.'))).toBe(true);
    expect(w.models.map((m) => m.id)).toContain('google/gemini-2.5-flash-image');
  });

  it('never touches the registry', () => {
    const before = JSON.stringify(IMAGE_MODELS);
    buildModelWatch(listOf({ id: 'maker/new-image', created: seconds('2026-12-20') } as OrImageModel), { now: NOW });
    expect(JSON.stringify(IMAGE_MODELS)).toBe(before);
  });
});
