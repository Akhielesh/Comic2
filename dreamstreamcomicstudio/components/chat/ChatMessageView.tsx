import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy, Check, GitBranch, AlertTriangle, Sparkles, User, Globe, Brain,
  Download, FileArchive, ChevronDown, ChevronUp, ExternalLink, Search, Cpu, Play,
  RefreshCw, Pencil, ChevronLeft, ChevronRight, X, Info, Clock, KeyRound, MessageSquarePlus,
  MoreHorizontal, WifiOff, MessageSquareDashed,
  type LucideIcon
} from 'lucide-react';
import JSZip from 'jszip';
import { FileText } from 'lucide-react';
import { REPLY_ACTION, ReadReplyAloud } from './ReadReplyAloud';
import { ChatMarkdown } from './ChatMarkdown';
import { MessageBody } from '../MessageBody';
import { ChatArtifacts } from './artifacts/ChatArtifacts';
import { SourceCard } from './SourceCard';
import { useChatPanel } from './panelContext';
import { CHAT_COLUMN_REPLY } from './chatColumn';
import type { ChatTurn } from '../../services/chatStorage';
import { prettyModelLabel } from '../../services/modelCatalog';
import { extractCodeBlocks, codeBlockFilename, downloadTextFile, triggerDownload, buildPlaygroundFiles } from '../../services/chatUtils';
import { FeedbackButtons } from '../feedback/FeedbackButtons';
import {
  GLASS, HAIRLINE, MENU, MUTED, TRANSITION, PILL,
  ACCENT_BG, ACCENT_BG_HOVER, ACCENT_TEXT,
  CONTROL_BTN, DENSITY, FOCUS_RING, OVERLINE, PRESS, PRIMARY_BTN, RADIUS_CONTROL, RADIUS_PANEL, STATUS_DOT, STATUS_INK, STATUS_SURFACE, TONE_SURFACE, TONE_TEXT
} from './studioDesign';
import { cn } from '../../lib/utils';
import { CONNECTED_DATA_ACTIONS, type ConnectedDataAction, type ConnectedDataNoticeKind } from './connectorPrivacy';
import { Button } from '../ds';
import { INTERRUPTED_KEPT_COPY, type ChatInterruption } from '../../services/chatErrors';

/** Format an elapsed duration compactly: "0.8s", "12.3s", "1m 04s". */
const formatDuration = (ms: number): string => {
  if (!Number.isFinite(ms) || ms < 0) return '';
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const totalSeconds = Math.round(ms / 1000);
  return `${Math.floor(totalSeconds / 60)}m ${String(totalSeconds % 60).padStart(2, '0')}s`;
};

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

const INTERRUPTED_TITLE: Record<ChatInterruption, string> = {
  'connection-lost': 'Connection lost',
  'no-answer': 'No answer came back'
};

const INTERRUPTED_ICON: Record<ChatInterruption, LucideIcon> = {
  'connection-lost': WifiOff,
  'no-answer': MessageSquareDashed
};

/**
 * The calm notice of a reply that ended without an answer after the server took it
 * (code-chat-silent-rerun; chatStorage.ts ChatTurnInterruption): the connection dropped, or the model
 * wrote nothing. Nothing was re-run behind the person's back; Retry is theirs to press. Ink on paper —
 * Retry runs the turn again (it spends), so no colour sits on or beside it. 44 px under a coarse
 * pointer (the ds Button). Under a regenerate's restored answer it is a note with no button of its
 * own: the answer's Retry is right below it.
 */
export const InterruptedNoticeCard: React.FC<{
  kind: ChatInterruption;
  message: string;
  /** Retry runs once with light thinking (a medium/high-thinking turn that wrote nothing). */
  lightRetry?: boolean;
  /** A generation is running: Retry waits for it. */
  busy?: boolean;
  onRetry?: () => void;
}> = ({ kind, message, lightRetry, busy, onRetry }) => {
  const Icon = INTERRUPTED_ICON[kind];
  return (
    <div role="status" className={cn('w-full px-4 py-3', HAIRLINE, RADIUS_PANEL, 'bg-[var(--ds-surface-soft)]')}>
      <div className="flex items-start gap-2.5">
        <Icon aria-hidden className={cn('mt-0.5 h-4 w-4 shrink-0', MUTED)} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-[var(--ds-ink)]">{INTERRUPTED_TITLE[kind]}</p>
          <p className="mt-1 text-sm leading-6 text-[var(--ds-ink)] [overflow-wrap:anywhere]">
            {message}
            {lightRetry ? ' Retry runs it once with light thinking.' : ''}
          </p>
        </div>
      </div>
      {onRetry && (
        <div className="mt-3 flex flex-wrap gap-2 sm:pl-[26px]">
          <Button type="button" variant="outline" size="sm" onClick={onRetry} disabled={busy}>
            <RefreshCw aria-hidden />
            Retry
          </Button>
        </div>
      )}
    </div>
  );
};

