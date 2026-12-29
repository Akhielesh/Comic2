import { post, get, ApiError } from './apiClient';
import {
  AnalyzeScriptRequest,
  AnalyzeScriptResponse,
  StoryOutlineRequest,
  StoryOutlineResponse,
  StoryDraftRequest,
  StoryDraftResponse,
  StoryToolRequest,
  StoryToolResponse,
  ExtractWorldRequest,
  ExtractWorldResponse,
  PanelBreakdownRequest,
  PanelBreakdownResponse,
  LayoutAnalysisRequest,
  LayoutAnalysisResponse,
  ImageGenerateRequest,
  ImageGenerateResponse,
  ContinuitySummaryRequest,
  ContinuitySummaryResponse,
  ContinuityAuditRequest,
  ContinuityAuditResponse,
  SystemStatusResponse,
  SystemDiagnosticsResponse,
  SystemVersionResponse,
  AssistantMessage,
  UniversalAssistantRequest,
  UniversalAssistantResponse
} from '../apiTypes';
import { GenerationArtifact, Character, Item, Location, ContinuityBible, SceneContinuityBinding } from '../types';
import { saveArtifact, saveImage, saveTestImage, getImageUrl, getTestImageUrl, getImageDataUrl, createSystemNotification } from './db';
import { IMAGE_TEXT_BLOCKER, NO_TEXT_IN_IMAGE, TEXT_MODEL, IMAGE_MODEL } from './modelPolicy';
import { cropImageToRatio } from './imageUtils';
import { getImageModel } from '../shared/comic/models';
import { updateDebugState } from './debugStore';
import { getAllModelKeys, getDefaultTextModel, getModelSpecificKey } from './appSettings';
import { getActiveKeyForUse, recordKeyUsage } from './apiKeys';
import { getSelectedImageModel, getSelectedImageSource, isTrulyFreeModelId } from './modelSelection';
import { groundWorldEntities } from './worldGrounding';
import { WORLD_EXTRACTION_CONTRACT_VERSION } from '../shared/contracts/worldExtraction';

// --- Generic Helper ---

const recordArtifact = async (artifact: Omit<GenerationArtifact, 'id'>) => {
  try {
    await saveArtifact({ id: crypto.randomUUID(), ...artifact });
  } catch (e) {
    console.warn('Failed to record artifact', e);
  }
};

const handleGeminiError = (label: string, error: unknown) => {
  const message = error instanceof ApiError ? error.message : String(error);
  updateDebugState('gemini', { lastError: message, lastRequestType: label, lastRequestAt: Date.now() });
  throw error;
};

const getActiveTextModel = (): string => getDefaultTextModel();
const LEGACY_WORLD_CONTRACT_VERSION = 0;
const SYSTEM_VERSION_CACHE_MS = 5 * 60_000;
let systemVersionCache: { value: SystemVersionResponse; fetchedAt: number } | null = null;
let legacyWorldContractWarningShown = false;
const FRONTEND_GIT_SHA = String(import.meta.env.VITE_APP_GIT_SHA || '').trim() || 'unknown';

export type DeploymentParityStatus = {
  frontendGitSha: string;
  backendGitSha: string;
  contractVersion: number;
  requiredContractVersion: number;
  mismatch: boolean;
};

const buildUnknownSystemVersion = (): SystemVersionResponse => ({
  appVersion: 'unknown',
  gitSha: 'unknown',
  buildTimestamp: new Date(0).toISOString(),
  worldExtractionContractVersion: LEGACY_WORLD_CONTRACT_VERSION
});

const fetchSystemVersion = async (): Promise<SystemVersionResponse> => {
  try {
    return await get<SystemVersionResponse>('/api/system/version');
  } catch (error) {
    const message = error instanceof ApiError ? `${error.status} ${error.message}` : String(error);
    console.warn(`[SYSTEM_VERSION_CHECK] Falling back to legacy contract mode: ${message}`);
    return buildUnknownSystemVersion();
  }
};

const getCachedSystemVersion = async (): Promise<SystemVersionResponse> => {
  const now = Date.now();
  if (systemVersionCache && (now - systemVersionCache.fetchedAt) < SYSTEM_VERSION_CACHE_MS) {
    return systemVersionCache.value;
  }
  const value = await fetchSystemVersion();
  systemVersionCache = { value, fetchedAt: now };
  return value;
};

const getActiveTextApiKey = (): string | undefined => {
  const preferredModel = getActiveTextModel();
  const exact = getModelSpecificKey(preferredModel);
  if (exact) return exact;
  const fallback = getModelSpecificKey(TEXT_MODEL);
  if (fallback) return fallback;
  const anyGemini = Object.entries(getAllModelKeys()).find(([modelId, key]) =>
    modelId.toLowerCase().includes('gemini') && !!key
  );
  return anyGemini?.[1] || undefined;
};

