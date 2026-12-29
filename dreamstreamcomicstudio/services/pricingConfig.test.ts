// The classic Studio's price rows for its everyday image models are written out in pricingConfig.ts to keep the image
// model catalogue out of every page's first load, so this holds them to the catalogue: a price that changes there
// changes here too, or this fails. An estimate never reads under what a picture can cost.

import { describe, expect, it } from 'vitest';
import { getImageModel, imagePriceUsd } from '../shared/comic/models';
import { IMAGE_MODEL } from './modelPolicy';
import { DEFAULT_PRICING_CONFIG, NANO_BANANA_21_MODEL } from './pricingConfig';

describe('the classic price rows', () => {
  it.each([IMAGE_MODEL, NANO_BANANA_21_MODEL])('%s costs what the catalogue says for a 2K picture', (id) => {
    expect(DEFAULT_PRICING_CONFIG.models[id].imagePerOutput).toBe(imagePriceUsd(getImageModel(id)!, '2K'));
  });
});
