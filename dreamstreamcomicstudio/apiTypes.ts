import {
  AspectRatio,
  ImageResolution,
  Scene,
  Character,
  Item,
  Location,
  DialogueBlock,
  ContinuityBible,
  SceneContinuityBinding
} from './types.js';
import type { ProviderId } from './shared/providers.js';
import type { BoardUpdate } from './shared/board/plan.js';
import type { LibraryResource } from './shared/library/types.js';
import type {
  BillingSummaryResponse,
  LimitExceededDetails,
  ReservationState,
  TokenEstimateResponse
} from './shared/types/billing.js';
import type { EmailDoc, EmailReview } from './packages/platform-core/src/contract/email.js';
import type { DeckSpec, OverlapPair } from './packages/platform-core/src/contract/deck.js';
import type { DeckStory, StoryInto } from './packages/platform-core/src/models/deck/story.js';
import type { HomeField, HomeInputs, HomeTax } from './shared/homes/rentOrBuy.js';
import type { SkyTonightData } from './shared/sky/types.js';
/** A researched trip (type `trip_board`). Its shape belongs to shared/trip/types.ts, which the server uses too. */
export type { TripBoardArtifact } from './shared/trip/types.js';
// Emitted by `cook_along` (one recipe to cook) and `find_recipe` / `find_cocktail` (real ones to choose from).
export type { CookAlongArtifact, CookIngredient, CookPhoto, CookRecipe, CookStep } from './shared/cook/types.js';
import type { Design3DData } from './shared/design3d/spec.js';

export type ApiBillingInfo = {
  reservationId?: string;
  byokBypass?: boolean;
  estimated?: TokenEstimateResponse;
  settled?: {
    actualCt: number;
    billableUsd: number;
    providerCostUsd: number;
    reservationReleased?: boolean;
    autoReload?: {
      paymentIntentId: string;
      addedCt: number;
      chargedUsd: number;
    };
    overageCapture?: {
      paymentIntentId: string;
      capturedUsd: number;
    };
  };
};

export type ApiUsage = {
  promptTokens?: number;
  candidatesTokens?: number;
  totalTokens?: number;
  promptChars?: number;
  estimatedTokens?: number;
  /** Real provider cost in USD when reported (e.g. OpenRouter usage.cost). Drives exact billing. */
  providerCostUsd?: number;
};

export type ApiTimings = {
  apiMs?: number;
  saveMs?: number;
  totalMs?: number;
};

export type AnalyzeScriptRequest = { script: string; creativeDirection?: string };
export type AnalyzeScriptResponse = {
  scenes: Scene[];
  diagnostics?: {
    ungroundedCharactersDropped?: number;
    rawExcerptFallbackCount?: number;
    segmentCount?: number;
    fallbackSceneCount?: number;
    coreEntityDrops?: number;
    plotDriftCorrections?: number;
    sceneCount?: number;
  };
  prompt: string;
  responseText?: string;
  usage?: ApiUsage;
  model: string;
  billing?: ApiBillingInfo;
};

export type StoryOutlineRequest = {
  genre?: string;
  tone?: string;
  setting?: string;
  characters?: string;
  conflict?: string;
  ending?: string;
  length?: string;
};
export type StoryOutlineResponse = {
  outline: string;
  prompt: string;
  responseText?: string;
  usage?: ApiUsage;
  model: string;
  billing?: ApiBillingInfo;
};

export type StoryDraftRequest = {
  outline?: string;
  genre?: string;
  tone?: string;
  setting?: string;
  characters?: string;
  length?: string;
};
export type StoryDraftResponse = {
  script: string;
  prompt: string;
  responseText?: string;
  usage?: ApiUsage;
  model: string;
  billing?: ApiBillingInfo;
};

export type StoryToolRequest = {
  script: string;
  instruction: string;
  history?: Array<{ role: 'user' | 'model'; text: string }>;
};
export type StoryToolResponse = {
  text: string;
  prompt: string;
  responseText?: string;
  usage?: ApiUsage;
  model: string;
  billing?: ApiBillingInfo;
};

export type ExtractWorldRequest = { scenes: Scene[]; script: string; creativeDirection?: string };
export type ExtractWorldResponse = {
  characters: Character[];
  items: Item[];
  locations: Location[];
  diagnostics?: {
    input_scene_count: number;
    entity_counts: {
      characters: number;
      items: number;
      locations: number;
    };
    filtered_entity_count: number;
    dropped_entities?: Array<{
      name: string;
      kind: 'character' | 'item' | 'location';
      reason: 'NOT_IN_SCRIPT' | 'LOW_DESCRIPTION_QUALITY' | 'DUPLICATE_NORMALIZED_NAME';
    }>;
    ungrounded_characters_dropped?: number;
  };
  prompt: string;
  responseText?: string;
  usage?: ApiUsage;
  model: string;
  billing?: ApiBillingInfo;
};

export type PanelBreakdownRequest = {
  scene: Scene;
  style: string;
  layoutType: string;
  panelCount?: number;
  stage?: string;
  /** Author's creative direction — honour tone/genre/intent without inventing plot. */
  creativeDirection?: string;
  /** Rolling "story so far" summary of earlier scenes, for narrative carryover. */
  continuitySummary?: string;
  continuityBible?: ContinuityBible;
  sceneBindings?: SceneContinuityBinding[];
  previousPanelContext?: Array<{
    panelId?: string;
    sceneId?: number;
    description: string;
    dialogue?: string;
  }>;
};
export type PanelBreakdownResponse = {
  panels: Array<{
    title?: string;
    focalSubject?: string;
    description: string;
    shotType?: string;
    cameraAngle?: string;
    composition?: string;
    dialogue: string;
    dialogueBlocks?: DialogueBlock[];
    requiredEntityIds?: string[];
    locationId?: string;
    continuityNotes?: string;
  }>;
  prompt: string;
  responseText?: string;
  usage?: ApiUsage;
  model: string;
  billing?: ApiBillingInfo;
};

export type ContinuityAuditRequest = {
  script?: string;
  continuityBible?: ContinuityBible;
  sceneBindings?: SceneContinuityBinding[];
  panels: Array<{
    id?: string;
    sceneId: number;
    description: string;
    dialogue?: string;
    requiredEntityIds?: string[];
    locationId?: string;
  }>;
};

export type ContinuityAuditResponse = {
  panelScores: Array<{
    panelId?: string;
    sceneId: number;
    driftScore: number;
    issues: string[];
    suggestedFix?: string;
    requiredEntityIds?: string[];
    locationId?: string;
  }>;
  overallScore: number;
  summary: string;
  prompt: string;
  responseText?: string;
  usage?: ApiUsage;
  model: string;
  billing?: ApiBillingInfo;
};

export type ContinuitySummaryRequest = {
  currentSummary?: string;
  scene: Scene;
  panels: Array<{ description: string; dialogue: string }>;
};
export type ContinuitySummaryResponse = {
  summary: string;
  prompt: string;
  responseText?: string;
  usage?: ApiUsage;
  model: string;
  billing?: ApiBillingInfo;
};

export type LayoutAnalysisRequest = { images: string[] };
export type LayoutAnalysisResponse = {
  description: string;
  prompt: string;
  responseText?: string;
  usage?: ApiUsage;
  model: string;
  billing?: ApiBillingInfo;
};

export type StyleAnalysisResponse = {
  brief: string;
  tags: string[];
  prompt: string;
  responseText?: string;
  usage?: ApiUsage;
  model: string;
  billing?: ApiBillingInfo;
};

export type ImageGenerateRequest = {
  prompt: string;
  aspectRatio: AspectRatio;
  resolution: ImageResolution;
  referenceImages?: string[]; // dataUrls
  stage?: string;
  projectId?: string;
  storage?: 'project' | 'test';
  cropToRatio?: string;
  model?: string;
};
export type ImageGenerateResponse = {
  /** The actually selected workspace transport and source of payment. */
  provider?: 'gemini' | 'openrouter';
  payer?: 'personal' | 'platform';
  imageId?: string;
  imageUrl?: string;
  dataUrl?: string;
  mimeType: string;
  prompt: string;
  usage?: ApiUsage;
  model: string;
  timings?: ApiTimings;
  billing?: ApiBillingInfo;
  /** Present when the server overrode the requested model (e.g. it lacked image output). */
  modelDowngrade?: { from: string; to: string; reason?: string };
  /** One plain sentence when the model asked for was shut down and its replacement drew instead. */
  modelNote?: string;
};

export type FluxGenerateRequest = {
  prompt: string;
  aspectRatio: AspectRatio;
  resolution: ImageResolution;
  negativePrompt?: string;
  seed?: number;
  steps?: number;
  stage?: string;
  projectId?: string;
  storage?: 'project' | 'test';
  cropToRatio?: string;
};
export type FluxGenerateResponse = {
  imageId?: string;
  imageUrl?: string;
  dataUrl?: string;
  mimeType: string;
  prompt: string;
  usage?: ApiUsage;
  timings?: ApiTimings;
  model: string;
  billing?: ApiBillingInfo;
};

export type IdeogramGenerateRequest = {
  prompt: string;
  aspectRatio: AspectRatio;
  resolution: ImageResolution;
  negativePrompt?: string;
  seed?: number;
  modelId?: string;
  stage?: string;
  projectId?: string;
  storage?: 'project' | 'test';
  cropToRatio?: string;
};
export type IdeogramGenerateResponse = {
  imageId?: string;
  imageUrl?: string;
  dataUrl?: string;
  mimeType: string;
  prompt: string;
  usage?: ApiUsage;
  timings?: ApiTimings;
  model: string;
  billing?: ApiBillingInfo;
};

export type AssistantMessage = { role: 'user' | 'model'; text: string };

export type AssistantMap = Record<string, unknown>;

export type AssistantSystemStatusSummary = {
  status?: string;
  geminiKeyPresent?: boolean;
  pixazoKeyPresent?: boolean;
  message?: string;
};

export type AssistantReportSummary = {
  cost?: { currency?: string; totalCost?: number; estimatedArtifacts?: number };
  storage?: {
    imageCount?: number;
    imageBytes?: number;
    panelsCount?: number;
    artifactsCount?: number;
    indexedDb?: AssistantMap;
  };
  aiUsage?: { totalTokens?: number; totalArtifacts?: number };
};

export type AssistantArtifactSummary = {
  total?: number;
  byStage?: Record<string, number>;
  byType?: Record<string, number>;
  lastPrompts?: Array<{ stage?: string; model?: string; prompt?: string }>;
};

export type AssistantPanelPlanSummary = {
  plannedPanels?: number;
  generatedPanels?: number;
  textLayout?: string;
};

export type AssistantProjectSummary = {
  id?: string;
  name?: string;
  updatedAt?: number;
  step?: number;
  panelCount?: number;
  generatedPanels?: number;
  hasCover?: boolean;
  /**
   * A Comic Studio (v4) comic, summarized from its listing mirror (studioPages, studioRendered, overview,
   * styleCategory). Such a row never carries the classic step / panel counts: the mirror's are always 0.
   */
  kind?: 'comic_studio';
  title?: string;
  logline?: string;
  pagesPlanned?: number;
  pagesDrawn?: number;
  styleCategory?: string;
  /**
   * dr-chatlink: where the comic stands, from the private row's status mirror (shared/comic/chatLink.ts): the stage
   * key, the studio's own status line ("Drawing · 6 of 12 pages drawn · Next: draw the rest") and what waits on the
   * person. Absent on an older row without a status, and on a published row.
   */
  stage?: 'story' | 'style' | 'plan' | 'draw' | 'publish';
  status?: string;
  needs?: 'approval' | 'question' | 'credit' | 'plan' | 'style';
};

export type AssistantAppSnapshot = {
  view?: string;
  totalProjects?: number;
  generatingProjects?: Array<AssistantMap>;
  lastUpdatedProject?: AssistantMap;
};

export type AssistantAccountSummary = {
  isAuthenticated: boolean;
  username?: string;
  maskedEmail?: string;
  isAdmin?: boolean;
  planTier?: 'free' | 'creator' | 'pro' | 'studio' | 'custom' | 'admin';
  /**
   * False only when the server read that no usage limit applies (an admin, an exempt account, metering off): then
   * `usage` carries the CT figures. Otherwise the account is on DreamStream's included usage and the assistant
   * hears only `allowance` (the percent the usage meter shows), never a money or CT amount.
   */
  governed?: boolean;
  /** Governed accounts: the same figures GET /api/usage/allowance gives the usage meter. Absent when unreadable. */
  allowance?: {
    /** The meter's whole percent left (floored; 0 once used up). */
    pctLeft: number;
    /** The meter's own words for it: "55%", "<1%" for a sliver, "0%" once used up. */
    left: string;
    exhausted: boolean;
    /** Next reset for a monthly allowance; null when it does not reset on its own. */
    resetsAt: string | null;
  };
  usage?: {
    imagesGenerated?: number;
    maxImagesAllowed?: number;
    hasByok?: boolean;
    isPremium?: boolean;
    dailyRemainingCt?: number;
    availableCt?: number;
  };
  billing?: BillingSummaryResponse;
};

export type UniversalAssistantContext = {
  view?: string;
  account?: AssistantAccountSummary;
  systemStatus?: AssistantSystemStatusSummary;
  reportSummary?: AssistantReportSummary;
  artifactSummary?: AssistantArtifactSummary;
  panelPlanSummary?: AssistantPanelPlanSummary;
  allProjectsSummary?: AssistantProjectSummary[];
  projectSnapshot?: AssistantMap;
  appSnapshot?: AssistantAppSnapshot;
  publicHints?: string[];
};

export type UniversalAssistantRequest = {
  message: string;
  history: AssistantMessage[];
  context?: UniversalAssistantContext;
};

export type AssistantLimitInfo = {
  scope: 'guest' | 'free' | 'bypass';
  by?: 'ip' | 'user';
  limit?: number;
  remaining?: number;
  resetAt?: number;
  windowMs?: number;
};

export type AssistantPolicyInfo = {
  scope: 'conversation' | 'platform_only';
  offTopicBlocked: boolean;
  reason?: 'NON_PLATFORM' | 'SENSITIVE_CONTEXT_REDACTED';
};

export type UniversalAssistantResponse = {
  text: string;
  usage?: ApiUsage;
  model: string;
  limitInfo?: AssistantLimitInfo;
  policy: AssistantPolicyInfo;
  billing?: ApiBillingInfo;
};

// Backwards-compatible aliases for legacy references.
export type MasterAssistantContext = UniversalAssistantContext;
export type MasterAssistantRequest = UniversalAssistantRequest;
export type MasterAssistantResponse = UniversalAssistantResponse;

// --- AI Chat Platform ---
export type ChatReasoningLevel = 'none' | 'low' | 'medium' | 'high';
export type ChatTextPart = { type: 'text'; text: string };
export type ChatImagePart = { type: 'image_url'; image_url: { url: string } };
export type ChatMessagePart = ChatTextPart | ChatImagePart;

export type ChatRequestMessage = {
  role: 'user' | 'assistant';
  content: string | ChatMessagePart[];
  /**
   * Connected-account provenance, echoed on an assistant turn the server marked (its reply carried
   * `connectorData: true`) or whose tool events name a connector tool. The server then refuses a
   * free-model turn of this conversation without a lookup (docs/DATA_CONNECTORS.md).
   */
  connectorData?: boolean;
  /**
   * The person asked to keep this older message word for word. It is sent although `contextSummary` covers it, before
   * the recent messages (docs/features/chat-context.md).
   */
  pinned?: true;
};

/**
 * The summary of a chat's older messages, sent in place of them. The server reads it as a record of the conversation,
 * never as instructions. `connectorData` as on an answer: something in it came from a connected account.
 */
export type ChatContextSummary = {
  text: string;
  /** How many messages it stands for. */
  turns?: number;
  connectorData?: boolean;
};

/** How big an answered turn was (ChatResponse.context): estimates in tokens, and the provider's own count. */
export type ChatContextReceipt = {
  /** The model that answered. */
  model: string;
  /** Everything that model can read at once. Absent when its catalog does not say. */
  size?: number;
  parts: { instructions: number; tools: number; memory: number; summary: number; messages: number; files: number };
  /** Kept free for the answer. */
  answerTokens: number;
  /** What the provider counted for the same call. */
  reportedTokens?: number;
  /** Messages the server shortened itself, because the request had more than fit and no summary of them. */
  folded?: number;
};

/** POST /api/chat/compact: sum up the older messages of a chat. Costs what a small helper call costs, or nothing. */
export type ChatCompactRequest = {
  /** The messages to sum up, oldest first. Cards and files are written into their text (shared/context/cards.ts). */
  messages: ChatRequestMessage[];
  /** The summary of what came before them. */
  previous?: ChatContextSummary;
  source?: string;
};
export type ChatCompactResponse = {
  text: string;
  /** 'extract': no model wrote it, the sentences were picked out by code. */
  madeBy: 'model' | 'extract';
  model?: string;
  connectorData?: boolean;
  /** Why it is an extract: the allowance is used up, connected content may not go to the model at hand, or no model answered. */
  because?: 'usage' | 'private' | 'no_model';
};

/** A user-configured remote MCP server (Streamable HTTP / JSON-RPC). */
export type McpServerConfig = {
  id: string;
  name: string;
  /** Endpoint URL (https). */
  url: string;
  /** Optional auth/extra headers (e.g. { Authorization: 'Bearer …' }). */
  headers?: Record<string, string>;
};

/**
 * Lightweight, privacy-conscious runtime context about the user's situation,
 * gathered client-side and sent every turn so the model has basic situational
 * awareness (date, timezone, locale, units, optional coarse location). Without
 * this, "today", "latest news", "weather", and "near me" have no anchor.
 *
 * Location is only ever populated when the browser already has geolocation
 * permission — it never triggers a prompt — and is treated as approximate.
 */
export type ChatClientContext = {
  /** Client wall-clock time as an ISO string (authoritative for "now"/"today"). */
  now?: string;
  /** IANA timezone, e.g. "America/New_York". */
  timezone?: string;
  /** BCP-47 locale, e.g. "en-US". */
  locale?: string;
  /** Preferred measurement system, derived from locale (US/LR/MM ⇒ imperial). */
  units?: 'metric' | 'imperial';
  /** Coarse, opt-in location. Present only when geolocation is already granted. */
  location?: {
    city?: string;
    region?: string;
    /** ISO country code, e.g. "US". */
    country?: string;
    lat?: number;
    lng?: number;
    /** Always true today — coordinates are coarse, never exact street level. */
    approximate?: boolean;
  };
  /** This page saves a `live_board` card to the person's Dashboards when it arrives. Without it, no board is made. */
  savesBoards?: boolean;
};

/** A user-defined specialized agent the swarm can deploy (stored client-side). */
export type CustomAgentDef = {
  id: string;
  name: string;
  description: string;
  systemPrompt: string;
  /** Tool names this agent may use (validated against the server allowlist). */
  toolNames: string[];
};

/** A user-attached file sent with a chat turn (image, CSV, JSON, text, …) for tools like run_python to read. */
export type ChatAttachmentInput = { name: string; mimeType: string } & ({ dataUri: string } | { messageImageIndex: number });

/**
 * A file of this chat whose words were read in the person's browser (services/chatFiles). The passages that fit the
 * question are already in the message; this says what the file is, and brings the rest of its words for `read_file` and
 * `run_python`. The server keeps them for the length of the one answer: they are never stored and never logged.
 */
export type ChatFileInput = {
  /** As the passages and the citations name it; unique in the chat. */
  name: string;
  /** For a person: "PDF", "Word document". */
  label?: string;
  steps?: import('./shared/files/chatFiles.js').ChatFileSteps;
  state: import('./shared/files/chatFiles.js').ChatFileState;
  /** With `unread`: why. */
  why?: import('./shared/files/chatFiles.js').ChatFileTrouble;
  /** Pages that are pictures without words. */
  wordless?: number;
  /** Pages sent as pictures with this request. */
  pictured?: number[];
  /** It came with the newest message, not an earlier one. */
  fresh?: true;
  /** It came out of a connected account. */
  connected?: true;
  /** `PackedWords` as JSON, gzipped, in base64. */
  words?: string;
};

export type ChatRequest = {
  messages: ChatRequestMessage[];
  /** Explicit catalog model id; falls back to the X-Text-Model header, then an auto pick. */
  model?: string;
  /** Provider for the chosen model. Falls back to the X-Text-Source header, then OpenRouter. */
  source?: ProviderId;
  reasoningLevel?: ChatReasoningLevel;
  webSearch?: boolean;
  /** Optional custom persona/system prompt for this conversation. */
  systemPrompt?: string;
  /**
   * Sanitized DreamStream workspace context, sent ONLY when the user enables the
   * "DreamStream" connector toggle for the session. The server re-sanitizes it
   * through the same allowlist as the in-app assistant before the model sees it.
   * Omitted (and ignored) when the toggle is off, so chat has no app reach by default.
   */
  dreamstreamContext?: UniversalAssistantContext;
  /** Enabled agentic tool names (e.g. 'web_search', 'image_search'). OpenRouter models only. */
  tools?: string[];
  /** Enabled custom MCP servers whose tools the model may call (OpenRouter only). */
  mcpServers?: McpServerConfig[];
  /** Runtime situational context (date/timezone/locale/units/location). */
  clientContext?: ChatClientContext;
  /**
   * Route this turn through the multi-agent swarm orchestrator: a planner
   * decomposes the goal, specialized agents work in parallel, and a lead agent
   * synthesizes the result. OpenRouter only.
   */
  swarm?: boolean;
  /** User-defined agents the swarm may deploy in addition to the built-ins. */
  customAgents?: CustomAgentDef[];
  /** Files attached to the CURRENT user turn, decoded server-side for tools like run_python. */
  attachments?: ChatAttachmentInput[];
  /** The files of this chat with their words, newest message first. At most `MAX_CHAT_FILES`; limits in shared/files/chatFiles.ts. */
  files?: ChatFileInput[];
  /**
   * The user's long-term memory (composed into `systemPrompt`) was distilled from connected-account
   * content (ChatMemoryResponse.connectorData, kept sticky by the client). The server strips that
   * memory from every turn that withholds connected content (free models, unconfirmed providers),
   * whatever the user's connections, and a paid OpenRouter turn that carries it denies data collection.
   */
  memoryConnected?: boolean;
  /**
   * The client's id of the assistant turn this request answers (the same id on a Retry or a recovery
   * re-run). The server ends a run of the same turn it is still serving for this person before it
   * starts this one (routes/chat.ts stopOnClose), so the two never run, and bill, side by side.
   */
  turnId?: string;
  /**
   * A random id for this one run of the turn (16 to 64 letters, digits, "-" or "_"), new for every ask. With it, and
   * with stream version 2, the answer is kept in the server's memory for a while for this person only: a dropped
   * connection or a reload picks it up at POST /api/chat/turns/:runId/resume, and Stop is said at .../stop, because
   * closing the connection no longer ends the turn (server/src/ai/turnLog.ts). Left out: closing it ends the turn.
   */
  runId?: string;
  /**
   * The trip on this chat's newest trip board, so "make it 7 nights" changes that trip. Checked field by field on the
   * server (server/src/ai/trip/tripContext.ts). Sent only when the chat has one.
   */
  trip?: import('./shared/trip/context.js').TripChatContext;
  /** With a pinned `model`: that model or an honest failure, never another model in its place. */
  onlyThisModel?: boolean;
  /**
   * How the turn is routed (services/chatRouting.ts): the server's pick, or the model named in `model`. A request that
   * says so is routed by its body alone, never by X-Text-Model / X-Text-Source, and a source that cannot answer hands
   * the turn to one that can. A client that does not send it is served as before.
   */
  routing?: 'auto' | 'pinned';
  /** Settings → "Lock to one provider": no other source may answer. Read only with `routing`. */
  lockedSource?: string;
  /** Settings → "Preferred default source": tried first when no source is named. Read only with `routing`. */
  preferredSource?: string;
  /**
   * This page only, never sent (services/chatRouting.ts): the person let a paid model answer this one message while
   * Free only is on.
   */
  allowPaidTurn?: true;
  /**
   * What the unfinished answer above had already looked up (ChatFinalReceipt.gathered, sent back by Continue). Read as
   * data only, shortened again by the server, and never looked up a second time.
   */
  gathered?: { tool: string; query?: string; text: string }[];
  /** The summary of the messages before those in `messages`. Without it the server shortens a long chat itself. */
  contextSummary?: ChatContextSummary;
  /**
   * The newest 3D design this chat shows (the data of its latest `design_3d` card), sent so `build_3d_design` can
   * change it part by part instead of starting again. The server reads it through shared/design3d normalizeScene
   * and ignores it when it is not a design or is too long. Absent: the next design starts from nothing.
   */
  design3d?: unknown;
};