const isInvalidGeminiKeyError = (error: unknown): boolean => {
  if (!(error instanceof ApiError)) return false;
  const detailText = typeof error.details === 'string' ? error.details : JSON.stringify(error.details || {});
  const combined = `${error.message} ${detailText}`.toLowerCase();
  return combined.includes('api key not valid') || combined.includes('api_key_invalid');
};

const isUnsupportedTextModelError = (error: unknown): boolean => {
  if (!(error instanceof ApiError)) return false;
  const detailText = typeof error.details === 'string' ? error.details : JSON.stringify(error.details || {});
  const combined = `${error.message} ${detailText}`.toLowerCase();
  return (
    combined.includes('models/') &&
    (combined.includes('not found') || combined.includes('not supported')) &&
    combined.includes('generatecontent')
  );
};

const withTextKeyFallback = async <T>(call: (apiKey: string | undefined, modelId: string) => Promise<T>): Promise<T> => {
  const preferredKey = getActiveTextApiKey();
  const requestedModelId = getActiveTextModel();
  const fallbackModelId = TEXT_MODEL;

  const tryWithModelAndKey = (apiKey: string | undefined, modelId: string) => call(apiKey, modelId);

  try {
    return await tryWithModelAndKey(preferredKey, requestedModelId);
  } catch (firstError) {
    if (isInvalidGeminiKeyError(firstError)) {
      try {
        return await tryWithModelAndKey(undefined, requestedModelId);
      } catch (secondError) {
        if (isUnsupportedTextModelError(secondError) && requestedModelId !== fallbackModelId) {
          return tryWithModelAndKey(undefined, fallbackModelId);
        }
        throw secondError;
      }
    }

    if (isUnsupportedTextModelError(firstError) && requestedModelId !== fallbackModelId) {
      try {
        return await tryWithModelAndKey(preferredKey, fallbackModelId);
      } catch (secondError) {
        if (isInvalidGeminiKeyError(secondError)) {
          return tryWithModelAndKey(undefined, fallbackModelId);
        }
        throw secondError;
      }
    }

    throw firstError;
  }
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const isRetryableTextError = (error: unknown): boolean => {
  if (error instanceof ApiError) {
    if ([408, 429, 500, 502, 503, 504].includes(error.status)) return true;
    if (error.status === 401) {
      const detailText = typeof error.details === 'string' ? error.details : JSON.stringify(error.details || {});
      const combined = `${error.message} ${detailText}`.toLowerCase();
      return (
        combined.includes('missing authorization header') ||
        combined.includes('invalid or expired token') ||
        combined.includes('auth provider unavailable')
      );
    }
    return false;
  }
  const text = String(error || '').toLowerCase();
  return text.includes('failed to fetch') || text.includes('networkerror') || text.includes('load failed');
};

const withTextRetry = async <T>(
  call: () => Promise<T>,
  options?: { attempts?: number; delayMs?: number }
): Promise<T> => {
  const attempts = Math.max(1, options?.attempts ?? 2);
  const delayMs = Math.max(100, options?.delayMs ?? 350);
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await call();
    } catch (error) {
      lastError = error;
      if (!isRetryableTextError(error) || attempt >= attempts) {
        throw error;
      }
      await sleep(delayMs * attempt);
    }
  }

  throw lastError ?? new Error('Text request failed');
};

/**
 * Generic wrapper for Gemini API calls to handle timing, debug state, and artifact recording.
 */
async function safeGeminiCall<TRes extends {
  model?: string;
  usage?: { promptTokens?: number; candidatesTokens?: number; totalTokens?: number };
  prompt?: string;
  responseText?: string;
  timings?: { apiMs?: number; saveMs?: number; totalMs?: number }
}>(
  label: string,
  projectId: string | undefined,
  artifactType: 'text' | 'image' | 'system',
  artifactStage: string,
  fn: () => Promise<TRes>,
  errorPrompt?: string
): Promise<TRes> {
  updateDebugState('gemini', { lastRequestAt: Date.now(), lastRequestType: label, lastError: undefined });
  const startPerf = performance.now();
  try {
    const response = await fn();
    if (projectId) {
      const diagnostics = (response as unknown as { diagnostics?: unknown }).diagnostics;
      void recordArtifact({
        projectId,
        timestamp: Date.now(),
        type: artifactType,
        provider: 'gemini',
        model: response.model || TEXT_MODEL,
        stage: artifactStage,
        prompt: response.prompt || '',
        responseText: response.responseText,
        usage: response.usage,
        success: true,
        timings: { ...(response.timings || {}), durationMs: Math.round(performance.now() - startPerf) },
        meta: diagnostics ? { diagnostics } : undefined
      });
    }
    return response;
  } catch (e) {
    if (projectId) {
      void recordArtifact({
        projectId,
        timestamp: Date.now(),
        type: artifactType,
        provider: 'gemini',
        model: TEXT_MODEL,
        stage: artifactStage,
        prompt: errorPrompt || '',
        success: false,
        error: (e as Error)?.message || String(e),
        timings: { durationMs: Math.round(performance.now() - startPerf) }
      });
    }
    handleGeminiError(label, e);
    throw e;
  }
}

