import { MAX_IMAGE_ATTACHMENTS } from './attachmentLimits.js';
import { byNewestModel, defaultImageModelId, getImageModel, type ImageModelSpec } from './comic/models.js';
import type { Resolution } from './comic/doc.js';
import { isShutDown } from './imageModelLifecycle.js';

export const IMAGE_RATIOS = ['1:1', '4:3', '3:4', '16:9', '9:16'] as const;
export type StandaloneRatio = typeof IMAGE_RATIOS[number];
export type ImageFormatChoice = StandaloneRatio | 'auto';

/** Translate unambiguous format requests. Leave other compositions up to the image model. */
export function suggestedImageRatio(brief: string): StandaloneRatio | undefined {
  const text = brief.toLowerCase();
  const matchedRatios = new Set([...text.matchAll(/\b(\d+)\s*[:×x]\s*(\d+)\b/g)].map(match => `${match[1]}:${match[2]}`));
  if (matchedRatios.size) {
    const explicit = IMAGE_RATIOS.filter(ratio => matchedRatios.has(ratio));
    return matchedRatios.size === 1 && explicit.length === 1 ? explicit[0] : undefined;
  }
  // A negated or conflicting description needs context. Pass it through to the model untouched.
  if (/\b(?:not|avoid|without|instead of)\s+(?:a |an |the )?(?:portrait|landscape|square|wide|tall|vertical|horizontal|panoram)/.test(text)) return undefined;
  const formats: Array<[StandaloneRatio, RegExp]> = [
    ['9:16', /\b(?:(?:phone|mobile|smartphone) (?:wallpaper|background)|(?:vertical|tall) (?:frame|format|composition)|instagram stor(?:y|ies))\b/],
    ['16:9', /\b(?:widescreen|panoram(?:a|ic)|desktop wallpaper|(?:wide|horizontal) (?:banner|frame|format|composition)|youtube thumbnail)\b/],
    ['1:1', /\b(?:album (?:art|cover)|square (?:image|canvas|format|composition))\b/],
    ['3:4', /\b(?:book (?:jacket|cover)|portrait (?:orientation|format|composition))\b/],
    ['4:3', /\blandscape (?:orientation|format|composition)\b/]
  ];
  const matches = formats.filter(([, pattern]) => pattern.test(text));
  return matches.length === 1 ? matches[0][0] : undefined;
}

/** What an older copy of the app asks for (Flash, three references at most). Never offered; answered until it shuts down. */
export const LEGACY_STANDALONE_MODEL = 'gemini-2.5-flash-image';
/** The registry models the Images workspace offers. */
const WORKSPACE_MODEL_IDS = ['nano-banana-3', 'nano-banana-2.1', 'gpt-image-2.6-sunburst', 'gpt-image-2.6-flare'];
export type WorkspaceSize = Extract<Resolution, '1K' | '2K' | '4K'>;
export const WORKSPACE_SIZES: readonly WorkspaceSize[] = ['1K', '2K', '4K'];
export const DEFAULT_WORKSPACE_SIZE: WorkspaceSize = '1K';

/** The id a model goes by on the wire: Google's own where it has one, else OpenRouter's. */
export const standaloneModelId = (spec: ImageModelSpec): string => spec.routes.gemini ?? spec.routes.openrouter ?? spec.id;

/** The models a new image can be made with today, the everyday one first, then newest first. */
export const workspaceModels = (now: number = Date.now()): ImageModelSpec[] =>
  WORKSPACE_MODEL_IDS.map((id) => getImageModel(id))
    .filter((spec): spec is ImageModelSpec => !!spec && spec.pickable && !isShutDown(standaloneModelId(spec), now))
    .sort((a, b) => Number(b.id === defaultImageModelId()) - Number(a.id === defaultImageModelId()) || byNewestModel(a, b));

/** The registry entry behind a requested id when this workspace can draw with it (Flash only for an older app). */
export const standaloneSpec = (model: unknown): ImageModelSpec | undefined => {
  const spec = typeof model === 'string' ? getImageModel(model) : undefined;
  return spec && (WORKSPACE_MODEL_IDS.includes(spec.id) || standaloneModelId(spec) === LEGACY_STANDALONE_MODEL) ? spec : undefined;
};

/** The sizes a model draws at here (GPT Image has one). */
export const workspaceSizes = (spec: ImageModelSpec): WorkspaceSize[] => {
  if (spec.fixedResolution || !spec.resolutions.length) return ['1K'];
  return WORKSPACE_SIZES.filter((size) => spec.resolutions.includes(size));
};

/** How many reference pictures reach the model as they are (more are combined into numbered sheets). */
export const standaloneReferenceSlots = (spec: ImageModelSpec): number => Math.min(MAX_IMAGE_REFS, spec.refs.total);
export const IMAGE_PROMPT_LIMIT = 4000;
export const MAX_IMAGE_REFS = MAX_IMAGE_ATTACHMENTS;
export const MAX_REF_BYTES = 2 * 1024 * 1024;
export const REF_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export interface StandaloneRoute {
  provider: 'gemini' | 'openrouter';
  payer: 'personal' | 'platform';
  model: string;
}

export interface SavedStandaloneImage {
  imageId: string;
  imageUrl: string;
  createdAt: string;
  width?: number;
  height?: number;
  provider?: StandaloneRoute['provider'];
  model?: string;
  byok?: boolean;
  apiMs?: number;
  saveMs?: number;
}

export interface StandaloneGallery {
  images: SavedStandaloneImage[];
  hasMore: boolean;
}
