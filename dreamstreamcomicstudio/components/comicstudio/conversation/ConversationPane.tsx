// The conversation column: messages + live cards, the activity line and the docked
// composer. Auto-scrolls while the user is at the bottom; if they scrolled up to read,
// new content waits behind a "Jump to latest" button instead of yanking them down, and the button
// says what arrived ("Your pages are ready", runNews.ts).
// An answer taller than the view is read from its first line: once that line reaches the top it stays there, and the
// person scrolls on (§ One calm reply). Only a new answer lands so, and once: a comic opened again starts at the latest.
// Sending a message, or a tap here that starts paid work, brings the chat back to the latest.
// Words, the composer and the mark beside them share one centred measure; cards of pictures grow past it evenly
// (measure.ts). The list fades out at both edges, and the button sits where it has faded, never over a line.
//
// The v5 shell keeps this pane mounted (hidden + inert) when phones show the board, so scroll
// position and the composer draft survive; `replaceList` stays for compatibility only.
// Keyboard-safe: the bottom inset follows --sa-bottom-eff (0 while the keyboard is up), and a
// pinned conversation stays pinned when the keyboard opens or closes.
//
// Live queue (agent-editor plan §3 A1; only while the controller carries `queue`): "Up next" sits under the activity
// line. Q-SETTLE: the latest reply's chips are live only while it is the newest ask and unanswered, so they go the
// moment the creator sends anything (a typed message, a tapped text chip, a question's answer) — with or without the
// queue. While a run holds the turn with nothing sent (plan_pages), a text chip queues into Up next (NextStepChips).
//
// Settled cards (PROGRAM3 SETTLE-UI; this file is granted for the settle index and prop wiring only): while
// SETTLED_CARDS is on for this viewer (shared/comic/settle.ts settledCardsOn: admins first), the pane builds one settle
// index per doc revision — with this tab's sending message, the outage cards whose "wait and retry" is waiting, and
// whether the director is working — and hands it to every reply, so a card the chat has moved past renders as one
// line with no controls. The rows are memoised (PF-7a) over a controller kept while only the drafts change, and the
// entrance baseline is seeded on the first render of each doc (MO-2: stored messages never rise in again).

import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import { FOCUS_RING, GLASS_STRONG, HAIRLINE, SCALE_IN, SHADOW_SOFT, TRANSITION, WRAP_TEXT } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { buildSettleIndex, settledCardsOn } from '../../../shared/comic/settle';
import type { ComicStudioController } from '../useStudio';
import { conversationEntries } from '../studioReducer';
import { useVisitFrom } from './useVisitFrom';
import { ActivityLine, ellipsize } from './ActivityLine';
import { RunAnnouncer } from './RunAnnouncer';
import { DirectorDraftControl } from './DirectorDraftControl';
import { QueuedMessages } from './QueuedMessages';
import { composeInStudio } from './composerBus';
import { EmptyConversation } from './EmptyConversation';
import { StartedConversation, comicUnderWay } from './StartedConversation';
import { AssistantMessageRow, DirectorMark, GutterMark, assistantRowEmpty, PendingMessageRow, UserMessageRow, seedEntrances, useRowStudio } from './MessageItem';
import { ART_MEASURE, MEASURE, logFade } from './measure';
import { bookTint } from '../breakdown/bookTint';
import { rateableReplyIds } from './replyRating';
import { StudioComposer, type ComposerSeed, type StudioComposerHandle } from './StudioComposer';
import { ResumeLine, SavedByEditorNote, StudioErrorBanner, StudioNoticeToast } from './StudioNotices';
import { AgentThinking } from '../../studio/kit/streamMotion';
import { subscribeKeyboardInset } from '../mobile/useKeyboardInset';
import type { ActivityItem } from '../types';
import { cx } from './ui';
import { isSpendAction, type StudioAction } from '../../../shared/comic/ops';
import type { NextStep } from '../../../shared/comic/doc';
import { newsWords, runOfMessage } from './runNews';
import { approveBelow, revealApproval } from './revealApproval';
import { prefersReducedMotion } from '../../ds/useReducedMotion';
import { useVoice } from '../voice/useVoice';