// --- Exported Functions ---

export const checkSystemStatus = async (): Promise<SystemStatusResponse> => {
  try {
    return await get<SystemStatusResponse>('/api/system/status');
  } catch (e) {
    handleGeminiError('system_status', e);
    return { status: 'error', message: String(e) };
  }
};

export const checkSystemDiagnostics = async (): Promise<SystemDiagnosticsResponse> => {
  try {
    return await get<SystemDiagnosticsResponse>('/api/system/diagnostics');
  } catch (e) {
    handleGeminiError('system_diagnostics', e);
    return { status: 'error', geminiKeyPresent: false, pixazoKeyPresent: false, message: String(e) };
  }
};

export const checkSystemVersion = async (): Promise<SystemVersionResponse> => {
  return getCachedSystemVersion();
};

export const checkDeploymentParity = async (): Promise<DeploymentParityStatus> => {
  const version = await getCachedSystemVersion();
  const backendGitSha = String(version.gitSha || 'unknown').trim() || 'unknown';
  const mismatch = (
    FRONTEND_GIT_SHA !== 'unknown'
    && backendGitSha !== 'unknown'
    && FRONTEND_GIT_SHA !== backendGitSha
  );

  return {
    frontendGitSha: FRONTEND_GIT_SHA,
    backendGitSha,
    contractVersion: Number(version.worldExtractionContractVersion || 0),
    requiredContractVersion: WORLD_EXTRACTION_CONTRACT_VERSION,
    mismatch
  };
};

export const queryUniversalAssistant = async (
  message: string,
  history: AssistantMessage[] = [],
  context?: UniversalAssistantRequest['context'],
  options?: { signal?: AbortSignal; expectedAccountId?: string }
): Promise<UniversalAssistantResponse> => {
  updateDebugState('gemini', { lastRequestAt: Date.now(), lastRequestType: 'assistant_chat', lastError: undefined });
  try {
    return await withTextKeyFallback((apiKey, modelId) =>
      post<UniversalAssistantRequest, UniversalAssistantResponse>(
        '/api/assistant/chat',
        { message, history, context },
        { apiKey, modelId, ...options }
      )
    );
  } catch (e) {
    handleGeminiError('assistant_chat', e);
    throw e;
  }
};

export const analyzeScript = async (script: string, projectId?: string) => {
  const response = await analyzeScriptDetailed(script, projectId);
  return response.scenes;
};

export const analyzeScriptDetailed = async (script: string, projectId?: string, signal?: AbortSignal, creativeDirection?: string) => {
  const response = await safeGeminiCall(
    'analyze_script',
    projectId,
    'text',
    'script',
    async () => withTextRetry(
      () => withTextKeyFallback((apiKey, modelId) =>
        post<AnalyzeScriptRequest, AnalyzeScriptResponse>('/api/text/analyze-script', { script, creativeDirection }, { apiKey, modelId, stage: 'analyze_script', signal })
      ),
      { attempts: 2, delayMs: 350 }
    ),
    script
  );
  return response;
};

export const generateStoryOutline = async (inputs: StoryOutlineRequest, projectId?: string) => {
  const response = await safeGeminiCall(
    'story_outline',
    projectId,
    'text',
    'story_outline',
    async () => withTextKeyFallback((apiKey, modelId) =>
      post<StoryOutlineRequest, StoryOutlineResponse>('/api/text/story-outline', inputs, { apiKey, modelId })
    ),
    JSON.stringify(inputs)
  );
  return response.outline || '';
};

export const generateScriptDraft = async (inputs: StoryDraftRequest, projectId?: string) => {
  const response = await safeGeminiCall(
    'story_draft',
    projectId,
    'text',
    'story_draft',
    async () => withTextKeyFallback((apiKey, modelId) =>
      post<StoryDraftRequest, StoryDraftResponse>('/api/text/story-draft', inputs, { apiKey, modelId })
    ),
    JSON.stringify(inputs)
  );
  return response.script || '';
};

