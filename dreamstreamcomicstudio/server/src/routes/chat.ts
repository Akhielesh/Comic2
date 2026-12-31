import { MAX_IMAGE_ATTACHMENTS, MAX_INLINE_ATTACHMENT_CHARS } from '../../../shared/attachmentLimits.js';
import { Router, type Response } from 'express';
import type { ChatRequest, ChatResponse, ChatClientContext } from '../../../apiTypes.js';
import { REFRESHABLE_TOOLS } from '../../../apiTypes.js';
import {
  runChat,
  answerTokenBudget,
  isStudyIntent,
  isTrivialChat,
  isFastLaneChat,
  needsFreshData,
  buildContextBlock,
  filesPrompt,
  CHAT_SYSTEM_PROMPT,
  type ChatReasoningLevel,
  type ChatAttachmentInput,
  type TurnBudget
} from '../ai/chat.js';
import { spentUsageOf, type MeteredUsage } from '../ai/usage.js';
import { isTurnStopped, throwIfStopped } from '../ai/abort.js';
import { CHAT_TOOL_OUTPUT_MAX } from '../ai/tools/capToolOutput.js';
import { buildSettleEstimateFromUsage } from '../services/costEstimator.js';
import { runSwarm } from '../ai/agents/orchestrator.js';
import { makeSwarmTool, SWARM_TOOL_NAME } from '../ai/agents/swarmTool.js';
import { makeDelegateTool, DELEGATE_TOOL_NAME } from '../ai/agents/delegateTool.js';
import { makeDeepResearchTool, DEEP_RESEARCH_TOOL_NAME } from '../ai/research/deepResearchTool.js';
import {
  makePlanTripTool,
  PLAN_TRIP_TOOL_NAME,
  TRIP_CALL_INPUT_TOKENS,
  TRIP_CALL_OUTPUT_TOKENS,
  TRIP_MODEL_CALLS,
  type TripModels
} from '../ai/trip/planTripTool.js';
import { sanitizeTripContext } from '../ai/trip/tripContext.js';
import { TRIP_TOOLKIT } from '../ai/trip/tripGuidance.js';
import { isTripTurn, mayBeTripTurn } from '../ai/trip/tripTurn.js';
import type { TripChatContext } from '../../../shared/trip/context.js';
import { geoFromEdgeHeader } from '../ai/clientGeo.js';
import { IMAGE_TOOL_NAME, OFFER_PICTURE_TOOL_NAME, makeImageTool, makeOfferPictureTool, imageGenAvailable, pictureWay, type ImageKeys } from '../ai/tools/imageGen.js';
import { sanitizeCustomAgents } from '../ai/agents/registry.js';
import type { AgentDefinition } from '../ai/agents/registry.js';
import { loadCustomAgentDefinitions } from '../services/customAgents.js';
import { pickTextModel, pickTextModelChain, pickSmartChatModel, TEXT_FALLBACK } from '../ai/autoRouter.js';
import type { AnnotatedModel } from '../ai/catalogAnnotations.js';
import { isSharedKeyCapped } from '../ai/providerCircuit.js';
import {
  AUTO_PROVIDER_ORDER,
  chooseSource,
  directModelId,
  isBlindDirectModel,
  movedNotice,
  nextSource,
  noSourceMessage,
  PICTURE_SENT_EARLIER,
  readTurnRouting,
  sameModelElsewhere,
  seeingDirectModel,
  type ChosenSource,
  type SourceKeys,
  type TurnMove
} from '../ai/turnSource.js';
import type { StandIn, StandInNeed } from '../ai/standIns.js';
import { staticModelsFor } from '../ai/providers/staticModels.js';
import { allowedProviderFilter } from '../middleware/keys.js';
import { wantsReferenceDocs } from '../ai/chatIntent.js';
import { gatheredMessage } from '../ai/turnFindings.js';
import { createTurnReport, wantsStreamV2, type SendEvent, type TurnReport } from '../ai/chatTurnReport.js';
import { findTurnRun, openTurnRun, stopTurnRun, turnRunOf, turnStarted } from '../ai/turnLog.js';
import { foldTurn, isRecord, readContextSummary, summaryAsReply } from '../ai/contextFold.js';
import { contextForTurn, type TurnContext } from '../ai/contextTurn.js';
import { privateTitle } from '../../../shared/medicines/question.js';
import { MAX_MESSAGE_CHARS } from '../../../shared/context/limits.js';
import { cutMiddle } from '../../../shared/context/cut.js';
import { seedTextModelHealth, textModelHealthReport } from '../ai/textModelHealth.js';
import { errorHandler } from '../middleware/errors.js';
import { defaultModelForProvider } from '../ai/gateway.js';
import { NVIDIA_TEXT_MODEL, OPENROUTER_TEXT_MODEL, OPENROUTER_SMART_TEXT_MODEL, TEXT_REQUEST_TIMEOUT_MS, JSON_TOOL_PROTOCOL_ENABLED } from '../config.js';
import { listConnections, type ConnectionRow } from '../connectors/store.js';
import { primaryConnectorToolNames } from '../ai/tools/connectors.js';
import { LIVE_BOARD_TOOL_NAME } from '../ai/tools/liveBoard.js';
import type { AIProviderId, ChatMessage, MessagePart } from '../ai/providers/types.js';
import { chatFailureCode, safeClientMessage } from '../ai/providers/errors.js';
import { isTextProvider, providerLabel } from '../../../shared/providers.js';
import { assertModelAllowedForUser } from '../services/modelAccessPolicy.js';
import { getCatalog } from '../services/modelCatalog.js';
import { getActiveModelPricingCatalog } from '../services/pricingCatalog.js';
import { productFitForModel } from '../../../shared/modelCapabilities.js';
import {
  rememberUserMemories,
  listMemoriesForSettings,
  deleteUserMemory,
  deleteAllUserMemories,
  isMemoryEnabled,
  setMemoryEnabled
} from '../services/userMemory.js';
import { recordUnreservedHelperUsage } from '../services/billingLedger.js';
import { recordModelUsage } from '../services/modelStats.js';
import { assistantContextJson, sanitizeAssistantContext } from '../ai/assistantPolicy.js';
import { design3DStage, resolveTools, type ChatTool } from '../ai/tools/registry.js';
import { DESIGN3D_TOOL_NAME, readRequestDesign } from '../../../shared/design3d/index.js';
import { stageAllows } from '../../../shared/comic/capabilities.js';
import { boardBlock, coercePlannerBoard, parseBoardPlan, plannerSystemPrompt, tileToolCheatsheet, toLegacyPlan } from '../ai/dashboardPlanner.js';
import { PLATFORM_ROLLOUT_TOOL_NAMES } from '../../../toolCatalog.js';
import { readFollowUp } from '../ai/capability/followUp.js';
import { chatFilesRefusal, readChatFiles, type ChatFile } from '../ai/files/chatFiles.js';
import { makeReadFileTool } from '../ai/tools/readFile.js';
import { withoutMaterial } from '../../../shared/files/blocks.js';
import { ACCOUNTS, personalReads, wantsPicture, type AccountId } from '../ai/capability/intents.js';
import { ACCOUNT_OF_TOOL, composeToolset, toolRunnable } from '../ai/capability/toolset.js';
import { is3DDesignIntent } from '../ai/capability/design3dIntent.js';
import { capabilityMapBlock } from '../ai/capability/capabilityMap.js';
import { TOOLBOX_SPEC, type TurnCapability } from '../ai/capability/toolbox.js';
import type { CapabilityState } from '../ai/capability/abilities.js';
import { readerNotice, readerNotices } from '../ai/capability/readerNotice.js';
import type { ToolContext } from '../ai/tools/types.js';
import { isGoogleOAuthConfigured } from '../connectors/oauth.js';
import { hasStudioProduct } from '../middleware/studioProduct.js';
import { addressesPastedIn, addressesTypedIn, bindPlatformScope, platformDocsFor, platformToolContext } from '../ai/tools/platformDocs.js';
import { buildMcpTools, MCP_LIST_BUDGET_MS } from '../ai/tools/mcpClient.js';
import { enabledMcpConfigs } from '../services/mcpRegistry.js';
import { ALWAYS_ON_STUDIO_MCP_SERVERS, envDesignMcpServers, externalMcpEnabled } from '../ai/studio/designSystem.js';
import { applyGuardrails } from '../ai/guardrails.js';
import type { CapabilityNotice, McpServerConfig } from '../../../apiTypes.js';
import { unfurlUrl } from '../ai/tools/unfurl.js';
import { readArticleKept } from '../ai/tools/readArticle.js';
import { findOpenCoverage } from '../ai/tools/openCoverage.js';
import {
  attachBillingToPayload,
  consumeAllowanceNotices,
  formatLimitErrorResponse,
  hasByokForProvider,
  releaseReservedOperation,
  reserveForOperation,
  settleReservedOperation
} from '../services/usageEnforcer.js';
import {
  allowanceExhaustedMessage,
  isUsageExemptAdmin,
  meteringEnabled,
  USAGE_UNAVAILABLE_MESSAGE
} from '../services/platformAllowance.js';
import { spokenModelName } from '../../../shared/modelIdentity.js';
import { hasFreeSuffix } from '../../../shared/pricing.js';
import type { LimitExceededDetails } from '../../../shared/types/billing.js';
import { logger } from '../lib/logger.js';
import { askedByPerson } from '../lib/providerRest.js';
import {
  CLIENT_MEMORY_HEADING,
  connectedAccountsWithheldNote,
  connectedAccountsWithheldNotice,
  connectedDataFreeModelMessage,
  connectedDataProviderMessage,
  CONNECTED_DATA_BUDGET_SENTENCE,
  CONNECTED_DATA_FREE_MODEL_CODE,
  CONNECTED_MEMORY_PRODUCT,
  connectorDataSources,
  isConnectorMcpToolName,
  isConnectorToolName,
  isFreeModelId,
  messagesCarryConnectorData,
  withoutClientMemoryBlock,
  withoutConnectorTools,
  type ConnectorDataSource
} from '../ai/privacy/connectorData.js';
import {
  bindConnectorPrivacy,
  bindConnectorTurnDecision,
  connectorEgressProbe,
  runWithConnectorPrivacy,
  type ConnectorEgressProbe
} from '../ai/privacy/scope.js';
import { historyHasConnectorReply, recordConnectorReply } from '../ai/privacy/replyProvenance.js';
import { registerZeroPricedModelLookup } from '../ai/privacy/openrouterPolicy.js';
import { connectorProviderConfirmed } from '../ai/privacy/providerPolicies.js';

export const chatRouter = Router();

const MAX_ATTACHMENTS = MAX_IMAGE_ATTACHMENTS;

const REASONING_LEVELS: ChatReasoningLevel[] = ['none', 'low', 'medium', 'high'];
const isReasoningLevel = (value: unknown): value is ChatReasoningLevel =>
  typeof value === 'string' && (REASONING_LEVELS as string[]).includes(value);

/** Sanitize an inbound message into a provider ChatMessage (text + optional image parts). */
const sanitizeMessage = (raw: unknown): ChatMessage | null => {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const role = record.role === 'assistant' ? 'assistant' : record.role === 'user' ? 'user' : null;
  if (!role) return null;

  // Plain string content.
  if (typeof record.content === 'string') {
    const text = cutMiddle(record.content.trim(), MAX_MESSAGE_CHARS);
    if (!text) return null;
    return { role, content: text };
  }

  // Multimodal parts: text + image_url (data URL or public URL) for vision models.
  if (Array.isArray(record.content)) {
    const parts: MessagePart[] = [];
    let images = 0;
    for (const part of record.content) {
      if (!part || typeof part !== 'object') continue;
      const p = part as Record<string, unknown>;
      if (p.type === 'text' && typeof p.text === 'string' && p.text.trim()) {
        parts.push({ type: 'text', text: cutMiddle(p.text.trim(), MAX_MESSAGE_CHARS) });
      } else if (
        p.type === 'image_url' &&
        p.image_url &&
        typeof (p.image_url as Record<string, unknown>).url === 'string' &&
        images < MAX_ATTACHMENTS
      ) {
        images += 1;
        parts.push({ type: 'image_url', image_url: { url: (p.image_url as { url: string }).url } });
      }
    }
    if (parts.length === 0) return null;
    return { role, content: parts };
  }

  return null;
};

// Validate + clamp the client-supplied runtime context. Everything is optional and
// bounded; coordinates are coarsened to ~1km so we never store/forward precise
// location, and strings are length-capped to keep the system prompt tidy.
const sanitizeClientContext = (raw: unknown): ChatClientContext | undefined => {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown, max: number): string | undefined =>
    typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;
  const ctx: ChatClientContext = {};
  if (typeof r.now === 'string' && !Number.isNaN(Date.parse(r.now))) ctx.now = new Date(r.now).toISOString();
  ctx.timezone = str(r.timezone, 64);
  ctx.locale = str(r.locale, 32);
  if (r.units === 'metric' || r.units === 'imperial') ctx.units = r.units;
  if (r.savesBoards === true) ctx.savesBoards = true;
  if (r.location && typeof r.location === 'object') {
    const l = r.location as Record<string, unknown>;
    const num = (v: unknown): number | undefined =>
      typeof v === 'number' && Number.isFinite(v) ? v : undefined;
    const lat = num(l.lat);
    const lng = num(l.lng);
    const location: NonNullable<ChatClientContext['location']> = {
      city: str(l.city, 80),
      region: str(l.region, 80),
      country: str(l.country, 4)?.toUpperCase(),
      // Coarsen to 2 decimals (~1.1km) — enough for weather/news, never precise.
      lat: typeof lat === 'number' ? Math.round(lat * 100) / 100 : undefined,
      lng: typeof lng === 'number' ? Math.round(lng * 100) / 100 : undefined,
      approximate: true
    };
    if (location.city || location.region || location.country || typeof location.lat === 'number') {
      ctx.location = location;
    }
  }
  const hasAny = Object.values(ctx).some((v) => v !== undefined);
  return hasAny ? ctx : undefined;
};

// When the browser shared no location, the approximate place the API Worker attached from Cloudflare's own request
// data (X-DS-Geo, set only for the main host's /api/chat routes and /api/recipes/run; api-proxy/src/geoHeader.ts).
// It goes through sanitizeClientContext like a browser location, so the same caps apply. No IP is looked up anywhere.
const withEdgeLocation = (ctx: ChatClientContext | undefined, headers: Record<string, unknown> | undefined): ChatClientContext | undefined => {
  if (ctx?.location) return ctx;
  const location = sanitizeClientContext({ location: geoFromEdgeHeader(headers) })?.location;
  return location ? { ...(ctx || {}), location } : ctx;
};

type ResolvedProvider = ChosenSource;

const providerKeysOf = (req: any): SourceKeys => (req.apiKeys?.providerKeys || {}) as SourceKeys;

const freeOnlyOf = (req: any): boolean => (req.header('X-Free-Only') || '').toLowerCase() === 'true';

export const resolveChatProvider = (req: any, requestedSource?: string): ResolvedProvider | null => {
  // A client that says how the turn is routed is served by a source that works (ai/turnSource.ts), and its
  // X-Text-* headers count for nothing: they are the comic tools' choice, not this chat's.
  const routing = readTurnRouting(req.body, { source: requestedSource, freeOnly: freeOnlyOf(req) });
  if (routing) {
    const marked = messagesCarryConnectorData(Array.isArray(req.body?.messages) ? req.body.messages : []) || req.body?.contextSummary?.connectorData === true;
    return chooseSource(routing, providerKeysOf(req), allowedProviderFilter(req), (id) => marked && unconfirmedPlatformProvider(req, id));
  }

  const source = String(requestedSource || req.header('X-Text-Source') || '').trim().toLowerCase();
  const providerKeys = providerKeysOf(req);
  const keyFor = (id: string): string | undefined => providerKeys[id]?.key || undefined;

  // An older client: honor an EXPLICITLY requested source, never silently reroute to a different provider
  // (sending e.g. an NVIDIA model id to OpenRouter just 404s). If the requested source has
  // no usable key, fail clearly instead so the UI can say "add a key".
  if (source && isTextProvider(source)) {
    const key = keyFor(source);
    return key ? { provider: source, apiKey: key } : null;
  }

  // No specific source requested: use whatever key is available (auto), in preference order.
  for (const id of AUTO_PROVIDER_ORDER) {
    const key = keyFor(id);
    if (key) return { provider: id, apiKey: key };
  }
  return null;
};

type PreparedChat = {
  /** The room of the model and the measure of the turn (ai/contextTurn.ts). */
  context?: TurnContext;
  resolved: ResolvedProvider;
  messages: ChatMessage[];
  /** `messages` holds results of the unfinished answer before (ChatRequest.gathered). */
  grounded?: true;
  model: string;
  requestedModel: string;
  reasoningLevel: ChatReasoningLevel;
  webSearch: boolean;
  /** Sampling temperature: lowered on non-trivial turns for factual precision; undefined keeps the model default. */
  temperature?: number;
  systemPrompt?: string;
  /** OpenRouter server-side fallback chain (≤3) so dead/rate-limited models don't yield empty. */
  fallbackModels?: string[];
  dreamstreamContextJson?: string;
  tools: ChatTool[];
  clientContext?: ChatClientContext;
  customAgents: AgentDefinition[];
  /** Files attached to the current turn — surfaced to the model so it can read them. */
  attachments: ChatAttachmentInput[];
  /** The files of this chat with their words (ai/files/chatFiles.ts). In memory for this answer, never logged or kept. */
  files?: ChatFile[];
  /** The words of a file are in the question, so "according to the lease" has its source. */
  fromFiles?: true;
  /** The message is part of planning a trip; `current` is the one on this chat's board. */
  trip?: { current?: TripChatContext };
  /** The trip planner in `tools`: the models it may use, and how to build it again for others (the free re-plan). */
  planTrip?: { models: TripModels; make: (models: TripModels) => ChatTool };
  /** Authenticated user — enables cross-product memory retrieval/write-back. */
  userId?: string;
  /**
   * Usage budget (P2-PLATFORM-FOLLOWUP): the governed user's usage can't cover the paid chain,
   * so this turn runs on FREE models only — no paid `fallbackModel` retry, no paid web plugin,
   * no paid agent meta-tools. Set only by freeModelsOnlyPlan().
   */
  freeModelsOnly?: boolean;
  /**
   * Free-only mode (the client's `X-Free-Only` header, on by default): the user asked for free
   * models only, so the turn is offered no paid retry — not the provider-level `fallbackModel`
   * and not the engine's own timeout / empty-answer retry (the provider request carries
   * `freeOnly`). Set by prepareChat for OpenRouter turns; the budget re-plan (freeModelsOnly)
   * stays separate because it also strips the paid web plugin and the paid agent meta-tools.
   */
  noPaidRetry?: boolean;
  /**
   * Connected-account privacy (Google Limited Use, ai/privacy): set on OpenRouter turns of a
   * signed-in user or with marked history. Absent on every other turn (unchanged).
   */
  connectorPrivacy?: ConnectorTurnPrivacy;
  /**
   * Server memory retrieval must not embed its query (the last user message) through the platform
   * Gemini key: the conversation carries, or may carry, connected-account content and `gemini` is not
   * confirmed (CONNECTOR_PROVIDERS_CONFIRMED). Retrieval then uses full-text search and recency
   * (services/userMemory.ts noQueryEmbedding). A withheld turn of a user with (or maybe with)
   * connections never embeds it either, whatever is confirmed: runChatParams derives that half from
   * connectorPrivacy, so it also covers the usage-budget free re-plan (freeModelsOnlyPlan), which
   * withholds the turn after prepareChat ran.
   */
  memoryNoQueryEmbedding?: boolean;
  /** The person asked for this pinned model and no other (ChatRequest.onlyThisModel). */
  onlyThisModel?: boolean;
  /**
   * What this turn can do, and what is needed to bring a tool onto the table while it runs (ai/capability). Absent
   * when the turn has no tools or is small talk. Read only through turnCapability, which applies the turn's limits.
   */
  capability?: { state: CapabilityState; toolContext?: ToolContext; pictureTool: ChatTool };
  /** What the message follows on from (ai/capability/followUp.ts): the person's own words, and whether it answers an offer. */
  followUp?: { asked: string; follows: boolean };
  /** False when the picked model takes no tools of its own: it gets them in words instead (jsonToolProtocol.ts). */
  nativeTools?: boolean;
  /** Why connected accounts stay out of this reply. The server's own words: never mixed into what the client sent. */
  serverNote?: string;
  /** Notices about the turn's set-up, shown with the answer (a server of theirs that did not answer). */
  prepNotices?: CapabilityNotice[];
  /** The source or model that was chosen could not take this turn: who, and why. Said with the answer. */
  moves?: TurnMove[];
  /** The turn runs on the person's own key. */
  ownKey?: boolean;
  /**
   * Another service may finish the turn when this one fails. Unset when Settings keeps the chat on one provider, when
   * only the picked model may answer, and for a client that does not say how it routes.
   */
  mayMove?: {
    preferred?: AIProviderId;
    /** Nothing paid may take over: Free only, or a free model was picked. */
    freeOnly: boolean;
    /** Does the conversation carry, or may it carry, something from a connected account? */
    mayCarryConnected: () => Promise<boolean>;
  };
  /** The name a person knows a model by, once the catalog has loaded. */
  nameOf?: (model: string) => string | undefined;
};

/** What prepareChat decided about connected-account content for one turn (see ai/privacy/connectorData.ts). */
type ConnectorTurnPrivacy = {
  /** The turn carries connector content: every OpenRouter call denies data collection and no free model takes it. */
  connectorData: boolean;
  /** How connector content enters the turn (empty when it does not). */
  sources: ConnectorDataSource[];
  /** The turn runs on a free model (OpenRouter), so connected content is withheld (see `withheld`). */
  freeTurn: boolean;
  /**
   * Nothing derived from connected content reaches this turn: connector tools, the connector context
   * block, server memory rows distilled from connected content, and (for a user with connections, or
   * flagged client memory) the memory block the client composed. Set on a free turn, and on a direct
   * provider used through the platform key whose data terms the owner has not confirmed
   * (`unconfirmedProvider`; ai/privacy/providerPolicies.ts connectorProviderConfirmed).
   */
  withheld: boolean;
  /** The display name of the unconfirmed direct provider that made this turn `withheld` (for the copy). */
  unconfirmedProvider?: string;
  /** The client said its long-term memory was distilled from connected content (ChatRequest.memoryConnected). */
  memoryConnected: boolean;
  /** No free-model fallback (usage re-plan) may take this conversation: its history carries, or may carry, connector content. */
  blocksFreeFallback: boolean;
  /** The user has connected accounts (null: the lookup failed). */
  hasConnections: boolean | null;
  /** The message asked for connected data (the keyword router picked a connector tool) and the user has connections. */
  connectorIntent: boolean;
  /** The user chose free models (X-Free-Only), as opposed to a free fallback: decides the advice in the copy. */
  freeOnly: boolean;
};

/** The turn carries connected-account content (run its model calls in the privacy scope). */
const connectorTurn = (p: { connectorPrivacy?: ConnectorTurnPrivacy }): boolean => Boolean(p.connectorPrivacy?.connectorData);

/**
 * A turn that withholds connected content (a free turn, or an unconfirmed direct provider): connector
 * tools out, the connector context block off, the client-composed memory block stripped, and
 * (connections confirmed) this note so the model explains instead of guessing. `provider` names the
 * unconfirmed direct provider, when that is the reason.
 */
const withheldNote = (hasConnections: boolean | null, freeOnly: boolean, provider?: string): string | undefined =>
  hasConnections === true ? connectedAccountsWithheldNote(freeOnly, provider) : undefined;

/** The client's standing instructions with the server's note after them, for runs that take one text (swarm, recipes). */
export const promptWithNote = (p: { systemPrompt?: string; serverNote?: string }): string | undefined =>
  [p.systemPrompt, p.serverNote].filter(Boolean).join('\n\n') || undefined;

/**
 * A direct provider (not OpenRouter) used through the PLATFORM key whose data terms the owner has not
 * confirmed for connected accounts (ai/privacy/providerPolicies.ts, CONNECTOR_PROVIDERS_CONFIRMED):
 * fail closed — nothing derived from connected content goes to it. A user's own key is their account.
 */
export const unconfirmedPlatformProvider = (req: any, provider: string): boolean => {
  if (provider === 'openrouter') return false;
  const byok = Boolean(
    (req.apiKeys?.providerKeys as Partial<Record<string, { byok?: boolean }>> | undefined)?.[provider]?.byok
  );
  return !byok && !connectorProviderConfirmed(provider);
};

type PrepResult = { error: { status: number; body: unknown } } | { prepared: PreparedChat };

/** Models whose advisory plan-policy miss was already logged (see prepareChat). */
const policyAdvisoryLogged = new Set<string>();