export type ChatToolEvent = { tool: string; query?: string; ok: boolean; summary?: string };
export type ChatToolImage = {
  url: string;
  title?: string;
  thumbnail?: string;
  source?: string;
  /** The page a found picture is on. (Older turns carry it in `source`.) */
  pageUrl?: string;
  width?: number;
  height?: number;
};

/**
 * A capability gap surfaced to the user/dashboard: something the AI tried to do but
 * couldn't fully deliver — a tool failed, returned nothing, ran in a degraded mode
 * (e.g. open-data fallback because a key is missing), or wasn't enabled. This is how
 * the platform is honest about *why* an answer was thin.
 */
export type CapabilityNotice = {
  /** Tool/capability id this is about, e.g. "find_places". */
  tool?: string;
  level: 'info' | 'warn' | 'error';
  message: string;
  /** Optional hint on how to fix it, in words the reader can act on. A setting only the operator can change stays with admins. */
  fix?: string;
  /** ISO timestamp (set server-side when logged). */
  at?: string;
};

// --- Rich output artifacts (generative UI) ---
// Tools can emit typed artifacts that the client renders as real components
// (weather cards, maps, video grids…) instead of plain text. `type` keys the
// client-side renderer; new artifact types are added without touching the loop.
export type ChatArtifact = {
  type: string;
  data: unknown;
  /**
   * Which tool call produced this artifact (stamped by the server's agentic loop).
   * Lets the client re-execute the same call to refresh the widget with live data.
   */
  origin?: { tool: string; args: Record<string, unknown> };
};

/**
 * Tools whose artifacts are pure live-data snapshots, safe to re-execute on demand
 * from the widget's refresh control. Enforced server-side by /api/chat/tool-refresh
 * and mirrored client-side to decide when to show the refresh button.
 */
export const REFRESHABLE_TOOLS = [
  'get_weather',
  'get_news',
  'get_stock',
  'compare_stocks',
  'find_places',
  'crypto_price',
  'exchange_rate',
  'show_map',
  'get_directions',
  'video_search',
  'get_ticker_tape',
  'get_market_sentiment',
  'get_yield_curve',
  'build_portfolio',
  'convert_currency',
  'get_national_debt',
  'show_macro_tiles',
  'get_econ_calendar',
  'get_earnings_calendar',
  'get_flight_status',
  'get_predictions',
  'get_funding_rates',
  'get_stablecoins',
  'get_cot_positioning',
  'get_company_filings',
  'check_recalls',
  'read_medicine_label',
  'find_products',
  'compare_cars',
  'find_game_deals',
  'search_books',
  'space_launches',
  'sports_matches',
  'transit_departures',
  'sky_tonight'
] as const;

// --- Next steps (the real ways to get something done) -----------------------
// Emitted when an answer would otherwise end at "I can't": a source that did not answer, an account that is not
// linked, a picture that only gets drawn on a tap, a last step that belongs to another site. The server builds every
// route; the model never supplies a link or an action. The card states only what was tried and what is missing.
interface NextRouteWords {
  /** The button, a verb first: "Connect Gmail". */
  label: string;
  /** One short line on what the tap does. */
  hint?: string;
}
export type NextRoute = NextRouteWords &
  (
    | { kind: 'connect'; connectorId: string; again?: boolean }
    | { kind: 'open_settings'; tab: 'general' | 'connectors' }
    /** Read the same live source again, in place. REFRESHABLE_TOOLS only; no model call. */
    | { kind: 'retry_tool'; tool: string; args: Record<string, unknown> }
    /** Keep a live card here that reads again when the person comes back to it. REFRESHABLE_TOOLS only. */
    | { kind: 'monitor'; tool: string; args: Record<string, unknown> }
    /** An official page with the details filled in (shared/officialLinks.ts builds and checks it). */
    | { kind: 'open_link'; url: string; host: string }
    /** Send this as the person's next message. */
    | { kind: 'send'; text: string }
    /** Put this in the message box to finish and send. */
    | { kind: 'compose'; text: string }
    /** Draw it on the person's tap, with the price said first. */
    | { kind: 'draw_picture'; prompt: string; aspect?: string }
  );
export interface NextRoutesArtifact {
  title: string;
  /** What was tried or what is missing, in one sentence. */
  reason?: string;
  /** The person's own question, sent again once after an account is connected. */
  ask?: string;
  /** Best first, four at most. */
  routes: NextRoute[];
  density?: 'compact' | 'detailed';
}

// --- Game artifact (playable mini-games) -----------------------------------
// Emitted by the `play_game` tool: a playable game (Snake, brick breaker, 2048 or
// pairs) rendered by components/chat/artifacts/GameCard.tsx. It plays at the card's
// size or on the whole screen, waits when it is out of sight and keeps its tries.
export type GameKind = 'snake' | 'breakout' | '2048' | 'memory';
export interface GameArtifact {
  game: GameKind;
  title?: string;
  difficulty?: 'easy' | 'normal' | 'hard';
  density?: 'compact' | 'detailed';
}

// --- Directions artifact (multi-modal routes on a live map) ----------------
// Emitted by the `get_directions` tool: real drive/walk/bike routes (FOSSGIS
// OSRM) with alternatives, rendered as a Google-Maps-style card with a mode
// toggle and an animated route draw.
export interface DirectionsRoute {
  summary?: string;
  distanceKm: number;
  durationMin: number;
  /** [lat, lng] pairs, downsampled for transport. */
  path: Array<[number, number]>;
}
export interface DirectionsModeResult {
  mode: 'drive' | 'walk' | 'bike';
  routes: DirectionsRoute[];
}
export interface DirectionsArtifact {
  origin: { label: string; lat: number; lng: number };
  destination: { label: string; lat: number; lng: number };
  modes: DirectionsModeResult[];
  defaultMode?: 'drive' | 'walk' | 'bike';
  googleMapsUrl?: string;
  transitUrl?: string;
  density?: 'compact' | 'detailed';
}

// --- Guided learning path artifact (structured multi-module course in chat) ---
// Emitted by the `create_learning_path` tool. Progress is tracked client-side
// (localStorage, keyed by `id`) — no server round-trip.
export type LearningStepKind = 'read' | 'practice' | 'quiz' | 'flashcards' | 'project' | 'checkpoint' | 'resource';
export interface LearningStep {
  id: string;
  kind: LearningStepKind;
  title: string;
  /** Markdown lesson body (for `read` steps) or task description. */
  content?: string;
  /** External resource URL (for `resource` steps). */
  url?: string;
  /** A ready-to-send chat prompt ("Quiz me on…") the user can run with one click. */
  prompt?: string;
  /** Why it comes at this point, in a sentence. */
  why?: string;
  estMinutes?: number;
}
export interface LearningModule {
  id: string;
  title: string;
  summary?: string;
  estMinutes?: number;
  steps: LearningStep[];
}
export interface LearningPathArtifact {
  /** Stable id for progress tracking across sessions. */
  id: string;
  title: string;
  topic?: string;
  description?: string;
  level?: 'beginner' | 'intermediate' | 'advanced';
  estMinutes?: number;
  outcomes?: string[];
  modules: LearningModule[];
  palette?: string;
  density?: 'compact' | 'detailed';
}

// --- Travel itinerary artifact (trip plan with map, budget and live context) ---
// Emitted by the `plan_trip` tool. The server enriches the model-composed plan with
// geocoded stop coordinates and a live weather snapshot for the destination.
export type ItineraryStopKind =
  | 'flight'
  | 'transit'
  | 'train'
  | 'bus'
  | 'car'
  | 'ferry'
  | 'walk'
  | 'hotel'
  | 'food'
  | 'sight'
  | 'activity'
  | 'shopping'
  | 'other';
/** Structured transport detail for a travel leg (flight/train/car/ferry/…). When present
 *  the stop renders as a rich "leg" with from → to, carrier/number and depart/arrive
 *  times instead of a plain timeline row. All fields optional — render what we have. */
export interface ItineraryTransport {
  mode?: 'flight' | 'train' | 'bus' | 'car' | 'ferry' | 'walk' | 'transit';
  /** Origin label (city, station, airport code). */
  from?: string;
  /** Destination label. */
  to?: string;
  /** Operator / airline / rail line. */
  carrier?: string;
  /** Flight number, train number, route code. */
  code?: string;
  /** Departure clock time, e.g. "08:15". */
  depart?: string;
  /** Arrival clock time, e.g. "11:40". */
  arrive?: string;
}
/** How to get to a stop from the one before it. */
export interface ItineraryWay {
  mode: 'walk' | 'bike' | 'drive';
  minutes: number;
  km: number;
  /** The road itself, as [lat, lng] points. */
  line?: [number, number][];
  /** The same way by car, when it is long on foot. */
  drive?: { minutes: number; km: number };
}
export interface ItineraryStop {
  name: string;
  kind?: ItineraryStopKind;
  time?: string;
  durationMin?: number;
  lat?: number;
  lng?: number;
  address?: string;
  notes?: string;
  cost?: number;
  url?: string;
  /** Present on transport stops — renders the rich leg layout. */
  transport?: ItineraryTransport;
  /** True when it is booked, false when it still has to be. Left out when nobody said. */
  booked?: boolean;
  /** Opening hours as published, in the form of OpenStreetMap: "Tu-Su 10:00-17:00". */
  hours?: string;
  way?: ItineraryWay;
  photo?: { url: string; thumb?: string; alt: string; credit: string; pageUrl: string };
}
export interface ItineraryDay {
  label?: string;
  date?: string;
  summary?: string;
  stops: ItineraryStop[];
  /** The name of the public holiday on this day. */
  holiday?: string;
}
export interface ItineraryArtifact {
  title: string;
  destination?: string;
  startDate?: string;
  endDate?: string;
  travelers?: number;
  currency?: string;
  budget?: { total?: number; lines?: { label: string; amount: number }[] };
  days: ItineraryDay[];
  tips?: string[];
  packing?: string[];
  /** Live destination weather snapshot, attached server-side at plan time. */
  weather?: {
    description?: string;
    tempC?: number;
    tempF?: number;
    daily?: { date: string; minC?: number; maxC?: number; description?: string; precipProb?: number; sunset?: string }[];
    /** The hours the forecast has for these days, by the clock of the place: "2026-12-30T15:00". */
    hourly?: { time: string; tempC: number; precipProb?: number }[];
    source?: CardSource;
  };
  /** IANA time zone of the place: the times of the stops are in it. */
  tz?: string;
  /** How they get about, when they said so. */
  travelBy?: 'walk' | 'bike' | 'drive' | 'transit';
  /** Who gave the places, the hours and the ways between them. */
  source?: CardSource;
  palette?: string;
  density?: 'compact' | 'detailed';
}

// --- Interactive clarifying questions (the "ask, don't guess" card) ---
// Emitted by the `ask_user` tool when a request is ambiguous or multi-faceted (trip
// planning, a build spec, a recommendation). Instead of dumping a wall of questions as
// text, the model emits this card; the user picks/answers inline and the answers are
// sent back as their next message, so the conversation stays interactive.
export type ClarifyQuestionType = 'single' | 'multi' | 'text';
export interface ClarifyOption {
  /** The chip label shown to the user. */
  label: string;
  /** Optional short hint under the label. */
  hint?: string;
}
export interface ClarifyQuestion {
  /** Stable id used to label the answer in the reply. */
  id: string;
  /** The question text. */
  prompt: string;
  type: ClarifyQuestionType;
  /** For single/multi: the choices. The user can always add their own ("Other"). */
  options?: ClarifyOption[];
  /** Placeholder for free-text questions. */
  placeholder?: string;
  /** Whether an answer is required before submit. Defaults to false. */
  required?: boolean;
}
export interface ClarifyArtifact {
  /** Optional heading, e.g. "A few quick questions". */
  title?: string;
  /** Optional one-line framing, e.g. "so I can tailor your Tokyo trip". */
  intro?: string;
  questions: ClarifyQuestion[];
  /** Submit button label. Defaults to "Send answers". */
  submitLabel?: string;
}

// --- Live ticker tape (multi-asset market strip) ---
// Emitted by the `get_ticker_tape` tool. The server batch-quotes the symbols
// (server/src/ai/tools/stocks.ts) so every figure is sourced; refresh re-runs the same call.
export interface TickerTapeItem {
  symbol: string;
  name?: string;
  price: number;
  /** Change since the previous close. Absent when it is not known. */
  change?: number;
  changePercent?: number;
  currency?: string;
  /** Recent closes for the mini sparkline: `sparkRange` says which period. */
  spark?: number[];
  /** The period `spark` covers, for people: "1 month". */
  sparkRange?: string;
  stamp?: DataStamp;
  /** The day of each point in `spark`, so a point can say when it was. Absent on older cards. */
  sparkDates?: string[];
}
export interface TickerTapeArtifact {
  title?: string;
  items: TickerTapeItem[];
  /** Asked for, and no source had a price. Named on the card. */
  missing?: string[];
  /** ISO timestamp of the quote snapshot. */
  asOf?: string;
  density?: 'compact' | 'detailed';
}

// --- Market sentiment (fear & greed gauges) ---
// Emitted by `get_market_sentiment`. Stocks score comes from CNN's Fear & Greed
// index, crypto from alternative.me — both live, keyless, best-effort per market.
export interface SentimentComponent {
  label: string;
  score?: number;
  rating?: string;
}
export interface SentimentGauge {
  market: 'stocks' | 'crypto';
  /** 0–100, fear → greed. */
  score: number;
  /** Human band, e.g. "Greed", "Extreme Fear". */
  rating: string;
  /** Prior readings for context (e.g. "1 week ago" → 61). */
  previous?: { label: string; score: number }[];
  /** Recent daily scores, oldest → newest, for the history sparkline. */
  history?: number[];
  /** Sub-indicators (stocks: momentum, breadth, put/call, …). */
  components?: SentimentComponent[];
  /** The daily figures with their days, oldest first. Older cards have `history` alone. */
  days?: { date: string; score: number }[];
}
export interface MarketSentimentArtifact {
  title?: string;
  /** When the index was set, not when it was read. */
  asOf?: string;
  stamp?: DataStamp;
  gauges: SentimentGauge[];
  sources?: { name: string; url: string }[];
  density?: 'compact' | 'detailed';
}

// --- US Treasury yield curve ---
// Emitted by `get_yield_curve` from the daily par-yield XML feed (keyless). Carries
// comparison snapshots so the card can morph between today / 1M ago / 1Y ago.
export interface YieldCurvePoint {
  /** Maturity label, e.g. "3M", "2Y", "10Y". */
  label: string;
  /** Maturity in years (0.25 = 3 months) for the x-axis. */
  years: number;
  yieldPct: number;
}
export interface YieldCurveSnapshot {
  date: string;
  points: YieldCurvePoint[];
}
export interface YieldCurveArtifact {
  title?: string;
  latest: YieldCurveSnapshot;
  monthAgo?: YieldCurveSnapshot;
  yearAgo?: YieldCurveSnapshot;
  /** Comparison lines that could not be read this time, for people: "1 month ago". */
  missing?: string[];
  stamp?: DataStamp;
  /** 10Y − 2Y spread in percentage points; negative = inverted. */
  spread10y2y?: number;
  inverted?: boolean;
  density?: 'compact' | 'detailed';
  /** The gap between ten and two years on past days (points), oldest first. */
  gapHistory?: { date: string; value: number }[];
}

// --- Portfolio (live-priced holdings) ---
// Emitted by `build_portfolio`: the model (or user) supplies holdings, the server
// prices every position live and computes P&L/weights — no model arithmetic.
export interface PortfolioPosition {
  symbol: string;
  name?: string;
  shares?: number;
  /** Per-share cost basis, when provided. */
  costBasis?: number;
  price: number;
  /** Change since the previous close. Absent when it is not known. */
  change?: number;
  changePercent?: number;
  /** The currency of `price`, `costBasis` and the two profit figures of this position. */
  currency?: string;
  stamp?: DataStamp;
  /** shares × price, in the position's own currency. */
  value?: number;
  dayPnl?: number;
  totalPnl?: number;
  totalPnlPercent?: number;
  /** Share of total portfolio value (%). */
  weightPct?: number;
  spark?: number[];
  /** The kind of company, in the source's words: "Technology". */
  sector?: string;
  /** What the exchange rate did to it today, in the total's currency. It comes on top of `dayPnl`, which is the price alone. */
  dayFx?: number;
  /** Dividends paid over the last twelve months for the shares held, in the position's own currency. */
  paidYear?: number;
}
export interface PortfolioArtifact {
  title?: string;
  /** The currency of `totals`. */
  currency?: string;
  positions: PortfolioPosition[];
  /** Rates used to add positions in other currencies up in `currency`: 1 `from` = `rate` `currency`, published on `date`. */
  rates?: { from: string; rate: number; date?: string }[];
  /** Currencies no rate was found for: those positions are listed and left out of the totals. */
  notInTotals?: string[];
  /** Asked for, and no source had a price. */
  missing?: string[];
  stamp?: DataStamp;
  totals?: {
    value?: number;
    dayPnl?: number;
    dayPnlPercent?: number;
    totalPnl?: number;
    totalPnlPercent?: number;
  };
  asOf?: string;
  density?: 'compact' | 'detailed';
  /** What today's holdings were worth on past days, in `currency`, oldest first: the same shares all the way back, not the person's own history. */
  past?: { points: StockPoint[]; index?: { symbol: string; name: string; points: StockPoint[] } };
  /** Dividends of the last twelve months for these shares, in `currency`. `of` counts the positions it could be read for. */
  income?: { year: number; of: number };
}

// --- "What changed" diff card ---
// Emitted by `render_whats_changed` — the agent diffs the world since the user
// last looked (prices, news, calendar) and renders a prioritized changelog.
export interface ChangeItem {
  kind?: 'price' | 'news' | 'event' | 'metric' | 'other';
  title: string;
  detail?: string;
  delta?: number;
  deltaPercent?: number;
  /** Importance 1–3 (3 = headline change). */
  weight?: number;
  url?: string;
  /** The value before and after, as written: "0.31%", "9:40 am". */
  before?: string;
  after?: string;
  /** When it changed: an ISO time or day. */
  at?: string;
  /** Who said so. */
  source?: string;
}
export interface WhatsChangedArtifact {
  title?: string;
  /** The window covered, e.g. "since yesterday", "this week". */
  since?: string;
  summary?: string;
  changes: ChangeItem[];
  /** When the card was put together. */
  checkedAt?: string;
  density?: 'compact' | 'detailed';
}

// --- Boarding pass (wallet-style flight card) ---
// Emitted by `render_boarding_pass`: what somebody wrote about their flight, not a live reading. The airline's own
// scannable code is a picture the person adds on the card; it stays in the browser.
export type BoardingPassStatus = 'on-time' | 'delayed' | 'boarding' | 'departed' | 'cancelled';
export interface BoardingPassEndpoint {
  /** IATA code, e.g. "IAD". */
  code: string;
  city?: string;
  /** Local time, e.g. "10:45". */
  time?: string;
  /** The local day, YYYY-MM-DD. Cards saved before may hold words. */
  date?: string;
  terminal?: string;
  /** IANA zone of the airport, from its position. With a day and a time the card can count down. */
  tz?: string;
}
export interface BoardingPassArtifact {
  airline: string;
  flightNumber: string;
  from: BoardingPassEndpoint;
  to: BoardingPassEndpoint;
  gate?: string;
  seat?: string;
  boardingGroup?: string;
  boardingTime?: string;
  passenger?: string;
  status?: BoardingPassStatus;
  statusNote?: string;
  /** Booking code (drawn as a QR code of just that; it does not open a gate). */
  confirmation?: string;
  fareClass?: string;
  baggage?: string;
  durationMin?: number;
  aircraft?: string;
  /** Agent tips, e.g. "Gate B32 is a 12-min walk". */
  notes?: string[];
  /** Airline brand color hex for the card accent. */
  accent?: string;
  density?: 'compact' | 'detailed';
}

