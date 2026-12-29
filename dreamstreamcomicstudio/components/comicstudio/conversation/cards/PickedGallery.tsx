// Gallery demos (Settings → Gallery → Comic Studio) for ask_user v2 and Picked for you (docs/features/live-agent.md
// § Asking, § Picked for you): a Picked card on a phone at 320 and on a desktop (a tap applies at once, free, with
// Undo in the app's toast), a question whose options say what they mean (one Recommended, a paid one's price in its
// words, "You decide", "Not now"), the same on a phone, short choices, several at once, a must-ask with no "You decide", a
// conflict, the drawings card ("Draw like this", "Just the hero", "Just the look"), and the one line each question leaves
// when it is over (a tap brings an unanswered one back). Synthetic only: invented cards, an invented drawing drawn here as an inline picture;
// a tap reaches no server and spends nothing.

import React from 'react';
import { createEmptyDoc, type Card, type Msg } from '../../../../shared/comic/doc';
import type { CardSettle } from '../../../../shared/comic/settle';
import { FormFactorProvider, formFactorFor } from '../../mobile/useFormFactor';
import type { ComicStudioController } from '../../useStudio';
import { CardRenderer } from './CardRenderer';
import { ConflictCard } from './ConflictCard';
import { OptionsCard } from './OptionsCard';

type OptionsCardData = Extract<Card, { type: 'options' }>;

const pages = (n: number) => ({
  id: `gl_pk_p${n}`,
  label: `${n} pages`,
  visual: { kind: 'pages' as const, count: n },
  action: { type: 'patch' as const, ops: [{ op: 'format' as const, patch: { pageCount: n } }] }
});

const PICKED_PAGES: OptionsCardData = {
  type: 'options',
  id: 'gl_pk_pages',
  question: 'I made it 6 pages. Tap another to change it.',
  about: 'pages',
  blocking: false,
  picked: 'gl_pk_p6',
  choices: [pages(4), pages(6), pages(8), pages(10)]
};