/** The messages of a chat request, or why it cannot be answered. No lookups: a stream opens after this. */
type ReadTurn = {
  /** What the page sent. Its summary of older messages stands first, as the reply it is a record of. */
  incoming: ChatRequest['messages'];
  /** What the model reads: a record of the older messages, when there is one, then the newest word for word. */
  messages: ChatMessage[];
  /** Messages this request shortened itself (ai/contextFold.ts). */
  folded: number;
  /** There is a record in front, so replies of this chat came before. */
  earlier: boolean;
  /** The question was longer than one message may be. */
  cutQuestion: boolean;
};

const readTurnMessages = (body: Partial<ChatRequest>): { error: { status: number; body: unknown } } | ReadTurn => {
  const incoming = Array.isArray(body.messages) ? body.messages : [];
  const latestContent = incoming.at(-1)?.content;
  const exceedsCount = (Array.isArray(latestContent) && latestContent.filter(p => p?.type === 'image_url').length > MAX_IMAGE_ATTACHMENTS)
    || (Array.isArray(body.attachments) && body.attachments.length > MAX_IMAGE_ATTACHMENTS);
  const chars = incoming.reduce((n, m) => n + (Array.isArray(m?.content) ? m.content.reduce((sum, part) =>
    sum + (part?.type === 'image_url' && typeof part.image_url?.url === 'string' ? part.image_url.url.length : 0), 0) : 0), 0)
    + (Array.isArray(body.attachments) ? body.attachments.reduce((n, a) => n + (a && typeof a === 'object' && 'dataUri' in a && typeof a.dataUri === 'string' ? a.dataUri.length : 0), 0) : 0);
  if (exceedsCount || chars > MAX_INLINE_ATTACHMENT_CHARS) {
    return { error: { status: 400, body: { error: { message: 'Attach up to ten files and keep the total under 6 MB.' } } } };
  }
  const filesRefused = chatFilesRefusal(body.files);
  if (filesRefused) return { error: { status: 400, body: { error: { message: filesRefused } } } };
  // Older messages are never dropped without a word: they travel as a record in front (ai/contextFold.ts).
  const summary = readContextSummary(body.contextSummary);
  const { messages, folded, earlier } = foldTurn(
    incoming.map((raw) => ({ message: sanitizeMessage(raw), pinned: raw?.pinned === true })).filter((r): r is { message: ChatMessage; pinned: boolean } => r.message !== null),
    summary
  );
  const cutQuestion = [latestContent].flat().some((part) => (typeof part === 'string' ? part : part && 'text' in part ? part.text : '')?.length > MAX_MESSAGE_CHARS);

  if (messages.length === 0 || isRecord(messages[messages.length - 1])) {
    return { error: { status: 400, body: { error: { message: 'At least one message is required.' } } } };
  }
  if (messages[messages.length - 1].role !== 'user') {
    return { error: { status: 400, body: { error: { message: 'The last message must be from the user.' } } } };
  }
  // The privacy checks read `incoming`: a summary that came from connected accounts counts as the replies it stands for.
  return { incoming: summary ? [summaryAsReply(summary), ...incoming] : incoming, messages, folded, earlier, cutQuestion };
};

/**
 * The lookups a turn may need, started together before anything waits for one of them: planning then
 * reads each where it needs it. A lookup that fails is handled where it is read, as before.
 */
const startTurnLookups = (req: any, body: Partial<ChatRequest>, provider: string) => {
  const userId: string | undefined = req.user?.id;
  const quiet = <T>(p: Promise<T>): Promise<T> => {
    p.catch(() => undefined);
    return p;
  };
  const openrouter = provider === 'openrouter';
  const swarm = openrouter && ((Array.isArray(body.tools) && body.tools.includes(SWARM_TOOL_NAME)) || req.path?.endsWith('/swarm'));
  // Not awaited here: the reservation prices the turn from both.
  if (openrouter) quiet(getCatalog());
  if (userId) quiet(getActiveModelPricingCatalog());
  return {
    connections: userId ? listConnections(userId).catch(() => null) : Promise.resolve([] as ConnectionRow[]),
    platformDocs: quiet(platformDocsFor(req)),
    savedMcpServers: openrouter && userId ? enabledMcpConfigs(userId).catch(() => []) : Promise.resolve([] as McpServerConfig[]),
    savedAgents: swarm && userId ? quiet(loadCustomAgentDefinitions(userId)) : Promise.resolve([] as AgentDefinition[])
  };
};

/** Tools offered to the model in one turn: every spec rides on every call of the tool loop. */
const MAX_MODEL_TOOLS = 14;
/** One of them is open_toolbox, which brings the others (ai/capability/toolbox.ts). */
const MAX_MENU_TOOLS = MAX_MODEL_TOOLS - 1;
/** Room kept for the tools of the person's own MCP servers. */
const MCP_MIN_TOOLS = 6;

/** The MCP tools closest to the message, best first; the servers' own order decides between equals. */
const closestTools = (tools: ChatTool[], text: string, max: number): ChatTool[] => {
  if (tools.length <= max) return tools;
  const words = Array.from(new Set(text.toLowerCase().match(/[a-z0-9]{4,}/g) || []));
  const score = (t: ChatTool) => {
    const name = t.name.toLowerCase();
    const about = t.description.toLowerCase();
    return words.reduce((n, w) => n + (name.includes(w) ? 3 : about.includes(w) ? 1 : 0), 0);
  };
  return tools
    .map((tool, at) => ({ tool, at, score: score(tool) }))
    .sort((a, b) => b.score - a.score || a.at - b.at)
    .slice(0, max)
    .map((x) => x.tool);
};

/** The image keys the person saved themselves; the platform's own are left out. */
const ownImageKeys = (req: any, keys: ImageKeys): ImageKeys => ({
  ...keys,
  geminiKey: hasByokForProvider(req, 'gemini') ? keys.geminiKey : undefined,
  ideogramKey: hasByokForProvider(req, 'ideogram') ? keys.ideogramKey : undefined,
  pixazoKey: hasByokForProvider(req, 'pixazo') ? keys.pixazoKey : undefined
});

/**
 * What the engine needs to bring a tool onto the table while the turn runs. Built from the plan that will really run,
 * so a turn moved to free models after its usage ran out opens nothing that plan leaves out. A tool the turn may not
 * use is null, whoever asks for it by name:
 *   - nothing that reads an account this person has not linked, and no account tool at all on a turn that withholds them;
 *   - no tool that runs paid models of its own (the agent team, helpers, deep research, the trip planner): those are
 *     offered by prepareChat alone, inside the turn's hold;
 *   - a new picture only the way this turn draws one, and by a key of theirs only when they asked for a picture.
 */
export const turnCapability = (p: PreparedChat): TurnCapability | undefined => {
  if (!p.capability) return undefined;
  const { state, toolContext, pictureTool } = p.capability;
  const mayUse = (name: string): boolean => {
    if (PAID_META_TOOLS.has(name) || name === PLAN_TRIP_TOOL_NAME || isConnectorMcpToolName(name)) return false;
    if (isConnectorToolName(name) && state.withheld) return false;
    if (name === 'connected_data_search') return state.linked.length > 0;
    const account = ACCOUNT_OF_TOOL[name];
    if (account && !state.linked.includes(account)) return false;
    if (name === LIVE_BOARD_TOOL_NAME) return state.boards;
    if (PLATFORM_ROLLOUT_TOOL_NAMES.includes(name)) return state.drafts;
    if (name === DESIGN3D_TOOL_NAME) return state.design3d;
    return toolRunnable(name);
  };
  return {
    state,
    asked: p.followUp?.asked ?? latestUserText(p.messages),
    resolve: (name) => {
      if (name === pictureTool.name) return pictureTool;
      return mayUse(name) ? (resolveTools([name], toolContext)[0] ?? null) : null;
    }
  };
};

/** The newest message a person typed, as text, without the words of the books and files that came with it. */
const latestUserText = (messages: ChatMessage[]): string => {
  const last = [...messages].reverse().find((m) => m.role === 'user');
  return last ? withoutMaterial(textOf(last)) : '';
};

