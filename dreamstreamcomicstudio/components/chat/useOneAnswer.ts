// One streamed answer outside a chat (a recipe's run, the board's quick question), held as a chat turn so it is drawn
// by the same view, with the same live line, cards and ways forward. It lives with the component: leaving ends the run
// on the server too, and so does signing out, so nothing goes on being paid for that nobody will see.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AgentActivityEvent, ChatArtifact, SwarmTraceArtifact } from '../../apiTypes';
import type { ChatTurn, PendingAnswer } from '../../services/chatStorage';
import { beginStreamElsewhere, clearTurnLive, getTurnLive, setTurnLive } from '../../services/chatStreams';
import { classifyChatFailure, INTERRUPTED_COPY, interruptedNoticeOf } from '../../services/chatErrors';
import { prettyModelLabel } from '../../services/modelCatalog';
import { resumeChatTurn, stopChatTurn, TurnNotKeptError, type TurnStreamHandlers } from '../../services/turnStream';
import type { ChatArtifactEvent } from '../../shared/chatStream';
import { applyAgentStep } from './agentActivity';
import { CLEARED, newRun, signVersion, toFailedTurn, toInterruptedTurn, toStoppedTurn, withAnswer, type AnswerPayload } from './answerRun';
import { livePatchOf } from './turnStage';

/** Asks for the answer: `runId` goes into the request, the handlers hear its stream. */
export type AskOnce = (runId: string, handlers: TurnStreamHandlers & { signal: AbortSignal }) => Promise<AnswerPayload>;

export interface OneAnswer {
  turn: ChatTurn | null;
  busy: boolean;
  ask: (how: AskOnce) => Promise<void>;
  stop: () => void;
  /** Look on the server for the answer of a lost connection. Nothing is asked again. */
  pickUp: () => Promise<void>;
}

const nameFor = (id: string | undefined): string | undefined => (id ? prettyModelLabel(id) : undefined);

export const useOneAnswer = (): OneAnswer => {
  const [turn, setTurn] = useState<ChatTurn | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef<AbortController | null>(null);
  const shown = useRef<ChatTurn | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  /** `from`: the turn whose answer is looked for again. What it has stays until that answer is told again. */
  const follow = useCallback(async (run: PendingAnswer, how: AskOnce, from?: ChatTurn) => {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    controller.signal.addEventListener('abort', () => stopChatTurn(run.runId), { once: true });
    const ended = beginStreamElsewhere(controller);
    let draft: ChatTurn = from
      ? { ...from, ...CLEARED, content: from.error ? '' : from.content, error: undefined }
      : { id: run.turnId, role: 'assistant', content: '', createdAt: run.startedAt, startedAt: run.startedAt };
    // Words arrive faster than a screen draws them: one update for each frame.
    let frame: ReturnType<typeof setTimeout> | undefined;
    const draw = () => {
      clearTimeout(frame);
      frame = undefined;
      shown.current = draft;
      setTurn(draft);
    };
    const change = (next: Partial<ChatTurn>) => {
      draft = { ...draft, ...next };
      frame ??= setTimeout(draw, 40);
    };
    const live = (patch: Parameters<typeof setTurnLive>[1]) => setTurnLive(run.turnId, patch);
    let connected = from?.connectorData === true;
    const cards = new Map<string, ChatArtifactEvent>();
    draw();
    setBusy(true);
    live({ phase: 'preparing', startedAt: run.startedAt, phaseAt: run.startedAt });
    try {
      const answer = await how(run.runId, {
        signal: controller.signal,
        onMeta: (meta) => {
          connected ||= meta.connectorPrivacy === true;
          live({ accepted: true, phase: 'asking', model: meta.model, modelName: nameFor(meta.model) });
        },
        onStatus: (e) => live(livePatchOf(e, nameFor)),
        onAttempt: (attempt) => live({ attempts: [...(getTurnLive(run.turnId)?.attempts ?? []), attempt] }),
        onLink: (link) => live({ link: link === 'live' ? undefined : link }),
        onDelta: (words) => change({ content: draft.content + words }),
        onReasoning: (words) => change({ reasoning: (draft.reasoning ?? '') + words }),
        onReset: () => change({ content: '', reasoning: undefined }),
        onAgentStep: (event: AgentActivityEvent) =>
          change({ activity: applyAgentStep(draft.activity ? { steps: draft.activity, done: false } : undefined, event).steps }),
        onTrace: (trace: SwarmTraceArtifact) =>
          change({ artifacts: [{ type: 'swarm_trace', data: trace }, ...(draft.artifacts ?? []).filter((a) => a.type !== 'swarm_trace')] }),
        onArtifact: (event) => {
          cards.set(event.key, event);
          const ready = Array.from(cards.values()).sort((a, b) => a.round - b.round || a.index - b.index).map((e) => e.artifact as ChatArtifact);
          change({ artifacts: [...(draft.artifacts ?? []).filter((a) => a.type === 'swarm_trace'), ...ready] });
        },
        onAnswerDone: () => live({ answerDone: true }),
        onResumed: () => {
          cards.clear();
          live({ attempts: [], answerDone: false });
          change({ content: '', reasoning: undefined, activity: undefined, artifacts: undefined });
        }
      });
      draft = signVersion(withAnswer(draft, answer, Date.now() - run.startedAt), run.runId, 0);
    } catch (err) {
      const model = getTurnLive(run.turnId)?.model;
      const cut = err instanceof TurnNotKeptError
        ? { kind: 'connection-lost' as const, message: INTERRUPTED_COPY['connection-lost'], canPickUp: undefined }
        : interruptedNoticeOf(err);
      if (controller.signal.aborted) draft = toStoppedTurn(draft, connected);
      else if (cut) draft = toInterruptedTurn(draft, { ...cut, runId: cut.canPickUp ? run.runId : undefined }, connected);
      else {
        const online = typeof navigator === 'undefined' ? undefined : navigator.onLine;
        draft = toFailedTurn(draft, classifyChatFailure(err, { online, model, modelName: nameFor(model) }), connected);
      }
    } finally {
      ended();
      clearTurnLive(run.turnId);
      if (running.current === controller) running.current = null;
      draw();
      setBusy(false);
    }
  }, []);

  const ask = useCallback((how: AskOnce) => follow(newRun(), how), [follow]);
  const stop = useCallback(() => running.current?.abort(), []);
  const pickUp = useCallback(async () => {
    const last = shown.current;
    const runId = last?.interrupted?.runId;
    if (!last || !runId) return;
    await follow({ turnId: last.id, runId, startedAt: last.startedAt ?? last.createdAt }, (id, handlers) => resumeChatTurn(id, handlers), last);
  }, [follow]);

  return { turn, busy, ask, stop, pickUp };
};
