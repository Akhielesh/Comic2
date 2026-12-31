// Deep Research engine — a real iterative, citation-grounded research pipeline.
//
// The old "deep research" was a single shallow swarm pass: two agents each did one
// runChat over the bare goal, so the brief read like a quick web summary. This engine
// does what a researcher actually does:
//   1. PLAN   — decompose the topic into specific, non-overlapping sub-questions.
//   2. GATHER — run a focused web search per sub-question IN PARALLEL, collecting real
//               sources (title/url/snippet).
//   3. GAP    — (exhaustive) re-search any sub-question that came back thin.
//   4. GROUND — number every unique source, then synthesize a structured brief that
//               cites those sources inline as [n] — the answer is grounded in fetched
//               evidence, never free-written from memory and dressed up as "researched".
//
// Progress is reported as a SwarmTraceArtifact (one step per sub-question) so the
// existing live-trace UI shows the investigation executing. Honest by construction:
// if no sources can be retrieved, it says so instead of fabricating a brief.

import { runChat } from '../chat.js';
import { webSearch, type WebSearchOutcome } from '../tools/search.js';
import { spotlightToolOutput } from '../tools/spotlight.js';
import type { WebResult } from '../tools/searchRank.js';
import { fetchReadable } from './readable.js';
import { relevantPassage } from './passages.js';
import { outlineOf, type BriefSection } from './outline.js';
import { coerceJsonOrNull } from '../jsonCoerce.js';
import { pickTextModel, TEXT_FALLBACK } from '../autoRouter.js';
import { composePersona } from '../persona.js';
import { spentUsageOf, withSpentUsage, type MeteredUsage } from '../usage.js';
import { throwIfStopped } from '../abort.js';
import { canonicalUrl, settleCitations, type CitedPage } from '../../../../shared/citations.js';
import { isFreeModelId } from '../privacy/connectorData.js';
import { connectorPrivacyActive } from '../privacy/scope.js';
import type { ChatMessage, AIProviderId } from '../providers/types.js';
import type {
  ApiUsage,
  ChatCitation,
  ChatToolEvent,
  CapabilityNotice,
  SwarmTraceArtifact,
  SwarmAgentRun
} from '../../../../apiTypes.js';

export type ResearchDepth = 'quick' | 'standard' | 'exhaustive';

export interface DeepResearchParams {
  topic: string;
  audience?: string;
  depth?: ResearchDepth;
  provider: AIProviderId;
  apiKey: string;
  /** Synthesis model (the user's chosen model). Planning/searching are model-light. */
  model: string;
  priorMessages?: ChatMessage[];
  /** Durable user memory/persona to thread into synthesis. */
  systemPrompt?: string;
  fallbackModel?: string;
  /** Free-only: no paid retry and a verified-free planner (else `model`) — as RunSwarmParams.noPaidRetry. */
  noPaidRetry?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
  onDelta?: (delta: { content?: string; reasoning?: string }) => void;
  onProgress?: (trace: SwarmTraceArtifact) => void;
}

export interface ResearchReport {
  topic: string;
  depth: ResearchDepth;
  audience?: string;
  /** The sub-questions the engine actually investigated. */
  questions: string[];
  /** Distinct sources gathered. */
  sourceCount: number;
  /** How many of those sources were fetched & read in full (vs. snippet only). */
  readCount: number;
  /** In the order the brief numbers them. `read`: opened and read in full, not only the search result. */
  sources: { title: string; url: string; read?: boolean; date?: string; snippet?: string }[];
  /** Each question with the numbers of the pages found for it. `unasked`: it could not be searched. */
  findings?: { question: string; sources: number[]; unasked?: true }[];
  answer?: string;
  sections?: BriefSection[];
  finishedAt?: string;
  tookMs?: number;
}

export interface DeepResearchResult {
  text: string;
  model: string;
  citations?: ChatCitation[];
  toolEvents?: ChatToolEvent[];
  usage: ApiUsage;
  notices?: CapabilityNotice[];
  trace: SwarmTraceArtifact;
  /** Structured summary of the investigation, for the premium research-report card. */
  report: ResearchReport;
}