// Shared request validation + resolution for both the JSON and streaming handlers.
// Exported so sibling routes (e.g. /api/recipes) resolve provider, model, billing
// context and user memory identically instead of duplicating that logic.
// `openrouterOnly`: what is about to run works there alone (a recipe), so a turn routed elsewhere moves to it.
export const prepareChat = async (req: any, opts: { openrouterOnly?: boolean } = {}): Promise<PrepResult> => {
  const body = (req.body || {}) as Partial<ChatRequest> & { source?: string };

  const routing = readTurnRouting(body, { source: body.source, freeOnly: freeOnlyOf(req) });
  let resolved = resolveChatProvider(req, body.source);
  if (!resolved) {
    if (routing) {
      const { message, ...details } = noSourceMessage(routing, allowedProviderFilter(req));
      return { error: { status: 503, body: { error: { message, code: 'MISSING_CHAT_API_KEY', ...(details.source ? { details } : {}) } } } };
    }
    // Source-aware message: if the user pinned a source we couldn't honor, say so
    // explicitly rather than the generic "needs a key" (which hid the real cause).
    const requestedSource = String(body.source || req.header('X-Text-Source') || '').trim().toLowerCase();
    const sourceLabel = isTextProvider(requestedSource) ? providerLabel(requestedSource) : '';
    const message = sourceLabel
      ? `You selected ${sourceLabel} as the source, but no active ${sourceLabel} key is available (it may be missing, or ${sourceLabel} is turned off under Sources). Add a ${sourceLabel} key in Settings → API Configuration, or switch the source.`
      : 'Chat needs a provider key. Add an OpenRouter, NVIDIA, OpenAI, Anthropic or other provider key in Settings → API Configuration, or configure a platform key on the server.';
    return {
      error: {
        status: 503,
        body: {
          error: { message, code: 'MISSING_CHAT_API_KEY' }
        }
      }
    };
  }

  const read = readTurnMessages(body);
  if ('error' in read) return read;
  const { incoming } = read;
  let { messages } = read;

  // Who takes the turn, when what was chosen cannot (ai/turnSource.ts). Decided before anything is looked up or held,
  // so the price, the free-model rules and the connected-account rules are those of the model that will really run.
  const strictModel = body.onlyThisModel === true && typeof body.model === 'string' && Boolean(body.model.trim());
  const moves: TurnMove[] = resolved.moved ? [{ reason: resolved.moved.reason, source: resolved.moved.from }] : [];
  const openrouterKey = providerKeysOf(req).openrouter?.key;
  if (opts.openrouterOnly && routing && openrouterKey && resolved.provider !== 'openrouter' && !routing.locked && !strictModel) {
    if (!moves.length) moves.push({ reason: 'gateway', source: resolved.provider });
    resolved = { provider: 'openrouter', apiKey: openrouterKey };
  }
  let requestedModel = (typeof body.model === 'string' ? body.model.trim() : '') || (routing ? '' : (req.header('X-Text-Model') || '').trim());
  // The model was picked on another service: the same one under this service's name, when it has it.
  const carriedModel = routing && requestedModel && routing.asked && routing.asked !== resolved.provider ? requestedModel : '';
  if (carriedModel && resolved.provider !== 'openrouter') requestedModel = directModelId(resolved.provider, carriedModel) ?? '';
  const pictures = picturesIn(messages);
  /** Older pictures are left out for a model that cannot see them; the model and the person are both told. */
  const goOnWithoutOlderPictures = (model: string) => {
    messages = withoutPictures(messages);
    moves.push({ reason: 'without-picture', model });
  };
  if (routing && pictures.any && resolved.provider !== 'openrouter') {
    const runs = requestedModel || (resolved.provider === 'nvidia' ? NVIDIA_TEXT_MODEL : defaultModelForProvider(resolved.provider) || '');
    if (runs && isBlindDirectModel(resolved.provider, runs)) {
      const from = resolved.provider;
      const seeing = strictModel ? undefined : seeingDirectModel(from);
      if (!pictures.latest) goOnWithoutOlderPictures(runs);
      else if (seeing) {
        moves.push({ reason: 'blind', model: runs, source: from });
        requestedModel = seeing;
      } else {
        // The same purse first; the reply says whose it was when it is the other one.
        const keys = providerKeysOf(req);
        const other = { not: [from], freeOnly: routing.freeOnly, preferred: routing.preferred, sees: true };
        const next = strictModel || routing.locked ? null : nextSource(keys, { ...other, sameBilling: keys[from]?.byok === true }) ?? nextSource(keys, other);
        if (!next) return { error: { status: 400, body: { error: { message: CANNOT_SEE_PICTURES, code: 'MODEL_NO_VISION' } } } };
        moves.push({ reason: 'blind', model: runs, source: from });
        resolved = next;
        requestedModel = '';
      }
    }
  }
  const lookups = startTurnLookups(req, body, resolved.provider);

  // The latest user message, flattened to text — drives web-search gating, tool routing
  // and study-intent detection below, so it's computed once here.
  const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user');
  const lastUserText =
    typeof lastUserMessage?.content === 'string'
      ? lastUserMessage.content
      : Array.isArray(lastUserMessage?.content)
        ? lastUserMessage!.content.map((p) => ('text' in p ? p.text : '')).join(' ')
        : '';

  // The files of this chat, with the words the person's browser took out of them. Held for this answer only.
  const readFiles = await readChatFiles(body.files);
  if ('error' in readFiles) return { error: { status: 400, body: { error: { message: readFiles.error } } } };
  const chatFiles = readFiles.files;
  /** What the person asks for, without the words of the books and files that came with it: a file must not choose the tools. */
  const askedNow = withoutMaterial(lastUserText);
  /** The answer may stand on a file: one that came with this message, or whose passages are in it. */
  const fromFiles = chatFiles.some((f) => f.parts.length > 0 && (f.fresh || lastUserText.includes(f.name)));

  // The question may be in the message before ("yes, look it up").
  const recentUserText = messages
    .filter((m) => m.role === 'user')
    .slice(-2)
    .map((m) => (typeof m.content === 'string' ? m.content : m.content.map((p) => ('text' in p ? p.text : '')).join(' ')))
    .join('\n');

  // "Yes, do it" means the offer it accepts and the question behind that: the tools, the model and the deadline of this
  // turn all read the same answer (ai/capability/followUp.ts). `asked` holds only the person's own words.
  const askedMessages = messages.map((m) => (m.role === 'user' ? { role: m.role, content: withoutMaterial(textOf(m)) } : m));
  const followUp = readFollowUp(askedMessages);
  const smallTalk = isTrivialChat(askedNow) && !followUp.follows && !chatFiles.some((f) => f.fresh);

  // Is the message part of planning a trip? Read from their last few messages and the trip on this chat's board, so an
  // answer to a question card or "make it 7 nights" counts (ai/trip/tripTurn.ts).
  const trip = sanitizeTripContext(body.trip);
  const tripTurn = isTripTurn(askedMessages.filter((m) => m.role === 'user').slice(-4).map(textOf), trip);
  // Not surely: another language, a place and some days, or something they say of themselves with a trip on the board.
  const mayBeTrip = !tripTurn && !smallTalk && mayBeTripTurn([askedNow], trip);

  // Does this turn carry attachments (images/files)? Those want the strong, multimodal path,
  // so they never take the fast lane even if the prompt text reads simple.
  const hasAttachmentParts =
    messages.some((m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url')) ||
    (Array.isArray(body.attachments) && body.attachments.length > 0) ||
    chatFiles.some((f) => f.parts.length > 0);

  // build_3d_design (CHAT_3D_DESIGN: off | admins | all, docs/infrastructure/ENV_MATRIX.md). The role is looked up
  // only when the stage asks for it. Left out: the tool is not routed and a design in the request is ignored.
  const stage3d = design3DStage();
  const design3dOn = stageAllows(stage3d, stage3d === 'admins' && (await isUsageExemptAdmin(req)));
  // The 3D design this chat already shows (ChatRequest.design3d), read as data: a safe scene, or nothing when it
  // is not a design or is too long to carry. With one, or with a message that asks for one, the turn is a design turn.
  const design3d = design3dOn ? readRequestDesign(body.design3d) : null;
  const design3dTurn = design3dOn && (design3d !== null || is3DDesignIntent(followUp.asked));

  // Connected-account privacy: does the history already carry connector content (provenance markers,
  // connector tool calls/results, the connector context block, or — for the plain text today's client
  // sends — an earlier reply the server's provenance store recorded as connected content)? And the
  // user's connections, looked up once (the same lookup the connector tool routing below always made;
  // null = lookup failed). The store lookup starts now and runs alongside the model resolution below.
  const markedHistory = messagesCarryConnectorData(incoming) || chatFiles.some((f) => f.connected);
  const priorAssistantTurn = read.earlier || messages.some((m) => m.role === 'assistant');
  // A direct provider on the platform key the owner has not confirmed for connected accounts is
  // treated like a free turn below (fail closed), so its history is checked the same way.
  const unconfirmedProvider = unconfirmedPlatformProvider(req, resolved.provider);
  // The client's long-term memory (composed into systemPrompt) was distilled from connected content.
  const memoryConnected = body.memoryConnected === true;
  // Whether the provenance-store lookup runs for this turn (its answer is reused for server memory below).
  const historyLookupRuns = Boolean(
    !markedHistory && priorAssistantTurn && (resolved.provider === 'openrouter' || unconfirmedProvider) && req.user?.id
  );
  const knownHistoryLookup: Promise<boolean> = historyLookupRuns
    ? historyHasConnectorReply(req.user.id, incoming)
    : Promise.resolve(false);
  const connectorRows = (): Promise<ConnectionRow[] | null> => lookups.connections;
  /** A free-model fallback must not take this conversation (history carries, or may carry, connector content). */
  const freeFallbackBlocked = async (): Promise<boolean> =>
    markedHistory || (await knownHistoryLookup) || (priorAssistantTurn && ((await connectorRows())?.length ?? 0) > 0);

  // Free-only is a user choice (header). When ON we use the cooldown-aware FREE chain (slower
  // but free). When OFF (the default) the chat leads with a FAST, capable, cheap model rather
  // than a free one — free models are 10-30x slower (9-22s vs ~1s) and frequently 429/404,
  // which is why chats felt slow and "stuck on gpt-4o-mini". gemini-2.5-flash answers in ~0.7s.
  const freeOnly = freeOnlyOf(req);
  // When the SHARED platform key is in a spend-cap cooldown (a recent 403/402 opened the
  // circuit breaker), every paid model draws that key and would fail — so the auto paths
  // below route to FREE models instead of a total outage. Scoped to the platform key: a
  // BYOK request (the user's own key) is never downgraded by a platform cap.
  const usingByok = !!(req.apiKeys?.providerKeys as
    | Partial<Record<string, { byok?: boolean }>>
    | undefined)?.[resolved.provider]?.byok;
  const sharedKeyCapped = resolved.provider === 'openrouter' && !usingByok && isSharedKeyCapped();
  // Direct providers (openai/anthropic/gemini/deepseek/zai/minimax/tencent/xai) need their
  // OWN default model when nothing is pinned — handing them an OpenRouter slug would 404.
  const directDefault = resolved.provider !== 'openrouter' && resolved.provider !== 'nvidia'
    ? defaultModelForProvider(resolved.provider)
    : undefined;
  // Capability guard: a pinned special-purpose model (safety classifier, code-apply
  // engine, request router, media model) can never hold a conversation, and a model
  // without image input can't see attached images. Another model takes the turn, and the reply
  // says so; with "only this model" (or a client that does not say how it routes) it fails fast
  // with an actionable message instead of streaming provider errors or moderation labels back as "chat".
  // A pinned model the catalog prices at $0 is a free model even without the `:free` suffix.
  let pinnedFree = false;
  /** False: the catalog says the picked model takes no tools, so they reach it in words. */
  let nativeTools: boolean | undefined;
  /** A free model was picked and cannot take this turn: only another free one may. */
  let staysFree = false;
  if (requestedModel && resolved.provider === 'openrouter') {
    try {
      const { models: catalogModels } = await getCatalog();
      if (carriedModel) {
        const same = catalogModels.find((m) => sameModelElsewhere(m.id, carriedModel));
        // Under Free only a paid model picked on another service does not come along.
        requestedModel = same && !(freeOnly && same.costClass !== 'free_verified') ? same.id : '';
      }
      // A variant (`:nitro`, `:online`, …) is checked as its base model (see catalogEntryFor).
      const entry = requestedModel ? catalogEntryFor(catalogModels, requestedModel) : undefined;
      if (entry) {
        pinnedFree = entry.costClass === 'free_verified';
        if (entry.capabilities?.tools === false) nativeTools = false;
        const letAnotherAnswer = (reason: TurnMove['reason']) => {
          moves.push({ reason, model: requestedModel });
          staysFree = pinnedFree;
          pinnedFree = false;
          nativeTools = undefined;
          requestedModel = '';
        };
        const mayMove = routing !== null && !strictModel;
        const fit = productFitForModel(entry, 'chat_studio');
        if (!fit.allowed) {
          if (mayMove) letAnotherAnswer('not-chat');
          else {
            return {
              error: {
                status: 400,
                body: {
                  error: {
                    message: `${fit.blockedReason} Pick a chat model from the Model Library (or leave the model on Auto).`,
                    code: 'MODEL_NOT_CHAT_CAPABLE'
                  }
                }
              }
            };
          }
        } else if (pictures.any && !entry.capabilities.vision) {
          if (routing && !pictures.latest) goOnWithoutOlderPictures(requestedModel);
          else if (mayMove) letAnotherAnswer('blind');
          else {
            return {
              error: {
                status: 400,
                body: {
                  error: {
                    message: routing
                      ? CANNOT_SEE_PICTURES
                      : `${requestedModel} cannot read images. Switch to a vision-capable model (filter the Model Library by "image input") or remove the attachment.`,
                    code: 'MODEL_NO_VISION'
                  }
                }
              }
            };
          }
        }
      }
    } catch {
      /* catalog unavailable — never block chat on a metadata lookup */
      if (carriedModel) requestedModel = '';
    }
  }
  let model = requestedModel || (resolved.provider === 'nvidia'
    ? NVIDIA_TEXT_MODEL
    : directDefault
      ? directDefault
      : freeOnly
        ? await pickTextModel({ preferFree: true, prefer: (m) => (m.supportedParameters || []).includes('tools') })
        : OPENROUTER_TEXT_MODEL);
  if (resolved.provider === 'nvidia' && !model.includes('/')) model = NVIDIA_TEXT_MODEL;

  // Decision (gate S9): the legacy plan list is ADVISORY for chat. It only knows bare Gemini ids, so
  // enforcing it would refuse every OpenRouter model, Auto included. What actually governs a
  // non-admin, non-BYOK user's pick is the usage budget: reserveChat prices the hold at the model they
  // pinned (its live catalog price — see catalogHoldFloorUsd), the turn settles at the provider's real
  // cost, and an exhausted budget re-plans onto free models. So a pin outside the plan list is metered
  // in full — never free and never silent. It changes nothing about the turn, so nobody waits for it:
  // it is read in the background, once per model per process, for the log line alone.
  if (resolved.provider === 'openrouter' && req.user?.id && !policyAdvisoryLogged.has(model) && policyAdvisoryLogged.size < 500) {
    const checked = model;
    policyAdvisoryLogged.add(checked);
    void assertModelAllowedForUser({ userId: req.user.id, scope: 'text', requestedModel: checked }).catch((err) => {
      logger.info('chat_model_policy_advisory', {
        model: checked,
        pinned: Boolean(requestedModel),
        code: (err as { publicCode?: string })?.publicCode || 'POLICY_CHECK_FAILED'
      });
    });
  }

  // Build a SERVER-SIDE fallback chain (≤3) so a dead/rate-limited free model never yields
  // "no response": OpenRouter routes to the first available model in the list. The primary
  // is first; the cheap paid TEXT_FALLBACK is the guaranteed last resort. This is the fix
  // for free models being 404 (retired) / 429 (rate-limited), which left chats empty.
  // FAST LANE: a focused general-knowledge / conversational question (no live data, no web or
  // connector action, no attachment, no artifact build) the model can answer from its own
  // training. We treat it like a trivial turn — fast model, no reflexive web search — so basic
  // questions return in ~1s instead of paying strong-model + always-on-search latency. Only the
  // DEFAULT path (no pinned model, not free-only) qualifies; the web_search TOOL stays available.
  // Auto with a picture anywhere in what is sent: only a model that reads images can serve the turn.
  const seesPictures = messagesHaveImages(messages) ? { filter: (m: AnnotatedModel) => Boolean(m.capabilities?.vision) } : {};
  const fastLane =
    resolved.provider === 'openrouter' &&
    !requestedModel &&
    !freeOnly &&
    !hasAttachmentParts &&
    // Study/trip prompts get tool-grounded guidance later in prepareChat that assumes the
    // strong path — keep them off the fast lane so the model tier and that guidance agree.
    !isStudyIntent(askedNow) &&
    !tripTurn &&
    !(trip && mayBeTrip) &&
    // A design turn writes a whole object as parts with sizes (or changes one): the strong path too, however
    // short the message reads ("can you make the arms longer?").
    !design3dTurn &&
    // An answer to an offer needs the tools of what it answers.
    !followUp.follows &&
    isFastLaneChat(askedNow);

  const onlyThisModel = body.onlyThisModel === true && Boolean(requestedModel);
  // The shared key takes no paid model for a while: a picked one would fail on every try until then, so a free model
  // answers when there is one (and the chat may go to it).
  if (routing && requestedModel && !strictModel && !pinnedFree && !hasFreeSuffix(requestedModel) && sharedKeyCapped && !(await freeFallbackBlocked())) {
    const free = await pickTextModelChain({ preferFree: true, ...seesPictures, freeOnly: true, max: 1 }).catch(() => [] as string[]);
    if (free.some((id) => id !== TEXT_FALLBACK)) {
      moves.push({ reason: 'capped', model: requestedModel });
      requestedModel = '';
      nativeTools = undefined;
    }
  }
  let fallbackModels: string[] | undefined;
  let cappedFree = false;
  if (resolved.provider === 'openrouter') {
    if (requestedModel) {
      // Pinned model: keep it primary; add the cheap paid net (unless free-only, or only this model).
      fallbackModels = onlyThisModel || freeOnly || model === TEXT_FALLBACK ? [model] : [model, TEXT_FALLBACK];
    } else if (freeOnly || staysFree) {
      // Free-only: cooldown-aware FREE chain (a free model that just failed is skipped so we
      // don't re-pay its ~15-20s fallback latency).
      const chain = await pickTextModelChain({
        preferFree: true,
        prefer: (m) => (m.supportedParameters || []).includes('tools'),
        ...seesPictures,
        freeOnly: true,
        max: 2
      }).catch(() => [model]);
      if (seesPictures.filter && !chain.some((id) => id !== TEXT_FALLBACK)) {
        // The chain picker's own last resort is a paid model: Free only never moves a picture onto it.
        return {
          error: {
            status: 400,
            body: {
              error: {
                message: staysFree && !freeOnly
                  ? 'No free model that can see pictures is available right now. Allow a paid model for this message, or remove the picture.'
                  : 'No free model that can see pictures is available right now. Turn off Free only for this message, or remove the picture.',
                code: 'NO_FREE_VISION_MODEL'
              }
            }
          }
        };
      }
      fallbackModels = chain.length ? chain : [model];
      model = fallbackModels[0] || model;
    } else if (sharedKeyCapped && !(await freeFallbackBlocked())) {
      // Platform key is in a spend-cap cooldown: the paid default chains would all 403/402.
      // Route to a cooldown-aware FREE chain (free models cost $0 and keep working) so chat
      // degrades gracefully instead of a hard outage. Self-heals when the breaker closes.
      // Never for a conversation that carries (or may carry) connected-account content: that
      // turn keeps its paid chain and a capacity failure is reported honestly.
      cappedFree = true;
      if (routing) moves.push({ reason: 'capped' });
      const chain = await pickTextModelChain({
        preferFree: true,
        prefer: (m) => (m.supportedParameters || []).includes('tools'),
        ...seesPictures,
        freeOnly: true,
        max: 3
      }).catch(() => [] as string[]);
      fallbackModels = chain.length ? chain : [model];
      model = fallbackModels[0] || model;
    } else if ((tripTurn || !smallTalk) && !fastLane) {
      // Complexity-tiered (DEFAULT for real questions): anything past a greeting / thanks /
      // bare arithmetic (and not a fast-lane knowledge question) leads with a STRONG,
      // tool-capable model so multi-step tool use,
      // retrieval and reasoning actually hold up. The speed-first fast model was the
      // dominant cause of shallow, "couldn't pull it" answers on specific topics. The fast
      // model + cheap net stay as fallbacks, so a down/429 strong pick never yields "no
      // response" (OpenRouter routes to the first available id in the chain).
      const smart = OPENROUTER_SMART_TEXT_MODEL || (await pickSmartChatModel(seesPictures).catch(() => OPENROUTER_TEXT_MODEL));
      fallbackModels = Array.from(new Set([smart, OPENROUTER_TEXT_MODEL, TEXT_FALLBACK]));
      model = fallbackModels[0];
    } else {
      // Trivial / conversational turn (greeting, thanks, tiny arithmetic) OR a fast-lane
      // knowledge question: the fast model is plenty and keeps these instant — no need to pay
      // strong-model latency/cost here.
      fallbackModels = Array.from(new Set([OPENROUTER_TEXT_MODEL, TEXT_FALLBACK]));
      model = fallbackModels[0];
    }
  }

  // Connected-account privacy: a FREE turn (free-only Auto, a pinned free model, the capped-key free
  // chain) never receives connector content. If the conversation already carries some, the turn is
  // refused before anything is sent or reserved — never moved to a paid model. (Free only with an
  // explicitly pinned paid model runs on that paid model: a paid turn, flagged like any other.) The
  // copy only says "turn off Free only" to someone who has it on.
  const historyKnown = await knownHistoryLookup;
  const historyConnectorData = markedHistory || historyKnown;
  const freeTurn =
    resolved.provider === 'openrouter' && ((freeOnly && !requestedModel) || pinnedFree || staysFree || cappedFree || isFreeModelId(model));
  // Every turn that withholds connected content: a free turn, or an unconfirmed direct provider.
  const withheldTurn = freeTurn || unconfirmedProvider;
  const unconfirmedLabel = unconfirmedProvider ? providerLabel(resolved.provider) : undefined;
  if (withheldTurn && historyConnectorData) {
    return {
      error: {
        status: 409,
        body: {
          error: {
            message: unconfirmedLabel && !freeTurn ? connectedDataProviderMessage(unconfirmedLabel) : connectedDataFreeModelMessage(freeOnly),
            code: CONNECTED_DATA_FREE_MODEL_CODE
          }
        }
      }
    };
  }

  const reasoningLevel = isReasoningLevel(body.reasoningLevel) ? body.reasoningLevel : 'none';
  // Internet access is a backend default, not a user toggle: OpenRouter chats get live web
  // grounding. BUT skip the always-on web plugin on trivial/conversational turns (greetings,
  // thanks, bare arithmetic) — that reflexive search round-trip fires on EVERY message and is
  // the single biggest reason the SIMPLEST chats felt slow ("hi" shouldn't trigger a search).
  // The web_search TOOL stays on the table, so any real question still grounds live on demand.
  // Fast-lane knowledge questions also skip the reflexive plugin (they answer from training; the
  // model can still call web_search if it decides it needs live data).
  // A FREE primary never gets the always-on plugin: OpenRouter bills the web plugin per request
  // even on `:free` models, so a "free" turn would quietly cost money (and settlement now counts
  // every reported cost). The keyless web_search TOOL stays available to free models.
  const groundedTurn = resolved.provider === 'openrouter' && (tripTurn || !smallTalk) && !fastLane;
  // The reflexive web plugin only where freshness is the point (news, prices, weather, "latest",
  // a recent year, events). A writing, coding, planning or explanation turn answers from the model
  // and keeps the web_search TOOL for when it decides it needs the web — instead of paying a search
  // round-trip (and its cost) up front on every real message.
  // A trip turn never pays for it: the planner searches for itself.
  const webSearch = groundedTurn && !tripTurn && !hasFreeSuffix(model) && needsFreshData(followUp.asked);
  // Lower the sampling temperature on non-trivial turns (the same set that gets the strong
  // model + live grounding): factual/agentic answers want precision, not the 0.7 creative
  // default that added hallucination noise to tool selection and synthesis. Trivial/small-talk
  // turns keep the model's own default (undefined) so casual replies stay natural.
  const chatTemperature = groundedTurn ? 0.3 : undefined;
  let systemPrompt =
    typeof body.systemPrompt === 'string' && body.systemPrompt.trim() ? body.systemPrompt.trim().slice(0, 8000) : undefined;

  let dreamstreamContextJson: string | undefined;
  if (body.dreamstreamContext && req.user?.id) {
    // Within the budget by whole rows: the comic count and the last-updated comic always survive.
    dreamstreamContextJson = assistantContextJson(sanitizeAssistantContext(body.dreamstreamContext, { isAuthenticated: true }));
  }

  // The browser only shares precise location after an explicit permission grant (rare), so when no location came
  // through, use the approximate place Cloudflare attached to the request (withEdgeLocation). This is what makes
  // "weather", "near me" and "local news" resolve to the USER instead of the whole world.
  let clientContext = withEdgeLocation(sanitizeClientContext(body.clientContext), req.headers);
  // Shared-platform drafts (email_draft, deck_create; plan §5.5): the server-only answer for THIS request (the
  // PLATFORM_DOCS kill switch, the rollout stage, the person's role). It is bound to this request's clientContext
  // object, which every agent path below receives as is (recipes, the swarm, the run_recipe / swarm tools), so they
  // build the tools with the same user. A client-supplied clientContext.platformDocs is dropped by
  // sanitizeClientContext and would not count anyway (only an answer platformDocsFor issued does). Off: no change.
  // Only the addresses the person TYPED are trusted; those inside a pasted-text block folded into the message (a
  // pasted email thread, say) are passed as `pasted` and stay flagged (plan §7, §9).
  const platformDocs = await lookups.platformDocs;
  if (platformDocs.enabled) {
    clientContext = clientContext || {};
    bindPlatformScope(clientContext, platformDocs, addressesTypedIn(lastUserText), addressesPastedIn(lastUserText));
  }
  const requestCustomAgents = sanitizeCustomAgents(body.customAgents);

  // Resolve image references against this request's current user message, never a stored account file.
  const lastImages = Array.isArray(lastUserMessage?.content) ? lastUserMessage.content.flatMap(p => p.type === 'image_url' ? [p.image_url.url] : []) : [];
  const attachments: ChatAttachmentInput[] = [];
  for (const a of Array.isArray(body.attachments) ? body.attachments : []) {
    if (!a || typeof a !== 'object' || typeof a.name !== 'string' || typeof a.mimeType !== 'string') continue;
    let dataUri: unknown;
    if ('messageImageIndex' in a) {
      if (!Number.isInteger(a.messageImageIndex) || a.messageImageIndex < 0 || a.messageImageIndex >= lastImages.length) {
        return { error: { status: 400, body: { error: { message: 'That image attachment could not be matched to this message.' } } } };
      }
      dataUri = lastImages[a.messageImageIndex];
    } else dataUri = a.dataUri;
    if (typeof dataUri === 'string' && dataUri.startsWith('data:') && dataUri.length <= MAX_INLINE_ATTACHMENT_CHARS) {
      attachments.push({ name: a.name.slice(0, 200), mimeType: a.mimeType.slice(0, 120), dataUri });
    }
  }

  const toolContext: ToolContext | undefined =
    clientContext || attachments.length || chatFiles.length || req.user?.id || design3d
      ? {
          asked: followUp.asked,
          said: askedMessages.filter((m) => m.role === 'user').reverse().map(textOf).join('\n').slice(0, 20_000),
          timezone: clientContext?.timezone,
          locale: clientContext?.locale,
          units: clientContext?.units,
          location: clientContext?.location,
          savesBoards: clientContext?.savesBoards,
          ...(attachments.length ? { attachments } : {}),
          ...(chatFiles.length ? { files: chatFiles } : {}),
          // The 3D design this chat already shows: build_3d_design changes it part by part.
          ...(design3d ? { design3d } : {}),
          // Scopes connector tools (gmail_search, drive_search, …) to THIS user.
          ...(req.user?.id ? { userId: req.user.id } : {}),
          // Platform drafts: user id, the issued answer, governed status, the typed and pasted addresses ({} when off).
          ...platformToolContext(clientContext),
          // dr-chatlink: comic_status reads the person's own comics only while this chat's DreamStream switch is on.
          ...(req.user?.id && dreamstreamContextJson ? { dreamstream: true } : {})
        }
      : undefined;

  // Tools are a BACKEND DEFAULT, not a user setting: the model always has the full
  // free-API tool suite available (OpenRouter only — NVIDIA can't tool-call). The
  // user never enables/sees individual tools. To avoid handing the model dozens of
  // specs at once, the menu is the handful most relevant to THIS message, and
  // open_toolbox brings any other tool into the same reply (ai/capability).
  // (`lastUserText` is computed once near the top of prepareChat.)
  // MAX_MODEL_TOOLS is 14, not 20: every spec rides on every call of the tool loop (20 specs were ~6k
  // tokens a round), and a long menu made models reach for tools they didn't need.
  // OpenRouter gets native function-calling; other providers get the same tools through
  // the JSON protocol when it's enabled (Phase 10).
  const toolsEnabledForProvider = resolved.provider === 'openrouter' || JSON_TOOL_PROTOCOL_ENABLED;

  // What is on the table comes from what the message is about (ai/capability/toolset.ts composeToolset): search and
  // reading a page always; the accounts it asks about; what the study and trip guidance name; the tools its words match;
  // then the everyday ones. Everything else is one open_toolbox call away.
  // The connector tools of accounts this person HAS linked take part without a keyword, so "what did my boss send me?"
  // reaches the inbox. One of an account they have not linked never takes a place: it could only answer "not linked",
  // and the reply offers to connect it instead. Best-effort: a connector lookup must never block or fail a chat.
  // A FREE turn gets no connector tool at all when the user has (or may have) connected accounts:
  // free models never receive connected-account content (ai/privacy). The model is told why, so it
  // explains instead of guessing; a message that asked for connected data also gets a notice.
  // The same holds for a direct provider on the platform key the owner has not confirmed for
  // connected accounts (withheldTurn): fail closed until CONNECTOR_PROVIDERS_CONFIRMED lists it.
  const accountsAsked = personalReads(followUp.asked).map((r) => r.account);
  let hasConnections: boolean | null = false;
  let linkedIds: string[] = [];
  if (req.user?.id && (toolsEnabledForProvider || withheldTurn)) {
    const connections = await connectorRows().catch(() => null);
    hasConnections = connections ? connections.length > 0 : null;
    // The lookup failed: the tools of the accounts they ask about stay, and say for themselves what they find.
    linkedIds = connections ? connections.filter((c) => c.status !== 'disconnected').map((c) => c.connector_id) : accountsAsked;
  }
  const withheldAccounts = withheldTurn && hasConnections !== false;
  if (withheldTurn) linkedIds = [];
  const connectable = (
    req.user?.id && toolsEnabledForProvider && !withheldAccounts && hasConnections !== null && isGoogleOAuthConfigured()
      ? (Object.keys(ACCOUNTS) as AccountId[]).filter((id) => !linkedIds.includes(id))
      : []
  );
  let routedToolNames = toolsEnabledForProvider
    ? composeToolset({
        text: followUp.routing,
        max: MAX_MENU_TOOLS,
        linked: linkedIds,
        linkedTools: primaryConnectorToolNames(linkedIds),
        study: isStudyIntent(followUp.asked),
        trip: tripTurn,
        // The planner is offered and the model decides.
        mayBeTrip: !fastLane && mayBeTrip,
        files: attachments.length > 0 || fromFiles,
        savesBoards: clientContext?.savesBoards === true,
        platformDrafts: platformDocs.enabled,
        design3d: design3dOn ? (design3dTurn ? 'turn' : 'offered') : 'off'
      })
    : [];
  const connectorIntent = accountsAsked.length > 0 || routedToolNames.some(isConnectorToolName);
  if (withheldAccounts) routedToolNames = withoutConnectorTools(routedToolNames);
  // The long-term memory the client composes into the system prompt is distilled from earlier chats,
  // which may have read connected accounts: it stays off these turns too — for a user who has (or may
  // have) connections, and whenever the client says it was distilled from connected content (a user
  // who has since removed every connection keeps that memory).
  let serverNote: string | undefined;
  if (withheldTurn && (hasConnections !== false || memoryConnected)) {
    systemPrompt = withoutClientMemoryBlock(systemPrompt) || undefined;
    serverNote = withheldNote(hasConnections, freeOnly, freeTurn ? undefined : unconfirmedLabel);
  }
  const offersTripPlan = toolsEnabledForProvider && (tripTurn || routedToolNames.includes(PLAN_TRIP_TOOL_NAME));
  routedToolNames = routedToolNames.filter((n) => n !== PLAN_TRIP_TOOL_NAME);
  let builtinTools = toolsEnabledForProvider ? resolveTools(routedToolNames, toolContext) : [];

  // The agent-swarm meta-tool needs provider credentials, so it's built here (not in
  // resolveTools) and appended when the user enabled the Swarm toggle. OpenRouter only.
  const swarmRequested =
    Array.isArray(body.tools) && body.tools.some((t) => t === SWARM_TOOL_NAME);

  // Merge the user's saved library agents (Phase 9) into the deployable pool — but only
  // when the swarm is actually reachable this turn (the swarm tool is enabled, or this is
  // the /swarm route), so ordinary chats don't pay for a DB lookup. Request-scoped agents
  // win on an id collision.
  const savedAgents = await lookups.savedAgents;
  const requestAgentIds = new Set(requestCustomAgents.map((a) => a.id));
  // An agent of the person's own may list build_3d_design: not for someone the CHAT_3D_DESIGN switch leaves out.
  const customAgents = [...requestCustomAgents, ...savedAgents.filter((a) => !requestAgentIds.has(a.id))].map((a) =>
    design3dOn ? a : { ...a, toolNames: a.toolNames.filter((n) => n !== DESIGN3D_TOOL_NAME) }
  );

  // The agent meta-tools (swarm, deep research, delegation) run their own model calls. A free-only turn
  // (X-Free-Only) gives them no paid net at all (noPaidRetry: no paid retry, a verified-free worker pick);
  // otherwise they keep the paid TEXT_FALLBACK net. The swarm's synthesis also gets the free chain.
  const metaToolNet = freeOnly
    ? { fallbackModel: undefined, noPaidRetry: true, timeoutMs: TEXT_REQUEST_TIMEOUT_MS }
    : { fallbackModel: TEXT_FALLBACK, timeoutMs: TEXT_REQUEST_TIMEOUT_MS };
  const metaTools: ChatTool[] = [];
  // The trip planner, on every provider that can call tools. A free turn plans with free models only.
  let planTrip: PreparedChat['planTrip'];
  if (offersTripPlan) {
    const { provider, apiKey } = resolved;
    planTrip = {
      models:
        provider !== 'openrouter'
          ? { model }
          : freeTurn || freeOnly
            ? { model, noPaidRetry: true, fallbackModels }
            : { model, fallbackModel: TEXT_FALLBACK },
      make: (models) => makePlanTripTool({ provider, apiKey, toolContext, trip, ...models })
    };
    metaTools.push(planTrip.make(planTrip.models));
  }
  if (resolved.provider === 'openrouter' && swarmRequested) {
    metaTools.push(
      makeSwarmTool({
        provider: resolved.provider,
        apiKey: resolved.apiKey,
        model,
        messages,
        systemPrompt: promptWithNote({ systemPrompt, serverNote }),
        clientContext,
        extraAgents: customAgents,
        ...metaToolNet,
        ...(freeOnly ? { fallbackModels } : {}),
        // A free turn's swarm reads no connected account: its answer comes back to this free model.
        ...(freeTurn ? { withholdConnectorTools: true } : {})
      })
    );
  }
  // BYOK image generation: built with the user's OWN image-account keys (gemini/ideogram/flux),
  // appended when the user enabled the generate_image tool and a key is configured. Provider-agnostic
  // (uses its own image keys, not the chat model's provider).
  const ak = (req as { apiKeys?: Record<string, any> }).apiKeys || {};
  const imageKeys: ImageKeys = {
    geminiKey: ak.geminiKey,
    ideogramKey: ak.ideogramKey,
    pixazoKey: ak.pixazoKey,
    // OpenAI / xAI image keys come from the generic resolved provider map (BYOK only).
    openaiKey: ak.providerKeys?.openai?.byok ? ak.providerKeys.openai.key : undefined,
    xaiKey: ak.providerKeys?.xai?.byok ? ak.providerKeys.xai.key : undefined,
    // Their own OpenRouter key too, except while they are on free models only: these pictures are paid.
    openrouterKey: ak.openRouterByok && !freeOnly ? ak.openRouterKey : undefined
  };
  const imageRequested = Array.isArray(body.tools) && body.tools.some((t) => t === IMAGE_TOOL_NAME);
  // Asking for a new picture is enough: the person need not know about the switch. Then it is drawn with their own keys,
  // or offered as a button that draws on their tap (ai/tools/imageGen.ts pictureWay); never with a platform key here.
  const pictureAsked = wantsPicture(followUp.routing, { hasPicture: lastImages.length > 0 });
  /** The switch is on and a key is there for it. */
  let switchDraws = false;
  if (imageRequested) {
    // Usage budget: middleware/keys.ts falls back to the PLATFORM Gemini / Ideogram / Flux keys,
    // and this tool reserves nothing — so on a platform key a governed user would spend platform
    // image money outside their usage (even once it's used up). The tool is BYOK by contract
    // (toolCatalog: "your account"): platform image keys are only used where no budget applies
    // (admins, metering off). Everyone else gets their own keys only, and with none the tool
    // answers honestly how to add one ($0).
    const platformImageKeysOk = !meteringEnabled() || (await isUsageExemptAdmin(req));
    if (platformImageKeysOk) {
      switchDraws = imageGenAvailable(imageKeys);
      if (switchDraws) metaTools.push(makeImageTool(imageKeys));
    } else {
      switchDraws = imageGenAvailable(ownImageKeys(req, imageKeys));
      metaTools.push(makeImageTool(ownImageKeys(req, imageKeys)));
    }
  }

  // Deep research is a HEAVY tool (multi-search + page reads + 2 model calls), so it is
  // offered only when the user's message actually signals a research intent — not on every
  // chat (always-on, the model over-invoked it and turned ordinary turns into multi-minute
  // runs). A natural-language "research X thoroughly / deep dive on Y" still triggers it;
  // the /research slash command runs the engine directly regardless.
  const researchIntent =
    /\b(deep[\s-]?research|deep[\s-]?dive|thorough(ly)?|comprehensive|in[\s-]?depth|investigate|dossier|literature review|white\s?paper|sourced\s+(report|brief|analysis)|research\s+(report|brief|paper|on|about|into))\b/i.test(
      followUp.asked
    );
  // The trip planner does its own research, with its own checks: on a trip turn neither this nor the helpers below run beside it.
  if (resolved.provider === 'openrouter' && researchIntent && !tripTurn) {
    metaTools.push(
      makeDeepResearchTool({
        provider: resolved.provider,
        apiKey: resolved.apiKey,
        model,
        messages,
        systemPrompt: promptWithNote({ systemPrompt, serverNote }),
        clientContext,
        ...metaToolNet
      })
    );
  }

  // Task delegation (gather → verify → aggregate via parallel helper agents) is offered
  // AUTOMATICALLY when the message looks like it needs several independent lookups or
  // cross-verification — no swarm toggle required (that's the user-facing ask: "let the
  // agent delegate without activating swarm"). Skipped when the user already turned the
  // heavier swarm on (that's the explicit, broader path). OpenRouter only (helpers are
  // web-grounded). Intent-gated so ordinary single-answer turns don't pay for it.
  const delegationIntent =
    /\b(verify|cross[\s-]?check|fact[\s-]?check|double[\s-]?check|confirm (whether|if|that)|is it true|gather|compile|aggregate|cross[\s-]?reference|reconcile|each of (these|them|the)|for each|multiple sources|several (sources|claims|things|items)|compare\b[^.?!]*\b(and|vs\.?|versus)\b)/i;
  if (resolved.provider === 'openrouter' && !swarmRequested && !tripTurn && delegationIntent.test(followUp.asked)) {
    metaTools.push(
      makeDelegateTool({
        provider: resolved.provider,
        apiKey: resolved.apiKey,
        model,
        messages,
        systemPrompt: promptWithNote({ systemPrompt, serverNote }),
        clientContext,
        ...metaToolNet
      })
    );
  }

  // NOTE: recipes are invoked by the USER via `/` slash-commands (see the chat
  // composer command palette), not pushed at the model on every turn. Forcing
  // run_recipe/save_recipe onto every chat both (a) added object-typed tool params
  // that stricter models reject — breaking the whole completion — and (b) wasn't the
  // UX we want. The /api/recipes/run endpoint backs the slash-commands directly.

  // Custom MCP servers (OpenRouter only): list their tools and wrap them. Best-effort —
  // a broken/blocked server is skipped rather than failing the chat. Sources are the
  // request body (legacy/localStorage clients) AND the user's server-side registry
  // (Phase 10), merged + deduped by url so saved servers sync across devices.
  let mcpTools: ChatTool[] = [];
  const prepNotices: CapabilityNotice[] = [];
  if (resolved.provider === 'openrouter') {
    const requestServers = Array.isArray(body.mcpServers)
      ? body.mcpServers.filter((s) => s && typeof s.url === 'string' && typeof s.id === 'string')
      : [];
    const savedServers = await lookups.savedMcpServers;
    // DreamStream chat gets the always-on reference MCPs (Context7, DeepWiki) when the message is
    // about code, a library or a repository (they are third parties: nobody waits for them to say
    // hello), any operator self-hosted design/connector MCPs (ai/studio/designSystem.ts), plus the user's own servers.
    // Operator-set servers are trusted (may use http/internal hosts); user servers stay strict.
    const byUrl = new Map<string, McpServerConfig & { trusted?: boolean }>();
    // Inject the curated defaults only when the user is already using tools (some tool enabled, or
    // an MCP server configured), so plain conversations are unaffected. User servers behave as before.
    const userUsingTools = routedToolNames.length > 0 || savedServers.length > 0 || requestServers.length > 0;
    if (userUsingTools) {
      // Always-on reference MCPs are third-party; skip them when external MCP is disabled (privacy).
      if (externalMcpEnabled() && wantsReferenceDocs(recentUserText)) for (const s of ALWAYS_ON_STUDIO_MCP_SERVERS) byUrl.set(s.url, s as McpServerConfig);
      for (const s of envDesignMcpServers()) byUrl.set(s.url, s as McpServerConfig & { trusted?: boolean });
    }
    for (const s of [...savedServers, ...requestServers]) byUrl.set(s.url, s as McpServerConfig);
    const servers = [...byUrl.values()].slice(0, 10);
    if (servers.length) {
      const theirs = new Set([...savedServers, ...requestServers].map((s) => s.url));
      mcpTools = await buildMcpTools(servers, undefined, {
        budgetMs: MCP_LIST_BUDGET_MS,
        onSkipped: (server) => {
          if (!theirs.has(server.url)) return;
          prepNotices.push({
            tool: 'mcp',
            level: 'warn',
            message: `Your server ${server.name || server.url} did not answer, so its tools were left out.`,
            at: new Date().toISOString()
          });
        }
      });
      // MCP tools share the menu's limit with the built-in ones; the least relevant of each go.
      mcpTools = closestTools(mcpTools, askedNow, Math.max(MCP_MIN_TOOLS, MAX_MENU_TOOLS - builtinTools.length));
      const room = MAX_MENU_TOOLS - mcpTools.length;
      if (builtinTools.length > room) {
        const onTripTurn = new Set<string>(tripTurn ? TRIP_TOOLKIT : []);
        // The list is best first (composeToolset), so what is left out is what the message needs least.
        const forced = (t: ChatTool) => t.name === 'web_search' || t.name === 'read_url' || onTripTurn.has(t.name) || isConnectorToolName(t.name) || (attachments.length > 0 && t.name === 'run_python') || (design3dTurn && t.name === DESIGN3D_TOOL_NAME);
        let spare = Math.max(0, room - builtinTools.filter(forced).length);
        builtinTools = builtinTools.filter((t) => forced(t) || spare-- > 0);
      }
    }
  }

  // A new picture: whether this turn carries connected content is settled by the same facts as connectorPrivacy below.
  const carriesAccounts = historyConnectorData || (!withheldTurn && hasConnections !== false);
  const ownKeys = ownImageKeys(req, imageKeys);
  const picture = pictureAsked ? pictureWay({ ownKeys, freeOnly, connected: carriesAccounts }) : 'offer';
  const pictureTool =
    picture === 'draw'
      ? makeImageTool(ownKeys)
      : makeOfferPictureTool(async () => Boolean(req.user?.id) && hasStudioProduct(req.user, 'comic_studio'));
  if (pictureAsked && !switchDraws && toolsEnabledForProvider) metaTools.push(pictureTool);

  // The operator's Nango MCP (`mcp_nango_*`) can proxy the user's own connections whether or not they
  // linked anything here: a free turn never offers it.
  // The rest of an attached file is one call away on every turn of its chat. First, so a small context never loses it.
  const fileTool = toolsEnabledForProvider ? makeReadFileTool(chatFiles) : null;
  const tools = [...(fileTool ? [fileTool] : []), ...builtinTools, ...metaTools, ...(freeTurn ? mcpTools.filter((t) => !isConnectorMcpToolName(t.name)) : mcpTools)];

  // Connected-account privacy for this turn (Google Limited Use). A paid OpenRouter turn whose tools,
  // connector context block or history can carry connector content runs every model call with
  // `provider.data_collection: 'deny'` and keeps free models out of its chain; a free turn already
  // had all of it withheld above. Turns of users with no connections (and no marked history) are
  // left exactly as before.
  // Client memory flagged as distilled from connected content that is still in this turn's prompt (a
  // paid turn: a withheld turn stripped it above) is history the turn carries: deny, no free model.
  const clientMemoryFlagged = memoryConnected && Boolean(systemPrompt?.includes(CLIENT_MEMORY_HEADING));
  let connectorPrivacy: ConnectorTurnPrivacy | undefined;
  if (resolved.provider === 'openrouter' && (req.user?.id || historyConnectorData || clientMemoryFlagged)) {
    const sources = freeTurn
      ? []
      : connectorDataSources({
          toolNames: tools.map((t) => t.name),
          // The connector context block (ai/chat.ts) can only add items for a user with connections.
          connectorContext: Boolean(req.user?.id) && hasConnections !== false,
          messages: incoming,
          historyKnown: historyKnown || clientMemoryFlagged
        });
    connectorPrivacy = {
      connectorData: sources.length > 0,
      sources,
      freeTurn,
      withheld: freeTurn,
      memoryConnected,
      blocksFreeFallback: historyConnectorData || (priorAssistantTurn && hasConnections === true),
      hasConnections,
      connectorIntent: connectorIntent && hasConnections === true,
      freeOnly
    };
    if (connectorPrivacy.connectorData) {
      // No free model in this turn's chain (the provider enforces it again per request).
      const paidChain = (fallbackModels || []).filter((m) => !isFreeModelId(m));
      fallbackModels = fallbackModels ? (paidChain.length ? paidChain : [model]) : fallbackModels;
      // The agent paths that start from this request (recipes, the swarm) read the decision too.
      bindConnectorPrivacy(clientContext, true);
    }
  } else if (unconfirmedProvider && req.user?.id) {
    // An unconfirmed direct provider on the platform key: withheld like a free turn (above). It has
    // no free models and no per-request control, so nothing else changes.
    connectorPrivacy = {
      connectorData: false,
      sources: [],
      freeTurn: false,
      withheld: true,
      unconfirmedProvider: unconfirmedLabel,
      memoryConnected,
      blocksFreeFallback: false,
      hasConnections,
      connectorIntent: connectorIntent && hasConnections === true,
      freeOnly
    };
  }
  // The whole decision (free turn included) for runRecipe, which then needs no re-derivation.
  if (resolved.provider === 'openrouter') {
    bindConnectorTurnDecision(clientContext, { connectorData: Boolean(connectorPrivacy?.connectorData), freeTurn });
  }

  // Server memory retrieval embeds its query, the last user message (≤ 8,000 chars), with the platform
  // Gemini key (services/userMemory.ts). That message can carry connected content (a follow-up chip
  // built from a connected reply, a pasted item), so until the owner confirms `gemini`
  // (CONNECTOR_PROVIDERS_CONFIRMED) the query is never embedded for a conversation that may carry
  // connected content: the test conversationMayCarryConnectorData makes for the helpers, answered from
  // what this turn already looked up (marked or known history, the memoized connection rows, a failed
  // lookup counting as connected), so a turn adds no lookup of its own on the usual path. A withheld
  // turn never embeds it at all for a user with (or maybe with) connections: runChatParams.
  const memoryMayCarryConnectorData = async (): Promise<boolean> => {
    if (historyConnectorData || hasConnections !== false) return true;
    const rows = await connectorRows();
    if (rows === null || rows.length > 0) return true;
    return historyLookupRuns ? historyKnown : historyHasConnectorReply(req.user?.id, incoming);
  };
  const memoryNoQueryEmbedding =
    Boolean(req.user?.id) && !connectorProviderConfirmed('gemini') && (await memoryMayCarryConnectorData());

  // "Continue" brings what the unfinished answer had already looked up: it stands before the question, so nothing is
  // looked up, or paid for, a second time (ai/turnFindings.ts). In place, like the list below.
  const alreadyFound = gatheredMessage(body.gathered);
  if (alreadyFound) messages.splice(messages.length - 1, 0, alreadyFound);

  // Small talk gets no map of the app and no toolbox: they would be most of what is sent for "thanks".
  const capability: PreparedChat['capability'] =
    toolsEnabledForProvider && !smallTalk
      ? {
          state: {
            signedIn: Boolean(req.user?.id),
            withheld: withheldAccounts,
            linked: linkedIds,
            connectable,
            readsAccounts: !withheldTurn,
            picture: switchDraws ? 'draw' : picture,
            boards: clientContext?.savesBoards === true,
            drafts: platformDocs.enabled,
            design3d: design3dOn
          },
          ...(toolContext ? { toolContext } : {}),
          pictureTool
        }
      : undefined;

  // A long chat meets the model that will answer it (ai/contextTurn.ts), before the hold is sized.
  const inContext = await contextForTurn({
    provider: resolved.provider,
    model,
    ...(requestedModel ? {} : { others: fallbackModels }),
    messages,
    tools,
    fixedChars: preparedInputTokens({ messages: [], systemPrompt, serverNote, capability, dreamstreamContextJson, attachments, files: chatFiles }) * 4,
    answerTokens: answerTokenBudget(resolved.provider, reasoningLevel),
    webSearch,
    folded: read.folded,
    cutQuestion: read.cutQuestion
  });
  // In place: the agent tools built above hold this same list.
  messages.splice(0, messages.length, ...inContext.messages);
  prepNotices.push(...inContext.notices);

  return {
    prepared: {
      context: inContext.context,
      resolved,
      messages,
      // Results of the unfinished answer, or the words of a file: a figure from there has its source.
      ...(alreadyFound || fromFiles ? { grounded: true as const } : {}),
      ...(fromFiles ? { fromFiles: true as const } : {}),
      model,
      requestedModel,
      reasoningLevel,
      webSearch,
      temperature: chatTemperature,
      systemPrompt,
      fallbackModels,
      dreamstreamContextJson,
      tools: tools.slice(0, inContext.tools),
      clientContext,
      customAgents,
      attachments,
      ...(chatFiles.length ? { files: chatFiles } : {}),
      ...(tripTurn || planTrip ? { trip: { current: trip, ...(tripTurn ? {} : { maybe: true as const }) } } : {}),
      ...(planTrip ? { planTrip } : {}),
      userId: req.user?.id,
      // Free-only must mean no paid retry (services/freeOnlyMode.ts: "the server blocks rather than
      // silently charging a paid fallback"). Only OpenRouter turns ever carry one.
      ...((freeOnly || staysFree) && resolved.provider === 'openrouter' ? { noPaidRetry: true } : {}),
      ...(connectorPrivacy ? { connectorPrivacy } : {}),
      ...(memoryNoQueryEmbedding ? { memoryNoQueryEmbedding: true } : {}),
      ...(onlyThisModel ? { onlyThisModel: true } : {}),
      ...(prepNotices.length ? { prepNotices } : {}),
      ...(serverNote ? { serverNote } : {}),
      ...(followUp.follows ? { followUp: { asked: followUp.asked, follows: true } } : {}),
      ...(nativeTools === false ? { nativeTools } : {}),
      ...(capability ? { capability } : {}),
      ...(moves.length ? { moves, nameOf: modelNames() } : {}),
      ...(usingByok ? { ownKey: true } : {}),
      ...(routing && !routing.locked && !strictModel
        ? {
            mayMove: {
              preferred: routing.preferred,
              freeOnly: freeOnly || freeTurn,
              mayCarryConnected: () => conversationMayCarryConnectorData(req.user?.id, incoming)
            }
          }
        : {})
    }
  };
};

// Output guardrail pass (Phase 11): scan the finished answer for leaked secrets,
// figures stated without a tool call, and missing citations; merge any findings into
// the response notices (which the UI already renders) and the capability audit log.
const withGuardrailNotices = (result: {
  text: string;
  toolEvents?: { tool: string; ok?: boolean }[];
  citations?: { url: string }[];
  notices?: CapabilityNotice[];
  grounded?: true;
}, fromFiles = false): CapabilityNotice[] | undefined => {
  const guardNotices = applyGuardrails({
    text: result.text || '',
    // A tool that failed sourced nothing.
    toolRan: Boolean(result.grounded) || (result.toolEvents || []).some((e) => e.ok !== false),
    citationCount: (result.citations?.length || 0) + (fromFiles ? 1 : 0)
  });
  const merged = [...(result.notices || []), ...guardNotices];
  return merged.length ? merged : undefined;
};

// Platform-allowance threshold notices (attached during settlement) ride the same
// notices channel the UI already renders — percent-only messages, never USD.
const withAllowanceNotices = (req: any, payload: ChatResponse): ChatResponse => {
  const extra = consumeAllowanceNotices(req);
  return extra.length ? { ...payload, notices: [...(payload.notices || []), ...extra] } : payload;
};

const buildPayload = (p: PreparedChat, result: Awaited<ReturnType<typeof runChat>>, probe?: ConnectorEgressProbe): ChatResponse =>
  markConnectorData(p, connectorContentEntered(p, result, probe), {
    text: result.text,
    model: result.model,
    source: result.provider || p.resolved.provider,
    // Only a model the user actually pinned is "requested": on Auto the server picked, so a reroute
    // is not "your pick was busy".
    requestedModel: p.requestedModel || undefined,
    reasoningLevel: p.reasoningLevel,
    webSearch: p.webSearch,
    reasoning: result.reasoning,
    citations: result.citations,
    toolEvents: result.toolEvents,
    images: result.images,
    artifacts: result.artifacts,
    notices: readerNotices(withMoveNotices(p, result, withPrepNotices(p, withWithheldNotice(p, withGuardrailNotices(result, p.fromFiles))))),
    usage: result.usage
  });

/** How big the turn was, for the page's context view (ChatResponse.context). */
const contextReceiptOf = (p: PreparedChat, model: string | undefined): Pick<ChatResponse, 'context'> => {
  const context = p.context?.probe.receipt(model || p.model);
  return context ? { context } : {};
};

/**
 * Did connected-account content actually enter this reply? The deny decision is made up front for a
 * turn that MAY carry it (a connected user's every paid turn); the provenance mark is narrower:
 *   - a model call of the run really sent connector content (the egress probe: the connector
 *     context block, a connector tool's call or output — ai/privacy/scope.ts). The probe hears
 *     nested flagged runs too, so an unflagged turn whose swarm or recipe ran a connector agent
 *     is marked;
 *   - the engine added the connector context block to the prompt (`connectorContextUsed`, ai/chat.ts:
 *     known where it happens, without relying on the provider's egress report);
 *   - a connector tool ran (its tool events name one), whether or not the turn itself was flagged;
 *   - the server memory block included a row distilled from connected content
 *     (`connectedMemoryUsed`, ai/chat.ts), so the reply may restate it;
 *   - the history already carried connector content (markers, or the provenance store).
 * Over-marking is safe (a later free turn of the chat is refused); under-marking is not.
 */
export const connectorContentEntered = (
  p: PreparedChat,
  result: { toolEvents?: { tool?: unknown }[]; connectorContextUsed?: unknown; connectedMemoryUsed?: unknown },
  probe?: ConnectorEgressProbe
): boolean =>
  Boolean(probe?.sent) ||
  result.connectorContextUsed === true ||
  result.connectedMemoryUsed === true ||
  (result.toolEvents || []).some((e) => isConnectorToolName(e?.tool)) ||
  (p.connectorPrivacy?.sources || []).includes('history');

/**
 * A reply that connected-account content entered says so (`connectorData: true`) and is recorded in
 * the server's provenance store (ai/privacy/replyProvenance.ts), so a later free turn whose history
 * carries it is refused even though today's client sends history as plain text. The client echoing
 * the flag on that assistant turn (components/chat/connectorPrivacy.ts) makes it exact without a lookup. Other replies are
 * unchanged.
 */
const markConnectorData = <T extends { text?: string }>(p: PreparedChat, entered: boolean, payload: T): T => {
  if (!entered) return payload;
  void recordConnectorReply(p.userId, payload.text);
  return { ...payload, connectorData: true };
};

const withPrepNotices = (p: PreparedChat, notices: CapabilityNotice[] | undefined): CapabilityNotice[] | undefined =>
  p.prepNotices ? [...p.prepNotices, ...(notices || [])] : notices;

/** Who answered instead of what was chosen, on whose bill, and how to change it. Written when the answer is known. */
export const withMoveNotices = (
  p: Pick<PreparedChat, 'moves' | 'resolved' | 'model' | 'ownKey' | 'nameOf'>,
  servedBy: { model?: string; provider?: string },
  notices: CapabilityNotice[] | undefined
): CapabilityNotice[] | undefined =>
  p.moves?.length
    ? [
        ...p.moves.map((move) =>
          movedNotice(move, { provider: servedBy.provider || p.resolved.provider, model: servedBy.model || p.model, own: p.ownKey === true }, p.nameOf)
        ),
        ...(notices || [])
      ]
    : notices;

/** A free turn that asked for connected data says honestly why the accounts weren't used. */
const withWithheldNotice = (p: PreparedChat, notices: CapabilityNotice[] | undefined): CapabilityNotice[] | undefined =>
  p.connectorPrivacy?.withheld && p.connectorPrivacy.connectorIntent
    ? [
        ...(notices || []),
        {
          tool: 'connectors',
          level: 'info',
          message: connectedAccountsWithheldNotice(
            p.connectorPrivacy.freeOnly,
            p.connectorPrivacy.freeTurn ? undefined : p.connectorPrivacy.unconfirmedProvider
          )
        }
      ]
    : notices;

/**
 * Every model a chat call may end up billed for (usage budget, P1-LIMITS): the OpenRouter
 * `models` chain plus the provider-level paid retry (`fallbackModel: TEXT_FALLBACK`, which
 * runChatParams, /swarm and /api/recipes send on OpenRouter unless the turn is free-only).
 * reserveForOperation prices the hold at the most expensive of them, so a `:free` primary with a
 * paid fallback can never slip past an exhausted budget at $0. Exported for sibling routes that
 * reuse prepareChat (e.g. /api/recipes). A free-models-only plan sends no paid retry, so none is
 * priced. A free-only (X-Free-Only) turn keeps the paid net priced even though neither its engine
 * nor the agent meta-tools it may call (swarm, delegate, deep research: noPaidRetry) send it any
 * more — a conservative hold, never an under-reserve; lowering it is a separate, reviewed change. An
 * over-held free turn settles at its real cost — the hold is never charged.
 */
export const chatPricedModels = (p: {
  resolved: { provider: string };
  model: string;
  fallbackModels?: string[];
  freeModelsOnly?: boolean;
}): string[] | undefined => {
  if (p.resolved.provider !== 'openrouter') return p.fallbackModels?.length ? [...p.fallbackModels] : undefined;
  const chain = [...(p.fallbackModels || []), p.model, ...(p.freeModelsOnly ? [] : [TEXT_FALLBACK])]
    .map((m) => (typeof m === 'string' ? m.trim() : ''))
    .filter(Boolean);
  return Array.from(new Set(chain));
};

/**
 * The engine params of a chat turn. `reserve` is the turn's hold: for a GOVERNED hold it becomes
 * the engine's per-turn spend cap (turnBudgetFor); admins, BYOK and signed-out turns pass none.
 * `signal` is the turn's stop (stopOnClose): the engine starts nothing once it fired.
 */
const runChatParams = (req: any, p: PreparedChat, reserve: ChatReservation | null = null, signal?: AbortSignal) => ({
  provider: p.resolved.provider,
  apiKey: p.resolved.apiKey,
  model: p.model,
  messages: p.messages,
  conversationPreferences: p.systemPrompt,
  reasoningLevel: p.reasoningLevel,
  webSearch: p.webSearch,
  temperature: p.temperature,
  dreamstreamContextJson: p.dreamstreamContextJson,
  userId: p.userId,
  // Server-side long-term memory can hold facts distilled from connected content (marked
  // CONNECTED_MEMORY_PRODUCT): every turn that withholds connected content (a free turn, an
  // unconfirmed direct provider) gets the rest of the user's memory, never those rows
  // (services/userMemory.ts excludeConnected) — whether or not the user still has connections.
  userMemory: Boolean(p.userId),
  userMemoryExcludeConnected: Boolean(p.connectorPrivacy?.withheld),
  // …and its query stays off the Gemini embedding API (word search and recency instead) when the
  // conversation may carry connected content and `gemini` is not confirmed (prepareChat), and on every
  // turn that withholds connected content from a user with (or maybe with) connections, whatever is
  // confirmed. Derived here from connectorPrivacy, so the usage-budget free re-plan (freeModelsOnlyPlan
  // marks the turn withheld after prepareChat ran) is covered on POST / and /stream alike.
  userMemoryNoQueryEmbedding: Boolean(
    p.memoryNoQueryEmbedding || (p.connectorPrivacy?.withheld && p.connectorPrivacy.hasConnections !== false)
  ),
  // RAG over the signed-in user's CONNECTED accounts (Gmail/Drive/Calendar/…). Fail-open
  // + time-boxed inside chat.ts, and returns nothing when they have no synced items, so
  // it's safe to enable for any signed-in user. (Was declared but never set → connector
  // context never reached the model.)
  connectorContext: Boolean(p.userId) && !p.connectorPrivacy?.withheld,
  tools: p.tools,
  ...(p.capability ? { capability: turnCapability(p) } : {}),
  ...(p.followUp ? { followUp: p.followUp } : {}),
  ...(p.nativeTools === false ? { nativeTools: false } : {}),
  ...(p.serverNote ? { serverNote: p.serverNote } : {}),
  clientContext: p.clientContext,
  ...(p.trip ? { trip: p.trip } : {}),
  attachments: p.attachments,
  ...(p.files ? { files: p.files } : {}),
  // The provider-level paid retry is never sent on a free-models-only plan (nothing reserved for
  // it) nor on a free-only turn (the user asked for free models only).
  fallbackModel:
    p.resolved.provider === 'openrouter' && !p.freeModelsOnly && !p.noPaidRetry && !p.onlyThisModel ? TEXT_FALLBACK : undefined,
  // …and the engine's own timeout / empty-answer retry never switches to a paid model either.
  noPaidRetry: Boolean(p.freeModelsOnly || p.noPaidRetry),
  ...(p.context ? { contextLengthOf: p.context.sizeOf, contextProbe: p.context.probe, maxTokens: p.context.maxTokens } : {}),
  fallbackModels: p.fallbackModels,
  autoRouted: !p.requestedModel,
  modelNameOf: modelNames(),
  ...(p.onlyThisModel ? { onlyThisModel: true } : { standIn: (need: StandInNeed) => standInFor(req, p, need) }),
  timeoutMs: TEXT_REQUEST_TIMEOUT_MS,
  ...(p.grounded ? { grounded: true } : {}),
  // Governed per-turn cap: no further tool round once the metered spend exceeds the hold.
  budget: turnBudgetFor(reserve, p),
  ...(signal ? { signal } : {})
});

// ── Hold sizing (S9) ────────────────────────────────────────────────────────────────────────────
// A hold estimated from the first 8,000 characters of the body (the old default) stayed a few
// cents however large the context was, so many huge-context turns fit under the remaining usage
// at once. The hold is now sized from what a call actually sends, and priced at the live catalog
// price of every model the call may be billed for.

/** The answer size a chat hold assumes (one long answer); settlement records the real size. */
export const CHAT_HOLD_OUTPUT_TOKENS = 2_048;

// ── Tool-round allowance (governed per-turn cap, owner decision: conservative) ──────────────────
// A turn with tools can run up to 9 model⇄tool rounds (ai/chat.ts MAX_TOOL_ITERATIONS), each
// re-sending the whole context plus every tool result so far, and a round can run paid meta-tools.
// The route holds ONCE, so the hold now covers the first call plus a bounded number of rounds, and
// the engine stops offering tools once the turn's metered spend exceeds the hold (TurnBudget) —
// the overshoot is at most one round's model call. Settlement records the real size either way.

/** Tool rounds a chat hold covers beyond the first call (a third of the engine's maximum). */
export const CHAT_HOLD_TOOL_ROUNDS = 3;
/** Prompt tokens a typical tool result adds to every later round (a third of the CHAT_TOOL_OUTPUT_MAX cap). */
export const CHAT_HOLD_TOOL_RESULT_TOKENS = Math.ceil(CHAT_TOOL_OUTPUT_MAX / 4 / 3);
/** Completion tokens a tool-calling round emits (its tool-call arguments). */
export const CHAT_HOLD_TOOL_CALL_TOKENS = 512;

/**
 * The tokens a chat hold is sized for: one call of `inputTokens` and one long answer — plus, when
 * the turn has tools, CHAT_HOLD_TOOL_ROUNDS rounds (round k re-sends the context and k tool
 * results, and emits its tool-call arguments).
 */
export const chatHoldTokens = (p: { tools?: unknown[] }, inputTokens: number): { inputTokens: number; outputTokens: number } => {
  if (!p.tools?.length) return { inputTokens, outputTokens: CHAT_HOLD_OUTPUT_TOKENS };
  const rounds = CHAT_HOLD_TOOL_ROUNDS;
  return {
    inputTokens: inputTokens * (1 + rounds) + (CHAT_HOLD_TOOL_RESULT_TOKENS * rounds * (rounds + 1)) / 2,
    outputTokens: CHAT_HOLD_OUTPUT_TOKENS + CHAT_HOLD_TOOL_CALL_TOKENS * rounds
  };
};

const IMAGE_PART_CHARS = 4_000;

/**
 * Prompt tokens one model call of this turn sends (≈ chars / 4): the persona and custom system
 * prompt, the DreamStream context, the whole kept history (an image part ≈ 1k tokens), the tool
 * specs and all that is said about the files of the chat (filesPrompt; the words of a file are in
 * the messages, which count whole). `extraChars` adds caller text (a recipe's
 * instructions, a distill transcript).
 */
export const preparedInputTokens = (
  p: {
    messages: ChatMessage[];
    systemPrompt?: string;
    dreamstreamContextJson?: string;
    tools?: { name: string; description?: string; parameters?: unknown }[];
    attachments?: { name: string; mimeType: string; dataUri: string }[];
    files?: ChatFile[];
    serverNote?: string;
    capability?: { state: CapabilityState };
  },
  extraChars = 0
): number => {
  // The map of the app and the toolbox ride on every call too.
  const mapChars = p.capability ? capabilityMapBlock(p.capability.state).length + JSON.stringify(TOOLBOX_SPEC).length : 0;
  let chars = CHAT_SYSTEM_PROMPT.length + mapChars + (p.serverNote?.length || 0) + (p.systemPrompt?.length || 0) + (p.dreamstreamContextJson?.length || 0) + Math.max(0, extraChars);
  for (const m of p.messages) {
    if (typeof m.content === 'string') chars += m.content.length;
    else if (Array.isArray(m.content)) for (const part of m.content) chars += part.type === 'text' ? part.text.length : IMAGE_PART_CHARS;
  }
  if (p.tools?.length) {
    chars += JSON.stringify(p.tools.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }))).length;
  }
  chars += filesPrompt(p).length;
  return Math.ceil(chars / 4);
};

