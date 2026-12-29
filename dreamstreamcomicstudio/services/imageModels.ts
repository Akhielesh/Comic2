import type { ImageModelDefinition, ImageProviderId } from '../types';
import { liveImageModelId } from '../shared/imageModelLifecycle';
import { IMAGE_MODEL, isProPlanTier } from './modelPolicy';

export const FLUX_SCHNELL_MODEL_ID = 'pixazo/flux-1-schnell';
export const GEMINI_IMAGE_MODEL_ID = IMAGE_MODEL;
export const NANO_BANANA_21_MODEL_ID = 'gemini-nano-banana-2.1';
export const NANO_BANANA_PRO_MODEL_ID = 'gemini-3-pro-image';
export const IDEOGRAM_V2_MODEL_ID = 'ideogram/ideogram-v2';
export const IDEOGRAM_V2_TURBO_MODEL_ID = 'ideogram/ideogram-v2-turbo';

export const IMAGE_PROVIDER_LOCK: ImageProviderId | null = null;
// Nano Banana is the documented default for panels/covers. The user's own selection
// (Settings → API & Models, or the Models page) always wins over this; nothing in the
// UI offers the legacy Pixazo Flux fallback anymore (FLUX_SCHNELL_MODEL_ID survives
// only as fluxService's internal id).
export const DEFAULT_IMAGE_PROVIDER: ImageProviderId = 'gemini';

export const IMAGE_MODELS: ImageModelDefinition[] = [
  {
    id: GEMINI_IMAGE_MODEL_ID,
    label: 'Nano Banana 3',
    provider: 'gemini',
    supportsReferences: true,
    supportsAspectRatio: true,
    defaultSteps: 1
  },
  {
    id: NANO_BANANA_21_MODEL_ID,
    label: 'Nano Banana 2.1',
    provider: 'gemini',
    supportsReferences: true,
    supportsAspectRatio: true,
    defaultSteps: 1
  },
  {
    id: NANO_BANANA_PRO_MODEL_ID,
    label: 'Nano Banana Pro',
    provider: 'gemini',
    supportsReferences: true,
    supportsAspectRatio: true,
    defaultSteps: 1,
    minimumPlanTier: 'pro'
  },
  {
    id: IDEOGRAM_V2_MODEL_ID,
    label: 'Ideogram 2.0',
    provider: 'ideogram',
    supportsReferences: false,
    supportsAspectRatio: true,
    defaultSteps: 1
  },
  {
    id: IDEOGRAM_V2_TURBO_MODEL_ID,
    label: 'Ideogram 2.0 Turbo',
    provider: 'ideogram',
    supportsReferences: false,
    supportsAspectRatio: true,
    defaultSteps: 1
  }
];

/**
 * No longer offered. A saved setting that names one keeps it for as long as its vendor serves it, and so does a project
 * whose panels it drew (services/projectImageModel.ts reads that from the project's record; nothing else pins it).
 */
const KEPT_IMAGE_MODELS: ImageModelDefinition[] = [
  {
    id: 'gemini-2.5-flash-image',
    label: 'Gemini 2.5 Flash Image',
    provider: 'gemini',
    supportsReferences: true,
    supportsAspectRatio: true,
    defaultSteps: 1
  }
];

export const isImageModelAllowedForPlan = (modelId: string, planTier?: string | null) => {
  const model = getImageModelById(modelId);
  if (!model) return false;
  if (model.minimumPlanTier === 'pro') {
    return isProPlanTier(planTier);
  }
  return true;
};

export const getAllowedImageModelsForPlan = (planTier?: string | null) =>
  IMAGE_MODELS.filter((model) => isImageModelAllowedForPlan(model.id, planTier));

export const getDefaultImageModelForPlan = (planTier?: string | null) => {
  const allowed = getAllowedImageModelsForPlan(planTier);
  if (!allowed.length) return IMAGE_MODELS[0];
  // Nano Banana for every tier — the user's explicit model selection always wins upstream.
  return allowed.find((model) => model.id === GEMINI_IMAGE_MODEL_ID) || allowed[0];
};

export const getImageModelByProvider = (provider: ImageProviderId) =>
  IMAGE_MODELS.find((model) => model.provider === provider) || IMAGE_MODELS[0];

/** The model an id means today: one its vendor has shut down gives its replacement (shared/imageModelLifecycle.ts). */
export const getImageModelById = (modelId: string) => {
  const { id } = liveImageModelId(modelId);
  return [...IMAGE_MODELS, ...KEPT_IMAGE_MODELS].find((model) => model.id === id);
};

export const getDefaultImageModelByProvider = (provider: ImageProviderId) =>
  IMAGE_MODELS.find((model) => model.provider === provider) || IMAGE_MODELS[0];
