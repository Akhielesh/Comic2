// The swarm orchestrator. Given a goal it: (1) PLANS — a planner model decomposes
// the goal into subtasks assigned to specialized agents; (2) DISPATCHES — each
// agent runs concurrently as a focused runChat call with its own persona + tools;
// (3) SYNTHESIZES — a lead agent merges every finding into one answer, streaming it.
//
// Progress is reported as a SwarmTraceArtifact so the client can show the plan
// executing live. Designed to run on free/open models by default (planner + agents
// use a free model; only synthesis uses the user's chosen model).

import { runChat, type RunChatParams } from '../chat.js';
import type { ChatMessage, AIProviderId } from '../providers/types.js';
import { resolveTools, type ToolContext } from '../tools/registry.js';
import { platformToolContext } from '../tools/platformDocs.js';
import { spotlightToolOutput } from '../tools/spotlight.js';
import { pickTextModel, TEXT_FALLBACK } from '../autoRouter.js';
import { coerceJsonOrNull } from '../jsonCoerce.js';
import { spentUsageOf, withSpentUsage, type MeteredUsage } from '../usage.js';
import { isTurnStopped, throwIfStopped } from '../abort.js';
import {
  AGENTS,
  agentCatalogForPlanner,
  sanitizePlan,
  selectAgentsHeuristic,
  type AgentDefinition
} from './registry.js';
import { composePersona, withAgentPersona } from '../persona.js';
import { isConnectorToolName, isFreeModelId, messagesCarryConnectorData, withoutConnectorTools } from '../privacy/connectorData.js';
import { connectorPrivacyActive, connectorPrivacyBound, connectorTurnDecision, runWithConnectorPrivacy } from '../privacy/scope.js';
import { verifyFindings, verificationBlock, type AgentFinding } from './verify.js';
import type {
  ChatArtifact,
  ChatClientContext,
  ChatCitation,
  ChatToolEvent,
  ChatToolImage,
  CapabilityNotice,
  SwarmTraceArtifact,
  SwarmAgentRun,
  ApiUsage
} from '../../../../apiTypes.js';

const PLANNER_PROMPT = `You are the planner for a swarm of specialized AI agents. Decompose the user's goal into the FEWEST focused subtasks needed (1 to 4) and assign each to the single most suitable agent.

Available agents:
{catalog}

Rules:
- Use only the agent ids listed above.
- Give each agent a clear, specific task instruction.
- Prefer fewer agents; a simple goal may need just one.
Return ONLY a JSON array, no prose:
[{"agent":"<id>","task":"<instruction>"}]`;

const SYNTH_SYSTEM = composePersona(
  `You are the lead agent of a swarm. Specialized sub-agents have completed focused subtasks and their findings are provided to you. Synthesize them into ONE clear, accurate, well-structured answer that fully addresses the user's goal. Integrate and reconcile the findings, cite sources where given, prefer the most reliable information, flag anything the agents could not verify, and do not describe the orchestration process unless asked.`
);

type RunChatResult = Awaited<ReturnType<typeof runChat>>;

/** Agents a swarm run launches at most (routes/chat.ts SWARM_HOLD_MAX_AGENTS sizes a connector run's hold from it). */
export const MAX_AGENTS = 4;

