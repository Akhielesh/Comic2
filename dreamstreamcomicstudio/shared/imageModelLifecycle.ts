// When image models stop working, and what takes their place (docs/MODEL_PROVIDERS.md § Image models).
//
// One dated list for the whole app: the comic studio's registry (shared/comic/models.ts), the Images workspace, chat's
// image tool, the legacy generator's saved settings and the server's environment settings all ask here before they use
// a model id. A model is NEVER offered, and never used as a default, on or after its shutdown date; a saved setting that
// still names one moves to `use` with one plain sentence. A comic is different: it is locked to the model that drew it,
// and nothing here ever re-points a lock (shared/comic/modelLock.ts).
//
// Dates are the vendors' own, read on their deprecation pages on RETIREMENTS_CHECKED_ON:
//   Google: aistudio.google.com/docs/deprecations     OpenAI: developers.openai.com/api/docs/deprecations
// `vendorReplacement` is what the vendor recommends; `use` is the model DreamStream serves instead. It is not always the
// cheaper one: where we hold the old price and the replacement costs more, the entry carries both (`costsMore`), the
// sentence says so, and imageModelLifecycle.test.ts checks the figures against the registry.

/** The day the vendors' deprecation pages were last read. */
export const RETIREMENTS_CHECKED_ON = '2026-12-28';

export interface ImageModelRetirement {
  /** The bare model id (no 'google/' or 'openai/' prefix). */
  id: string;
  name: string;
  vendor: 'google' | 'openai';
  /** The first day it no longer answers (UTC, YYYY-MM-DD). */
  shutdownOn: string;
  /** What the vendor recommends. */
  vendorReplacement: string;
  /** What DreamStream uses instead (a bare model id). */
  use: string;
  useName: string;
  /** The replacement costs more: provider USD for one 1K picture, before and now (thinking included). */
  costsMore?: { wasUsd: number; nowUsd: number };
}

const NB3 = { use: 'gemini-nano-banana-3', useName: 'Nano Banana 3' } as const;
const PRO = { use: 'gemini-3-pro-image', useName: 'Nano Banana Pro' } as const;
const FLARE = { use: 'gpt-image-2.6-flare', useName: 'GPT Image 2.6 Flare' } as const;
const SUNBURST = { use: 'gpt-image-2.6-sunburst', useName: 'GPT Image 2.6 Sunburst' } as const;

export const IMAGE_MODEL_RETIREMENTS: readonly ImageModelRetirement[] = [
  // Still answering, with a date.
  { id: 'gpt-image-2', name: 'GPT Image 2', vendor: 'openai', shutdownOn: '2027-02-10', vendorReplacement: 'gpt-image-2.6-sunburst or gpt-image-2.6-flare', ...SUNBURST },
  // Google names Flash Lite Image, which keeps no character on model, so ours is Nano Banana 3. That is the dearer
  // choice: with its thinking it is about $0.041 at 1K against $0.039 here and $0.034 for Lite, and it also draws 2K
  // ($0.058) and 4K ($0.121), sizes this one never had.
  { id: 'gemini-2.5-flash-image', name: 'Gemini 2.5 Flash Image', vendor: 'google', shutdownOn: '2027-03-15', vendorReplacement: 'gemini-3.1-flash-lite-image', ...NB3, costsMore: { wasUsd: 0.039, nowUsd: 0.0411 } },
  // Shut down.
  { id: 'gemini-3-pro-image-preview', name: 'Gemini 3 Pro Image preview', vendor: 'google', shutdownOn: '2026-06-25', vendorReplacement: 'gemini-3-pro-image', ...PRO },
  { id: 'gemini-3.1-flash-image-preview', name: 'Gemini 3.1 Flash Image preview', vendor: 'google', shutdownOn: '2026-06-25', vendorReplacement: 'gemini-nano-banana-3', ...NB3 },
  { id: 'gemini-2.5-flash-image-preview', name: 'Gemini 2.5 Flash Image preview', vendor: 'google', shutdownOn: '2026-01-15', vendorReplacement: 'gemini-nano-banana-3', ...NB3 },
  { id: 'gemini-2.0-flash-preview-image-generation', name: 'Gemini 2.0 Flash image preview', vendor: 'google', shutdownOn: '2025-11-14', vendorReplacement: 'gemini-nano-banana-3', ...NB3 },
  { id: 'imagen-4.0-generate-001', name: 'Imagen 4', vendor: 'google', shutdownOn: '2026-08-17', vendorReplacement: 'gemini-nano-banana-3', ...NB3 },
  { id: 'imagen-4.0-ultra-generate-001', name: 'Imagen 4 Ultra', vendor: 'google', shutdownOn: '2026-08-17', vendorReplacement: 'gemini-nano-banana-3', ...NB3 },
  { id: 'imagen-4.0-fast-generate-001', name: 'Imagen 4 Fast', vendor: 'google', shutdownOn: '2026-08-17', vendorReplacement: 'gemini-nano-banana-3', ...NB3 },
  { id: 'imagen-4.0-generate-preview-06-06', name: 'Imagen 4 preview', vendor: 'google', shutdownOn: '2026-02-17', vendorReplacement: 'gemini-nano-banana-3', ...NB3 },
  { id: 'imagen-4.0-ultra-generate-preview-06-06', name: 'Imagen 4 Ultra preview', vendor: 'google', shutdownOn: '2026-02-17', vendorReplacement: 'gemini-nano-banana-3', ...NB3 },
  { id: 'imagen-3.0-generate-002', name: 'Imagen 3', vendor: 'google', shutdownOn: '2025-11-10', vendorReplacement: 'gemini-nano-banana-3', ...NB3 },
  { id: 'gpt-image-1', name: 'GPT Image 1', vendor: 'openai', shutdownOn: '2026-10-23', vendorReplacement: 'gpt-image-2.5-sunburst or gpt-image-2.5-flare', ...FLARE },
  { id: 'gpt-image-1-mini', name: 'GPT Image 1 Mini', vendor: 'openai', shutdownOn: '2026-12-01', vendorReplacement: 'gpt-image-2.6-sunburst or gpt-image-2.6-flare', ...FLARE },
  { id: 'gpt-image-1.5', name: 'GPT Image 1.5', vendor: 'openai', shutdownOn: '2026-12-01', vendorReplacement: 'gpt-image-2.6-sunburst or gpt-image-2.6-flare', ...FLARE },
  { id: 'chatgpt-image-latest', name: 'ChatGPT Image', vendor: 'openai', shutdownOn: '2026-12-01', vendorReplacement: 'gpt-image-2.6-sunburst or gpt-image-2.6-flare', ...FLARE },
  { id: 'dall-e-3', name: 'DALL-E 3', vendor: 'openai', shutdownOn: '2026-05-12', vendorReplacement: 'the image generation guide', ...FLARE },
  { id: 'dall-e-2', name: 'DALL-E 2', vendor: 'openai', shutdownOn: '2026-05-12', vendorReplacement: 'the image generation guide', ...FLARE }
];