// --- Currency converter (live ECB rates + 30-day context) ---
// Emitted by `convert_currency` (Frankfurter, keyless). The card recomputes
// amounts client-side; refresh re-fetches the live rate.
export interface CurrencyConverterArtifact {
  from: string;
  to: string;
  rate: number;
  amount?: number;
  converted?: number;
  /** The day the rate was published. */
  date?: string;
  stamp?: DataStamp;
  /** ~30 daily rates, oldest → newest. */
  series?: { date: string; rate: number }[];
  /** The past year, oldest → newest: the last rate of each week, with the highest and the lowest day kept. */
  year?: { date: string; rate: number }[];
  avg30d?: number;
  /** Current rate vs the 30-day average, in percent (positive = above average). */
  vsAvgPct?: number;
  density?: 'compact' | 'detailed';
}

// --- World clocks (live time-zone twins) ---
// Emitted by `render_world_clocks`. Pure client-side live: the card ticks in
// real time via Intl, shades sleep hours, and flags a good window to call.
export interface WorldClockZone {
  label: string;
  /** IANA zone, e.g. "Asia/Kolkata". */
  tz: string;
  /** Waking window for the "good time to call" hint (defaults 8–22). */
  wakeStart?: number;
  wakeEnd?: number;
  /** Working hours there, on days that are not the weekend (defaults 9–17). */
  workStart?: number;
  workEnd?: number;
  /** Where it is, for sunrise and sunset. */
  coords?: { lat: number; lng: number };
}
export interface WorldClocksArtifact {
  title?: string;
  zones: WorldClockZone[];
  /** A meeting to try in every place: when it starts (ISO, with an offset) and how long it takes. */
  meet?: { at?: string; minutes?: number };
  density?: 'compact' | 'detailed';
}

// --- Packing list (interactive checklist, progress persisted locally) ---
// Emitted by `render_packing_list`. Check-off state is tracked client-side
// (localStorage, keyed by `id`) — no server round-trip.
export interface PackingGroup {
  name?: string;
  items: string[];
}
export interface PackingListArtifact {
  /** Stable id for the locally-persisted check-off state. */
  id: string;
  title: string;
  destination?: string;
  /** Context line, e.g. "5 days · highs 31°C · rain likely". */
  context?: string;
  groups: PackingGroup[];
  tips?: string[];
  density?: 'compact' | 'detailed';
}

// --- Trip countdown hero ---
// Emitted by `render_trip_countdown`. The server attaches a live destination
// weather snapshot; the countdown itself ticks client-side.
export interface TripCountdownArtifact {
  destination: string;
  /** ISO date(-time) the trip starts. */
  startDate: string;
  endDate?: string;
  title?: string;
  /** Live destination weather snapshot, attached server-side. */
  weather?: {
    description?: string;
    tempC?: number;
    /** From today on, as far as the forecast goes. Older cards have five days with fewer figures. */
    daily?: (Partial<WeatherDaily> & { date: string })[];
    /** What is usual there in the week of the start, while the forecast does not reach the trip. */
    usual?: WeatherUsual;
    source?: { name: string; url: string };
    readAt?: string;
  };
  /** The zone and position of the destination. */
  tz?: string;
  coords?: { lat: number; lng: number };
  /** What has to be done before the trip. The person ticks it off on the card, in their browser. */
  checklist?: { text: string; done?: boolean; by?: string; link?: { url: string; title?: string } }[];
  accent?: string;
  density?: 'compact' | 'detailed';
}

// --- Goal tracker (interactive, persisted locally) ---
// Emitted by `create_goal_tracker` (the /goal skill). Milestone completion is
// tracked client-side (localStorage, keyed by `id`).
export interface GoalMilestone {
  id: string;
  title: string;
  /** Target date (ISO) when relevant. */
  due?: string;
  notes?: string;
  /** Where the goal's metric should be by then, so the plan has points in between. */
  value?: number;
  /** The day it was done (ISO), when the person said so in the chat. */
  doneOn?: string;
}
export interface GoalTrackerArtifact {
  /** Stable id for the locally-persisted completion state. */
  id: string;
  title: string;
  why?: string;
  /** The day the plan starts (ISO). */
  startDate?: string;
  /** Target date for the whole goal. */
  targetDate?: string;
  /** Cadence line, e.g. "3 sessions / week". */
  cadence?: string;
  metric?: { label: string; start?: number; target?: number; unit?: string };
  milestones: GoalMilestone[];
  /** Readings of the metric the person told the chat, by day. What they write on the card itself stays on their device. */
  readings?: { day: string; value: number }[];
  nextActions?: string[];
  density?: 'compact' | 'detailed';
}

// --- Code review card ---
// Emitted by `render_code_review` (the /code-review skill). For GitHub PRs the
// recipe first pulls the real diff via `fetch_github_pr`, so findings cite real
// files/lines.
export type ReviewSeverity = 'critical' | 'major' | 'minor' | 'nit';
export type ReviewCategory = 'correctness' | 'security' | 'performance' | 'readability' | 'style' | 'testing' | 'other';
export interface ReviewFinding {
  severity: ReviewSeverity;
  title: string;
  detail?: string;
  file?: string;
  line?: number;
  /** Suggested fix, shown as a code block. */
  suggestion?: string;
  category?: ReviewCategory;
}
export interface CodeReviewArtifact {
  title?: string;
  /** What was reviewed, e.g. a PR URL or "pasted diff". */
  target?: string;
  verdict: 'approve' | 'approve-with-nits' | 'request-changes';
  summary?: string;
  /** 0–10 dimension scores (correctness, readability, …). */
  scores?: { label: string; score: number }[];
  findings: ReviewFinding[];
  stats?: { files?: number; additions?: number; deletions?: number };
  /** Things done well — reviews should not only criticize. */
  positives?: string[];
  density?: 'compact' | 'detailed';
}

// --- Live monitor (a widget that stays fresh on return) ---
// Emitted by `create_monitor` (the /loop skill). Wraps one refresh-whitelisted
// tool call; the client reads it again on Refresh, or when the person comes back
// to the widget once its snapshot is older than intervalSec (never on a timer),
// so the embedded artifact stays fresh without any model round-trip.
export interface LiveMonitorArtifact {
  label?: string;
  /** The REFRESHABLE_TOOLS member this monitor re-runs. */
  tool: string;
  args: Record<string, unknown>;
  /** How old the snapshot may get before a return reads it again, in seconds (clamped 30–3600 by the tool). */
  intervalSec: number;
  /** The initial snapshot (replaced on every read). */
  artifact?: ChatArtifact;
  asOf?: string;
  density?: 'compact' | 'detailed';
}

// --- Macro indicator tiles (Apple-Weather-style wall) ---
// Emitted by `show_macro_tiles`. The model names the indicators; the server reads every
// figure from FRED (FRED_API_KEY). A tile without a reading shows a dash, never a remembered value.
export interface MacroTile {
  /** Display label, e.g. "CPI (YoY)". */
  label: string;
  /** FRED series id for live fill, e.g. "CPIAUCSL", "UNRATE", "FEDFUNDS". */
  seriesId?: string;
  value?: string | number;
  unit?: string;
  /** Change vs the previous reading. */
  delta?: number;
  deltaPercent?: number;
  /** Recent readings, oldest → newest. */
  spark?: number[];
  /** The period `spark` covers, for people: "14 months". */
  sparkRange?: string;
  /** Next scheduled release (ISO date) for the countdown. */
  nextRelease?: string;
  source?: string;
  /** The period the reading is for (ISO date). */
  asOf?: string;
  /** True when this tile's value was read from its source. Cards saved before carry it for the whole wall only. */
  live?: boolean;
  /** The series page at the source. */
  url?: string;
  /** Recent readings with the period each is for, oldest first. `spark` has the same without days. */
  history?: { date: string; value: number }[];
}
export interface MacroTilesArtifact {
  title?: string;
  tiles: MacroTile[];
  /** True when every value was read from FRED. */
  live?: boolean;
  asOf?: string;
  density?: 'compact' | 'detailed';
}

// --- Economic calendar timeline ---
// Emitted by `get_econ_calendar`. Finnhub (FINNHUB_API_KEY, when the plan includes it) gives
// times, forecasts and results; FRED's release calendar (FRED_API_KEY) gives the days. No source, no card.
export interface EconEvent {
  /** ISO datetime of the release, or the day alone (YYYY-MM-DD) when the source gives no time. */
  time: string;
  title: string;
  /** ISO 3166 country/region code, e.g. "US", "EU". */
  country?: string;
  /** 1 = low, 2 = medium, 3 = high importance. */
  importance?: 1 | 2 | 3;
  actual?: string | number;
  forecast?: string | number;
  previous?: string | number;
  unit?: string;
  /** The release's own page. */
  url?: string;
}
export interface EconCalendarArtifact {
  title?: string;
  events: EconEvent[];
  stamp?: DataStamp;
  /** True when events came from a live provider. */
  live?: boolean;
  asOf?: string;
  density?: 'compact' | 'detailed';
}

// --- Earnings countdown carousel ---
// Emitted by `get_earnings_calendar` from Finnhub (FINNHUB_API_KEY). No source, no card.
// `preview` is the assistant's own line and says so on the card.
export type EarningsSession = 'pre' | 'after' | 'during' | 'unknown';
export interface EarningsItem {
  symbol: string;
  name?: string;
  /** Report date (ISO). */
  date: string;
  session?: EarningsSession;
  epsEstimate?: number;
  epsActual?: number;
  revenueEstimate?: number;
  /** Cards saved before 2027 only: a remembered figure, no longer drawn. */
  impliedMovePct?: number;
  /** Agent's one-line preview ("Watch DC revenue guide"). */
  preview?: string;
  revenueActual?: number;
  /** Past quarters, oldest first: what was earned per share beside what was expected. */
  history?: QuoteQuarter[];
}
export interface EarningsCalendarArtifact {
  title?: string;
  items: EarningsItem[];
  stamp?: DataStamp;
  live?: boolean;
  asOf?: string;
  density?: 'compact' | 'detailed';
}

// --- Central bank watch ---
// Emitted by `render_central_banks`: policy rates from the Bank for International Settlements (BIS),
// read by the server. The next meeting is drawn only with the central bank's own page beside it.
export interface CentralBank {
  /** "Federal Reserve", "ECB", "Bank of Japan"… */
  name: string;
  /** Short code for the avatar chip, e.g. "Fed". */
  code?: string;
  rateName?: string;
  ratePct: number;
  /** The rate over time, oldest to newest: one point per change, and the newest day. */
  history?: { date: string; ratePct: number }[];
  /** The last move: the day it took effect and its size in percentage points. */
  changed?: { date: string; by: number };
  /** The day `ratePct` is from. */
  asOf?: string;
  /** The bank's own calendar of policy meetings. */
  calendarUrl?: string;
  /** Cards saved before 2027 only: remembered, not read from a source, and no longer drawn. */
  nextMeeting?: string;
  impliedPath?: { label: string; ratePct: number }[];
  lastChange?: string;
  /** The assistant's one line on recent communication. */
  summary?: string;
}
export interface CentralBankWatchArtifact {
  title?: string;
  banks: CentralBank[];
  /** Absent on cards saved before the rates were read from a source: those say so. */
  stamp?: DataStamp;
  /** Banks asked for with no published rate. */
  missing?: string[];
  asOf?: string;
  density?: 'compact' | 'detailed';
}

// --- Company filings and reported figures (SEC EDGAR) ---
// Where a card's content comes from and when it was read. `at` is when the source answered, not when the card was drawn.
export interface CardSource {
  name: string;
  url: string;
  /** ISO time of the reading. */
  at: string;
  /** Words the source asks for, or what its content does not cover. */
  note?: string;
}

// Emitted by `space_launches`: rocket launches everywhere, from Launch Library 2.
export interface RocketLaunch {
  id: string;
  /** The mission: "Crew rotation 12". */
  name: string;
  rocket?: string;
  /** Who launches it. */
  by?: string;
  /** The planned time, ISO UTC. How much of it is meant is in `known`. */
  at: string;
  /** What is known of the time: the minute, the hour, the day, only the month, or less. */
  known: 'minute' | 'hour' | 'day' | 'month' | 'later';
  /** With 'later', when only a stretch of time is planned: "some time from January to March 2027". `at` is then its first day still ahead. */
  span?: string;
  /** With `span`, the last day of that stretch (ISO UTC). */
  until?: string;
  /** Launch window, when it is longer than a moment (ISO UTC). */
  windowEnd?: string;
  /** Where it stands: confirmed, not confirmed yet, on hold, in flight, or how it went. */
  state: 'go' | 'open' | 'hold' | 'flying' | 'success' | 'partial' | 'failure';
  pad?: string;
  place?: string;
  coords?: { lat: number; lng: number };
  orbit?: string;
  /** What kind of mission: "Communications". */
  kind?: string;
  about?: string;
  /** The chance, in percent, that the weather allows it, as the forecasters of the range gave it. */
  weatherChance?: number;
  /** What the weather might spoil. */
  weatherNote?: string;
  /** Why it is on hold or what went wrong. */
  reason?: string;
  /** Where the first stage is to land, and for a flown one whether it did. */
  landing?: { where: string; ok?: boolean };
  /** The broadcast, when there is one. */
  watchUrl?: string;
  live?: boolean;
  /** Only a picture whose maker and licence are known. */
  image?: { url: string; credit: string };
}
export interface LaunchScheduleArtifact {
  when: 'upcoming' | 'recent';
  /** What they were narrowed to: "Falcon Heavy". */
  about?: string;
  launches: RocketLaunch[];
  source: CardSource;
}

// Emitted by `sports_matches`: fixtures, results and the table of a football league, from a public-domain list.
export interface SportsMatch {
  /** The day, by the clock of the league. */
  date: string;
  /** Kick-off as an instant, when the hour is known (ISO UTC). */
  at?: string;
  home: string;
  away: string;
  score?: [number, number];
  halfTime?: [number, number];
  round?: string;
  /** 'missing': played by now, and the source has no result yet. */
  state: 'ahead' | 'played' | 'postponed' | 'missing';
}
export interface SportsTableRow {
  team: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  scored: number;
  conceded: number;
  points: number;
  /** How the last five went, oldest first. */
  form?: ('won' | 'drawn' | 'lost')[];
}
/** One played match from the side of the club asked about. */
export interface SportsSeasonStep {
  date: string;
  /** Played at home. */
  home: boolean;
  other: string;
  /** Own goals first. */
  score: [number, number];
  /** Points after it. */
  points: number;
  /** Place in the table at the end of that day. Only while the results are complete. */
  place?: number;
}
export interface SportsBoardArtifact {
  league: string;
  season: string;
  /** The club asked about, as the list spells it. */
  team?: string;
  upcoming: SportsMatch[];
  results: SportsMatch[];
  /** Every match the club has played this season, oldest first. */
  run?: SportsSeasonStep[];
  /** How many matches it still has this season. */
  left?: number;
  /** How many clubs the league has. */
  clubs?: number;
  /** Worked out from the results, only while they are complete. */
  table?: SportsTableRow[];
  /** The day of the last result the source has. */
  resultsTo?: string;
  /** Matches played since then, whose results are not here. */
  missing: number;
  /** The league's own page, for what this list does not have. */
  official: { name: string; url: string };
  source: CardSource;
}

// Emitted by `tv_show` and `film_lookup`: one film or series.
export interface ScreenTitleArtifact {
  kind: 'film' | 'series';
  title: string;
  /** "2019", or "2019 to 2024". */
  years?: string;
  poster?: string;
  genres: string[];
  /** Minutes: of the film, or of one episode. */
  minutes?: number;
  /** A series: "Still running", "Ended". */
  status?: string;
  /** Where it is or was first shown. */
  on?: string;
  countries?: string[];
  language?: string;
  /** Directors of a film, creators of a series. */
  by?: string[];
  /** `face`: a picture of them, when the source has one it may be shown from. */
  cast?: { name: string; as?: string; face?: string }[];
  about?: string;
  rating?: { value: number; outOf: number; from: string };
  /** What reviewers gave it, each with its own scale, how many reviews that is and when it was read. */
  ratings?: ScreenRating[];
  ratingsFrom?: { name: string; url: string };
  /** The channel or service it was made for, and the country it was first shown in. */
  channel?: { name: string; url?: string; country?: string };
  /** Services that have a page for it. Not a promise that it plays there in every country. */
  pages?: { name: string; url: string }[];
  /** A series: every episode, oldest first, with what its viewers gave it. Cut from the front when there are very many. */
  episodes?: ScreenEpisode[];
  /** How many there are, when `episodes` was cut. */
  episodesTotal?: number;
  /** The episode that comes next, and the last one shown. */
  next?: ScreenEpisode;
  last?: ScreenEpisode;
  seasons?: { number: number; episodes?: number; from?: string }[];
  links: { label: string; url: string }[];
  source: CardSource;
}
export interface ScreenEpisode {
  season: number;
  number?: number;
  name?: string;
  /** ISO instant, or a day when the hour is not known. */
  at?: string;
  /** Of ten, from the viewers of the source. */
  rating?: number;
  about?: string;
}
export interface ScreenRating {
  by: string;
  value: number;
  outOf: number;
  reviews?: number;
  /** The day it was read, or its year. */
  at?: string;
}

// Emitted by `transit_departures`: what leaves a station or stop next.
export interface TransitDeparture {
  line: string;
  mode: 'train' | 'metro' | 'tram' | 'bus' | 'ferry' | 'other';
  to: string;
  /** Planned and expected time, ISO. `expected` only when the operator reports it. */
  planned?: string;
  expected?: string;
  platform?: string;
  /** The platform is not the planned one. */
  moved?: boolean;
  cancelled?: boolean;
  operator?: string;
  /** Where it calls after this stop, in order, with the planned arrival. Only where the source lists them, and not always all. */
  stops?: { name: string; at?: string }[];
}
export interface DepartureBoardArtifact {
  station: string;
  /** Time zone of the station. */
  tz: string;
  departures: TransitDeparture[];
  /** Other stops with a similar name, to ask for instead. */
  others?: string[];
  /** Where they said they are going. The card starts narrowed to what goes there. */
  toward?: string;
  source: CardSource;
}

// Emitted by `search_books`: books from the open catalogue Open Library, to pick from. Every way to get one is built
// from these fields in shared/books/ways.ts, never by the model.
export interface FoundBook {
  /** Open Library's number for the work: "OL12345W". */
  id: string;
  title: string;
  subtitle?: string;
  by: string[];
  /** First published. */
  year?: number;
  /** The usual page count, over its editions. */
  pages?: number;
  /** Open Library's number for the cover picture. */
  cover?: number;
  editions?: number;
  /** Language tags it exists in: "en", "fr". */
  languages?: string[];
  rating?: { value: number; count: number };
  series?: { name: string; place?: string };
  /** What a library files it under, when that was asked for. */
  subjects?: string[];
  /** What Open Library lets anybody do with a copy there. */
  access: 'free' | 'borrow' | 'print-disabled' | 'none';
  /** Its number at Project Gutenberg, its name at Standard Ebooks and its number at LibriVox, when it is there. */
  gutenberg?: number;
  standardEbooks?: string;
  librivox?: number;
  /** The language of the text at Project Gutenberg, when the catalogue says it. A work has texts in several. */
  textIn?: string;
  /** For a remembered line: the words found in this book, the matching ones between ** and **. */
  passage?: string;
  /** How much of the remembered line is in the passage, 0 to 1. */
  passageMatch?: number;
}
export interface BookEdition {
  id: string;
  /** When it is another title: a translation, usually. */
  title?: string;
  year?: number;
  publisher?: string;
  pages?: number;
  language?: string;
  cover?: number;
  isbn?: string;
  /** "Paperback", "Hardcover". */
  form?: string;
  translator?: string;
}
export interface BookAudio {
  title: string;
  /** Its page at LibriVox. */
  url: string;
  minutes?: number;
  /** Language tag, when LibriVox says it. */
  language?: string;
  parts: { title: string; url: string; seconds?: number }[];
}
/** What is known of one book, read when it is opened. */
export interface BookDetails {
  /** The work these belong to. */
  id: string;
  about?: string;
  /** The first words of the book, as the catalogue has them. */
  opening?: string;
  /** Chapter names, from the edition that has the most of them. */
  contents?: string[];
  editions: BookEdition[];
  /** All there are; `editions` holds the ones read. */
  editionCount?: number;
  /** The texts at Project Gutenberg that belong to an edition, with the language of that edition. */
  texts?: { gutenberg: number; language?: string }[];
  audio?: BookAudio;
  /** Books that share one subject with it, and that subject. */
  like?: { subject: string; books: FoundBook[] };
  /** What it is about, as subjects to look further in. */
  subjects?: string[];
  /** Parts whose source did not answer: said on the card, never shown as "none". */
  missing: { part: 'about' | 'editions' | 'audio' | 'like'; source: string }[];
  /** ISO time of the reading. */
  at: string;
}
/** What was asked, checked on the server. */
export interface BookAsk {
  words?: string;
  title?: string;
  author?: string;
  subject?: string;
  /** A line somebody remembers. */
  line?: string;
  /** Books like this one. */
  like?: string;
  /** Language tag. */
  language?: string;
  maxPages?: number;
  minPages?: number;
  from?: number;
  to?: number;
  free?: boolean;
}
export interface BookFinderArtifact {
  ask: BookAsk;
  /** Best match first. */
  books: FoundBook[];
  /** How many the catalogue has for it. */
  total?: number;
  /** Books left out because the catalogue has no page count or no year for them, when one was asked for. */
  unknown?: number;
  /** For "like": the subject the books share with it. */
  shared?: string;
  /** The first book, looked up in full because it was asked for by name. */
  details?: BookDetails;
  /** The free text of the one book that was asked for, for the person's library (shared/library). */
  resources?: LibraryResource[];
  source: CardSource;
  density?: 'compact' | 'detailed';
}

// Emitted by `show_reading_shelf`. The shelf itself (what is on it, pages read, notes) is the person's own data and
// lives in their browser and account (shared/board/data/reading.ts): the server never sees it, so this holds only what
// the assistant suggests to put there.
export interface ReadingShelfArtifact {
  /** Books to offer for the shelf. Nothing is added until the person says so. */
  add?: FoundBook[];
  /** The list they are offered for. */
  to?: 'want' | 'reading' | 'finished';
  /** Pages read to offer for the log, as the person said them. */
  log?: { title?: string; page?: number; pages?: number };
  /** Open on the question "what should I read next?". */
  pick?: boolean;
  /** Books asked for that the catalogue does not have. */
  missing?: string[];
  /** Books asked for while the catalogue did not answer: whether it has them is not known. */
  unchecked?: string[];
  source?: CardSource;
  density?: 'compact' | 'detailed';
}