const DEPTH: Record<
  ResearchDepth,
  { questions: number; perQuery: number; gap: boolean; read: boolean; maxReads: number; synthTokens: number }
> = {
  // `read` fetches the actual top source pages (not just snippets); `maxReads` caps how
  // many to fetch so latency/cost stay bounded. quick stays snippet-only for speed.
  quick: { questions: 3, perQuery: 5, gap: false, read: false, maxReads: 0, synthTokens: 3000 },
  standard: { questions: 5, perQuery: 6, gap: false, read: true, maxReads: 8, synthTokens: 4500 },
  exhaustive: { questions: 8, perQuery: 6, gap: true, read: true, maxReads: 14, synthTokens: 6500 }
};

const PLANNER = `You are a meticulous research lead planning a deep-research investigation. Decompose the user's TOPIC into the most information-rich, NON-overlapping sub-questions a researcher must answer to produce a rigorous, decision-ready brief. Across the set, cover (only those that fit the topic): core facts/definitions, current state & latest developments, key players/options, hard evidence/data/numbers, comparisons & trade-offs, risks/criticisms/controversies, and outlook. Each sub-question must be SPECIFIC and independently searchable (a good web query). Return ONLY a JSON array of strings — the questions — and nothing else.`;

const SYNTH = composePersona(
  `You are a senior research analyst writing a rigorous, decision-ready RESEARCH BRIEF grounded ONLY in the numbered EVIDENCE provided.
Rules:
- Cite sources inline as [n] (the evidence numbers) immediately after the claim they support. Every non-obvious factual claim, figure or quote needs a citation.
- Structure the brief with GitHub-flavored Markdown: a tight one-paragraph **Bottom line** first; then **Key findings** as sections with clear headings and crisp prose/bullets; then **Risks & open questions**; then a **Sources** section as a numbered Markdown list in the form "[n] Title — URL".
- Synthesize and RECONCILE across sources; prefer the most reputable and most recent, and when sources conflict say so explicitly.
- Be specific and quantitative wherever the evidence allows, and include dates. If the evidence does not cover something important, say so plainly — NEVER invent facts, numbers, sources or citation numbers beyond the evidence.
- Lead with signal; no filler, no "as an AI" preamble, no restating the question.`
);

// Combine token/cost usage across the planner and the synthesis so billing settles on the
// research run's true footprint. The exact `providerCostUsd` is kept only when EVERY part reported
// one — a partial sum would be settled as if it were the whole bill; otherwise what was reported
// survives as `partialProviderCostUsd`, the floor the settle never goes below (ai/usage.ts).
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

/** Searches under way at once: the services behind them count requests per second. */
const SEARCHES_AT_ONCE = 4;
/** Other pages opened when some of the first ones could not be read. */
const SPARE_READS = 4;

/** Runs `work` over `items`, a few at a time, answers in the items' order. */
const eachOf = async <T, R>(items: readonly T[], atOnce: number, work: (item: T, i: number) => Promise<R>): Promise<R[]> => {
  const out: R[] = new Array(items.length);
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await work(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, lane));
  return out;
};

/** True when a merged usage holds anything worth settling. */
const hasUsage = (u: MeteredUsage): boolean =>
  (u.providerCostUsd ?? 0) > 0 || (u.partialProviderCostUsd ?? 0) > 0 || (u.totalTokens ?? 0) > 0 || (u.estimatedTokens ?? 0) > 0;

/**
 * The research run. `usageParts` collects the planner's and the synthesis' usage (a failed
 * planner's spend included) and is shared with the exported wrapper, so a throw after the first
 * model call still carries the spend to the chat turn's settle.
 */
