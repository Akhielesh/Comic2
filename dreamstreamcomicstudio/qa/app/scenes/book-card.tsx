// QA scene `book-card` (KID-4; the scene contract is in qa/app/index.tsx): the second of Make my comic's two taps
// (docs/features/simple-creation.md § The Book card). After a Simple start the Director's set-up turn ends on one Book
// card in the real reply rows: the title, the look, the length, the characters, what is in the book, and one Approve with
// the price ("Make it!" in the young and simple voices). Look, Length, Characters and In your book open free
// pickers (PicturePicker on the existing bottom sheet on a phone).
//
//   ?surface=app&scene=book-card                    a young creator on DreamStream's allowance: Make it!, shares never $
//                              &state=key           a grown-up on an own key: Approve, in dollars, the key's balance left
//                              &state=short         a young creator who is short: the shorter book that fits, and
//                                                   "Ask a grown-up for more" (never a top-up)
//
// Over the browser-safe QA controller (components/comicstudio/testing/qaController.ts): nothing reaches the network
// and nothing spends; Make it!, Not now and every free pick are recorded in window.__qaOps. The allowance views read a
// synthetic usage status published before the first render. Synthetic comic and prices only.

import React, { useMemo, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import type { Character, ComicDoc, Msg, WorkPlan, WorkStep } from '../../../shared/comic/doc';
import { stepLabel } from '../../../shared/comic/workPlan';
import { AssistantMessage, UserBubble } from '../../../components/comicstudio/conversation/MessageItem';
import { QA_NOW, makeQaDoc } from '../../../components/comicstudio/testing/qaFixtures';
import { useQaController, type QaSceneInit } from '../../../components/comicstudio/testing/qaController';
import { publishAllowanceStatus, type AllowanceStatus } from '../../../services/usageAllowance';
import type { QaAppScene } from '../index';

export const BOOK_CARD_STATES = ['young', 'key', 'short'] as const;
export type BookCardSceneState = (typeof BOOK_CARD_STATES)[number];

/** A synthetic governed usage status: 63% left (young), or under 1% (short). */
export const bookCardAllowance = (pctLeft: number): AllowanceStatus => ({
  enabled: true,
  governed: true,
  pctUsed: 100 - pctLeft,
  pctLeft,
  exhausted: false,
  crossed: [],
  resetsAt: null,
  friendlyUnits: { standardPages: Math.round(pctLeft / 2), draftPages: Math.round(pctLeft), pctPerStandardPage: 2, label: 'synthetic' },
  usePlatformAllowance: true,
  byokFallbackMode: 'ask',
  byokAvailable: false
});

const PLAN_ID = 'wp_qa_book';
const CARD_ID = 'wp_qa_book_card';

const step = (id: string, kind: WorkStep['kind'], usd: number, extra: Partial<WorkStep> = {}): WorkStep => ({
  id,
  kind,
  label: stepLabel(kind, extra.count, 'book'),
  usd,
  status: 'todo',
  ...extra
});

/** An invented kids book: the story, two characters' pictures, the pages, the cover. */
const stepsFor = (pages: number): WorkStep[] => [
  step('wp_qa_bk_plan', 'plan', 0.02, { count: pages, maxUsd: 0.05 }),
  step('wp_qa_bk_sheets', 'sheets', 0.08, { count: 2 }),
  step('wp_qa_bk_pages', 'pages', 0.08 * pages, { count: pages, maxUsd: 0.1 * pages }),
  step('wp_qa_bk_cover', 'cover', 0.08)
];

const character = (id: string, name: string, tier: Character['tier'], role: string): Character =>
  ({ id, name, tier, role, refs: [], sheet: { status: 'none', history: [] } }) as unknown as Character;

/** The scene's comic: a Simple start's first message, the set-up reply, and the Book card on it. */
export const bookCardSceneDoc = (state: BookCardSceneState): ComicDoc => {
  const base = makeQaDoc('empty');
  const pages = state === 'short' ? 6 : 4;
  const steps = stepsFor(pages);
  const workPlan: WorkPlan = {
    id: PLAN_ID,
    kind: 'book',
    status: 'proposed',
    steps,
    createdAt: QA_NOW + 1_000,
    cardId: CARD_ID,
    left: state === 'key' ? { usd: 4.2 } : { pct: state === 'short' ? 0.8 : 63 },
    ...(state === 'short' ? { short: { fits: 4 } } : {})
  };
  const msgs: Msg[] = [
    { id: 'bk_qa_u0', role: 'user', text: 'Bo builds a kite that flies all the way to the moon.', at: QA_NOW + 900 },
    {
      id: 'bk_qa_a0',
      role: 'assistant',
      text: 'Bo builds a kite from her father’s old sail, and one windy night it carries her all the way to the moon. There she finds a small friend who has never seen the sea. I picked 4 pages and Watercolor Storybook for you.',
      at: QA_NOW + 1_000,
      cards: [{ type: 'work_plan', id: CARD_ID, planId: PLAN_ID, kind: 'book', steps }]
    }
  ];
  return {
    ...base,
    id: `proj_qa_book_${state}`,
    brief: {
      ...base.brief,
      title: 'Bo and the Moon Kite',
      logline: 'Bo builds a kite that flies all the way to the moon, and brings a friend back.',
      audience: 'Kids'
    },
    format: { ...base.format, kind: 'storybook', pageAspect: '3:4', pageCount: pages },
    style: { ...base.style, status: 'locked', presetId: 'watercolor-storybook' },
    cast: [character('bk_qa_bo', 'Bo', 'lead', 'A girl who builds kites'), character('bk_qa_pip', 'Pip', 'support', 'Her small brave dog')],
    settings: { ...base.settings, voice: state === 'key' ? 'balanced' : 'young' },
    conversation: msgs,
    workPlan
  } as ComicDoc;
};

const param = <T extends string>(name: string, allowed: readonly T[], fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : fallback;
};

const Column: React.FC<{ state: BookCardSceneState }> = ({ state }) => {
  const [init] = useState<QaSceneInit>(() => ({
    doc: bookCardSceneDoc(state),
    tab: 'story',
    caps: state === 'key' ? { byok: true, simple: true } : { simple: true, youngCreator: true }
  }));
  const studio = useQaController(init);
  const msgs = studio.doc?.conversation || [];
  return (
    <div role="log" aria-label="Messages" className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-6 px-4 pb-8 pt-2 sm:px-6">
      {msgs.map((m) =>
        m.role === 'user' ? (
          <UserBubble key={m.id} text={m.text} attachments={m.attachments} urlFor={studio.urlFor} studio={studio} latest />
        ) : (
          <AssistantMessage key={m.id} msg={m} studio={studio} showSuggestions={false} />
        )
      )}
    </div>
  );
};

const LEADS: Record<BookCardSceneState, string> = {
  young: 'A young creator on DreamStream’s allowance: one Make it!, shares of the usage, never dollars.',
  key: 'A grown-up on an own key: one Approve, in dollars, with what the key has left.',
  short: 'A young creator who is short: the shorter book that fits, and Ask a grown-up for more.'
};

function BookCardScene() {
  const state = useMemo(() => param<BookCardSceneState>('state', BOOK_CARD_STATES, 'young'), []);
  // The allowance views read a synthetic usage status (published before the first render: nothing is fetched).
  useState(() => {
    if (state !== 'key') publishAllowanceStatus(bookCardAllowance(state === 'short' ? 0.8 : 63));
    return null;
  });
  return (
    <main aria-labelledby="book-card-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <header className="mx-auto flex w-full min-w-0 max-w-3xl shrink-0 flex-col gap-2 px-4 pb-2 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Make my comic</p>
        <h1 id="book-card-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          The Book card
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>{LEADS[state]}</p>
      </header>
      <Column state={state} />
    </main>
  );
}

const scene: QaAppScene = { id: 'book-card', title: 'Make my comic: the Book card (young, own key, short)', Scene: BookCardScene };
export default scene;