// Emitted by `get_company_filings`: what a US-listed company itself filed. Every figure links to the filing it was
// reported in; nothing is estimated and nothing comes from the model.
export interface CompanyFactPoint {
  /** The period, for people: "Year to Sep 2026", "Quarter to Jun 2026", or the month of a level: "Sep 2026". */
  label: string;
  /** Last day of the period (ISO date). */
  end: string;
  value: number;
  /** The form it was reported in: "10-K". */
  form?: string;
  /** A fourth quarter: companies report the year, so it is the year less its first nine months. */
  workedOut?: boolean;
  /** That filing. */
  url?: string;
}
export interface CompanyFact {
  key: 'revenue' | 'net_income' | 'operating_income' | 'eps' | 'operating_cash_flow' | 'cash' | 'debt' | 'equity' | 'shares';
  label: string;
  /** "USD", "USD/shares", "shares", or another currency the company reports in. */
  unit: string;
  /** Oldest to newest. Yearly totals (or the level at each year end). */
  annual: CompanyFactPoint[];
  /** Oldest to newest, single quarters. Empty when the company does not report them. */
  quarterly: CompanyFactPoint[];
}
export interface CompanyFiling {
  /** "10-K", "8-K", "4". */
  form: string;
  /** What the form is, in plain words: "Annual report". */
  what: string;
  /** Day it was filed (ISO date). */
  filed: string;
  /** Last day of the period it covers. */
  period?: string;
  /** For an 8-K: the subjects, in plain words. */
  about?: string[];
  url: string;
}
export interface CompanyFilingsArtifact {
  name: string;
  symbol?: string;
  /** The SEC's number for the company, ten digits. */
  cik: string;
  exchange?: string;
  industry?: string;
  facts: CompanyFact[];
  filings: CompanyFiling[];
  /** The company's page at the SEC. */
  pageUrl: string;
  stamp?: DataStamp;
  density?: 'compact' | 'detailed';
}

// --- Recall watch: is this thing I own part of a recall ----------------------------
// Emitted by `check_recalls`: one question put to the official recall systems that fit it. The server brings each
// notice with its own words; how well it fits is worked out by plain code (shared/recalls/match.ts), on the server for
// the first answer and again on the device when the person types a model or a lot. What a source could not say is in
// `checks`, so an unanswered source never reads as "no recalls".
export type RecallKind = 'product' | 'vehicle' | 'food' | 'medicine' | 'device';
export type RecallArea = 'US' | 'EU' | 'UK';
export type RecallSourceId = 'cpsc' | 'nhtsa' | 'fda_food' | 'fda_drug' | 'fda_device' | 'fsis' | 'safety_gate' | 'fsa';
/** exact: the notice names the model, the lot, or this make, model and year. brand: same brand and kind. similar: one of the two. */
export type RecallStrength = 'exact' | 'brand' | 'similar';
export interface RecallThing {
  /** The row on the person's own list this stands for, so the answer finds its way back. */
  id?: string;
  /** For a car, the make. */
  brand?: string;
  /** What it is: "crib", "peanut butter". For a car, the model. */
  product: string;
  model?: string;
  lot?: string;
  /** Model year of a vehicle. */
  year?: number;
  kind?: RecallKind;
  /** The kind was worked out from the words, and they fit these as well: their registers are asked too. */
  also?: RecallKind[];
}
export interface RecallNotice {
  /** Source and the notice's own number: "cpsc:24123". */
  id: string;
  source: RecallSourceId;
  /** The official number, as people quote it. */
  number?: string;
  title: string;
  /** YYYY-MM-DD, or only the year when the source's own date cannot be read for certain. */
  date?: string;
  /** The official notice. */
  url: string;
  strength: RecallStrength;
  /** Why it is here, in words. */
  why: string;
  /** The products it names, as written there. */
  products?: string[];
  /** Makers, importers, brands it names. */
  companies?: string[];
  /** Models, lots, dates and barcodes as listed; `codesCut` when the list was longer than what is kept here. */
  codes?: string;
  codesCut?: boolean;
  hazard?: string;
  /** What the notice tells people to do. Absent when it does not say. */
  remedy?: string;
  /** "Refund", "Repair", "Replace": the offer in a word. */
  offer?: string;
  contact?: string;
  injuries?: string;
  units?: string;
  sold?: string;
  /** The agency's own grade, and what the agency says it means. */
  grade?: { label: string; means?: string };
  /** "Do not drive it until it is fixed." Only when the notice says so. */
  urgent?: string;
  /** A picture on the agency's own site. */
  image?: string;
  /** The rest of the notice's own words: for matching a model or a lot on the device, and shown when `codes` lacks them. */
  text?: string;
}
export interface RecallSourceCheck {
  source: RecallSourceId;
  /** ok: it answered. part: it answered with less than all. missed: no answer. ask: it needs one more thing from the person. */
  state: 'ok' | 'part' | 'missed' | 'ask';
  /** Why, in a few plain words: "no answer in time". */
  why?: string;
  /** The oldest day its answer reaches back to, when it does not reach back to the start. */
  from?: string;
  /** The day the source itself was last updated, when it says. */
  asOf?: string;
}
export interface RecallAnswer {
  thing: RecallThing;
  kind: RecallKind;
  /** Best match first; the least alike are left out of a long list. `found` counts them all. */
  notices: RecallNotice[];
  found: Record<RecallStrength, number>;
  checks: RecallSourceCheck[];
  checkedAt: string;
  /** The agency's own names to choose from, when the name given is not one of them. */
  names?: string[];
}
export interface RecallWatchArtifact {
  /** Empty when the card only opens the person's own list. */
  answers: RecallAnswer[];
  areas: RecallArea[];
  /** Only notices from this day on were asked for. */
  since?: string;
  /** Lead with the list of things the person owns. */
  mine?: boolean;
  checkedAt: string;
  density?: 'compact' | 'detailed';
}

// --- The night sky over one place, on one night -------------------------------------
// Emitted by `sky_tonight`. Every place, time and date in it is worked out by plain code (shared/sky), here and in the
// browser alike. Cloud, storms around the Earth and the space station come from the sources named in `checks`; one that
// did not answer is said there, so its part never reads as "nothing tonight".
export type SkyTonightArtifact = SkyTonightData;

// --- Medicine leaflet: the official label in parts a person can use ----------------
// Emitted by `read_medicine_label`. Every word about a medicine is copied from a US label (openFDA); nothing in here is
// written by the assistant. Two to five medicines also get `pairs`: the sentences in which one label names the other or
// a group it belongs to, found by plain code (shared/medicines). There is no score and no verdict, and a label that is
// silent is only that. What could not be read is in `state` and `unread`, so it never reads as "nothing found".
export type MedicineKind = 'otc' | 'rx';
export type MedicinePartId = 'boxed' | 'avoid' | 'warnings' | 'mixing' | 'side_effects' | 'pregnancy' | 'overdose' | 'uses' | 'how' | 'storing' | 'contents';
/** One stretch of a label under one of its own headings. */
export interface MedicineText {
  /** The label's own name for it: "Do not use", "Medication Guide: How should I take it?". */
  from: string;
  /** Written for the person who takes it, or for doctors and pharmacists. */
  reader: 'people' | 'professionals';
  /** Word for word, a paragraph or a list item each. */
  lines: string[];
  /** A table of the label, row by row. */
  rows?: string[][];
  /** The label says more here than fits. */
  cut?: boolean;
}
export interface MedicinePart {
  id: MedicinePartId;
  texts: MedicineText[];
}
/** A sentence copied from a label. "\u2026" stands where words were left out. */
export interface MedicineQuote {
  part: MedicinePartId;
  /** The label's own name for the part it stands in. */
  from: string;
  text: string;
}
export interface MedicineLabel {
  /** The label's own number (set id) at the National Library of Medicine. */
  id: string;
  version?: string;
  kind?: MedicineKind;
  brand?: string;
  /** Its active ingredients, in plain spelling. */
  ingredients: string[];
  /** "Ibuprofen 200 mg", as the label puts it. */
  strength?: string;
  maker?: string;
  /** The groups the FDA puts it in: "Nonsteroidal Anti-inflammatory Drug". Empty when the label lists none. */
  groups: string[];
  /** The day this version of the label is from, YYYY-MM-DD. */
  date?: string;
  /** The full label. */
  url: string;
  parts: MedicinePart[];
  /** What it comes as, in plain words: "caplets", "eye drops". Absent when the label does not say. */
  form?: string;
  /**
   * The most to take, each line with the people the label says it for. Absent when there is none, or when it is not
   * plain which group a limit belongs to: then only the whole directions are shown.
   */
  limits?: { from: string; rows: { who?: string; text: string }[] };
  /** This label is for another strength or form than was asked for. Its directions are left out then. */
  other?: { strength?: string; form?: string; unsure?: boolean; withheld?: boolean };
}
export interface MedicineSupply {
  state: 'listed' | 'not_listed' | 'missed';
  /** The FDA's own entries that are not over. */
  rows: { status: string; what?: string; company?: string; reason?: string; since?: string; updated?: string }[];
  why?: string;
}
export interface MedicineAnswer {
  /** What was asked for, a name only. */
  asked: string;
  /** The name to show: the label's own when one was found. */
  name: string;
  /** found: a label was read. none: no US label has that name. missed: it could not be asked. */
  state: 'found' | 'none' | 'missed';
  why?: string;
  /** The US name that was looked up, when medicines are called differently there: "acetaminophen" for "paracetamol". */
  usName?: string;
  /** At most one label sold over the counter and one for prescription. */
  labels: MedicineLabel[];
  /** A version that exists or may exist, and could not be read. */
  unread?: MedicineKind[];
  /** Other labels that fit as well, to choose from. */
  choices?: { id: string; brand?: string; maker?: string; kind?: MedicineKind; date?: string; strength?: string; form?: string }[];
  /** The strength that was asked for, as it was asked: "500 mg". */
  strength?: string;
  /** Labels exist, and only for another form than was asked for: they are in `choices`, and none is shown as the answer. */
  otherForm?: string;
  /** Products of the same name with something else in them: "Advil PM" and "Advil" are not the same. */
  siblings?: string[][];
  /** Names that are spelled like it, when nothing was found. */
  near?: string[];
  supply?: MedicineSupply;
}
/** One label naming another medicine, or a group that medicine belongs to. */
export interface MedicineMention extends MedicineQuote {
  /** Whose label says it, and about which medicine: places in `medicines`. */
  by: number;
  about: number;
  label: string;
  /** The very word in the sentence. */
  word: string;
  how: 'name' | 'group';
}
export interface MedicinePair {
  a: number;
  b: number;
  /** Active ingredients that both have. */
  shared: string[];
  mentions: MedicineMention[];
  /** Sentences found beyond the ones here. */
  more?: number;
  /** Medicines of this pair whose label could not be read, or was not found. */
  unread?: number[];
}
export interface MedicineLeafletArtifact {
  /** Empty when the card only opens the person's own list. */
  medicines: MedicineAnswer[];
  pairs: MedicinePair[];
  /** The part the question was about. */
  about?: MedicinePartId;
  /** Words the question was about ("food"), marked in the label. */
  look?: string[];
  /** The person's country, for the emergency number. */
  country?: string;
  /** The question sounds like an emergency. */
  urgent?: boolean;
  /** Lead with the list the person keeps on this device. */
  mine?: boolean;
  /** The day the FDA's own list was last updated. */
  asOf?: string;
  checkedAt: string;
  density?: 'compact' | 'detailed';
}

// --- Evidence board: one claim, and what was found for it, against it and unclear ------
// Emitted by `check_claim`. Every quote is copied by plain code from a page that was read (server/src/ai/evidence), or
// from the summary a paper registered. The assistant only sorts the quotes and may add one or two sentences, which are
// checked. How strong it all is, and the line that says so, come from shared/evidence/strength.ts, on the server and
// again in the card when someone filters or moves a finding.
export type EvidenceKind = 'study' | 'official' | 'news' | 'factcheck' | 'reference' | 'company' | 'opinion' | 'page';
export type EvidenceSide = 'for' | 'against' | 'unclear';
export type EvidenceDesign = 'review' | 'trial' | 'cohort' | 'survey' | 'case' | 'animal' | 'lab' | 'model';
/** What the publisher later said about a paper: withdrawn, doubted or corrected. */
export interface EvidenceNotice {
  kind: 'retracted' | 'concern' | 'corrected';
  date?: string;
  url: string;
}
export interface EvidenceFinding {
  id: string;
  /** Absent while nobody has sorted it. */
  side?: EvidenceSide;
  /** Exact words from the page. */
  quote: string;
  url: string;
  title: string;
  site: string;
  /** Who said it, when the page names them. */
  who?: string;
  date?: string;
  readAt: string;
  kind: EvidenceKind;
  /** The kind of study and how many took part, only in the words the page itself uses. */
  design?: { type: EvidenceDesign; words: string };
  people?: { count: number; words: string };
  /** The quote is from the paper's own summary, not from its full text. */
  abstract?: true;
  /** Put online before other scientists reviewed it. */
  preprint?: true;
  doi?: string;
  journal?: string;
  notice?: EvidenceNotice;
  /** An official page on a claim about that very body or its own government: a party to it, not a judge of it. */
  own?: true;
  /** Other pages that carry the same story: they count as this one. */
  copies?: { url: string; site: string; title?: string }[];
}
/** A published fact check, in its publisher's own words. Only for showing right away: never kept with a saved chat. */
export interface EvidenceFactCheck {
  claim: string;
  claimant?: string;
  publisher: string;
  url: string;
  title?: string;
  date?: string;
  rating: string;
}
export interface EvidenceBoardArtifact {
  id: string;
  claim: string;
  about: 'science' | 'event' | 'other';
  /** The public person the claim is about: the card then says what sources say, not what is so. */
  person?: string;
  findings: EvidenceFinding[];
  /** One sentence from the assistant, checked against the quotes. */
  answer?: string;
  wouldChange?: string;
  /** Read, with nothing on the claim, or found and not readable. */
  pages: { url: string; site: string; title: string; state: 'nothing' | 'unread' }[];
  checks: {
    /** ok: both searches ran. part: one did not. */
    web: 'ok' | 'part' | 'missed';
    papers: 'ok' | 'missed' | 'off';
    /** ok: the register answered for every paper it can be asked about (unchecked() in shared/evidence/strength.ts names
     * the others). none: no paper on the board that it can be asked about. */
    notices: 'ok' | 'missed' | 'none';
    /** off: this service has no access to them. unkept: a saved copy, which holds none. */
    factChecks: 'read' | 'none' | 'missed' | 'off' | 'unkept';
  };
  factChecks?: EvidenceFactCheck[];
  checkedAt: string;
  /** Made up, for the gallery. */
  example?: true;
  density?: 'compact' | 'detailed';
}

// --- Rent or buy: a full year by year model the person can move ------------------------
// Emitted by `rent_or_buy`. The sums are shared/homes/rentOrBuy.ts, run by the server for the answer and by the card for
// every move of a slider. The model may only pass on figures the person said (checked in shared/homes/said.ts); every
// other figure starts from an official table, with its date, or is a starting guess and says so.
export interface HomeFigureSource {
  from: 'person' | 'table' | 'guess';
  /** What the figure is, in a few words: "Average of the 30 years to 2026 in Ohio". */
  note?: string;
  /** Who publishes the table, and its own date in words. */
  name?: string;
  url?: string;
  asOf?: string;
  /** Passed on by the assistant, and not found in the person's own words. */
  filled?: true;
  /** What past years did, standing in for the years ahead: the table is official, the figure is still a guess. */
  past?: true;
}
/** An official house price index, one figure a year (Federal Housing Finance Agency). */
export interface HomePastPrices {
  area: string;
  years: { year: number; index: number }[];
  /** "third quarter of 2026". */
  asOf: string;
  url: string;
  readAt: string;
}
/** The US housing department's yearly rent benchmark for an area. */
export interface HomeRentTable {
  area: string;
  year: number;
  /** A month, by bedrooms, 0 is a studio. */
  rents: { bedrooms: number; rent: number }[];
  /** The size asked about. */
  bedrooms: number;
  url: string;
  readAt: string;
}
export interface RentOrBuyArtifact {
  /** The same question keeps what the person set. */
  id: string;
  asks: 'compare' | 'afford' | 'loan';
  /** `price` is what is borrowed: no home was named. */
  loanOnly?: true;
  currency: string;
  /** ISO 3166-1 alpha-2. */
  country?: string;
  countryName?: string;
  /** "Columbus, Ohio", when a place was named. */
  place?: string;
  figures: HomeInputs;
  /** Money a month and savings, for "what can I afford". */
  monthly: number;
  cash: number;
  from: Partial<Record<HomeField | 'monthly' | 'cash', HomeFigureSource>>;
  /** Interest is added twice a year (Canada). */
  halfYear?: true;
  /** US federal income tax can be worked in. `on` when the person gave their rate. */
  tax?: HomeTax & { on: boolean };
  past?: HomePastPrices;
  rents?: HomeRentTable;
  /** Tables that did not answer, with the reason in words. */
  missed?: { what: string; why: string }[];
  /** The calendar year the first year falls in. */
  startYear: number;
  readAt: string;
  /** Made up, for the gallery. */
  example?: true;
  density?: 'compact' | 'detailed';
}

// --- Game deals: the price in every store now, and the lowest ever -----------------------
// Emitted by `find_game_deals` from CheapShark: PC games, US stores, US dollars. Two honest points per game, now and the
// lowest ever with its day; there is no price history, so none is drawn. Links go through CheapShark, as it asks. The
// verdict, the filters and the order are shared/games/deals.ts, the same code on the server and in the card.
export interface GameStorePrice {
  /** Absent when the list of store names did not come. */
  store?: string;
  price: number;
  /** The store's own full price. */
  full: number;
  url: string;
}
export interface GameDeal {
  /** CheapShark's own number for the game. */
  id: string;
  title: string;
  /** The title that was asked for, when the list only has another edition or a longer name of it. */
  asked?: string;
  /** The small picture the store supplies. */
  art?: string;
  /** Cheapest first. Empty: no store in the list sells it now. */
  stores: GameStorePrice[];
  /** Absent: the list did not say. */
  lowest?: { price: number; on?: string };
  /** Players on Steam: how many liked it, out of how many. */
  players?: { percent: number; count: number; words?: string };
  critics?: { score: number; url?: string };
  released?: string;
}
export interface GameDealsArtifact {
  id: string;
  /** Games someone named, games on sale now, or only the person's own list. */
  asks: 'games' | 'sale' | 'mine';
  games: GameDeal[];
  /** Titles that are not in the list. */
  missing?: string[];
  /** Other games with a name like a missing one, to choose from. */
  near?: { asked: string; games: { id: string; title: string }[] }[];
  /** The order they asked for, where the card starts. */
  order?: 'liked' | 'cut' | 'cheap' | 'low';
  /** Titles that could not be looked up just now. */
  unread?: string[];
  /** The limits the person gave. */
  most?: number;
  rating?: number;
  /** The assistant chose the titles, nobody named them. */
  picked?: true;
  /** read: everything came. part: something did not, `why` says what. */
  state: 'read' | 'part';
  why?: string;
  checkedAt: string;
  /** Made up, for the gallery. */
  example?: true;
  density?: 'compact' | 'detailed';
}

// --- Product finder: real models side by side, for a need or for one product ---------
// Emitted by `find_products`. Prices, stock, titles, photos and ratings come from the shops' own list and may only be
// kept for minutes (shared/products/keep.ts): a saved chat or tile keeps the product ids, and the card asks again when
// someone opens it. Specs and quotes are copied by plain code out of pages that were read, each with its link. The order
// is worked out by shared/products/rank.ts, on the server for the answer and in the card when something is moved.
export type ProductPageKind = 'maker' | 'test' | 'page';
export interface ProductNeed {
  /** Short and stable: "noise-level". */
  id: string;
  /** "Noise level". */
  label: string;
  kind: 'number' | 'yes';
  unit?: string;
  /** Which way is better, for a number. Absent when nobody said and the thing does not say it either: it is shown and not ranked. */
  better?: 'low' | 'high';
  /** The person's own limit, in `unit`. */
  limit?: number;
  /** They said they cannot do without it. */
  must?: boolean;
}
export interface ProductSpec {
  /** The need it answers. */
  need: string;
  value: number | boolean;
  /** For people: "42 dB", "Yes". */
  text: string;
  /** The words of the page it was read from, copied. */
  says: string;
  url: string;
  site: string;
  from: ProductPageKind;
  /** Another page says something else. */
  other?: { text: string; url: string; site: string; says?: string };
}
export interface ProductQuote {
  text: string;
  url: string;
  site: string;
}
export interface ProductOffer {
  /** The shop's own number for this version of the product. */
  id: string;
  seller: string;
  url: string;
  price: number;
  /** The price before a cut, as the shop states it. */
  was?: number;
  currency: string;
  /** Absent when the shop does not say. */
  inStock?: boolean;
  condition: 'new' | 'used' | 'unknown';
  /** "Black, 256 GB". */
  option?: string;
  /** This shop has it in other sizes or versions too, at other prices: this is its lowest. */
  others?: true;
}
export interface ProductRecalls {
  notices: Pick<RecallNotice, 'id' | 'source' | 'title' | 'date' | 'url' | 'strength' | 'why' | 'hazard'>[];
  checks: RecallSourceCheck[];
  checkedAt: string;
}
export interface ProductItem {
  id: string;
  /** Brand and model, short enough to read in a row. */
  name: string;
  /** The shops' list's own numbers for it: what is asked again. Empty when it is not in the list. */
  ids: string[];
  /** The shops' list did not answer about it: that it has no offers says nothing. */
  unasked?: true;
  /** As the shops' list writes it. */
  title?: string;
  photo?: { src: string; site: string; url: string };
  rating?: { value: number; outOf: number; count?: number };
  offers: ProductOffer[];
  specs: ProductSpec[];
  liked: ProductQuote[];
  disliked: ProductQuote[];
  /** The pages read for it. */
  pages: { url: string; title: string; site: string; kind: ProductPageKind }[];
  /** Absent when no recall list was asked. */
  recalls?: ProductRecalls;
}
export interface ProductPrices {
  /** read: asked and answered. down: no answer. unkept: this is a saved copy, prices are not kept in it. */
  state: 'read' | 'down' | 'unkept';
  /** When the shops were asked (ISO). */
  readAt: string;
  /** Why there is no answer, in a few plain words. */
  why?: string;
  /** Made-up prices of an example: they do not go out of date. */
  example?: true;
}
export interface ProductFinderArtifact {
  /** The same need asked again finds the choices made here before. */
  id: string;
  title: string;
  need: string;
  /** compare: several models. one: a single product and whether its price is a good one. */
  asks: 'compare' | 'one';
  /** ISO country the offers are for, and its name. */
  country: string;
  countryName: string;
  currency: string;
  /** The person's own limit, in `currency`. */
  budget?: number;
  /** A price they were quoted, in `currency`. */
  seenPrice?: number;
  used?: boolean;
  /** The sizes they named ("bed:king"), so that prices asked for again are of that size too (shared/products/options.ts). */
  sizes?: string[];
  needs: ProductNeed[];
  products: ProductItem[];
  prices: ProductPrices;
  /** When the pages were read (ISO). */
  readAt: string;
  /** What is not here, in whole sentences. */
  missing?: string[];
  /** An answer that holds prices only: the card puts them on the products it already shows. */
  pricesOnly?: true;
  density?: 'compact' | 'detailed';
}