export interface RunSwarmParams {
  provider: AIProviderId;
  apiKey: string;
  /** Model used for the final synthesis (the user's chosen model). */
  model: string;
  /** Full conversation; the last user message is the goal. */
  messages: ChatMessage[];
  systemPrompt?: string;
  clientContext?: ChatClientContext;
  fallbackModel?: string;
  /**
   * Free-only (the client's X-Free-Only): no paid model, ever. No provider-level `fallbackModel`
   * is sent, every call's own timeout/empty retry stays free (`freeOnly` on the provider request),
   * and the planner and agents run on a verified-free model — the caller's model when none is free
   * (the model the route resolved and priced), never the paid TEXT_FALLBACK.
   */
  noPaidRetry?: boolean;
  /**
   * Free-only: the caller's free chain (OpenRouter `models`), carried by the synthesis so one throttled
   * free model falls through to the next free one instead of failing the turn. Ignored without
   * `noPaidRetry` (a paid run keeps its single paid net).
   */
  fallbackModels?: string[];
  /**
   * The caller's turn withholds connected-account content (routes/chat.ts prepareChat: a free turn —
   * Free only, a pinned free model, the capped-key free chain). The agents get no connector tool, so
   * the run never becomes a connector run: it never reads an account, never moves to a paid model
   * for privacy, and its answer (fed back to the caller's free model) carries no connected content.
   * The request's bound decision (ai/privacy/scope.ts connectorTurnDecision) says the same as a
   * second source.
   */
  withholdConnectorTools?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** User-defined agents to add to the deployable pool for this run. */
  extraAgents?: AgentDefinition[];
  /** Stream the final synthesized answer. */
  onDelta?: (delta: { content?: string; reasoning?: string }) => void;
  /** The words streamed so far are not the answer: they start again (the last step fell back). */
  onReset?: () => void;
  /** Which model is asked to write the answer, and what each attempt came to (version 2 streams). */
  onStatus?: RunChatParams['onStatus'];
  onAttempt?: RunChatParams['onAttempt'];
  /** Report plan/agent progress so the UI can render a live trace. */
  onProgress?: (trace: SwarmTraceArtifact) => void;
}

export interface RunSwarmResult {
  text: string;
  model: string;
  reasoning?: string;
  citations?: ChatCitation[];
  toolEvents?: ChatToolEvent[];
  images?: ChatToolImage[];
  artifacts: ChatArtifact[];
  notices?: CapabilityNotice[];
  usage: ApiUsage;
  trace: SwarmTraceArtifact;
  /** How the written answer ended (ai/chat.ts). */
  finishReason?: RunChatResult['finishReason'];
  /** The agents did their work but it could not be put together: the text is each agent's own. */
  partial?: true;
}

/** Notices about how an answer ended (ai/chat.ts FINISH_NOTICE_TOOL): a client that reads `partial` says it itself. */
const ENDING = 'answer_end';
/** Said when the last step failed: the agents' finished work is the answer, never thrown away. */
export const SWARM_PARTIAL_NOTICE = 'The agents finished, but their work could not be put together. What each one found is above.';

type Finding = AgentFinding & { name: string; status: 'done' | 'error' };

/** What the agents wrote, one part each, in the order they were asked. */
const agentsOwnWords = (findings: Finding[]): string =>
  findings
    .filter((f) => f.status === 'done' && f.text.trim())
    .map((f) => `### ${f.name}\n\n${f.text.trim()}`)
    .join('\n\n');

const lastUserText = (messages: ChatMessage[]): string => {
  const last = [...messages].reverse().find((m) => m.role === 'user');
  if (!last) return '';
  if (typeof last.content === 'string') return last.content;
  if (Array.isArray(last.content)) return last.content.map((p) => ('text' in p ? p.text : '')).join(' ');
  return '';
};

const dedupeCitations = (citations: ChatCitation[]): ChatCitation[] => {
  const seen = new Set<string>();
  const out: ChatCitation[] = [];
  for (const c of citations) {
    if (!c.url || seen.has(c.url)) continue;
    seen.add(c.url);
    out.push(c);
  }
  return out;
};

// Combine token/cost usage across the planner, every agent and the synthesizer so
// billing settles on the swarm's true footprint, not just the final call. The exact
// `providerCostUsd` is kept only when EVERY part reported one — a partial sum would be settled
// as if it were the whole bill; otherwise what was reported survives as `partialProviderCostUsd`,
// the floor the settle never goes below (ai/usage.ts MeteredUsage).
const mergeUsage = (parts: ApiUsage[]): MeteredUsage => {
  const out: MeteredUsage = {};
  const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  for (const key of ['promptTokens', 'candidatesTokens', 'totalTokens', 'estimatedTokens', 'promptChars'] as const) {
    let sum = 0;
    let any = false;
    for (const p of parts) {
      const v = num(p[key]);
      if (v !== undefined) {
        sum += v;
        any = true;
      }
    }
    if (any) out[key] = sum;
  }
  let reported = 0;
  let complete = parts.length > 0;
  for (const p of parts) {
    const cost = num(p.providerCostUsd);
    if (cost !== undefined) {
      reported += cost;
      continue;
    }
    complete = false;
    const partial = num((p as MeteredUsage).partialProviderCostUsd);
    if (partial !== undefined) reported += partial;
  }
  const rounded = Math.round(reported * 1e9) / 1e9;
  if (complete) out.providerCostUsd = rounded;
  else if (rounded > 0) out.partialProviderCostUsd = rounded;
  return out;
};

