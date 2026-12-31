// Recipe library API — CRUD over a user's saved recipes, a read-only view of the
// built-ins, validation, a streaming run endpoint, and the self-improvement "distill"
// endpoint. Mounted under requireAuth (`/api/recipes`).
//
// Provider/model resolution and billing reuse prepareChat + the usage enforcer from
// the chat route, so a recipe run is metered and gated exactly like a normal chat.

import { Router } from 'express';
import {
  catalogHoldFloorUsd,
  CHAT_HOLD_OUTPUT_TOKENS,
  chatHoldTokens,
  chatPricedModels,
  connectorContentEntered,
  connectorSwarmHoldUsd,
  conversationMayCarryConnectorData,
  preparedInputTokens,
  prepareChat,
  promptWithNote,
  runChatTurn,
  endEventStream,
  openEventStream,
  openLiveStream,
  settleSpentOrRelease,
  startHeartbeat,
  stopOnClose,
  turnBudgetFor,
  withMoveNotices
} from './chat.js';
import { wantsStreamV2 } from '../ai/chatTurnReport.js';
import { safeClientMessage } from '../ai/providers/errors.js';
import { isTurnStopped, throwIfStopped } from '../ai/abort.js';
import { logger } from '../lib/logger.js';
import { TEXT_FALLBACK } from '../ai/autoRouter.js';
import { TEXT_REQUEST_TIMEOUT_MS } from '../config.js';
import { BUILTIN_RECIPES, CHAT_TURN_RECIPES, getBuiltinRecipe } from '../ai/recipes/library.js';
import { sanitizeRecipe, resolveRecipe } from '../ai/recipes/validate.js';
import { runRecipe } from '../ai/recipes/runRecipe.js';
import { distillRecipe } from '../ai/recipes/learning.js';
import { resolveTools } from '../ai/tools/registry.js';
import { listRecipes, getRecipe, saveRecipe, deleteRecipe } from '../services/recipes.js';
import {
  CONNECTED_DATA_FREE_MODEL_CODE,
  connectedDataFreeModelMessage,
  isFreeModelId,
  messagesCarryConnectorData
} from '../ai/privacy/connectorData.js';
import { connectorEgressProbe, runWithConnectorPrivacy } from '../ai/privacy/scope.js';
import { recordConnectorReply } from '../ai/privacy/replyProvenance.js';
import { readerNotices } from '../ai/capability/readerNotice.js';
import {
  attachBillingToPayload,
  formatLimitErrorResponse,
  hasByokForProvider,
  reserveForOperation,
  settleReservedOperation
} from '../services/usageEnforcer.js';

export const recipesRouter = Router();

const builtinSummaries = BUILTIN_RECIPES.map((r) => ({ ...r, builtin: true as const }));

// GET /api/recipes — built-ins + the user's saved recipes. `customFailed`: those could not be read, which is not "none".
recipesRouter.get('/', async (req, res, next) => {
  try {
    const custom = await listRecipes(req.user!.id).catch((err) => {
      logger.warn('recipes_unreachable', { message: (err as Error)?.message });
      return null;
    });
    res.json({ builtins: builtinSummaries, custom: custom ?? [], ...(custom ? {} : { customFailed: true }) });
  } catch (err) {
    next(err);
  }
});

// GET /api/recipes/:slug — a single recipe (built-in or the user's own).
recipesRouter.get('/:slug', async (req, res, next) => {
  try {
    const slug = req.params.slug;
    const builtin = getBuiltinRecipe(slug);
    if (builtin) return res.json({ recipe: { ...builtin, builtin: true } });
    const mine = await getRecipe(req.user!.id, slug);
    if (!mine) return res.status(404).json({ error: { message: 'Recipe not found.' } });
    res.json({ recipe: mine });
  } catch (err) {
    next(err);
  }
});