/** One row of a reply's More menu: a 44 px target on touch. */
const REPLY_MENU_ITEM = cn('flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-[var(--ds-hover)]', DENSITY.coarse, FOCUS_RING);

/** The last non-empty line of a streaming reasoning trace, trimmed for a one-line ticker. */
export const latestThought = (reasoning?: string): string => {
  const lines = (reasoning || '').split('\n').map((l) => l.replace(/[*_#\x60>]+/g, '').trim()).filter(Boolean);
  const last = lines[lines.length - 1] || '';
  return last.length > 140 ? `…${last.slice(-140)}` : last;
};

/** A live, ticking elapsed-time counter shown while the model is generating. */
const LiveDuration: React.FC<{ startedAt?: number }> = ({ startedAt }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(id);
  }, []);
  if (!startedAt) return null;
  return <span className="tabular-nums">{formatDuration(now - startedAt)}</span>;
};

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
  /** Read this answer aloud as soon as it shows (a spoken-replies chat's answer that just finished). */
  autoSpeak?: boolean;
}

export const ChatMessageView: React.FC<ChatMessageViewProps> = ({ turn, sessionId, busy, isLast, generating = false, onBranch, onRegenerate, onEdit, onSelectVariant, onNoticeAction, autoSpeak = false }) => {
  const [copied, setCopied] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [noticesOpen, setNoticesOpen] = useState(false);
  const [branchOpen, setBranchOpen] = useState(false);
  const [thinkingOpen, setThinkingOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState(turn.content);
  const branchRef = useRef<HTMLDivElement>(null);
  const openPanel = useChatPanel();
  const rootRef = useRef<HTMLDivElement>(null);
  const isUser = turn.role === 'user';
  // A calm notice in place of an answer (never an error): no answer chrome, no retry, no feedback.
  const notice = !isUser ? turn.notice : undefined;
  const isAnswer = !isUser && !turn.error && !notice;
  // A reply that ended without a new answer (chatStorage.ts ChatTurnInterruption). With no answer it
  // is the calm card in place of one (stored `error: true` for older app versions, but never shown as
  // a failure); on a regenerate's restored answer it is a note under that answer.
  const interrupted = !isUser ? turn.interrupted : undefined;
  const interruptedCard = Boolean(interrupted && turn.error);
  const failed = !isUser && Boolean(turn.error) && !interruptedCard;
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
  // The answer is finished (Listen only then) unless it is the one being written now. Every other answer keeps Listen,
  // and a reading of it, while another streams, whether or not it has a response time (a stopped answer, a notice or
  // an older saved one has none).
  const answerDone = !generating;
  // Live reasoning: show the model's thinking as it streams — and KEEP it visible
  // after the answer text starts (it used to vanish the moment the first content
  // token arrived, so you could never actually watch the agent think).
  const liveReasoning = !isUser && busy && isLast && Boolean(turn.reasoning);

  useEffect(() => {
    if (!branchOpen) return;
    const onClick = (e: MouseEvent) => {
      if (branchRef.current && !branchRef.current.contains(e.target as Node)) setBranchOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [branchOpen]);

  const codeBlocks = useMemo(() => (isUser ? [] : extractCodeBlocks(turn.content)), [isUser, turn.content]);
  const hasDetails = Boolean(
    turn.reasoning ||
    (turn.citations && turn.citations.length) ||
    (turn.toolEvents && turn.toolEvents.length)
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(turn.content);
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

  const downloadMarkdown = () => downloadTextFile('dreamstream-answer.md', turn.content, 'text/markdown');

  const downloadZip = async () => {
    const zip = new JSZip();
    codeBlocks.forEach((b, i) => zip.file(codeBlockFilename(b, i), b.code));
    const blob = await zip.generateAsync({ type: 'blob' });
    triggerDownload('dreamstream-files.zip', blob);
  };

  return (
    <div
      ref={rootRef}
      tabIndex={isUser ? undefined : -1}
      className={cn('group flex gap-2 sm:gap-3', isUser ? 'flex-row-reverse' : 'flex-row', !isUser && cn('rounded-2xl', FOCUS_RING))}
    >
      <div
        className={`shrink-0 w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center ${
          isUser ? `${ACCENT_BG} text-white` : failed ? `border ${STATUS_SURFACE.error}` : `${GLASS} ${HAIRLINE}`
        }`}
      >
        {isUser ? <User className="w-4 h-4" /> : failed ? <AlertTriangle className={`w-4 h-4 ${STATUS_INK.error}`} /> : <Sparkles className={`w-4 h-4 ${ACCENT_TEXT}`} />}
      </div>

      {/* On phones the bubble takes nearly the full width (assistant turns especially,
          so artifacts/tables/code get room); the 80% cap only applies from sm up, and from 1440 px a reply
          fills the shared reading column (CHAT_COLUMN_REPLY). */}
      <div className={`min-w-0 ${isUser ? 'max-w-[88%]' : `max-w-[92%] ${CHAT_COLUMN_REPLY}`} sm:max-w-[80%] flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
        <div
          className={`w-full ${
            isUser
              ? 'bg-[var(--ds-well-strong)] rounded-2xl px-4 py-2.5'
              : failed
                ? `border ${STATUS_SURFACE.error} rounded-2xl px-4 py-2.5`
                : 'px-0.5 py-1'
          }`}
        >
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
                    <span className={`text-[9px] font-medium ${MUTED} truncate w-full text-center mt-1`}>{att.name}</span>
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
          {isUser && editing ? (
            <div className="w-full">
              <textarea
                autoFocus
                value={editDraft}
                onChange={(e) => setEditDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); commitEdit(); }
                  if (e.key === 'Escape') cancelEdit();
                }}
                rows={Math.min(10, Math.max(2, editDraft.split('\n').length))}
                className={`w-full text-base sm:text-sm ${HAIRLINE} rounded-xl bg-[var(--ds-surface-soft)] p-2 outline-none focus:ring-2 focus:ring-[var(--ds-focus)] resize-y`}
              />
              <div className="flex items-center justify-end gap-2 mt-1.5">
                <button onClick={cancelEdit} className={`flex items-center gap-1 text-[11px] font-semibold ${MUTED} hover:text-[var(--ds-ink)]`}><X className="w-3.5 h-3.5" /> Cancel</button>
                <button onClick={commitEdit} className={`flex items-center gap-1 text-[11px] font-semibold rounded-full px-2.5 py-0.5 ${ACCENT_BG} ${ACCENT_BG_HOVER} text-white ${TRANSITION}`}><Check className="w-3.5 h-3.5" /> Save & send</button>
              </div>
            </div>
          ) : isUser ? (
            <p className="whitespace-pre-wrap break-words text-sm">{turn.content}</p>
          ) : interrupted && interruptedCard ? (
            <InterruptedNoticeCard kind={interrupted.kind} message={turn.content} lightRetry={interrupted.lightRetry} busy={busy} onRetry={retryHere} />
          ) : notice ? (
            <ConnectedDataNoticeCard kind={notice.kind as ConnectedDataNoticeKind} message={turn.content} busy={busy} onAction={onNoticeAction} />
          ) : turn.error ? (
            <MessageBody text={turn.content || '…'} className="text-sm" />
          ) : turn.content ? (
            <ChatMarkdown text={turn.content} className="text-sm" />
          ) : (
            <span className="flex items-center gap-1.5 py-1">
              <span className="w-2 h-2 rounded-full bg-[var(--ds-muted)] animate-bounce" style={{ animationDelay: '0ms' }} />
              <span className="w-2 h-2 rounded-full bg-[var(--ds-muted)] animate-bounce" style={{ animationDelay: '150ms' }} />
              <span className="w-2 h-2 rounded-full bg-[var(--ds-muted)] animate-bounce" style={{ animationDelay: '300ms' }} />
            </span>
          )}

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

          {/* Live "thinking": ONE calm line with the latest thought (expand for the full trace)
              while no answer has started. It used to be an always-open grey block streaming the
              raw trace above the answer; once the answer starts it steps aside — the full trace
              stays one tap away under "How it answered". */}
          {liveReasoning && !turn.content && (
            <div className="mt-1.5 w-full">
              <button
                type="button"
                onClick={() => setThinkingOpen((v) => !v)}
                aria-expanded={thinkingOpen}
                className={cn('flex w-full min-w-0 items-center gap-1.5 text-left text-[11px] hover:text-[var(--ds-ink)]', MUTED)}
              >
                <Brain className="w-3.5 h-3.5 shrink-0 animate-pulse" />
                <span className="shrink-0 font-semibold">Thinking</span>
                {!thinkingOpen && <span className="min-w-0 truncate opacity-80">{latestThought(turn.reasoning)}</span>}
                {thinkingOpen ? <ChevronUp className="ml-auto h-3 w-3 shrink-0" /> : <ChevronDown className="ml-auto h-3 w-3 shrink-0" />}
              </button>
              {thinkingOpen && (
                <pre className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap break-words border-l-2 border-[var(--ds-hairline)] pl-2 font-sans text-[11px] text-[var(--ds-muted)]">{turn.reasoning}</pre>
              )}
            </div>
          )}
        </div>

        {/* Live response timer — counts up while the model is generating this turn. */}
        {!isUser && busy && isLast && !turn.error && !notice && (
          <div className="mt-1 px-1 text-[11px] text-[var(--ds-muted)] flex items-center gap-1" title="Time elapsed generating this answer">
            <Clock className="w-3 h-3 animate-pulse" />
            <LiveDuration startedAt={turn.startedAt} />
          </div>
        )}

        {/* User message actions: copy + edit & resend. */}
        {isUser && !editing && (
          <div className="flex items-center gap-3 sm:gap-2 mt-1 px-1 text-[11px] text-[var(--ds-muted)] hover-reveal">
            <button onClick={handleCopy} className={REPLY_ACTION} title="Copy message">
              {copied ? <Check className={`w-3 h-3 ${STATUS_INK.healthy}`} /> : <Copy className="w-3 h-3" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            {onEdit && (
              <button onClick={startEdit} disabled={busy} className={`${REPLY_ACTION} disabled:opacity-40`} title="Edit & resend">
                <Pencil className="w-3 h-3" /> Edit
              </button>
            )}
          </div>
        )}

        {/* A regenerate that was cut: the earlier answer above is shown again; its Retry is below. */}
        {isAnswer && interrupted && (
          <div className="mt-2 w-full">
            <InterruptedNoticeCard kind={interrupted.kind} message={INTERRUPTED_KEPT_COPY[interrupted.kind]} lightRetry={interrupted.lightRetry} />
          </div>
        )}

        {/* Retry for a failed assistant turn. */}
        {failed && onRegenerate && (
          <div className="flex items-center gap-2 mt-1 px-1">
            <button onClick={onRegenerate} disabled={busy} className={`${REPLY_ACTION} text-[11px] disabled:opacity-40 ${TONE_TEXT.danger}`} title="Try again">
              <RefreshCw className="w-3 h-3" /> Try again
            </button>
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
              className={`flex items-start gap-1.5 text-[11px] rounded px-2 py-1 border ${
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
                className={`flex w-full items-center gap-1.5 rounded border px-2 py-1 text-[11px] font-semibold transition-colors ${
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

        {/* Model-switch transparency: shown when the answer came from a different model. This is
            ROUTINE resilience (an automatic reroute that still produced a good answer), not a
            failure — so it reads as a calm, muted note, never an alarming red/amber warning. */}
        {isAnswer && turn.requestedModel && turn.model && turn.requestedModel !== turn.model && (
          <div className="mt-1 flex items-start gap-1.5 text-[10px] text-[var(--ds-muted)] bg-[var(--ds-surface-soft)] border border-[var(--ds-hairline)] rounded px-2 py-1 max-w-full">
            <RefreshCw className="w-3 h-3 shrink-0 mt-0.5" />
            <span>
              Answered by <span className="font-semibold text-[var(--ds-ink)]">{prettyModelLabel(turn.model)}</span>
              {' — '}your pick <span className="font-semibold text-[var(--ds-ink)]">{prettyModelLabel(turn.requestedModel)}</span> was busy, so it auto-rerouted to keep things fast.
            </span>
          </div>
        )}

        {/* Structured "thinking & sources" dropdown */}
        {isAnswer && hasDetails && (
          <div className="w-full mt-1">
            <button
              onClick={() => setShowDetails((v) => !v)}
              className={`tap-target flex items-center gap-1 text-[11px] font-semibold ${MUTED} hover:text-[var(--ds-ink)] ${PILL} px-2.5 py-1 sm:py-0.5 hover:bg-[var(--ds-raised)]`}
            >
              {showDetails ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              How it answered
              {turn.toolEvents && turn.toolEvents.length > 0 && <Search className="w-3 h-3" />}
              {turn.reasoning && <Brain className="w-3 h-3" />}
              {turn.citations && turn.citations.length > 0 && <Globe className="w-3 h-3" />}
            </button>
            {showDetails && (
              <div className={`mt-1.5 ${GLASS} ${HAIRLINE} rounded-2xl p-3 space-y-3`}>
                {turn.toolEvents && turn.toolEvents.length > 0 && (
                  <div>
                    <div className={`${OVERLINE} flex items-center gap-1 mb-1`}><Search className="w-3.5 h-3.5" /> Tools used</div>
                    <ul className="space-y-1">
                      {turn.toolEvents.map((ev, i) => (
                        <li key={i} className="text-[11px] flex items-start gap-1.5">
                          <span className={`mt-0.5 w-1.5 h-1.5 rounded-full shrink-0 ${ev.ok ? STATUS_DOT.healthy : STATUS_DOT.error}`} />
                          <span><span className="font-bold">{ev.tool}</span>{ev.query ? `: “${ev.query}”` : ''}{!ev.ok && ev.summary ? ` — ${ev.summary}` : ''}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {turn.reasoning && (
                  <div>
                    <div className={`${OVERLINE} flex items-center gap-1 mb-1`}><Brain className="w-3.5 h-3.5" /> Reasoning</div>
                    <pre className="text-[11px] whitespace-pre-wrap break-words bg-[var(--ds-well)] border border-[var(--ds-hairline)] rounded p-2 max-h-60 overflow-y-auto font-sans">{turn.reasoning}</pre>
                  </div>
                )}
                {turn.citations && turn.citations.length > 0 && (
                  <div>
                    <div className={`${OVERLINE} flex items-center gap-1 mb-1.5`}><Globe className="w-3.5 h-3.5" /> Web sources ({turn.citations.length})</div>
                    <div className="grid gap-1.5 sm:grid-cols-2">
                      {turn.citations.map((c, i) => (
                        <SourceCard key={`${c.url}-${i}`} index={i + 1} url={c.url} title={c.title} />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {isAnswer && (
          // One quiet row: the answer's model + time, then the actions people actually use
          // (copy, retry, versions). Everything else lives in "More". On desktop the row fades in
          // on hover, except under the newest answer where it stays put.
          <div className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:gap-2 mt-1 px-1 text-[11px] text-[var(--ds-muted)] ${isLast ? '' : 'hover-reveal'}`}>
            {turn.model && (
              <span className="truncate max-w-[180px] font-semibold" title={turn.model}>{prettyModelLabel(turn.model)}</span>
            )}
            {typeof turn.durationMs === 'number' && turn.durationMs >= 0 && (
              <span className="flex items-center gap-0.5 tabular-nums" title="Response time"><Clock className="w-3 h-3" /> {formatDuration(turn.durationMs)}</span>
            )}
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
            <button onClick={handleCopy} className={REPLY_ACTION} title="Copy answer">
              {copied ? <Check className={`w-3 h-3 ${STATUS_INK.healthy}`} /> : <Copy className="w-3 h-3" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            {onRegenerate && (
              <button onClick={onRegenerate} disabled={busy} className={`${REPLY_ACTION} disabled:opacity-40`} title="Regenerate answer">
                <RefreshCw className="w-3 h-3" /> Retry
              </button>
            )}
            {turn.content && answerDone && <ReadReplyAloud text={turn.content} resetKey={activeVariant} autoPlay={autoSpeak} />}
            <div ref={branchRef} className="relative">
              <button
                onClick={() => setBranchOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={branchOpen}
                className={REPLY_ACTION}
                title="More actions"
              >
                <MoreHorizontal className="w-3.5 h-3.5" /> More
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
          </div>
        )}

        {/* Per-response feedback. Shown on every finished assistant turn — including
            failed ones — so a like/dislike signal is captured no matter the outcome. */}
        {!isUser && !notice && !(busy && isLast) && (turn.content || turn.error) && (
          <FeedbackButtons
            targetType="chat_response"
            targetId={turn.id}
            sessionId={sessionId}
            source="ai_chat"
            compact
            className="mt-1 px-1"
            metadata={{ model: turn.model, hadError: Boolean(turn.error) }}
          />
        )}
      </div>
    </div>
  );
};
