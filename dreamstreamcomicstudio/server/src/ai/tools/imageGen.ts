// generate_image — BYOK image generation as an agent tool.
//
// Uses the END USER's own image-generation account keys (req.apiKeys: Gemini / Ideogram / Flux-Pixazo / OpenAI / xAI / OpenRouter,
// resolved by middleware/keys.ts from X-*-Key headers), so generation runs "through their accounts".
// Built PER-REQUEST with the resolved keys (like the swarm tool) — never a global tool — so a key is
// never baked into the registry. Mirrors the exact provider calls the /api/image route uses.

import type { ChatTool, ToolExecResult } from './types.js';
import { generateGeminiImage } from '../image.js';
import { generateIdeogramImage } from '../ideogram.js';
import { generateFluxImage } from '../flux.js';
import { getProvider, resolveProviderContext } from '../gateway.js';
import { logger } from '../../lib/logger.js';
import { connectorPrivacyActive } from '../privacy/scope.js';
import { createImageGenerator, isModelRefusal } from '../../comic/imageClient.js';
import { defaultImageModelId, getImageModel, gptImageSize, previousEverydayModel, thinkingLevelFor, type ImageModelSpec } from '../../../../shared/comic/models.js';
import type { AspectRatio } from '../../../../shared/comic/doc.js';
import { liveImageModelId } from '../../../../shared/imageModelLifecycle.js';
import { IMAGE_RATIOS, workspaceModels } from '../../../../shared/standaloneImage.js';
import { nextRoutesCard, pictureKeyStep, pictureStep } from '../capability/nextRoutes.js';

export interface ImageKeys {
  geminiKey?: string | null;
  ideogramKey?: string | null;
  pixazoKey?: string | null;
  /** OpenAI image generation (GPT Image 2.6) when the user has connected an OpenAI key. */
  openaiKey?: string | null;
  /** xAI image generation (grok-2-image) when the user has connected an xAI key. */
  xaiKey?: string | null;
  /** The user's own OpenRouter key: Nano Banana and GPT Image. Tried after every direct key, so nobody's provider changes. */
  openrouterKey?: string | null;
}

export const imageGenAvailable = (k: ImageKeys): boolean =>
  Boolean(k.geminiKey || k.ideogramKey || k.pixazoKey || k.openaiKey || k.xaiKey || k.openrouterKey);

// Default image model per direct provider (OpenAI-compatible /images/generations).
// A setting that names a model OpenAI has shut down (GPT Image 1, DALL-E) moves to its replacement, and the answer says so.
const openAiImageModel = () => liveImageModelId(process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2.6-flare');
/** Medium: a clear picture at a known price ($0.044 to $0.047 of output). Left out, OpenAI would choose the level itself. */
const OPENAI_IMAGE_QUALITY = 'medium';
/** GPT Image can take a couple of minutes on a busy scene. */
const OPENAI_IMAGE_TIMEOUT_MS = 180_000;
const XAI_IMAGE_MODEL = process.env.XAI_IMAGE_MODEL || 'grok-2-image';

const ASPECTS = new Set(['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3']);

/** Why a picture could not be made, in the ways the person can act on. 'declined': the vendor will not draw what it says. */
export type ImageFailureKind = 'declined' | 'refused' | 'credit' | 'busy';

const FAILURE_WORDS: Record<Exclude<ImageFailureKind, 'declined'>, string> = {
  refused: 'it was refused',
  credit: 'it is out of credit',
  busy: 'the service is busy'
};

const CREDIT_RE = /\b402\b|credit|quota|billing|insufficient|payment|balance|spending limit|key limit/i;
/** What turns a 429 into an empty balance rather than a wait. */
const CREDIT_429_RE = /insufficient_quota|billing|credit/i;
/** The content was turned down, not the key: another try or another button asks for the same thing again. */
const DECLINED_RE = /content.?(?:policy|filter|moderat)|safety|moderat|flagged|prohibited|blocklist|block.?reason|nsfw|sexual|violen/i;
const REFUSED_RE =
  /refus|reject|safety|content.?policy|moderation|blocked|prohibited|invalid[^.]{0,20}key|api key not valid|unauthori[sz]ed|forbidden|permission|not allowed/i;

const httpStatus = (value: unknown): number | undefined => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 100 && n < 600 ? n : undefined;
};

/**
 * The vendor's HTTP status of a failure: `.vendorStatus` (vendorHttpError; its `.status` is our
 * own mapped answer), else a tagged `.status`, else the code in "failed: NNN" / "failed (NNN …)".
 */