const runDeepResearchWith = async (p: DeepResearchParams, usageParts: ApiUsage[]): Promise<DeepResearchResult> => {
  const cfg = DEPTH[p.depth ?? 'standard'] ?? DEPTH.standard;
  const topic = p.topic.trim();
  const startedAt = Date.now();
  const toolEvents: ChatToolEvent[] = [];
  const freeOnly = p.noPaidRetry === true;
  // The planner runs on a free model by default. Inside a connector turn (ai/privacy/scope.ts) no
  // free model may take it, so the choice is explicit (the swarm's rule, orchestrator.ts): the paid
  // net the caller priced, or — Free only with a pinned paid model, a flagged paid turn — that same
  // pinned model. Free-only never falls back to a paid pick otherwise.
  const connectorRun = connectorPrivacyActive();
  const workerModel = freeOnly
    ? connectorRun && !isFreeModelId(p.model)
      ? p.model
      : await pickTextModel({ costPref: 'free-only' }).catch(() => p.model)
    : connectorRun
      ? p.fallbackModel && !isFreeModelId(p.fallbackModel)
        ? p.fallbackModel
        : TEXT_FALLBACK
      : await pickTextModel({ preferFree: true }).catch(() => TEXT_FALLBACK);
  const baseReq = {
    provider: p.provider,
    apiKey: p.apiKey,
    fallbackModel: freeOnly ? undefined : (p.fallbackModel ?? TEXT_FALLBACK),
    ...(freeOnly ? { noPaidRetry: true } : {}),
    timeoutMs: p.timeoutMs,
    signal: p.signal
  };

  // A swarm-trace-shaped progress object so the existing live-trace card renders the run.
  const steps: SwarmAgentRun[] = [];
  const trace = (): SwarmTraceArtifact => ({ goal: `Researching: ${topic}`, agents: steps.map((s) => ({ ...s })) });
  const emit = () => p.onProgress?.(trace());

  // Without the date a plan asks for the "latest" of a past year.
  const today = new Date().toISOString().slice(0, 10);

  // 1) PLAN sub-questions.
  let questions: string[] = [];
  try {
    const planRes = await runChat({
      ...baseReq,
      model: workerModel,
      systemOverride: PLANNER,
      messages: [...(p.priorMessages || []), { role: 'user', content: `TODAY: ${today}\nTOPIC: ${topic}\n\nProduce exactly ${cfg.questions} sub-questions.` }],
      temperature: 0.3,
      maxTokens: 700
    });
    usageParts.push(planRes.usage);
    const parsed = coerceJsonOrNull(planRes.text);
    if (Array.isArray(parsed)) {
      questions = parsed
        .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
        .map((q) => q.trim());
    }
  } catch (err) {
    // A planner that failed after spending (e.g. its timeout retry) still bills; the bare topic is searched.
    pushSpent(usageParts, err);
  }
  // A stopped turn (ai/abort.ts) searches nothing more. A fresh error: the planner's spend is counted above.
  throwIfStopped(p.signal);
  questions = questions.slice(0, cfg.questions);
  if (!questions.length) questions = [topic];

  for (const q of questions) steps.push({ id: `q${steps.length}`, name: 'Research', task: q, status: 'pending' });
  emit();

  // 2) GATHER (round 1) — one focused search per sub-question, in parallel.
  interface Finding {
    question: string;
    results: WebResult[];
    /** No search ran for it: that says nothing about what is out there. */
    unasked?: true;
  }
  // A quick pass uses the everyday search; the others ask the best source first and fill up from a second one.
  const search = (q: string): Promise<WebSearchOutcome> =>
    (p.depth === 'quick' ? webSearch(q, p.signal, cfg.perQuery) : webSearch(q, p.signal, cfg.perQuery, { purpose: 'research' })).catch(
      (): WebSearchOutcome => ({ results: [], provider: 'none', tried: [], status: 'error' })
    );
  const gather = async (q: string, idx: number): Promise<Finding> => {
    steps[idx] = { ...steps[idx], status: 'running', startedAt: Date.now() };
    emit();
    const out = await search(q);
    const unasked = !out.results.length && out.status === 'error';
    toolEvents.push({ tool: 'web_search', query: q, ok: out.status === 'ok', summary: `${out.results.length} sources` });
    steps[idx] = {
      ...steps[idx],
      status: 'done',
      endedAt: Date.now(),
      summary: out.results.length ? `${out.results.length} sources` : unasked ? 'could not search' : 'no sources',
      ...(out.results.length ? {} : { flags: ['no_sources'] })
    };
    emit();
    return { question: q, results: out.results, ...(unasked ? { unasked } : {}) };
  };
  const findings = await eachOf(questions, SEARCHES_AT_ONCE, gather);

  // 3) GAP round (exhaustive) — re-search sub-questions that came back thin.
  if (cfg.gap) {
    const weak = findings.map((f, i) => ({ f, i })).filter(({ f }) => f.results.length < 2);
    await Promise.all(
      weak.map(async ({ f, i }) => {
        const refined = `${f.question} ${topic}`;
        const out = await search(refined);
        toolEvents.push({ tool: 'web_search', query: refined, ok: out.status === 'ok', summary: `${out.results.length} sources (gap)` });
        if (out.results.length || out.status === 'empty') findings[i] = { question: f.question, results: [...f.results, ...out.results] };
      })
    );
  }

  // 3.5) READ the top source pages so synthesis is grounded in the actual article text,
  // not just 320-char snippets. Bounded (maxReads) and best-effort: blocked/binary pages
  // are simply skipped and fall back to their snippet.
  const readable = new Map<string, string>();
  if (cfg.read && cfg.maxReads > 0) {
    // The best page of each question first, then the second best, and so on: one page once, however it is written.
    const candidates: string[] = [];
    const seen = new Set<string>();
    for (let rank = 0; rank < cfg.perQuery; rank += 1) {
      for (const f of findings) {
        const r = f.results[rank];
        if (!r || seen.has(canonicalUrl(r.url))) continue;
        seen.add(canonicalUrl(r.url));
        candidates.push(r.url);
      }
    }
    const toRead = candidates.slice(0, cfg.maxReads);
    if (toRead.length) {
      const readStep: SwarmAgentRun = { id: 'read', name: 'Read sources', task: `Reading ${toRead.length} top sources`, status: 'running', startedAt: Date.now() };
      steps.push(readStep);
      emit();
      const read = async (urls: string[]) => {
        const texts = await Promise.all(urls.map((u) => fetchReadable(u, p.signal).catch(() => null)));
        urls.forEach((u, i) => {
          const text = texts[i];
          if (text) readable.set(canonicalUrl(u), text);
        });
      };
      await read(toRead);
      // Pages that refused or were empty: the next ones in line take their place, once.
      const spare = candidates.slice(cfg.maxReads, cfg.maxReads + Math.min(SPARE_READS, toRead.length - readable.size));
      if (spare.length && !p.signal?.aborted) await read(spare);
      const opened = toRead.length + spare.length;
      toolEvents.push({ tool: 'read_url', ok: readable.size > 0, summary: `read ${readable.size}/${opened} sources` });
      steps[steps.length - 1] = { ...readStep, status: 'done', endedAt: Date.now(), summary: `read ${readable.size}/${opened} sources` };
      emit();
    }
  }

  // Number every UNIQUE source (one page is one source, however its address is written) so the brief can cite [n] stably.
  const byUrl = new Map<string, number>();
  const sources: { n: number; title: string; url: string }[] = [];
  const num = (r: { title: string; url: string }): number => {
    const page = canonicalUrl(r.url);
    const existing = byUrl.get(page);
    if (existing) return existing;
    const n = sources.length + 1;
    byUrl.set(page, n);
    sources.push({ n, title: r.title || r.url, url: r.url });
    return n;
  };

  const readAt = new Date().toISOString();
  const found = new Map(findings.flatMap((f) => f.results).map((r) => [r.url, r]));
  const evidence = findings
    .map((f) => {
      if (!f.results.length) return `Q: ${f.question}\n  ${f.unasked ? '(could not be searched just now: say this part was not checked)' : '(no sources found)'}`;
      const lines = f.results
        .map((r) => {
          // Prefer the fetched article text (richer, real facts/figures) over the snippet.
          const full = readable.get(canonicalUrl(r.url));
          const body = full ? relevantPassage(full, f.question) : (r.snippet || '').replace(/\s+/g, ' ').slice(0, 320);
          return `  [${num(r)}] ${r.title} — ${r.url}${r.date ? ` (dated ${r.date})` : ''}\n      ${body}`;
        })
        .join('\n');
      return `Q: ${f.question}\n${lines}`;
    })
    .join('\n\n');

  const depth = p.depth ?? 'standard';
  const report: ResearchReport = {
    topic,
    depth,
    audience: p.audience,
    questions,
    sourceCount: sources.length,
    readCount: readable.size,
    sources: sources.map((s) => {
      const page = found.get(s.url);
      return { title: s.title, url: s.url, read: readable.has(canonicalUrl(s.url)), ...(page?.date ? { date: page.date } : {}), ...(page?.snippet ? { snippet: page.snippet.replace(/\s+/g, ' ').slice(0, 240) } : {}) };
    }),
    findings: findings.map((f) => ({ question: f.question, sources: [...new Set(f.results.map(num))], ...(f.unasked ? { unasked: true as const } : {}) }))
  };

  // Honest failure: no grounding → don't write a brief from memory and call it research. "Could not look" and "looked
  // and found nothing" are different answers.
  if (!sources.length) {
    const looked = findings.some((f) => !f.unasked);
    return {
      text: looked
        ? `I searched for **${topic}** and found no pages to work from, so there is no brief: I won't write one from memory and call it research. ` +
          `Try a more specific topic, another spelling, or a link to a page you already have.`
        : `I couldn't retrieve live sources for **${topic}** right now: web search did not answer. ` +
          `Rather than write a brief from memory and present it as researched, I've stopped here. Try again in a few minutes, or paste a link and I'll work from that page.`,
      model: p.model,
      usage: mergeUsage(usageParts),
      notices: [
        looked
          ? { tool: 'deep_research', level: 'warn', message: 'The searches found no pages on this topic.' }
          : { tool: 'deep_research', level: 'error', message: 'The web could not be searched just now, so there is no brief. Try again in a few minutes.' }
      ],
      trace: trace(),
      report
    };
  }

  // 4) SYNTHESIZE — grounded, structured, streamed. Never for a stopped turn.
  throwIfStopped(p.signal);
  const audience = p.audience || 'a busy executive';
  const synthUser =
    `TODAY: ${today}\nTOPIC: ${topic}\nAUDIENCE: ${audience}\nDEPTH: ${p.depth ?? 'standard'}\n\n` +
    // The words of web pages, marked as data like every tool result in a chat: a page may not steer the brief.
    `NUMBERED EVIDENCE — cite these as [n]:\n${spotlightToolOutput('deep_research', evidence)}\n\n` +
    `Write the research brief now. Cite inline as [n] and end with the numbered **Sources** list.`;
  const synth = await runChat({
    ...baseReq,
    model: p.model,
    systemOverride: SYNTH,
    conversationPreferences: p.systemPrompt,
    messages: [...(p.priorMessages || []), { role: 'user', content: synthUser }],
    temperature: 0.4,
    maxTokens: cfg.synthTokens,
    onDelta: p.onDelta
  });
  usageParts.push(synth.usage);
  Object.assign(report, outlineOf(synth.text, sources.length), { finishedAt: new Date().toISOString(), tookMs: Date.now() - startedAt });

  return {
    text: synth.text,
    model: synth.model || p.model,
    // Each source with the words the brief used: from the page when it was read, else from the search result.
    citations: settleCitations(
      sources.map((s): CitedPage => ({ url: s.url, title: s.title, n: s.n, snippet: found.get(s.url)?.snippet, ...(found.get(s.url)?.date ? { publishedAt: found.get(s.url)!.date } : {}), text: readable.get(canonicalUrl(s.url)), readAt })),
      synth.text
    ),
    toolEvents,
    usage: mergeUsage(usageParts),
    trace: trace(),
    report
  };
};

/**
 * Run a deep-research investigation. `result.usage` sums every model call the run made (the
 * planner — even when it failed after spending — and the synthesis). If the run throws after
 * spending (the synthesis failed), the error carries the merged spend (ai/usage.ts spentUsageOf),
 * so the chat turn settles it instead of releasing its hold over real spend.
 */
export const runDeepResearch = async (p: DeepResearchParams): Promise<DeepResearchResult> => {
  const usageParts: ApiUsage[] = [];
  try {
    return await runDeepResearchWith(p, usageParts);
  } catch (err) {
    pushSpent(usageParts, err);
    const spent = mergeUsage(usageParts);
    throw hasUsage(spent) ? withSpentUsage(err, spent) : err;
  }
};
