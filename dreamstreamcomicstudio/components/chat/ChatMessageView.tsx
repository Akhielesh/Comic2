import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy, Check, GitBranch, AlertTriangle, Sparkles, User,
  Download, FileArchive, ChevronDown, ChevronUp, Cpu, Play,
  RefreshCw, Pencil, ChevronLeft, ChevronRight, X, Info, KeyRound, MessageSquarePlus,
  MoreHorizontal,
  type LucideIcon
} from 'lucide-react';
import JSZip from 'jszip';
import { FileText } from 'lucide-react';
import { REPLY_ACTION, ReadReplyAloud } from './ReadReplyAloud';
import { ChatMarkdown } from './ChatMarkdown';
import { ChatArtifacts } from './artifacts/ChatArtifacts';
import { TurnActivity } from './TurnActivity';
import { FailureNotice, InterruptedNoticeCard, RetryButton, TurnNote, type TurnFailureAction } from './TurnNotice';
import { useChatPanel } from './panelContext';
import { CHAT_COLUMN_REPLY } from './chatColumn';
import type { ChatTurn } from '../../services/chatStorage';
import { extractCodeBlocks, codeBlockFilename, downloadTextFile, triggerDownload, buildPlaygroundFiles } from '../../services/chatUtils';
import { FeedbackButtons } from '../feedback/FeedbackButtons';
import {
  GLASS, HAIRLINE, MENU, MUTED, TRANSITION,
  ACCENT_BG, ACCENT_BG_HOVER, ACCENT_TEXT,
  CONTROL_BTN, DENSITY, FIELD, FOCUS_RING, PRESS, PRIMARY_BTN, RADIUS_CONTROL, RADIUS_PANEL, STATUS_INK, STATUS_SURFACE, TONE_SURFACE, TONE_TEXT
} from './studioDesign';
import { cn } from '../../lib/utils';
import { CONNECTED_DATA_ACTIONS, type ConnectedDataAction, type ConnectedDataNoticeKind } from './connectorPrivacy';
import { Button } from '../ds';
import { INTERRUPTED_COPY, INTERRUPTED_KEPT_COPY, INTERRUPTED_PARTIAL_COPY, legacyCutOf, legacyFailureOf } from '../../services/chatErrors';

const NOTICE_TITLE: Record<ConnectedDataNoticeKind, string> = {
  'standard-model': 'Not sent: this chat needs a standard model',
  budget: "This chat can't continue on free models"
};

const NOTICE_ACTION: Record<ConnectedDataAction, { label: string; Icon: LucideIcon }> = {
  'standard-model': { label: 'Use a standard model', Icon: Cpu },
  'new-chat': { label: 'New chat', Icon: MessageSquarePlus },
  'api-keys': { label: 'API keys', Icon: KeyRound }
};

const NOTICE_ACTION_BTN = cn(
  'inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[13px] font-medium disabled:cursor-not-allowed disabled:opacity-50 coarse:min-h-11 coarse:px-4',
  RADIUS_CONTROL,
  FOCUS_RING,
  PRESS
);

/**
 * The calm notice that stands in for an answer connected-account privacy did not send
 * (components/chat/connectorPrivacy.ts): an info card, never an error. The server's own copy says
 * what happened and why; the two actions are the ways forward it names — "Use a standard model" and
 * "New chat" for the free-model refusal, "New chat" and "API keys" when the usage is used up. 44 px
 * targets on touch screens.
 */