/** Add what a failed call had already spent (ai/usage.ts spentUsageOf) to the run's usage parts. */
const pushSpent = (parts: ApiUsage[], err: unknown) => {
  const spent = spentUsageOf(err);
  if (spent) parts.push(spent);
};

/** True when a merged usage holds anything worth settling. */
const hasUsage = (u: MeteredUsage): boolean =>
  (u.providerCostUsd ?? 0) > 0 || (u.partialProviderCostUsd ?? 0) > 0 || (u.totalTokens ?? 0) > 0 || (u.estimatedTokens ?? 0) > 0;

// Plus the request's platform scope, bound to its clientContext object by prepareChat (ai/tools/platformDocs.ts):
// an agent whose toolNames list email_draft / deck_create gets them only for a request the rollout admits, built for
// the signed-in user. Nothing is read from the object's own properties; off: no change.
const toolCtxFrom = (ctx?: ChatClientContext): ToolContext | undefined =>
  ctx
    ? { timezone: ctx.timezone, locale: ctx.locale, units: ctx.units, location: ctx.location, savesBoards: ctx.savesBoards, ...platformToolContext(ctx) }
    : undefined;

// Resilience (Phase 9): a single agent hiccup (a transient provider/network blip)
// shouldn't drop a whole specialist from the answer. Retry the agent's call once on
// failure with a short backoff; if it fails again, the caller records it as errored and
// the verifier weights it to ~zero. Aborts (user cancelled) are never retried.
const runWithRetry = async <T>(fn: () => Promise<T>, signal?: AbortSignal, onFailedAttempt?: (err: unknown) => void): Promise<T> => {
  try {
    return await fn();
  } catch (err) {
    if (signal?.aborted || (err as Error)?.name === 'AbortError') throw err;
    // The failed attempt may have spent (a tool round before the blip): the caller records it.
    onFailedAttempt?.(err);
    await new Promise((r) => setTimeout(r, 400));
    return fn();
  }
};

/**
 * The swarm run. `usageParts` collects every part's usage — planner, each agent (failed attempts
 * included), synthesis — and is shared with the exported wrapper, so a throw anywhere after the
 * first model call still carries the spend to the chat turn's settle.
 */
