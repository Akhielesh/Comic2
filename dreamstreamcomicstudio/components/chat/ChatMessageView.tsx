import React, { useContext, useMemo, useRef, useState } from 'react';
import {
  Copy, Check, GitBranch, AlertTriangle,
  Download, FileArchive, ChevronDown, ChevronUp, Cpu, Play,
  RefreshCw, Pencil, ChevronLeft, ChevronRight, Info, KeyRound, MessageSquarePlus,
  MoreHorizontal,
  type LucideIcon
} from 'lucide-react';
import JSZip from 'jszip';
import { REPLY_ACTION, ReadReplyAloud } from './ReadReplyAloud';
import { ChatMarkdown } from './ChatMarkdown';
import { ChatArtifacts } from './artifacts/ChatArtifacts';
import { TurnImages } from './artifacts/TurnImages';
import { TurnActivity } from './TurnActivity';
import { SourcesProvider } from './sourcesContext';
import { SourcesRow } from './SourcesRow';
import { ContinueButton, FailureNotice, InterruptedNoticeCard, RetryButton, TurnNote, type TurnFailureAction } from './TurnNotice';
import { useChatPanel } from './panelContext';
import type { ChatAttachment, ChatTurn } from '../../services/chatStorage';
import { extractCodeBlocks, codeBlockFilename, downloadTextFile, triggerDownload, buildPlaygroundFiles } from '../../services/chatUtils';
import { FeedbackButtons } from '../feedback/FeedbackButtons';
import {
  HAIRLINE, INK, MUTED, TRANSITION, WRAP_TEXT,
  CONTROL_BTN, DENSITY, FIELD, FOCUS_RING, PRESS, PRIMARY_BTN, RADIUS_CONTROL, RADIUS_PANEL, STATUS_INK, TONE_SURFACE, TONE_TEXT, WIDGET_FLOW
} from './studioDesign';
import { cn } from '../../lib/utils';
import { mayStillBeKept } from './answerRun';
import { openNotices, openTaskWords, writerOf } from './turnStage';
import { KeepButton, KeepItem, PinnedLine } from './context/ContextThread';
import { AnswerFinds } from './library/AnswerFinds';
import { SentFileRef } from './FileRefChip';
import { PastedChip, SentFileChip } from './files/FileChip';
import { openChatFile } from './files/openChatFile';
import { PictureRuleContext, withTurn } from './files/pictureRule';
import { TurnPlaceContext } from './files/turnFiles';
import { FileMoreLine, LibraryMoreLine } from './files/MoreLine';
import { SentReference } from './library/ReferenceChip';
import { CONNECTED_DATA_ACTIONS, turnCarriesConnectorData, type ConnectedDataAction, type ConnectedDataNoticeKind } from './connectorPrivacy';
import { Button, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../ds';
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

/** Pasted words and older files without a kind are not pictures, whatever they were kept with. */
const isPicture = (att: ChatAttachment): boolean => (att.mimeType ? /^image\//i.test(att.mimeType) : /^data:image\//i.test(att.dataUrl));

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
  /** The ways forward this place can carry out, when it is not the chat itself (all of them when it is not said). */
  failureActions?: ReadonlySet<TurnFailureAction>;
  /** Ask for the rest of an answer that ran out of length or stopped part-way. */
  onContinue?: () => void;
  /** Auto is another choice for this chat; `nextModel` is the model a Retry would use. */
  canUseAuto?: boolean;
  nextModel?: { id?: string | null; name?: string } | null;
  /** Read this answer aloud as soon as it shows (a spoken-replies chat's answer that just finished). */
  autoSpeak?: boolean;
  /** This message stays word for word when older ones are summed up (./context). */
  kept?: boolean;
  onKeep?: (on: boolean) => void;
}

/** A reply action: an icon with its word beside it, the icon alone where the row has no room for the words (a phone, a chat beside an open file):
 *  a second line of the row would end up beside the next question. */
const ActionLabel: React.FC<{ children: string }> = ({ children }) => <span className="hidden [@container(min-width:28rem)]:inline">{children}</span>;
/** Beside the bubble of a message there is a fifth of the row: its words show only where they fit there (a chat beside an open file is narrow). */
const BesideLabel: React.FC<{ children: string }> = ({ children }) => <span className="hidden [@container(min-width:42rem)]:inline">{children}</span>;

export const ChatMessageView: React.FC<ChatMessageViewProps> = ({
  turn, sessionId, busy, isLast, generating = false, onBranch, onRegenerate, onEdit, onSelectVariant, onNoticeAction,
  onFailureAction, failureActions, onContinue, canUseAuto = false, nextModel, autoSpeak = false, kept = false, onKeep
}) => {
  const [copied, setCopied] = useState(false);
  const [noticesOpen, setNoticesOpen] = useState(false);
  const [branchOpen, setBranchOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState(turn.content);
  const openPanel = useChatPanel();
  // Where a file on a card of this answer is found again (files/turnFiles.ts).
  const connected = turnCarriesConnectorData(turn);
  const pictures = withTurn(useContext(PictureRuleContext), turn);
  const turnPlace = useMemo(() => (sessionId ? { chatId: sessionId, turnId: turn.id, ...(connected ? { connected: true as const } : {}) } : null), [sessionId, turn.id, connected]);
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
  // The server may still keep the answer of this run: looking costs nothing.
  const canPickUp = Boolean(interrupted?.runId && mayStillBeKept({ startedAt: turn.startedAt ?? turn.createdAt }));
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

  /** A regenerate failed and the answer it set out from is still the answer. */
  const keptVersion = variantCount > 0 && typeof turn.durationMs === 'number';

  // A script that failed and then worked is no gap in the answer.
  const notices = useMemo(() => openNotices(turn.notices, turn.toolEvents), [turn.notices, turn.toolEvents]);

  // Copy, Retry and the rest belong to an answer that is there, never to an empty or still-arriving one.
  const showRow = isAnswer && !generating && (hasWords || hasCards || variantCount > 1);
  const continueButton = onContinue ? <ContinueButton onClick={onContinue} disabled={busy} /> : null;

  return (
    <div
      ref={rootRef}
      data-turn-id={turn.id}
      tabIndex={isUser ? undefined : -1}
      className={cn('group flex', isUser ? 'flex-row-reverse [container-type:inline-size]' : 'flex-row', !isUser && cn(RADIUS_PANEL, FOCUS_RING))}
    >
      {/* Who is speaking is said by the side and the shade, so neither side needs a picture column: a reply has the
          whole reading column (CHAT_COLUMN) for its words, tables and cards. */}
      <div className={`relative min-w-0 ${isUser ? 'max-w-[88%] sm:max-w-[80%]' : 'w-full'} flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
        {/* A heading for each question, so a screen reader can go from one to the next. */}
        {isUser && <h2 className="sr-only select-none">You asked</h2>}
        {kept && <PinnedLine />}
        <div className={cn('w-full', isUser ? cn('bg-[var(--ds-well-strong)] px-4 py-2.5', RADIUS_PANEL) : 'px-0.5')}>
          {turn.attachments && turn.attachments.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-2">
              {turn.attachments.map((att) =>
                att.library?.part === 'more' ? (
                  <LibraryMoreLine key={att.id} item={att.library} chatId={sessionId} />
                ) : att.file?.part === 'more' ? (
                  <FileMoreLine key={att.id} item={att.file} chatId={sessionId} />
                ) : att.library ? (
                  <SentReference key={att.id} item={att.library} chatId={sessionId} />
                ) : att.file && att.file.part !== 'whole' ? (
                  <SentFileRef key={att.id} item={att.file} chatId={sessionId} />
                ) : att.kind === 'text' && !att.file ? (
                  <PastedChip key={att.id} item={att} chatId={sessionId} turnId={turn.id} />
                ) : att.kind === 'document' || !isPicture(att) ? (
                  <SentFileChip
                    key={att.id}
                    item={att}
                    chatId={sessionId}
                    turnId={turn.id}
                  />
                ) : (
                  <button
                    key={att.id}
                    type="button"
                    onClick={() => void openChatFile(att, { chatId: sessionId, turnId: turn.id })}
                    className={cn('block rounded-xl', FOCUS_RING)}
                    aria-label={`Open ${att.name}`}
                    title={`Open ${att.name}`}
                  >
                    <img src={att.dataUrl} alt={att.name} className={`w-20 h-20 object-cover rounded-xl ${HAIRLINE} hover:opacity-90 ${TRANSITION}`} />
                  </button>
                )
              )}
            </div>
          )}

          {/* One line for the whole turn: what is happening now, then what happened. It keeps its place above the answer. */}
          {!isUser && !notice && (generating || isAnswer) && (
            <TurnActivity turn={turn} generating={generating} onFaster={generating && onFailureAction && (!failureActions || failureActions.has('faster')) ? () => onFailureAction('faster') : undefined} />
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
                <Button type="button" variant="ghost" size="sm" onClick={cancelEdit}>Cancel</Button>
                {/* Sends again, which spends: the plain ink primary, no colour. */}
                <Button type="button" size="sm" onClick={commitEdit}>Send</Button>
              </div>
            </div>
          ) : isUser ? (
            <p className="whitespace-pre-wrap break-words text-[length:var(--ds-text-md)] leading-6">{turn.content}</p>
          ) : interrupted && interruptedCard ? (
            <InterruptedNoticeCard kind={interrupted.kind} message={turn.content || INTERRUPTED_COPY[interrupted.kind]} lightRetry={interrupted.lightRetry} canPickUp={canPickUp} busy={busy} onRetry={retryHere} onAction={onFailureAction} can={failureActions} canUseAuto={canUseAuto} />
          ) : notice ? (
            <ConnectedDataNoticeCard kind={notice.kind as ConnectedDataNoticeKind} message={turn.content} busy={busy} onAction={onNoticeAction} />
          ) : turn.error && failure ? (
            <FailureNotice failure={failure} busy={busy} onRetry={retryHere} onAction={onFailureAction} can={failureActions} canUseAuto={canUseAuto} nextModelName={nextModelName} />
          ) : unfinished ? (
            <InterruptedNoticeCard kind="connection-lost" message={INTERRUPTED_COPY['connection-lost']} busy={busy} onRetry={retryHere} onAction={onFailureAction} />
          ) : hasWords ? (
            // Its links and numbers show what the sources say. An answer that read connected accounts asks no page
            // about itself unless told to: a link it wrote could carry private words in its address.
            <SourcesProvider citations={turn.citations} answer={generating ? undefined : words} preview={turn.connectorData ? 'ask' : 'auto'}>
              <PictureRuleContext.Provider value={pictures}>
                <ChatMarkdown text={words} streaming={generating} className="text-[length:var(--ds-text-md)]" />
              </PictureRuleContext.Provider>
            </SourcesProvider>
          ) : null}

          {/* The cards, on the answer's left edge and in its rhythm (docs/design/widgets.md). */}
          {!isUser && (
            <TurnPlaceContext.Provider value={turnPlace}>
              <PictureRuleContext.Provider value={pictures}>
                <div className={WIDGET_FLOW}>
                  <ChatArtifacts artifacts={turn.artifacts} />
                  <TurnImages images={turn.images} artifacts={turn.artifacts} />
                </div>
              </PictureRuleContext.Provider>
            </TurnPlaceContext.Provider>
          )}
          {!generating && isAnswer ? <SourcesRow citations={turn.citations} answer={words} /> : null}
          {!generating && isAnswer ? <AnswerFinds turn={turn} chatId={sessionId} /> : null}
        </div>

        {/* Copy, and edit and send again: beside the bubble for a mouse (they show on hover, so they take no room of
            their own), under it for a finger. */}
        {isUser && !editing && (
          <div className="absolute right-full top-2 mr-1 flex items-center gap-1 text-[length:var(--ds-text-xs)] text-[var(--ds-muted)] hover-reveal coarse:static coarse:-mb-4 coarse:mr-0">
            <button onClick={handleCopy} className={REPLY_ACTION} title="Copy message" aria-label="Copy message">
              {copied ? <Check className={`size-3.5 ${STATUS_INK.healthy}`} /> : <Copy className="size-3.5" />}
              <BesideLabel>{copied ? 'Copied' : 'Copy'}</BesideLabel>
            </button>
            {onKeep && <KeepButton kept={kept} onKeep={onKeep} />}
            {onEdit && (
              <button onClick={startEdit} disabled={busy} className={`${REPLY_ACTION} disabled:opacity-40`} title="Edit & resend" aria-label="Edit and send again">
                <Pencil className="size-3.5" /> <BesideLabel>Edit</BesideLabel>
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
              canPickUp={canPickUp}
              busy={busy}
              onAction={canPickUp ? onFailureAction : undefined}
              onContinue={interrupted.partial ? onContinue : undefined}
              underAnswer
            />
          </div>
        )}
        {isAnswer && !generating && failure && (
          <div className="mt-2 w-full px-0.5">
            <FailureNotice failure={failure} busy={busy} onRetry={retryHere} onAction={onFailureAction} can={failureActions} canUseAuto={canUseAuto} nextModelName={nextModelName} kept={keptVersion} onContinue={keptVersion ? undefined : onContinue} />
          </div>
        )}
        {isAnswer && !generating && (legacyCut || turn.stopped || turn.finishReason || turn.partial) && (
          <div className={cn('w-full px-0.5', (hasWords || hasCards) && 'mt-2')}>
            {legacyCut ? <TurnNote>This answer was cut off. {legacyCut.note}</TurnNote>
              : turn.stopped ? <TurnNote actions={hasWords ? continueButton : !showRow && retryHere ? <RetryButton onClick={retryHere} disabled={busy} /> : undefined}>You stopped this answer.</TurnNote>
              : turn.partial ? <TurnNote actions={continueButton}>The model could not write this up. What it found is above.</TurnNote>
              // Its own safety stop, part-way: asking the same model to go on gets the same answer.
              : turn.finishReason === 'cut' && writerOf(turn)?.code === 'REFUSED' ? (
                <TurnNote actions={onContinue && onFailureAction ? <Button type="button" variant="outline" size="sm" onClick={() => onFailureAction('choose-model')} disabled={busy}>Choose a model</Button> : undefined}>
                  The model would not write the rest of this. Put it in other words, or ask another model.
                </TurnNote>
              )
              : <TurnNote actions={continueButton}>
                  {turn.finishReason === 'length' ? 'This answer reached its length limit.'
                    : turn.finishReason === 'steps' ? `It stopped before everything was looked up.${turn.openTasks?.length ? ` Not looked up yet: ${openTaskWords(turn.openTasks)}.` : ''}`
                    : 'The model stopped part-way.'}
                </TurnNote>}
          </div>
        )}

        {/* Capability gaps: honest flags about what the AI couldn't fully deliver.
            DEDUPED — a tool that fails 7 times in one turn produced 7 identical rows
            of red noise; now each distinct message renders once with a ×N count. */}
        {!isUser && notices.length > 0 && (() => {
          const grouped = new Map<string, { n: (typeof notices)[number]; count: number }>();
          for (const n of notices) {
            const key = `${n.level}:${n.message}:${n.fix ?? ''}`;
            const hit = grouped.get(key);
            if (hit) hit.count += 1;
            else grouped.set(key, { n, count: 1 });
          }
          const entries = [...grouped.values()];
          const Line: React.FC<{ n: (typeof notices)[number]; count: number }> = ({ n, count }) => (
            <li className={cn('flex items-start gap-2 text-[length:var(--ds-text-sm)] leading-5', MUTED)}>
              {n.level === 'error' ? <AlertTriangle aria-hidden className={cn('mt-0.5 size-4 shrink-0', STATUS_INK.error)} /> : <Info aria-hidden className="mt-0.5 size-4 shrink-0" />}
              <span className={cn('min-w-0', WRAP_TEXT)}>
                {n.message}
                {n.fix ? <span className={INK}> {n.fix}</span> : null}
                {count > 1 ? <span className="ml-1 tabular-nums">×{count}</span> : null}
              </span>
            </li>
          );
          const list = <ul className="m-0 w-full list-none space-y-1 p-0">{entries.map((e, i) => <Line key={i} n={e.n} count={e.count} />)}</ul>;
          // One or two read fine under the answer; many (say, a basket of failed tickers) wait behind one line.
          return (
            <div className="mt-2 w-full px-0.5">
              {entries.length <= 2 ? list : (
                <>
                  <button
                    onClick={() => setNoticesOpen((v) => !v)}
                    aria-expanded={noticesOpen}
                    className={cn('inline-flex min-h-7 items-center gap-2 text-[length:var(--ds-text-sm)] hover:text-[var(--ds-ink)]', MUTED, RADIUS_CONTROL, DENSITY.coarse, FOCUS_RING)}
                  >
                    <Info aria-hidden className="size-4 shrink-0" />
                    <span>{entries.length} notices</span>
                    {noticesOpen ? <ChevronUp aria-hidden className="size-4" /> : <ChevronDown aria-hidden className="size-4" />}
                  </button>
                  {noticesOpen ? <div className="mt-1">{list}</div> : null}
                </>
              )}
            </div>
          );
        })()}

        {showRow && (
          // One quiet row of the actions people actually use; everything else lives in "More". On desktop it fades in
          // on hover, in the space between two turns, except under the newest answer where it stays put. A field that opened in
          // it ("What went wrong?") needs more than that space: the row then takes its own place.
          <div data-turn-actions="" className={cn('flex w-full flex-wrap items-center gap-x-1 [container-type:inline-size] gap-y-1 text-[length:var(--ds-text-xs)] text-[var(--ds-muted)] sm:gap-x-2 coarse:-mb-3', isLast ? 'mt-1' : 'hover-reveal absolute left-0 top-full has-[textarea]:static has-[textarea]:mt-1 coarse:static coarse:mt-1')}>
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
              <button onClick={onRegenerate} disabled={busy} className={`${REPLY_ACTION} disabled:opacity-40`} title="Retry answer" aria-label="Retry answer">
                <RefreshCw className="size-3.5" /> <ActionLabel>Retry</ActionLabel>
              </button>
            )}
            {hasWords && <ReadReplyAloud text={words} resetKey={activeVariant} autoPlay={autoSpeak} />}
            <Menu open={branchOpen} onOpenChange={setBranchOpen}>
              <MenuTrigger asChild>
                <button className={REPLY_ACTION} title="More actions" aria-label="More actions">
                  <MoreHorizontal className="size-3.5" /> <ActionLabel>More</ActionLabel>
                </button>
              </MenuTrigger>
              <MenuContent side="top" align="start">
                <MenuItem onSelect={downloadMarkdown}><Download /> Download as Markdown</MenuItem>
                {codeBlocks.length > 1 && <MenuItem onSelect={() => void downloadZip()}><FileArchive /> Download {codeBlocks.length} files (.zip)</MenuItem>}
                {codeBlocks.length > 1 && openPanel && (
                  <MenuItem
                    onSelect={() => {
                      const { files, template } = buildPlaygroundFiles(codeBlocks);
                      openPanel({ type: 'playground', data: { files, template, title: 'Playground' } });
                    }}
                  >
                    <Play /> Open in playground
                  </MenuItem>
                )}
                {onKeep && <KeepItem kept={kept} onKeep={onKeep} />}
                {onBranch && (
                  <>
                    <MenuSeparator />
                    <MenuItem onSelect={() => onBranch(false)}><GitBranch /> Branch from here</MenuItem>
                    <MenuItem onSelect={() => onBranch(true)}><Cpu /> Branch with another model…</MenuItem>
                  </>
                )}
              </MenuContent>
            </Menu>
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
