// The owner's switch for the everyday image model (env COMIC_DEFAULT_IMAGE_MODEL; docs/infrastructure/ENV_MATRIX.md).
//
// New comics and new images start on the built-in default (shared/comic/models.ts BUILT_IN_DEFAULT_IMAGE_MODEL). Setting
// the variable to `nano-banana-2.1` puts them back on the model before it, without a code change. Only an everyday model
// that is still served is accepted, so a typo, a dearer model or one that was shut down never becomes what everybody
// draws with. The client learns the choice from the price sheet. A comic that has been drawn keeps its own model.

import { IMAGE_MODEL, OPENROUTER_IMAGE_MODEL } from '../config.js';
import { logger } from '../lib/logger.js';
import { defaultImageModelId, getImageModel, setDefaultImageModel } from '../../../shared/comic/models.js';
import { liveImageModelId, type LiveImageModel } from '../../../shared/imageModelLifecycle.js';

export const applyDefaultImageModel = (value: string | undefined = process.env.COMIC_DEFAULT_IMAGE_MODEL): string => {
  const wanted = (value || '').trim();
  const ok = setDefaultImageModel(wanted || undefined);
  if (wanted && !ok) logger.warn('comic_default_image_model_ignored', { wanted: wanted.slice(0, 60), using: defaultImageModelId() });
  return defaultImageModelId();
};

/**
 * What an image request draws with when it goes to Google directly: the model it names, else GEMINI_IMAGE_MODEL, else the
 * default. One its vendor has shut down moves to the replacement on record, with a sentence that says so.
 */
export const geminiImageModelId = (requested?: string): LiveImageModel =>
  liveImageModelId(requested || IMAGE_MODEL || getImageModel(defaultImageModelId())!.routes.gemini!);

/** The same through OpenRouter (OPENROUTER_IMAGE_MODEL). */
export const openRouterImageModelId = (requested?: string): LiveImageModel =>
  liveImageModelId(requested || OPENROUTER_IMAGE_MODEL || getImageModel(defaultImageModelId())!.routes.openrouter!);