// POST /api/recipes — create or update a recipe (sanitized server-side).
recipesRouter.post('/', async (req, res, next) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const saved = await saveRecipe(req.user!.id, body.recipe ?? body, { isPublic: body.isPublic === true });
    if (!saved) {
      return res
        .status(400)
        .json({ error: { message: 'A recipe needs a title and at least instructions or a prompt.', code: 'RECIPE_INVALID' } });
    }
    res.json({ recipe: saved });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/recipes/:slug
recipesRouter.delete('/:slug', async (req, res, next) => {
  try {
    const ok = await deleteRecipe(req.user!.id, req.params.slug);
    if (!ok) return res.status(404).json({ error: { message: 'Recipe not found.' } });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/recipes/validate — sanitize + (optionally) check that supplied values
// satisfy the required params, without running anything.
recipesRouter.post('/validate', (req, res) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const recipe = sanitizeRecipe(body.recipe ?? body);
  if (!recipe) {
    return res.json({ valid: false, errors: ['A recipe needs a title and at least instructions or a prompt.'] });
  }
  const { missing } = resolveRecipe(recipe, (body.values as Record<string, unknown>) || {});
  res.json({ valid: true, recipe, missing });
});

const resolveTargetRecipe = async (req: any) => {
  const body = (req.body || {}) as Record<string, unknown>;
  if (typeof body.recipeId === 'string' && body.recipeId) {
    return getBuiltinRecipe(body.recipeId) || (await getRecipe(req.user!.id, body.recipeId));
  }
  return sanitizeRecipe(body.recipe);
};

/**
 * `req` as prepareChat should see it when a recipe pins its own model: the pin becomes the
 * requested model (body.model). Everything else (headers, user, keys, path) reads through to the
 * real request; prepareChat writes nothing back.
 */
const withPinnedModel = (req: any, model: string): any => {
  const view = Object.create(req);
  view.body = { ...(req.body || {}), model };
  return view;
};

/** `req` as a chat turn whose newest message is `content`; what was said before it stays (runRecipe reads it the same way). */
const asChatMessage = (req: any, content: string): any => {
  const { recipeId: _id, recipe: _recipe, values: _values, ...body } = (req.body || {}) as Record<string, unknown>;
  const before = Array.isArray(body.messages) ? body.messages.slice(0, -1) : [];
  const view = Object.create(req);
  view.body = { ...body, messages: [...before, { role: 'user', content }] };
  return view;
};

/** The answer size a recipe hold assumes (runRecipe's single-agent maxTokens). */
const RECIPE_HOLD_OUTPUT_TOKENS = 3_072;

// POST /api/recipes/run — run a recipe and stream the answer (SSE), exactly like the
// swarm route. Body: { recipeId | recipe, values, model?, source?, messages?, ... }.
recipesRouter.post('/run', async (req, res, next) => {
  // Stop, delete, reload or a closed tab ends the run (routes/chat.ts stopOnClose). Made before any
  // await, so a stop while the run is prepared and reserved is seen too: the run then starts
  // nothing and its hold is released.
  const stop = stopOnClose(res, req, { resumable: true });
  // Version 2 (shared/chatStream.ts) opens the stream now; a refusal then arrives as `refused`.
  const live = wantsStreamV2(req) ? openLiveStream(req, res, stop) : undefined;
  const refuse = (status: number, body: unknown) => (live ? live.refuse({ status, body }) : res.status(status).json(body));
  let recipe: NonNullable<Awaited<ReturnType<typeof resolveTargetRecipe>>>;
  let values: Record<string, unknown>;
  let p: Extract<Awaited<ReturnType<typeof prepareChat>>, { prepared: unknown }>['prepared'];
  let reserve: Awaited<ReturnType<typeof reserveForOperation>> | null;
  try {
    // The recipe first (S11): a recipe that pins a model (settings.model) makes that pin the
    // REQUESTED model, so prepareChat applies exactly what a model picked in chat gets — the
    // chat-capability check, the plan policy and the [pin, paid net] chain — and the hold below
    // prices it. runRecipe then runs p.model and nothing else: never a model the route did not
    // resolve, check and price.
    const target = await resolveTargetRecipe(req);
    if (!target) {
      return refuse(400, { error: { message: 'Provide a valid recipeId or recipe.', code: 'RECIPE_NOT_FOUND' } });
    }
    recipe = target;

    // A built-in that is really a message (the trip planner) runs as one, on whatever answers this chat.
    if (recipe.id && CHAT_TURN_RECIPES.has(recipe.id) && recipe === getBuiltinRecipe(recipe.id)) {
      const { resolved, missing } = resolveRecipe(recipe, ((req.body || {}).values as Record<string, unknown>) || {});
      if (!resolved) return refuse(422, { error: { message: `Missing required parameters: ${missing.join(', ')}`, code: 'RECIPE_MISSING_PARAMS', missing } });
      return void (await runChatTurn(asChatMessage(req, resolved.prompt), res, stop, next, live));
    }

    const pinned = typeof recipe.settings?.model === 'string' ? recipe.settings.model.trim() : '';

    const prep = await prepareChat(pinned ? withPinnedModel(req, pinned) : req, { openrouterOnly: true });
    if ('error' in prep) return refuse(prep.error.status, prep.error.body);
    p = prep.prepared;

    if (p.resolved.provider !== 'openrouter') {
      return refuse(400, {
        error: { message: 'Recipes run on OpenRouter (agents + tools need function calling).', code: 'RECIPE_REQUIRES_OPENROUTER' }
      });
    }

    values = ((req.body || {}).values as Record<string, unknown>) || {};

    // Fail fast on missing required params so the client can prompt for them.
    const probe = resolveRecipe(recipe, values);
    if (probe.missing.length) {
      return refuse(422, { error: { message: `Missing required parameters: ${probe.missing.join(', ')}`, code: 'RECIPE_MISSING_PARAMS', missing: probe.missing } });
    }

    // Sized from what the run sends (history + the recipe's own text and tools, over the rounds a chat's hold covers)
    // and floored at the live catalog price of every model it may be billed for (S9). A team or a research run has its
    // own engine, which takes none of these tools.
    const recipeChars = (recipe.instructions?.length || 0) + (recipe.prompt?.length || 0) + JSON.stringify(values).length;
    const ownTools = recipe.swarm ? [] : resolveTools(recipe.tools);
    const inputTokens = preparedInputTokens({ ...p, tools: ownTools }, recipeChars);
    const hold = chatHoldTokens({ tools: ownTools }, inputTokens);
    hold.outputTokens += RECIPE_HOLD_OUTPUT_TOKENS - CHAT_HOLD_OUTPUT_TOKENS;
    const priced = chatPricedModels(p);
    const baseFloorUsd = await catalogHoldFloorUsd([p.model, ...(priced || [])], hold.inputTokens, hold.outputTokens);
    // A swarm recipe of a connector run puts its planner and agents on a paid model (the swarm's
    // privacy rule, ai/agents/orchestrator.ts), so its hold adds them, as /api/chat/swarm does.
    const swarmUsd = recipe.swarm ? await connectorSwarmHoldUsd(p, inputTokens) : undefined;
    const floorUsd = swarmUsd ? Number(((baseFloorUsd || 0) + swarmUsd).toFixed(6)) : baseFloorUsd;
    reserve = req.user?.id
      ? await reserveForOperation({
          req,
          operation: 'chat.completion',
          fallbackModel: p.model,
          // Price the hold at every model the run may be billed for (a `:free` primary keeps the
          // paid TEXT_FALLBACK retry): an exhausted governed user must never pass at $0.
          pricedModels: chatPricedModels(p),
          inputTokens: hold.inputTokens,
          outputTokens: hold.outputTokens,
          ...(floorUsd ? { estimateFloorUsd: floorUsd } : {}),
          provider: p.resolved.provider,
          stage: 'chat',
          metadata: { route: req.path, model: p.model, recipe: recipe.id, ...(swarmUsd ? { connectorSwarmHoldUsd: swarmUsd } : {}) }
        })
      : null;
    if (reserve && 'details' in reserve) {
      return refuse(402, { error: formatLimitErrorResponse(reserve.details) });
    }
  } catch (err) {
    // Nothing spent yet. Express 4 doesn't catch an async throw — answer instead of hanging.
    return live ? live.refuseError(err) : next(err);
  }

  // The chat routes' SSE writer: a stopped run starts no further model call or tool, settles what it
  // spent, and nothing more is written to the socket.
  const send = live?.send ?? openEventStream(res, stop);
  const report = live?.report;
  report?.reserved();
  // `connectorPrivacy`: the run may carry connected content; the client keeps it for a run the user
  // stops before `final`, so the stopped reply still goes back marked.
  send('meta', {
    model: p.model,
    recipe: { id: recipe.id, title: recipe.title },
    source: p.resolved.provider,
    connectorPrivacy: Boolean(p.connectorPrivacy?.connectorData)
  });
  // A research recipe can work for a minute before its first word; a silent stream is cut on the way.
  const heartbeat = live?.heartbeat ?? startHeartbeat(res);

  // Once the settle has started, the catch never releases (a release after a successful settle
  // would erase the run's real spend — see routes/chat.ts POST /).
  let settleStarted = false;
  try {
    // Stopped while it was prepared or reserved: nothing runs, the catch releases the hold.
    throwIfStopped(stop);
    // Connected-account privacy (ai/privacy): prepareChat's decision covers the whole run (every
    // model call denies data collection; no free model takes it), even when the request carried no
    // clientContext for runRecipe to read it from. The probe learns whether connector content was
    // actually sent, which decides the provenance mark below.
    const egress = connectorEgressProbe();
    const result = await runWithConnectorPrivacy(Boolean(p.connectorPrivacy?.connectorData), () => runRecipe({
      recipe,
      values,
      provider: p.resolved.provider,
      apiKey: p.resolved.apiKey,
      model: p.model,
      priorMessages: p.messages.slice(0, -1),
      systemPrompt: promptWithNote(p),
      clientContext: p.clientContext,
      // Free-only (X-Free-Only) means no paid retry anywhere in the run (UB-2 class); the hold
      // above still prices the paid net, so it never under-reserves what can run.
      fallbackModel: p.noPaidRetry ? undefined : TEXT_FALLBACK,
      ...(p.noPaidRetry ? { noPaidRetry: true } : {}),
      budget: turnBudgetFor(reserve && reserve.allowed ? reserve : null, p),
      timeoutMs: TEXT_REQUEST_TIMEOUT_MS,
      signal: stop,
      onDelta: (d) => {
        if (d.content) {
          report?.words();
          send('delta', { content: d.content });
        } else if (d.reasoning) send('reasoning', { reasoning: d.reasoning });
      },
      onProgress: (trace) => send('trace', trace),
      ...(report
        ? {
            live: {
              onStatus: report.status,
              onAttempt: report.attempt,
              onArtifact: report.artifact,
              onReset: () => send('reset', {}),
              onToolEvent: (e) => send('agent_step', e),
              failWhenEmpty: true
            }
          }
        : {})
    }), egress);

    report?.answerDone({ model: result.model, finishReason: result.finishReason });
    settleStarted = true;
    const settled =
      reserve && reserve.allowed
        ? await settleReservedOperation({
            req,
            operation: 'chat.completion',
            provider: p.resolved.provider,
            model: result.model,
            seed: { provider: p.resolved.provider, model: result.model, operation: 'chat.completion', stage: 'chat', byok: reserve.reservation.byokBypass },
            usage: result.usage,
            metadata: { route: req.path, recipe: recipe.id, ...(stop.aborted ? { stopped: true } : {}) }
          }).catch((err) => {
            // The run is written and billed at the provider: a billing write that failed is ours to fix, not a failed
            // run. The hold keeps counting for its window.
            logger.error('chat_settle_failed', { route: req.path, recipe: recipe.id, message: (err as Error)?.message });
            return null;
          })
        : null;
    // A stopped run settled what it spent (runRecipe returns that usage); nobody is listening.
    if (stop.aborted) {
      logger.info('chat_turn_stopped', { route: req.path, recipe: recipe.id });
      return endEventStream(res, stop);
    }

    const payload: Record<string, unknown> = {
      text: result.text,
      model: result.model,
      source: p.resolved.provider,
      reasoning: result.reasoning,
      citations: result.citations,
      toolEvents: result.toolEvents,
      images: result.images,
      artifacts: result.artifacts,
      notices: readerNotices(withMoveNotices(p, result, result.notices)),
      structured: result.structured,
      activities: result.activities,
      usage: result.usage,
      ...(report ? report.receipt(result) : {})
    };
    // The chat route's rule (connectorContentEntered): a reply connected content actually entered
    // (sent to a model, a connector tool ran, or the history carried it) says so, and is recorded
    // in the provenance store so a later free turn whose history carries it is refused.
    if (connectorContentEntered(p, result, egress)) {
      payload.connectorData = true;
      void recordConnectorReply(p.userId, result.text);
    }
    const finalPayload =
      reserve && reserve.allowed ? attachBillingToPayload(payload, reserve.reservation, settled) : payload;
    send('final', finalPayload);
    endEventStream(res, stop);
  } catch (error) {
    const stopped = stop.aborted || isTurnStopped(error);
    if (reserve && reserve.allowed && !settleStarted) {
      // A stopped run settles what it had spent (the error carries it) and releases the rest.
      await settleSpentOrRelease({
        req,
        error,
        operation: 'chat.completion',
        provider: p.resolved.provider,
        model: p.model,
        byok: reserve.reservation.byokBypass,
        reason: stopped ? 'recipe_stopped' : 'recipe_run_failed',
        metadata: { route: req.path, recipe: recipe.id, ...(stopped ? { stopped: true } : {}) }
      }).catch(() => undefined);
    } else if (reserve && reserve.allowed) {
      logger.error('recipe_after_settle_failed', { route: req.path, message: (error as Error)?.message });
    }
    if (stopped) logger.info('chat_turn_stopped', { route: req.path, recipe: recipe.id });
    else if (report) {
      send('error', report.failure(error, {
        model: p.model,
        provider: p.resolved.provider,
        byok: hasByokForProvider(req, p.resolved.provider),
        pinned: Boolean(p.requestedModel),
        connected: Boolean(p.connectorPrivacy?.connectorData)
      }));
    } else send('error', { message: safeClientMessage(error, 'The recipe failed. Please try again.') });
    endEventStream(res, stop);
  } finally {
    clearInterval(heartbeat);
  }
});

// POST /api/recipes/distill — reflect on a completed run and distill a score +
// learnings + an optional reusable recipe. Body: { goal, transcript, messages?, ... }.
recipesRouter.post('/distill', async (req, res, next) => {
  let p: Extract<Awaited<ReturnType<typeof prepareChat>>, { prepared: unknown }>['prepared'];
  let goal: string;
  let transcript: string;
  let transcriptConnectorData = false;
  let reserve: Awaited<ReturnType<typeof reserveForOperation>> | null;
  try {
    const prep = await prepareChat(req, { openrouterOnly: true });
    if ('error' in prep) return res.status(prep.error.status).json(prep.error.body);
    p = prep.prepared;
    if (p.resolved.provider !== 'openrouter') {
      return res.status(400).json({ error: { message: 'Distillation runs on OpenRouter.', code: 'RECIPE_REQUIRES_OPENROUTER' } });
    }

    const body = (req.body || {}) as Record<string, unknown>;
    goal = typeof body.goal === 'string' ? body.goal : '';
    transcript = typeof body.transcript === 'string' ? body.transcript : '';
    if (!goal || !transcript) {
      return res.status(400).json({ error: { message: 'distill needs a goal and a transcript.', code: 'DISTILL_INVALID' } });
    }

    // Connected-account privacy: the transcript is sent to the model, so connected content in it
    // (a connector tool's output, the connector context block) makes the reflection a connector
    // call. A free reflection never receives it: refused before anything is reserved or sent.
    // "Free" is prepareChat's own decision (Free only with a pinned paid model is a paid turn).
    transcriptConnectorData = messagesCarryConnectorData([{ role: 'user', content: transcript }]);
    const freeDistill = p.connectorPrivacy ? p.connectorPrivacy.freeTurn : Boolean(p.noPaidRetry) || isFreeModelId(p.model);
    // A transcript of a connected chat as the user saw it is plain text: none of the markers above
    // appear in it. So a FREE reflection for a signed-in user who has (or may have) connected
    // accounts, or whose replies the provenance store marked, is refused as well (the same rule the
    // chat helpers use, conversationMayCarryConnectorData; a failed lookup counts).
    const transcriptMayCarry =
      transcriptConnectorData || (freeDistill && Boolean(req.user?.id) && (await conversationMayCarryConnectorData(req.user?.id, [])));
    if (transcriptMayCarry && freeDistill) {
      const freeOnly = p.connectorPrivacy ? p.connectorPrivacy.freeOnly : p.noPaidRetry === true;
      return res.status(409).json({ error: { message: connectedDataFreeModelMessage(freeOnly), code: CONNECTED_DATA_FREE_MODEL_CODE } });
    }

    // Sized from what the reflection sends (the goal + the transcript, which distillRecipe caps
    // at 12,000 characters) and floored at the live catalog price (S9).
    const inputTokens = preparedInputTokens({ ...p, tools: [] }, goal.length + Math.min(transcript.length, 12_000));
    const priced = chatPricedModels(p);
    const floorUsd = await catalogHoldFloorUsd([p.model, ...(priced || [])], inputTokens, RECIPE_HOLD_OUTPUT_TOKENS);
    reserve = req.user?.id
      ? await reserveForOperation({
          req,
          operation: 'chat.completion',
          fallbackModel: p.model,
          pricedModels: chatPricedModels(p),
          inputTokens,
          outputTokens: RECIPE_HOLD_OUTPUT_TOKENS,
          ...(floorUsd ? { estimateFloorUsd: floorUsd } : {}),
          provider: p.resolved.provider,
          stage: 'chat',
          metadata: { route: req.path, model: p.model, distill: true }
        })
      : null;
    if (reserve && 'details' in reserve) {
      return res.status(402).json({ error: formatLimitErrorResponse(reserve.details) });
    }
  } catch (err) {
    return next(err);
  }

  let settleStarted = false;
  try {
    // Every model call of the reflection denies data collection (no free model) when the request or
    // the transcript carries connected content.
    const result = await runWithConnectorPrivacy(Boolean(p.connectorPrivacy?.connectorData) || transcriptConnectorData, () =>
      distillRecipe({
        goal,
        transcript,
        provider: p.resolved.provider,
        apiKey: p.resolved.apiKey,
        model: p.model,
        clientContext: p.clientContext,
        fallbackModel: p.noPaidRetry ? undefined : TEXT_FALLBACK,
        ...(p.noPaidRetry ? { noPaidRetry: true } : {}),
        timeoutMs: TEXT_REQUEST_TIMEOUT_MS
      })
    );

    if (reserve && reserve.allowed) {
      settleStarted = true;
      await settleReservedOperation({
        req,
        operation: 'chat.completion',
        provider: p.resolved.provider,
        model: p.model,
        seed: { provider: p.resolved.provider, model: p.model, operation: 'chat.completion', stage: 'chat', byok: reserve.reservation.byokBypass },
        usage: result.usage,
        metadata: { route: req.path, distill: true }
      });
    }

    res.json({
      score: result.score,
      justification: result.justification,
      learnings: result.learnings,
      proposedRecipe: result.proposedRecipe
    });
  } catch (error) {
    if (reserve && reserve.allowed && !settleStarted) {
      await settleSpentOrRelease({
        req,
        error,
        operation: 'chat.completion',
        provider: p.resolved.provider,
        model: p.model,
        byok: reserve.reservation.byokBypass,
        reason: 'distill_failed',
        metadata: { route: req.path, distill: true }
      }).catch(() => undefined);
    } else if (reserve && reserve.allowed) {
      logger.error('recipe_after_settle_failed', { route: req.path, message: (error as Error)?.message });
    }
    res.status(500).json({ error: { message: safeClientMessage(error, 'Distillation failed. Please try again.') } });
  }
});