/**
 * The catalog row for a model id as OpenRouter will serve it. OpenRouter also serves VARIANTS of
 * a listed model that the catalog does not list on their own — `vendor/model:nitro`, `:floor`,
 * `:online` (adds the paid web plugin), `:thinking`, `:extended`, `:exacto` … — billed at (at
 * least) the base model's price, so an unlisted variant resolves to its base row. Without this a
 * pinned `vendor/opus-class:nitro` skipped the chat-capability check and its hold fell back to a
 * cheap neighbour's price. A `:free` id never resolves to its paid base (it is $0 or it 404s).
 */
export const catalogEntryFor = <T extends { id: string }>(models: T[], rawId: string): T | undefined => {
  const id = String(rawId || '').trim();
  if (!id) return undefined;
  const lower = id.toLowerCase();
  const exact = models.find((m) => m.id === id) || models.find((m) => m.id.toLowerCase() === lower);
  if (exact || hasFreeSuffix(id)) return exact;
  const colon = lower.indexOf(':');
  if (colon <= 0) return undefined;
  const base = lower.slice(0, colon);
  return models.find((m) => m.id.toLowerCase() === base);
};

// Connected-account privacy: the OpenRouter provider treats a model the live catalog prices at $0
// (`costClass: 'free_verified'`, also without a `:free` suffix) as a free model for requests that
// carry connector content. It cannot import the catalog itself (an import cycle through the
// gateway), so the chat routes — every path that runs such requests — register the lookup here.
registerZeroPricedModelLookup(async (ids) => {
  const { models } = await getCatalog();
  const zero = new Set<string>();
  for (const id of ids) {
    if (catalogEntryFor(models, id)?.costClass === 'free_verified') zero.add(id.trim().toLowerCase());
  }
  return zero;
});

