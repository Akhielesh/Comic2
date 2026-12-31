import React, { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Bot, Calendar, ChartColumn, ChevronDown, CloudSun, Code2, FileText, Film, Globe, Image as ImageIcon, LayoutGrid, LineChart,
  Link2, Mail, MapPin, Newspaper, Plane, TriangleAlert, Wrench, type LucideIcon
} from 'lucide-react';
import type { ChatTurn } from '../../services/chatStorage';
import { prettyModelLabel } from '../../services/modelCatalog';
import { getTurnLive, subscribeTurnLive, type TurnLive } from '../../services/chatStreams';
import { attemptWords } from '../../services/chatErrors';
import type { ChatAttempt } from '../../shared/chatStream';
import { sameModel } from '../../shared/modelIdentity';
import { aboutDuration, answeredBy, answerTime, deriveTurnStage, liveStepsOf, receiptStepsOf, switchWords, writerOf, type ReceiptStep, type ToolIcon } from './turnStage';
import { announce } from '../ds/announce';
import { Collapse } from '../ds/Collapse';
import { LiveDot } from '../ds/LiveDot';
import { cn } from '../../lib/utils';
import { CLIP_TEXT, DENSITY, FADE_IN, FOCUS_RING, HAIRLINE, INK, MUTED, OVERLINE, RADIUS_CONTROL, RADIUS_PANEL, TONE_TEXT, WRAP_TEXT } from './studioDesign';

// One line above an answer that says what is happening while it is written and, in the same place, what happened once
// it is done: the model, its tools and the time. Tapping it opens the steps. The sources are counted and listed once,
// under the answer they belong to (SourcesRow.tsx). It replaces the bouncing
// dots, the running clock, the thinking block, the "How it answered" panel and the switched-model note.

const TOOL_ICON: Record<ToolIcon, LucideIcon> = {
  web: Globe, page: FileText, news: Newspaper, weather: CloudSun, market: LineChart, place: MapPin, media: Film, code: Code2,
  chart: ChartColumn, calendar: Calendar, mail: Mail, file: FileText, trip: Plane, board: LayoutGrid, agents: Bot, image: ImageIcon,
  connected: Link2, tool: Wrench
};

const SUMMARY = cn('text-[length:var(--ds-text-sm)] leading-5', MUTED);
const TOGGLE = cn('group/activity -mx-1.5 flex min-h-7 min-w-0 max-w-full items-center gap-2 px-1.5 text-left hover:text-[var(--ds-ink)]', RADIUS_CONTROL, DENSITY.coarse, FOCUS_RING);

const useSeconds = (on: boolean): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(id);
  }, [on]);
  return on ? Math.max(now, Date.now()) : now;
};

const StepRow: React.FC<{ step: ReceiptStep }> = ({ step }) => {
  const Icon = step.state === 'failed' ? TriangleAlert : TOOL_ICON[step.words.icon];
  return (
    <li className="flex items-start gap-2 py-1">
      <Icon aria-hidden className={cn('mt-0.5 size-4 shrink-0', step.state === 'failed' ? TONE_TEXT.warning : MUTED)} />
      <span className={cn('flex-1', WRAP_TEXT)}>
        <span className={cn('font-medium', INK)}>{step.state === 'running' ? step.words.doing : step.words.name}</span>
        {step.tries && step.state !== 'failed' ? <span>, {step.state === 'running' ? 'try' : 'worked on try'} {step.tries}</span> : null}
        {step.query ? <span> {step.query}</span> : null}
        {step.state === 'failed'
          ? <span className={cn('block', TONE_TEXT.warning)}>{`Did not work${step.tries ? ` in ${step.tries} tries` : ''}${step.result ? `: ${step.result}` : ''}`}</span>
          : step.result ? <span className="block">{step.result}</span> : null}
      </span>
      {step.state === 'running' ? <LiveDot className={cn('mt-1.5', INK)} /> : null}
    </li>
  );
};