export const extractWorldDetails = async (
  scenes: ExtractWorldRequest['scenes'],
  projectId?: string,
  script?: string,
  creativeDirection?: string
) => {
  if (!scenes || scenes.length === 0) {
    return {
      characters: [],
      items: [],
      locations: [],
      diagnostics: {
        input_scene_count: 0,
        entity_counts: { characters: 0, items: 0, locations: 0 },
        filtered_entity_count: 0,
        dropped_entities: [],
        ungrounded_characters_dropped: 0
      }
    };
  }
  if (!script || !script.trim()) {
    throw new Error('Script is required for world extraction.');
  }
  const systemVersion = await getCachedSystemVersion();
  const backendContractVersion = systemVersion.worldExtractionContractVersion;
  const useLegacyFallback = backendContractVersion < WORLD_EXTRACTION_CONTRACT_VERSION;
  if (useLegacyFallback && !legacyWorldContractWarningShown) {
    legacyWorldContractWarningShown = true;
    console.warn(
      `[WORLD_EXTRACTION] Backend contract v${backendContractVersion} is older than required v${WORLD_EXTRACTION_CONTRACT_VERSION}. Applying client-side grounding fallback.`
    );
  }

  const response = await safeGeminiCall(
    'extract_world',
    projectId,
    'text',
    'world',
    async () => withTextKeyFallback((apiKey, modelId) =>
      post<ExtractWorldRequest, ExtractWorldResponse>('/api/text/extract-world', { scenes, script: script.trim(), creativeDirection }, { apiKey, modelId, stage: 'extract_world' })
    ),
    scenes.map(s => s.synopsis || s.rawText).join('\n')
  );
  let characters = response.characters;
  let items = response.items;
  let locations = response.locations;
  let diagnostics = response.diagnostics;

  if (useLegacyFallback) {
    const grounded = groundWorldEntities({
      scenes,
      script,
      characters: response.characters,
      items: response.items,
      locations: response.locations
    });

    characters = grounded.characters;
    items = grounded.items;
    locations = grounded.locations;
    diagnostics = grounded.diagnostics;

    if (grounded.diagnostics.dropped_entities.length > 0) {
      console.warn('[WORLD_EXTRACTION] Client-side fallback dropped ungrounded entities.', {
        droppedCount: grounded.diagnostics.dropped_entities.length,
        backendContractVersion
      });
      updateDebugState('gemini', {
        lastRequestAt: Date.now(),
        lastRequestType: 'extract_world_fallback'
      });
      if (projectId) {
        void recordArtifact({
          projectId,
          timestamp: Date.now(),
          type: 'text',
          provider: 'gemini',
          model: response.model || TEXT_MODEL,
          stage: 'world_fallback_filter',
          prompt: 'Client-side world extraction grounding fallback',
          responseText: JSON.stringify(grounded.diagnostics),
          success: true,
          meta: {
            backendContractVersion,
            requiredContractVersion: WORLD_EXTRACTION_CONTRACT_VERSION,
            backendDiagnostics: response.diagnostics,
            fallbackDiagnostics: grounded.diagnostics
          }
        });
      }
    }
  }

  return {
    characters,
    items,
    locations,
    diagnostics
  };
};

export const generatePanelBreakdown = async (
  scene: PanelBreakdownRequest['scene'],
  style: PanelBreakdownRequest['style'],
  layoutType: PanelBreakdownRequest['layoutType'],
  projectId?: string,
  panelCount: number = 3,
  options?: {
    stage?: string;
    abortSignal?: AbortSignal;
    continuitySummary?: string;
    continuityBible?: ContinuityBible;
    sceneBindings?: SceneContinuityBinding[];
    previousPanelContext?: Array<{ panelId?: string; sceneId?: number; description: string; dialogue?: string }>;
    creativeDirection?: string;
  }
) => {
  const response = await safeGeminiCall(
    'panel_breakdown',
    projectId,
    'text',
    options?.stage || 'preview',
    async () => withTextKeyFallback((apiKey, modelId) =>
      post<PanelBreakdownRequest, PanelBreakdownResponse>('/api/text/panel-breakdown', {
        scene,
        style,
        layoutType,
        panelCount,
        stage: options?.stage,
        continuitySummary: options?.continuitySummary,
        continuityBible: options?.continuityBible,
        sceneBindings: options?.sceneBindings,
        previousPanelContext: options?.previousPanelContext,
        creativeDirection: options?.creativeDirection
      }, { signal: options?.abortSignal, apiKey, modelId, stage: 'panel_breakdown' })
    ),
    scene?.synopsis || scene?.rawText || ''
  );
  return response.panels || [];
};

export const runContinuityAudit = async (
  payload: ContinuityAuditRequest,
  projectId?: string
) => {
  const response = await safeGeminiCall(
    'continuity_audit',
    projectId,
    'text',
    'continuity_audit',
    async () => withTextKeyFallback((apiKey, modelId) =>
      post<ContinuityAuditRequest, ContinuityAuditResponse>(
        '/api/text/continuity-audit',
        payload,
        { apiKey, modelId, stage: 'continuity_audit' }
      )
    ),
    JSON.stringify(payload.panels || [])
  );
  return response;
};

