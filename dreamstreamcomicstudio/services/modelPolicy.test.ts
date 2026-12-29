// IMAGE_MODEL is written out in modelPolicy.ts to keep the image model catalogue out of every page's first load, so
// this holds it to the catalogue: a new everyday model changes both, or this fails.

import { describe, expect, it } from 'vitest';
import { BUILT_IN_DEFAULT_IMAGE_MODEL, getImageModel } from '../shared/comic/models';
import { IMAGE_MODEL } from './modelPolicy';

describe('the everyday image model', () => {
  it('is the comic studio’s own default, under the id Google serves it by', () => {
    expect(getImageModel(BUILT_IN_DEFAULT_IMAGE_MODEL)?.routes.gemini).toBe(IMAGE_MODEL);
  });
});
