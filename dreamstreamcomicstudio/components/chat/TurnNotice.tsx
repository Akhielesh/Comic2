import React, { useState } from 'react';
import {
  Ban, CloudOff, Gauge, Hourglass, KeyRound, LogIn, MessageSquareDashed, RefreshCw, ServerCrash, TimerOff, Unplug, WifiOff,
  type LucideIcon
} from 'lucide-react';
import { failureCopy, saysNothingWasSent, type ChatFailureKind, type ChatInterruption, type ChatTurnFailure, type FailureActionId } from '../../services/chatErrors';
import { useOnline } from '../ds/useOnline';
import { Button } from '../ds/Button';
import { Popover, PopoverContent, PopoverTrigger } from '../ds/Popover';
import { UsageDetails } from '../usage/UsageMeter';
import { useUsageAllowance } from '../usage/useUsageAllowance';
import { showsUsageMeter } from '../../services/usageAllowance';
import { cn } from '../../lib/utils';
import { RunLine, RunStrip, type RunStep } from './RunStrip';
import { HAIRLINE, INK, MUTED, OVERLINE, RADIUS_PANEL, RISE_IN, TONE_TEXT, WRAP_TEXT } from './studioDesign';
import type { AnswerNote } from './turnNotes';

// The one card a turn without a finished answer shows: what happened, and the ways forward that fit the cause. Ink on
// paper throughout, because Retry runs the turn again and spends: no colour sits on or beside it.

interface TurnNoticeProps {
  Icon: LucideIcon;
  title: string;
  children?: React.ReactNode;
  /** Buttons, the likeliest first. */
  actions?: React.ReactNode;
}

export const TurnNotice: React.FC<TurnNoticeProps> = ({ Icon, title, children, actions }) => (
  <div role="status" data-turn-notice="" className={cn('w-full px-4 py-3', HAIRLINE, RADIUS_PANEL, 'bg-[var(--ds-surface-soft)]')}>
    <div className="flex items-start gap-2.5">
      <Icon aria-hidden className={cn('mt-1 size-4 shrink-0', MUTED)} />
      <div className="min-w-0 flex-1">
        <p className={cn('text-[length:var(--ds-text-base)] font-semibold leading-6', INK, WRAP_TEXT)}>{title}</p>
        {children ? <p className={cn('text-[length:var(--ds-text-base)] leading-6', MUTED, WRAP_TEXT)}>{children}</p> : null}
      </div>
    </div>
    {actions ? <div className="mt-3 flex flex-wrap gap-2 sm:pl-[26px]">{actions}</div> : null}
  </div>
);

/** An answer that ended somewhere in the middle, with nothing more to say about how far it got. */
const PART_WAY: readonly RunStep[] = ['done'];

/**
 * The end of an answer that is not the whole of it (stopped, out of length or steps). It stands where the reader is when
 * that matters. The rule above it is the run itself, and trails off where the answer did.
 */
export const TurnNote: React.FC<{ children: React.ReactNode; actions?: React.ReactNode; steps?: readonly RunStep[] }> = ({ children, actions, steps = PART_WAY }) => (
  <div data-turn-note="" className={cn('w-full text-[length:var(--ds-text-base)] leading-6', INK)}>
    <RunLine steps={steps} />
    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <span className={WRAP_TEXT}>{children}</span>
      {actions}
    </div>
  </div>
);

/** The first few are read, the rest wait behind a line: a basket of failed lookups must not push the answer away. */
const READ_AT_ONCE = 2;

const KEYS_FIX = /API Configuration/i;

/**
 * What to know before reading an answer: what is missing from it, or not checked, and what would put it right. The frame
 * is open at the top where its name stands, so it reads as a note on the page and not as one more card.
 */
export const ReadFirst: React.FC<{ notes: readonly AnswerNote[]; onOpenKeys?: () => void }> = ({ notes, onOpenKeys }) => {
  const [open, setOpen] = useState(false);
  if (!notes.length) return null;
  const more = notes.length - READ_AT_ONCE;
  const viaKeys = (n: AnswerNote): boolean => Boolean(onOpenKeys && n.fix && KEYS_FIX.test(n.fix));
  const needsKey = notes.some(viaKeys);
  return (
    <fieldset data-read-first="" className={cn('m-0 mb-3 mt-2 w-full min-w-0 px-4 pb-3 pt-1.5', HAIRLINE, RADIUS_PANEL, RISE_IN)}>
      <legend className={cn('-ml-1 px-2', OVERLINE)}>Before you read</legend>
      <ul className="m-0 list-none space-y-1.5 p-0">
        {(open ? notes : notes.slice(0, READ_AT_ONCE)).map((n) => (
          <li key={`${n.message}${n.fix ?? ''}`} className={cn('flex items-start gap-3 text-[length:var(--ds-text-base)] leading-6', INK)}>
            <RunStrip steps={[n.level === 'info' ? 'done' : 'failed']} className={cn('mt-[5px]', n.level === 'info' ? MUTED : TONE_TEXT.warning)} />
            <span className={WRAP_TEXT}>
              {n.message}
              {n.count > 1 ? <span className={cn('ml-1.5 tabular-nums', MUTED)}>×{n.count}</span> : null}
              {n.fix && !viaKeys(n) ? <span className={MUTED}> {n.fix}</span> : null}
            </span>
          </li>
        ))}
      </ul>
      {more > 0 || needsKey ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 pl-[15px]">
          {needsKey ? <Button type="button" variant="outline" size="sm" onClick={onOpenKeys}>Open API settings</Button> : null}
          {more > 0 ? (
            <Button type="button" variant="ghost" size="sm" aria-expanded={open} className={needsKey ? undefined : '-ml-2.5'} onClick={() => setOpen((v) => !v)}>
              {open ? 'Show fewer' : `${more} more`}
            </Button>
          ) : null}
        </div>
      ) : null}
    </fieldset>
  );
};