const PREFIX_RE = /^(google|openai|models)\//;
/** 'google/gemini-2.5-flash-image' → 'gemini-2.5-flash-image' (and 'gpt-image-2-2026-04-21' → 'gpt-image-2'). */
const bareId = (id: string): string =>
  id
    .trim()
    .toLowerCase()
    .replace(PREFIX_RE, '')
    .replace(/-20\d{2}-\d{2}-\d{2}$/, '');

const byId = new Map(IMAGE_MODEL_RETIREMENTS.map((r) => [r.id, r] as const));

/** The retirement on record for a model id in any of its spellings, or undefined (no shutdown date announced). */
export const imageModelRetirement = (id: string | null | undefined): ImageModelRetirement | undefined => (id ? byId.get(bareId(id)) : undefined);

const startOf = (day: string): number => Date.parse(`${day}T00:00:00Z`);

/** True from the vendor's shutdown day on: the model no longer answers. */
export const isShutDown = (id: string | null | undefined, now: number = Date.now()): boolean => {
  const r = imageModelRetirement(id);
  return !!r && now >= startOf(r.shutdownOn);
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** '2027-03-15' → 'March 15, 2027'. */
export const dayWords = (day: string): string => {
  const [y, m, d] = day.split('-').map(Number);
  return `${MONTHS[(m || 1) - 1]} ${d}, ${y}`;
};

/** "Google shuts it down on March 15, 2027." / "OpenAI shut it down on October 23, 2026." */
export const retirementWords = (r: ImageModelRetirement, now: number = Date.now()): string =>
  `${r.vendor === 'google' ? 'Google' : 'OpenAI'} ${now >= startOf(r.shutdownOn) ? 'shut' : 'shuts'} it down on ${dayWords(r.shutdownOn)}.`;

export interface LiveImageModel {
  /** The id to use, in the spelling it was given (a 'google/' prefix is kept). */
  id: string;
  /** Set when the saved id was shut down and this is its replacement. */
  movedFrom?: ImageModelRetirement;
  /** One plain sentence or two for the person, with `movedFrom`. Never a money figure: everybody may read it. */
  note?: string;
  /** The prices behind "costs more" in `note`. Only for somebody who is shown dollars (services/costDisplay.ts). */
  priceNote?: string;
}

const dollars = (usd: number): string => `$${usd.toFixed(3)}`;

/**
 * The model a saved setting really means today: itself, or its replacement once the vendor shut it down. The one place a
 * setting is moved; never used on a comic's lock.
 */
export const liveImageModelId = (id: string, now: number = Date.now()): LiveImageModel => {
  const r = imageModelRetirement(id);
  if (!r || !isShutDown(id, now)) return { id };
  const prefix = PREFIX_RE.exec(id.trim().toLowerCase())?.[0] ?? '';
  const note = `${r.name} was shut down on ${dayWords(r.shutdownOn)}. New images use ${r.useName}${r.costsMore ? ', which costs more' : ''}.`;
  if (!r.costsMore) return { id: `${prefix}${r.use}`, movedFrom: r, note };
  const priceNote = `A 1K image is about ${dollars(r.costsMore.nowUsd)}. It was ${dollars(r.costsMore.wasUsd)}. Larger sizes cost more.`;
  return { id: `${prefix}${r.use}`, movedFrom: r, note, priceNote };
};
