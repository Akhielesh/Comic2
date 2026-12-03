// Auto takes pictures (fx-chatmodels, code-chat-auto-no-images): Auto reports vision when a model it may pick from
// reads images, and a turn that carries a picture is sent to one of them even when its words never say "image".
// Synthetic catalog entries.
import { describe, expect, it } from 'vitest';
import type { CatalogModel } from './modelCatalog';
import { deriveAutoFeatures, deriveModelFeatures } from './chatFeatures';
import { recommendModels } from './chatSuggest';

const model = (id: string, over: Partial<CatalogModel> = {}): CatalogModel =>
  ({
    id,
    name: id,
    source: 'openrouter',
    contextLength: 400_000,
    inputModalities: ['text'],
    outputModalities: ['text'],
    supportedParameters: ['tools'],
    pricing: { promptPerToken: 0.000001, completionPerToken: 0.000002, imagePerImage: 0, requestFlat: 0 },
    isFree: false,
    costClass: 'paid',
    supportsImageOutput: false,
    supportsImageInput: false,
    supportsJsonOutput: false,
    roles: [],
    costBand: 'low',
    drawbacks: [],
    possibilities: [],
    ...over
  }) as unknown as CatalogModel;

const TEXT = model('vendor/long-text');
const SEES = model('vendor/sees', { supportsImageInput: true, inputModalities: ['text', 'image'], contextLength: 32_000 });
const DRAWS = model('vendor/draws', { supportsImageOutput: true, supportsImageInput: true });

describe('Auto features', () => {
  it('can take pictures when a chat model it may pick reads images', () => {
    expect(deriveModelFeatures(null).vision).toBe(false);
    expect(deriveAutoFeatures([TEXT, SEES]).vision).toBe(true);
  });

  it('cannot when none does (an image generator is not a chat model)', () => {
    expect(deriveAutoFeatures([TEXT]).vision).toBe(false);
    expect(deriveAutoFeatures([TEXT, DRAWS]).vision).toBe(false);
    expect(deriveAutoFeatures([]).vision).toBe(false);
  });

  it('keeps the rest of the no-model defaults (no reasoning control in Auto)', () => {
    const auto = deriveAutoFeatures([SEES]);
    expect(auto).toEqual({ ...deriveModelFeatures(null), vision: true });
  });
});

describe('recommendModels with a picture', () => {
  it('a plain question prefers the long-context text model', () => {
    expect(recommendModels('summarize this', [TEXT, SEES], 1)[0].model.id).toBe(TEXT.id);
  });

  it('the same words with a picture attached go to the model that can see it', () => {
    const [best] = recommendModels('summarize this', [TEXT, SEES], 1, { vision: true });
    expect(best.model.id).toBe(SEES.id);
    expect(best.reasons).toContain('can read images you attach');
  });
});