/**
 * The provider cost of one call at the live catalog price of the most expensive of `models`
 * (OpenRouter publishes a per-token price for every model). The usage budget takes it as a floor
 * for the hold, so a pinned model the pricing table doesn't know is never held at a cheap
 * neighbour's price. Undefined when no model is priced (free, unknown, or the catalog is down).
 */
export const catalogHoldFloorUsd = async (
  models: (string | undefined)[],
  inputTokens: number,
  outputTokens: number
): Promise<number | undefined> => {
  const ids = Array.from(new Set(models.map((m) => String(m || '').trim()).filter(Boolean)));
  if (!ids.length) return undefined;
  try {
    const { models: catalogModels } = await getCatalog();
    let best = 0;
    for (const id of ids) {
      const pricing = catalogEntryFor(catalogModels, id)?.pricing;
      if (!pricing) continue;
      const price = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
      const usd = inputTokens * price(pricing.promptPerToken) + outputTokens * price(pricing.completionPerToken) + price(pricing.requestFlat);
      if (usd > best) best = usd;
    }
    return best > 0 ? Number(best.toFixed(6)) : undefined;
  } catch {
    return undefined; // the catalog is metadata: never block a turn on it
  }
};

/**
 * A turn that failed AFTER spending (a later tool round errored, a stream broke mid-answer)
 * settles what it spent instead of releasing the hold — a release would erase real platform spend
 * from the user's usage. A failure that spent nothing releases exactly as before.
 *
 * A STOPPED turn (the person's connection closed: ai/abort.ts, `metadata.stopped`) is not a failure:
 * its spend settles without `failed`, and a release records the caller's reason (`chat_stopped`,
 * `swarm_stopped`, `recipe_stopped`), not the stop's own message.
 */
export const settleSpentOrRelease = async (input: {
  req: any;
  error: unknown;
  operation: string;
  provider: AIProviderId;
  model: string;
  byok?: boolean;
  seed?: Parameters<typeof settleReservedOperation>[0]['seed'];
  metadata?: Record<string, unknown>;
  reason: string;
}): Promise<void> => {
  const spent = spentUsageOf(input.error);
  const stopped = input.metadata?.stopped === true || isTurnStopped(input.error);
  if (spent) {
    await settleReservedOperation({
      req: input.req,
      operation: input.operation,
      provider: input.provider,
      model: input.model,
      seed: input.seed || { provider: input.provider, model: input.model, operation: input.operation, stage: 'chat', byok: input.byok },
      usage: spent,
      metadata: { ...(input.metadata || {}), ...(stopped ? {} : { failed: true }) }
    }).catch((err) => logger.error('chat_spent_settle_failed', { operation: input.operation, message: (err as Error)?.message }));
    return;
  }
  await releaseReservedOperation({
    req: input.req,
    operation: input.operation,
    provider: input.provider,
    model: input.model,
    reason: stopped ? input.reason : (input.error as Error)?.message || input.reason,
    metadata: input.metadata
  });
};

// ── When the service of a turn fails (ai/standIns.ts) ───────────────────────────────────────────

const seesPicturesIn = (messages: ChatMessage[]) => (messagesHaveImages(messages) ? { filter: (m: AnnotatedModel) => Boolean(m.capabilities?.vision) } : {});

/** Free models that can take this turn, or none. */
const freeChainFor = async (messages: ChatMessage[]): Promise<string[]> =>
  (await pickTextModelChain({ preferFree: true, ...seesPicturesIn(messages), freeOnly: true, max: MAX_FREE_CHAIN }).catch(() => [] as string[])).filter(hasFreeSuffix);

/**
 * The turn again on free models, when DreamStream's shared key turned out to have no paid room: with its free tools, on
 * the hold it already has. Null when the chat may not go to a free model, or when the person asked for something else.
 */
const planAfterCap = async (p: PreparedChat): Promise<PreparedChat | null> => {
  if (p.ownKey || p.freeModelsOnly || p.onlyThisModel || p.connectorPrivacy?.blocksFreeFallback) return null;
  // An older client's picked model is not answered by another one here: it is told, as before.
  if (p.requestedModel && !p.mayMove) return null;
  const free = await freeModelsOnlyPlan(p);
  if (!free) return null;
  return { ...free, moves: [...(p.moves || []), { reason: 'capped', ...(p.requestedModel ? { model: p.requestedModel } : {}) }], nameOf: p.nameOf ?? modelNames() };
};

/** The failure is the shared key's spending limit, and nothing of this turn has run yet. */
const cappedAtFirstCall = (error: unknown): boolean => chatFailureCode(error) === 'PLATFORM_CAPPED' && !spentUsageOf(error);

/**
 * Who may finish this turn after its service failed, on the same purse and within the same rules: a free turn stays
 * free, a chat that holds something from a connected account goes only where that may go, and a picture goes to a model
 * that sees it. Null when nobody may.
 */
const standInFor = async (req: any, p: PreparedChat, need: StandInNeed): Promise<StandIn | null> => {
  const from = p.resolved.provider;
  const capped = need.code === 'PLATFORM_CAPPED' && from === 'openrouter';
  // The whole turn is planned again on free models, tools included: better than an answer without them. Only a turn that
  // spent nothing is (cappedAtFirstCall); any other goes on from where it is.
  if (capped && !need.gathered && !need.spent && (await planAfterCap(p))) return null;
  if (!p.mayMove) return null;
  const connected = need.connected || connectorTurn(p) || (await p.mayMove.mayCarryConnected());
  const freeOnly = p.mayMove.freeOnly || p.freeModelsOnly === true || p.noPaidRetry === true;
  const free = async (apiKey: string): Promise<StandIn | null> => {
    const chain = connected ? [] : await freeChainFor(p.messages);
    return chain.length ? { provider: 'openrouter', apiKey, model: chain[0], models: chain, own: p.ownKey === true, free: true } : null;
  };
  if (capped) {
    const sameKey = await free(p.resolved.apiKey);
    if (sameKey || freeOnly) return sameKey;
  }
  const next = nextSource(providerKeysOf(req), {
    not: [from],
    freeOnly,
    model: p.requestedModel || undefined,
    preferred: p.mayMove.preferred,
    sameBilling: p.ownKey === true,
    sees: messagesHaveImages(p.messages),
    allow: (id) => !connected || !unconfirmedPlatformProvider(req, id)
  });
  if (!next) return null;
  if (freeOnly) return free(next.apiKey);
  const common = { provider: next.provider, apiKey: next.apiKey, own: p.ownKey === true, ...(connected ? { privateData: true as const } : {}) };
  if (next.provider === 'openrouter') {
    const same = p.requestedModel
      ? await getCatalog().then(
          ({ models }) => models.find((m) => sameModelElsewhere(m.id, p.requestedModel) && m.costClass !== 'free_verified')?.id,
          () => undefined
        )
      : undefined;
    const model = same ?? (messagesHaveImages(p.messages) ? await pickSmartChatModel(seesPicturesIn(p.messages)).catch(() => OPENROUTER_TEXT_MODEL) : OPENROUTER_TEXT_MODEL);
    return { ...common, model, models: Array.from(new Set([model, TEXT_FALLBACK])) };
  }
  if (next.provider === 'nvidia') return { ...common, model: NVIDIA_TEXT_MODEL };
  const model = (p.requestedModel && directModelId(next.provider, p.requestedModel)) || defaultModelForProvider(next.provider);
  const known = model ? staticModelsFor(next.provider).find((m) => sameModelElsewhere(m.id, model)) : undefined;
  // Without a list price its cost could not be told, and what cannot be told is not charged to anyone.
  return model && known ? { ...common, model, price: known.pricing, ...(known.contextLength ? { contextLength: known.contextLength } : {}) } : null;
};

// ── Usage budget: the chat gate (P2-PLATFORM-FOLLOWUP) ──────────────────────────────────────────
// Every non-admin user has one lifetime platform-paid budget across all studios; BYOK never
// counts; once it's used up NOTHING more is spent. Free models cost $0, so free chat keeps
// working: when the budget refuses the paid chain, the turn is re-planned on free models only
// (no paid retry, no paid web plugin, no paid agent tools) and reserved again at $0 — the second
// reserve is the real gate, so a free request can never fall through to a paid model unreserved.

type ChatReservation = Extract<Awaited<ReturnType<typeof reserveForOperation>>, { allowed: true }>;

/**
 * The per-turn spend cap of a GOVERNED turn — the usage budget reserved its hold (non-admin,
 * non-BYOK, platform-paid). ai/chat.ts stops offering tools once the turn's metered spend,
 * priced exactly the way the settle prices it (buildSettleEstimateFromUsage: the reported cost, or
 * the tokens at the model's price), exceeds the hold. Admins, BYOK and signed-out turns get none.
 */
export const turnBudgetFor = (reserve: ChatReservation | null, p: Pick<PreparedChat, 'model'>): TurnBudget | undefined => {
  const reservation = reserve?.reservation;
  if (!reservation?.governed || reservation.byokBypass) return undefined;
  const raw = Number(reservation.estimated?.estimatedProviderCostUsd);
  // A governed hold the route cannot read fails CLOSED — a $0 allowance (no paid tool round), never
  // "no cap". Unreachable with the enforcer's own estimates; kept so a malformed one cannot open it.
  const holdUsd = Number.isFinite(raw) && raw > 0 ? raw : 0;
  return {
    holdUsd,
    // The provider-reported cost is exact and free to read (OpenRouter reports one on every call);
    // only a turn whose calls reported none is priced like the settle (a pricing-table lookup).
    spentUsd: async (usage) =>
      typeof usage.providerCostUsd === 'number'
        ? usage.providerCostUsd
        : (await buildSettleEstimateFromUsage({ ...reserve!.seed, model: p.model }, usage)).estimatedProviderCostUsd,
    // One more call of another model, sized like the hold: its catalog price, else the pricing table's.
    callUsd: async (model, inputTokens) =>
      (await catalogHoldFloorUsd([model], inputTokens, CHAT_HOLD_OUTPUT_TOKENS)) ??
      (
        await buildSettleEstimateFromUsage(
          { ...reserve!.seed, model },
          { promptTokens: inputTokens, candidatesTokens: CHAT_HOLD_OUTPUT_TOKENS, totalTokens: inputTokens + CHAT_HOLD_OUTPUT_TOKENS }
        )
      ).estimatedProviderCostUsd
  };
};

export type ChatGate =
  | {
      ok: true;
      /** The plan to run: the original, or its free-models-only re-plan. */
      p: PreparedChat;
      reserve: ChatReservation | null;
      /** Set when the paid plan was refused and `p` is the free-models-only re-plan. */
      degradedFrom?: { details: LimitExceededDetails; requestedModel: string };
    }
  | { ok: false; details: LimitExceededDetails };

/** Agent meta-tools that run their own paid model calls (planner/agents/research on TEXT_FALLBACK). */
const PAID_META_TOOLS = new Set([SWARM_TOOL_NAME, DELEGATE_TOOL_NAME, DEEP_RESEARCH_TOOL_NAME]);

const MAX_FREE_CHAIN = 3;

const hasPicture = (m: ChatMessage | undefined): boolean => Array.isArray(m?.content) && m!.content.some((part) => part.type === 'image_url');

const messagesHaveImages = (messages: ChatMessage[]): boolean => messages.some(hasPicture);

/** Pictures anywhere in what is sent, and in the newest message: only the second kind is what the person asks about. */
const picturesIn = (messages: ChatMessage[]): { any: boolean; latest: boolean } => ({
  any: messagesHaveImages(messages),
  latest: hasPicture(messages[messages.length - 1])
});

/** The chat with every picture replaced by a line that says one was there. */
const withoutPictures = (messages: ChatMessage[]): ChatMessage[] =>
  messages.map((m) =>
    hasPicture(m)
      ? {
          ...m,
          content: (m.content as MessagePart[])
            .map((part) => (part.type === 'text' ? part.text : PICTURE_SENT_EARLIER))
            .join('\n')
        }
      : m
  );

const CANNOT_SEE_PICTURES = 'This model cannot see pictures. Pick one marked "Reads pictures", use Auto, or remove the picture.';

/**
 * The same turn on FREE models only (OpenRouter): the free members of the planned chain, or a
 * fresh cooldown-aware free chain when the plan had none (the Auto defaults are all paid).
 * Only `:free` ids qualify. Null when no free model is available — the caller says so calmly.
 */
export const freeModelsOnlyPlan = async (p: PreparedChat): Promise<PreparedChat | null> => {
  if (p.resolved.provider !== 'openrouter') return null;
  let chain = Array.from(new Set([p.model, ...(p.fallbackModels || [])].map((m) => String(m || '').trim()))).filter(hasFreeSuffix);
  if (!chain.length) {
    chain = (
      await pickTextModelChain({
        preferFree: true,
        prefer: (m) => (m.supportedParameters || []).includes('tools'),
        ...seesPicturesIn(p.messages),
        freeOnly: true,
        max: MAX_FREE_CHAIN
      }).catch(() => [] as string[])
    ).filter(hasFreeSuffix);
  }
  chain = chain.slice(0, MAX_FREE_CHAIN);
  if (!chain.length) return null;
  // Connected-account privacy: the free re-plan never takes connector content. Its connector tools
  // and the connector context block are withheld (the model is told why); a conversation whose
  // history carries connector content never gets here (reserveChat refuses it).
  const privacy = p.connectorPrivacy;
  const withhold = Boolean(privacy && privacy.hasConnections !== false);
  // Flagged client memory is stripped whatever the connections (a user may have removed them all).
  const stripMemory = Boolean(privacy && (withhold || privacy.memoryConnected));
  // Planning a trip stays possible: the same planner, on the free models of this plan.
  const planTrip = p.planTrip && { ...p.planTrip, models: { model: chain[0], noPaidRetry: true, fallbackModels: chain } satisfies TripModels };
  return {
    ...p,
    ...(planTrip ? { planTrip } : {}),
    model: chain[0],
    fallbackModels: chain,
    // OpenRouter's web plugin is billed per request even on free models; the web_search TOOL
    // (keyless) stays available.
    webSearch: false,
    tools: p.tools
      .filter((t) => !PAID_META_TOOLS.has(t.name) && !isConnectorMcpToolName(t.name) && !(withhold && isConnectorToolName(t.name)))
      .map((t) => (planTrip && t.name === PLAN_TRIP_TOOL_NAME ? planTrip.make(planTrip.models) : t)),
    freeModelsOnly: true,
    // The free models picked here take tools (the chain above asks for it); the map says what THIS plan can do.
    nativeTools: undefined,
    ...(p.capability
      ? {
          capability: {
            ...p.capability,
            state: {
              ...p.capability.state,
              withheld: p.capability.state.withheld || withhold,
              linked: [],
              connectable: withhold ? [] : p.capability.state.connectable,
              readsAccounts: false
            }
          }
        }
      : {}),
    ...(privacy
      ? {
          // Memory the client composed into the prompt goes too (see prepareChat); server memory
          // skips the marked rows through runChatParams (freeTurn below).
          systemPrompt: stripMemory
            ? withoutClientMemoryBlock(p.systemPrompt) || undefined
            : p.systemPrompt,
          ...(stripMemory ? { serverNote: withheldNote(privacy.hasConnections, privacy.freeOnly) } : {}),
          connectorPrivacy: {
            ...privacy,
            connectorData: false,
            sources: [],
            freeTurn: true,
            withheld: true
          }
        }
      : {})
  };
};

/**
 * A view of `req` whose priced model (body.model) is `model`. usageEnforcer prices the hold at the
 * model in body.model too, so a pinned PAID model in the body would refuse the free re-plan. The
 * view also gives the hold its own `usageReservation` slot (see copyHoldBack).
 */
const pricedAs = (req: any, model: string): any => {
  const view = Object.create(req);
  view.body = { ...(req.body || {}), model };
  return view;
};

const hasOwn = (o: object, key: string) => Object.prototype.hasOwnProperty.call(o, key);

/** Copy what reserveForOperation wrote on a request view back onto the real request. */
const copyHoldBack = (req: any, view: any) => {
  if (view === req) return;
  for (const key of ['usageReservation', 'usageLimitDetails', 'allowanceNotices']) {
    if (hasOwn(view, key)) req[key] = view[key];
  }
};

/** Output tokens one swarm planner or agent call is held for (an agent answers in up to 1,400). */
export const SWARM_HOLD_WORKER_OUTPUT_TOKENS = 1_400;
/** Agents a swarm run launches at most: ai/agents/orchestrator.ts MAX_AGENTS (parity-tested). */
export const SWARM_HOLD_MAX_AGENTS = 4;

/**
 * The model a connector swarm run's planner and agents are billed on, when they leave the free
 * worker (ai/agents/orchestrator.ts): the caller's paid net (TEXT_FALLBACK) on a flagged run, the
 * user's own pinned model on a Free only run with a pinned paid model, and the paid net for a
 * connected user's unflagged paid-mode run, which moves to it as soon as it plans an agent with a
 * connector tool. Null when the workers stay free (plain users, Free only, and every free turn: its
 * swarm withholds connector tools, RunSwarmParams.withholdConnectorTools).
 */
const connectorSwarmWorkerModel = (p: PreparedChat): string | null => {
  if (p.resolved.provider !== 'openrouter' || p.freeModelsOnly || !p.connectorPrivacy || p.connectorPrivacy.freeTurn) return null;
  if (connectorTurn(p)) return p.noPaidRetry ? p.model : TEXT_FALLBACK;
  if (!p.noPaidRetry && p.connectorPrivacy.hasConnections !== false) return TEXT_FALLBACK;
  return null;
};

/**
 * The extra hold a connector swarm run needs: the planner plus up to SWARM_HOLD_MAX_AGENTS agents, each
 * sending the prepared context and answering in up to SWARM_HOLD_WORKER_OUTPUT_TOKENS, at the live
 * catalog price of the worker model. The route holds once per run, so without this a governed
 * user's connector swarm could settle well above its hold. Undefined when no allowance applies (or
 * the model is unpriced).
 */
export const connectorSwarmHoldUsd = async (p: PreparedChat, inputTokens: number): Promise<number | undefined> => {
  const worker = connectorSwarmWorkerModel(p);
  if (!worker) return undefined;
  const calls = 1 + SWARM_HOLD_MAX_AGENTS;
  return catalogHoldFloorUsd([worker], inputTokens * calls, SWARM_HOLD_WORKER_OUTPUT_TOKENS * calls);
};

/** What one plan of the trip planner may send and be answered, over all of its model calls. */
const TRIP_HOLD_TOKENS = {
  inputTokens: TRIP_MODEL_CALLS * TRIP_CALL_INPUT_TOKENS,
  outputTokens: TRIP_MODEL_CALLS * TRIP_CALL_OUTPUT_TOKENS
};

/** The model the trip planner of this plan is billed on, null when it runs on free models or is not offered (planTripTool.ts). */
const tripWorkerModel = (p: Pick<PreparedChat, 'model' | 'planTrip' | 'connectorPrivacy'>): string | null => {
  if (!p.planTrip) return null;
  const { model, fallbackModel, noPaidRetry } = p.planTrip.models;
  if (!noPaidRetry) return fallbackModel ?? model;
  return p.connectorPrivacy?.connectorData && !isFreeModelId(model) ? model : null;
};

/**
 * The extra hold a turn with the trip planner needs: all the calls one plan may make, at the live catalog price of the
 * model they run on. Undefined when it runs on free models, or outside OpenRouter, where the hold's own tokens grow instead.
 */
export const tripHoldUsd = async (p: Pick<PreparedChat, 'resolved' | 'model' | 'planTrip' | 'connectorPrivacy'>): Promise<number | undefined> => {
  const worker = p.resolved.provider === 'openrouter' ? tripWorkerModel(p) : null;
  return worker ? catalogHoldFloorUsd([worker], TRIP_HOLD_TOKENS.inputTokens, TRIP_HOLD_TOKENS.outputTokens) : undefined;
};

const reserveChatPlan = async (req: any, p: PreparedChat, metadata: Record<string, unknown>) => {
  const view = p.freeModelsOnly ? pricedAs(req, p.model) : req;
  const priced = chatPricedModels(p);
  // Sized from the prepared context (not the first 8,000 body characters) plus the bounded
  // tool-round allowance, and floored at the live catalog price of every model the call may be
  // billed for. A connector swarm run adds its paid planner and agents (connectorSwarmHoldUsd).
  const inputTokens = preparedInputTokens(p);
  const hold = chatHoldTokens(p, inputTokens);
  // The agent team answers instead of the turn's own tools, so its run plans no trip.
  const mayPlanTrip = Boolean(p.planTrip) && !metadata.swarm;
  if (mayPlanTrip && p.resolved.provider !== 'openrouter') {
    // Another provider plans with the model that was picked: the same price, more tokens.
    hold.inputTokens += TRIP_HOLD_TOKENS.inputTokens;
    hold.outputTokens += TRIP_HOLD_TOKENS.outputTokens;
  }
  const baseFloorUsd = await catalogHoldFloorUsd([p.model, ...(priced || [])], hold.inputTokens, hold.outputTokens);
  // The run_agent_swarm meta-tool runs the same planner and agents inside the turn.
  const swarmRun = Boolean(metadata.swarm) || p.tools.some((t) => t.name === SWARM_TOOL_NAME);
  const swarmUsd = swarmRun ? await connectorSwarmHoldUsd(p, inputTokens) : undefined;
  const tripUsd = mayPlanTrip ? await tripHoldUsd(p) : undefined;
  const floorUsd = swarmUsd || tripUsd ? Number(((baseFloorUsd || 0) + (swarmUsd || 0) + (tripUsd || 0)).toFixed(6)) : baseFloorUsd;
  const reserve = await reserveForOperation({
    req: view,
    operation: 'chat.completion',
    fallbackModel: p.model,
    // Price the hold at the most expensive model OpenRouter may route to (free primary, paid
    // fallback): an exhausted governed user must never pass at $0.
    pricedModels: chatPricedModels(p),
    inputTokens: hold.inputTokens,
    outputTokens: hold.outputTokens,
    ...(floorUsd ? { estimateFloorUsd: floorUsd } : {}),
    provider: p.resolved.provider,
    stage: 'chat',
    metadata: {
      ...metadata,
      model: p.model,
      ...(p.freeModelsOnly ? { freeModelsOnly: true } : {}),
      ...(swarmUsd ? { connectorSwarmHoldUsd: swarmUsd } : {}),
      ...(tripUsd ? { tripHoldUsd: tripUsd } : {})
    }
  });
  copyHoldBack(req, view);
  return reserve;
};

