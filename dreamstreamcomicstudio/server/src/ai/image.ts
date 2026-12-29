import { Modality, type ThinkingLevel } from '@google/genai';
import { ImageGenerateResponse } from '../../../apiTypes.js';
import { createClient } from './client.js';
import { buildUsage } from './usage.js';
import { IMAGE_REQUEST_TIMEOUT_MS } from '../config.js';
import { geminiImageModelId } from '../comic/defaultModel.js';
import { geminiCallUsd } from '../comic/imageClient.js';
import { getImageModel, isEverydayImageModel, thinkingLevelFor } from '../../../shared/comic/models.js';
import { withRetry, withTimeout, nowMs } from './utils.js';

const isGeminiImageModel = (model: string) => model.startsWith('gemini-');
const supportsImageSize = (model: string) => model.includes('3-pro-image') || isEverydayImageModel(model);
/** The longest one of these requests may take: a model with its own limit on record can think past the general one. */
const requestTimeoutMs = (model: string) =>
  isEverydayImageModel(model) ? Math.max(IMAGE_REQUEST_TIMEOUT_MS, Math.min(200_000, getImageModel(model)?.timeoutMs ?? 0)) : IMAGE_REQUEST_TIMEOUT_MS;

const getMimeTypeFromDataUrl = (dataUrl: string, fallback: string) => {
  const match = dataUrl.match(/^data:(.*?);base64,/);
  return match?.[1] || fallback;
};

const fileToGenerativePart = (dataUrl: string, fallbackMime: string) => ({
  inlineData: {
    data: dataUrl.split(',')[1],
    mimeType: getMimeTypeFromDataUrl(dataUrl, fallbackMime)
  }
});


type GeminiInlineData = {
  data?: string;
  mimeType?: string;
};

type GeminiContentPart = {
  thought?: boolean;
  text?: string;
  inlineData?: GeminiInlineData;
};

type GeminiCandidate = {
  content?: { parts?: GeminiContentPart[] };
  finishReason?: string;
  finishMessage?: string;
};

type GeminiPromptFeedback = {
  blockReason?: string;
};

type GeminiUsageMetadata = Record<string, unknown>;

type GeminiGenerateContentResponse = {
  candidates?: GeminiCandidate[];
  promptFeedback?: GeminiPromptFeedback;
  usageMetadata?: GeminiUsageMetadata;
};

