// @vitest-environment node
// The dated list of image models their makers retire: nothing offered, defaulted to or saved may name one that has
// stopped answering, on any day, and a saved setting moves with one plain sentence.
import { afterEach, describe, expect, it } from 'vitest';
import { IMAGE_MODEL_RETIREMENTS, RETIREMENTS_CHECKED_ON, imageModelRetirement, isShutDown, liveImageModelId, retirementWords } from './imageModelLifecycle';
import {
  BUILT_IN_DEFAULT_IMAGE_MODEL,
  EVERYDAY_IMAGE_MODELS,
  IMAGE_MODELS,
  THINKING_LEVELS,
  defaultImageModelId,
  getImageModel,
  imagePriceUsd,
  isNewImageModel,
  newerModelFor,
  pickableImageModels,
  previousEverydayModel,
  setDefaultImageModel,
  styleOptionModelId,
  thinkingLevelFor,
  thinkingUsd,
  tierPresetsFor,
  type ImageRoute
} from './comic/models';
import { standaloneModelId, standaloneSpec, workspaceModels, workspaceSizes } from './standaloneImage';

const CHECKED = Date.parse(`${RETIREMENTS_CHECKED_ON}T12:00:00Z`);
const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
afterEach(() => void setDefaultImageModel(undefined));

describe('what a shut-down model means', () => {
  it('reads an id in every spelling a setting can hold, and stops on the day itself', () => {
    for (const id of ['gemini-2.5-flash-image', 'google/gemini-2.5-flash-image', 'models/gemini-2.5-flash-image']) {
      expect(imageModelRetirement(id)?.shutdownOn).toBe('2027-03-15');
      expect(isShutDown(id, day('2027-03-15') - 1)).toBe(false);
      expect(isShutDown(id, day('2027-03-15'))).toBe(true);
    }
    expect(imageModelRetirement('gpt-image-2-2026-04-21')?.id).toBe('gpt-image-2');
    expect(imageModelRetirement('gpt-image-2.6-flare')).toBeUndefined();
    expect(imageModelRetirement(undefined)).toBeUndefined();
  });

  it('a saved setting moves to its replacement with one sentence, and only once it has stopped', () => {
    expect(liveImageModelId('google/gemini-2.5-flash-image', CHECKED)).toEqual({ id: 'google/gemini-2.5-flash-image' });
    expect(liveImageModelId('google/gemini-2.5-flash-image', day('2027-04-01'))).toMatchObject({
      id: 'google/gemini-nano-banana-3',
      note: 'Gemini 2.5 Flash Image was shut down on March 15, 2027. New images use Nano Banana 3, which costs more.',
      priceNote: 'A 1K image is about $0.041. It was $0.039. Larger sizes cost more.'
    });
    expect(liveImageModelId('gemini-3-pro-image-preview', CHECKED).id).toBe('gemini-3-pro-image');
    expect(liveImageModelId('gpt-image-1', CHECKED).id).toBe('gpt-image-2.6-flare');
    expect(liveImageModelId('vendor/unknown', CHECKED)).toEqual({ id: 'vendor/unknown' });
  });

  it('every replacement is a model we can draw with that is not retiring itself', () => {
    for (const r of IMAGE_MODEL_RETIREMENTS) {
      expect(imageModelRetirement(r.use), r.id).toBeUndefined();
      expect(getImageModel(r.use) ?? getImageModel(`openai/${r.use}`), r.id).toBeTruthy();
    }
  });

  it('a replacement that costs more says so, with both prices, and never puts a figure in the sentence everybody reads', () => {
    const held = IMAGE_MODEL_RETIREMENTS.filter((r) => getImageModel(r.id)?.priceUsd['1K'] !== undefined);
    expect(held.map((r) => r.id)).toContain('gemini-2.5-flash-image');
    for (const r of IMAGE_MODEL_RETIREMENTS) {
      const old = getImageModel(r.id);
      const next = getImageModel(r.use) ?? getImageModel(`openai/${r.use}`)!;
      const wasUsd = old && old.id !== next.id ? imagePriceUsd(old, '1K') : undefined;
      const nowUsd = imagePriceUsd(next, '1K'); // with its thinking
      expect(r.costsMore, r.id).toEqual(wasUsd !== undefined && nowUsd > wasUsd ? { wasUsd, nowUsd } : undefined);
      const { note, priceNote } = liveImageModelId(r.id, day('2028-01-01'));
      expect(note, r.id).not.toContain('$');
      expect(note!.includes('costs more'), r.id).toBe(!!r.costsMore);
      expect(!!priceNote, r.id).toBe(!!r.costsMore);
    }
    // The figures in the list's own comment.
    const nb3 = getImageModel('nano-banana-3')!;
    expect((['1K', '2K', '4K'] as const).map((res) => imagePriceUsd(nb3, res))).toEqual([0.0411, 0.0579, 0.1205]);
  });

  it('says the day in words, before and after', () => {
    const flash = imageModelRetirement('gemini-2.5-flash-image')!;
    expect(retirementWords(flash, CHECKED)).toBe('Google shuts it down on March 15, 2027.');
    expect(retirementWords(flash, day('2027-03-16'))).toBe('Google shut it down on March 15, 2027.');
  });
});