/** `ended`: this one wrote the words on screen, and what ended them early. */
const AttemptRow: React.FC<{ attempt: ChatAttempt; ended?: string }> = ({ attempt, ended }) => (
  <li className="flex items-baseline justify-between gap-3 py-1">
    <span className={cn('font-medium', INK, CLIP_TEXT)}>{attempt.modelName || prettyModelLabel(attempt.model)}</span>
    <span className="shrink-0 tabular-nums">
      {attempt.ok ? 'answered' : ended ?? attemptWords(attempt.code)}, {answerTime(attempt.ok && attempt.ttftMs ? attempt.ttftMs : attempt.ms)}
      {attempt.ok && attempt.ttftMs ? ' to first words' : ''}
    </span>
  </li>
);

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section>
    <h4 className={cn('mb-1', OVERLINE)}>{title}</h4>
    {children}
  </section>
);

type ActivityTurn = Pick<ChatTurn, 'id' | 'role' | 'startedAt' | 'durationMs' | 'model' | 'requestedModel' | 'reasoning' | 'citations' | 'toolEvents' | 'activity' | 'attempts' | 'stopped'> & Partial<Pick<ChatTurn, 'content' | 'partial'>>;

interface TurnActivityProps {
  turn: ActivityTurn;
  /** This answer is being written now. */
  generating: boolean;
  /** Shown when a wait runs long: stop this run and ask a quicker model. Acts only on a tap. */
  onFaster?: () => void;
}

const nameOf = (id: string | undefined): string => (id ? prettyModelLabel(id) : '');

/** What the finished line says, in order. */
const receiptParts = (turn: ActivityTurn, steps: readonly ReceiptStep[]): string[] => {
  const parts: string[] = [];
  const model = answeredBy(turn);
  const writer = writerOf(turn);
  const lost = turn.attempts?.find((a) => !a.ok && a !== writer);
  if (model) parts.push(model);
  if (lost && model) parts.push(switchWords(lost.modelName || nameOf(lost.model), lost.code));
  else if (model && turn.model && turn.requestedModel && !sameModel(turn.requestedModel, turn.model)) parts.push(`asked for ${nameOf(turn.requestedModel)}`);
  if (steps.length) parts.push(`${steps.length} ${steps.length === 1 ? 'tool' : 'tools'}`);
  if (typeof turn.durationMs === 'number' && turn.durationMs >= 0) parts.push(answerTime(turn.durationMs));
  return parts;
};

const NO_LIVE = (): undefined => undefined;

