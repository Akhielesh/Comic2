import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AlertTriangle, Bot, BookmarkPlus, Check, LogIn, RotateCcw, Send, Sparkles, Square, X } from 'lucide-react';
import { AssistantLimitInfo, UniversalAssistantContext } from '../apiTypes';
import { DictationButton } from './chat/DictationButton';
import { ReadReplyAloud } from './chat/ReadReplyAloud';
import { MessageCard } from './MessageCard';
import { queryUniversalAssistant } from '../services/geminiService';
import { assistantFailure } from '../services/assistantErrors';
import {
  assistantHistoryOf,
  assistantThreadKey,
  clearAssistantThread,
  markStopped,
  readAssistantThread,
  updateAssistantThread,
  useAssistantThread,
  withoutItems,
  type AssistantThreadItem
} from '../services/assistantThread';
import { saveReplyToStory, storyTargetOf } from '../services/assistantStory';
import { assistantSeesProject } from '../services/assistantChrome';
import { useComposerDraft } from '../services/composerDrafts';
import { identityKey } from '../services/sessionIdentity';
import { Project } from '../types';
import { assistantProjectSnapshot, summarizeAllProjects, summarizeProject } from '../services/assistantContext';
import { isStudioV4Project } from '../services/studioDeepLink';
import { refreshAllowanceStatus } from '../services/usageAllowance';
import { costContextFromAllowance } from '../services/costDisplay';
import { loadArtifactsForProject } from '../services/db';
import { useAuth } from '../contexts/AuthContext';
import { captureError, captureEvent } from '../services/telemetry';
import { detectSentiment, submitFeedback } from '../services/feedback';
import { FeedbackButtons } from './feedback/FeedbackButtons';
import { cn } from '../lib/utils';
import { Button, IconButton, buttonClasses, isImeComposing, useReducedMotion } from './ds';
import {
  DENSITY,
  FADE_IN,
  FIELD,
  FOCUS_RING,
  MUTED,
  OVERLAY,
  RADIUS_CONTROL,
  RADIUS_PANEL,
  RADIUS_ROUND,
  RISE_IN,
  SECTION_ICON_TILE,
  STATUS_DOT,
  TONE_TEXT,
  WRAP_TEXT,
  Z
} from './chat/studioDesign';

/** A chat bubble: the panel radius with the corner nearest its speaker tucked to the small radius. */
const BUBBLE = `${RADIUS_PANEL} px-3.5 py-2.5`;

/**
 * A reply's actions (Listen, Save, ratings). Where there is hover (a mouse) they reveal on hover or focus to keep the
 * thread clean; a touch screen of any width always shows them. While its reply is read aloud (or the voice says it
 * cannot) the row stays, so Stop never hides under the pointer, and so does a line that says why a save did not go.
 */
const REPLY_ACTIONS =
  'mt-1 flex flex-wrap items-center gap-2 px-1 transition-opacity duration-[var(--ds-motion-medium)] ease-[var(--ds-ease)] motion-reduce:transition-none can-hover:opacity-0 can-hover:group-hover:opacity-100 can-hover:group-focus-within:opacity-100 can-hover:has-[[data-listen]_[aria-pressed=true]]:opacity-100 can-hover:has-[[data-listen]_[data-reading]]:opacity-100 can-hover:has-[[data-listen]_[role=status]]:opacity-100 can-hover:has-[[data-keep-shown]]:opacity-100';
/** A quiet text action under a bubble (Save, Ask again). */
const TEXT_ACTION = cn('inline-flex min-h-6 items-center gap-1 px-1 text-[11px] font-medium text-[var(--ds-ink)] underline-offset-2 hover:underline disabled:opacity-60 disabled:hover:no-underline', RADIUS_CONTROL, DENSITY.coarse, FOCUS_RING);