describe('nothing offered or defaulted to is ever shut down', () => {
  it.each([RETIREMENTS_CHECKED_ON, '2027-02-10', '2027-03-15', '2028-01-01'])('on %s', (iso) => {
    const now = day(iso);
    for (const spec of pickableImageModels()) for (const id of Object.values(spec.routes)) expect(isShutDown(id, now), id).toBe(false);
    for (const spec of workspaceModels(now)) expect(isShutDown(standaloneModelId(spec), now)).toBe(false);
    for (const id of EVERYDAY_IMAGE_MODELS) for (const route of Object.values(getImageModel(id)!.routes)) expect(isShutDown(route, now)).toBe(false);
    for (const preset of Object.values(tierPresetsFor(false))) expect(getImageModel(preset.model)?.pickable, preset.model).toBe(true);
  });
});

describe('the everyday model', () => {
  it('is Nano Banana 3, on both routes, and every new-comic default follows it', () => {
    expect(defaultImageModelId()).toBe(BUILT_IN_DEFAULT_IMAGE_MODEL);
    expect(getImageModel('nano-banana-3')).toMatchObject({
      routes: { openrouter: 'google/gemini-nano-banana-3', gemini: 'gemini-nano-banana-3' },
      pickable: true,
      releasedOn: '2026-12-08',
      resolutions: ['1K', '2K', '4K'],
      priceUsd: { '1K': 0.0336, '2K': 0.0504, '4K': 0.113 }
    });
    const tiers = tierPresetsFor(false);
    expect([tiers.draft.model, tiers.draft.coverModel, tiers.standard.model, tiers.standard.coverModel, styleOptionModelId()]).toEqual(Array(5).fill('nano-banana-3'));
  });

  it('the owner can put it back to 2.1 without a code change; nothing dearer, unknown or empty is ever taken', () => {
    expect(setDefaultImageModel('nano-banana-2.1')).toBe(true);
    expect(tierPresetsFor(false).standard.model).toBe('nano-banana-2.1');
    expect(workspaceModels()[0].id).toBe('nano-banana-2.1');
    expect(getImageModel('nano-banana-3')!.pickable).toBe(true); // still offered
    for (const bad of ['nano-banana-pro', 'gpt-image-2.6-sunburst', 'nano-banana-legacy', 'nope', '', undefined]) {
      expect(setDefaultImageModel(bad)).toBe(false);
      expect(defaultImageModelId()).toBe('nano-banana-3');
    }
  });

  it('steps back to 2.1 only, which never costs more, and no further', () => {
    const back = previousEverydayModel('nano-banana-3')!;
    expect(back.id).toBe('nano-banana-2.1');
    for (const res of ['1K', '2K', '4K'] as const) expect(back.priceUsd[res]!).toBeLessThanOrEqual(getImageModel('nano-banana-3')!.priceUsd[res]!);
    expect(thinkingUsd(back)).toBeLessThanOrEqual(thinkingUsd(getImageModel('nano-banana-3')));
    expect(previousEverydayModel('nano-banana-2.1')).toBeUndefined();
    expect(previousEverydayModel('nano-banana-pro')).toBeUndefined();
  });
});