const NEAR_BOTTOM_PX = 96;
/** The air above an answer's first line when it is held at the top (past the log's soft edge, measure.ts logFade). */
const FIRST_LINE_GAP_PX = 32;
/** The longest a smooth scroll to the latest takes. */
const TRAVEL_MS = 1000;

/** A tap that starts, or carries on, work that costs: the chat follows it. */
const startsPaidWork = (action: StudioAction): boolean =>
  isSpendAction(action) || action.type === 'approve_gate' || action.type === 'approve_work_plan' || action.type === 'resume_work_plan';

/**
 * The one live line while the reply is on its way (work-receipts.md): what the Director is doing right now ("Updating
 * the cast…"), else "Thinking…". Only the turn's own steps count (`source: 'director'`): a plan's drawing in the
 * background stays on the docked ActivityLine, never here. The steps themselves land in the reply's receipt (Details:
 * Done / Couldn’t finish), so no step list waits here.
 */
export function DirectorProgress({ activity }: { activity: ActivityItem[] }) {
  const now = [...activity].reverse().find((step) => step.source === 'director' && step.phase === 'start' && step.label.trim());
  return (
    <div className="relative min-w-0" data-director-progress="">
      <GutterMark />
      <div className={cx(MEASURE, 'min-w-0 [overflow-wrap:anywhere]')}>
        <AgentThinking label={now ? ellipsize(now.label) : 'Thinking…'} />
      </div>
    </div>
  );
}

export interface ConversationPaneProps {
  studio: ComicStudioController;
  /** Shown in place of the message list (mobile Board view); the composer stays docked. */
  replaceList?: React.ReactNode;
  /** Extra content just above the composer (e.g. the mobile "3 pages rendering · View" pill). */
  aboveComposer?: React.ReactNode;
  className?: string;
  /**
   * Pad the composer dock by the bottom safe area (default true). The phone shell turns it off
   * because its tab bar owns that inset.
   */
  insetBottom?: boolean;
  /** The composer's imperative handle, for the shell ("Ask the Director…" focuses it in-gesture). */
  composerApiRef?: React.Ref<StudioComposerHandle>;
  /**
   * Phones with the board hidden: the activity line's status opens the board (one status row instead
   * of the line plus a "N pages rendering · View" pill).
   */
  onViewActivity?: () => void;
  initialIdea?: ComposerSeed;
  onInitialIdeaConsumed?: (id: string) => void;
  /** Brings a waiting step into view for the shell (the stage strip's "Next: review the estimate / follow the Director"). */
  revealApiRef?: React.Ref<ConversationRevealHandle>;
}

/** What the conversation can bring into view: the open approval card, or the Director's draft control. */
export type ConversationRevealTarget = 'approval' | 'draft';
export interface ConversationRevealHandle {
  /**
   * Scrolls the target into view and moves focus to it, so a keyboard or screen-reader user lands on it: the newest open
   * approval card (focus on the card, never on its Approve), or the latest message with focus on the draft control.
   */
  reveal: (target: ConversationRevealTarget) => void;
}

/** Messages before the last few skip offscreen rendering (`content-visibility: auto`). */
const CV_KEEP_LIVE = 6;

const assignRef = <T,>(ref: React.Ref<T> | undefined, value: T | null) => {
  if (!ref) return;
  if (typeof ref === 'function') ref(value);
  else (ref as React.MutableRefObject<T | null>).current = value;
};

/**
 * The conversation's rows as the chat renders them, for every surface that shows them (the chat pane, and the phone's
 * ask sheet under the Director Dock; dr-dock): the entries with their streaming drafts, the settle index, the rating
 * set, the latest user message, the turn's thinking line. One model, so the two never render a message differently.
 */