/** The invented drawing: a sun and a stick fox in crayon strokes, drawn here (no upload, no fetch). */
const DRAWING_PATH = 'gallery/drawing.svg';
const DRAWING_SRC = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120"><rect width="160" height="120" fill="ivory"/>' +
    '<circle cx="128" cy="26" r="14" fill="none" stroke="goldenrod" stroke-width="5"/>' +
    '<path d="M30 92 L60 60 L90 92 Z M60 60 L52 44 L64 52 L72 40 L70 60" fill="none" stroke="chocolate" stroke-width="5" stroke-linejoin="round"/>' +
    '<path d="M10 104 Q80 96 150 104" fill="none" stroke="seagreen" stroke-width="6"/></svg>'
)}`;

const drawingChoice = (id: string, label: string, consequence: string) => ({
  id,
  label,
  consequence,
  visual: { kind: 'drawing' as const, path: DRAWING_PATH },
  action: { type: 'patch' as const, ops: [] }
});

/** The drawings card as the server writes it (server/src/comic/refs/carried.ts drawingsPicked), for a young creator. */
const PICKED_DRAWING: OptionsCardData = {
  type: 'options',
  id: 'gl_pk_drawing',
  question: 'Your drawing is the look, and the fox in it is the hero.',
  about: 'drawing',
  blocking: false,
  picked: 'gl_dr_both',
  choices: [
    drawingChoice('gl_dr_both', 'Draw like this', 'The look and the hero'),
    { id: 'gl_dr_hero', label: 'Just the hero', consequence: 'The hero only', visual: { kind: 'cast', characterId: 'gl_fox' }, action: { type: 'patch', ops: [] } },
    drawingChoice('gl_dr_look', 'Just the look', 'Shows how to draw it')
  ]
};

const QUESTION: OptionsCardData = {
  type: 'options',
  id: 'gl_q_hero',
  question: 'Who is the hero?',
  allowCustom: true,
  choices: [
    { id: 'gl_q_fox', label: 'The fox', consequence: 'Page 1 opens in the woods', recommended: true },
    { id: 'gl_q_owl', label: 'The owl', consequence: 'Page 1 opens at night' },
    { id: 'gl_q_looks', label: 'Show me 3 looks first', consequence: 'Three style pictures · about 3% of your usage' }
  ]
};

const MUST_ASK: OptionsCardData = {
  type: 'options',
  id: 'gl_q_photo',
  question: 'Who is in this photo?',
  about: 'photo_person',
  allowCustom: true,
  choices: [
    { id: 'gl_q_maya', label: 'Maya', consequence: 'She becomes a character' },
    { id: 'gl_q_place', label: 'Just the place', consequence: 'Only the background is used' }
  ]
};

const YES_NO: OptionsCardData = {
  type: 'options',
  id: 'gl_q_rain',
  question: 'Keep the rain in the last scene?',
  choices: [
    { id: 'gl_q_yes', label: 'Keep it' },
    { id: 'gl_q_no', label: 'Clear skies' }
  ]
};

const SEVERAL: OptionsCardData = {
  type: 'options',
  id: 'gl_q_splash',
  question: 'Which pages get one big picture?',
  multi: true,
  choices: [2, 5, 9, 12].map((n) => ({ id: `gl_q_sp${n}`, label: `Page ${n}` }))
};

const CONFLICT: Extract<Card, { type: 'conflict' }> = {
  type: 'conflict',
  id: 'gl_q_conflict',
  items: [
    {
      id: 'gl_cf_1',
      where: { pageId: 'gl_page', label: 'page 2 · panel 1 · line 2' },
      mine: 'We leave the harbour at dawn.',
      theirs: 'We leave the harbour at midnight, and nobody knows.',
      proposed: []
    }
  ]
};

const ANSWERED: OptionsCardData = { ...QUESTION, id: 'gl_q_settled', answered: ['gl_q_fox'] };
/** The line each question leaves, by how it ended. */
const OVER: ReadonlyArray<{ card: OptionsCardData; settle: CardSettle }> = [
  { card: ANSWERED, settle: { state: 'settled', outcome: 'picked', picked: ['gl_q_fox'] } },
  { card: { ...QUESTION, id: 'gl_q_later' }, settle: { state: 'settled', outcome: 'skipped', closed: 'not_now' } },
  { card: { ...YES_NO, id: 'gl_q_passed' }, settle: { state: 'settled', outcome: 'skipped', closed: 'sent' } },
  { card: { ...SEVERAL, id: 'gl_q_done' }, settle: { state: 'settled', outcome: 'skipped', closed: 'finished' } }
];

const messageWith = (card: Card): Msg => ({ id: `${card.id}_msg`, role: 'assistant', text: '', at: 1, cards: [card] });

const studioFor = (): ComicStudioController =>
  ({
    // An empty invented comic (no cast: the hero tile shows its kind icon) that holds the questions that are over.
    doc: { ...createEmptyDoc('gl_picked', 'Gallery comic', 0), conversation: OVER.map((o) => messageWith(o.card)) },
    caps: { liveAgent: { queue: false, steer: false, conflicts: true } },
    openPage: () => undefined,
    setSelection: () => undefined,
    act: async () => ({ ok: true, gated: false, aborted: false, retryable: false }),
    send: async () => undefined,
    urlFor: (asset: unknown) => (asset === DRAWING_PATH ? DRAWING_SRC : undefined),
    messageBusy: false,
    turnLocked: false
  }) as unknown as ComicStudioController;

const PHONE_320 = formFactorFor({ w: 320, h: 640, coarse: true });
const DESKTOP = formFactorFor({ w: 1440, h: 900 });

const Caption: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <figcaption className="text-[11px] font-medium text-[var(--ds-muted)]">{children}</figcaption>
);

export function PickedGallery() {
  // One fake studio per demo, so a tap in one never moves another.
  const studios = React.useMemo(() => ({ phone: studioFor(), desktop: studioFor(), drawing: studioFor(), question: studioFor(), phoneQuestion: studioFor(), short: studioFor(), several: studioFor(), mustAsk: studioFor(), conflict: studioFor(), over: studioFor() }), []);
  return (
    <div className="grid gap-4 sm:grid-cols-2" data-slot="picked-gallery">
      <figure className="m-0 space-y-1.5">
        <Caption>Picked for you · a phone at 320 (88 px tiles; a tap applies at once, free, with Undo)</Caption>
        <div className="max-w-[320px]">
          <FormFactorProvider value={PHONE_320}>
            <OptionsCard card={PICKED_PAGES} studio={studios.phone} message={messageWith(PICKED_PAGES)} />
          </FormFactorProvider>
        </div>
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>Picked for you · a desktop (160 px tiles; arrow keys move, Enter picks)</Caption>
        <FormFactorProvider value={DESKTOP}>
          <OptionsCard card={{ ...PICKED_PAGES, id: 'gl_pk_pages_desk' }} studio={studios.desktop} message={messageWith(PICKED_PAGES)} />
        </FormFactorProvider>
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>A drawing · the look and the hero, just the hero, or just the look</Caption>
        <FormFactorProvider value={DESKTOP}>
          <OptionsCard card={PICKED_DRAWING} studio={studios.drawing} message={messageWith(PICKED_DRAWING)} />
        </FormFactorProvider>
      </figure>
      <figure className="m-0 space-y-1.5 sm:col-span-2">
        <Caption>One clear question · what each choice means, one Recommended, “You decide”, “Not now”</Caption>
        <FormFactorProvider value={DESKTOP}>
          <OptionsCard card={QUESTION} studio={studios.question} message={messageWith(QUESTION)} />
        </FormFactorProvider>
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>The same question on a phone at 320</Caption>
        <div className="max-w-[320px]">
          <FormFactorProvider value={PHONE_320}>
            <OptionsCard card={{ ...QUESTION, id: 'gl_q_hero_phone' }} studio={studios.phoneQuestion} message={messageWith(QUESTION)} />
          </FormFactorProvider>
        </div>
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>Short choices sit side by side · several at once ends with Done</Caption>
        <FormFactorProvider value={DESKTOP}>
          <div className="space-y-3">
            <OptionsCard card={YES_NO} studio={studios.short} message={messageWith(YES_NO)} />
            <OptionsCard card={SEVERAL} studio={studios.several} message={messageWith(SEVERAL)} />
          </div>
        </FormFactorProvider>
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>Only you can answer · no “You decide” (who is in a photo, which edit wins, who says a line)</Caption>
        <FormFactorProvider value={DESKTOP}>
          <OptionsCard card={MUST_ASK} studio={studios.mustAsk} message={messageWith(MUST_ASK)} />
        </FormFactorProvider>
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>You both changed the same line · your edit stays until you say otherwise</Caption>
        <ConflictCard card={CONFLICT} studio={studios.conflict} />
      </figure>
      <figure className="m-0 space-y-1.5 sm:col-span-2">
        <Caption>Over · one quiet line each; tap one you did not answer to bring it back</Caption>
        <FormFactorProvider value={DESKTOP}>
          <div className="space-y-1">
            {OVER.map((o) => (
              <CardRenderer key={o.card.id} card={o.card} studio={studios.over} message={messageWith(o.card)} settle={o.settle} />
            ))}
          </div>
        </FormFactorProvider>
      </figure>
    </div>
  );
}

export default PickedGallery;