describe('"New" and the quiet offer', () => {
  const nb3 = getImageModel('nano-banana-3')!;
  it('the mark starts on the release day and ends by date', () => {
    expect(isNewImageModel(nb3, day('2026-12-07'))).toBe(false);
    expect(isNewImageModel(nb3, day('2026-12-08'))).toBe(true);
    expect(isNewImageModel(nb3, day('2027-02-05'))).toBe(true);
    expect(isNewImageModel(nb3, day('2027-02-06'))).toBe(false);
    expect(isNewImageModel({ releasedOn: '' }, CHECKED)).toBe(false);
  });

  it('a 2.1 comic hears about 3 while it is new; a retiring model\'s comic always hears what follows it; nobody else', () => {
    expect(newerModelFor('nano-banana-2.1', CHECKED)?.id).toBe('nano-banana-3');
    expect(newerModelFor('nano-banana-2.1', day('2027-06-01'))).toBeUndefined();
    expect(newerModelFor('nano-banana-legacy', day('2027-06-01'))?.id).toBe('nano-banana-3');
    for (const id of ['nano-banana-3', 'nano-banana-pro', 'gpt-image-2.6-sunburst', 'nope']) expect(newerModelFor(id, CHECKED), id).toBeUndefined();
    // With the owner's switch on 2.1, a 2.1 comic is offered nothing.
    setDefaultImageModel('nano-banana-2.1');
    expect(newerModelFor('nano-banana-2.1', CHECKED)).toBeUndefined();
  });
});

describe('the thinking a quote allows for', () => {
  it('only ever sends a level the route lists for the model', () => {
    // Read on the public pages THINKING_LEVELS names, on 2026-12-29. 'medium' is Google's word and OpenRouter does not
    // list it, so what a request asking OpenRouter for it would draw at is not on record anywhere.
    expect(THINKING_LEVELS.gemini.levels).toEqual(['minimal', 'medium', 'high']);
    expect(THINKING_LEVELS.openrouter.levels).toEqual(['minimal', 'high']);
    for (const [route, facts] of Object.entries(THINKING_LEVELS) as [ImageRoute, (typeof THINKING_LEVELS)[ImageRoute]][]) {
      expect(facts.levels, route).toContain(facts.defaultLevel);
      expect(Date.parse(facts.readOn), route).toBeGreaterThanOrEqual(day('2026-12-29'));
      for (const spec of IMAGE_MODELS) {
        const level = thinkingLevelFor(spec, route);
        if (level) expect(facts.levels, `${spec.id} on ${route}`).toContain(level);
      }
    }
  });

  it('is set on purpose for the newest model on every route it draws on, and quoted for both everyday models', () => {
    const nb3 = getImageModel('nano-banana-3')!;
    for (const route of Object.keys(nb3.routes) as ImageRoute[]) expect(thinkingLevelFor(nb3, route), route).toBe(THINKING_LEVELS[route].defaultLevel);
    expect(thinkingLevelFor(getImageModel('nano-banana-pro'), 'gemini')).toBeUndefined();
    for (const id of EVERYDAY_IMAGE_MODELS) expect(thinkingUsd(getImageModel(id)), id).toBeCloseTo(0.0075, 6);
    expect(IMAGE_MODELS.filter((m) => m.thinking).map((m) => m.id).sort()).toEqual([...EVERYDAY_IMAGE_MODELS].sort());
  });
});

describe('the Images workspace', () => {
  it('offers the everyday model first, then newest first, with GPT Image at its one size', () => {
    expect(workspaceModels(CHECKED).map((m) => m.id)).toEqual(['nano-banana-3', 'gpt-image-2.6-sunburst', 'gpt-image-2.6-flare', 'nano-banana-2.1']);
    expect(workspaceSizes(getImageModel('nano-banana-3')!)).toEqual(['1K', '2K', '4K']);
    expect(workspaceSizes(getImageModel('gpt-image-2.6-flare')!)).toEqual(['1K']);
    expect(standaloneModelId(getImageModel('gpt-image-2.6-flare')!)).toBe('openai/gpt-image-2.6-flare');
  });
  it('still answers an older copy of the app, and nothing it does not draw with', () => {
    expect(standaloneSpec('gemini-2.5-flash-image')?.id).toBe('nano-banana-legacy');
    for (const id of ['gemini-3-pro-image', 'openai/gpt-image-2', 'dall-e-3', '', 7]) expect(standaloneSpec(id)).toBeUndefined();
  });
});