export const useConversationRows = (studio: ComicStudioController) => {
  const { doc, drafts, pendingMessage, messageBusy } = studio;
  const entries = useMemo(() => conversationEntries(doc, drafts), [doc, drafts]);
  // MO-2: the newest message present on this doc's first render is history; only newer ones rise in.
  seedEntrances(doc?.id, doc?.conversation);
  const docKey = doc?.id;
  // PF-7a: the rows see a controller that keeps its identity while only the streaming drafts change.
  const rowStudio = useRowStudio(studio);
  // Settled cards: one index per doc revision and this tab's sending message (a waiting "Wait and retry" is on its card).
  const settleOn = settledCardsOn(studio.caps?.admin);
  const working = !!studio.busy || messageBusy;
  // A question asked before this visit to an already published comic is over (questionVisit.ts).
  const visitFrom = useVisitFrom(doc);
  const settles = useMemo(
    () => (settleOn && doc ? buildSettleIndex(doc, { pending: pendingMessage, working, visitFrom }) : undefined),
    [settleOn, doc, pendingMessage, working, visitFrom]
  );
  const latestUserId = useMemo(() => {
    if (!settleOn || pendingMessage?.status === 'sending') return undefined;
    const list = doc?.conversation || [];
    for (let i = list.length - 1; i >= 0; i -= 1) if (list[i]?.role === 'user') return list[i].id;
    return undefined;
  }, [settleOn, doc?.conversation, pendingMessage?.status]);
  // Drafts for replies the server hasn't committed yet render after the pending bubble.
  const committed = useMemo(() => new Set((doc?.conversation || []).map((m) => m.id)), [doc?.conversation]);
  const docEntries = entries.filter((e) => committed.has(e.msg.id));
  const orphanDrafts = entries.filter((e) => !committed.has(e.msg.id));
  const isEmpty = !!doc && !doc.conversation.length && !pendingMessage && !orphanDrafts.length;

  // Rate a reply: the Director's answers to what the person sent carry the thumbs (the newest always shows them).
  const rateable = useMemo(() => {
    const ids = rateableReplyIds(doc?.conversation);
    return { ids: new Set(ids), latest: ids[ids.length - 1] };
  }, [doc?.conversation]);

  const lastEntry = entries[entries.length - 1];
  const lastAssistantId = [...entries].reverse().find((e) => e.msg.role === 'assistant')?.msg.id;
  const streamingSomething = Object.keys(drafts).length > 0;
  const showThinking = messageBusy && !streamingSomething && (!lastEntry || lastEntry.msg.role === 'user' || !!pendingMessage);
  return { entries, docEntries, orphanDrafts, isEmpty, docKey, rowStudio, settleOn, settles, latestUserId, rateable, lastEntry, lastAssistantId, showThinking };
};

export type ConversationRowsModel = ReturnType<typeof useConversationRows>;

/**
 * The rows themselves: the committed messages (from `from`, an index into the model's docEntries), this tab's message on
 * its way, replies streaming before the server commits them, and the turn's thinking line. `composer` is the box a
 * failed message comes back to (Edit).
 */