export const RetryButton: React.FC<{ label?: string; disabled?: boolean; onClick: () => void }> = ({ label = 'Retry', disabled, onClick }) => (
  <Button type="button" variant="outline" size="sm" onClick={onClick} disabled={disabled}>
    <RefreshCw aria-hidden />
    {label}
  </Button>
);

const INTERRUPTED_TITLE: Record<ChatInterruption, string> = {
  'connection-lost': 'Connection lost',
  'no-answer': 'No answer came back'
};
const INTERRUPTED_ICON: Record<ChatInterruption, LucideIcon> = { 'connection-lost': WifiOff, 'no-answer': MessageSquareDashed };

/**
 * A reply that ended without an answer after the server took it (chatStorage.ts ChatTurnInterruption): the connection
 * dropped, or the model wrote nothing. Nothing was re-run behind the person's back; Retry is theirs to press. Under an
 * answer that is still there it is a note with no button of its own: that answer's Retry is right below it.
 */
export const InterruptedNoticeCard: React.FC<{
  kind: ChatInterruption;
  message: string;
  /** Retry runs once with light thinking (a medium/high-thinking turn that wrote nothing). */
  lightRetry?: boolean;
  /** A generation is running: Retry waits for it. */
  busy?: boolean;
  onRetry?: () => void;
}> = ({ kind, message, lightRetry, busy, onRetry }) => (
  <TurnNotice
    Icon={INTERRUPTED_ICON[kind] ?? MessageSquareDashed}
    title={INTERRUPTED_TITLE[kind] ?? 'No answer came back'}
    actions={onRetry ? <RetryButton onClick={onRetry} disabled={busy} /> : undefined}
  >
    {message}
    {lightRetry ? ' Retry runs it once with light thinking.' : ''}
  </TurnNotice>
);

const FAILURE_ICON: Record<ChatFailureKind, LucideIcon> = {
  timeout: TimerOff,
  busy: Hourglass,
  down: ServerCrash,
  'model-unavailable': Unplug,
  'model-cannot': Unplug,
  'needs-key': KeyRound,
  'key-refused': KeyRound,
  'key-limit': KeyRound,
  'usage-used-up': Gauge,
  capacity: Hourglass,
  refused: Ban,
  offline: WifiOff,
  unreachable: CloudOff,
  'signed-out': LogIn,
  server: ServerCrash
};

/** The usage left, opened from the card that says it is used up (the header's meter shows the same). */
const SeeUsage: React.FC = () => {
  const status = useUsageAllowance();
  const [open, setOpen] = useState(false);
  if (!showsUsageMeter(status)) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm"><Gauge aria-hidden /> See usage</Button>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label="Usage left" className="w-auto p-0">
        <UsageDetails status={status} />
      </PopoverContent>
    </Popover>
  );
};

/** Every way forward the platform carries out; Retry is the turn's own. */
export type TurnFailureAction = Exclude<FailureActionId, 'retry' | 'open-usage'>;

interface FailureNoticeProps {
  failure: ChatTurnFailure;
  busy?: boolean;
  onRetry?: () => void;
  onAction?: (action: TurnFailureAction) => void;
  /** Auto is another choice for this chat (it is not already on Auto, and no model is locked in Settings). */
  canUseAuto?: boolean;
  /** The chat's model, when it is no longer the one that failed: Retry then says which it will use. */
  nextModelName?: string;
  /** The answer a regenerate set out from is still above the card. */
  kept?: boolean;
}

const ACTION_LABEL: Record<TurnFailureAction, string> = {
  faster: 'Try a faster model',
  'choose-model': 'Choose a model',
  'use-auto': 'Retry with Auto',
  'open-keys': 'Open API settings'
};

export const FailureNotice: React.FC<FailureNoticeProps> = ({ failure, busy, onRetry, onAction, canUseAuto, nextModelName, kept }) => {
  const online = useOnline();
  const { title, body, actions } = failureCopy(failure);
  const offline = failure.kind === 'offline';
  // A model picked since then makes a plain Retry the way forward, and it says which model it runs on.
  const list: FailureActionId[] = nextModelName && !actions.includes('retry') ? ['retry', ...actions] : [...actions];
  // With no other way forward left (Auto is already on), the turn can still be sent again.
  const usable = list.filter((a) => a !== 'use-auto' || canUseAuto);
  if (!usable.some((a) => a === 'retry' || a === 'use-auto' || a === 'open-usage')) usable.push('retry');
  const buttons = usable.map((action) => {
    if (action === 'retry') {
      return onRetry ? (
        <RetryButton key={action} label={nextModelName ? `Retry with ${nextModelName}` : 'Retry'} disabled={busy || (offline && !online)} onClick={onRetry} />
      ) : null;
    }
    if (action === 'open-usage') return <SeeUsage key={action} />;
    if (!onAction) return null;
    return (
      <Button key={action} type="button" variant="outline" size="sm" disabled={busy && action !== 'open-keys'} onClick={() => onAction(action)}>
        {ACTION_LABEL[action]}
      </Button>
    );
  }).filter(Boolean);
  return (
    <TurnNotice Icon={FAILURE_ICON[failure.kind] ?? ServerCrash} title={offline && online ? 'You were offline' : title} actions={buttons.length ? buttons : undefined}>
      {kept ? `${saysNothingWasSent(failure) ? `${body} ` : ''}Your earlier answer is still here.` : offline && online ? 'You are back online. Your message is saved here.' : body}
    </TurnNotice>
  );
};