export const analyzeLayoutFromImages = async (images: string[], projectId?: string) => {
  const response = await safeGeminiCall(
    'analyze_layout',
    projectId,
    'text',
    'layout',
    async () => withTextKeyFallback((apiKey, modelId) =>
      post<LayoutAnalysisRequest, LayoutAnalysisResponse>('/api/vision/analyze-layout', { images }, { apiKey, modelId })
    ),
    'Analyze layout'
  );
  return response.description || 'Could not analyze layout.';
};

export const generateImage = async (
  prompt: string,
  aspectRatio: ImageGenerateRequest['aspectRatio'] = '1:1',
  resolution: ImageGenerateRequest['resolution'] = '1K',
  referenceImageIds: string[] = [],
  projectId?: string,
  options?: {
    abortSignal?: AbortSignal;
    stage?: string;
    cropToRatio?: string;
    storage?: 'project' | 'test';
    meta?: Record<string, unknown>;
    modelId?: string;
    continuitySensitive?: boolean;
    requiredReferences?: boolean;
    lockedModelId?: string;
    keepsProjectModel?: boolean;
  }
) => {
  // Special handling for generateImage since it has unique artifact fields (images) and logic
  updateDebugState('gemini', { lastRequestAt: Date.now(), lastRequestType: 'generate_image', lastError: undefined });
  // Covers are the one stage where in-image text IS the design (title masthead,
  // tagline, issue badge — real comic trade dress). Everything else stays text-free.
  const allowTextInImage = options?.stage === 'cover';
  const finalPrompt = NO_TEXT_IN_IMAGE && !allowTextInImage ? `${prompt}\n\n${IMAGE_TEXT_BLOCKER}` : prompt;
  const startPerf = performance.now();
  const targetModel = options?.modelId || IMAGE_MODEL;
  const artifactMeta = options?.meta || {};
  const referenceCount = Number(artifactMeta.referenceCount);
  const fallbackOccurred = Boolean(artifactMeta.fallbackOccurred);
  const fallbackFromModel = typeof artifactMeta.fallbackFromModel === 'string' ? artifactMeta.fallbackFromModel : undefined;
  const fallbackToModel = typeof artifactMeta.fallbackToModel === 'string' ? artifactMeta.fallbackToModel : undefined;
  const styleLockUsed = Boolean(artifactMeta.styleLockUsed);
  const artifactReferenceIds = referenceImageIds.map((ref, index) =>
    ref.startsWith('data:image/') ? `inline-reference-${index + 1}` : ref
  );

  try {
    const referenceDataUrls = await Promise.all(referenceImageIds.map((id) =>
      id.startsWith('data:image/') ? id : getImageDataUrl(id)
    ));
    const validReferenceImages = referenceDataUrls.filter((img): img is string => !!img);
    const modelSpecificKey = getModelSpecificKey(targetModel);
    const storageMode = options?.storage || 'project';
    const requestBody: ImageGenerateRequest = {
      prompt: finalPrompt,
      aspectRatio,
      resolution,
      referenceImages: validReferenceImages,
      stage: options?.stage,
      projectId,
      storage: storageMode,
      cropToRatio: options?.cropToRatio,
      model: targetModel
    };

    // Pipeline cutover: when the user has a BYOK OpenRouter key, route real panel/
    // cover generation through the unified gateway (their key, their account).
    // Falls back to the legacy Gemini path when no OpenRouter key is configured.
    const { key: activeOpenRouterKey, blocked: openRouterBlocked } = getActiveKeyForUse('openrouter');
    // Truly-free models ($0, ':free') are exempt from the per-key USD limit — they cost nothing.
    const imageModelIsFree = isTrulyFreeModelId(getSelectedImageModel());
    if (openRouterBlocked && !imageModelIsFree) {
      throw new Error(
        `Your active OpenRouter key "${activeOpenRouterKey?.label}" has reached its monthly usage limit. ` +
        'Switch to another key, raise the limit in Settings → API Configuration, or pick a free (:free) model.'
      );
    }
    // No OpenRouter key configured → fall back to the legacy Gemini path.
    const useOpenRouter = Boolean(activeOpenRouterKey);
    // When the user picked an NVIDIA image model (free FLUX/SDXL etc.), route to NVIDIA's
    // OpenAI-compatible image endpoint instead. X-Nvidia-Key is attached by apiClient.
    const { key: activeNvidiaKey } = getActiveKeyForUse('nvidia');
    const useNvidia = getSelectedImageSource() === 'nvidia' && Boolean(activeNvidiaKey);
    let response: ImageGenerateResponse;
    if (useNvidia) {
      response = await post<ImageGenerateRequest, ImageGenerateResponse>(
        '/api/image/nvidia',
        { ...requestBody, model: getSelectedImageModel() || undefined },
        { signal: options?.abortSignal }
      );
      const nvUsd =
        (response as { billing?: { settled?: { providerCostUsd?: number } } }).billing?.settled?.providerCostUsd
        ?? (response as { usage?: { providerCostUsd?: number } }).usage?.providerCostUsd
        ?? 0;
      // Never charge a key's spend counter for a truly-free model, even if a cost slips through.
      if (nvUsd > 0 && !imageModelIsFree) recordKeyUsage('nvidia', nvUsd);
    } else if (useOpenRouter) {
      // Send the user's chosen OpenRouter image model. When none is selected, a project that keeps the model it was
      // drawn with names that one; otherwise omit it and the server falls back to its configured default image model
      // (NOT a free auto-pick).
      // The X-OpenRouter-Key header is attached automatically by apiClient.
      const keptModel = options?.keepsProjectModel && targetModel === options.lockedModelId ? getImageModel(targetModel)?.routes.openrouter : undefined;
      response = await post<ImageGenerateRequest, ImageGenerateResponse>(
        '/api/image/openrouter',
        { ...requestBody, model: getSelectedImageModel() || keptModel },
        { signal: options?.abortSignal }
      );
      // Attribute the real provider cost to the active OpenRouter key (per-key usage).
      const usedUsd =
        (response as { billing?: { settled?: { providerCostUsd?: number } } }).billing?.settled?.providerCostUsd
        ?? (response as { usage?: { providerCostUsd?: number } }).usage?.providerCostUsd
        ?? 0;
      // Truly-free models ($0 / ':free') never count against the key's spend limit.
      if (usedUsd > 0 && !imageModelIsFree) recordKeyUsage('openrouter', usedUsd);
    } else {
      try {
        response = await post<ImageGenerateRequest, ImageGenerateResponse>(
          '/api/image/gemini',
          requestBody,
          { signal: options?.abortSignal, apiKey: modelSpecificKey || undefined }
        );
      } catch (error) {
        // If a model-specific key is invalid, retry with default Gemini key from local storage.
        if (modelSpecificKey && isInvalidGeminiKeyError(error)) {
          response = await post<ImageGenerateRequest, ImageGenerateResponse>(
            '/api/image/gemini',
            requestBody,
            { signal: options?.abortSignal }
          );
        } else {
          throw error;
        }
      }
    }

    // Honor-strictly policy: if the server had to override the requested image model
    // (e.g. the catalog says it can't output images), make that visible to the user.
    if (response.modelDowngrade?.from && response.modelDowngrade.from !== response.modelDowngrade.to) {
      void createSystemNotification(
        `Image model "${response.modelDowngrade.from}" couldn't be used (${response.modelDowngrade.reason || 'unsupported for image output'}). Generated with "${response.modelDowngrade.to}" instead.`,
        projectId ? { projectId, stage: options?.stage } : undefined
      ).catch(() => { /* notification is best-effort */ });
    }

    // The model it was asked for was shut down, so its replacement drew it. The server's sentence says so.
    if (response.modelNote) {
      void createSystemNotification(response.modelNote, projectId ? { projectId, stage: options?.stage } : undefined).catch(() => { /* best-effort */ });
    }

    let imageId = response.imageId;
    let imageUrl = response.imageUrl;

    if (!imageId || !imageUrl || storageMode === 'test') {
      let dataUrl = response.dataUrl;
      if (!dataUrl) {
        throw new Error('Image generation response did not include image payload.');
      }
      if (options?.cropToRatio) {
        dataUrl = await cropImageToRatio(dataUrl, options.cropToRatio);
      }
      imageId = storageMode === 'test' ? await saveTestImage(dataUrl) : await saveImage(dataUrl);
      imageUrl = storageMode === 'test'
        ? (await getTestImageUrl(imageId)) || dataUrl
        : (await getImageUrl(imageId)) || dataUrl;
    }

    if (projectId) {
      void recordArtifact({
        projectId,
        timestamp: Date.now(),
        type: 'image',
        provider: 'gemini',
        model: response.model || 'gemini-image',
        stage: options?.stage || 'generation',
        prompt: response.prompt,
        inputImageIds: artifactReferenceIds,
        outputImageId: imageId,
        aspectRatio,
        resolution,
        success: true,
        timings: { ...response.timings, durationMs: Math.round(performance.now() - startPerf) },
        meta: options?.meta,
        usage: response.usage,
        referenceCount: Number.isFinite(referenceCount) ? referenceCount : undefined,
        fallbackOccurred,
        fallbackFromModel,
        fallbackToModel,
        styleLockUsed
      });
    }

    return { imageId, imageUrl, timings: response.timings };
  } catch (e) {
    if (projectId) {
      void recordArtifact({
        projectId,
        timestamp: Date.now(),
        type: 'image',
        provider: 'gemini',
        model: targetModel,
        stage: options?.stage || 'generation',
        prompt: finalPrompt,
        inputImageIds: artifactReferenceIds,
        aspectRatio,
        resolution,
        success: false,
        error: (e as Error)?.message || String(e),
        timings: { durationMs: Math.round(performance.now() - startPerf) },
        meta: options?.meta,
        referenceCount: Number.isFinite(referenceCount) ? referenceCount : undefined,
        fallbackOccurred,
        fallbackFromModel,
        fallbackToModel,
        styleLockUsed
      });
    }
    handleGeminiError('generate_image', e);
    throw e;
  }
};