export const ConversationRows: React.FC<{
  studio: ComicStudioController;
  model: ConversationRowsModel;
  composer: () => StudioComposerHandle | null;
  from?: number;
}> = ({ studio, model, composer, from = 0 }) => {
  const { pendingMessage, messageBusy } = studio;
  const { docEntries, orphanDrafts, docKey, rowStudio, settleOn, settles, latestUserId, rateable, lastEntry, lastAssistantId, showThinking } = model;
  const start = Math.max(0, Math.min(from, docEntries.length));
  return (
    <>
      {docEntries.slice(start).map(({ msg, draft }, j) => {
        const i = start + j;
        const streaming = !!draft && messageBusy;
        const showSuggestions = msg.id === lastAssistantId && lastEntry?.msg.id === msg.id && !messageBusy && !pendingMessage;
        // Q-SETTLE: a reply that renders nothing (only a question the chat moved past) takes no slot at all — no
        // gap, and no offscreen wrapper holding room for it.
        if (msg.role === 'assistant' && assistantRowEmpty(msg, { draft, streaming, settles, showSuggestions, doc: studio.doc })) return null;
        const item =
          msg.role === 'user' ? (
            <UserMessageRow msg={msg} studio={rowStudio} docKey={docKey} latest={settleOn ? msg.id === latestUserId : undefined} />
          ) : (
            <AssistantMessageRow
              msg={msg}
              draft={draft}
              streaming={streaming}
              showSuggestions={showSuggestions}
              studio={rowStudio}
              settles={settles}
              docKey={docKey}
              rating={rateable.ids.has(msg.id) ? (msg.id === rateable.latest ? 'latest' : 'older') : undefined}
              older={msg.id !== lastAssistantId && msg.id !== rateable.latest}
            />
          );
        // Older messages skip rendering while offscreen (cheap on long conversations). One wrapper for every row,
        // only its class changing, so a row that grows older is never mounted again (its rating, a note being
        // written and any other state inside it stay).
        return (
          <div key={msg.id} className={i < docEntries.length - CV_KEEP_LIVE ? 'cv-auto min-w-0' : 'min-w-0'}>
            {item}
          </div>
        );
      })}
      {pendingMessage && (
        <PendingMessageRow
          key={pendingMessage.id}
          id={pendingMessage.id}
          at={pendingMessage.at}
          docKey={docKey}
          text={pendingMessage.text}
          attachments={pendingMessage.attachments}
          urlFor={studio.urlFor}
          status={pendingMessage.status}
          error={pendingMessage.error}
          onRetry={pendingMessage.status === 'failed' ? studio.retryPendingMessage : undefined}
          onEdit={
            pendingMessage.status === 'failed'
              ? () => {
                  // The whole message comes back to the box, after any draft (G20): its words, and its photos
                  // and files, before the failed bubble goes.
                  const box = composer();
                  if (box?.restore) {
                    box.restore({
                      text: pendingMessage.text,
                      attachments: pendingMessage.attachments,
                      inboxPaths: pendingMessage.inboxPaths,
                      attachmentTargets: pendingMessage.attachmentTargets
                    });
                  } else composeInStudio({ text: pendingMessage.text, append: true });
                  studio.dismissPendingMessage();
                }
              : undefined
          }
          onDismiss={pendingMessage.status === 'failed' ? studio.dismissPendingMessage : undefined}
        />
      )}
      {orphanDrafts.map(({ msg, draft }) => (
        <AssistantMessageRow key={msg.id} msg={msg} draft={draft} streaming={messageBusy} studio={rowStudio} docKey={docKey} uncommitted />
      ))}
      {showThinking && <DirectorProgress activity={studio.activity} />}
    </>
  );
};