/** The budget refused the paid plan and the conversation carries connected-account content: no free re-plan. */
export const connectedDataDetails = (details: LimitExceededDetails): LimitExceededDetails => ({
  ...details,
  message: `${details.message || allowanceExhaustedMessage(null)} ${CONNECTED_DATA_BUDGET_SENTENCE}`
});

/** The budget refused the paid plan and no free model is available: say so calmly (percent-only). */
export const noFreeModelDetails = (details: LimitExceededDetails): LimitExceededDetails => ({
  ...details,
  message: `${details.message || allowanceExhaustedMessage(null)} Free models are busy right now too, so nothing was spent — try again in a few minutes.`
});

/**
 * Reserve a chat turn. Signed-out requests reserve nothing (as before). A budget refusal of the
 * paid plan becomes a free-models-only re-plan reserved again at $0; every other refusal (budget
 * unavailable, wallet limits, BYOK wallet) stands — nothing is spent.
 */
export const reserveChat = async (req: any, p: PreparedChat, metadata: Record<string, unknown>): Promise<ChatGate> => {
  if (!req.user?.id) return { ok: true, p, reserve: null };
  const first = await reserveChatPlan(req, p, metadata);
  if (!('details' in first)) return { ok: true, p, reserve: first };
  if (first.details.reason !== 'usage_budget_exhausted' || p.freeModelsOnly) return { ok: false, details: first.details };
  // Connected-account content never goes to a free model: a conversation that carries (or may carry)
  // it gets no free re-plan — the refusal says why and what to do, nothing is spent.
  if (p.connectorPrivacy?.blocksFreeFallback) return { ok: false, details: connectedDataDetails(first.details) };
  // "Only this model": a free model in its place is not what was asked for.
  if (p.onlyThisModel && !hasFreeSuffix(p.model)) return { ok: false, details: first.details };
  const free = await freeModelsOnlyPlan(p);
  // Only OpenRouter has free models: elsewhere the honest refusal stands as it is (not "busy").
  if (!free) return { ok: false, details: p.resolved.provider === 'openrouter' ? noFreeModelDetails(first.details) : first.details };
  const second = await reserveChatPlan(req, free, metadata);
  if ('details' in second) {
    return { ok: false, details: second.details.reason === 'usage_budget_exhausted' ? noFreeModelDetails(first.details) : second.details };
  }
  // The refused attempt left its details on the request; this turn is going ahead.
  req.usageLimitDetails = undefined;
  return { ok: true, p: free, reserve: second, degradedFrom: { details: first.details, requestedModel: p.requestedModel } };
};

/**
 * The calm note on a free-models-only reply (percent-free, never dollars). When the free model
 * didn't answer and the chat engine's own quick retry did, the engine's notice already says so —
 * the reply is still recorded honestly against the usage, so this note isn't added.
 */
export const freeModelsNotice = (gate: ChatGate, servedModel: string | undefined, opts: { swarm?: boolean } = {}): CapabilityNotice | null => {
  if ('details' in gate || !gate.degradedFrom) return null;
  if (servedModel && !hasFreeSuffix(servedModel)) return null;
  const exhausted = (gate.degradedFrom.details.pctLeft ?? 0) < 0.5;
  const lead = exhausted
    ? "You've used all of your DreamStream usage"
    : "There isn't enough DreamStream usage left for the full models";
  const requested = gate.degradedFrom.requestedModel;
  const instead = opts.swarm
    ? ' instead of the agent team'
    : requested && !hasFreeSuffix(requested)
      ? ` instead of ${requested}`
      : '';
  return {
    tool: 'usage_budget',
    level: 'info',
    message: `${lead}, so this reply came from a free model${instead} — nothing was taken from your usage. Free models can be slower and don't search the web automatically. Add your own API key in Settings → API keys to use every model again.`,
    at: new Date().toISOString()
  };
};

const withFreeModelsNotice = <T extends { notices?: CapabilityNotice[] }>(
  payload: T,
  gate: ChatGate,
  servedModel: string | undefined,
  opts: { swarm?: boolean } = {}
): T => {
  const notice = freeModelsNotice(gate, servedModel, opts);
  return notice ? { ...payload, notices: [...(payload.notices || []), notice] } : payload;
};

// ── Usage budget: background chat helpers ───────────────────────────────────────────────────────
// Enhance / title / memory / follow-ups (and the server's auto-memory) run paid models on the
// platform key. For governed users they're metered like any other paid call — a small estimate
// reserved before the call, the actual cost settled after, the hold released on failure. When the
// budget refuses (or can't be checked), the helper degrades at $0 instead of failing: a local
// title, the user's own text, no follow-ups, no memory update — never an error for a background
// nicety. Admins, BYOK and metering-off run exactly as before (no hold).

export type HelperHold =
  | { run: true; reserve: ChatReservation | null; req: any }
  | { run: false; details?: LimitExceededDetails };

export const holdForChatHelper = async (
  req: any,
  input: {
    operation: string;
    provider: AIProviderId;
    model: string;
    /** Every model the call may be billed for (its OpenRouter chain + paid retry). */
    models?: string[];
    inputChars: number;
    maxTokens: number;
  }
): Promise<HelperHold> => {
  if (!req.user?.id || !meteringEnabled() || hasByokForProvider(req, input.provider)) return { run: true, reserve: null, req };
  if (await isUsageExemptAdmin(req)) return { run: true, reserve: null, req };
  // Its own request view: a helper's hold never replaces a chat turn's (auto-memory runs on the
  // chat's request), and the priced model is the one actually called.
  const view = pricedAs(req, input.model);
  try {
    const reserve = await reserveForOperation({
      req: view,
      operation: input.operation,
      fallbackModel: input.model,
      pricedModels: input.models,
      provider: input.provider,
      stage: 'chat',
      inputTokens: Math.ceil(Math.max(0, input.inputChars) / 4),
      outputTokens: input.maxTokens,
      metadata: { route: input.operation, helper: true }
    });
    if ('details' in reserve) return { run: false, details: reserve.details };
    return { run: true, reserve, req: view };
  } catch (err) {
    // Fail closed at $0: the helper is skipped rather than run unmetered.
    logger.warn('chat_helper_reserve_failed', { operation: input.operation, message: (err as Error)?.message });
    return { run: false };
  }
};

type RunChatResult = Awaited<ReturnType<typeof runChat>>;

/** Run a helper's model call under its hold: settle the actual cost, release on failure. */
export const runHeldHelper = async (
  hold: Extract<HelperHold, { run: true }>,
  input: { operation: string; provider: AIProviderId; model: string },
  call: () => Promise<RunChatResult>
): Promise<RunChatResult> => {
  const observeUnreserved = async (model: string, usage: MeteredUsage | undefined, failed: boolean) => {
    if (!hold.req.user?.id) return;
    try {
      await recordUnreservedHelperUsage({
        userId: hold.req.user.id, operation: input.operation, provider: input.provider, model,
        byok: hasByokForProvider(hold.req, input.provider), failed, usage
      });
    } catch {
      logger.warn('chat_helper_usage_record_failed', { operation: input.operation });
    }
  };
  let result: RunChatResult;
  try {
    result = await call();
  } catch (err) {
    if (hold.reserve) {
      // What the call had already spent is settled; a call that spent nothing is released.
      await settleSpentOrRelease({
        req: hold.req,
        error: err,
        operation: input.operation,
        provider: input.provider,
        model: input.model,
        seed: { ...hold.reserve.seed, model: input.model },
        reason: 'chat_helper_failed'
      }).catch(() => undefined);
    } else {
      const spent = spentUsageOf(err);
      if (spent) await observeUnreserved(input.model, spent, true);
    }
    throw err;
  }
  if (hold.reserve) {
    // The provider call happened: settle it. A settle error is logged, never turned into a release.
    await settleReservedOperation({
      req: hold.req,
      operation: input.operation,
      provider: input.provider,
      model: result.model || input.model,
      seed: { ...hold.reserve.seed, model: result.model || input.model },
      usage: result.usage
    }).catch((err) => logger.error('chat_helper_settle_failed', { operation: input.operation, message: (err as Error)?.message }));
  } else {
    await observeUnreserved(result.model || input.model, result.usage, false);
  }
  return result;
};

/**
 * A helper that reads a conversation (title, memory, follow-ups) follows the data policy of a
 * connected-account conversation. The history is plain text, so a signed-in user with any
 * connection counts (a failed lookup too: the flag only narrows routing); marked history always
 * does. Users without connections are unchanged.
 */
const helperCarriesConnectorData = async (req: any, provider: AIProviderId, incoming: unknown[]): Promise<boolean> =>
  provider === 'openrouter' && conversationMayCarryConnectorData(req.user?.id, incoming);

/**
 * A helper on a direct provider whose platform key is not confirmed for connected accounts
 * (unconfirmedPlatformProvider) never reads a conversation that carries, or may carry, connected
 * content: it is skipped ($0, nothing sent), as a free turn would be refused.
 */
const helperWithheld = async (req: any, provider: AIProviderId, incoming: unknown[]): Promise<boolean> =>
  unconfirmedPlatformProvider(req, provider) && conversationMayCarryConnectorData(req.user?.id, incoming);

/**
 * The conversation carries, or may carry, connected-account content, whatever the provider (a
 * connector tool reads the account on any provider): marked history, a user with any connection on
 * record (a failed lookup counts), or a reply the provenance store recorded for this user.
 */
export const conversationMayCarryConnectorData = async (userId: string | undefined, incoming: unknown[]): Promise<boolean> => {
  if (messagesCarryConnectorData(incoming)) return true;
  if (!userId) return false;
  const connected = await listConnections(userId).then(
    (rows) => rows.length > 0,
    () => true
  );
  return connected || historyHasConnectorReply(userId, incoming);
};

/** The memory `product` of facts distilled from a conversation (see CONNECTED_MEMORY_PRODUCT). */
const memoryProductFor = (connected: boolean): string => (connected ? CONNECTED_MEMORY_PRODUCT : 'chat_studio');

/**
 * The model a background helper (enhance, title, memory, auto-memory, memory import, follow-ups) calls
 * on the resolved provider: the fast defaults on OpenRouter and NVIDIA, and a direct provider's own
 * default chat model (ai/gateway.ts) — the direct adapters send `model` as is, so an OpenRouter slug
 * would fail there and the helper would silently return nothing.
 */
export const helperModelFor = (provider: AIProviderId): string =>
  provider === 'nvidia'
    ? NVIDIA_TEXT_MODEL
    : provider === 'openrouter'
      ? OPENROUTER_TEXT_MODEL
      : defaultModelForProvider(provider) ?? OPENROUTER_TEXT_MODEL;

/** OpenRouter helpers call the fast default with the paid net — both may be billed. */
const helperModels = (provider: AIProviderId, model: string): string[] | undefined =>
  provider === 'openrouter' ? Array.from(new Set([model, OPENROUTER_TEXT_MODEL, TEXT_FALLBACK])) : undefined;

const VAGUE_TITLE = /^(hi|hii+|hello|hey|heya|yo|sup|test|testing|asdf|ok|okay|thanks|thank you|new chat)$/i;

/**
 * A $0 title from the user's own first words (used when the AI title is skipped): up to six
 * words, capitalized, no trailing punctuation. Small talk / tests stay "New chat" (empty).
 */