type UniversalAssistantProps = {
  currentView: string;
  /** App's last opened comic. It counts as the comic being talked about only on a view that shows it (assistantSeesProject). */
  activeProject?: Project;
  projects: Project[];
  /**
   * When set, a reply about a comic offers to save it into that comic (the comic on screen when it was asked, never one
   * opened later): a classic comic's story, written through this update, or a note for a Comic Studio comic's Director
   * (services/assistantStory.ts saveReplyToStory).
   */
  onUpdateProject?: (id: string, updater: (prev: Project) => Partial<Project>) => void;
  /** Sign in: offered under a bubble that says to (a guest's hourly limit, an ended sign-in). */
  onSignIn?: () => void;
  /** Hide the floating launcher (a reading surface: it would sit over the art). An open panel is not closed by it. */
  hideLauncher?: boolean;
};

const getArtifactSummary = (artifacts: Array<{ stage?: string; type?: string; model?: string }>) => {
  const byStage: Record<string, number> = {};
  const byType: Record<string, number> = {};
  artifacts.forEach((artifact) => {
    const stage = artifact.stage || 'unknown';
    const type = artifact.type || 'unknown';
    byStage[stage] = (byStage[stage] || 0) + 1;
    byType[type] = (byType[type] || 0) + 1;
  });
  return {
    total: artifacts.length,
    byStage,
    byType,
    lastPrompts: artifacts.slice(-5).map((artifact) => ({
      stage: artifact.stage,
      model: artifact.model
    }))
  };
};

const SUGGESTIONS: Array<{ label: string; prompt: string }> = [
  { label: 'Explain a concept', prompt: 'Explain how rainbows form in everyday language.' },
  // Usage is a share of the included usage (a percent left), never tokens or money: the assistant is told the same.
  { label: 'Usage & limits', prompt: 'How much of my usage is left, and how do limits work on my account?' },
  { label: 'Fix my API keys', prompt: 'Help me check and fix my API key configuration.' }
];

/** Three-dot typing indicator (chat-native, replaces the old "Processing..." chip). Holds still under reduced motion. */
const TypingDots: React.FC = () => (
  <div className={cn(BUBBLE, 'flex w-fit items-center gap-1 rounded-bl-[var(--ds-radius-sm)] border border-[var(--ds-hairline)] bg-[var(--ds-canvas)]')} aria-label="Assistant is typing">
    {[0, 1, 2].map((i) => (
      <span
        key={i}
        className="size-1.5 rounded-full bg-[var(--ds-muted)] motion-safe:animate-bounce"
        style={{ animationDelay: `calc(${i} * var(--ds-motion-medium))` }}
      />
    ))}
  </div>
);