export const ConversationPane: React.FC<ConversationPaneProps> = ({ studio: given, replaceList, aboveComposer, className, insetBottom = true, composerApiRef, onViewActivity, initialIdea, onInitialIdeaConsumed, revealApiRef }) => {
  // Every row of the chat acts through this: a tap that starts paid work brings the chat back to the latest first, so the
  // run and its result arrive in view.
  const followRef = useRef<() => void>(() => undefined);
  const { act: givenAct, runNextStep: givenStep } = given;
  const act = useCallback<typeof givenAct>(
    (action) => {
      if (startsPaidWork(action)) followRef.current();
      return givenAct(action);
    },
    [givenAct]
  );
  const runNextStep = useCallback(
    (step: NextStep) => {
      if (step?.action && startsPaidWork(step.action)) followRef.current();
      return givenStep(step);
    },
    [givenStep]
  );
  const studio = useMemo(() => ({ ...given, act, runNextStep }), [given, act, runNextStep]);
  const { doc, drafts, pendingMessage, messageBusy } = studio;
  // The young and simple voices start from three picture starters (KID-3, EmptyConversation `pictures`).
  const { voice } = useVoice(studio);
  const calmVoice = voice === 'young' || voice === 'simple';
  const sectionRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<StudioComposerHandle | null>(null);
  const setComposer = useCallback(
    (handle: StudioComposerHandle | null) => {
      composerRef.current = handle;
      assignRef(composerApiRef, handle);
    },
    [composerApiRef]
  );
  const pinnedRef = useRef(true);
  const lastReplyRef = useRef<string | null>(null);
  /** Where an answer was put with its first line at the top: our own scroll there never counts as "at the bottom". */
  const heldAt = useRef<number | null>(null);
  /** Until when the chat may still be scrolling itself to the latest (0: it isn't). The person's own scroll ends it. */
  const travelUntil = useRef(0);
  const [pinned, setPinned] = useState(true);
  /** Something is scrolled past the top edge (it fades there instead of being cut through). */
  const [scrolled, setScrolled] = useState(false);
  /** An open Approve waits under the bottom edge: the arrow says so and goes to it. */
  const [priceBelow, setPriceBelow] = useState(false);
  const lookForPrice = useCallback(() => setPriceBelow(!!scrollRef.current && approveBelow(scrollRef.current)), []);

  const rows = useConversationRows(studio);
  const { entries, isEmpty, lastEntry, showThinking } = rows;
  /** The book's own colours, for every picture still loading in the log. */
  const art = bookTint(doc);

  // ── Scrolling ──────────────────────────────────────────────────────────────

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollRef.current;
    if (!el) return;
    if (smooth && typeof el.scrollTo === 'function') {
      travelUntil.current = Date.now() + TRAVEL_MS;
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    } else el.scrollTop = el.scrollHeight;
    heldAt.current = null;
    pinnedRef.current = true;
    setPinned(true);
  }, []);

  followRef.current = () => scrollToBottom(!prefersReducedMotion());

  const endTravel = () => {
    travelUntil.current = 0;
  };
  /** Answers that never land by themselves (again): the ones already here when the comic opened, and each one once. */
  const landed = useRef<{ comic?: string; ids: Set<string> }>({ ids: new Set() });
  if (doc && landed.current.comic !== doc.id) landed.current = { comic: doc.id, ids: new Set(doc.conversation.map((m) => m.id)) };

  /** Keeps a pinned chat on the latest; an answer that no longer fits the view is held at its first line instead. */
  const keepPlace = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (!pinnedRef.current) {
      // Held at an answer's first line while more of it lands below: the arrow shows once there is something to go to.
      if (heldAt.current !== null) setPinned(el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX);
      return;
    }
    const id = lastReplyRef.current;
    if (id && el.clientHeight > 0 && !landed.current.ids.has(id)) {
      const replies = contentRef.current?.querySelectorAll<HTMLElement>('[data-reply]');
      const newest = replies?.[replies.length - 1];
      const row = newest?.dataset.reply === id ? newest : undefined;
      const top = row ? row.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - FIRST_LINE_GAP_PX : -1;
      const bottom = el.scrollHeight - el.clientHeight;
      if (row && bottom > top + 1) {
        landed.current.ids.add(id);
        el.scrollTop = Math.max(0, top);
        heldAt.current = el.scrollTop;
        pinnedRef.current = false;
        setPinned(bottom - el.scrollTop < NEAR_BOTTOM_PX);
        return;
      }
    }
    el.scrollTop = el.scrollHeight;
    setPinned(true);
  }, []);
  const stick = useCallback(() => {
    keepPlace();
    lookForPrice();
  }, [keepPlace, lookForPrice]);
  // An approval opened, answered or replaced while the person reads elsewhere.
  useLayoutEffect(lookForPrice, [doc, replaceList, lookForPrice]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    // On its way to the latest by itself (a smooth scroll): passing older messages is not the person reading them.
    if (!near && Date.now() < travelUntil.current) return;
    travelUntil.current = 0;
    const held = heldAt.current !== null && Math.abs(el.scrollTop - heldAt.current) < 2;
    if (!held) heldAt.current = null;
    pinnedRef.current = near && !held;
    setPinned(near);
    setScrolled(el.scrollTop > 4);
    lookForPrice();
  };

  // What arrived while the person reads further up: the arrow says it. A run that was drawing and is done now counts too
  // (its message is rewritten in place). Back at the latest, or once they are there, it is a plain arrow again.
  const lastMsg = lastEntry?.msg;
  lastReplyRef.current = lastMsg?.role === 'assistant' ? lastMsg.id : null;
  const lastRun = useMemo(() => runOfMessage(doc, lastMsg), [doc, lastMsg]);
  const seen = useRef<{ comic?: string; id?: string; drawing: boolean }>({ drawing: false });
  const [news, setNews] = useState<string | null>(null);
  useLayoutEffect(() => {
    const before = seen.current;
    const drawing = !!lastRun?.busy;
    seen.current = { comic: doc?.id, id: lastMsg?.id, drawing };
    if (!lastMsg || before.comic !== doc?.id) {
      setNews(null);
      return;
    }
    const same = before.id === lastMsg.id;
    // The result of a run is something new to read, also in a message that was here when the comic opened.
    const ended = same && before.drawing && !drawing;
    if (ended && heldAt.current === null) landed.current.ids.delete(lastMsg.id);
    if (pinned) {
      setNews(null);
      if (ended) stick();
    } else if (ended ? heldAt.current === null : !same && lastMsg.role === 'assistant' && !drawing) setNews(newsWords(doc, lastMsg));
    else if (!same) setNews(null);
  }, [doc, lastMsg, lastRun, pinned, stick]);

  const draftLength = Object.values(drafts).reduce((n, t) => n + t.length, 0);
  const lastCards = lastEntry?.msg.cards?.length || 0;
  const signature = `${entries.length}|${draftLength}|${lastCards}|${pendingMessage?.id || ''}|${showThinking}`;

  // Stick to the bottom while pinned. The empty state is a welcome, not a log: it starts at the top
  // (scrolling it "to the bottom" hid the heading on short phones — visualqa P2-1).
  useLayoutEffect(() => {
    if (pinnedRef.current && !isEmpty) stick();
  }, [signature, stick, isEmpty]);

  // The keyboard opening/closing resizes the log: keep a pinned conversation on the latest message.
  // Subscribed directly (it also keeps --app-h/--kb written while the pane is mounted): re-rendering
  // every message on each frame of the keyboard animation would make typing janky on a phone.
  const isEmptyRef = useRef(isEmpty);
  isEmptyRef.current = isEmpty;
  useEffect(
    () =>
      subscribeKeyboardInset(() => {
        if (!isEmptyRef.current) stick();
      }),
    [stick]
  );

  // Sending always brings the conversation back to the latest.
  useEffect(() => {
    if (pendingMessage?.status === 'sending') scrollToBottom(true);
  }, [pendingMessage?.id, pendingMessage?.status, scrollToBottom]);

  // Images and cards change height after mount — keep pinned content pinned. Not the empty state: its welcome loading
  // in (starters, the ways in) must not carry a new comic past its heading.
  useEffect(() => {
    const content = contentRef.current;
    if (!content || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (!isEmptyRef.current) stick();
    });
    ro.observe(content);
    return () => ro.disconnect();
  }, [replaceList, stick]);

  // Back from the board view (mobile): land at the latest message.
  useEffect(() => {
    if (!replaceList && !isEmpty) scrollToBottom();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replaceList, scrollToBottom]);

  useImperativeHandle(
    revealApiRef,
    () => ({
      reveal: (target) => {
        const root = sectionRef.current;
        if (!root) return;
        if (target === 'approval' && revealApproval(root)) return;
        scrollToBottom(!prefersReducedMotion());
        root.querySelector<HTMLElement>('[data-draft-control]')?.focus({ preventScroll: true });
      }
    }),
    [scrollToBottom]
  );

  // ── Drop anywhere on the conversation ──────────────────────────────────────

  const onDragOver = (e: React.DragEvent) => {
    if (Array.from(e.dataTransfer?.types || []).includes('Files')) e.preventDefault();
  };
  const onDrop = (e: React.DragEvent) => {
    if (e.defaultPrevented || !e.dataTransfer?.files?.length) return;
    e.preventDefault();
    composerRef.current?.addFiles(e.dataTransfer.files);
  };

  // The arrow back down: what is new, else the price that waits there, else just the latest.
  const toPrice = !news && priceBelow;
  const arrowWords = news ?? (toPrice ? 'See the price' : null);

  return (
    <section ref={sectionRef} aria-label="Conversation" className={cx('relative flex h-full min-h-0 w-full flex-col', className)} onDragOver={onDragOver} onDrop={onDrop}>
      {doc && !replaceList && <DirectorDraftControl key={doc.id} studio={studio} readComposerDraft={() => composerRef.current?.readDraft?.() ?? ''} />}
      {replaceList ? (
        <div className="min-h-0 flex-1 overflow-hidden">{replaceList}</div>
      ) : (
        <div
          ref={scrollRef}
          onScroll={onScroll}
          onWheel={endTravel}
          onTouchMove={endTravel}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain [container-type:inline-size]"
          // Every picture in the log waits in the book's own colours, never in a blank box.
          style={{ maskImage: logFade({ scrolled, pinned }), ...(art ? ({ '--ds-art': art } as React.CSSProperties) : {}) }}
        >
          <div
            ref={contentRef}
            role="log"
            aria-label="Messages"
            aria-live="polite"
            aria-relevant="additions"
            className="flex min-h-full w-full min-w-0 flex-col px-4 pb-6 pt-5 sm:px-6"
          >
            <div className={cx(ART_MEASURE, 'flex min-w-0 flex-1 flex-col gap-6')}>
            {isEmpty ? (
              doc?.directorDraft && doc.directorDraft.status !== 'hands_on' ? (
                <div className="mx-auto my-auto w-full max-w-xl space-y-3 py-5">
                  <DirectorMark className="h-8 w-8" />
                  <h2 className="text-xl font-semibold tracking-tight text-[var(--ds-ink)]">Your story brief</h2>
                  <p className={`line-clamp-4 whitespace-pre-wrap text-sm leading-relaxed text-[var(--ds-muted)] ${WRAP_TEXT}`}>{doc.directorDraft.idea}</p>
                </div>
              ) : doc && comicUnderWay(doc) ? <StartedConversation doc={doc} disabled={messageBusy} />
              : <EmptyConversation onSend={(t) => void studio.send(t)} disabled={!doc || messageBusy} pictures={calmVoice} />
            ) : (
              <ConversationRows studio={studio} model={rows} composer={() => composerRef.current} />
            )}
            </div>
          </div>
        </div>
      )}

      <div className={cx('relative shrink-0 px-3 pt-0.5 sm:px-4', insetBottom ? 'pb-[max(0.75rem,var(--sa-bottom-eff,0px))]' : 'pb-2')} data-composer-dock>
        {!replaceList && (!pinned || toPrice) && (
          <div className="pointer-events-none absolute inset-x-0 bottom-full mb-1 flex justify-center">
            <button
              type="button"
              onClick={() => {
                if (toPrice) {
                  pinnedRef.current = false;
                  if (scrollRef.current && revealApproval(scrollRef.current)) return;
                }
                // Something new that is taller than the view is read from its first line; else the latest.
                pinnedRef.current = true;
                if (news && lastReplyRef.current) landed.current.ids.delete(lastReplyRef.current);
                if (news) stick();
                if (pinnedRef.current) scrollToBottom(!prefersReducedMotion());
              }}
              aria-label={news ? `${news}. Jump to latest` : (arrowWords ?? 'Jump to latest')}
              title={toPrice ? undefined : 'Jump to latest'}
              className={cn(
                'pointer-events-auto inline-flex h-9 items-center justify-center gap-1.5 rounded-full text-[13px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-raised)] coarse:h-11',
                arrowWords ? 'px-3.5' : 'w-9 coarse:w-11',
                GLASS_STRONG,
                HAIRLINE,
                SHADOW_SOFT,
                SCALE_IN,
                TRANSITION,
                FOCUS_RING
              )}
            >
              {arrowWords}
              <ArrowDown className="h-[18px] w-[18px]" aria-hidden />
            </button>
          </div>
        )}
        <div className={MEASURE}>
          {/* Calm, docked messages: the last error (tailored by its code), the undo/redo notice and
              the "done by the editor" savings line — never a silent studio. */}
          <ResumeLine studio={studio} className="mb-1" />
          <StudioErrorBanner studio={studio} className="mb-2" />
          <StudioNoticeToast studio={studio} className="mb-2" />
          <SavedByEditorNote studio={studio} className="mb-1" />
          <RunAnnouncer doc={doc} />
          {/* The turn's own live line in view in the list: the docked line leaves its steps to it (one place per step). */}
          <ActivityLine studio={studio} className="mb-0.5" onView={onViewActivity} turnInView={showThinking && !replaceList && pinned} />
          <QueuedMessages studio={studio} className="mb-1.5" />
          {aboveComposer}
          <StudioComposer studio={studio} apiRef={setComposer} initialIdea={initialIdea} onInitialIdeaConsumed={onInitialIdeaConsumed} />
        </div>
      </div>
    </section>
  );
};