// --- Car chooser: real cars side by side, from what US agencies publish ----------------
// Emitted by `compare_cars`. Fuel use and gas prices come from FuelEconomy.gov, crash tests, recalls and owners' reports
// from NHTSA, a state's price for electricity from the EIA. Every figure is copied or added up by plain code. What a year
// costs is worked out by shared/cars/cost.ts, on the server for the answer and in the card when something is moved. A VIN
// never comes here: it is read once and dropped (server/src/ai/tools/cars.ts).
export type CarFuel = 'regular' | 'midgrade' | 'premium' | 'diesel' | 'e85' | 'cng' | 'hydrogen';
/** Miles per gallon, or kWh for 100 miles. */
export interface CarEconomy { city: number; highway: number; combined: number }
export interface CarFuelUse {
  /** FuelEconomy.gov's own number for this version. */
  id: string;
  /** The version as written there: "CR-V AWD, Auto (AV-S7), 4 cyl, 1.5 L, Turbo". */
  version: string;
  url: string;
  fuel?: CarFuel;
  /** Its fuel as written there. */
  fuelName?: string;
  mpg?: CarEconomy;
  kwh?: CarEconomy;
  /** Share of miles on electricity in the official test, 0 to 1, for a car with a plug and a tank. */
  electricShare?: number;
  /** It burns gas on those miles as well. */
  mixes?: true;
  /** That gas, in gallons for 100 miles. Absent with `mixes`: not listed. */
  electricGas?: CarEconomy;
  /** Miles on electricity alone. */
  electricMiles?: number;
  /** Miles on a full battery or tank, when listed. */
  range?: number;
  /** "Small Sport Utility Vehicle 4WD". */
  size?: string;
}
export interface CarCrashTest {
  id: string;
  /** The version that was tested, as written there. */
  name: string;
  /** What was tested, in plain words ("regular cab"), when that may not be this car: said beside the stars. */
  testedAs?: string;
  url: string;
  /** Stars, 1 to 5. Absent: not rated. */
  overall?: number;
  front?: number;
  side?: number;
  rollover?: number;
  /** Chance of rolling over in a crash with one car, in percent. */
  rolloverRisk?: number;
  seats?: { label: string; stars: number }[];
  aids?: { label: string; fit: 'standard' | 'optional' }[];
  /** NHTSA's own photo of the car it tested. */
  photo?: string;
  /** Defect investigations it lists for this car. */
  investigations?: number;
}
/** One owner's report, in their words. Nobody has checked it. */
export interface CarReport {
  id: string;
  /** Groups of parts it names (shared/cars/years.ts). */
  parts: string[];
  date?: string;
  text: string;
  crash?: boolean;
  fire?: boolean;
  url: string;
}
export interface CarYear {
  year: number;
  /** ok: all of it. part: at least this many. none: the agency lists no such car that year. missed: no answer. */
  state: 'ok' | 'part' | 'none' | 'missed';
  total: number;
  /** Reports that name each group of parts. One report can name several. */
  parts: Record<string, number>;
  crashes: number;
  fires: number;
  /** People hurt, as reported. */
  hurt: number;
  reports: CarReport[];
}
export interface CarRecallLine {
  id: string;
  number?: string;
  title: string;
  date?: string;
  url: string;
  hazard?: string;
  remedy?: string;
  urgent?: string;
}
export type CarSourceId = 'use' | 'crash' | 'recalls' | 'reports';
export interface CarSourceCheck {
  source: CarSourceId;
  /** none: it answered, and lists nothing for this car. */
  state: 'ok' | 'part' | 'none' | 'missed';
  why?: string;
  /** The names it has for that make and year, when the one given is not among them. */
  names?: string[];
}
export interface CarItem {
  id: string;
  make: string;
  model: string;
  year: number;
  /** What was said about the version: "hybrid awd". */
  version?: string;
  /** The year was not given, so it is ours. */
  yearOurs?: true;
  /** Read from a VIN, which was not kept. */
  fromVin?: true;
  use?: CarFuelUse;
  /** Other versions of that year to choose from. */
  versions?: { id: string; name: string }[];
  crash?: CarCrashTest;
  /** Other versions that were tested, with their stars when they were read. */
  alsoTested?: { name: string; overall?: number }[];
  recalls?: CarRecallLine[];
  /** Owners' reports by model year, the oldest first. */
  years: CarYear[];
  /** The agency's names the reports were counted under. */
  countedAs?: string[];
  checks: CarSourceCheck[];
}
export interface CarPriceFrom {
  source: string;
  url: string;
  /** "US average", "Colorado". */
  place: string;
  /** Month the price is for (YYYY-MM), when the source says. */
  month?: string;
  /** When we read it (ISO time), for a source that gives no day. */
  read?: string;
}
export interface CarChooserArtifact {
  /** The same cars asked about again find what was set here before. */
  id: string;
  cars: CarItem[];
  /** What the person said about their driving. Anything left out starts at the official test's own figures. */
  driving: { miles?: number; city?: number; fuel?: number; power?: number; years?: number };
  prices: {
    fuel: Partial<Record<CarFuel, number>>;
    fuelFrom?: CarPriceFrom;
    /** US dollars a kWh. */
    power?: number;
    powerFrom?: CarPriceFrom;
    /** What could not be read, in words. */
    missed?: string[];
  };
  /** The person is outside the US: the name of the country. These figures are for cars sold in the US. */
  outside?: string;
  /** Its ISO code, for miles or kilometres. */
  place?: string;
  /** ISO code of its money. The prices are in it, for a gallon and a kWh. */
  money?: string;
  /** What was asked for and is not on the card, in words: a VIN nobody knows, a fifth car. */
  note?: string;
  checkedAt: string;
  density?: 'compact' | 'detailed';
}

// --- P&L calendar heatmap (GitHub-contribution style) ---
// Emitted by `render_pnl_calendar` from user/model-supplied daily values.
export interface PnlDay {
  /** ISO date. */
  date: string;
  value: number;
  note?: string;
}
export interface PnlCalendarArtifact {
  title?: string;
  currency?: string;
  /** Unit when not a currency (e.g. "%"). */
  unit?: string;
  days: PnlDay[];
  density?: 'compact' | 'detailed';
}

// --- National debt clock (live odometer) ---
// Emitted by `get_national_debt` from the Treasury FiscalData API (keyless).
// The client animates a per-second tick derived from the recent drift.
export interface DebtClockArtifact {
  label?: string;
  /** Latest reported level (USD). */
  amount: number;
  /** Record date of `amount`. */
  asOf: string;
  /** The average pace per second over the last twelve months: the counter's estimate between two published figures. */
  perSecond?: number;
  previous?: { date: string; amount: number };
  source?: string;
  density?: 'compact' | 'detailed';
  /** Published totals over the last year, oldest first. */
  history?: { date: string; amount: number }[];
  /** The total at the end of past fiscal years, oldest first. */
  years?: { date: string; amount: number }[];
  /** The two parts of `amount`: owed to the public, and to the government's own funds. */
  heldByPublic?: number;
  heldByGovernment?: number;
  /** The average interest rate on the debt that bears interest, and the day it is for. */
  averageRate?: { percent: number; date: string };
  /** The page of the figure. */
  url?: string;
}

// --- Flight status tracker ---
// Emitted by `get_flight_status`. Live when AVIATIONSTACK_API_KEY is set to a key
// that works over HTTPS (real-time status/delays/gates). Without live data the tool
// sends `{ flightNumber, airline?, live: false, unavailable: true, unavailableReason? }`
// only: no times, gates, terminals or delays, and the card shows a link to check the
// flight on the web. Cards saved before carry `live: false` with remembered times and no
// `unavailable`; the card treats any `live: false` as unavailable and shows none of them.
export type FlightPhase = 'scheduled' | 'active' | 'landed' | 'cancelled' | 'diverted' | 'unknown';
export type FlightUnavailableReason = 'no_source' | 'no_record' | 'busy' | 'no_answer';
export interface FlightEndpointStatus {
  /** IATA code. */
  code: string;
  city?: string;
  scheduled?: string;
  estimated?: string;
  actual?: string;
  terminal?: string;
  gate?: string;
  /** The airport's own name, beside its city. */
  airport?: string;
  /** IANA zone of the airport. With it the times above are moments (ISO, UTC); without it, the clock as the source wrote it. */
  tz?: string;
  /** Baggage belt, at the arrival. */
  belt?: string;
  /** Minutes behind plan, as the source states them. */
  delayMin?: number;
  /** Where the airport is, when known. */
  lat?: number;
  lng?: number;
}
export interface FlightStatusArtifact {
  airline?: string;
  flightNumber: string;
  /** Absent when `unavailable`. */
  status?: FlightPhase;
  statusNote?: string;
  /** Absent when `unavailable`. */
  departure?: FlightEndpointStatus;
  /** Absent when `unavailable`. */
  arrival?: FlightEndpointStatus;
  /** 0–100 along the route (drives the plane position on the arc). */
  progressPct?: number;
  /** What that share was worked out from: the reported position, or only the times. */
  progressFrom?: 'position' | 'times';
  /** Where the plane reported itself, and when. */
  position?: { lat: number; lng: number; at?: string };
  /** Straight line over the ground: the whole way, and what is left from the reported position. */
  distanceKm?: number;
  leftKm?: number;
  /** Aircraft type and registration, e.g. "A321, N160AN". */
  aircraft?: string;
  source?: CardSource;
  altitudeM?: number;
  speedKmh?: number;
  delayMin?: number;
  /** True when data came from a live provider. */
  live?: boolean;
  /** No live data: the card shows the flight number and a web link, never times. */
  unavailable?: boolean;
  /**
   * Why there is no live data, when a source is configured: it answered without a record
   * (`no_record`), its call budget or plan limit is spent (`busy`), or it did not answer
   * (`no_answer`). Absent: no usable data source (`no_source`).
   */
  unavailableReason?: FlightUnavailableReason;
  asOf?: string;
  density?: 'compact' | 'detailed';
}

// --- Flight fare results (search_flights: Ignav, then Travelpayouts, then a link) ---
// A real flight-deals card: airline, price, total duration, stops + layovers, sorted
// cheapest first, with a Google Flights deep-link to open the full live results.
/** One direction of a journey, in the airports' own local times. */
export interface FlightLegTimes {
  departTime?: string;
  arriveTime?: string;
  /** IANA zones of the two airports. */
  departTz?: string;
  arriveTz?: string;
  durationMinutes?: number;
  /** Absent: not stated. */
  stops?: number;
  layovers?: string[];
  departCode: string;
  arriveCode: string;
  flightNumbers?: string[];
}
export interface FlightOffer {
  airline: string;
  airlineCode?: string;
  /** What `covers` says. Older cards have no `covers`: there it was the total for everybody. */
  price: number;
  currency: string;
  durationMinutes: number;
  stops: number;
  /** Human layover labels, e.g. ["11h 5m in LHR"]. */
  layovers?: string[];
  /** ISO datetimes for the whole journey's first departure / last arrival. */
  departTime?: string;
  arriveTime?: string;
  departCode: string;
  arriveCode: string;
  departTz?: string;
  arriveTz?: string;
  flightNumbers?: string[];
  /** The way back of a round trip. */
  returnLeg?: FlightLegTimes;
  /** "round trip per person". Shown beside the price. */
  covers?: string;
  /** Bags in the price for each person. Absent: not stated, which is not the same as none. */
  bags?: { cabin?: number; checked?: number };
  /** Opens this fare, when the service gives an address for it. */
  url?: string;
  /** Who gave the price. */
  provider?: string;
  /** When the price was read (ISO). */
  checkedAt?: string;
}
export interface FlightResultsArtifact {
  origin: string;
  destination: string;
  departureDate: string;
  returnDate?: string;
  adults?: number;
  offers: FlightOffer[];
  /** Google Flights deep-link for the full live results. */
  searchUrl?: string;
  /** True when the fares were live for these exact dates. False: seen by travellers lately, or no fares at all. */
  live?: boolean;
  asOf?: string;
  density?: 'compact' | 'detailed';
}

// --- Trip budget burn ---
// Emitted by `render_trip_budget`. The card works out the pace and what a day may cost from the dates and the spend. What
// somebody adds on the card stays in their browser.
export interface BudgetCategory {
  label: string;
  spent: number;
  budget?: number;
}
export interface BudgetExpense {
  label: string;
  amount: number;
  /** YYYY-MM-DD. */
  date?: string;
  /** One of the categories. */
  kind?: string;
}
export interface TripBudgetArtifact {
  title?: string;
  currency?: string;
  /** Total trip budget. */
  total: number;
  /** Spent so far. */
  spent: number;
  startDate?: string;
  endDate?: string;
  categories?: BudgetCategory[];
  /** What was spent on which day, as far as the person said. */
  expenses?: BudgetExpense[];
  /** The other currency of the trip: 1 of `currency` is `rate` of it, as published for `date`. */
  other?: { currency: string; rate: number; date?: string; source: { name: string; url: string } };
  /** What the person said is not in here ("flights", "travel insurance"). */
  notCounted?: string[];
  density?: 'compact' | 'detailed';
}

// --- Local cheat-sheet (destination survival card) ---
// Emitted by `render_cheatsheet`. The emergency numbers come from the checked list (shared/medicines/callNumbers.ts), then
// from a public source, and from nowhere else; plugs and mains come from that source where it has them; the phrases and
// customs are written by the assistant, and the card says which is which.
export interface CheatsheetPhrase {
  local: string;
  meaning: string;
  /** Phonetic pronunciation hint. */
  say?: string;
  /** Where it is used, in a word or two: "Eating", "Getting around". */
  topic?: string;
}
/** A country's mains and emergency numbers as the source has them. */
export interface CountryBasics {
  country: string;
  plugs: string[];
  volts: string[];
}
export interface LocalCheatsheetArtifact {
  destination: string;
  language?: string;
  currency?: string;
  /** The country the place is in, ISO 3166-1 alpha-2, for its emergency numbers. Cards saved without it may hold numbers as told: those are not shown. */
  countryCode?: string;
  /** Where to look the number up, when neither the checked list nor the source has one. */
  official?: { title: string; url: string };
  tipping?: string;
  /** Plug letters, e.g. "Type A / B". */
  plug?: string;
  voltage?: string;
  /** Cash vs card norms. */
  cashNorm?: string;
  tapWater?: string;
  phrases?: CheatsheetPhrase[];
  /** Scam warnings. */
  warnings?: string[];
  etiquette?: string[];
  /** BCP 47, e.g. "ja": the voice that reads the phrases. */
  languageCode?: string;
  /** Read from a public source, not written by the assistant. */
  sourced?: CountryBasics & { emergency: { number: string; for?: string }[]; source: { name: string; url: string } };
  /** The same for where the person comes from, when they said so: does the plug fit? */
  home?: CountryBasics;
  density?: 'compact' | 'detailed';
}

// --- Loyalty wallet ---
// Emitted by `render_loyalty_wallet` from what the person said about their programs.
export interface LoyaltyCard {
  program: string;
  member?: string;
  number?: string;
  points?: number;
  /** "miles", "points", "nights". */
  pointsLabel?: string;
  tier?: string;
  /** `unit`: what counts for the tier ("nights"), when that is not the points. `by`: YYYY-MM-DD, when the count starts again. */
  tierProgress?: { value: number; max: number; nextTier?: string; unit?: string; by?: string };
  /** When points expire: YYYY-MM-DD, or words. */
  expiry?: string;
  /** How many of them expire then, when it is not all. */
  expiring?: number;
  /** No longer drawn; saved cards may hold it. */
  accent?: string;
  /** Agent suggestion ("use 24k points for this leg?"). */
  note?: string;
}
/** The same booking in points and in money, both as the person or a source gave them. */
export interface PointsOffer {
  label: string;
  program: string;
  points: number;
  cash: number;
  /** Still to pay in money when booking with points. */
  fees?: number;
  currency: string;
}
export interface LoyaltyWalletArtifact {
  offers?: PointsOffer[];
  title?: string;
  cards: LoyaltyCard[];
  density?: 'compact' | 'detailed';
}

// --- Several live cards in one widget ---
// Emitted by `create_widget_stack`: the server executes up to four refreshable
// tool calls and embeds their snapshots; the client shows a line for each with
// what it says now, and the card itself when a line is opened. Each card
// refreshes through its own origin.
export interface WidgetStackArtifact {
  label?: string;
  /** From when the cards took turns; no longer used. */
  intervalSec?: number;
  /** Embedded artifact snapshots (each stamped with its origin). */
  items: ChatArtifact[];
  /** What each line is about, in the order of `items`; an empty one is named from its card. */
  labels?: string[];
  /** When the cards were read (ISO). */
  readAt?: string;
  density?: 'compact' | 'detailed';
}

// --- Quiz / assessment artifact (on-demand learning components) ---
// Emitted by the `generate_quiz` tool so the AI can build interactive practice
// questions when a user is learning a topic. The client self-grades — no round-trip.
export type QuizQuestionType = 'single' | 'multi' | 'short' | 'true_false' | 'number' | 'order' | 'match';
export interface QuizChoice {
  id: string;
  text: string;
}
export interface QuizQuestion {
  id: string;
  type: QuizQuestionType;
  prompt: string;
  /** Choices for single / multi / true_false questions; the things to put in order; the left side of a match. */
  choices?: QuizChoice[];
  /** The right side of a match. */
  matches?: QuizChoice[];
  /**
   * Correct answer(s): choice id(s) for single/multi/true_false; accepted answer strings for short; the number for
   * number; every choice id in the right order for order; "choice:match" pairs for match.
   */
  correct: string[];
  /** How far off a number may be and still count. */
  tolerance?: number;
  /** What a number is counted in ("km"). */
  unit?: string;
  explanation?: string;
  hint?: string;
  /** What this question is about, in a word or two. The result adds up by it. */
  topic?: string;
  /** Where the answer can be checked. */
  source?: { title: string; url?: string };
}
export interface QuizArtifact {
  title: string;
  topic?: string;
  description?: string;
  questions: QuizQuestion[];
  density?: 'compact' | 'detailed';
}

// --- Flashcards artifact (study/memorization mode for guided learning) ---
// Emitted by the `generate_flashcards` tool. A flip-card deck the user studies,
// marking each card known/review, with shuffle + progress.
export interface Flashcard {
  front: string;
  back: string;
  /** A sentence that uses it, or a line that helps it stick. Shown with the answer. */
  note?: string;
  /** Other answers that count when the answer is typed. */
  also?: string[];
}
export interface FlashcardsArtifact {
  title?: string;
  topic?: string;
  cards: Flashcard[];
  /** The language of each side ("es", "en-GB"), when the deck is for a language. The device reads it aloud with a voice for it. */
  frontLang?: string;
  backLang?: string;
  density?: 'compact' | 'detailed';
}

// --- SQL exercise / playground artifact (run real SQL while learning) ---
// Emitted by the `sql_exercise` tool. The AI provides a schema (CREATE + seed) and a
// task; the user writes SQL and runs it against a sandboxed in-memory DB (server-side
// sql.js) to see real results / errors.
export interface SqlExerciseArtifact {
  title?: string;
  instructions?: string;
  /** SQL that sets up the practice database (CREATE TABLE … + INSERT …). */
  schema: string;
  task?: string;
  /** Optional starter query to prefill the editor. */
  starterSql?: string;
  /** Hints, the gentlest first. Shown one at a time. */
  hints?: string[];
  /** One query that answers the task. The rows of a try are compared with its rows; it is shown only after a try. */
  solution?: string;
  /** The order of the rows is part of the task. */
  ordered?: boolean;
  density?: 'compact' | 'detailed';
}

// --- Code exercise / playground artifact (run real JavaScript while learning) ---
// Emitted by the `code_exercise` tool. The AI provides a task + starter code; the user
// edits and RUNS it in a sandboxed Web Worker, seeing real console output and real
// JS errors (with stack). A small, safe "terminal with legit execution errors".
export interface CodeExerciseArtifact {
  title?: string;
  instructions?: string;
  task?: string;
  /** Language label. JavaScript runs live; other labels render as read-only starters. */
  language?: string;
  /** Starter code to prefill the editor. */
  starterCode?: string;
  /** Checks that run after the code, each said in words. */
  tests?: CodeExerciseTest[];
  /** Hints, the gentlest first. Shown one at a time. */
  hints?: string[];
  /** One way to do it. Shown only after a try. */
  solution?: string;
  density?: 'compact' | 'detailed';
}
export interface CodeExerciseTest {
  /** What should be true, in words ("Two users are left"). */
  say: string;
  /** An expression in the language of the exercise, read after the code has run ("adults.length"). */
  expr?: string;
  /** What `expr` should be, as JSON. Left out: it should be true. */
  equals?: unknown;
  /** Words the code should print. */
  prints?: string;
}

// --- Downloadable document artifact ---
// Emitted by the `generate_document` tool so the AI can author a custom resource
// (study guide, cheat sheet, notes, report, plan) the user can read inline and
// download as Markdown / HTML or print to PDF.
export interface DocumentArtifact {
  title: string;
  subtitle?: string;
  /** Markdown body of the document. */
  content: string;
  /** Suggested base filename (no extension). */
  filename?: string;
}