export const TurnActivity: React.FC<TurnActivityProps> = ({ turn, generating, onFaster }) => {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const read = generating ? () => getTurnLive(turn.id) : NO_LIVE;
  const stored = useSyncExternalStore(subscribeTurnLive, read, read);
  const now = useSeconds(generating);

  const live: TurnLive | null = generating
    ? stored ?? { phase: turn.reasoning ? 'thinking' : 'asking', startedAt: turn.startedAt ?? now, phaseAt: turn.startedAt ?? now, accepted: true }
    : null;
  const stage = live ? deriveTurnStage(live, { reasoning: turn.reasoning, steps: turn.activity }, now) : null;

  // One voice for the whole turn: each new stage once, and the end. Never the ticking seconds.
  const spoken = useRef<string | null>(null);
  const stageKey = stage?.key ?? null;
  // A stopped turn says so on its own a moment after the writing ended (answerRun.ts toStoppedTurn).
  const ending = stageKey ? null : turn.stopped ? 'You stopped this answer' : typeof turn.durationMs === 'number' ? 'Answer ready' : null;
  useEffect(() => {
    if (stage && stageKey && stageKey !== spoken.current) {
      const first = spoken.current === null;
      spoken.current = stageKey;
      if (!first || stageKey !== 'preparing') announce(stage.text);
    } else if (ending && spoken.current !== null) {
      spoken.current = null;
      announce(ending);
    }
    // The words belong to the key: only a new stage speaks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stageKey, ending]);

  const steps = useMemo(
    () => (generating ? liveStepsOf(turn.activity) : turn.toolEvents?.length ? receiptStepsOf(turn.toolEvents) : liveStepsOf(turn.activity)),
    [generating, turn.activity, turn.toolEvents]
  );
  const attempts = generating ? live?.attempts : turn.attempts;
  const writer = generating ? undefined : writerOf(turn);
  const showAttempts = (attempts?.length ?? 0) > 1 || Boolean(attempts?.some((a) => !a.ok && a !== writer));
  const hasDetails = steps.length > 0 || Boolean(turn.reasoning) || showAttempts;

  const parts = generating ? [] : receiptParts(turn, steps);
  if (!generating && !parts.length && !hasDetails) return null;

  const words = stage ? (
    <>
      <LiveDot className={cn('mx-0.5 shrink-0', INK)} />
      <span className={cn('flex min-w-0 items-baseline gap-2')}>
        <span key={stage.key} className={cn(FADE_IN, stage.thought ? 'shrink-0' : WRAP_TEXT)}>{stage.text}</span>
        {stage.thought ? <span className={cn('hidden sm:block', CLIP_TEXT)}>{stage.thought}</span> : null}
      </span>
      {stage.seconds !== null ? <span className="shrink-0 tabular-nums">{stage.seconds} s</span> : null}
    </>
  ) : (
    <span className={cn('tabular-nums', CLIP_TEXT)}>{parts.length ? parts.join(' · ') : 'How it answered'}</span>
  );

  return (
    <div data-turn-activity={generating ? 'live' : 'done'} className={cn('w-full min-w-0', !generating && 'mb-0.5', SUMMARY)}>
      {hasDetails ? (
        <button type="button" className={TOGGLE} aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((v) => !v)}>
          {words}
          <ChevronDown aria-hidden className={cn('size-4 shrink-0 transition-transform duration-[var(--ds-motion-fast)] ease-[var(--ds-ease)] motion-reduce:transition-none', open && 'rotate-180')} />
        </button>
      ) : (
        <div className="flex min-h-7 min-w-0 items-center gap-2">{words}</div>
      )}

      {stage?.slow ? (
        <p className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 pb-1', FADE_IN)}>
          <span>{stage.slow.usualMs ? `Slower than usual. It usually starts in ${aboutDuration(stage.slow.usualMs)}.` : 'Slow to answer.'}</span>
          {onFaster ? (
            <button
              type="button"
              onClick={onFaster}
              aria-disabled={live?.findingFaster || undefined}
              className={cn('font-medium', live?.findingFaster ? 'cursor-default' : cn('underline underline-offset-4', INK), RADIUS_CONTROL, DENSITY.coarse, FOCUS_RING)}
            >
              {live?.findingFaster ? 'Looking for a faster model' : 'Try a faster model'}
            </button>
          ) : null}
        </p>
      ) : null}

      {hasDetails ? (
        <Collapse open={open} id={bodyId}>
          <div className={cn('mb-2 mt-1 space-y-4 bg-[var(--ds-surface-soft)] p-3', HAIRLINE, RADIUS_PANEL)}>
            {steps.length ? (
              <Section title="Steps">
                <ul>{steps.map((step, i) => <StepRow key={i} step={step} />)}</ul>
              </Section>
            ) : null}
            {showAttempts && attempts ? (
              <Section title="Models asked">
                <ul>{attempts.map((a, i) => <AttemptRow key={`${a.model}-${i}`} attempt={a} ended={a === writer ? (turn.stopped ? 'stopped by you' : 'stopped part-way') : undefined} />)}</ul>
              </Section>
            ) : null}
            {turn.reasoning ? (
              <Section title="Thinking">
                <div className={cn('max-h-60 overflow-y-auto whitespace-pre-wrap', WRAP_TEXT)} tabIndex={0} role="group" aria-label="The model's thinking">
                  {turn.reasoning.trim()}
                </div>
              </Section>
            ) : null}
          </div>
        </Collapse>
      ) : null}
    </div>
  );
};