const statusOfFailure = (err: unknown, message: string): number | undefined => {
  const e = err as { status?: unknown; vendorStatus?: unknown } | undefined;
  const tagged = httpStatus(e?.vendorStatus) ?? httpStatus(e?.status);
  if (tagged !== undefined) return tagged;
  const m = /failed:?\s*\(?(\d{3})\b/i.exec(message);
  return m ? Number(m[1]) : undefined;
};

/** Sort a provider failure into declined / refused / out of credit / busy. Never reads more than the class. */
export const imageFailureKind = (err: unknown): ImageFailureKind => {
  const message = String((err as Error | undefined)?.message ?? err ?? '');
  const status = statusOfFailure(err, message);
  // A 429 is a wait ("Rate limit exceeded", Gemini's "check quota"), unless it names an empty balance.
  if (status === 429) return CREDIT_429_RE.test(message) ? 'credit' : 'busy';
  if (status === 402 || CREDIT_RE.test(message)) return 'credit';
  if (status !== 401 && (status === undefined || status < 500) && DECLINED_RE.test(message)) return 'declined';
  if (status === 400 || status === 401 || status === 403 || REFUSED_RE.test(message)) return 'refused';
  return 'busy';
};

/**
 * The one sentence a failed picture returns. Fixed per class: the raw error can carry a vendor's
 * echo of the key or its own wording, and this text goes back to the model and the chat.
 */
export const imageFailureSentence = (vendor: string, kind: ImageFailureKind): string =>
  kind === 'declined'
    ? `That picture was not made: ${vendor} does not draw what it describes. Describe it differently, or ask for another picture.`
    : `That picture couldn't be made with your ${vendor} key: ${FAILURE_WORDS[kind]}. Try again, or pick another picture model.`;

/** The models a person can ask for by name here, by registry id. */
const namedModels = (): ImageModelSpec[] => workspaceModels();

const drawOpenAi = async (key: string, model: string, prompt: string, aspect: string): Promise<string> => {
  const gpt = /^gpt-image-/.test(model);
  const { w, h } = gptImageSize(aspect as AspectRatio);
  return (
    await getProvider('openai').generateImage(
      gpt
        ? { model, prompt, size: `${w}x${h}`, quality: OPENAI_IMAGE_QUALITY, timeoutMs: OPENAI_IMAGE_TIMEOUT_MS }
        : { model, prompt: `${prompt}\n\n(Aspect ratio: ${aspect})` },
      resolveProviderContext(key, 'openai')
    )
  ).imageDataUrl;
};

/**
 * One picture through the person's own OpenRouter key: one request, no retry behind their back. Nano Banana goes through
 * the chat's own provider, which refuses data collection on a connected-account turn; GPT Image needs OpenRouter's
 * Images API, which has no such rule here, so on those turns it is not called at all.
 */
const drawOpenRouter = async (key: string, spec: ImageModelSpec, prompt: string, aspect: string): Promise<string> => {
  if (spec.api?.openrouter !== 'images') {
    return (
      await getProvider('openrouter').generateImage(
        { model: spec.routes.openrouter!, prompt, aspectRatio: aspect, imageSize: '1K', thinkingLevel: thinkingLevelFor(spec, 'openrouter'), retries: 1, timeoutMs: spec.timeoutMs },
        resolveProviderContext(key, 'openrouter')
      )
    ).imageDataUrl;
  }
  return (
    await createImageGenerator({ openrouter: { key, byok: true } })({
      spec,
      prompt,
      aspect: aspect as AspectRatio,
      resolution: '1K',
      references: [],
      singleRequest: true
    })
  ).dataUrl;
};

/**
 * The everyday model on a Google key, stepping back to the one before it when Google does not serve the newest to this
 * key yet. The refusal is free and the older model costs the same, so nothing is asked; the answer says which one drew.
 */
const drawGemini = async (key: string, prompt: string, aspect: string, named?: ImageModelSpec): Promise<{ dataUrl?: string; note?: string }> => {
  try {
    const drawn = await generateGeminiImage(key, prompt, aspect, '1K', [], named?.routes.gemini);
    return { dataUrl: drawn.dataUrl };
  } catch (err) {
    const newest = getImageModel(defaultImageModelId())!;
    const before = named || process.env.GEMINI_IMAGE_MODEL ? undefined : previousEverydayModel(newest.id);
    const message = String((err as Error | undefined)?.message ?? '');
    if (!before || !isModelRefusal(statusOfFailure(err, message), message)) throw err;
    const drawn = await generateGeminiImage(key, prompt, aspect, '1K', [], before.routes.gemini);
    return { dataUrl: drawn.dataUrl, note: `${newest.nickname} isn't available with this key yet, so ${before.nickname} drew it. It costs no more.` };
  }
};

/** Build the per-request generate_image tool bound to the user's image keys. */
export const makeImageTool = (keys: ImageKeys): ChatTool => ({
  name: 'generate_image',
  description:
    "Generate a real image from a text prompt using the user's own image-generation account (BYOK: Gemini / Ideogram / Flux / OpenAI / xAI / OpenRouter). Use for illustrations, hero/cover images, icons, OG/share images, or to replace placeholder art with real visuals. Be descriptive (subject, style, palette, mood). The image is shown to the user.",
  parameters: {
    type: 'object',
    properties: {
      prompt: { type: 'string', description: 'What to generate — describe subject, style, palette and mood.' },
      aspectRatio: { type: 'string', description: 'One of 1:1, 16:9, 9:16, 4:3, 3:4, 3:2, 2:3 (default 1:1).' },
      model: { type: 'string', enum: namedModels().map((spec) => spec.id), description: 'Only when the user names a picture model. Leave it out otherwise.' },
    },
    required: ['prompt'],
  },
  execute: async (args): Promise<ToolExecResult> => {
    const prompt = String(args?.prompt || '').trim();
    if (!prompt) return { content: 'Provide a prompt describing the image to generate.', failure: 'input' };
    const aspectRatio = ASPECTS.has(String(args?.aspectRatio)) ? String(args.aspectRatio) : '1:1';
    // When it cannot be drawn this way, the same picture goes on a button that draws it on their tap, price first.
    const onTap = pictureStep(prompt, aspectRatio);
    let provider = '';
    // The company whose key the person saved (Settings names them this way).
    let vendor = '';
    let note = '';
    const named = namedModels().find((spec) => spec.id === args?.model);
    const googleKey = named && !named.routes.gemini ? undefined : keys.geminiKey;
    const openAiKey = named && named.vendor !== 'openai' ? undefined : keys.openaiKey;
    if (named && !googleKey && !openAiKey && !keys.openrouterKey) {
      const wants = named.vendor === 'openai' ? 'an OpenAI or OpenRouter key' : 'a Gemini or OpenRouter key';
      return {
        content: `${named.nickname} needs ${wants}. Add one in Settings, or ask for a picture without naming a model.`,
        failure: 'not_configured',
        nextStep: { ...onTap, routes: [...onTap.routes, ...pictureKeyStep().routes] },
        notice: { level: 'warn', message: `${named.nickname} needs ${wants}`, fix: 'Add the key in Settings → API Configuration.' }
      };
    }
    if (named && !googleKey && !openAiKey && named.api?.openrouter === 'images' && connectorPrivacyActive()) {
      return { content: `${named.nickname} can't be used while this chat reads your connected accounts. Ask for a picture without naming a model, or start a new chat.`, failure: 'not_configured', nextStep: onTap };
    }
    try {
      let dataUrl: string | undefined;
      if (googleKey) {
        provider = 'Gemini';
        vendor = 'Google';
        const drawn = await drawGemini(googleKey, prompt, aspectRatio, named);
        dataUrl = drawn.dataUrl;
        note = drawn.note ?? '';
      } else if (named && openAiKey) {
        provider = named.nickname;
        vendor = 'OpenAI';
        dataUrl = await drawOpenAi(openAiKey, named.id, prompt, aspectRatio);
      } else if (named && keys.openrouterKey) {
        provider = named.nickname;
        vendor = 'OpenRouter';
        dataUrl = await drawOpenRouter(keys.openrouterKey, named, prompt, aspectRatio);
      } else if (keys.ideogramKey) {
        provider = 'Ideogram';
        vendor = 'Ideogram';
        dataUrl = (await generateIdeogramImage(keys.ideogramKey, { prompt, aspectRatio, resolution: '1024x1024' })).dataUrl;
      } else if (keys.pixazoKey) {
        provider = 'Flux';
        vendor = 'Pixazo';
        dataUrl = (await generateFluxImage(keys.pixazoKey, { prompt, aspectRatio, resolution: '1024x1024' })).dataUrl;
      } else if (keys.openaiKey) {
        provider = 'OpenAI';
        vendor = 'OpenAI';
        const live = openAiImageModel();
        note = live.note ?? '';
        dataUrl = await drawOpenAi(keys.openaiKey, live.id, prompt, aspectRatio);
      } else if (keys.xaiKey) {
        provider = 'xAI';
        vendor = 'xAI';
        dataUrl = (await getProvider('xai').generateImage(
          { model: XAI_IMAGE_MODEL, prompt: `${prompt}\n\n(Aspect ratio: ${aspectRatio})` },
          resolveProviderContext(keys.xaiKey, 'xai')
        )).imageDataUrl;
      } else if (keys.openrouterKey) {
        const spec = getImageModel(defaultImageModelId())!;
        provider = spec.nickname;
        vendor = 'OpenRouter';
        dataUrl = await drawOpenRouter(keys.openrouterKey, spec, prompt, aspectRatio);
      } else {
        return {
          content: 'No image-generation key is configured for your account. Add a Gemini, Ideogram, Flux/Pixazo, OpenAI, xAI or OpenRouter key in Settings to generate images.',
          failure: 'not_configured',
          nextStep: { ...onTap, routes: [...onTap.routes, ...pictureKeyStep().routes] },
          notice: { level: 'warn', message: 'No image-generation key', fix: 'Add an image key in Settings → API Configuration.' },
        };
      }
      if (!dataUrl) return { content: 'Image generation returned no image — try a more specific prompt.', failure: 'empty', nextStep: onTap };
      return {
        content: `Generated a ${aspectRatio} image with ${provider} for: "${prompt.slice(0, 120)}". It is shown to the user.${note ? ` ${note}` : ''}`,
        images: [{ url: dataUrl, title: prompt.slice(0, 80), source: provider }],
      };
    } catch (err) {
      const kind = imageFailureKind(err);
      // The class and status only: the raw message stays out of the log line and the chat.
      logger.warn('chat_image_tool_failed', { vendor, kind, status: statusOfFailure(err, String((err as Error)?.message ?? '')) ?? null });
      const said = imageFailureSentence(vendor || 'image', kind);
      if (kind === 'declined') {
        // No draw button: it would send the same words again. Changing them is the person's to do.
        return { content: `${said}\nTell them so in a line. Do not send this picture again and do not offer a button for it.`, summary: said, failure: 'input' };
      }
      return { content: said, failure: 'provider', nextStep: onTap };
    }
  },
});

/** Tool name, for the client allowlist + catalog. */
export const IMAGE_TOOL_NAME = 'generate_image';

/** The button that draws on the person's tap (offer_picture). */
export const OFFER_PICTURE_TOOL_NAME = 'offer_picture';

/**
 * How a new picture is made on this turn. 'draw' needs the person's own key and a turn that may spend it: not while
 * they are on free models only, and not on a turn that reads their connected accounts, where the words sent could carry
 * something from them (there the person sees the words before anything is sent). Otherwise a button draws it on their
 * tap, with the price said first. A picture the platform would pay for is never drawn from a chat turn: the turn's hold
 * does not cover it.
 */
export const pictureWay = (p: { ownKeys: ImageKeys; freeOnly: boolean; connected: boolean }): 'draw' | 'offer' =>
  imageGenAvailable(p.ownKeys) && !p.freeOnly && !p.connected ? 'draw' : 'offer';

/**
 * Puts a draw button in the chat. Runs no model and spends nothing; the drawing starts on the tap. `mayDraw`: whether
 * this account has the picture studio the button draws in, asked only when a picture is.
 */
export const makeOfferPictureTool = (mayDraw: () => Promise<boolean>): ChatTool => ({
  name: OFFER_PICTURE_TOOL_NAME,
  description:
    'Put a "Draw it" button in the chat for the new picture the person asked for. It draws when they tap, with the price shown first. Use it for any request to draw, paint, illustrate or generate a picture, logo, poster or wallpaper. Write a full brief: subject, setting, style, light, mood. Not for finding existing photos (image_search) and not for charts.',
  parameters: {
    type: 'object',
    properties: {
      prompt: { type: 'string', description: 'The brief for the picture, complete on its own.' },
      aspectRatio: { type: 'string', enum: [...IMAGE_RATIOS], description: 'Only when the person said or clearly needs a shape.' }
    },
    required: ['prompt']
  },
  execute: async (args): Promise<ToolExecResult> => {
    const prompt = String(args?.prompt || '').trim();
    if (!prompt) return { content: 'Provide a prompt that describes the picture.', failure: 'input' };
    const aspect = (IMAGE_RATIOS as readonly string[]).includes(String(args?.aspectRatio)) ? String(args.aspectRatio) : undefined;
    const open = await mayDraw().catch(() => true);
    const card = nextRoutesCard([open ? pictureStep(prompt, aspect) : pictureKeyStep()]);
    if (!open) {
      return {
        content: 'Drawing here needs the person\'s own image key. A card that opens the right settings page is shown. Say that in one line, and offer image_search if existing pictures would do.',
        artifacts: card ? [card] : []
      };
    }
    return {
      content: 'A button that draws this picture is shown, with its price. Nothing is drawn yet. Say in one line that a tap draws it, and offer one change they may want. Do not say the picture is ready.',
      artifacts: card ? [card] : []
    };
  }
});