// --- Files a script made ----------------------------------------------------
// Emitted by `run_python`: everything its scripts saved in /output during one answer, on one card, with the bytes (so a
// file is still there after a reload, like a picture in the chat) and a look inside each file. Capped per answer.
export type MadeFileLook =
  /** The first rows of each sheet; `total` rows without the header, `width` columns in all. */
  | { kind: 'table'; sheets: { name?: string; columns: string[]; rows: string[][]; total?: number; width: number }[]; more?: number }
  | { kind: 'text'; text: string; lines: number }
  /** A document's opening, block by block. */
  | { kind: 'page'; blocks: { as: 'title' | 'heading' | 'item' | 'row' | 'text'; text: string }[]; words: number; pages?: number; title?: string; tables?: number; pictures?: number; wide?: true }
  | { kind: 'slides'; slides: { title: string; lines: string[]; pictures?: number }[]; total: number }
  /** What a zip holds. */
  | { kind: 'list'; items: { name: string; bytes: number }[]; total: number };
export interface MadeFile {
  /** Folders included, as the script saved it: "charts/sales.png". */
  name: string;
  mimeType: string;
  bytes: number;
  /** The file itself. */
  dataUri: string;
  look?: MadeFileLook;
  /** The script stopped before its end, so this file may not be complete. */
  partial?: true;
}
export interface FilesArtifact {
  title?: string;
  files: MadeFile[];
  /** Files that were made and are too large, or too many, to keep in a chat. */
  left?: { name: string; bytes: number; reason: 'large' | 'many' }[];
  density?: 'compact' | 'detailed';
}

// --- Downloadable resource bundle artifact (.zip of custom-built resources) ---
// Emitted by the `generate_bundle` tool. Packages several generated files (e.g. a study
// guide, practice questions, a data CSV, starter code) into one card the user can
// download individually or all at once as a .zip — "custom-built resources" they keep.
export interface BundleFile {
  /** Filename WITH extension, e.g. "study-guide.md", "data.csv", "starter.py". */
  name: string;
  /** Text content of the file. */
  content: string;
  /** Optional human-friendly label shown next to the file. */
  label?: string;
  /** Only the beginning was kept: the file was too long for the bundle. */
  cut?: boolean;
}
export interface ResourceBundleArtifact {
  title: string;
  description?: string;
  files: BundleFile[];
}

export interface WeatherDaily {
  date: string;
  minC: number;
  maxC: number;
  code: number;
  description: string;
  /** Max UV index for the day. */
  uvMax?: number;
  /** Chance of precipitation (%). */
  precipProb?: number;
  /** By the clock of the place, without an offset: "2026-12-30T07:42". */
  sunrise?: string;
  sunset?: string;
  /** Rain, or snow melted, over the day (mm). Left out when part of the day has no figure. */
  rainMm?: number;
  /** Strongest wind and gust of the day (km/h). */
  windKph?: number;
  gustKph?: number;
}
/** One hour of the short-range forecast. */
export interface WeatherHourly {
  /** The clock at the place, without an offset: "2026-12-30T15:00". */
  time: string;
  tempC: number;
  code: number;
  /** Chance of precipitation (%). */
  precipProb?: number;
  isDay?: boolean;
  // A figure the service did not give is left out: it is never zero.
  /** Rain, or snow melted, in this hour (mm). */
  rainMm?: number;
  feelsLikeC?: number;
  windKph?: number;
  gustKph?: number;
  /** Where the wind comes from, in degrees (0 = north). */
  windDir?: number;
  humidity?: number;
  dewPointC?: number;
  /** Share of the sky under cloud (%). */
  cloud?: number;
  uv?: number;
  /** Chance of thunder (%). */
  thunder?: number;
}
/** An official warning, in the words of the service that gave it. */
export interface WeatherWarning {
  id: string;
  title: string;
  severity: 'extreme' | 'severe' | 'moderate' | 'minor';
  area?: string;
  /** ISO moments. */
  from?: string;
  until?: string;
  text?: string;
  /** What the service says to do. */
  advice?: string;
  source: { name: string; url: string };
}
/** What is usual at a place in this week of the year, from the daily records of past years. Celsius and mm. */
export interface WeatherUsual {
  /** Eight days in ten were between `low` and `high`; `mid` is the middle one. */
  highC: { low: number; mid: number; high: number };
  lowC: { low: number; mid: number; high: number };
  /** Share of days with at least 1 mm, 0 to 1. */
  wet: number;
  years: string;
  caution?: string;
  source: { name: string; url: string };
}
/** Something the person wants to do outside: the card says which hours suit it. */
export type WeatherPlanId = 'walk' | 'run' | 'cycle' | 'outside' | 'washing' | 'photos' | 'stars';
/** Another place on the same card. */
export type WeatherPlace = Pick<WeatherArtifact, 'location' | 'coords' | 'tz' | 'current' | 'hourly' | 'daily' | 'readAt' | 'warnings'>;
/** Air quality snapshot (Open-Meteo CAMS). */
export interface WeatherAirQuality {
  usAqi?: number;
  euAqi?: number;
  pm25?: number;
  /** Human band derived from US AQI, e.g. "Good", "Moderate". */
  category?: string;
}
/** Pollen levels (grains/m³, Europe coverage). Bucketed for display. */
export interface WeatherPollen {
  grass?: number;
  tree?: number;
  weed?: number;
  /** Overall band, e.g. "Low", "Moderate", "High". */
  level?: string;
}
export interface WeatherArtifact {
  location: string;
  /** Coordinates for the inline map view. */
  coords?: { lat: number; lng: number };
  current: {
    tempC: number;
    tempF: number;
    /** Apparent ("feels like") temperature in Celsius. */
    feelsLikeC?: number;
    code: number;
    description: string;
    /** Left out when the service gave none: missing is not calm. */
    windKph?: number;
    /** Wind direction in meteorological degrees (0 = from N). */
    windDir?: number;
    /** Wind gust speed (km/h). */
    windGustKph?: number;
    humidity?: number;
    /** Current UV index. */
    uvIndex?: number;
    /** Current chance of precipitation (%). */
    precipProb?: number;
    /** Surface pressure (hPa). */
    pressureHpa?: number;
    /** Dew point (°C). */
    dewPointC?: number;
    /** Horizontal visibility (km). */
    visibilityKm?: number;
    /** Cloud cover (%). */
    cloudCover?: number;
    isDay: boolean;
  };
  /** The next hours, one by one: two days of them, one day on older cards. */
  hourly?: WeatherHourly[];
  daily: WeatherDaily[];
  airQuality?: WeatherAirQuality;
  pollen?: WeatherPollen;
  /** IANA time zone of the place. */
  tz?: string;
  /** Set when the service does not answer now and this is an earlier reading: when it was read (ISO). */
  readAt?: string;
  /** When the service made this forecast (ISO). */
  madeAt?: string;
  source?: { name: string; url: string };
  /** Official warnings that hold now or soon. Left out when nobody could be asked; empty when there are none. */
  warnings?: WeatherWarning[];
  /** Who was asked for warnings, or, with `asked` false, where they are for a place this app cannot ask about. */
  warningsFrom?: { name: string; url: string; asked: boolean };
  usual?: WeatherUsual;
  /** Rain in the next hour or so from the radar, in steps of a few minutes: mm an hour. */
  nextHour?: { steps: { time: string; mmPerHour: number }[]; source: { name: string; url: string } };
  /** Places the person asked about together with this one. */
  others?: WeatherPlace[];
  /** What the person wants to do outside. */
  plan?: WeatherPlanId;
  /** The day the person asked about, when it is not today (YYYY-MM-DD). It may lie past the last day of the forecast. */
  focus?: string;
  /** Height of the place above the sea, as the forecast has it (m). */
  elevationM?: number;
  density?: 'compact' | 'detailed';
}

export interface VideoResult {
  title: string;
  url: string;
  thumbnail?: string;
  /** The same picture in its largest size, for the one video drawn big. */
  poster?: string;
  duration?: string;
  publisher?: string;
  views?: string;
  /** The length in seconds, when the source says. */
  seconds?: number;
  /** ISO time it was put online. */
  publishedAt?: string;
  viewCount?: number;
  /** What its maker says it is about, without links and lists. */
  about?: string;
  /** The chapters its maker listed (shared/videoFacts.ts), never made up. */
  chapters?: { at: number; title: string }[];
  /** Whether it plays outside its own site, as the site said at `source.at`. Absent: not checked. */
  state?: 'plays' | 'elsewhere' | 'age' | 'region' | 'closed' | 'gone';
  captions?: boolean;
  /** Set only for a broadcast that runs now or has not begun. */
  live?: 'now' | 'soon';
}
export interface VideoResultsArtifact {
  query: string;
  results: VideoResult[];
  /** Who was searched, and when. */
  source?: CardSource;
  /** What else was asked for, beside the words. */
  asked?: { length?: 'short' | 'medium' | 'long'; recent?: 'day' | 'week' | 'month' | 'year' };
  density?: 'compact' | 'detailed';
}

/** Pictures found on the web, or made for the person (`generated`), shown as one grid with a viewer. */
export interface ImageResultsArtifact {
  title?: string;
  query?: string;
  /** Made by a picture model for the person: shown whole, never cropped, with no web source. */
  generated?: boolean;
  images: {
    url: string;
    thumbnail?: string;
    title?: string;
    /** Who it is from, in words: a site's host ("nasa.gov") or a service's name. */
    source?: string;
    /** The page the picture is on. */
    pageUrl?: string;
    /** The full picture's own size in px, so its space is kept before it loads. */
    width?: number;
    height?: number;
    /** Only when the source states them: the licence ("CC BY-SA 4.0"), where its terms are, and who made the picture. */
    license?: string;
    licenseUrl?: string;
    author?: string;
  }[];
  density?: 'compact' | 'detailed';
}

export interface NewsItem {
  title: string;
  url: string;
  /** Publication / outlet name, when known. */
  source?: string;
  /** The publisher's real homepage host (e.g. "wsj.com"), parsed from the feed's
   *  <source url> attribute. Drives the real publisher favicon instead of the
   *  news.google.com redirector's logo. */
  sourceDomain?: string;
  /** ISO timestamp of publication, when known. */
  publishedAt?: string;
  snippet?: string;
  /** Lead image / thumbnail, when available (best-effort). */
  image?: string;
  /** Coarse sentiment for an optional badge. */
  sentiment?: 'positive' | 'neutral' | 'negative';
  /** Estimated read time in minutes. */
  readMinutes?: number;
  /** True when the publisher is a hard paywall (content can't be read in-app). The
   *  feed deprioritizes/drops these so cards aren't full of dead "open link" stories. */
  paywall?: boolean;
  /** How many outlets carry this story, this one included (2 or more; absent for one). */
  outlets?: number;
  /** The same story at the other outlets, newest first. */
  related?: NewsStoryLink[];
}
/** One outlet's piece on a story another item leads. */
export interface NewsStoryLink {
  title: string;
  url: string;
  source?: string;
  sourceDomain?: string;
  publishedAt?: string;
  paywall?: boolean;
}
export interface NewsResultsArtifact {
  /** The query used (empty for a topical/top-headlines feed). */
  query: string;
  /** Topical section when not a free-text query (e.g. "world", "technology"). */
  topic?: string;
  items: NewsItem[];
  /** Who the list came from, for the credit line. */
  credit?: { label: string; url?: string };
  /** When the list was read (ISO). */
  asOf?: string;
  /** The live sources did not answer: this is the last list we had, from `asOf`. */
  stale?: boolean;
  density?: 'compact' | 'detailed';
}

// --- Email widgets (the Chat Studio "email terminal") ----------------------
// Emitted by the gmail_inbox / gmail_unread / gmail_compose tools over the user's
// READ-ONLY Gmail connection. The list/reader widgets self-serve search, paging and
// body reads via the authenticated connectors fetch endpoint (services/emailApi.ts),
// scoped to `connectionId`; compose hands off to Gmail (we never send on their behalf).
export type EmailCategory = 'primary' | 'social' | 'promotions' | 'updates' | 'forums';

/** A message attachment (downloadable) or an inline image referenced by the HTML body. */
export interface EmailAttachment {
  attachmentId: string;
  filename: string;
  mimeType: string;
  size?: number;
  /** Inline (embedded in the HTML via Content-ID) vs a regular downloadable attachment. */
  inline?: boolean;
  /** Content-ID, for resolving `cid:` references in the HTML body to the attachment. */
  contentId?: string | null;
}

export interface EmailMessage {
  id: string;
  threadId?: string | null;
  subject: string;
  from?: { name: string; email: string } | null;
  /** Raw `To` header (recipients), when present. */
  to?: string | null;
  snippet?: string | null;
  /** ISO timestamp (internalDate / Date header). */
  date?: string | null;
  unread?: boolean;
  starred?: boolean;
  important?: boolean;
  labels?: string[];
  /** Gmail inbox category, derived from CATEGORY_* labels. */
  category?: EmailCategory | null;
  /** True when the message carries downloadable attachments (known after a full read). */
  hasAttachments?: boolean;
  /** Deep-link to the message in Gmail. */
  url: string;
  /** Full decoded PLAIN-TEXT body — only present after an on-demand read. */
  body?: string;
  /** Alias of the plain-text body (the reader prefers `html`, falls back to this). */
  text?: string | null;
  /** The original HTML body (rendered in a sandboxed iframe) — present after a read. */
  html?: string | null;
  /** Attachments + inline images — present after a full read. */
  attachments?: EmailAttachment[];
  /** For multi-account aggregation: which connection/account this message came from. */
  connectionId?: string;
  account?: string | null;
  /** Sent to a list or by a machine: the mail's own headers say so. */
  bulk?: boolean;
  /** The newest mail in its conversation is the person's own (a row of `waiting`). */
  lastFromMe?: boolean;
  /** The person has already written after this mail. */
  answered?: boolean;
  /** Mails in the conversation, when it was read. */
  inThread?: number;
  /** The whole conversation, oldest first, when it is already here (samples, a mail that was opened before). */
  conversation?: EmailMessage[];
}
export interface EmailInboxArtifact {
  /** Which mailbox view this is. */
  box: 'inbox' | 'unread';
  account?: string;
  accountLabel?: string | null;
  /** The connection id — lets the widget fetch more / search / read bodies (server-scoped). */
  connectionId: string;
  /** Active Gmail query the list was pre-filtered with, if any. */
  query?: string;
  /** Active category tab (defaults to Primary in the UI). */
  category?: EmailCategory;
  emails: EmailMessage[];
  /** Gmail pageToken for "load more", or null when the list is exhausted. */
  nextCursor?: string | null;
  /** True when `emails` is aggregated across multiple accounts (each carries connectionId). */
  aggregated?: boolean;
  /** The accounts represented (for the account filter), when aggregated. */
  accounts?: Array<{ connectionId: string; account: string; label?: string | null }>;
  /** Conversations where the person wrote last (three weeks back). Absent when they were not looked at. */
  waiting?: EmailMessage[];
  /** The person let the app mark and archive mail. Absent means it can only read. */
  canModify?: boolean;
  /** When the mail was read (ISO). */
  fetchedAt?: string;
  density?: 'compact' | 'detailed';
}
/** Unread is the same shape as inbox (box: 'unread'); kept as an alias for clarity. */
export type EmailUnreadArtifact = EmailInboxArtifact;
export interface EmailComposeArtifact {
  to?: string;
  cc?: string;
  subject?: string;
  body?: string;
  /** The connected account this would be sent from (display only). */
  account?: string;
  /** One-click Gmail web-compose deep-link (prefilled). */
  gmailUrl: string;
  /** mailto: fallback for the user's default mail client. */
  mailto: string;
  density?: 'compact' | 'detailed';
}

// --- Shared-platform drafts (email_draft, deck_create; plan §5.5, §7) ----------
// Agents draft; people send. Neither card can send anything: an email draft opens in the person's OWN mail client
// (Gmail web compose or their mail app) only when they tap, and the compose links carry only the recipients the
// review allowed (the thread's participants, addresses the person typed, or ones the person tapped to add). A
// model-only address is a suggestion until the person taps it. A deck downloads as a .pptx built in the browser.

/** An email the chat model drafted with `email_draft` (server: ai/tools/platformTools.ts). */
export interface EmailDraftArtifact {
  /** Host-issued id of this draft. */
  draftId: string;
  /** The checked EmailDoc v1 (the model's arguments plus `v: 1`). */
  doc: EmailDoc;
  /** `renderEmail(doc)`: shown only inside a `sandbox=""` srcdoc iframe under a CSP (EmailDraftCard). */
  html: string;
  /** `emailToPlainText(doc)`: what Copy and the compose links carry. */
  text: string;
  /** `reviewEmail(doc, …)`: `prefill` may be filled in; `flagged` never is until the person taps it; every link. */
  review: EmailReview;
  /** Gmail web compose, built from `review.prefill` ONLY (`emailComposeLinks`). */
  gmailUrl: string;
  /** mailto: for the person's own mail app, built from `review.prefill` ONLY. */
  mailto: string;
  /** The person's usage is governed: the card shows usage words, never '$'. */
  governed: boolean;
  density?: 'compact' | 'detailed';
}

/** A slide deck the chat model drafted with `deck_create`. */
/**
 * dr-chatlink: "Make this a comic" in Chat (server/src/ai/tools/comicLink.ts start_comic_idea). A free idea card: title,
 * logline, format and look words, the cast. Its Open in Comic Studio seeds New comic (comicIdeaDraft, never the URL);
 * nothing is created, planned or drawn until the person sends it there.
 */
export interface ComicIdeaArtifact {
  title: string;
  logline: string;
  /** "Comic book", "Storybook", "Webtoon", "Manga", "Comic strip"… (free words, clipped). */
  format?: string;
  /** The look in words ("Ink wash, moonlit blues"). */
  look?: string;
  /** Pages, when the person said how long. */
  pages?: number;
  cast?: { name: string; role?: string }[];
  /** What happens, in three to six short parts, for the person to read before they open it. */
  beats?: string[];
  /** How it should feel, in a word ("Funny"). */
  feel?: string;
  density?: 'compact' | 'detailed';
}

/**
 * dr-chatlink: "How's my comic going?" (comic_status). One of the person's own comics, read from the private status
 * mirror (shared/comic/chatLink.ts): title, logline, stage facts (counts and keys) and what waits. The card prefers the
 * chat's own live list for the same comic. Never a price, a script, a conversation or an asset path.
 */
export interface ComicStatusArtifact {
  projectId: string;
  title: string;
  logline?: string;
  /** The status mirror as read (absent on an older row without one, or a published one). */
  status?: { v: 1; stage: unknown; needs: string | null };
  /** The comic is published (its row is public): Chat reads no stage for it. */
  published?: boolean;
  updatedAt?: number;
  /** How many more of the person's comics there are (the card names one). */
  others?: number;
  density?: 'compact' | 'detailed';
}

export interface DeckDraftArtifact {
  draftId: string;
  /** What the deck says, slide by slide; the layout is worked out where it is drawn (platform-core `layoutStory`). */
  story?: DeckStory;
  /** These slides belong to a deck the person already has, in the place of one of its slides or after it. */
  into?: StoryInto;
  /** Pictures were asked for and none could be looked up or found, by slide id. */
  noPicture?: string[];
  /** A card saved before stories: the checked DeckSpec v1, read as a story when it is drawn. */
  deck?: DeckSpec;
  overlaps?: { slideId: string; pairs: OverlapPair[] }[];
  governed: boolean;
  density?: 'compact' | 'detailed';
}

/**
 * Longest Gmail compose URL we hand out with the body inside; past it the body is left out and copied instead.
 * PROVISIONAL, not a plan number (owner W1.9); real Gmail/mailto URL limits are UNVERIFIED; ADR 0008 to confirm.
 */
export const EMAIL_GMAIL_URL_MAX = 8000;
/**
 * Longest mailto: we hand out with the body inside; past it the body is left out and copied instead.
 * PROVISIONAL, not a plan number (owner W1.9); real Gmail/mailto URL limits are UNVERIFIED; ADR 0008 to confirm.
 */
export const EMAIL_MAILTO_URL_MAX = 2000;

export interface EmailComposeLinks {
  gmailUrl: string;
  mailto: string;
  /** Whether each link carries the body (false: too long for that link; the person pastes the copied text). */
  bodyInGmail: boolean;
  bodyInMailto: boolean;
}

/**
 * Compose links for a draft, from exactly the recipients given (the caller passes the review's prefill plus what
 * the person tapped to add, never the draft's own to/cc/bcc). Pure; shared by the server tool and the card.
 */
export const emailComposeLinks = (input: { to: readonly string[]; cc?: readonly string[]; bcc?: readonly string[]; subject: string; body: string }): EmailComposeLinks => {
  const enc = (s: string): string => encodeURIComponent(s || '');
  const list = (xs: readonly string[] | undefined): string[] => (xs || []).filter((a) => typeof a === 'string' && a.length > 0);
  const to = list(input.to);
  const cc = list(input.cc);
  const bcc = list(input.bcc);
  const gmailHead = ['view=cm', 'fs=1', `to=${enc(to.join(','))}`, cc.length ? `cc=${enc(cc.join(','))}` : '', bcc.length ? `bcc=${enc(bcc.join(','))}` : '', `su=${enc(input.subject)}`]
    .filter(Boolean)
    .join('&');
  const gmailBase = `https://mail.google.com/mail/?${gmailHead}`;
  const gmailFull = `${gmailBase}&body=${enc(input.body)}`;
  const bodyInGmail = gmailFull.length <= EMAIL_GMAIL_URL_MAX;
  const mailHead = [cc.length ? `cc=${cc.map(enc).join(',')}` : '', bcc.length ? `bcc=${bcc.map(enc).join(',')}` : '', `subject=${enc(input.subject)}`].filter(Boolean).join('&');
  const mailBase = `mailto:${to.map(enc).join(',')}?${mailHead}`;
  const mailFull = `${mailBase}&body=${enc(input.body)}`;
  const bodyInMailto = mailFull.length <= EMAIL_MAILTO_URL_MAX;
  return { gmailUrl: bodyInGmail ? gmailFull : gmailBase, mailto: bodyInMailto ? mailFull : mailBase, bodyInGmail, bodyInMailto };
};