export const UniversalAssistant: React.FC<UniversalAssistantProps> = ({
  currentView,
  activeProject: lastOpenedProject,
  projects,
  onUpdateProject,
  onSignIn,
  hideLauncher = false
}) => {
  // App keeps its last comic active after the person leaves it (New comic, Library, the editor's Back): only a comic on
  // screen is the one this chat is about, so a question asked on the dashboard never saves into a comic left behind.
  const activeProject = assistantSeesProject(currentView) ? lastOpenedProject : undefined;
  const { user } = useAuth();
  const reducedMotion = useReducedMotion();
  const [isOpen, setIsOpen] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  // The question being written is a draft for this identity (G20; services/composerDrafts.ts): a visit to Chat or a
  // comic, or a reload, keeps it, as the thread is kept; a sign-out drops it with the thread.
  const draftOwner = identityKey(user?.id);
  const inputScope = React.useMemo(() => ({ owner: draftOwner, surface: 'assistant' as const, id: 'thread' }), [draftOwner]);
  const inputDraft = useComposerDraft(inputScope);
  const input = inputDraft.draft.text;
  const setInput = inputDraft.setText;
  const dictationBase = useRef('');
  const insertDictation = (spoken: string) => setInput([dictationBase.current, spoken].filter(Boolean).join(' '));
  const [shareWorkspace, setShareWorkspace] = useState(false);
  // The thread outlives this component (services/assistantThread.ts): a visit to Chat or a comic, or a reload, keeps it.
  const threadKey = assistantThreadKey(user?.id);
  const [thread, updateThread] = useAssistantThread(threadKey);
  const messages = thread.items;
  /** Why a reply could not be saved, by reply (shown in its action row; a later save or a fresh start clears it). */
  const [saveNotes, setSaveNotes] = useState<Record<string, string>>({});
  const [lastLimitInfo, setLastLimitInfo] = useState<AssistantLimitInfo | undefined>(undefined);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const isAuthenticated = !!user;
  /** The question on its way: its request, its bubble and the thread it belongs to. */
  const pending = useRef<{ controller: AbortController; questionId: string; key: string } | null>(null);
  // Leaving the page with a reply on its way: the request is cancelled and the question says "Stopped" in place, so the
  // thread never waits for an answer that cannot come (and a late answer is dropped).
  useEffect(() => () => {
    const left = pending.current;
    if (!left) return;
    pending.current = null;
    left.controller.abort();
    updateAssistantThread(left.key, (t) => markStopped(t, left.questionId));
  }, []);

  useEffect(() => {
    const updateIsMobile = () => setIsMobile(window.innerWidth < 640);
    updateIsMobile();
    window.addEventListener('resize', updateIsMobile);
    return () => window.removeEventListener('resize', updateIsMobile);
  }, []);

  // The latest bubble is in view. Opening the panel lands on it at once (a thread kept from another page can be long, and
  // the panel never glides down all of it); a new bubble glides in, and under reduced motion it is there at once too.
  const openSettled = useRef(false);
  useEffect(() => {
    if (!isOpen) {
      openSettled.current = false;
      return;
    }
    const glide = openSettled.current && !reducedMotion;
    openSettled.current = true;
    messagesEndRef.current?.scrollIntoView({ behavior: glide ? 'smooth' : 'auto' });
  }, [messages, isOpen, isSending, reducedMotion]);

  useEffect(() => {
    if (isOpen && !isMobile) inputRef.current?.focus();
  }, [isOpen, isMobile]);

  const buildContext = async (): Promise<UniversalAssistantContext> => {
    const base: UniversalAssistantContext = { view: currentView };
    if (!isAuthenticated || !shareWorkspace) return base;

    const [activeSummary, allSummaries, artifacts, allowance] = await Promise.all([
      activeProject ? summarizeProject(activeProject) : Promise.resolve(undefined),
      summarizeAllProjects(projects.slice(0, 12)),
      activeProject ? loadArtifactsForProject(activeProject.id) : Promise.resolve([]),
      // Read on this send (never polled), only when there is a project cost to decide about.
      activeProject ? refreshAllowanceStatus() : Promise.resolve(null)
    ]);

    // A comic's cost is money: sent only when the usage status positively says no limit applies (an admin, an
    // exempt account). Governed people, and a status that is unknown, never send it (the server drops it too).
    const showCost = !costContextFromAllowance(allowance).governed;
    // A Comic Studio (v4) comic has no classic panels: its pages travel in its summary and snapshot instead.
    const studioActive = !!activeProject && isStudioV4Project(activeProject);
    const classicActive = activeProject && !studioActive ? activeProject : undefined;
    const generatedPanels = classicActive
      ? classicActive.state.panels.filter((panel) => !!panel.imageId || !!panel.imageUrl).length
      : undefined;

    // The classic report counts the mirror's panels (always 0 for a v4 comic) and its images (only the cover thumbnail):
    // beside "3 of 8 pages drawn" they would read as an empty comic, so a v4 comic sends neither.
    const storage = studioActive
      ? { artifactsCount: activeSummary?.storage?.artifactsCount, indexedDb: activeSummary?.storage?.indexedDb }
      : activeSummary?.storage;

    return {
      ...base,
      reportSummary: activeSummary ? {
        ...(showCost ? { cost: activeSummary.cost } : {}),
        storage,
        aiUsage: {
          totalArtifacts: activeSummary.artifacts
        }
      } : undefined,
      artifactSummary: getArtifactSummary(artifacts),
      panelPlanSummary: classicActive ? {
        plannedPanels: classicActive.state.panels.length,
        generatedPanels,
        textLayout: classicActive.state.textLayout
      } : undefined,
      allProjectsSummary: allSummaries,
      projectSnapshot: activeProject ? assistantProjectSnapshot(activeProject) : undefined,
      appSnapshot: {
        view: currentView,
        totalProjects: projects.length,
        generatingProjects: projects
          .filter((project) => project.state.generationStatus?.isActive)
          .map((project) => ({ id: project.id, name: project.name })),
        lastUpdatedProject: projects[0]
          ? { id: projects[0].id, name: projects[0].name, updatedAt: projects[0].updatedAt }
          : undefined
      }
    };
  };

  const handleSend = async (overrideText?: string) => {
    const message = (overrideText ?? input).trim();
    if (!message || isSending || pending.current) return;
    const controller = new AbortController();
    const questionId = crypto.randomUUID();
    const key = threadKey;
    pending.current = { controller, questionId, key };

    // The comic open now: the question and its reply carry it, so a save lands there even after another comic opens.
    const projectId = activeProject?.id;
    // What the model hears again: answered pairs only (never the app's own bubbles or a question that got none).
    const history = assistantHistoryOf(readAssistantThread(key).items).slice(-24);
    const question: AssistantThreadItem = { id: questionId, role: 'user', text: message, ...(projectId ? { projectId } : {}) };
    updateAssistantThread(key, (t) => ({
      items: [...t.items, question],
      ...(activeProject ? { project: { id: activeProject.id, name: activeProject.name } } : {})
    }));
    // A suggestion chip (or Try again) sends its own words — it must not eat a draft the user typed.
    if (overrideText === undefined) setInput('');
    setIsSending(true);

    // Record sentiment counts only. A private conversation is not a support transcript.
    const sentiment = detectSentiment(message);
    if (sentiment) {
      captureEvent({
        eventType: 'assistant_user_sentiment',
        severity: sentiment === 'frustrated' ? 'warn' : 'info',
        source: 'universal_assistant',
        surface: currentView,
        metadata: { sentiment }
      });
      void submitFeedback({
        targetType: 'universal_assistant',
        sentiment,
        source: 'universal_assistant',
        surface: currentView,
        metadata: { auto: true, view: currentView }
      });
    }

    try {
      const context = await buildContext();
      if (controller.signal.aborted) return;
      const response = await queryUniversalAssistant(message, history, context, { signal: controller.signal, expectedAccountId: user?.id });
      if (controller.signal.aborted) return;
      setLastLimitInfo(response.limitInfo);
      const text = response.text?.trim();
      const reply: AssistantThreadItem = text
        ? { id: crypto.randomUUID(), role: 'model', text, ...(response.policy?.offTopicBlocked ? { offTopicBlocked: true } : {}), ...(projectId ? { projectId } : {}) }
        : { id: crypto.randomUUID(), role: 'model', text: "I couldn't find an answer to that. Try asking another way.", local: 'error', retryText: message };
      updateAssistantThread(key, (t) => ({ ...t, items: [...t.items, reply] }));
    } catch (error) {
      if (controller.signal.aborted) return;
      // One calm bubble in the product's words (services/assistantErrors.ts): the server's own sentence when it is
      // human copy, never "check your API key", a reason code or a money figure. It is the app's own bubble, so the
      // model never hears it (or the question it answers) as history.
      const failure = assistantFailure(error);
      updateAssistantThread(key, (t) => ({
        ...t,
        items: [
          ...t.items,
          { id: crypto.randomUUID(), role: 'model', text: failure.text, local: failure.kind, ...(failure.retry ? { retryText: message } : {}) }
        ]
      }));
      captureError(error, {
        eventType: 'assistant_failed',
        source: 'universal_assistant',
        surface: currentView,
        metadata: { historyLength: history.length }
      });
    } finally {
      if (pending.current?.controller === controller) {
        pending.current = null;
        setIsSending(false);
      }
    }
  };

  /**
   * The control a person pressed went away with what it acted on (Stop turns back into Send, Try again leaves with its
   * note, Start fresh with the thread): focus goes to the question box, except on a phone, where it would pop the keyboard.
   */
  const focusBox = () => {
    if (!isMobile) inputRef.current?.focus();
  };

  /** Stop waiting for the reply: the request is cancelled and the question says "Stopped" in place. */
  const stopReply = () => {
    const current = pending.current;
    if (!current) return;
    pending.current = null;
    current.controller.abort();
    setIsSending(false);
    updateAssistantThread(current.key, (t) => markStopped(t, current.questionId));
    focusBox();
  };

  /** Try again / Ask again: the question (and the note under it) leave the thread, and the question goes again. */
  const askAgain = (dropIds: string[], text: string) => {
    if (isSending || pending.current) return;
    updateThread((t) => withoutItems(t, dropIds));
    focusBox();
    void handleSend(text);
  };

  const clearConversation = () => {
    pending.current?.controller.abort();
    pending.current = null;
    setIsSending(false);
    setShareWorkspace(false);
    clearAssistantThread(threadKey);
    setSaveNotes({});
    focusBox();
  };

  /** Where a reply saves: the comic it was asked about, if that comic is still here and can take it. */
  const saveTargetOf = (message: AssistantThreadItem) => {
    if (!onUpdateProject || message.role !== 'model' || message.local || message.offTopicBlocked || !message.projectId || !message.text.trim()) return null;
    const project = projects.find((p) => p.id === message.projectId);
    const kind = storyTargetOf(project);
    return project && kind ? { project, kind } : null;
  };

  const saveReply = (message: AssistantThreadItem, project: Project) => {
    if (!onUpdateProject) return;
    const outcome = saveReplyToStory({ project, accountId: user?.id, updateProject: onUpdateProject }, message.text);
    if (outcome === 'saved') {
      updateThread((t) => ({ ...t, items: t.items.map((m) => (m.id === message.id ? { ...m, saved: true } : m)) }));
      setSaveNotes(({ [message.id]: _gone, ...rest }) => rest);
    } else {
      setSaveNotes((notes) => ({
        ...notes,
        [message.id]: outcome === 'full'
          ? `There's already a lot waiting for the Director in ${project.name || 'this comic'}. Open it and send that first.`
          : outcome === 'too-long'
            ? "This reply is too long to keep for the Director. Copy the part you need into the comic's message box."
            : 'That comic is no longer here, so this could not be saved.'
      }));
    }
  };

  /** Sign in from a bubble that asks for it: the panel steps aside so it never sits over the sign-in form. */
  const signIn = () => {
    setIsOpen(false);
    onSignIn?.();
  };

  // The thread is about the comic its last question was asked in. When another comic is open now, say so (and offer a
  // fresh start): a reply about the first comic still saves into the first comic, never into this one.
  const threadProject = thread.project;
  const threadMovedOn = messages.length > 0 && !!threadProject && !!activeProject && activeProject.id !== threadProject.id;
  const threadProjectName = (threadProject && (projects.find((p) => p.id === threadProject.id)?.name || threadProject.name)) || 'another comic';

  const showEmptyState = messages.length === 0 && !isSending;
  // The footer counts a guest's questions this hour (5). A signed-in account's limit is its usage, which the usage
  // meter shows as a percent: its CT wallet figures are money and never shown here (the server drops them too).
  const guestRequestsLeft = lastLimitInfo?.scope === 'guest' && typeof lastLimitInfo.remaining === 'number' && typeof lastLimitInfo.limit === 'number'
    ? { remaining: lastLimitInfo.remaining, limit: lastLimitInfo.limit }
    : null;

  // Opaque Atlas panel (OVERLAY: the raised step, the overlay edge and shadow). Phones: a bottom sheet on the sheet
  // layer; from sm a floating panel bottom-left on the same layer, above the page chrome.
  const containerClassName = isMobile
    ? cn(OVERLAY, 'fixed inset-x-0 bottom-0 flex h-[78vh] flex-col overflow-hidden rounded-b-none', Z.sheet)
    : cn(OVERLAY, 'fixed bottom-6 left-6 flex h-[600px] max-h-[calc(100vh-3rem)] w-[400px] max-w-[calc(100vw-3rem)] flex-col overflow-hidden', Z.sheet);
  // Reduced motion: the launcher and the panel appear and leave without travelling or scaling.
  const pop = reducedMotion
    ? { initial: false as const, animate: { opacity: 1, scale: 1 }, exit: { opacity: 0 }, transition: { duration: 0 } }
    : { initial: { opacity: 0, scale: 0.6 }, animate: { opacity: 1, scale: 1 }, exit: { opacity: 0, scale: 0.6 }, transition: { type: 'spring' as const, stiffness: 420, damping: 28 } };
  const rise = reducedMotion
    ? { initial: false as const, animate: { opacity: 1, y: 0, scale: 1 }, exit: { opacity: 0 }, transition: { duration: 0 } }
    : { initial: { opacity: 0, y: 24, scale: 0.96 }, animate: { opacity: 1, y: 0, scale: 1 }, exit: { opacity: 0, y: 24, scale: 0.96 }, transition: { type: 'spring' as const, stiffness: 380, damping: 32 } };

  return (
    <>
      <AnimatePresence>
        {!isOpen && !hideLauncher && (
          <motion.button
            type="button"
            {...pop}
            onClick={() => setIsOpen(true)}
            className={cn(buttonClasses({ variant: 'default', size: 'icon' }), 'transition-[color,background-color,border-color,box-shadow] fixed bottom-6 left-6 size-14 shadow-[shadow:var(--ds-shadow-lift)]', RADIUS_ROUND, Z.chrome)}
            aria-label="Open assistant"
          >
            <Sparkles className="size-6" aria-hidden="true" />
          </motion.button>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            {...rise}
            className={containerClassName}
            role="dialog"
            aria-label="DreamStream assistant"
          >
            {/* Header: identity + two quiet actions. Status lives here, not in the footer. */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--ds-hairline)] px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className={cn(SECTION_ICON_TILE, 'relative')}>
                  <Bot size={18} aria-hidden="true" />
                  <span className={cn('absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-[var(--ds-raised)]', STATUS_DOT.healthy)} aria-hidden />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-semibold leading-5 text-[var(--ds-ink)]">Assistant</p>
                  <p className={cn('truncate text-[11px] leading-4', MUTED)}>
                    {isAuthenticated ? 'Signed in' : 'Guest mode'}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {messages.length > 0 && (
                  <IconButton label="New conversation" onClick={clearConversation} className={MUTED}>
                    <RotateCcw size={16} />
                  </IconButton>
                )}
                <IconButton label="Close assistant" title={null} onClick={() => setIsOpen(false)} className={MUTED}>
                  <X size={18} />
                </IconButton>
              </div>
            </div>

            {/* Conversation */}
            <div className="flex-1 overflow-y-auto px-3 py-4 space-y-3">
              {showEmptyState && (
                <div className={cn("flex h-full flex-col items-center justify-center px-4 text-center", FADE_IN)}>
                  <div className={cn(SECTION_ICON_TILE, 'mb-4 size-12')}>
                    <Sparkles size={22} aria-hidden="true" />
                  </div>
                  <p className="text-[length:var(--ds-text-lg)] font-semibold leading-6 text-[var(--ds-ink)]">How can I help?</p>
                  <p className={cn('mb-5 mt-1 max-w-[15rem] text-[length:var(--ds-text-sm)]', MUTED)}>
                    Ask a question, think through an idea, or get help with DreamStream.
                  </p>
                  <div className="flex flex-col gap-2 w-full max-w-[16rem]">
                    {SUGGESTIONS.map((suggestion) => (
                      <Button
                        key={suggestion.label}
                        variant="outline"
                        onClick={() => void handleSend(suggestion.prompt)}
                        className="h-auto min-h-10 w-full justify-start px-3.5 py-2.5 text-left"
                      >
                        {suggestion.label}
                      </Button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((message, index) => (
                <div
                  key={message.id}
                  className={cn(RISE_IN, message.role === 'user' ? 'flex justify-end' : 'flex justify-start')}
                >
                  {message.role === 'user' ? (
                    <div className="flex max-w-[85%] min-w-0 flex-col items-end">
                      <div className={cn(BUBBLE, 'whitespace-pre-wrap rounded-br-[var(--ds-radius-sm)] bg-[var(--ds-ink)] text-[length:var(--ds-text-base)] text-[var(--ds-canvas)]', WRAP_TEXT)}>
                        {message.text}
                      </div>
                      {message.stopped && (
                        <div className={cn('mt-1 flex flex-wrap items-center justify-end gap-x-2 px-1 text-[11px]', MUTED)}>
                          <span>Stopped before a reply.</span>
                          <button type="button" className={TEXT_ACTION} disabled={isSending} onClick={() => askAgain([message.id], message.text)}>
                            <RotateCcw size={12} aria-hidden="true" /> Ask again
                          </button>
                        </div>
                      )}
                    </div>
                  ) : message.local ? (
                    // The app's own note (a limit, a busy model, a failure): plain ink on the reply bubble, no tone colour
                    // (never colour beside usage), and Try again where asking again now can work.
                    <div className="max-w-[90%]" data-assistant-note={message.local}>
                      <p role="status" className={cn(BUBBLE, 'rounded-bl-[var(--ds-radius-sm)] border border-[var(--ds-hairline)] bg-[var(--ds-canvas)] text-[length:var(--ds-text-sm)] leading-5 text-[var(--ds-ink)]', WRAP_TEXT)}>
                        {message.text}
                      </p>
                      {message.retryText && (
                        <div className="mt-1 px-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isSending}
                            onClick={() => {
                              const question = messages[index - 1];
                              askAgain(question?.role === 'user' ? [question.id, message.id] : [message.id], message.retryText!);
                            }}
                          >
                            <RotateCcw aria-hidden="true" /> Try again
                          </Button>
                        </div>
                      )}
                      {/* The note says to sign in (a guest's hourly limit, an ended sign-in): the way to do it sits under it. */}
                      {onSignIn && !message.retryText && (message.local === 'signin' || (message.local === 'rate' && !isAuthenticated)) && (
                        <div className="mt-1 px-1">
                          <Button type="button" size="sm" variant="outline" onClick={signIn}>
                            <LogIn aria-hidden="true" /> Sign in
                          </Button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="max-w-[90%] group">
                      <div className={cn(RADIUS_PANEL, 'rounded-bl-[var(--ds-radius-sm)] border border-[var(--ds-hairline)] bg-[var(--ds-canvas)] px-1 py-0.5')}>
                        {message.offTopicBlocked && (
                          <div className={cn('flex items-center gap-1 px-2.5 pt-2 text-[11px] font-semibold leading-4', TONE_TEXT.danger)}>
                            <AlertTriangle size={12} aria-hidden="true" /> Platform scope enforced
                          </div>
                        )}
                        <MessageCard text={message.text} />
                      </div>
                      {/* Actions: always shown on a touch screen; with a mouse they reveal on hover or focus, and stay
                          while the reply is read aloud (REPLY_ACTIONS). */}
                      <div className={REPLY_ACTIONS} data-reply-actions>
                        <span data-listen className="contents">
                          <ReadReplyAloud text={message.text} />
                        </span>
                        {(() => {
                          const target = saveTargetOf(message);
                          if (!target) return null;
                          const director = target.kind === 'director';
                          const label = message.saved
                            ? director ? 'Saved for the Director' : 'Saved to story'
                            : director ? 'Save for the Director' : 'Save to story';
                          // A reply about another comic than the open one names its comic: that is where it goes.
                          const elsewhere = target.project.id !== activeProject?.id;
                          const where = elsewhere ? ` · ${target.project.name || 'another comic'}` : '';
                          return (
                            <button
                              type="button"
                              // The visible words, in one string (the comic's name may be cut on screen, never in speech).
                              aria-label={`${label}${where}`}
                              disabled={message.saved}
                              onClick={() => saveReply(message, target.project)}
                              className={TEXT_ACTION}
                            >
                              {message.saved ? <Check size={12} aria-hidden="true" /> : <BookmarkPlus size={12} aria-hidden="true" />}
                              <span>{label}</span>
                              {where && <span className="min-w-0 max-w-[10rem] truncate">{where}</span>}
                            </button>
                          );
                        })()}
                        {saveNotes[message.id] && <span role="status" data-keep-shown className={cn('text-[11px]', MUTED, WRAP_TEXT)}>{saveNotes[message.id]}</span>}
                        <FeedbackButtons
                          targetType="universal_assistant"
                          targetId={message.id}
                          source="universal_assistant"
                          surface={currentView}
                          compact
                          metadata={{ offTopicBlocked: Boolean(message.offTopicBlocked) }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              ))}

              {isSending && (
                <div className={cn(FADE_IN, 'flex justify-start')}>
                  <TypingDots />
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Composer: one calm row; meta only when it matters. */}
            <div className="shrink-0 border-t border-[var(--ds-hairline)] p-3">
              {threadMovedOn && (
                <div role="status" className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5" data-thread-moved-on>
                  <p className={cn('min-w-0 flex-1 basis-40 text-xs leading-5', MUTED, WRAP_TEXT)}>
                    This chat is about <span className="font-semibold text-[var(--ds-ink)]">{threadProjectName}</span>.
                  </p>
                  <Button type="button" size="sm" variant="outline" onClick={clearConversation}>
                    Start fresh
                  </Button>
                </div>
              )}
              {isAuthenticated && (activeProject || projects.length > 0) && (
                <label className="mb-2 flex items-center gap-2 text-xs text-[var(--ds-muted)]">
                  <input type="checkbox" checked={shareWorkspace} onChange={event => setShareWorkspace(event.target.checked)} />
                  Include my workspace summaries
                </label>
              )}
              <div className="flex items-center gap-2">
                <DictationButton disabled={isSending} align="start"
                  onStart={() => { dictationBase.current = input; }}
                  onPartial={insertDictation}
                  onFinal={spoken => { insertDictation(spoken); inputRef.current?.focus(); }}
                  onTypeInstead={() => inputRef.current?.focus()} />
                <input
                  ref={inputRef}
                  type="text"
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={(event) => {
                    // An open IME composition (Japanese, Chinese, Korean) owns Enter: it picks a candidate, never sends
                    // (components/ds/enterKey.ts). A single-line box: otherwise Enter sends, on every pointer.
                    if (isImeComposing(event)) return;
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      void handleSend();
                    }
                  }}
                  enterKeyHint="send"
                  placeholder="Ask a question…"
                  className={cn(FIELD, 'h-11 min-w-0 flex-1 px-3.5 text-base md:text-[length:var(--ds-text-base)]')}
                />
                {isSending ? (
                  // While the reply is on its way, Send is Stop (the same place and size).
                  <Button type="button" size="icon" variant="outline" onClick={stopReply} aria-label="Stop reply" title="Stop waiting for this reply" className="size-11">
                    <Square size={14} aria-hidden="true" />
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="icon"
                    onClick={() => void handleSend()}
                    disabled={!input.trim()}
                    aria-label="Send message"
                    className="size-11"
                  >
                    <Send size={16} aria-hidden="true" />
                  </Button>
                )}
              </div>

              {/* The server's sentences live in the thread's own bubbles; this line is only a guest's request counter. A
                  guest's allowance is neutral: muted while questions remain, danger ink (with its words) only at the
                  last one or none, never from the first view (the limit is 5, so "≤ 5" was always red). */}
              {guestRequestsLeft && (
                <div className="mt-1.5 flex items-center justify-end gap-3 text-[11px]">
                  <span
                    data-guest-counter={guestRequestsLeft.remaining <= 1 ? 'last' : 'neutral'}
                    className={cn('min-w-0 text-right tabular-nums', guestRequestsLeft.remaining <= 1 ? `font-semibold ${TONE_TEXT.danger}` : MUTED)}
                  >
                    {guestRequestsLeft.remaining}/{guestRequestsLeft.limit} left
                    {guestRequestsLeft.remaining === 1 && ' · Last question this hour'}
                    {guestRequestsLeft.remaining <= 0 && ' · Sign in to keep going'}
                  </span>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