export const localChatTitle = (text: string): string => {
  // What somebody takes, or has, does not become the name of a chat.
  const quiet = privateTitle(String(text || ''));
  if (quiet) return quiet;
  const words = String(text || '')
    .replace(/[`*#>_~[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  if (!words.length) return '';
  let title = words.slice(0, 6).join(' ').replace(/[\s.,;:!?…"'“”-]+$/u, '').trim();
  if (title.length > 60) title = `${title.slice(0, 60).trim()}…`;
  if (!title || VAGUE_TITLE.test(title)) return '';
  return title.charAt(0).toUpperCase() + title.slice(1);
};

const textOf = (m: ChatMessage): string =>
  typeof m.content === 'string'
    ? m.content
    : Array.isArray(m.content)
      ? m.content.map((part) => ('text' in part ? part.text : '')).join(' ')
      : '';

// Prompt enhancer: rewrite a user's rough draft into a clearer, more specific
// prompt WITHOUT changing their intent. Returns the improved text for the user to
// accept or discard — it never auto-sends. Uses a fast free model and no tools.
const ENHANCE_SYSTEM_PROMPT = `You are a prompt-improvement assistant. The user gives you a rough draft of a message they want to send to an AI assistant. Rewrite it so the AI understands exactly what they want.

Rules:
- PRESERVE the user's original intent and meaning. Do NOT add new requirements, constraints, or facts they didn't imply.
- Make it clearer and more specific: clarify the goal, the desired output/format, and any obvious missing context, but only where it genuinely helps.
- Keep it concise and natural — a better-phrased request, not an essay. Match the user's language.
- If the draft is already clear, make only minimal improvements.
- Return ONLY the improved prompt text. No preamble, no quotes, no explanation, no markdown headings.`;

chatRouter.post('/enhance', async (req, res, next) => {
  try {
    const body = (req.body || {}) as { text?: string; source?: string };
    const text = typeof body.text === 'string' ? body.text.trim().slice(0, 4000) : '';
    if (!text) return res.status(400).json({ error: { message: 'text is required' } });

    const resolved = resolveChatProvider(req, body.source);
    if (!resolved) {
      return res.status(503).json({
        error: { message: 'Enhancing needs an OpenRouter or NVIDIA key.', code: 'MISSING_CHAT_API_KEY' }
      });
    }
    // Utility calls (enhance/memory) must be RELIABLE, not free-but-flaky — use the fast
    // default model with the paid net so they don't silently fail when free models 429.
    const model = helperModelFor(resolved.provider);
    const content = `Improve this prompt:\n\n${text}`;
    const meter = { operation: 'chat.enhance', provider: resolved.provider, model };
    const hold = await holdForChatHelper(req, {
      ...meter,
      models: helperModels(resolved.provider, model),
      inputChars: ENHANCE_SYSTEM_PROMPT.length + content.length,
      maxTokens: 600
    });
    // Usage used up (or not checkable): keep the user's own words — $0, no error.
    if (!hold.run) return res.json({ enhanced: text, skipped: 'usage' });

    const result = await runHeldHelper(hold, meter, () =>
      runChat({
        provider: resolved.provider,
        apiKey: resolved.apiKey,
        model,
        messages: [{ role: 'user', content }],
        systemOverride: ENHANCE_SYSTEM_PROMPT,
        temperature: 0.4,
        maxTokens: 600,
        fallbackModel: resolved.provider === 'openrouter' ? TEXT_FALLBACK : undefined,
        fallbackModels: resolved.provider === 'openrouter' ? [OPENROUTER_TEXT_MODEL, TEXT_FALLBACK] : undefined,
        timeoutMs: TEXT_REQUEST_TIMEOUT_MS
      })
    );
    const enhanced = (result.text || '').trim();
    res.json({ enhanced: enhanced || text, model: result.model });
  } catch (err) {
    next(err);
  }
});

// Auto-title: name a conversation from what the user is actually trying to do, not
// the first 48 characters of their opening message. Runs once after the first
// exchange; the client only adopts it while the title is still auto (a manual
// rename wins). Fast model, no tools — cheap enough to run on every new chat.
const TITLE_SYSTEM_PROMPT = `You write a short, specific title for a chat conversation, based on what the USER is trying to accomplish.

Rules:
- 2 to 5 words. Title Case. NO trailing punctuation, NO quotes, NO markdown.
- Capture the user's actual goal/topic — not a generic restatement of their wording. (e.g. "iPhone 16 vs Pixel 9", "Lisbon Trip Planning", "Debugging a CORS Error", "NVDA Earnings Outlook".)
- Use concrete nouns from the request (places, products, tickers, technologies, people). Keep names/casing as the user wrote them.
- If the message is about a medicine, an illness or somebody's health, name none of it. Return exactly: Health question
- If the message is vague small talk or a test ("hi", "test", "asdf"), return exactly: New chat
- Return ONLY the title text. Nothing else.`;

/** Clean a model title down to a safe single line (strip quotes/markdown, cap length). */
const sanitizeTitle = (raw: string): string => {
  const line = (raw || '').split('\n').map((l) => l.trim()).find(Boolean) || '';
  const clean = line
    .replace(/^["'“”`*#\-\s]+/, '')
    .replace(/["'“”`*\s]+$/, '')
    .replace(/[.:]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > 60 ? `${clean.slice(0, 60)}…` : clean;
};

chatRouter.post('/title', async (req, res, next) => {
  try {
    const body = (req.body || {}) as { messages?: unknown; source?: string };
    const incoming = Array.isArray(body.messages) ? body.messages : [];
    const turns = incoming
      .map(sanitizeMessage)
      .filter((m): m is ChatMessage => m !== null)
      .slice(0, 4); // the opening exchange is all we need
    if (turns.length === 0 || !turns.some((t) => t.role === 'user')) {
      return res.json({ title: '' });
    }
    // About a medicine or an illness: a neutral name, and nobody is asked for a better one.
    const quiet = privateTitle(turns.filter((t) => t.role === 'user').map(textOf).join('\n'));
    if (quiet) return res.json({ title: quiet });

    const resolved = resolveChatProvider(req, body.source);
    if (!resolved) return res.json({ title: '' }); // silent no-op without a key
    if (await helperWithheld(req, resolved.provider, incoming)) {
      // An unconfirmed direct provider never reads connected content: a $0 title from the user's words.
      const firstUser = turns.find((t) => t.role === 'user');
      return res.json({ title: firstUser ? localChatTitle(textOf(firstUser)) : '' });
    }

    const transcript = turns
      .map((t) => `${t.role === 'user' ? 'User' : 'Assistant'}: ${textOf(t)}`)
      .join('\n')
      .slice(0, 4000);

    const model = helperModelFor(resolved.provider);
    const content = `Conversation:\n${transcript}\n\nWrite the title.`;
    const meter = { operation: 'chat.title', provider: resolved.provider, model };
    const hold = await holdForChatHelper(req, {
      ...meter,
      models: helperModels(resolved.provider, model),
      inputChars: TITLE_SYSTEM_PROMPT.length + content.length,
      maxTokens: 24
    });
    if (!hold.run) {
      // Usage used up (or not checkable): a $0 title from the user's own first words.
      const firstUser = turns.find((t) => t.role === 'user');
      return res.json({ title: firstUser ? localChatTitle(textOf(firstUser)) : '', skipped: 'usage' });
    }

    const connectorData = await helperCarriesConnectorData(req, resolved.provider, incoming);
    const result = await runHeldHelper(hold, meter, () =>
      runWithConnectorPrivacy(connectorData, () =>
        runChat({
          provider: resolved.provider,
          apiKey: resolved.apiKey,
          model,
          messages: [{ role: 'user', content }],
          systemOverride: TITLE_SYSTEM_PROMPT,
          temperature: 0.3,
          maxTokens: 24,
          fallbackModel: resolved.provider === 'openrouter' ? TEXT_FALLBACK : undefined,
          fallbackModels: resolved.provider === 'openrouter' ? [OPENROUTER_TEXT_MODEL, TEXT_FALLBACK] : undefined,
          timeoutMs: TEXT_REQUEST_TIMEOUT_MS
        })
      )
    );
    const title = sanitizeTitle(result.text || '');
    res.json({ title: /^new chat$/i.test(title) ? '' : title, model: result.model });
  } catch (err) {
    next(err);
  }
});

// Auto-memory: distill durable facts about the user from a recent exchange and
// merge them into their long-term memory, so future chats are personalized without
// the user hand-writing notes. Conservative by design — facts only, no transient
// chatter, no sensitive data unless clearly volunteered.
const MEMORY_SYSTEM_PROMPT = `You maintain a concise long-term memory of durable facts about a user, used to personalize an AI assistant across chats. You are given the EXISTING MEMORY and a RECENT CONVERSATION. Output the UPDATED memory.

Rules:
- Keep only durable, reusable facts: name, location/timezone, language, occupation, ongoing projects, stable preferences (tools, formats, topics/interests they follow), recurring goals, constraints.
- EXCLUDE one-off questions, the assistant's answers, and anything sensitive (health, finances, credentials, beliefs) UNLESS the user explicitly asks to be remembered for it.
- Merge new facts into the existing memory; drop anything contradicted or clearly outdated; deduplicate.
- Be brief: a flat list of short bullet lines starting with "- ", at most 12 bullets.
- If the conversation reveals nothing new and durable, return the existing memory unchanged.
- Return ONLY the memory bullet lines. No preamble, no headings, no explanation.`;

const MAX_MEMORY_CHARS = 1500;

chatRouter.post('/memory', async (req, res, next) => {
  try {
    const body = (req.body || {}) as { messages?: unknown; memory?: string; source?: string; memoryConnected?: unknown };
    const existing = typeof body.memory === 'string' ? body.memory.trim().slice(0, MAX_MEMORY_CHARS) : '';
    const incoming = Array.isArray(body.messages) ? body.messages : [];
    const turns = incoming
      .map(sanitizeMessage)
      .filter((m): m is ChatMessage => m !== null)
      .slice(-8);
    if (turns.length === 0) return res.json({ memory: existing });

    const resolved = resolveChatProvider(req, body.source);
    if (!resolved) return res.json({ memory: existing }); // silent no-op without a key
    // The existing memory the client sends was distilled from connected content (its sticky flag):
    // merging it is a connector call too, and what comes back stays marked.
    const existingConnected = body.memoryConnected === true;
    if (await helperWithheld(req, resolved.provider, incoming)) return res.json({ memory: existing });
    if (existingConnected && unconfirmedPlatformProvider(req, resolved.provider)) return res.json({ memory: existing });

    const transcript = turns
      .map((t) => `${t.role === 'user' ? 'User' : 'Assistant'}: ${textOf(t)}`)
      .join('\n')
      .slice(0, 6000);

    // Reliable model for memory distillation — a flaky free model that 429s or returns
    // garbage is exactly why memory "felt terrible".
    const model = helperModelFor(resolved.provider);
    const content = `EXISTING MEMORY:\n${existing || '(none)'}\n\nRECENT CONVERSATION:\n${transcript}`;
    const meter = { operation: 'chat.memory', provider: resolved.provider, model };
    const hold = await holdForChatHelper(req, {
      ...meter,
      models: helperModels(resolved.provider, model),
      inputChars: MEMORY_SYSTEM_PROMPT.length + content.length,
      maxTokens: 500
    });
    // Usage used up (or not checkable): memory stays as it is — $0, no error.
    if (!hold.run) return res.json({ memory: existing, skipped: 'usage' });

    // Connected content: the summary call denies data collection (OpenRouter), and the result is
    // marked as distilled from connected content — the server rows (CONNECTED_MEMORY_PRODUCT) and the
    // response (`connectorData: true`, so the client never composes it into a free-model turn).
    const connected = existingConnected || (await conversationMayCarryConnectorData(req.user?.id, incoming));
    const connectorData = resolved.provider === 'openrouter' && connected;
    const result = await runHeldHelper(hold, meter, () =>
      runWithConnectorPrivacy(connectorData, () =>
        runChat({
          provider: resolved.provider,
          apiKey: resolved.apiKey,
          model,
          messages: [{ role: 'user', content }],
          systemOverride: MEMORY_SYSTEM_PROMPT,
          temperature: 0.2,
          maxTokens: 500,
          fallbackModel: resolved.provider === 'openrouter' ? TEXT_FALLBACK : undefined,
          fallbackModels: resolved.provider === 'openrouter' ? [OPENROUTER_TEXT_MODEL, TEXT_FALLBACK] : undefined,
          timeoutMs: TEXT_REQUEST_TIMEOUT_MS
        })
      )
    );
    const updated = (result.text || '').trim().slice(0, MAX_MEMORY_CHARS);
    // Canonical store: distilled bullets also land in the server-side cross-product
    // memory (pgvector), so they follow the user to every device, studio and model —
    // the localStorage copy returned below remains a fast-paint cache.
    if (req.user?.id && updated) {
      const bullets = updated.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('-'));
      void rememberUserMemories(req.user.id, memoryProductFor(connected), null, bullets.map((content) => ({ content })));
    }
    res.json({ memory: updated || existing, ...(connected ? { connectorData: true } : {}) });
  } catch (err) {
    next(err);
  }
});

// How each model has been answering, for the picker: from turns this server ran, never a probe. Memory
// only, and the same for everyone (ai/textModelHealth.ts).
chatRouter.get('/models/health', (_req, res) => {
  void seedTextModelHealth();
  res.setHeader('Cache-Control', 'no-store');
  res.json(textModelHealthReport());
});

// ── Cross-product memory management (the privacy surface) ───────────────────────
// Authenticated-only: list what's remembered, delete one or all, toggle the
// feature. Backed by user_memories / user_memory_prefs (owner-scoped, RLS'd).
chatRouter.get('/memory/list', async (req, res, next) => {
  try {
    if (!req.user?.id) return res.status(401).json({ error: { message: 'Sign in to view your memory.' } });
    const [memories, enabled] = await Promise.all([
      // dr-chatlink: the newest rows plus the comic defaults, so the Comic Studio filter always finds them.
      listMemoriesForSettings(req.user.id),
      isMemoryEnabled(req.user.id)
    ]);
    res.json({ enabled, memories });
  } catch (err) {
    next(err);
  }
});

chatRouter.put('/memory/prefs', async (req, res, next) => {
  try {
    if (!req.user?.id) return res.status(401).json({ error: { message: 'Sign in to change memory settings.' } });
    const enabled = (req.body as { enabled?: unknown })?.enabled === true;
    await setMemoryEnabled(req.user.id, enabled);
    res.json({ enabled });
  } catch (err) {
    next(err);
  }
});

chatRouter.delete('/memory/all', async (req, res, next) => {
  try {
    if (!req.user?.id) return res.status(401).json({ error: { message: 'Sign in to manage your memory.' } });
    const deleted = await deleteAllUserMemories(req.user.id);
    res.json({ deleted });
  } catch (err) {
    next(err);
  }
});

chatRouter.delete('/memory/:id', async (req, res, next) => {
  try {
    if (!req.user?.id) return res.status(401).json({ error: { message: 'Sign in to manage your memory.' } });
    const deleted = await deleteUserMemory(req.user.id, String(req.params.id));
    if (!deleted) return res.status(404).json({ error: { message: 'Memory not found.' } });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// Automatic write-back: distill durable facts from the latest exchange after a
// completed chat, throttled per user so it costs at most one cheap model call
// every few minutes. Fire-and-forget — never delays or fails the chat response.
const AUTO_MEMORY_THROTTLE_MS = 5 * 60_000;
const lastAutoMemoryAt = new Map<string, number>();
const maybeAutoRemember = (
  req: any,
  p: PreparedChat,
  answerText: string,
  /** The turn's reply drew on connected content (connectorContentEntered): its summary is marked too. */
  replyConnected = false
): void => {
  const userId = p.userId;
  if (!userId || !answerText) return;
  // A free-models-only turn means the user's usage can't cover paid calls: no paid write-back.
  if (p.freeModelsOnly) return;
  const last = lastAutoMemoryAt.get(userId) || 0;
  if (Date.now() - last < AUTO_MEMORY_THROTTLE_MS) return;
  lastAutoMemoryAt.set(userId, Date.now());
  void (async () => {
    try {
      const transcript = p.messages
        .slice(-6)
        .map((t) => `${t.role === 'user' ? 'User' : 'Assistant'}: ${textOf(t)}`)
        .concat(`Assistant: ${answerText.slice(0, 1_500)}`)
        .join('\n')
        .slice(0, 6_000);
      const model = helperModelFor(p.resolved.provider);
      const content = `EXISTING MEMORY:\n(none)\n\nRECENT CONVERSATION:\n${transcript}`;
      const meter = { operation: 'chat.memory.auto', provider: p.resolved.provider, model };
      // A summary of a connected-account conversation follows its data policy (whether or not THIS
      // turn was flagged: a connected user's free turn is not), and what it distils is marked as
      // connected content (never offered to a later free-model turn). An unconfirmed direct provider
      // on the platform key never summarises such a conversation.
      const connected =
        replyConnected || connectorTurn(p) || (await conversationMayCarryConnectorData(userId, p.messages));
      if (connected && unconfirmedPlatformProvider(req, p.resolved.provider)) return;
      // Metered like the other helpers, on its own hold (never the chat turn's).
      const hold = await holdForChatHelper(req, {
        ...meter,
        models: p.resolved.provider === 'openrouter' ? Array.from(new Set([model, TEXT_FALLBACK])) : undefined,
        inputChars: MEMORY_SYSTEM_PROMPT.length + content.length,
        maxTokens: 400
      });
      if (!hold.run) return;
      const result = await runHeldHelper(hold, meter, () =>
        runWithConnectorPrivacy(p.resolved.provider === 'openrouter' && connected, () =>
          runChat({
            provider: p.resolved.provider,
            apiKey: p.resolved.apiKey,
            model,
            messages: [{ role: 'user', content }],
            systemOverride: MEMORY_SYSTEM_PROMPT,
            temperature: 0.2,
            maxTokens: 400,
            fallbackModel: p.resolved.provider === 'openrouter' ? TEXT_FALLBACK : undefined,
            timeoutMs: TEXT_REQUEST_TIMEOUT_MS
          })
        )
      );
      const bullets = (result.text || '').split('\n').map((l) => l.trim()).filter((l) => l.startsWith('-'));
      if (bullets.length) {
        await rememberUserMemories(userId, memoryProductFor(connected), null, bullets.map((content) => ({ content })));
      }
    } catch {
      /* memory write-back must never disturb the chat path */
    }
  })();
};

// Memory import: absorb the user's exported memories/custom-instructions from another
// AI tool (ChatGPT, Claude, Gemini, …) into DreamStream's long-term memory. The pasted
// or uploaded content is distilled into the same conservative bullet format the
// auto-memory pipeline produces, then merged with the existing memory.
const MEMORY_IMPORT_SYSTEM_PROMPT = `You merge a user's memory exported from another AI assistant into their memory here. You are given the EXISTING MEMORY and IMPORTED CONTENT (pasted memories, custom instructions, or an export file from ChatGPT, Claude, Gemini or similar — possibly raw JSON or markdown).

Rules:
- Extract only durable, reusable facts about the USER: name, location/timezone, language, occupation, ongoing projects, stable preferences (tools, formats, topics/interests), recurring goals, constraints, how they like answers delivered.
- IGNORE assistant answers, one-off questions, conversation logs' transient chatter, file metadata, IDs, timestamps, and anything sensitive (health, finances, credentials, beliefs) unless the imported content explicitly says to remember it.
- Merge with the existing memory: keep existing facts unless the import clearly updates or contradicts them (the import is newer); deduplicate.
- Be brief: a flat list of short bullet lines starting with "- ", at most 20 bullets.
- If the imported content contains no durable facts, return the existing memory unchanged.
- Return ONLY the memory bullet lines. No preamble, no headings, no explanation.`;

const MAX_IMPORT_CONTENT_CHARS = 24_000;
const MAX_IMPORTED_MEMORY_CHARS = 2_500;
const IMPORT_SOURCES = new Set(['chatgpt', 'claude', 'gemini', 'other']);

chatRouter.post('/memory/import', async (req, res, next) => {
  try {
    const body = (req.body || {}) as { source?: string; content?: string; memory?: string };
    const importSource = IMPORT_SOURCES.has(String(body.source || '').toLowerCase())
      ? String(body.source).toLowerCase()
      : 'other';
    const content = typeof body.content === 'string' ? body.content.trim().slice(0, MAX_IMPORT_CONTENT_CHARS) : '';
    const existing = typeof body.memory === 'string' ? body.memory.trim().slice(0, MAX_IMPORTED_MEMORY_CHARS) : '';
    if (!content) return res.status(400).json({ error: { message: 'Nothing to import — paste or upload your exported memories first.' } });

    const resolved = resolveChatProvider(req);
    if (!resolved) {
      return res.status(401).json({
        error: { message: 'Importing memories needs an OpenRouter or NVIDIA key.', code: 'MISSING_CHAT_API_KEY' }
      });
    }

    // Reliable model, like /memory — a flaky free model silently corrupting an import
    // would destroy the user's trust in the whole feature.
    const model = helperModelFor(resolved.provider);
    const prompt = `EXISTING MEMORY:\n${existing || '(none)'}\n\nIMPORTED CONTENT (from ${importSource}):\n${content}`;
    const meter = { operation: 'chat.memory.import', provider: resolved.provider, model };
    const hold = await holdForChatHelper(req, {
      ...meter,
      models: helperModels(resolved.provider, model),
      inputChars: MEMORY_IMPORT_SYSTEM_PROMPT.length + prompt.length,
      maxTokens: 900
    });
    // A user-started import (not a background helper): an honest, percent-only refusal.
    if (!hold.run) {
      const details = (hold as { details?: LimitExceededDetails }).details;
      return details
        ? res.status(402).json({ error: formatLimitErrorResponse(details) })
        : res.status(503).json({ error: { message: USAGE_UNAVAILABLE_MESSAGE, code: 'USAGE_UNAVAILABLE' } });
    }
    const result = await runHeldHelper(hold, meter, () =>
      runChat({
        provider: resolved.provider,
        apiKey: resolved.apiKey,
        model,
        messages: [{ role: 'user', content: prompt }],
        systemOverride: MEMORY_IMPORT_SYSTEM_PROMPT,
        temperature: 0.2,
        maxTokens: 900,
        fallbackModel: resolved.provider === 'openrouter' ? TEXT_FALLBACK : undefined,
        fallbackModels: resolved.provider === 'openrouter' ? [OPENROUTER_TEXT_MODEL, TEXT_FALLBACK] : undefined,
        timeoutMs: TEXT_REQUEST_TIMEOUT_MS
      })
    );
    const updated = (result.text || '').trim().slice(0, MAX_IMPORTED_MEMORY_CHARS);
    if (!updated) return res.status(502).json({ error: { message: 'The import model returned nothing — try again.' } });
    res.json({ memory: updated, model: result.model });
  } catch (err) {
    next(err);
  }
});

// Proactive follow-ups: after an answer, suggest the few things THIS user is most
// likely to actually want next — so the assistant feels helpful and forward-looking
// instead of waiting passively. Deliberately context-disciplined: it must NOT invent a
// persona, profession or scenario the conversation doesn't support (the user flagged
// "fake context" — e.g. assuming a 10-year job search for a student — as a real harm).
const FOLLOWUPS_SYSTEM_PROMPT = `You generate short follow-up suggestions for a chat user: the next things THIS user is genuinely likely to ask, based ONLY on the conversation so far.

You are given the recent conversation. Output 3 suggestions as a JSON array of strings.

Rules:
- Phrase each in the FIRST PERSON, exactly as the user would type it to the assistant ("Show me a worked example", "Turn this into steps I can follow", "Make it shorter").
- Make them SPECIFIC to what was just discussed — reference the actual topic. A good suggestion moves the user forward: go deeper, see an example, apply it, compare options, visualize it, practice it, or get a downloadable resource.
- When the topic naturally invites it, suggest moving into a RICH view the assistant can build: overlaying several assets on one comparison chart ("Compare it with its peers"), turning places/dates into a trip plan ("Plan a 3-day trip there"), or a visual dashboard/breakdown ("Show this as a dashboard"). Only when it genuinely fits — never force it.
- Stay strictly RELEVANT to this conversation and this user. NEVER invent a different persona, profession, age, or life situation the conversation doesn't clearly support (do not assume a job hunt, years of experience, a company, or interests that were never shown). If the context is thin, keep the suggestions close to the literal topic.
- Each under ~8 words. No numbering, no markdown, no surrounding quotes inside the strings.
- If there's no useful follow-up (a plain greeting, a goodbye, or the request is fully resolved), return [].
- Return ONLY the JSON array, nothing else.`;

// Best-effort parse of a model's JSON-array reply into ≤3 short suggestion strings.
const parseFollowUps = (raw: string): string[] => {
  const text = (raw || '').trim();
  if (!text) return [];
  let arr: unknown;
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start >= 0 && end > start) {
    try {
      arr = JSON.parse(text.slice(start, end + 1));
    } catch {
      arr = undefined;
    }
  }
  // Fallback: a bulleted/numbered list instead of JSON.
  const items = Array.isArray(arr)
    ? arr
    : text.split('\n').map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim());
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const s = String(item || '').replace(/^["']|["']$/g, '').trim().slice(0, 100);
    if (!s || s.length < 3) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= 3) break;
  }
  return out;
};

chatRouter.post('/followups', async (req, res, next) => {
  try {
    const body = (req.body || {}) as { messages?: unknown; source?: string };
    const incoming = Array.isArray(body.messages) ? body.messages : [];
    const turns = incoming
      .map(sanitizeMessage)
      .filter((m): m is ChatMessage => m !== null)
      .slice(-6);
    // Need at least one assistant answer to suggest follow-ups for.
    if (turns.length === 0 || !turns.some((t) => t.role === 'assistant')) {
      return res.json({ suggestions: [] });
    }

    const resolved = resolveChatProvider(req, body.source);
    if (!resolved) return res.json({ suggestions: [] }); // silent no-op without a key
    if (await helperWithheld(req, resolved.provider, incoming)) return res.json({ suggestions: [] });

    const transcript = turns
      .map((t) => `${t.role === 'user' ? 'User' : 'Assistant'}: ${textOf(t)}`)
      .join('\n')
      .slice(0, 6000);

    // Fast, reliable model + no tools — this runs after every answer, so it must be cheap.
    const model = helperModelFor(resolved.provider);
    const content = `Conversation so far:\n${transcript}\n\nSuggest the follow-ups.`;
    const meter = { operation: 'chat.followups', provider: resolved.provider, model };
    const hold = await holdForChatHelper(req, {
      ...meter,
      models: helperModels(resolved.provider, model),
      inputChars: FOLLOWUPS_SYSTEM_PROMPT.length + content.length,
      maxTokens: 200
    });
    // Usage used up (or not checkable): no suggestions this time — $0, no error.
    if (!hold.run) return res.json({ suggestions: [], skipped: 'usage' });

    const connectorData = await helperCarriesConnectorData(req, resolved.provider, incoming);
    const result = await runHeldHelper(hold, meter, () =>
      runWithConnectorPrivacy(connectorData, () =>
        runChat({
          provider: resolved.provider,
          apiKey: resolved.apiKey,
          model,
          messages: [{ role: 'user', content }],
          systemOverride: FOLLOWUPS_SYSTEM_PROMPT,
          temperature: 0.5,
          maxTokens: 200,
          fallbackModel: resolved.provider === 'openrouter' ? TEXT_FALLBACK : undefined,
          fallbackModels: resolved.provider === 'openrouter' ? [OPENROUTER_TEXT_MODEL, TEXT_FALLBACK] : undefined,
          timeoutMs: TEXT_REQUEST_TIMEOUT_MS
        })
      )
    );
    res.json({ suggestions: parseFollowUps(result.text || ''), model: result.model });
  } catch (err) {
    next(err);
  }
});

// Dashboards command bar → a validated board plan (ai/dashboardPlanner.ts). One fast, tool-less model
// call; the plan is checked against the real tool specs and the board before it is returned. No conversation
// history is sent, only the command, the last few commands on this board, its tile list and the user's coarse
// context. Tiles that hold the person's own data go as a kind and a label.
chatRouter.post('/dashboard-plan', async (req, res, next) => {
  try {
    const body = (req.body || {}) as { command?: unknown; board?: unknown; recent?: unknown; v?: unknown; clientContext?: unknown; source?: string };
    const command = typeof body.command === 'string' ? body.command.trim().slice(0, 600) : '';
    if (!command) return res.status(400).json({ error: { message: 'Say what to add or change.' } });

    const board = coercePlannerBoard(body.board);
    const recent = (Array.isArray(body.recent) ? body.recent : []).filter((x): x is string => typeof x === 'string' && !!x.trim()).slice(-3).map((x) => x.trim().slice(0, 200));

    const resolved = resolveChatProvider(req, body.source);
    if (!resolved) return res.status(503).json({ error: { message: 'The AI planner needs a provider key.', code: 'MISSING_CHAT_API_KEY' } });

    const clientContext = withEdgeLocation(sanitizeClientContext(body.clientContext), req.headers);
    const toolCtx = {
      timezone: clientContext?.timezone,
      locale: clientContext?.locale,
      units: clientContext?.units,
      location: clientContext?.location
    };
    const system = plannerSystemPrompt(tileToolCheatsheet(resolveTools));
    const before = recent.length ? `\n\nTheir last commands here, oldest first: ${recent.map((x) => JSON.stringify(x)).join(', ')}` : '';
    const content = `${buildContextBlock(clientContext).trim()}\n\n${boardBlock(board)}${before}\n\nCommand: ${command}`;

    const model = helperModelFor(resolved.provider);
    const meter = { operation: 'chat.dashboard_plan', provider: resolved.provider, model };
    const hold = await holdForChatHelper(req, {
      ...meter,
      models: helperModels(resolved.provider, model),
      inputChars: system.length + content.length,
      maxTokens: 900
    });
    if (!hold.run) return res.status(402).json({ error: { message: 'Your AI usage is used up for now. Quick commands like "add NVDA" or "remove the weather" still work.', code: 'USAGE_LIMIT' } });

    const result = await runHeldHelper(hold, meter, () =>
      runChat({
        provider: resolved.provider,
        apiKey: resolved.apiKey,
        model,
        messages: [{ role: 'user', content }],
        systemOverride: system,
        temperature: 0.2,
        maxTokens: 900,
        fallbackModel: resolved.provider === 'openrouter' ? TEXT_FALLBACK : undefined,
        fallbackModels: resolved.provider === 'openrouter' ? [OPENROUTER_TEXT_MODEL, TEXT_FALLBACK] : undefined,
        timeoutMs: Math.min(TEXT_REQUEST_TIMEOUT_MS, 25_000)
      })
    );
    const plan = await parseBoardPlan(result.text || '', board, resolveTools, toolCtx, { command });
    if (!plan) return res.status(502).json({ error: { message: 'The planner sent back something unreadable. Try saying it another way.', code: 'PLAN_UNREADABLE' } });
    res.json({ plan: body.v === 2 ? plan : toLegacyPlan(plan, board), model: result.model });
  } catch (err) {
    next(err);
  }
});

// ------------------------------------------------------------ public data routes ---
//
// Pure, keyless, budget-guarded data endpoints (widget refresh, reader-mode
// extraction, link unfurl). Mounted with optionalAuth BEFORE the global
// requireAuth: they spend no model budget and read no user data, and gating
// them on a session meant one stale/expired token silently killed EVERY
// dashboard tile and article reader ("nothing works") while the tools
// themselves were fine. Signed-in calls still attribute usage to the account.
export const chatPublicRouter = Router();

// Live widget refresh: re-execute the single whitelisted tool call that produced an
// artifact (its `origin`), so the client updates the widget in place with fresh data.
// No model round-trip, no billing reservation — these are keyless data tools.
const REFRESHABLE = new Set<string>(REFRESHABLE_TOOLS);
chatPublicRouter.post('/tool-refresh', async (req, res) => {
  const body = (req.body ?? {}) as { tool?: unknown; args?: unknown; clientContext?: unknown; asked?: unknown };
  const tool = typeof body.tool === 'string' ? body.tool : '';
  if (!REFRESHABLE.has(tool)) {
    return res.status(400).json({ error: { message: 'This widget cannot be refreshed.' } });
  }
  const args =
    body.args && typeof body.args === 'object' && !Array.isArray(body.args)
      ? (body.args as Record<string, unknown>)
      : {};
  const clientContext = withEdgeLocation(sanitizeClientContext(body.clientContext), req.headers);
  // Never a platform tool: this public refresh route carries no platformDocs answer (and REFRESHABLE excludes them).
  const impl = resolveTools([tool], {
    timezone: clientContext?.timezone,
    locale: clientContext?.locale,
    units: clientContext?.units,
    location: clientContext?.location
  })[0];
  if (!impl) return res.status(400).json({ error: { message: 'Tool unavailable.' } });
  try {
    const signal = AbortSignal.timeout(20_000);
    // `asked`: the person pressed "Try again", so a source that rests after its failures is really asked.
    const read = () => impl.execute(args, signal);
    const out = await (body.asked === true ? askedByPerson(read) : read());
    res.json({
      artifacts: (out.artifacts ?? []).map((a) => ({ ...a, origin: { tool, args } })),
      asOf: new Date().toISOString(),
      // Honest failure surface: when a tool returns no artifacts, the notice (or
      // the tool's own text) tells the tile — and us — exactly WHY, instead of a
      // generic "no data returned".
      ...(out.notice ? { notice: readerNotice(out.notice) } : {}),
      ...(!out.artifacts?.length && out.content ? { summary: String(out.content).slice(0, 400) } : {})
    });
  } catch (err) {
    res.status(502).json({ error: { message: (err as Error)?.message || 'Refresh failed.' } });
  }
});

// Link unfurl for source hover-cards (OG/meta preview). SSRF-guarded + cached.
chatPublicRouter.get('/unfurl', async (req, res) => {
  const url = String(req.query.url || '');
  if (!url) return res.status(400).json({ error: { message: 'url is required' } });
  try {
    const data = await unfurlUrl(url);
    res.json(data);
  } catch (err) {
    res.status(200).json({ url, error: (err as Error)?.message || 'unfurl failed' });
  }
});

// Reader mode: a public article as clean text and pictures, shown in the chat (news sites do not
// allow framing). `want=coverage` answers the next question instead: the same story at publishers
// that are open to read, for when a site refuses or keeps the piece for its subscribers. Every
// address is checked in readArticle (public https only).
const queryText = (value: unknown, max: number): string | undefined => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined);
chatPublicRouter.get('/read-url', async (req, res) => {
  const url = queryText(req.query.url, 4096) ?? '';
  if (!url) return res.status(400).json({ error: { message: 'url is required' } });
  if (req.query.want === 'coverage') {
    const others = await findOpenCoverage({
      url,
      title: queryText(req.query.title, 300),
      source: queryText(req.query.source, 80),
      publishedAt: queryText(req.query.published, 40),
      lang: queryText(req.query.lang, 12)
    });
    return res.json({ url, others });
  }
  try {
    // want=glance: a card fills in its own picture. Nobody asked to open the page, so no other service is used for it.
    res.json(await (req.query.want === 'glance' ? readArticleKept(url, undefined, { allowJina: false }) : readArticleKept(url)));
  } catch {
    res.json({ url, host: '', blocks: [], ok: false, access: 'unreachable', reason: 'fetch_failed' });
  }
});

chatRouter.post('/', async (req, res, next) => {
  // The turn's stop, before any await: a Stop, delete or reload while the turn is prepared and
  // reserved is seen too (stopOnClose); the engine then starts nothing and the hold is released.
  const stop = stopOnClose(res, req);
  try {
    const prep = await prepareChat(req);
    if ('error' in prep) return res.status(prep.error.status).json(prep.error.body);

    // Usage budget: reserve the turn (a refused paid plan re-plans onto free models at $0).
    const gate = await reserveChat(req, prep.prepared, { route: req.path, historyLength: prep.prepared.messages.length });
    if ('details' in gate) return res.status(402).json({ error: formatLimitErrorResponse(gate.details) });
    const { reserve } = gate;
    let { p } = gate;

    // Once the settle has started, the catch below never releases: releasing is a status flip with
    // no guard, so a throw after a successful settle (building/sending the payload) would erase a
    // real turn's spend. A failed settle leaves the hold counting for its window (and is logged).
    let settleStarted = false;
    try {
      // Stopped while it was prepared or reserved: nothing runs, the catch releases the hold.
      throwIfStopped(stop);
      // Connected-account turns run every model call in the privacy scope (ai/privacy/scope.ts); the
      // probe learns whether connector content was actually sent (it decides the reply's mark).
      const probe = connectorEgressProbe();
      const run = (plan: PreparedChat) => runWithConnectorPrivacy(connectorTurn(plan), () => runChat(runChatParams(req, plan, reserve, stop)), probe);
      const result = await run(p).catch(async (error) => {
        const free = cappedAtFirstCall(error) ? await planAfterCap(p) : null;
        if (!free) throw error;
        p = free;
        return run(p);
      });
      settleStarted = true;
      const settled = reserve
        ? await settleReservedOperation({
            req,
            operation: 'chat.completion',
            provider: result.provider || p.resolved.provider,
            model: result.model,
            seed: { provider: result.provider || p.resolved.provider, model: result.model, operation: 'chat.completion', stage: 'chat', byok: reserve.reservation.byokBypass },
            usage: result.usage,
            metadata: { route: req.path, historyLength: p.messages.length, ...(stop.aborted ? { stopped: true } : {}) }
          })
        : null;
      // Finished just as the connection closed: settled at its real usage, nobody to answer.
      if (stop.aborted) return logStoppedTurn(req);

      const payload = withAllowanceNotices(req, withFreeModelsNotice(buildPayload(p, result, probe), gate, result.model));
      maybeAutoRemember(req, p, result.text || '', (payload as { connectorData?: boolean }).connectorData === true);
      recordModelUsage('chat_studio', result.provider || p.resolved.provider, result.model || p.model);
      res.json(reserve ? attachBillingToPayload(payload as unknown as Record<string, unknown>, reserve.reservation, settled) : payload);
    } catch (error) {
      const stopped = stop.aborted || isTurnStopped(error);
      if (reserve && !settleStarted) {
        // A stopped turn settles what it had spent (the error carries it) and releases the rest.
        await settleSpentOrRelease({
          req,
          error,
          operation: 'chat.completion',
          provider: p.resolved.provider,
          model: p.model,
          byok: reserve.reservation.byokBypass,
          reason: stopped ? 'chat_stopped' : 'chat_request_failed',
          metadata: { route: req.path, historyLength: p.messages.length, ...(stopped ? { stopped: true } : {}) }
        });
      } else if (reserve) {
        logger.error('chat_after_settle_failed', { route: req.path, message: (error as Error)?.message });
      }
      if (stopped) return logStoppedTurn(req);
      throw error;
    }
  } catch (err) {
    next(err);
  }
});

/** The run of each person's chat turn this process is serving, by user id and the client's turn id. */
const runningTurns = new Map<string, AbortController>();
const TURN_ID = /^[A-Za-z0-9_-]{1,100}$/;

/**
 * The turn's stop (ai/abort.ts). Aborted when the client's connection closes before the response
 * ended: Stop, deleting the chat, a reload, a closed tab or a dropped network. Its signal reaches
 * every provider request, tool call and agent of the turn, which then starts nothing new; the route
 * settles only what was already spent and releases the rest of the hold. A response that ended
 * normally closes with `writableEnded` set, which is not a stop.
 *
 * Also aborted when the same person sends the same turn again (`req.body.turnId`, ChatRequest.turnId)
 * while this run is still going here: a phone that lost signal may never have told the server, so its
 * Retry (or the client's recovery re-run) ends the earlier run first, which settles what it spent.
 * The two never run side by side. Keyed by the signed-in person, so nobody stops another's turn.
 *
 * A streamed turn whose client sent a run id (`resumable`, ChatRequest.runId) does not end with its
 * connection: the run is kept (ai/turnLog.ts), goes on inside its hold, and the same person picks it up
 * at POST /turns/:runId/resume. It ends early only by POST /turns/:runId/stop, by the same turn sent
 * again, or after a while with nobody connected.
 */
export const stopOnClose = (res: any, req?: any, opts: { resumable?: boolean } = {}): AbortSignal => {
  const controller = new AbortController();
  const run = opts.resumable && wantsStreamV2(req) ? openTurnRun(req?.user?.id, req?.body?.runId, controller) : null;
  const closed = () => {
    if (res.writableEnded) run?.finish();
    else if (run) run.left();
    else controller.abort();
  };
  const over = turnStarted(controller);
  if (run) run.whenDone(over);
  else res.on('close', over);
  res.on('close', closed);
  // 'close' fires once and is never replayed: a connection that closed before this listener was
  // attached (while the handler awaited something) has already gone, so stop at once.
  if (res.destroyed || res.socket?.destroyed) {
    closed();
    if (!run) over();
  }
  const userId = req?.user?.id;
  const turnId = req?.body?.turnId;
  if (typeof userId === 'string' && userId && typeof turnId === 'string' && TURN_ID.test(turnId)) {
    const key = `${userId}:${turnId}`;
    runningTurns.get(key)?.abort();
    if (!controller.signal.aborted) {
      runningTurns.set(key, controller);
      const forget = () => {
        if (runningTurns.get(key) === controller) runningTurns.delete(key);
      };
      // A kept run may outlive its connection: it stays the one that "the same turn again" ends.
      if (run) run.whenDone(forget);
      else res.on('close', forget);
    }
  }
  return controller.signal;
};

/** A stopped turn is a normal outcome (info, no error telemetry): nobody is listening for an answer. */
const logStoppedTurn = (req: any): void => {
  logger.info('chat_turn_stopped', { route: req.path });
};

/**
 * Open an SSE response; `send` writes one event. Once the turn is stopped (`stop`) or the response
 * ended, `send` writes nothing: no `final` or `error` goes to a closed socket.
 */
export const openEventStream = (res: any, stop?: AbortSignal) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  const run = turnRunOf(stop);
  return (event: string, data: unknown) => {
    if (stop?.aborted) return;
    run?.record(event, data);
    if (res.writableEnded || res.destroyed) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
};

/** End a turn's stream: its own response, and everyone who picked the run up after a dropped connection. */
export const endEventStream = (res: any, stop?: AbortSignal): void => {
  if (!res.writableEnded) res.end();
  turnRunOf(stop)?.finish();
};

/**
 * SSE keep-alive. A tool-grounded turn (web search → weather/places → synthesis) or the swarm's
 * plan + parallel-agent phase can run 20–60s before the first token, during which the stream
 * sends NO bytes. Mobile carriers, the Cloudflare edge and other proxies drop an idle streaming
 * connection after ~30s — the browser then surfaces the cut as a bare "network error" and the
 * whole turn fails. A periodic comment line (ignored by the SSE parser) keeps the connection hot
 * until real output flows. The caller clears it in `finally` so it never outlives the response.
 */
export const startHeartbeat = (res: any) =>
  setInterval(() => {
    if (res.writableEnded || res.destroyed) return;
    try {
      res.write(': keep-alive\n\n');
    } catch {
      /* socket already closed */
    }
  }, 15_000);

/** A version 2 stream, opened before the turn was prepared (shared/chatStream.ts). */
type LiveStream = { send: SendEvent; report: TurnReport; heartbeat: ReturnType<typeof setInterval> };

/** Model names for the status line, from the catalog; none until it has loaded. */
const modelNames = () => {
  let models: { id: string; name?: string }[] = [];
  getCatalog()
    .then((c) => {
      models = c.models;
    })
    .catch(() => undefined);
  return (id: string): string | undefined => {
    const name = catalogEntryFor(models, id)?.name?.trim();
    // An id is no name.
    return name && name !== id && !name.includes('/') ? spokenModelName(name) : undefined;
  };
};

/** The JSON answer an error would have had, for a stream that is already open (logged the same way). */
const refusalFor = (err: unknown, req: any): { status: number; body: unknown } => {
  const out: { status: number; body: unknown } = { status: 500, body: {} };
  const answer = {
    status: (status: number) => {
      out.status = status;
      return answer;
    },
    json: (body: unknown) => {
      out.body = body;
      return answer;
    }
  };
  errorHandler(err as Error, req, answer as unknown as Response, () => undefined);
  return out;
};

/**
 * Open a version 2 stream before the turn is prepared, so the person sees it being prepared. `meta` still
 * means "reserved"; a refusal after opening is sent as `refused`, which ends the stream.
 */
export const openLiveStream = (
  req: any,
  res: any,
  stop: AbortSignal
): LiveStream & { refuse: (refusal: { status: number; body: unknown }) => void; refuseError: (err: unknown) => void } => {
  void seedTextModelHealth();
  const send = openEventStream(res, stop);
  const live: LiveStream = { send, report: createTurnReport(send, modelNames()), heartbeat: startHeartbeat(res) };
  live.report.status({ phase: 'preparing' });
  const refuse = (refusal: { status: number; body: unknown }) => {
    send('refused', refusal);
    clearInterval(live.heartbeat);
    endEventStream(res, stop);
  };
  return { ...live, refuse, refuseError: (err) => refuse(refusalFor(err, req)) };
};

/** POST /stream in version 2 (openLiveStream), on the stream a caller has already opened if there is one. */
const streamChatTurnV2 = async (req: any, res: any, stop: AbortSignal, opened?: ReturnType<typeof openLiveStream>): Promise<void> => {
  const read = readTurnMessages((req.body || {}) as Partial<ChatRequest>);
  if ('error' in read) return opened ? opened.refuse(read.error) : res.status(read.error.status).json(read.error.body);
  const live = opened ?? openLiveStream(req, res, stop);
  let gate: Extract<ChatGate, { ok: true }>;
  try {
    const prep = await prepareChat(req);
    if ('error' in prep) return live.refuse(prep.error);
    const reserved = await reserveChat(req, prep.prepared, { route: req.path, historyLength: prep.prepared.messages.length });
    if ('details' in reserved) return live.refuse({ status: 402, body: { error: formatLimitErrorResponse(reserved.details) } });
    gate = reserved;
  } catch (err) {
    return live.refuseError(err);
  }
  await streamChatTurn(req, res, gate, stop, { live });
};

/**
 * One streamed chat turn on an already-reserved gate: `delta`/`reasoning`/`reset`/`agent_step`
 * events, then `final` (with billing) or `error`. Shared by /stream and by /swarm when the
 * usage budget re-planned the turn onto free models (which also strips the paid tools).
 */
const streamChatTurn = async (
  req: any,
  res: any,
  gate: Extract<ChatGate, { ok: true }>,
  /** The turn's stop, made by the handler before it prepared and reserved the turn (stopOnClose). */
  stop: AbortSignal,
  opts: { swarm?: boolean; live?: LiveStream; notice?: CapabilityNotice } = {}
): Promise<void> => {
  const { reserve } = gate;
  let { p } = gate;
  // Stop, delete, reload or a closed tab ends the turn's work here.
  const send = opts.live?.send ?? openEventStream(res, stop);
  const report = opts.live?.report;
  report?.reserved();
  // `connectorPrivacy`: this turn may carry connected content (deny). The client keeps it for a reply
  // the user stops before `final`, so a stopped connector reply still goes back marked.
  send('meta', { model: p.model, requestedModel: p.requestedModel || p.model, source: p.resolved.provider, connectorPrivacy: connectorTurn(p) });
  const heartbeat = opts.live?.heartbeat ?? startHeartbeat(res);
  const metadata = { route: req.path, historyLength: p.messages.length, ...(opts.swarm ? { swarm: true } : {}) };

  // Once the settle has started, never release (see POST /).
  let settleStarted = false;
  const probe = connectorEgressProbe();
  try {
    // Stopped while it was prepared or reserved: nothing runs, the catch releases the hold.
    throwIfStopped(stop);
    const run = (plan: PreparedChat) => runWithConnectorPrivacy(connectorTurn(plan), () => runChat({
      ...runChatParams(req, plan, reserve, stop),
      onDelta: (d) => {
        if (d.content) {
          report?.words();
          send('delta', { content: d.content });
        } else if (d.reasoning) send('reasoning', { reasoning: d.reasoning });
      },
      ...(report ? { onStatus: report.status, onAttempt: report.attempt, onArtifact: report.artifact, failWhenEmpty: true } : {}),
      // Tell the client to drop the previous turn's streamed pre-tool narration before
      // the next turn streams, so multi-step answers don't accumulate preamble on screen.
      onReset: () => send('reset', {}),
      // Live tool-loop steps → the client renders an `agent_activity` card so the user
      // watches the agent work (search → read → fetch → synthesize) during the long
      // pre-answer window instead of staring at a bare spinner.
      onToolEvent: (e) => send('agent_step', e)
    }), probe);
    const result = await run(p).catch(async (error) => {
      const free = cappedAtFirstCall(error) ? await planAfterCap(p) : null;
      if (!free) throw error;
      report?.status({ phase: 'switching', model: free.model, provider: free.resolved.provider, from: p.model, reason: 'PLATFORM_CAPPED' });
      p = free;
      return run(p);
    });

    // Before the billing writes: the words are all there, so the person can already go on.
    report?.answerDone(result);
    settleStarted = true;
    const settled = reserve
      ? await settleReservedOperation({
          req,
          operation: 'chat.completion',
          provider: result.provider || p.resolved.provider,
          model: result.model,
          seed: { provider: result.provider || p.resolved.provider, model: result.model, operation: 'chat.completion', stage: 'chat', byok: reserve.reservation.byokBypass },
          usage: result.usage,
          metadata: stop.aborted ? { ...metadata, stopped: true } : metadata
        }).catch((err) => {
          // The person has the whole answer (`answer_done`): a billing write that failed is ours to fix,
          // not a failed turn. The hold keeps counting for its window.
          if (!report) throw err;
          logger.error('chat_settle_failed', { route: req.path, message: (err as Error)?.message });
          return null;
        })
      : null;
    // Finished just as the connection closed: settled at its real usage; no `final`, no auto-memory.
    if (stop.aborted) return logStoppedTurn(req);

    const payload = withAllowanceNotices(req, withFreeModelsNotice(buildPayload(p, result, probe), gate, result.model, opts));
    maybeAutoRemember(req, p, result.text || '', (payload as { connectorData?: boolean }).connectorData === true);
    recordModelUsage('chat_studio', result.provider || p.resolved.provider, result.model || p.model);
    const noted = opts.notice ? { ...payload, notices: [...(payload.notices || []), opts.notice] } : payload;
    const answer = report ? { ...noted, ...report.receipt(result), ...contextReceiptOf(p, result.model) } : noted;
    send('final', reserve ? attachBillingToPayload(answer as unknown as Record<string, unknown>, reserve.reservation, settled) : answer);
  } catch (error) {
    const stopped = stop.aborted || isTurnStopped(error);
    if (reserve && !settleStarted) {
      // A stopped turn settles what it had spent (the error carries it) and releases the rest.
      await settleSpentOrRelease({
        req,
        error,
        operation: 'chat.completion',
        provider: p.resolved.provider,
        model: p.model,
        byok: reserve.reservation.byokBypass,
        reason: stopped ? 'chat_stopped' : 'chat_request_failed',
        metadata: stopped ? { ...metadata, stopped: true } : metadata
      }).catch((err) => logger.error('chat_hold_cleanup_failed', { message: (err as Error)?.message }));
    } else if (reserve) {
      logger.error('chat_after_settle_failed', { route: req.path, message: (error as Error)?.message });
    }
    if (stopped) logStoppedTurn(req);
    else if (report) {
      send('error', report.failure(error, {
        model: p.model,
        provider: p.resolved.provider,
        byok: hasByokForProvider(req, p.resolved.provider),
        pinned: Boolean(p.requestedModel),
        connected: connectorTurn(p)
      }));
    } else send('error', { message: safeClientMessage(error, 'The request failed. Please try again.') });
  } finally {
    clearInterval(heartbeat);
    endEventStream(res, stop);
  }
};

/**
 * A whole chat turn on the stream `stop` belongs to: prepared, held, streamed and settled. For POST /stream, and for a
 * route whose request is really a message (the trip recipe), which gives a view of its request with that message in it.
 */
export const runChatTurn = async (
  req: any,
  res: any,
  stop: AbortSignal,
  next: (err: unknown) => void,
  opened?: ReturnType<typeof openLiveStream>
): Promise<unknown> => {
  if (opened || wantsStreamV2(req)) return streamChatTurnV2(req, res, stop, opened).catch(next);
  let gate: Extract<ChatGate, { ok: true }>;
  try {
    const prep = await prepareChat(req);
    if ('error' in prep) return res.status(prep.error.status).json(prep.error.body);

    const reserved = await reserveChat(req, prep.prepared, { route: req.path, historyLength: prep.prepared.messages.length });
    if ('details' in reserved) return res.status(402).json({ error: formatLimitErrorResponse(reserved.details) });
    gate = reserved;
  } catch (err) {
    // Nothing streamed or spent yet. Express 4 doesn't catch an async throw — without this the
    // request would hang until the client gives up.
    return next(err);
  }

  await streamChatTurn(req, res, gate, stop);
};

// Streaming variant — Server-Sent Events. Emits `meta`, `delta`/`reasoning`,
// then a `final` event carrying the full ChatResponse (with billing), or `error`.
chatRouter.post('/stream', (req, res, next) => {
  // Before any await, so a stop while the turn is prepared and reserved is seen (stopOnClose).
  void runChatTurn(req, res, stopOnClose(res, req, { resumable: true }), next);
});

// A dropped connection or a reload: the turn as it stands, then everything still to come (ai/turnLog.ts). One request
// per return, never a poll. Starts nothing and costs nothing. Only the person who sent the turn finds it.
chatRouter.post('/turns/:runId/resume', (req, res) => {
  const run = findTurnRun(req.user?.id, req.params.runId);
  if (!run) return res.status(404).json({ error: { message: 'That answer is no longer kept.', code: 'TURN_NOT_KEPT' } });
  openEventStream(res);
  const heartbeat = startHeartbeat(res);
  res.on('close', () => clearInterval(heartbeat));
  run.follow(res);
});

// Stop, deleting the chat and signing out: a kept run does not end with its connection, so it is told to.
chatRouter.post('/turns/:runId/stop', (req, res) => {
  res.json({ stopped: stopTurnRun(req.user?.id, req.params.runId) });
});

/** Said when a turn asked for the agent team and one model answered it. */
const SWARM_NEEDS_OPENROUTER: Omit<CapabilityNotice, 'at'> = {
  tool: 'agent',
  level: 'info',
  message: 'The agent team works with OpenRouter models, so one model answered this.'
};

// Agent swarm (SSE). Plans → runs specialized agents in parallel → synthesizes.
// Mirrors /stream for billing + transport, but emits `trace` events so the client
// can render the plan executing live. OpenRouter-only (agents need tool calling): on any other
// service the same question is answered by the one model picked, and the reply says so.
chatRouter.post('/swarm', async (req, res, next) => {
  // Before any await, so a stop while the turn is prepared and reserved is seen (stopOnClose).
  const stop = stopOnClose(res, req, { resumable: true });
  const live = wantsStreamV2(req) ? openLiveStream(req, res, stop) : undefined;
  let gate: Extract<ChatGate, { ok: true }>;
  /** False when the service picked cannot run the team: one model answers, held and billed as a normal turn. */
  let team: boolean;
  try {
    const prep = await prepareChat(req);
    if ('error' in prep) return live ? live.refuse(prep.error) : res.status(prep.error.status).json(prep.error.body);

    team = prep.prepared.resolved.provider === 'openrouter';

    // Planner + agents run on a free pick with the paid TEXT_FALLBACK retry (none when free-only);
    // synthesis on p.model — the hold is priced at the whole chain. A connector run puts the planner
    // and agents on a paid model instead, and its hold adds them (connectorSwarmHoldUsd).
    const reserved = await reserveChat(req, prep.prepared, { route: req.path, historyLength: prep.prepared.messages.length, ...(team ? { swarm: true } : {}) });
    if ('details' in reserved) {
      const refusal = { status: 402, body: { error: formatLimitErrorResponse(reserved.details) } };
      return live ? live.refuse(refusal) : res.status(refusal.status).json(refusal.body);
    }
    gate = reserved;
  } catch (err) {
    // Nothing spent yet (see /stream).
    return live ? live.refuseError(err) : next(err);
  }

  if (!team) return streamChatTurn(req, res, gate, stop, { live, notice: { ...SWARM_NEEDS_OPENROUTER, at: new Date().toISOString() } });
  // A free-models-only turn (the budget re-plan) is answered by one free model instead (same SSE
  // events; the client renders a final without traces, and the reply carries a note saying why).
  // A free-only turn (X-Free-Only) runs the agent team with no paid model anywhere (noPaidRetry).
  if (gate.p.freeModelsOnly) {
    return streamChatTurn(req, res, gate, stop, { swarm: true, live });
  }

  const { p, reserve } = gate;
  // Stop, delete, reload or a closed tab ends the planner, every agent and the synthesis.
  const send = live?.send ?? openEventStream(res, stop);
  const report = live?.report;
  report?.reserved();
  send('meta', { model: p.model, requestedModel: p.requestedModel || p.model, source: p.resolved.provider, connectorPrivacy: connectorTurn(p) });
  const heartbeat = live?.heartbeat ?? startHeartbeat(res);
  const swarmMetadata = { route: req.path, historyLength: p.messages.length, swarm: true };

  // Once the settle has started, never release (see POST /).
  let settleStarted = false;
  try {
    // Stopped while it was prepared or reserved: nothing runs, the catch releases the hold.
    throwIfStopped(stop);
    // The swarm entry: a connected-account turn runs planner, agents and synthesis in the privacy scope.
    const probe = connectorEgressProbe();
    const result = await runWithConnectorPrivacy(connectorTurn(p), () => runSwarm({
      provider: p.resolved.provider,
      apiKey: p.resolved.apiKey,
      model: p.model,
      messages: p.messages,
      systemPrompt: promptWithNote(p),
      clientContext: p.clientContext,
      extraAgents: p.customAgents,
      fallbackModel: p.noPaidRetry ? undefined : TEXT_FALLBACK,
      // Free-only: the prepared free chain rides on the synthesis (one throttled free model falls
      // through to the next free one, as the single-model answer it replaced did).
      ...(p.noPaidRetry ? { noPaidRetry: true, fallbackModels: p.fallbackModels } : {}),
      // A free turn (a pinned free model, Free only) gives its agents no connector tool: the run
      // never reads an account and never moves to a paid model for privacy.
      ...(p.connectorPrivacy?.freeTurn ? { withholdConnectorTools: true } : {}),
      timeoutMs: TEXT_REQUEST_TIMEOUT_MS,
      signal: stop,
      onDelta: (d) => {
        if (d.content) {
          report?.words();
          send('delta', { content: d.content });
        } else if (d.reasoning) send('reasoning', { reasoning: d.reasoning });
      },
      ...(report ? { onStatus: report.status, onAttempt: report.attempt, onReset: () => send('reset', {}) } : {}),
      onProgress: (trace) => send('trace', trace)
    }), probe);

    report?.answerDone({ model: result.model, finishReason: result.finishReason });
    settleStarted = true;
    const settled = reserve
      ? await settleReservedOperation({
          req,
          operation: 'chat.completion',
          provider: p.resolved.provider,
          model: result.model,
          seed: { provider: p.resolved.provider, model: result.model, operation: 'chat.completion', stage: 'chat', byok: reserve.reservation.byokBypass },
          usage: result.usage,
          metadata: stop.aborted ? { ...swarmMetadata, stopped: true } : swarmMetadata
        }).catch((err) => {
          // As in streamChatTurn: the person has the whole answer, and the hold keeps counting for its window.
          if (!report) throw err;
          logger.error('chat_settle_failed', { route: req.path, message: (err as Error)?.message });
          return null;
        })
      : null;
    // Finished just as the connection closed: settled at its real usage; no `final`, no auto-memory.
    if (stop.aborted) return logStoppedTurn(req);

    const payload: ChatResponse = withAllowanceNotices(req, markConnectorData(p, connectorContentEntered(p, result, probe), {
      text: result.text,
      model: result.model,
      source: p.resolved.provider,
      requestedModel: p.requestedModel || undefined,
      reasoningLevel: p.reasoningLevel,
      webSearch: p.webSearch,
      reasoning: result.reasoning,
      citations: result.citations,
      toolEvents: result.toolEvents,
      images: result.images,
      artifacts: result.artifacts,
      notices: readerNotices(withGuardrailNotices(result)),
      usage: result.usage
    }));
    maybeAutoRemember(req, p, result.text || '', (payload as { connectorData?: boolean }).connectorData === true);
    recordModelUsage('chat_studio', p.resolved.provider, result.model || p.model);
    const answer = report ? { ...payload, ...report.receipt(result), ...contextReceiptOf(p, result.model) } : payload;
    send('final', reserve ? attachBillingToPayload(answer as unknown as Record<string, unknown>, reserve.reservation, settled) : answer);
  } catch (error) {
    const stopped = stop.aborted || isTurnStopped(error);
    if (reserve && !settleStarted) {
      // A stopped swarm settles what its planner and agents had spent (the error carries it).
      await settleSpentOrRelease({
        req,
        error,
        operation: 'chat.completion',
        provider: p.resolved.provider,
        model: p.model,
        byok: reserve.reservation.byokBypass,
        reason: stopped ? 'swarm_stopped' : 'swarm_request_failed',
        metadata: stopped ? { ...swarmMetadata, stopped: true } : swarmMetadata
      }).catch((err) => logger.error('chat_hold_cleanup_failed', { message: (err as Error)?.message }));
    } else if (reserve) {
      logger.error('chat_after_settle_failed', { route: req.path, message: (error as Error)?.message });
    }
    if (stopped) logStoppedTurn(req);
    else if (report) {
      send('error', report.failure(error, {
        model: p.model,
        provider: p.resolved.provider,
        byok: hasByokForProvider(req, p.resolved.provider),
        pinned: Boolean(p.requestedModel),
        connected: connectorTurn(p)
      }));
    } else send('error', { message: safeClientMessage(error, 'The swarm failed. Please try again.') });
  } finally {
    clearInterval(heartbeat);
    endEventStream(res, stop);
  }
});