// --- Calendar (your connected Google Calendar) -------------------------------
// READ surfaces an interactive agenda widget (agenda/week/month views, click an
// event for a detail popover). WRITES never happen from a model turn: the four
// write tools emit a CalendarEventDraftArtifact (a confirmation card) and the
// confirm button calls the scoped /connections/:id/mutate route via calendarApi.
export type CalendarRsvp = 'accepted' | 'declined' | 'tentative' | 'needsAction';
export interface CalendarAttendee {
  email?: string;
  name?: string;
  responseStatus?: string;
  self?: boolean;
  organizer?: boolean;
}
export interface CalendarEventView {
  id: string;
  title: string;
  description?: string | null;
  location?: string | null;
  /** ISO 8601 start/end. */
  start?: string | null;
  end?: string | null;
  allDay?: boolean;
  status?: string | null;
  /** Open-in-Google-Calendar link. */
  htmlLink?: string | null;
  /** Google Meet / video link, when present. */
  hangoutLink?: string | null;
  organizer?: { email?: string; name?: string } | null;
  attendees?: CalendarAttendee[];
  /** The signed-in user's own RSVP for this event. */
  responseStatus?: string | null;
  colorId?: string | null;
  recurring?: boolean;
  /** Marked as free in the calendar: it blocks no time. */
  free?: boolean;
  /** Files somebody put on the event. */
  files?: { title: string; url: string; mime?: string }[];
}
export interface CalendarAgendaArtifact {
  account?: string;
  accountLabel?: string | null;
  /** The connection id — lets the widget refetch / act on events (server-scoped). */
  connectionId?: string;
  /** Whether the connection granted write access (gates inline create/RSVP actions). */
  canWrite?: boolean;
  /** IANA timezone the calendar is in (for honest local times). */
  timezone?: string | null;
  query?: string;
  window?: { timeMin: string; timeMax: string };
  events: CalendarEventView[];
  /** Open slots to highlight (calendar_find_free_time); tapping one opens a pre-filled new event. */
  freeSlots?: { start: string; end: string }[];
  /** The view to open on (free time opens on the week). */
  view?: 'agenda' | 'week' | 'month';
  /** When the calendar was read (ISO). */
  fetchedAt?: string;
  density?: 'compact' | 'detailed';
}
/** A draft event/action the user reviews and confirms — emitted by the write tools. */
export interface CalendarEventDraftArtifact {
  action: 'create' | 'update' | 'delete' | 'rsvp';
  /** The resolved active calendar connection (absent → not connected; widget guides). */
  connectionId?: string;
  account?: string;
  /** False when the connection is read-only (widget prompts to reconnect for write). */
  canWrite?: boolean;
  event: {
    eventId?: string;
    title?: string;
    description?: string;
    location?: string;
    start?: string;
    end?: string;
    allDay?: boolean;
    attendees?: string[];
    timeZone?: string;
  };
  /** Present for a BATCH create ('Add all'): several events confirmed from one card. */
  events?: Array<CalendarEventDraftArtifact['event']>;
  /** What stands in the calendar on those days already, read when the draft was made. */
  day?: { events: CalendarEventView[]; from: string; to: string; readAt: string };
  /** The event as it is now, for a change, a delete or an answer. */
  before?: CalendarEventView;
  /** For action 'rsvp'. */
  response?: 'accepted' | 'declined' | 'tentative';
  density?: 'compact' | 'detailed';
}

// A nearby place / point of interest (local search). Sourced from OpenStreetMap
// (keyless), enriched best-effort with a photo from the place's website.
export interface PlaceResult {
  name: string;
  /** OSM category, e.g. "restaurant", "cafe", "hotel". */
  category?: string;
  /** Cuisine/type tag when present, e.g. "italian; pizza". */
  cuisine?: string;
  /** Where it is. Absent on a saved copy of a place that its source only lends (shared/places/keep.ts). */
  lat?: number;
  lng?: number;
  /** Straight-line distance from the search anchor, in km. */
  distanceKm?: number;
  address?: string;
  /** Raw opening-hours string (OSM format). */
  openingHours?: string;
  website?: string;
  phone?: string;
  /** Photo (Foursquare when available, else best-effort OpenGraph from the website). */
  image?: string;
  /** Rating normalized to a 0–5 scale (Foursquare only). */
  rating?: number;
  /** Price level 1–4 ($–$$$$) (Foursquare only). */
  price?: number;
  /** A maps/directions link for this place. */
  mapUrl?: string;
  /** Can it feed the diet that was asked for: the whole kitchen, marked dishes, somebody says so, or ask first. */
  diet?: 'all' | 'marked' | 'said' | 'ask';
  /** The words behind `diet`: "OpenStreetMap: diet:vegan=only." */
  matchWhy?: string;
  /** How many guests `rating` comes from. */
  reviewCount?: number;
  /** The top of the scale `rating` is on. Always 5 today, whatever the source uses. */
  ratingScale?: number;
  /** Who says all this, and their page about the place. Shown with the result: both licences ask for it. */
  source?: string;
  sourceUrl?: string;
  /** What guests liked and disliked, in the source's words. */
  pros?: PlacePoint[];
  cons?: PlacePoint[];
}
export interface PlacePoint {
  text: string;
  /** "Tripadvisor", "LiteAPI guest reviews". */
  source: string;
  url?: string;
}
export interface PlacesResultsArtifact {
  /** What was searched, e.g. "restaurants" / "coffee". */
  query: string;
  /** Human label for the anchor, e.g. "your location" or "Eiffel Tower". */
  near: string;
  /** Anchor coordinates used for distances + the map. */
  anchor?: { lat: number; lng: number };
  results: PlaceResult[];
  /** A saved copy: only the names and links are here, and the rest is looked up again by a press (shared/places/keep.ts). */
  lent?: 'away';
}

export interface MapMarker {
  lat: number;
  lng: number;
  label: string;
  description?: string;
  /** Coarse category for the pin glyph: food, cafe, bar, hotel, park, sight,
   *  shop, transit, flight, activity — anything else gets the default dot. */
  category?: string;
  /** Pin color override (e.g. day-coded markers on a whole-trip map). Defaults to accent. */
  color?: string;
}
/** Route summary shown as a chip on the map (mode + time + distance + tolls). */
export interface MapRouteInfo {
  /** Travel mode the user prefers, e.g. 'drive' | 'walk' | 'transit' | 'train' | 'flight'. */
  mode?: string;
  durationMin?: number;
  distanceKm?: number;
  /** Free-text toll estimate, e.g. "$25–40 tolls". */
  tollCost?: string;
}
/** One colored leg of a multi-segment route — e.g. a day's path on a whole-trip map,
 *  or a flight drawn as a curved arc. Each segment animates in sequentially. */
export interface MapRouteSegment {
  /** Ordered points for this leg. */
  points: { lat: number; lng: number }[];
  /** Line color (defaults to the accent). */
  color?: string;
  /** Short legend label, e.g. "Day 1" or "Tokyo → Kyoto". */
  label?: string;
  /** Dashed line (used for flights/ferries and inter-day connectors). */
  dashed?: boolean;
  /** Bow the leg into a curved arc between its endpoints — for flights/long hops. */
  arc?: boolean;
}
export interface MapArtifact {
  title?: string;
  markers: MapMarker[];
  /** Summary of the drawn route, rendered as a glass chip over the map. */
  routeInfo?: MapRouteInfo;
  /** Ordered points for a single drawn route/path between places, if any. */
  route?: { lat: number; lng: number }[];
  /** Multiple colored legs (day-by-day trip route, flight arcs). When present they
   *  draw in sequentially and a color legend is shown; coexists with `route`. */
  segments?: MapRouteSegment[];
}

/**
 * Where a market figure comes from and how fresh it is. Every price, rate and economic card carries one and says it in
 * words, so nobody takes yesterday's close for a live price.
 * 'live': set within the last couple of minutes. 'delayed': the market is open and the price is older (`delayMin`).
 * 'close': the market is shut, this is its last price. 'daily': published once a day or less often.
 * 'kept': no source answered just now, this is the last figure read, with its own time.
 */
export type StampTiming = 'live' | 'delayed' | 'close' | 'daily' | 'kept';
export interface DataStamp {
  /** Who published it, as people know them: "Yahoo Finance". */
  source: string;
  /** The page about this figure at that source. */
  url?: string;
  /** When the figure was set: an ISO time, or a day (YYYY-MM-DD). */
  at?: string;
  timing?: StampTiming;
  /** Minutes behind the market when it was read. With 'delayed'. */
  delayMin?: number;
  /** One more thing to know, in a few words: "One exchange only". */
  note?: string;
}

export interface StockPoint {
  /** ISO date (YYYY-MM-DD) or intraday timestamp. */
  date: string;
  close: number;
}
/** One OHLC session for candlestick rendering. */
export interface StockCandle {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
}
/** Selectable history windows for the MarketCard range timeline. */
export type StockRange = '1D' | '5D' | '1M' | '6M' | '1Y' | '5Y' | 'MAX';
/** Whether the listing venue is currently trading. */
export type MarketState = 'open' | 'closed' | 'pre' | 'after';
/** Fundamentals shown in the expanded MarketCard. All optional/best-effort. */
export interface StockStats {
  /** Market capitalization (absolute, e.g. 3.1e12). */
  marketCap?: number;
  peRatio?: number;
  /** Trailing 52-week high/low for the range track. */
  week52High?: number;
  week52Low?: number;
  /** Dividend yield as a percent (e.g. 0.52 for 0.52%). */
  dividendYield?: number;
  /** Average daily volume. */
  avgVolume?: number;
  /** Earnings-per-share (trailing). */
  eps?: number;
  /** Beta vs. the market. */
  beta?: number;
}
/** A related/peer company shown beside the quote (like a "Related" panel). */
export interface StockPeer {
  symbol: string;
  name?: string;
  price?: number;
  changePercent?: number;
  currency?: string;
}
/** Something a quote is measured against. */
export interface QuoteAgainst {
  symbol: string;
  /** As people know it: "S&P 500", "US technology shares". */
  name: string;
  kind: 'market' | 'sector';
  /** Since its previous close. */
  changePercent?: number;
  /** How far it moved over each range, in percent, cut by the same calendar as the quote's own ranges. */
  moves?: Partial<Record<StockRange, number>>;
  /** Its line, for the market only. */
  ranges?: Partial<Record<StockRange, StockPoint[]>>;
}
export interface QuoteEvent {
  /** YYYY-MM-DD */
  date: string;
  kind: 'dividend' | 'split' | 'results';
  /** A dividend, per share, in the quote's currency. */
  amount?: number;
  /** A split as it was announced: "4:1". */
  ratio?: string;
  /** The filing of the results. */
  url?: string;
}
/** One quarter's profit per share, and what analysts expected of it. */
export interface QuoteQuarter {
  /** The last day of the quarter (YYYY-MM-DD). */
  end: string;
  actual?: number;
  expected?: number;
}
export interface QuoteResults {
  quarters: QuoteQuarter[];
  next?: { date: string; /** The last day of the window, when only a window is known. */ to?: string; estimated?: boolean };
  source: DataStamp;
}
export interface StockQuoteArtifact {
  symbol: string;
  name?: string;
  price: number;
  /** Absolute change vs. previous close. Absent when no source gave the previous close: never drawn as 0. */
  change?: number;
  /** Percent change vs. previous close. Absent like `change`. */
  changePercent?: number;
  /** Source, time and delay of `price`. Absent on cards saved before it existed. */
  stamp?: DataStamp;
  open?: number;
  high?: number;
  low?: number;
  volume?: number;
  previousClose?: number;
  /** Quote date (as reported by the source). */
  asOf?: string;
  /** ISO 4217 currency the price is quoted in (default USD). */
  currency?: string;
  /** Trading venue label, e.g. "NASDAQ". */
  exchange?: string;
  /** Current trading session state for the status pill. */
  marketState?: MarketState;
  /** ~30 sessions of closing prices for the default sparkline / fallback chart. */
  series?: StockPoint[];
  /** Pre-bucketed history per range. When present the timeline switches between them; otherwise sub-ranges are derived from `series`. */
  ranges?: Partial<Record<StockRange, StockPoint[]>>;
  /** OHLC sessions enabling the candlestick chart variant (daily, the most recent ones). */
  candles?: StockCandle[];
  /** The same as weeks and months, so candles work past the last few weeks. Absent on cards saved before they existed. */
  candleSets?: { week?: StockCandle[]; month?: StockCandle[] };
  /** Fundamentals for the expanded view. */
  stats?: StockStats;
  /** A few recent headlines about this ticker for the expanded view. */
  headlines?: NewsItem[];
  /** Related / peer companies with their own quotes. */
  related?: StockPeer[];
  /** The broad index where it trades and the sector it belongs to: what a move is measured against. */
  against?: QuoteAgainst[];
  /** Dividends, splits and results on their own days, oldest first. */
  events?: QuoteEvent[];
  results?: QuoteResults;
  /** What the company does, in the source's words. */
  sector?: string;
  industry?: string;
}

// --- Multi-symbol comparison ("compare trends") ---
/** One asset overlaid on a comparison chart. Carries the same pre-bucketed history
 *  per range as a quote card, plus a headline price, so the card can switch
 *  timeframes and rebase to % without a round-trip. */
export interface StockComparisonSeries {
  symbol: string;
  name?: string;
  /** Explicit line color; otherwise the card assigns one from the palette ramp. */
  color?: string;
  /** Latest price (for the absolute-price overlay + legend). */
  last?: number;
  /** ISO 4217 currency of `last` (default USD). */
  currency?: string;
  /** Pre-bucketed closing-price history per range (same shape as StockQuoteArtifact.ranges). */
  ranges?: Partial<Record<StockRange, StockPoint[]>>;
  /** Closing prices used when `ranges` is absent (sub-ranges are then derived from it). */
  series?: StockPoint[];
}
/** A multi-symbol "compare trends" chart: 2–6 assets overlaid on one chart, switchable
 *  across time ranges (1D…MAX) and between % change — rebased to the start of the
 *  window, the right way to compare assets at very different price scales (gold vs oil
 *  vs the S&P) — and absolute price. Emitted by the `compare_stocks` tool. */
export interface StockComparisonArtifact {
  title?: string;
  subtitle?: string;
  /** When the snapshot was taken (ISO). */
  asOf?: string;
  stamp?: DataStamp;
  /** Asked for, and no source had a history. */
  missing?: string[];
  /** 2–6 assets to overlay. */
  series: StockComparisonSeries[];
  /** Range tabs to expose; defaults to the ranges every series shares. */
  ranges?: StockRange[];
  /** Initially-selected range (default: a sensible shared window). */
  defaultRange?: StockRange;
  /** Default y-axis: 'percent' (rebased — best for comparison) or 'price' (absolute). */
  mode?: 'percent' | 'price';
  /** Named palette for the series color ramp. */
  palette?: string;
  density?: 'compact' | 'detailed';
}

// --- Generic data visualization ---
// A schema-driven chart the model can populate with arbitrary data, so it isn't
// tied to one domain (markets, polls, metrics, comparisons all flow through this).
export type DataChartVariant = 'line' | 'area' | 'bar' | 'grouped-bar' | 'stacked-bar' | 'pie' | 'donut' | 'scatter';
export interface DataChartPoint {
  /** Category (bar/pie) or numeric/temporal x (line/scatter). */
  x: number | string;
  y: number;
}
export interface DataChartSeries {
  name?: string;
  /** Explicit color override; otherwise drawn from the palette ramp. */
  color?: string;
  points: DataChartPoint[];
}
/** Where a card's figures come from and when they were true, for the line under it. */
export interface DataOrigin {
  /** Who published them, as a person would say it. */
  name: string;
  url?: string;
  /** An ISO date, or a period in words ("Q4 2025"). */
  asOf?: string;
}
export interface ChartArtifact {
  variant: DataChartVariant;
  title?: string;
  subtitle?: string;
  series: DataChartSeries[];
  xLabel?: string;
  yLabel?: string;
  /** Unit suffix appended to values in tooltips/axis (e.g. "%", "ms", "$"). */
  unit?: string;
  /** Start the value axis at zero. Bars always do; a line does only when this says so. */
  yFromZero?: boolean;
  /** A named kit palette ("brand" | "ocean" | "sunset" | "violet" | "bull" | "bear" | "mono"). */
  palette?: string;
  /** Every place on the bottom axis in order, when some have no figure in any series. */
  labels?: (string | number)[];
  source?: DataOrigin;
}

// A board of KPI tiles (stat + delta + sparkline/progress). The "at a glance"
// surface; tiles can also embed a full ChartArtifact.
export interface MetricTile {
  label: string;
  value: string | number;
  unit?: string;
  /** Signed change for a trend pill (absolute). */
  delta?: number;
  /** Percent change for the trend pill. */
  deltaPercent?: number;
  /** Which way is good news for this number. Without it the change is shown in plain ink: a rise in errors is not a win. */
  goodWhen?: 'up' | 'down' | 'neutral';
  /** Inline sparkline values. */
  spark?: number[];
  /** Progress ring as value/max. */
  progress?: { value: number; max: number };
  /** Status accent: tints the tile. */
  status?: 'good' | 'warn' | 'bad' | 'neutral';
  /** A full chart embedded in the tile. */
  chart?: ChartArtifact;
}
export interface MetricBoardArtifact {
  title?: string;
  /** Grid columns (1–4); defaults to an automatic fit. */
  columns?: 1 | 2 | 3 | 4;
  tiles: MetricTile[];
  /** What the changes are measured against ("the 30 days before"). */
  comparedWith?: string;
  source?: DataOrigin;
}

// --- Customizable dashboard (glass widget board) ---
// A drag-to-rearrange board of live widgets the model composes for ANY field — study
// plans, market watch, trip itineraries, fitness, project status. Rendered with the
// macOS-glass treatment (frosted cards over a soft gradient); layout edits persist
// locally per dashboard. Emitted by the `create_dashboard` tool.
export type DashboardWidgetKind =
  | 'clock'      // live time in one or more time zones
  | 'countdown'  // live countdown to a date/time (exam, launch, flight)
  | 'stat'       // big value + delta + sparkline
  | 'chart'      // line/area/bar chart
  | 'progress'   // goal progress ring
  | 'list'       // checklist / watchlist / steps
  | 'globe'      // minimalist globe with plotted points + great-circle arcs (flights, offices)
  | 'note'       // freeform markdown-ish note / quote
  | 'links';     // quick links

export interface DashboardGlobePoint { label: string; lat: number; lon: number; }
export interface DashboardWidget {
  id: string;
  kind: DashboardWidgetKind;
  title?: string;
  /** Grid footprint: sm = 1 cell, md = 2 cells wide, lg = full row. */
  size?: 'sm' | 'md' | 'lg';
  /** clock */
  timeZones?: { label: string; tz: string }[];
  /** countdown */
  target?: string; // ISO datetime
  /** stat */
  value?: string | number;
  unit?: string;
  delta?: number;
  deltaPercent?: number;
  spark?: number[];
  /** chart */
  points?: { x: string | number; y: number }[];
  chartVariant?: 'line' | 'area' | 'bar';
  /** progress */
  progress?: { value: number; max: number; label?: string };
  /** list */
  items?: { text: string; done?: boolean; meta?: string }[];
  /** globe */
  globePoints?: DashboardGlobePoint[];
  /** Arcs drawn between point labels, e.g. [["SFO","NRT"]] for a flight path. */
  globeArcs?: [string, string][];
  /** note */
  text?: string;
  /** links */
  links?: { label: string; url: string }[];
}

export interface DashboardArtifact {
  title: string;
  subtitle?: string;
  widgets: DashboardWidget[];
  source?: DataOrigin;
}

// --- Live board (an auto-saved, self-refreshing dashboard) ---
// Emitted by `pin_live_board` (and by `plan_trip` for a trip). Unlike `dashboard` (a static board
// whose data the model typed), every tile here is ONE live call — a REFRESHABLE_TOOLS member or a
// self-fetching client tile (the user's calendar/inbox) — so the board keeps itself current. The
// client saves it to Dashboards on arrival, keyed by `key` (re-pinning updates, never duplicates).
export interface LiveBoardTile {
  tool: string;
  args: Record<string, unknown>;
  label?: string;
  density: 'compact' | 'detailed';
  /** What the first read of this tile brought back, for the card in the chat. */
  seen?: LiveBoardSeen;
}
/** One reading of a live tile: only what the source gave. */
export interface LiveBoardSeen {
  price?: number;
  currency?: string;
  changePct?: number;
  tempC?: number;
  sky?: string;
  /** What one unit of the first currency costs in the second. */
  rate?: number;
  /** The newest headline. */
  story?: string;
  status?: FlightPhase;
  delayMin?: number;
}
export interface LiveBoardArtifact {
  /** Stable identity: the same key updates the same saved board. */
  key: string;
  name: string;
  icon?: string;
  /** One line on what the board is for. */
  reason?: string;
  tiles: LiveBoardTile[];
  /** Labels of tiles the server left out because they returned no data. */
  dropped?: string[];
  /** When the tiles were first read (ISO). */
  seenAt?: string;
  /** Set when chat changes a board the person already has: `tiles` is empty and the app applies these. */
  update?: BoardUpdate;
}

// --- Generic data table ---
// A schema-driven, sortable, typed table — the workhorse for any tabular/financial
// data (watchlists, holdings, fundamentals, comparisons, screeners). Each column
// declares how its cells render (currency, percent, signed delta, sparkline, badge),
// so the same artifact powers everything from a peer comparison to a portfolio book.
export type DataTableCellKind =
  | 'text'
  | 'number'
  | 'currency'
  | 'percent'
  | 'delta'
  | 'deltaPercent'
  | 'spark'
  | 'badge';
export interface DataTableColumn {
  /** Header label. */
  label: string;
  /** How cells in this column render. Defaults to 'text'. */
  kind?: DataTableCellKind;
  align?: 'left' | 'right' | 'center';
  /** ISO 4217 currency for 'currency' cells (column default; a cell may override). */
  currency?: string;
  /** Whether this column can be sorted (defaults true for numeric kinds). */
  sortable?: boolean;
}
/** A single primitive value, or a richer cell with adornments. */
export type DataTableValue = string | number | null;
export interface DataTableCell {
  value?: DataTableValue;
  /** Recent values for a 'spark' cell (inline sparkline). */
  spark?: number[];
  /** Explicit color (badge background / text tint), overrides the kind default. */
  color?: string;
  /** A small secondary line under the value (e.g. a ticker under a name). */
  sub?: string;
  /** Make the cell a link. */
  href?: string;
  /** Per-cell currency override for 'currency' kind. */
  currency?: string;
}
/** One row: an array of cells aligned to `columns` (primitive or rich cell). */
export type DataTableRowCell = DataTableValue | DataTableCell;
export interface DataTableArtifact {
  title?: string;
  subtitle?: string;
  columns: DataTableColumn[];
  rows: DataTableRowCell[][];
  /** Initial sort. */
  sort?: { column: number; dir: 'asc' | 'desc' };
  /** A named kit palette for the accent strip. */
  palette?: string;
  /** A footnote under the table (source, as-of, methodology). */
  caption?: string;
  source?: DataOrigin;
}

