import React, { useEffect, useState } from 'react';
import {
  Ban, CloudOff, Gauge, Hourglass, KeyRound, LogIn, MessageSquareDashed, RefreshCw, ScrollText, ServerCrash, TimerOff, Unplug, WifiOff,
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
import { HAIRLINE, INK, MUTED, RADIUS_PANEL, WRAP_TEXT } from './studioDesign';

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

/** A quiet line for an answer that ended early but is still there (stopped, out of length). */
export const TurnNote: React.FC<{ children: React.ReactNode; actions?: React.ReactNode }> = ({ children, actions }) => (
  <div data-turn-note="" className={cn('flex w-full flex-wrap items-center gap-x-3 gap-y-2 text-[length:var(--ds-text-sm)] leading-5', MUTED)}>
    <span className={WRAP_TEXT}>{children}</span>
    {actions}
  </div>
);

export const RetryButton: React.FC<{ label?: string; disabled?: boolean; onClick: () => void }> = ({ label = 'Retry', disabled, onClick }) => (
  <Button type="button" variant="outline" size="sm" onClick={onClick} disabled={disabled}>
    <RefreshCw aria-hidden />
    {label}
  </Button>
);

/** Asks for the rest of an answer that is not whole. */
export const ContinueButton: React.FC<{ disabled?: boolean; onClick: () => void }> = ({ disabled, onClick }) => (
  <Button type="button" variant="outline" size="sm" onClick={onClick} disabled={disabled}>Continue</Button>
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
  /** The server may still have the answer, so looking again comes before asking again. */
  canPickUp?: boolean;
  /** A generation is running: Retry waits for it. */
  busy?: boolean;
  onRetry?: () => void;
  onAction?: (action: TurnFailureAction) => void;
  canUseAuto?: boolean;
  /** The ways forward this place can carry out; all of them when it is not said. */
  can?: ReadonlySet<TurnFailureAction>;
  /** What arrived is above: ask for the rest of it. */
  onContinue?: () => void;
  /** An answer is still above the note, with its own Retry. */
  underAnswer?: boolean;
}> = ({ kind, message, lightRetry, canPickUp, busy, onRetry, onAction, canUseAuto, can, onContinue, underAnswer }) => {
  const pickUp = Boolean(canPickUp && onAction);
  const others = (onAction && kind === 'no-answer' && !underAnswer ? [...(canUseAuto ? ['use-auto' as const] : []), 'choose-model' as const] : [])
    .filter((action) => !can || can.has(action));
  return (
    <TurnNotice
      Icon={INTERRUPTED_ICON[kind] ?? MessageSquareDashed}
      title={INTERRUPTED_TITLE[kind] ?? 'No answer came back'}
      actions={onRetry || onContinue || pickUp || others.length ? (
        <>
          {pickUp && onAction ? <ActionButton action="pick-up" busy={busy} onAction={onAction} /> : null}
          {onContinue ? <ContinueButton onClick={onContinue} disabled={busy} /> : null}
          {onRetry ? <RetryButton onClick={onRetry} disabled={busy} /> : null}
          {onAction ? others.map((action) => <ActionButton key={action} action={action} busy={busy} onAction={onAction} />) : null}
        </>
      ) : undefined}
    >
      {message}
      {pickUp ? ' It may still be ready for you.' : ''}
      {lightRetry ? ' Retry runs it once with light thinking.' : ''}
    </TurnNotice>
  );
};

const FAILURE_ICON: Record<ChatFailureKind, LucideIcon> = {
  timeout: TimerOff,
  busy: Hourglass,
  'too-fast': Hourglass,
  down: ServerCrash,
  'model-unavailable': Unplug,
  'model-cannot': Unplug,
  'too-long': ScrollText,
  'needs-key': KeyRound,
  'key-refused': KeyRound,
  'service-refused': ServerCrash,
  'key-limit': KeyRound,
  'usage-used-up': Gauge,
  capacity: Hourglass,
  refused: Ban,
  offline: WifiOff,
  starting: Hourglass,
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
  /** Part of the answer is above the card: go on from it. */
  onContinue?: () => void;
  /** The ways forward this place can carry out; all of them when it is not said. */
  can?: ReadonlySet<TurnFailureAction>;
}

const ACTION_LABEL: Record<TurnFailureAction, string> = {
  faster: 'Try a faster model',
  'choose-model': 'Choose a model',
  'use-auto': 'Retry with Auto',
  'open-keys': 'Open API settings',
  'new-chat': 'New chat',
  'sign-in': 'Sign in',
  'when-online': 'Send when I am back online',
  'cancel-wait': 'Do not send',
  'pick-up': 'Get the answer',
  'allow-paid': 'Allow a paid model for this message'
};

/** The ways forward that ask no model: they work while another answer is being written. */
const NEVER_BUSY = new Set<TurnFailureAction>(['open-keys', 'new-chat', 'sign-in', 'when-online', 'cancel-wait']);

const ActionButton: React.FC<{ action: TurnFailureAction; busy?: boolean; onAction: (action: TurnFailureAction) => void }> = ({ action, busy, onAction }) => (
  <Button type="button" variant="outline" size="sm" disabled={busy && !NEVER_BUSY.has(action)} onClick={() => onAction(action)}>
    {ACTION_LABEL[action]}
  </Button>
);

/** Whole seconds until `at`, counted down while the card is on screen; 0 once it has passed. */
const useSecondsUntil = (at: number | undefined): number => {
  const left = () => (at ? Math.max(0, Math.ceil((at - Date.now()) / 1000)) : 0);
  const [seconds, setSeconds] = useState(left);
  useEffect(() => {
    setSeconds(left());
    if (!left()) return undefined;
    const timer = setInterval(() => {
      const now = left();
      setSeconds(now);
      if (!now) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at]);
  return seconds;
};

export const FailureNotice: React.FC<FailureNoticeProps> = ({ failure, busy, onRetry, onAction, canUseAuto, nextModelName, kept, onContinue, can }) => {
  const online = useOnline();
  const wait = useSecondsUntil(failure.kind === 'too-fast' ? failure.retryAt : undefined);
  const { title, body, actions } = failureCopy(
    failure.kind === 'too-fast' && failure.retryAt ? { ...failure, retryAfterSec: wait || undefined } : failure
  );
  const offline = failure.kind === 'offline' && !failure.waiting;
  // A model picked since then makes a plain Retry the way forward, and it says which model it runs on.
  const list: FailureActionId[] = nextModelName && !actions.includes('retry') ? ['retry', ...actions] : [...actions];
  // With no other way forward left (Auto is already on), the turn can still be sent again.
  const usable = list.filter((a) => (a !== 'use-auto' || canUseAuto) && (a !== 'when-online' || !online) && (!can || a === 'retry' || a === 'open-usage' || can.has(a)));
  if (!usable.some((a) => a === 'retry' || a === 'use-auto' || a === 'open-usage' || a === 'cancel-wait' || a === 'allow-paid')) usable.push('retry');
  const buttons = usable.map((action) => {
    if (action === 'retry') {
      return onRetry ? (
        <RetryButton key={action} label={nextModelName ? `Retry with ${nextModelName}` : 'Retry'} disabled={busy || wait > 0 || (offline && !online)} onClick={onRetry} />
      ) : null;
    }
    if (action === 'open-usage') return <SeeUsage key={action} />;
    if (!onAction) return null;
    return <ActionButton key={action} action={action} busy={busy} onAction={onAction} />;
  }).filter(Boolean);
  // Going on keeps what is there; it comes first wherever sending again would work.
  if (onContinue && usable.includes('retry') && !(offline && !online)) buttons.unshift(<ContinueButton key="continue" onClick={onContinue} disabled={busy || wait > 0} />);
  return (
    <TurnNotice Icon={FAILURE_ICON[failure.kind] ?? ServerCrash} title={offline && online ? 'You were offline' : title} actions={buttons.length ? buttons : undefined}>
      {/* A counting second is for the eye: read out, every one of them would interrupt. */}
      <span aria-live={wait > 0 ? 'off' : undefined}>
        {kept ? `${saysNothingWasSent(failure) || wait > 0 ? `${body} ` : ''}Your earlier answer is still here.` : offline && online ? 'You are back online. Your message is saved here.' : body}
      </span>
    </TurnNotice>
  );
};