type ErrorWithMessage = { message?: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isGeminiContentPart = (value: unknown): value is GeminiContentPart => {
  if (!isRecord(value)) return false;
  const inlineData = value.inlineData;
  if (inlineData !== undefined && !isRecord(inlineData)) return false;
  return true;
};

const toGeminiGenerateContentResponse = (value: unknown): GeminiGenerateContentResponse => {
  if (!isRecord(value)) return {};
  const candidates = Array.isArray(value.candidates)
    ? value.candidates.filter((candidate): candidate is GeminiCandidate => isRecord(candidate))
    : undefined;
  const promptFeedback = isRecord(value.promptFeedback) ? value.promptFeedback as GeminiPromptFeedback : undefined;
  const usageMetadata = isRecord(value.usageMetadata) ? value.usageMetadata : undefined;
  return {
    candidates,
    promptFeedback,
    usageMetadata
  };
};

const isInvalidArgumentError = (err: unknown) => {
  const message = String((isRecord(err) ? (err as ErrorWithMessage).message : err) || '');
  return message.includes('INVALID_ARGUMENT') || message.toLowerCase().includes('invalid argument');
};

export const generateGeminiImage = async (
  apiKey: string,
  prompt: string,
  aspectRatio: string,
  resolution: string,
  referenceImages: string[] = [],
  modelId?: string,
  options: { singleRequest?: boolean } = {}
): Promise<ImageGenerateResponse> => {
  const ai = createClient(apiKey);
  const hasReferences = referenceImages.length > 0;
  const effectiveModel = geminiImageModelId(modelId).id;
  const spec = getImageModel(effectiveModel);
  const level = thinkingLevelFor(spec, 'gemini');
  const timeoutMs = requestTimeoutMs(effectiveModel);

  const imageSize = supportsImageSize(effectiveModel) ? resolution : undefined;
  const shouldUseGenerateContent = hasReferences || isGeminiImageModel(effectiveModel);
  const responseModalities = isGeminiImageModel(effectiveModel)
    ? [Modality.TEXT, Modality.IMAGE]
    : [Modality.IMAGE];

  const requestStart = nowMs();

  if (!shouldUseGenerateContent) {
    const response = await withRetry(
      () => withTimeout(
        ai.models.generateImages({
          model: effectiveModel,
          prompt,
          config: {
            ...(options.singleRequest ? { abortSignal: AbortSignal.timeout(timeoutMs) } : {}),
            numberOfImages: 1,
            aspectRatio,
            ...(imageSize ? { imageSize } : {})
          }
        }),
        timeoutMs,
        'Image generation'
      ),
      options.singleRequest ? 1 : 2,
      2000,
      'Generate Image'
    );

    const apiMs = Math.round(nowMs() - requestStart);
    const generated = response.generatedImages?.[0];
    const imageBytes = generated?.image?.imageBytes;
    if (!imageBytes) {
      const reason = generated?.raiFilteredReason ? `raiFilteredReason=${generated.raiFilteredReason}` : null;
      throw new Error(`Image generation returned no image.${reason ? ` ${reason}` : ''}`);
    }
    const mimeType = generated?.image?.mimeType || 'image/png';
    const dataUrl = `data:${mimeType};base64,${imageBytes}`;
    return {
      dataUrl,
      mimeType,
      prompt,
      usage: buildUsage(prompt, undefined, undefined),
      model: effectiveModel,
      timings: { apiMs, totalMs: apiMs }
    };
  }

  const textPart = { text: prompt };
  const imageParts = referenceImages.map((img) => fileToGenerativePart(img, 'image/jpeg'));

  const requestImage = (imageConfig?: { aspectRatio?: string; imageSize?: string }) => {
    const config: { responseModalities: Modality[]; imageConfig?: { aspectRatio?: string; imageSize?: string }; thinkingConfig?: { thinkingLevel: ThinkingLevel }; abortSignal?: AbortSignal } = {
      ...(options.singleRequest ? { abortSignal: AbortSignal.timeout(timeoutMs) } : {}),
      responseModalities,
      // Set on purpose, never left to a default that may move (shared/comic/models.ts ImageThinking).
      ...(level ? { thinkingConfig: { thinkingLevel: level.toUpperCase() as ThinkingLevel } } : {})
    };
    if (imageConfig && Object.keys(imageConfig).length > 0) {
      config.imageConfig = imageConfig;
    }
    return withRetry(
      () => withTimeout(
        ai.models.generateContent({
          model: effectiveModel,
          contents: [
            {
              role: 'user',
              parts: [textPart, ...imageParts]
            }
          ],
          config
        }),
        timeoutMs,
        'Image generation'
      ),
      options.singleRequest ? 1 : 2,
      2000,
      'Generate Image'
    );
  };

  const configsToTry: Array<{ aspectRatio?: string; imageSize?: string } | undefined> = [];
  const baseConfig = {
    ...(aspectRatio ? { aspectRatio } : {}),
    ...(imageSize ? { imageSize } : {})
  };
  if (Object.keys(baseConfig).length > 0) configsToTry.push(baseConfig);
  if (!options.singleRequest && !isEverydayImageModel(effectiveModel) && aspectRatio && !configsToTry.some((cfg) => cfg?.aspectRatio === aspectRatio && !cfg?.imageSize)) {
    configsToTry.push({ aspectRatio });
  }
  if (!configsToTry.length || (!options.singleRequest && !isEverydayImageModel(effectiveModel))) configsToTry.push(undefined);

  let response: GeminiGenerateContentResponse | undefined;
  let lastError: unknown;

  for (const cfg of configsToTry) {
    try {
      response = toGeminiGenerateContentResponse(await requestImage(cfg));
      break;
    } catch (err) {
      if (isInvalidArgumentError(err)) {
        lastError = err;
        continue;
      }
      throw err;
    }
  }
  if (!response) {
    throw lastError || new Error('Image generation failed with no response.');
  }

  const apiMs = Math.round(nowMs() - requestStart);
  const candidate = response.candidates?.[0];
  const parts = (candidate?.content?.parts || []).filter(isGeminiContentPart);
  // Thinking image models can send draft images before the final artwork.
  const inlinePart = parts.find((part) => !part.thought && part.inlineData?.data && (!part.inlineData.mimeType || part.inlineData.mimeType.startsWith('image/')));

  if (!inlinePart?.inlineData?.data) {
    const finishReason = candidate?.finishReason || candidate?.finishMessage;
    const blockReason = response.promptFeedback?.blockReason;
    const responseText = parts.filter(part => !part.thought).map((part) => part.text).filter((text): text is string => typeof text === 'string').join(' ').trim();
    const details = [
      finishReason ? `finishReason=${finishReason}` : null,
      blockReason ? `blockReason=${blockReason}` : null,
      responseText ? `text=${responseText.slice(0, 200)}` : null
    ].filter(Boolean).join(' | ');
    const message = details
      ? `Image generation returned no image. ${details}`
      : 'Image generation returned no image.';
    throw new Error(message);
  }

  const mimeType = inlinePart.inlineData?.mimeType || 'image/png';
  const dataUrl = `data:${mimeType};base64,${inlinePart.inlineData.data}`;

  return {
    dataUrl,
    mimeType,
    prompt,
    // Google reports tokens, not a price: what this call cost at the model's own rates, thinking included.
    usage: buildUsage(prompt, undefined, response.usageMetadata && spec ? { ...response.usageMetadata, costUsd: geminiCallUsd(spec, response.usageMetadata) } : response.usageMetadata),
    model: effectiveModel,
    timings: { apiMs, totalMs: apiMs },
  };
};