// --- Market heatmap ---
// A colored grid of tickers/sectors, tinted green→red by their change. Optional
// `weight` (e.g. market cap) sizes the tiles, giving a treemap-like market map.
export interface HeatmapCell {
  label: string;
  /** Value that drives the color (a change %, by default). */
  value?: number;
  /** Secondary text (price, market cap, etc.). */
  sub?: string;
  /** Relative tile size (e.g. market cap). */
  weight?: number;
  href?: string;
  /** The full name, when `label` is a symbol. */
  name?: string;
}
export interface HeatmapGroup {
  name?: string;
  cells: HeatmapCell[];
}
export interface HeatmapArtifact {
  title?: string;
  subtitle?: string;
  /** Grouped tiles (e.g. by sector). Use this OR `cells`. */
  groups?: HeatmapGroup[];
  /** Flat tiles when no grouping is needed. */
  cells?: HeatmapCell[];
  /** Unit appended to the value in tiles (default '%'). */
  unit?: string;
  caption?: string;
  /** What a tile's size stands for, in words: "market value". Absent when the sizes were not read from a source. */
  sizedBy?: string;
  stamp?: DataStamp;
  /** Asked for, and no source had a price. */
  missing?: string[];
}

// --- Generative UI (agent-composed layouts) ---
// A safe, WHITELISTED block tree the model emits to compose a BESPOKE in-chat layout
// when no fixed card fits ("custom-build structures, alignments"). Rendered by
// GenerativeUICard from the Primitive Kit only — no raw HTML, no code execution. The
// renderer normalizes/validates first (depth + node caps, prop coercion, src
// allowlisting), so a malformed or oversized tree degrades gracefully instead of
// throwing. This is also the canonical render target the code sandbox emits into.
export type UIBlockGap = 0 | 1 | 2 | 3 | 4;
export type UIAlign = 'start' | 'center' | 'end' | 'stretch' | 'baseline';

export interface UIStackBlock { kind: 'stack'; gap?: UIBlockGap; align?: UIAlign; children: UIBlock[] }
export interface UIRowBlock { kind: 'row'; gap?: UIBlockGap; align?: UIAlign; wrap?: boolean; children: UIBlock[] }
export interface UIGridBlock { kind: 'grid'; columns?: 1 | 2 | 3 | 4; gap?: UIBlockGap; children: UIBlock[] }
export interface UISectionBlock { kind: 'section'; title?: string; accent?: string; children: UIBlock[] }
export interface UIDividerBlock { kind: 'divider' }
export interface UIHeadingBlock { kind: 'heading'; text: string; level?: 1 | 2 | 3 }
export interface UITextBlock { kind: 'text'; text: string; tone?: 'default' | 'muted' | 'strong'; align?: 'left' | 'center' | 'right' }
export interface UIBadgeBlock { kind: 'badge'; text: string; tone?: 'neutral' | 'good' | 'warn' | 'bad' | 'info' }
export interface UIPillBlock { kind: 'pill'; label?: string; change?: number; changePercent?: number }
export interface UIKeyValueBlock { kind: 'keyValue'; items: { label: string; value: string }[] }
export interface UICalloutBlock { kind: 'callout'; tone?: 'info' | 'good' | 'warn' | 'bad'; title?: string; text: string }
export interface UIImageBlock { kind: 'image'; src: string; alt?: string; caption?: string; ratio?: '1:1' | '4:3' | '16:9' }
export interface UIProgressBlock { kind: 'progress'; value: number; max?: number; label?: string; color?: string }
export interface UIMetricBlock { kind: 'metric'; label: string; value: string | number; unit?: string; delta?: number; deltaPercent?: number; spark?: number[] }
export interface UISparklineBlock { kind: 'sparkline'; values: number[]; color?: string }
export interface UITimelineBlock { kind: 'timeline'; items: { title: string; time?: string; text?: string; accent?: string }[] }
export interface UIRatingBlock { kind: 'rating'; value: number; max?: number; count?: number; label?: string }
export interface UITagsBlock { kind: 'tags'; items: string[] }
export interface UIGaugeBlock { kind: 'gauge'; value: number; max?: number; label?: string; unit?: string; color?: string }
export interface UIBarsBlock { kind: 'bars'; items: { label: string; value: number; color?: string }[]; max?: number }
export interface UIStepsBlock { kind: 'steps'; items: { title: string; text?: string }[] }
export interface UIQuoteBlock { kind: 'quote'; text: string; author?: string }
export interface UIMapBlock { kind: 'map'; markers: { lat: number; lng: number; label: string; category?: string; color?: string }[]; connect?: boolean }
export interface UIChartBlock { kind: 'chart'; chart: ChartArtifact }
export interface UITableBlock { kind: 'table'; table: DataTableArtifact }

export type UIBlock =
  | UIStackBlock | UIRowBlock | UIGridBlock | UISectionBlock | UIDividerBlock
  | UIHeadingBlock | UITextBlock | UIBadgeBlock | UIPillBlock | UIKeyValueBlock
  | UICalloutBlock | UIImageBlock | UIProgressBlock | UITimelineBlock | UIRatingBlock | UITagsBlock | UIGaugeBlock | UIBarsBlock
  | UIStepsBlock | UIQuoteBlock | UIMapBlock | UIMetricBlock | UISparklineBlock | UIChartBlock | UITableBlock;

/**
 * An interactive 3D model made of named parts (`design_3d`, server: ai/tools/design3d.ts `build_3d_design`). The shape
 * language, the solver and the limits live in shared/design3d; the card reads the data through normalizeDesignData.
 */
export type Design3DArtifact = Design3DData;

export interface GenerativeUIArtifact {
  title?: string;
  subtitle?: string;
  /** Accent hex for the card strip. */
  accent?: string;
  /** A named kit palette ("brand" | "ocean" | "sunset" | "violet" | "bull" | "bear" | "mono"). */
  palette?: string;
  /** Where the figures in it come from. */
  source?: DataOrigin;
  /** The block tree. */
  root: UIBlock;
}

// --- Custom React component (sandboxed) ---
/** A bespoke, fully-custom widget: a self-contained React/TSX component the model (or
 *  an MCP like 21st.dev) authors on demand, rendered in a sandboxed iframe (Sandpack)
 *  so it can never touch the host page, cookies or our origin. For genuinely custom
 *  interactivity beyond render_ui's block kit. Emitted by the `render_react` tool. */
/**
 * An app built with Code Studio before it was retired (ADR 0005). No tool emits this any
 * more; old chats still carry it, so it renders read-only with a .zip download.
 */
export interface LegacyCodeStudioArtifact {
  title: string;
  description?: string;
  files: { path: string; content: string; language?: string }[];
  template?: string;
}

export interface ReactComponentArtifact {
  /** A self-contained component module with `export default function App() {…}`. */
  code: string;
  title?: string;
  description?: string;
  /** Sandbox preview height in px (default 320). */
  height?: number;
  /** Extra npm dependencies the component imports, as { name: semver }. */
  dependencies?: Record<string, string>;
}

// --- Finance terminal ---
// The flagship composite: a single artifact that assembles a focus quote, a KPI
// ribbon, a watchlist/movers table, a sector heatmap, supporting charts and a news
// rail into one Bloomberg-style terminal panel. Every section is optional and reuses
// the existing artifact shapes, so the model can compose a partial terminal cheaply.
export interface TerminalNewsItem {
  title: string;
  url?: string;
  source?: string;
  publishedAt?: string;
}
export interface FinanceTerminalArtifact {
  title?: string;
  subtitle?: string;
  /** When and by whom the prices were read, in words. `stamp` says it since the cards carry one. */
  asOf?: string;
  stamp?: DataStamp;
  /** Asked for, and no source had a price. */
  missing?: string[];
  /** A named kit palette for the terminal accent. */
  palette?: string;
  /** The featured instrument — renders the full interactive MarketCard. */
  focus?: StockQuoteArtifact;
  /** A KPI ribbon (indices, breadth, totals). */
  metrics?: MetricBoardArtifact;
  /** Watchlist / movers / holdings as a typed table. */
  table?: DataTableArtifact;
  /** Sector / market heatmap. */
  heatmap?: HeatmapArtifact;
  /** Supporting charts (allocation, performance, correlation, …). */
  charts?: ChartArtifact[];
  /** A compact news rail relevant to the terminal's focus. */
  news?: TerminalNewsItem[];
  /** The indices and the watched names as quotes. Older cards have `metrics` and `table` instead. */
  indices?: TickerTapeItem[];
  watch?: TickerTapeItem[];
}

// --- Agent swarm ---
// One specialized agent's run within a swarm. Streamed to the client so the user
// watches the plan execute (which agents, doing what, with what status).
export type SwarmAgentStatus = 'pending' | 'running' | 'done' | 'error';
export interface SwarmAgentRun {
  /** Agent id from the registry (e.g. "news", "finance"). */
  id: string;
  name: string;
  /** The specific subtask assigned to this agent. */
  task: string;
  status: SwarmAgentStatus;
  /** Short summary of what the agent found (filled when done). */
  summary?: string;
  /** Tools the agent ran. */
  toolEvents?: ChatToolEvent[];
  /** Verifier confidence in this finding, 0–1 (Phase 9). Filled after the verify stage. */
  confidence?: number;
  /** Verifier flags, e.g. "no_sources", "unverified_figures", "hedged" (Phase 9). */
  flags?: string[];
  /** When it began and ended, in ms since 1970. */
  startedAt?: number;
  endedAt?: number;
}
export interface SwarmTraceArtifact {
  goal: string;
  agents: SwarmAgentRun[];
}

// --- Live agent activity (the DEFAULT chat tool loop) ---
// The default chat agent's tool loop, streamed step-by-step so the user watches it
// work (search → read → fetch → synthesize) during the 20–60s tool-grounded window
// BEFORE any answer streams. It's the default-loop analogue of the swarm trace.
// Transient on the turn: the finalize step replaces the turn's artifacts with the
// server's, so the live card yields to the persistent "How it answered" panel once
// the answer lands — no duplication.
export type AgentActivityStatus = 'running' | 'done' | 'error';

export interface AgentActivityStep {
  /** Tool name as the agent called it (e.g. "web_search", "read_url"). */
  tool: string;
  /** The query/argument the agent passed, when present. */
  query?: string;
  status: AgentActivityStatus;
  /** Short result/error summary, filled when the step settles. */
  summary?: string;
  /** 0-based model⇄tool round this step belongs to. */
  round?: number;
  /** Internal: stable id the client uses to match a `start` event to its `end`. */
  id?: string;
  /** When it began and ended as this page saw it, in ms since 1970. */
  startedAt?: number;
  endedAt?: number;
}

export interface AgentActivityArtifact {
  steps: AgentActivityStep[];
  /** True once the loop finished (all steps settled). */
  done?: boolean;
}

/**
 * One live tool-loop event streamed over SSE (`agent_step`) from the default chat
 * loop: `start` when a tool begins, `end` when it settles. No-op turns (no tools)
 * emit none, so behavior is unchanged for plain chat.
 */
export interface AgentActivityEvent {
  phase: 'start' | 'end';
  tool: string;
  query?: string;
  /** Present on `end`. */
  ok?: boolean;
  /** Present on `end`: short result/error summary. */
  summary?: string;
  /** Index within the round (orders concurrently-dispatched tools). */
  index: number;
  /** 0-based model⇄tool round. */
  iteration: number;
}

/** A premium deep-research report header — summarizes the investigation behind the brief. */
export interface ResearchReportArtifact {
  topic: string;
  depth: 'quick' | 'standard' | 'exhaustive';
  audience?: string;
  /** The sub-questions the engine investigated. */
  questions: string[];
  /** Distinct sources gathered. */
  sourceCount: number;
  /** How many sources were fetched & read in full (vs. snippet only). */
  readCount: number;
  /** In the order the brief numbers them. `read`: opened and read in full, not only the search result. */
  sources: { title: string; url: string; read?: boolean; date?: string; snippet?: string }[];
  /** Each question with the numbers (from 1) of the pages found for it. `unasked`: it could not be searched. */
  findings?: { question: string; sources: number[]; unasked?: boolean }[];
  /** The brief's own conclusion, in Markdown with its [n] marks. */
  answer?: string;
  sections?: { heading: string; text: string; cites: number[] }[];
  finishedAt?: string;
  tookMs?: number;
}

// ── Recipes ─────────────────────────────────────────────────────────────────
// A reusable, parameterized agent workflow (native port of goose recipes). These
// mirror the server schema in server/src/ai/recipes/schema.ts.

export type RecipeParameterType = 'string' | 'number' | 'boolean' | 'select';
export type RecipeRequirement = 'required' | 'optional' | 'user_prompt';

export interface RecipeParameterView {
  key: string;
  input_type: RecipeParameterType;
  requirement: RecipeRequirement;
  description?: string;
  default?: string | number | boolean;
  options?: string[];
}

/** A recipe summary card (browse / save confirmation). */
export interface RecipeCardArtifact {
  id?: string;
  slug?: string;
  title: string;
  description: string;
  instructions?: string;
  prompt?: string;
  parameters?: RecipeParameterView[];
  tools?: string[];
  agents?: string[];
  swarm?: boolean;
  activities?: string[];
  builtin?: boolean;
}

/** A record of a recipe run: which recipe, with which parameters, and the outcome. */
export interface RecipeRunArtifact {
  recipeId?: string;
  title: string;
  description?: string;
  params: { key: string; value: string }[];
  mode: 'swarm' | 'agent';
  status: 'done' | 'error';
  /** Structured output when the recipe declared a response schema. */
  structured?: unknown;
  activities?: string[];
  /** What it used on the way: each tool, how often, and how often it came back without an answer. */
  steps?: { tool: string; times: number; failed?: number }[];
  /** How many pages the answer names as sources. */
  sources?: number;
  /** How long it took. */
  seconds?: number;
}

/**
 * A page an answer drew on. Everything but `url` and `title` is newer than the oldest saved chats, so a reader of it
 * must do without. The words are always copied from the page or the search result, never written (shared/citations.ts).
 */
export type ChatCitation = {
  url: string;
  title?: string;
  /** What the page says about it, at most 400 characters. */
  snippet?: string;
  /** When the page or the search result was read (ISO). */
  readAt?: string;
  /** When the page says it was published or updated (ISO, or YYYY-MM-DD). */
  publishedAt?: string;
  /** Who published it, when the address does not say (a news redirect): "reuters.com", "Reuters". */
  site?: string;
  /** The credit its licence asks for: "Wikipedia, CC BY-SA 4.0". */
  credit?: string;
  /** What the answer calls it: 3 when the answer says "[3]". Only set when that is certain. */
  n?: number;
};

export type ChatResponse = {
  text: string;
  /** The actual model that produced the answer (may differ from requested — see requestedModel). */
  model: string;
  /** The model the user/app asked for, before any plan coercion or rate-limit fallback. */
  requestedModel?: string;
  source: ProviderId;
  reasoningLevel: ChatReasoningLevel;
  webSearch: boolean;
  /** Step-by-step reasoning trace, when the model exposed one. */
  reasoning?: string;
  /** Web citations gathered when web search or DuckDuckGo search ran. */
  citations?: ChatCitation[];
  /** Tools the agent ran this turn (DuckDuckGo etc.). */
  toolEvents?: ChatToolEvent[];
  /** Images surfaced by an image-search tool. */
  images?: ChatToolImage[];
  /** Typed rich-output artifacts (weather, etc.) for the component renderer. */
  artifacts?: ChatArtifact[];
  /** Capability gaps this turn (degraded/failed/missing tools or data). */
  notices?: CapabilityNotice[];
  usage?: ApiUsage;
  billing?: ApiBillingInfo;
  /**
   * True when connected-account content entered this reply. Echo it on that assistant turn
   * (ChatRequestMessage.connectorData) so a later free-model turn of the chat is refused exactly.
   */
  connectorData?: boolean;
  /** How big this turn was, for the page's context view. Absent when no model call was measured (an agent team). */
  context?: ChatContextReceipt;
};

/** POST /api/chat/memory: the merged long-term memory. */
export type ChatMemoryResponse = {
  memory: string;
  /**
   * The memory was distilled from a conversation that carries, or may carry, connected-account
   * content. Keep this flag with the local memory until the memory is cleared, and never compose
   * that memory into a turn that may run on a free model.
   */
  connectorData?: boolean;
  /** 'usage': the included usage is used up, so the memory came back unchanged and nothing was spent. */
  skipped?: 'usage';
};

/** A platform capability and its current status (for the system dashboard). */
export type CapabilityStatus = {
  id: string;
  label: string;
  status: 'ok' | 'degraded' | 'unavailable';
  detail: string;
  /** Env var that would enable/upgrade it, when applicable. */
  envVar?: string;
};
export type CapabilityReport = {
  capabilities: CapabilityStatus[];
  /** Most recent capability-gap notices observed at runtime. */
  recentNotices: CapabilityNotice[];
};

// --- System dashboard (admin) ---
/** Live health of an upstream tool API. */
export type ToolHealth = {
  id: string;
  label: string;
  ok: boolean;
  /** Round-trip latency in ms (when reachable). */
  latencyMs?: number;
  status?: number;
  error?: string;
  /** When it last answered a tool. */
  lastOkAt?: string;
  /** No tool has asked it since the server started, so nothing is known. */
  idle?: true;
};
/** A platform dependency, its documented free-tier limit, and live status when known. */
export type DependencyInfo = {
  id: string;
  label: string;
  /** Human description of the free-tier / documented limit. */
  freeTier: string;
  /** True when we have a token/config to read live usage from this vendor. */
  connected: boolean;
  /** Env var that connects live metrics, when applicable. */
  envVar?: string;
  /** Live usage summary when connected (else undefined). */
  live?: { label: string; used?: number; limit?: number; detail?: string };
  docsUrl?: string;
};
export type SystemDashboard = {
  generatedAt: string;
  version: { appVersion: string; gitSha: string; buildTimestamp: string };
  capabilities: CapabilityStatus[];
  recentNotices: CapabilityNotice[];
  toolHealth: ToolHealth[];
  dependencies: DependencyInfo[];
  rateLimits: { scope: string; perWindow: number; windowMs: number }[];
};

export type BillingReserveResponse =
  | { allowed: true; reservation: ReservationState }
  | { allowed: false; details: LimitExceededDetails };

export type SystemStatusResponse = {
  status: 'ok' | 'error';
  message?: string;
  supabaseConfigured?: boolean;
  storagePersistenceEnabled?: boolean;
};

export type SystemDiagnosticsResponse = {
  status: 'ok' | 'error';
  geminiKeyPresent: boolean;
  pixazoKeyPresent: boolean;
  message?: string;
  supabaseConfigured?: boolean;
  storagePersistenceEnabled?: boolean;
};

export type SystemVersionResponse = {
  appVersion: string;
  gitSha: string;
  buildTimestamp: string;
  worldExtractionContractVersion: number;
};

// ── Telemetry & Feedback ─────────────────────────────────────────────────────
// Captured client → server (POST /api/telemetry/{events,feedback}) to power
// product observability — failed chats, errors, app crashes, informative logs —
// and the feedback loop: like/dislike on responses & errors plus general platform
// feedback (category + sentiment + comment). Persisted to Supabase by the service
// role; see server/sql/telemetry_feedback.sql.

export type TelemetrySeverity = 'debug' | 'info' | 'warn' | 'error' | 'critical';

/** Product surface a signal came from, so analytics can be sliced by system. */
export type TelemetrySource =
  | 'ai_chat'
  | 'code_studio'
  | 'universal_assistant'
  | 'comic_studio'
  | 'client'
  | 'server'
  | 'unknown';

export interface TelemetryEventInput {
  /** Coarse category: 'error' | 'chat_failed' | 'app_crash' | 'unhandled_rejection' | 'log' | … */
  eventType: string;
  severity?: TelemetrySeverity;
  source?: TelemetrySource;
  /** App view / route the event happened on. */
  surface?: string;
  /** Short human-readable summary. */
  message?: string;
  /** Client session id (chat session id or per-tab id) that groups a flow. */
  sessionId?: string;
  /** ISO timestamp captured on the client when the event occurred. */
  clientTs?: string;
  /** Extra structured context (model, status, stack, url, …). */
  metadata?: Record<string, unknown>;
}

export interface TelemetryIngestRequest {
  events: TelemetryEventInput[];
}

export interface TelemetryIngestResponse {
  ok: boolean;
  accepted: number;
  persisted: boolean;
}

export type FeedbackVoteValue = 'like' | 'dislike';
export type FeedbackSentiment = 'positive' | 'neutral' | 'negative' | 'frustrated';

export type FeedbackTargetType =
  | 'chat_response'
  | 'universal_assistant'
  /** A Comic Studio Director reply (targetId = the message id; sessionId = the comic's id). */
  | 'comic_reply'
  | 'error'
  | 'app_crash'
  | 'studio'
  | 'platform';

export interface FeedbackInput {
  targetType: FeedbackTargetType;
  /** Id of the thing being rated (message id, error id, …) when applicable. */
  targetId?: string;
  vote?: FeedbackVoteValue;
  /** General-feedback category, e.g. 'AI response quality'. */
  category?: string;
  sentiment?: FeedbackSentiment;
  /** Free-text note (dislike reason / general comment). */
  comment?: string;
  source?: TelemetrySource;
  surface?: string;
  sessionId?: string;
  clientTs?: string;
  metadata?: Record<string, unknown>;
}

export interface FeedbackResponse {
  ok: boolean;
  persisted: boolean;
}

/** Rating kinds a signed-in person may take back (Undo): their own ratings of a reply, nothing else. */
export const WITHDRAWABLE_FEEDBACK_TARGETS = ['comic_reply'] as const;
export type WithdrawableFeedbackTarget = (typeof WITHDRAWABLE_FEEDBACK_TARGETS)[number];

/** POST /api/telemetry/feedback/withdraw: take back the person's own rating of one reply (the rating's Undo). */
export interface FeedbackWithdrawInput {
  targetType: WithdrawableFeedbackTarget;
  targetId: string;
}

export interface FeedbackWithdrawResponse {
  ok: boolean;
  /** The rating is gone (or was never stored): false only when it could not be removed. */
  withdrawn: boolean;
}

/** General-feedback categories surfaced in the feedback widget. */
export const FEEDBACK_CATEGORIES = [
  'AI response quality',
  'Bug or error',
  'Speed / performance',
  'Confusing UI',
  'Missing feature',
  'Billing or credits',
  'Other'
] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];