const runStoryTool = async (
  script: string,
  instruction: string,
  history: AssistantMessage[] = []
): Promise<string> => {
  updateDebugState('gemini', { lastRequestAt: Date.now(), lastRequestType: 'story_tool', lastError: undefined });
  try {
    // Same retry posture as analyze-script: one timeout on a slow free model must not
    // surface as a dead "suggest theme" button — the retry re-resolves the model (the
    // server marks failed models down, so attempt 2 routes around the slow one).
    const response = await withTextRetry(
      () => withTextKeyFallback((apiKey, modelId) =>
        post<StoryToolRequest, StoryToolResponse>(
          '/api/text/story-tool',
          { script, instruction, history },
          { apiKey, modelId }
        )
      ),
      { attempts: 2, delayMs: 350 }
    );
    return response.text || '';
  } catch (e) {
    handleGeminiError('story_tool', e);
    throw e;
  }
};

export const suggestStyle = async (
  script: string,
  opts?: { moodHint?: string; creativeDirection?: string }
): Promise<string> => {
  const moodLine = opts?.moodHint?.trim()
    ? ` The story's detected mood is: ${opts.moodHint.trim()}. The suggested style MUST match this mood — its palette, lighting and energy should fit the tone. Do NOT default to dark, grim, desaturated, or noir looks unless the story itself is genuinely dark.`
    : ' Match the style to the story\'s actual emotional tone (a happy story should feel warm and bright, not dark and moody).';
  const directionLine = opts?.creativeDirection?.trim()
    ? ` Honour the author's creative direction: ${opts.creativeDirection.trim()}.`
    : '';
  const instruction = `You are a veteran comic-book art director. Read this script and design ONE distinctive, production-ready visual style for adapting it as a comic.${moodLine}${directionLine}
Be CONCRETE — name real visual decisions an image model can execute:
- medium & technique (e.g. "bold inked linework with flat screentones", "loose watercolor over pencil", "clean ligne claire", "painterly gouache with visible brushwork")
- line quality and shading language
- a specific 4-6 color palette direction tied to THIS story's setting and era
- lighting treatment (e.g. "hard noir shadows", "golden-hour rim light", "soft overcast diffusion")
- one or two genre/era influences that fit the subject matter (never name living artists)
FORBIDDEN: generic filler ("high quality", "detailed", "masterpiece", "stunning", "8k"), contradictions, character names, plot beats.
Output ONLY the style prompt as 2-3 dense sentences, directly usable by an image generator.`;
  return await runStoryTool(script, instruction, []);
};