const runSwarmWith = async (params: RunSwarmParams, usageParts: ApiUsage[]): Promise<RunSwarmResult> => {
  const goal = lastUserText(params.messages).trim();
  // Prior conversation (everything before the current goal). Passing this to the planner
  // and to each agent is what stops the swarm being "context-blind" on follow-ups like
  // "compare that to last week" — previously agents saw only their one-line task and
  // nothing of the conversation or the user's memory/persona.
  const priorMessages = params.messages.slice(0, -1);
  const userMemory = params.systemPrompt?.trim();
  const toolCtx = toolCtxFrom(params.clientContext);
  const freeOnly = params.noPaidRetry === true;
  const baseReq = {
    provider: params.provider,
    apiKey: params.apiKey,
    timeoutMs: params.timeoutMs,
    fallbackModel: freeOnly ? undefined : (params.fallbackModel ?? TEXT_FALLBACK),
    ...(freeOnly ? { noPaidRetry: true } : {}),
    signal: params.signal
  };

  // Deployable pool = built-in agents + any user-defined custom agents for this run.
  const pool: Record<string, AgentDefinition> = { ...AGENTS };
  for (const a of params.extraAgents || []) pool[a.id] = a;

  // Connected-account privacy (ai/privacy): the run already carries connector content when the
  // caller's turn does (its privacy scope, or the decision prepareChat bound to the request) or the
  // conversation does. A free model never takes such a run: the planner and agents use the paid net
  // the caller priced instead of a free pick, and every call denies data collection. A free-only run
  // is never moved to a paid model: its agents get no connector tools instead (below) — except when
  // the user pinned a paid model with Free only on and the turn carries connector content: that turn
  // is a flagged paid turn (routes/chat.ts), so its planner and agents run on that same pinned,
  // already priced model (not an upgrade) instead of a free pick the provider would refuse.
  const paidWorker = baseReq.fallbackModel && !isFreeModelId(baseReq.fallbackModel) ? baseReq.fallbackModel : TEXT_FALLBACK;
  const inheritedConnectorData =
    connectorPrivacyActive() || connectorPrivacyBound(params.clientContext) || messagesCarryConnectorData(params.messages);
  const pinnedPaidConnectorRun = freeOnly && inheritedConnectorData && !isFreeModelId(params.model);

  // Planner + agents run on a free model by default (the swarm is meant to run on
  // open/free models); synthesis uses the user's chosen model. Free-only never falls back to a
  // paid pick: a verified-free model, else the caller's own (already priced) model.
  const workerModel = freeOnly
    ? pinnedPaidConnectorRun
      ? params.model
      : await pickTextModel({ costPref: 'free-only' }).catch(() => params.model)
    : inheritedConnectorData
      ? paidWorker
      : await pickTextModel({ preferFree: true }).catch(() => TEXT_FALLBACK);

  // 1) PLAN
  let plan: { agent: string; task: string }[] = [];
  try {
    const planRes = await runWithConnectorPrivacy(inheritedConnectorData, () => runChat({
      ...baseReq,
      model: workerModel,
      messages: [...priorMessages, { role: 'user', content: `Goal: ${goal}` }],
      systemOverride: PLANNER_PROMPT.replace('{catalog}', agentCatalogForPlanner(pool)),
      temperature: 0.2,
      maxTokens: 500
    }));
    usageParts.push(planRes.usage);
    plan = sanitizePlan(coerceJsonOrNull(planRes.text), goal, pool);
  } catch (err) {
    // A planner that failed after spending (e.g. its timeout retry) still bills; the heuristic plans.
    pushSpent(usageParts, err);
  }
  // A stopped turn (ai/abort.ts) dispatches no agent. A fresh error: the planner's spend is counted above.
  throwIfStopped(params.signal);
  if (!plan.length) plan = selectAgentsHeuristic(goal);
  plan = plan.slice(0, MAX_AGENTS);

  // An agent offered a connector tool (the calendar agent, a custom agent listing gmail_search…)
  // makes the rest of the run a connector run: those agents and the synthesis follow the policy
  // above. On a free-only run the agents get no connector tools at all.
  // A free turn's swarm (the run_agent_swarm meta-tool, or /swarm on a pinned free model) withholds
  // connector tools the same way, whatever Free only says: its answer goes back to a free model.
  const withheldByCaller =
    params.withholdConnectorTools === true || connectorTurnDecision(params.clientContext)?.freeTurn === true;
  const freeAgents = (freeOnly && !pinnedPaidConnectorRun) || withheldByCaller;
  const toolsFor = (def: AgentDefinition): string[] => (freeAgents ? withoutConnectorTools(def.toolNames) : def.toolNames);
  const connectorRun =
    !freeAgents && (inheritedConnectorData || plan.some((p) => (pool[p.agent]?.toolNames || []).some(isConnectorToolName)));
  const agentModel = connectorRun ? (pinnedPaidConnectorRun ? params.model : paidWorker) : workerModel;

  const agents: SwarmAgentRun[] = plan.map((p) => {
    const def = pool[p.agent];
    return { id: def.id, name: def.name, task: p.task, status: 'pending' as const };
  });
  const trace: SwarmTraceArtifact = { goal, agents };
  const emit = () => params.onProgress?.({ goal, agents: agents.map((a) => ({ ...a })) });
  emit();

  // 2) DISPATCH — run every agent concurrently.
  const agentArtifacts: ChatArtifact[] = [];
  const citations: ChatCitation[] = [];
  const toolEvents: ChatToolEvent[] = [];
  const images: ChatToolImage[] = [];
  const notices: CapabilityNotice[] = [];

  const findings = await Promise.all(
    plan.map(async (p, i) => {
      const def = pool[p.agent];
      agents[i].status = 'running';
      agents[i].startedAt = Date.now();
      emit();
      try {
        // Wrap the agent's focused prompt in the shared brand voice (Phase 11) so all
        // agents speak with one identity + honesty contract, then add the user's durable
        // memory/persona so agents share the context the synthesizer and normal chat get.
        const agentPrompt = withAgentPersona(def.systemPrompt);
        const r = await runWithRetry(
          () =>
            runWithConnectorPrivacy(connectorRun, () => runChat({
              ...baseReq,
              model: agentModel,
              messages: [...priorMessages, { role: 'user', content: p.task }],
              systemOverride: agentPrompt,
              conversationPreferences: userMemory,
              clientContext: params.clientContext,
              tools: resolveTools(toolsFor(def), toolCtx),
              temperature: 0.4,
              maxTokens: 1400
            })),
          params.signal,
          // The first attempt's spend bills even when the retry succeeds.
          (err) => pushSpent(usageParts, err)
        );
        usageParts.push(r.usage);
        if (r.artifacts) agentArtifacts.push(...r.artifacts);
        if (r.citations) citations.push(...r.citations);
        if (r.toolEvents) toolEvents.push(...r.toolEvents);
        // How an agent's own text ended says nothing about the answer.
        if (r.notices) notices.push(...r.notices.filter((n) => n.tool !== ENDING));
        if (r.images) images.push(...r.images);
        agents[i] = {
          ...agents[i],
          // Its tools worked but no model wrote them up: the cards are kept, the finding is missing.
          status: r.partial ? 'error' : 'done',
          summary: r.partial ? 'Found the data, but could not write it up' : (r.text || '').slice(0, 400),
          toolEvents: r.toolEvents,
          endedAt: Date.now()
        };
        emit();
        return {
          id: def.id,
          name: def.name,
          task: p.task,
          text: r.text || '',
          citations: r.citations || [],
          status: r.partial ? ('error' as const) : ('done' as const),
          toolEvents: r.toolEvents
        };
      } catch (err) {
        // What the failed agent (its last attempt) had already spent still bills.
        pushSpent(usageParts, err);
        agents[i] = { ...agents[i], status: 'error', summary: 'Did not finish', endedAt: Date.now() };
        emit();
        return {
          id: def.id,
          name: def.name,
          task: p.task,
          text: '',
          citations: [] as ChatCitation[],
          status: 'error' as const,
          toolEvents: undefined
        };
      }
    })
  );

  // A stopped turn writes no synthesis (each agent's spend is already in usageParts).
  throwIfStopped(params.signal);

  // 2b) VERIFY (Phase 9) — score each finding's trustworthiness before synthesis. Cheap,
  // deterministic, always-on: attach confidence + flags to the trace (so the UI can show
  // them) and hand the assessment to the synthesizer so it weights/labels accordingly.
  const verification = verifyFindings(findings as AgentFinding[]);
  for (let i = 0; i < agents.length; i += 1) {
    const a = verification.assessments.find((x) => x.id === agents[i].id);
    if (a) agents[i] = { ...agents[i], confidence: a.confidence, flags: a.flags };
  }
  emit();

  // 3) SYNTHESIZE — merge all findings into one streamed answer.
  const findingsBlock = findings
    .map((f) => {
      // Hand the synthesizer each agent's ACTUAL gathered sources (not just its prose)
      // so it can cite real URLs instead of losing them in the summary (telephone game).
      const sources = (f.citations || [])
        .slice(0, 8)
        .map((c, i) => `  [${i + 1}] ${c.title ? `${c.title} — ` : ''}${c.url}`)
        .join('\n');
      return `### ${f.name} — task: ${f.task}\n${f.text || '(no result)'}` +
        (sources ? `\nSources gathered:\n${sources}` : '');
    })
    .join('\n\n');
  const verifyBlock = verificationBlock(findings as AgentFinding[], verification);
  const synthInput = `User goal: ${goal}\n\nFindings from the specialized agents:\n\n${spotlightToolOutput('specialized agents', findingsBlock)}\n\n${verifyBlock}\n\nNow write the single best answer for the user.`;
  const synthMessages: ChatMessage[] = [
    ...params.messages.slice(0, -1),
    { role: 'user', content: synthInput }
  ];

  const ownWords = agentsOwnWords(findings as Finding[]);
  let synthRes: RunChatResult | null = null;
  try {
    synthRes = await runWithConnectorPrivacy(connectorRun, () => runChat({
      ...baseReq,
      model: params.model,
      ...(freeOnly && params.fallbackModels?.length ? { fallbackModels: params.fallbackModels } : {}),
      messages: synthMessages,
      systemPrompt: SYNTH_SYSTEM,
      conversationPreferences: userMemory,
      clientContext: params.clientContext,
      temperature: 0.5,
      maxTokens: 3072,
      onDelta: params.onDelta,
      ...(params.onReset ? { onReset: params.onReset } : {}),
      ...(params.onStatus ? { onStatus: params.onStatus } : {}),
      ...(params.onAttempt ? { onAttempt: params.onAttempt } : {})
    }));
    usageParts.push(synthRes.usage);
  } catch (err) {
    // Only the last step failed. What the agents found was paid for and is real, so it is the answer; a stop, or a
    // run whose agents found nothing either, still fails. No second try: that would be another paid call.
    if (params.signal?.aborted || isTurnStopped(err)) throw err;
    if (!ownWords && !agentArtifacts.length && !images.length) throw err;
    pushSpent(usageParts, err);
  }
  // A last step that came back with nothing at all is the same case.
  const partial = !synthRes || (!synthRes.text?.trim() && Boolean(ownWords || agentArtifacts.length || images.length));
  if (partial) {
    params.onReset?.();
    if (ownWords) params.onDelta?.({ content: ownWords });
    notices.push({ tool: ENDING, level: 'warn', message: SWARM_PARTIAL_NOTICE, at: new Date().toISOString() });
  }
  if (synthRes?.citations) citations.push(...synthRes.citations);
  if (synthRes?.notices) notices.push(...synthRes.notices);

  const finalTrace: SwarmTraceArtifact = { goal, agents: agents.map((a) => ({ ...a })) };
  const mergedCitations = dedupeCitations(citations);

  // Dedupe artifacts across agents — several agents independently fetching e.g. the same
  // stock would otherwise stack near-identical cards. Key by type + a stable identity.
  const seenArtifacts = new Set<string>();
  const dedupedArtifacts = agentArtifacts.filter((a) => {
    const d = (a.data ?? {}) as Record<string, unknown>;
    const id = d.symbol ?? d.title ?? d.location ?? d.query ?? JSON.stringify(d).slice(0, 200);
    const key = `${a.type}:${String(id)}`;
    if (seenArtifacts.has(key)) return false;
    seenArtifacts.add(key);
    return true;
  });

  return {
    text: partial ? ownWords : synthRes!.text,
    model: synthRes?.model || params.model,
    reasoning: synthRes?.reasoning,
    citations: mergedCitations.length ? mergedCitations : undefined,
    toolEvents: toolEvents.length ? toolEvents : undefined,
    images: images.length ? images : undefined,
    artifacts: [{ type: 'swarm_trace', data: finalTrace }, ...dedupedArtifacts],
    notices: notices.length ? notices : undefined,
    usage: mergeUsage(usageParts),
    trace: finalTrace,
    ...(partial ? { finishReason: 'cut' as const, partial: true as const } : synthRes?.finishReason ? { finishReason: synthRes.finishReason } : {})
  };
};

/**
 * Run the swarm. `result.usage` sums every model call the run made (planner, agents — failed
 * attempts included —, synthesis). If the run throws after spending — synthesis failed, a progress
 * callback threw once the agents had run — the error carries the merged spend (ai/usage.ts
 * spentUsageOf), so the chat turn settles it instead of releasing its hold over real spend.
 */
export const runSwarm = async (params: RunSwarmParams): Promise<RunSwarmResult> => {
  const usageParts: ApiUsage[] = [];
  try {
    return await runSwarmWith(params, usageParts);
  } catch (err) {
    pushSpent(usageParts, err);
    const spent = mergeUsage(usageParts);
    throw hasUsage(spent) ? withSpentUsage(err, spent) : err;
  }
};