export const ConnectedDataNoticeCard: React.FC<{
  kind: ConnectedDataNoticeKind;
  message: string;
  /** A generation is running: "Use a standard model" (which sends again) waits for it. */
  busy?: boolean;
  onAction?: (action: ConnectedDataAction) => void;
}> = ({ kind, message, busy, onAction }) => {
  // A kind this version does not know (saved by a newer one) shows its copy with no actions.
  const actions = CONNECTED_DATA_ACTIONS[kind] ?? [];
  return (
    <div role="status" className={cn('w-full border px-4 py-3', RADIUS_PANEL, TONE_SURFACE.info)}>
      <div className="flex items-start gap-2.5">
        <Info aria-hidden className={cn('mt-0.5 h-4 w-4 shrink-0', TONE_TEXT.info)} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-[var(--ds-ink)]">{NOTICE_TITLE[kind]}</p>
          <p className="mt-1 text-sm leading-6 text-[var(--ds-ink)] [overflow-wrap:anywhere]">{message}</p>
        </div>
      </div>
      {onAction && (
        <div className="mt-3 flex flex-wrap gap-2 sm:pl-[26px]">
          {actions.map((action, i) => {
            const { label, Icon } = NOTICE_ACTION[action];
            return (
              <button
                key={action}
                type="button"
                onClick={() => onAction(action)}
                disabled={busy && action === 'standard-model'}
                className={cn(NOTICE_ACTION_BTN, i === 0 ? PRIMARY_BTN : cn(CONTROL_BTN, 'text-[var(--ds-ink)]'))}
              >
                <Icon aria-hidden className="h-3.5 w-3.5 shrink-0" />
                {label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

/** One row of a reply's More menu: a 44 px target on touch. */
const REPLY_MENU_ITEM = cn('flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-[var(--ds-hover)]', DENSITY.coarse, FOCUS_RING);

export { InterruptedNoticeCard } from './TurnNotice';
export { latestThought } from './turnStage';

interface ChatMessageViewProps {
  turn: ChatTurn;
  /** Chat/session id, threaded to per-response feedback so ratings correlate to the chat. */
  sessionId?: string;
  /** True while a generation is in flight (disables regenerate/edit). */
  busy?: boolean;
  /** Whether this is the last turn in the conversation. */
  isLast?: boolean;
  /** This answer is the one being written now (a new answer, or this one regenerating): Listen waits for it. */
  generating?: boolean;
  /** Branch a new conversation from this assistant turn. `chooseNewModel` opens the model picker. */
  onBranch?: (chooseNewModel: boolean) => void;
  /** Regenerate this assistant turn (keeps prior answers as versions). */
  onRegenerate?: () => void;
  /** Edit + resend a user message. */
  onEdit?: (newText: string) => void;
  /** Switch which regenerated version is shown. */
  onSelectVariant?: (index: number) => void;
  /** An action on this turn's calm connected-data notice (only for notice turns). */
  onNoticeAction?: (action: ConnectedDataAction) => void;
  /** A way forward from this turn's failure other than a plain Retry (TurnNotice.tsx). */
  onFailureAction?: (action: TurnFailureAction) => void;
  /** Ask for the rest of an answer that ran out of length or stopped part-way. */
  onContinue?: () => void;
  /** Auto is another choice for this chat; `nextModel` is the model a Retry would use. */
  canUseAuto?: boolean;
  nextModel?: { id?: string | null; name?: string } | null;
  /** Read this answer aloud as soon as it shows (a spoken-replies chat's answer that just finished). */
  autoSpeak?: boolean;
}

/** A reply action: an icon with its word beside it, the icon alone on a phone. */
const ActionLabel: React.FC<{ children: string }> = ({ children }) => <span className="hidden sm:inline">{children}</span>;

export const ChatMessageView: React.FC<ChatMessageViewProps> = ({
  turn, sessionId, busy, isLast, generating = false, onBranch, onRegenerate, onEdit, onSelectVariant, onNoticeAction,
  onFailureAction, onContinue, canUseAuto = false, nextModel, autoSpeak = false
}) => {
  const [copied, setCopied] = useState(false);
  const [noticesOpen, setNoticesOpen] = useState(false);
  const [branchOpen, setBranchOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState(turn.content);
  const branchRef = useRef<HTMLDivElement>(null);
  const openPanel = useChatPanel();
  const rootRef = useRef<HTMLDivElement>(null);
  const isUser = turn.role === 'user';
  // A calm notice in place of an answer (never an error): no answer chrome, no retry, no feedback.
  const notice = !isUser ? turn.notice : undefined;
  const isAnswer = !isUser && !turn.error && !notice;

  // An older saved answer that was cut carries the reason inside its words: show the two apart.
  const legacyCut = useMemo(() => (isAnswer && !turn.failure ? legacyCutOf(turn.content) : null), [isAnswer, turn.failure, turn.content]);
  const words = legacyCut ? legacyCut.content : turn.content;
  const hasWords = Boolean(words.trim());
  const hasCards = Boolean(turn.images?.length || turn.artifacts?.some((a) => a.type !== 'agent_activity' && a.type !== 'swarm_trace'));

  // A reply that ended without a new answer (chatStorage.ts ChatTurnInterruption): the card stands in for the answer
  // when there is none (saved `error: true` for older app versions), and is a note under one that is still there.
  const interrupted = !isUser ? turn.interrupted : undefined;
  const interruptedCard = Boolean(interrupted && turn.error);
  const failure = isUser || interruptedCard ? undefined : turn.failure ?? (turn.error ? legacyFailureOf(turn.content) : undefined);
  // Nothing at all arrived and nothing says why (a page closed on it, long ago): never an empty bubble.
  const unfinished = isAnswer && !generating && !busy && !hasWords && !turn.artifacts?.length && !hasCards && !interrupted && !failure && !turn.stopped && !turn.notices?.length;
  // The card's Retry unmounts it (the turn starts over): focus moves to this turn first, so a
  // keyboard or screen-reader user stays where the new reply arrives instead of on the page body.
  const retryHere = onRegenerate
    ? () => {
        rootRef.current?.focus({ preventScroll: true });
        onRegenerate();
      }
    : undefined;

  // Version navigation (regenerate history) for assistant turns.
  const variantCount = turn.variants?.length || 0;
  const activeVariant = typeof turn.activeVariant === 'number' ? turn.activeVariant : variantCount - 1;
  // The model a Retry would use, named when it is not the one that failed.
  const failedModel = failure?.model;
  const nextModelName = failedModel && nextModel?.id && nextModel.id !== failedModel ? nextModel.name || nextModel.id : undefined;

  useEffect(() => {
    if (!branchOpen) return;
    const onClick = (e: MouseEvent) => {
      if (branchRef.current && !branchRef.current.contains(e.target as Node)) setBranchOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setBranchOpen(false);
      branchRef.current?.querySelector('button')?.focus();
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [branchOpen]);

  // Only the open menu and a finished answer need the code blocks: never parsed while the answer streams in.
  const codeBlocks = useMemo(() => (isUser || generating || !branchOpen ? [] : extractCodeBlocks(words)), [isUser, generating, branchOpen, words]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(words);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  const startEdit = () => { setEditDraft(turn.content); setEditing(true); };
  const cancelEdit = () => { setEditing(false); setEditDraft(turn.content); };
  const commitEdit = () => {
    const next = editDraft.trim();
    setEditing(false);
    if (next && next !== turn.content) onEdit?.(next);
  };

  const downloadMarkdown = () => downloadTextFile('dreamstream-answer.md', words, 'text/markdown');

  const downloadZip = async () => {
    const zip = new JSZip();
    codeBlocks.forEach((b, i) => zip.file(codeBlockFilename(b, i), b.code));
    const blob = await zip.generateAsync({ type: 'blob' });
    triggerDownload('dreamstream-files.zip', blob);
  };

  const editButton = cn('inline-flex items-center gap-1 px-2.5 text-[length:var(--ds-text-sm)] font-medium', RADIUS_CONTROL, DENSITY.coarse, FOCUS_RING);
  // Copy, Retry and the rest belong to an answer that is there, never to an empty or still-arriving one.
  const showRow = isAnswer && !generating && (hasWords || hasCards || variantCount > 1);
  const continueButton = onContinue ? (
    <Button type="button" variant="outline" size="sm" onClick={onContinue} disabled={busy}>Continue</Button>
  ) : null;

  return (
    <div
      ref={rootRef}
      tabIndex={isUser ? undefined : -1}
      className={cn('group flex sm:gap-3', isUser ? 'flex-row-reverse' : 'flex-row', !isUser && cn(RADIUS_PANEL, FOCUS_RING))}
    >
      <div
        aria-hidden
        className={cn(
          'hidden size-9 shrink-0 items-center justify-center rounded-full sm:flex',
          isUser ? `${ACCENT_BG} text-white` : `${GLASS} ${HAIRLINE}`
        )}
      >
        {isUser ? <User className="w-4 h-4" /> : <Sparkles className={`w-4 h-4 ${ACCENT_TEXT}`} />}
      </div>

      {/* On phones a reply takes the full width (no avatar column), so tables, code and cards get the room; from
          1440 px it fills the shared reading column (CHAT_COLUMN_REPLY). */}
      <div className={`min-w-0 ${isUser ? 'max-w-[88%]' : `w-full ${CHAT_COLUMN_REPLY}`} sm:max-w-[80%] flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
        <div className={cn('w-full', isUser ? cn('bg-[var(--ds-well-strong)] px-4 py-2.5', RADIUS_PANEL) : 'px-0.5 sm:py-1')}>
          {turn.attachments && turn.attachments.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-2">
              {turn.attachments.map((att) =>
                att.kind === 'document' ? (
                  <button
                    key={att.id}
                    onClick={() => openPanel?.({ type: 'media', data: { kind: 'pdf', url: att.dataUrl, title: att.name } })}
                    className={`w-28 h-20 rounded-xl ${HAIRLINE} bg-[var(--ds-surface-soft)] flex flex-col items-center justify-center p-1 hover:bg-[var(--ds-raised)] ${TRANSITION}`}
                    title="Open document"
                  >
                    <FileText className={`w-6 h-6 ${ACCENT_TEXT}`} />
                    <span className={`text-[length:var(--ds-text-xs)] font-medium ${MUTED} truncate w-full text-center mt-1`}>{att.name}</span>
                  </button>
                ) : (
                  <button
                    key={att.id}
                    onClick={() => openPanel?.({ type: 'media', data: { kind: 'image', url: att.dataUrl, title: att.name } })}
                    className="block"
                    title="Open image"
                  >
                    <img src={att.dataUrl} alt={att.name} className={`w-20 h-20 object-cover rounded-xl ${HAIRLINE} hover:opacity-90 ${TRANSITION}`} />
                  </button>
                )
              )}
            </div>
          )}

          {/* One line for the whole turn: what is happening now, then what happened. It keeps its place above the answer. */}
          {!isUser && !notice && (generating || isAnswer) && (
            <TurnActivity turn={turn} generating={generating} onFaster={generating && onFailureAction ? () => onFailureAction('faster') : undefined} />
          )}

          {isUser && editing ? (
            <div className="w-full">
              <textarea
                autoFocus
                aria-label="Edit your message"
                value={editDraft}
                onChange={(e) => setEditDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); commitEdit(); }
                  if (e.key === 'Escape') cancelEdit();
                }}
                rows={Math.min(10, Math.max(2, editDraft.split('\n').length))}
                className={cn(FIELD, 'w-full resize-y p-2 text-base sm:text-[length:var(--ds-text-md)]')}
              />
              <div className="mt-1.5 flex items-center justify-end gap-2">
                <button type="button" onClick={cancelEdit} className={cn(editButton, MUTED, 'min-h-8 hover:text-[var(--ds-ink)]')}><X className="size-4" /> Cancel</button>
                <button type="button" onClick={commitEdit} className={cn(editButton, `min-h-8 ${ACCENT_BG} ${ACCENT_BG_HOVER} text-white ${TRANSITION}`)}><Check className="size-4" /> Save & send</button>
              </div>
            </div>
          ) : isUser ? (
            <p className="whitespace-pre-wrap break-words text-[length:var(--ds-text-md)] leading-6">{turn.content}</p>
          ) : interrupted && interruptedCard ? (
            <InterruptedNoticeCard kind={interrupted.kind} message={turn.content || INTERRUPTED_COPY[interrupted.kind]} lightRetry={interrupted.lightRetry} busy={busy} onRetry={retryHere} />
          ) : notice ? (
            <ConnectedDataNoticeCard kind={notice.kind as ConnectedDataNoticeKind} message={turn.content} busy={busy} onAction={onNoticeAction} />
          ) : turn.error && failure ? (
            <FailureNotice failure={failure} busy={busy} onRetry={retryHere} onAction={onFailureAction} canUseAuto={canUseAuto} nextModelName={nextModelName} />
          ) : unfinished ? (
            <InterruptedNoticeCard kind="connection-lost" message={INTERRUPTED_COPY['connection-lost']} busy={busy} onRetry={retryHere} />
          ) : hasWords ? (
            <ChatMarkdown text={words} streaming={generating} className="text-[length:var(--ds-text-md)]" />
          ) : null}

          {!isUser && <ChatArtifacts artifacts={turn.artifacts} />}

          {!isUser && turn.images && turn.images.length > 0 && (
            <div className="mt-2 grid grid-cols-3 gap-2">
              {turn.images.map((img, i) => (
                <button
                  key={`${img.url}-${i}`}
                  onClick={() => openPanel?.({ type: 'media', data: { kind: 'image', url: img.url, title: img.title } })}
                  title={img.title || 'Open image'}
                  className="block"
                >
                  <img
                    src={img.thumbnail || img.url}
                    alt={img.title || 'image result'}
                    loading="lazy"
                    className={`w-full h-24 object-cover rounded-xl ${HAIRLINE} hover:opacity-90 ${TRANSITION}`}
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* User message actions: copy + edit & resend. */}
        {isUser && !editing && (
          <div className="flex items-center gap-1 mt-1 px-1 text-[length:var(--ds-text-xs)] text-[var(--ds-muted)] hover-reveal">
            <button onClick={handleCopy} className={REPLY_ACTION} title="Copy message" aria-label="Copy message">
              {copied ? <Check className={`size-3.5 ${STATUS_INK.healthy}`} /> : <Copy className="size-3.5" />}
              <ActionLabel>{copied ? 'Copied' : 'Copy'}</ActionLabel>
            </button>
            {onEdit && (
              <button onClick={startEdit} disabled={busy} className={`${REPLY_ACTION} disabled:opacity-40`} title="Edit & resend" aria-label="Edit and send again">
                <Pencil className="size-3.5" /> <ActionLabel>Edit</ActionLabel>
              </button>
            )}
          </div>
        )}

        {/* Why an answer that is still here is not the whole of it, or not the new one. */}
        {isAnswer && !generating && interrupted && (
          <div className="mt-2 w-full px-0.5">
            <InterruptedNoticeCard
              kind={interrupted.kind}
              message={(interrupted.partial ? INTERRUPTED_PARTIAL_COPY : INTERRUPTED_KEPT_COPY)[interrupted.kind]}
              lightRetry={interrupted.lightRetry}
            />
          </div>
        )}
        {isAnswer && !generating && failure && (
          <div className="mt-2 w-full px-0.5">
            <FailureNotice failure={failure} busy={busy} onRetry={retryHere} onAction={onFailureAction} canUseAuto={canUseAuto} nextModelName={nextModelName} kept={variantCount > 0 && typeof turn.durationMs === 'number'} />
          </div>
        )}
        {isAnswer && !generating && (legacyCut || turn.stopped || turn.finishReason || turn.partial) && (
          <div className={cn('w-full px-0.5', (hasWords || hasCards) && 'mt-2')}>
            {legacyCut ? <TurnNote>This answer was cut off. {legacyCut.note}</TurnNote>
              : turn.stopped ? <TurnNote actions={!showRow && retryHere ? <RetryButton onClick={retryHere} disabled={busy} /> : undefined}>You stopped this answer.</TurnNote>
              : turn.partial ? <TurnNote>The model could not write this up. What it found is above.</TurnNote>
              : <TurnNote actions={continueButton}>{turn.finishReason === 'length' ? 'This answer reached its length limit.' : 'The model stopped part-way.'}</TurnNote>}
          </div>
        )}

        {/* Capability gaps: honest flags about what the AI couldn't fully deliver.
            DEDUPED — a tool that fails 7 times in one turn produced 7 identical rows
            of red noise; now each distinct message renders once with a ×N count. */}
        {!isUser && turn.notices && turn.notices.length > 0 && (() => {
          const grouped = new Map<string, { n: (typeof turn.notices)[number]; count: number }>();
          for (const n of turn.notices) {
            const key = `${n.level}:${n.message}:${n.fix ?? ''}`;
            const hit = grouped.get(key);
            if (hit) hit.count += 1;
            else grouped.set(key, { n, count: 1 });
          }
          const entries = [...grouped.values()];
          const hasError = entries.some((e) => e.n.level === 'error');
          const Banner: React.FC<{ n: (typeof turn.notices)[number]; count: number }> = ({ n, count }) => (
            <div
              className={`flex items-start gap-1.5 text-[length:var(--ds-text-xs)] rounded px-2 py-1 border ${
                n.level === 'error' ? `${STATUS_SURFACE.error} ${STATUS_INK.error}` : `${STATUS_SURFACE.attention} ${STATUS_INK.attention}`
              }`}
            >
              {n.level === 'error' ? <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" /> : <Info className="w-3 h-3 shrink-0 mt-0.5" />}
              <span>
                {n.message}
                {n.fix ? <span className="font-bold"> ({n.fix})</span> : ''}
                {count > 1 && <span className="ml-1 opacity-70">×{count}</span>}
              </span>
            </div>
          );
          // A couple of distinct notices read fine inline; many (e.g. a basket of
          // failed tickers) collapse behind one summary so they aren't a scroll wall.
          if (entries.length <= 2) {
            return (
              <div className="w-full mt-1 space-y-1">
                {entries.map((e, i) => <Banner key={i} n={e.n} count={e.count} />)}
              </div>
            );
          }
          return (
            <div className="w-full mt-1">
              <button
                onClick={() => setNoticesOpen((v) => !v)}
                aria-expanded={noticesOpen}
                className={`flex w-full items-center gap-1.5 rounded border px-2 py-1 text-[length:var(--ds-text-xs)] font-semibold transition-colors ${
                  hasError ? `${STATUS_SURFACE.error} ${STATUS_INK.error}` : `${STATUS_SURFACE.attention} ${STATUS_INK.attention}`
                }`}
              >
                {hasError ? <AlertTriangle className="w-3 h-3 shrink-0" /> : <Info className="w-3 h-3 shrink-0" />}
                <span>{entries.length} notices</span>
                {noticesOpen ? <ChevronUp className="ml-auto w-3 h-3" /> : <ChevronDown className="ml-auto w-3 h-3" />}
              </button>
              {noticesOpen && (
                <div className="mt-1 space-y-1">
                  {entries.map((e, i) => <Banner key={i} n={e.n} count={e.count} />)}
                </div>
              )}
            </div>
          );
        })()}

        {showRow && (
          // One quiet row of the actions people actually use; everything else lives in "More". On desktop it fades in
          // on hover, except under the newest answer where it stays put.
          <div data-turn-actions="" className={`mt-1 flex flex-wrap items-center gap-x-1 gap-y-1 text-[length:var(--ds-text-xs)] text-[var(--ds-muted)] sm:gap-x-2 ${isLast ? '' : 'hover-reveal'}`}>
            {/* Version navigation across regenerated answers. */}
            {variantCount > 1 && (
              <span className="flex items-center gap-0.5 font-bold">
                <button
                  onClick={() => onSelectVariant?.(activeVariant - 1)}
                  disabled={activeVariant <= 0}
                  className={`${REPLY_ACTION} min-w-6 disabled:opacity-30`}
                  title="Previous version"
                ><ChevronLeft className="w-3.5 h-3.5" /></button>
                <span className="tabular-nums">{activeVariant + 1}/{variantCount}</span>
                <button
                  onClick={() => onSelectVariant?.(activeVariant + 1)}
                  disabled={activeVariant >= variantCount - 1}
                  className={`${REPLY_ACTION} min-w-6 disabled:opacity-30`}
                  title="Next version"
                ><ChevronRight className="w-3.5 h-3.5" /></button>
              </span>
            )}
            {hasWords && (
              <button onClick={handleCopy} className={REPLY_ACTION} title="Copy answer" aria-label="Copy answer">
                {copied ? <Check className={`size-3.5 ${STATUS_INK.healthy}`} /> : <Copy className="size-3.5" />}
                <ActionLabel>{copied ? 'Copied' : 'Copy'}</ActionLabel>
              </button>
            )}
            {onRegenerate && !failure && (
              <button onClick={onRegenerate} disabled={busy} className={`${REPLY_ACTION} disabled:opacity-40`} title="Regenerate answer" aria-label="Regenerate answer">
                <RefreshCw className="size-3.5" /> <ActionLabel>Retry</ActionLabel>
              </button>
            )}
            {hasWords && <ReadReplyAloud text={words} resetKey={activeVariant} autoPlay={autoSpeak} />}
            <div ref={branchRef} className="relative">
              <button
                onClick={() => setBranchOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={branchOpen}
                className={REPLY_ACTION}
                title="More actions"
                aria-label="More actions"
              >
                <MoreHorizontal className="size-3.5" /> <ActionLabel>More</ActionLabel>
              </button>
              {branchOpen && (
                <div role="menu" className={`absolute left-0 bottom-full mb-1 z-20 w-52 ${MENU} py-1`}>
                  <button
                    role="menuitem"
                    onClick={() => { setBranchOpen(false); downloadMarkdown(); }}
                    className={REPLY_MENU_ITEM}
                  >
                    <Download className="w-3.5 h-3.5" /> Download as Markdown
                  </button>
                  {codeBlocks.length > 1 && (
                    <button
                      role="menuitem"
                      onClick={() => { setBranchOpen(false); void downloadZip(); }}
                      className={REPLY_MENU_ITEM}
                    >
                      <FileArchive className="w-3.5 h-3.5" /> Download {codeBlocks.length} files (.zip)
                    </button>
                  )}
                  {codeBlocks.length > 1 && openPanel && (
                    <button
                      role="menuitem"
                      onClick={() => {
                        setBranchOpen(false);
                        const { files, template } = buildPlaygroundFiles(codeBlocks);
                        openPanel({ type: 'playground', data: { files, template, title: 'Playground' } });
                      }}
                      className={REPLY_MENU_ITEM}
                    >
                      <Play className="w-3.5 h-3.5" /> Open in playground
                    </button>
                  )}
                  {onBranch && (
                    <>
                      <button
                        role="menuitem"
                        onClick={() => { setBranchOpen(false); onBranch(false); }}
                        className={cn(REPLY_MENU_ITEM, 'border-t border-[var(--ds-hairline-soft)]')}
                      >
                        <GitBranch className="w-3.5 h-3.5" /> Branch from here
                      </button>
                      <button
                        role="menuitem"
                        onClick={() => { setBranchOpen(false); onBranch(true); }}
                        className={REPLY_MENU_ITEM}
                      >
                        <Cpu className="w-3.5 h-3.5" /> Branch with another model…
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
            {!failure && !interrupted && !turn.stopped && (
              <FeedbackButtons
                targetType="chat_response"
                targetId={turn.id}
                sessionId={sessionId}
                source="ai_chat"
                compact
                className="sm:ml-1"
                metadata={{ model: turn.model, hadError: Boolean(turn.error) }}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
};