export interface CoverConcept {
  name: string;
  brief: string;
  typography: string;
}

/**
 * AI-designed cover options ("master prompt" flow): the user gives a rough idea and the
 * model returns N DISTINCT, image-model-ready cover concepts grounded in the story, the
 * locked art style, and real cover trade-dress craft. Each concept renders as one cover
 * candidate, so the options differ by DESIGN — not three rerolls of one prompt.
 */
export const suggestCoverConcepts = async (input: {
  script: string;
  title: string;
  tagline?: string;
  roughIdea?: string;
  stylePrompt?: string;
  cast?: string;
  setting?: string;
  moodHint?: string;
  count?: number;
}): Promise<CoverConcept[]> => {
  const count = Math.min(4, Math.max(2, input.count ?? 3));
  const instruction = `You are a celebrated comic-book cover artist and art director designing the FRONT COVER for "${input.title}".
${input.roughIdea?.trim() ? `The author's rough idea (honour it in every concept): ${input.roughIdea.trim()}` : 'No author brief — derive the strongest hooks from the story itself.'}
${input.stylePrompt?.trim() ? `The book's locked art style (every concept must live inside it): ${input.stylePrompt.trim()}` : ''}
${input.cast?.trim() ? `Cast available: ${input.cast.trim()}` : ''}
${input.setting?.trim() ? `Key setting: ${input.setting.trim()}` : ''}
${input.moodHint?.trim() ? `Story mood: ${input.moodHint.trim()}` : ''}
${input.tagline?.trim() ? `Tagline to feature: "${input.tagline.trim()}"` : ''}
Design ${count} CLEARLY DIFFERENT cover concepts — different composition strategies (e.g. iconic hero close-up vs layered cast montage vs symbolic minimal vs environment-dominant), not variations of one idea. For each, write what an image model needs:
- "brief": 2-4 dense sentences of concrete visual direction — subject staging and scale, camera/angle, depth layers, palette accent, lighting, one memorable hook detail from THIS story. Single cover image, readable at thumbnail size, no panel grids.
- "typography": one sentence describing the title masthead treatment (letterform character, placement, how it integrates with the art).
- "name": a 2-4 word label.
FORBIDDEN: generic filler ("high quality", "stunning", "8k"), spoilers in text, naming living artists.
Output STRICT JSON only — an array of ${count} objects with keys "name", "brief", "typography". No markdown fences, no commentary.`;
  const raw = await runStoryTool(input.script, instruction, []);
  const jsonText = raw.replace(/```json|```/gi, '').trim();
  const start = jsonText.indexOf('[');
  const end = jsonText.lastIndexOf(']');
  if (start < 0 || end <= start) throw new Error('Cover concepts: model returned no JSON array.');
  const parsed = JSON.parse(jsonText.slice(start, end + 1)) as Array<Record<string, unknown>>;
  const concepts = parsed
    .map((c) => ({
      name: String(c.name || '').trim(),
      brief: String(c.brief || '').trim(),
      typography: String(c.typography || '').trim()
    }))
    .filter((c) => c.brief.length > 20);
  if (concepts.length === 0) throw new Error('Cover concepts: empty result.');
  return concepts.slice(0, count);
};

export const suggestFormFactor = async (script: string): Promise<string> => {
  const instruction = "Analyze this script and suggest the best aspect ratio (Form Factor) for a comic book adaptation. Options: '1:1', '3:4', '4:3', '9:16', '16:9'. Return ONLY the ratio string (e.g. '16:9').";
  const result = await runStoryTool(script, instruction, []);
  const match = result.match(/\d+:\d+/);
  return match ? match[0] : '1:1';
};

export const checkConsistency = async (
  script: string,
  entities: { characters: Character[], items: Item[], locations: Location[] }
): Promise<Record<string, string[]>> => {
  const message = `Analyze the consistency of the following world entities with the script. 
  Identify contradictions, anachronisms, or logic gaps (e.g. a character described as tall in script but short in bio, or a sci-fi gun in a medieval story).
  
  Entities JSON:
  ${JSON.stringify(entities)}

  Return a JSON object where keys are Entity IDs and values are arrays of warning strings. 
  If an entity is fine, omit it or return empty array.
  Example: { "char-123": ["Contradicts script: described as blonde but bio says dark hair"] }
  RETURN ONLY JSON.`;

  const result = await runStoryTool(script, message, []);
  try {
    const jsonStr = result.replace(/```json/g, '').replace(/```/g, '').trim();
    return JSON.parse(jsonStr);
  } catch (e) {
    console.warn("Failed to parse consistency check", e);
    return {};
  }
};

export const updateContinuitySummary = async (
  currentSummary: string | undefined,
  scene: ContinuitySummaryRequest['scene'],
  panels: ContinuitySummaryRequest['panels'],
  projectId?: string
) => {
  // Using explicit try/catch because of the "return currentSummary" fallback logic
  updateDebugState('gemini', { lastRequestAt: Date.now(), lastRequestType: 'continuity_summary', lastError: undefined });
  const startPerf = performance.now();
  try {
    const response = await withTextKeyFallback((apiKey, modelId) =>
      post<ContinuitySummaryRequest, ContinuitySummaryResponse>('/api/text/continuity-summary', {
        currentSummary,
        scene,
        panels
      }, { apiKey, modelId })
    );
    if (projectId) {
      void recordArtifact({
        projectId,
        timestamp: Date.now(),
        type: 'text',
        provider: 'gemini',
        model: response.model || TEXT_MODEL,
        stage: 'generation',
        prompt: response.prompt,
        responseText: response.responseText,
        usage: response.usage,
        success: true,
        timings: { durationMs: Math.round(performance.now() - startPerf) }
      });
    }
    return response.summary || currentSummary || '';
  } catch (e) {
    if (projectId) {
      void recordArtifact({
        projectId,
        timestamp: Date.now(),
        type: 'text',
        provider: 'gemini',
        model: TEXT_MODEL,
        stage: 'generation',
        prompt: scene?.synopsis || scene?.rawText || '',
        success: false,
        error: (e as Error)?.message || String(e),
        timings: { durationMs: Math.round(performance.now() - startPerf) }
      });
    }
    handleGeminiError('continuity_summary', e);
    return currentSummary || '';
  }
};
