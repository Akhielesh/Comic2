// "options" card: the Director's one question, answered with a tap. Single choice sends the choice's reply right away;
// multi-select collects picks until Done. Its choices are rows that say what each one means, or short buttons where the
// name is enough (QuestionRows.tsx). One line of quiet actions ends it: "You decide", "Something else" (which opens the
// one-line answer box; the message box under the chat takes any reply too, so a second box never sits open) and "Not
// now". Once answered (server-marked or just tapped) the card locks.
//
// A question that is over is one quiet line (shared/comic/questions.ts); a tap on it brings this card back (`reopened`,
// CardRenderer), and an answer then names its question, since other talk has come between.
//
// When choices carry a `visual` (contract §4.7 OptionVisual), they render as picture tiles —
// a panel-layout glyph, a page stack, a style preview, a cast avatar, a balloon swatch or a crop of the child's own
// drawing — so "4 panels or 6?" and "which look?" are answered by seeing, not reading. Visuals are drawn
// procedurally or from static art (a look's picture through LookArt; free; no AI call).
//
// Live agent (agent-editor plan §3 A3.3): "Which line?" and "Where?" questions show the comic itself — a `balloon`
// visual is a crop of the page around that balloon (or the line's words in a bubble while the page is not drawn), and a
// `spot` visual is a page thumbnail with one of the nine cells of the page or of a panel highlighted.
//
// ask_user v2 and Picked for you (KID-2; docs/features/live-agent.md § Asking and § Picked for you):
//  - Every option may say what picking it means in one line (`consequence`; a paid option's price is in it, worded by
//    the server in the person's terms) and one option may carry the word "Recommended". Both are words in ink or muted
//    ink: never a colour, and nothing coloured sits beside a price.
//  - A Picked card (`blocking: false`) reports a choice the Director already made: its tiles are a radiogroup, the
//    picked tile shows a check and the word "Picked". A tap on another tile applies it at once with pick_option (free,
//    no model call) and shows "Picked “X”. · Undo" in the app's toast; Undo picks the tile before. A tile with no free
//    change of its own sends its words instead. Arrow keys move between tiles (mirrored right to left), Enter or Space
//    picks: a pick changes the comic, so it never happens just by moving.
//  - Sizes follow the screen: picture tiles are 88 px wide at 320, 104 px from 390, 128 px on a tablet and 160 px on a
//    desktop, and a phone held sideways shows 4 across; a Picked card's text options are one per row (full width) on a
//    phone, two per row on a tablet and up to three on a desktop with room for them; a phone shows at most 4 options
//    (the picked, the chosen and the Recommended one always stay).
//  - An open question offers "You decide" (the Director picks, says what in one clause and carries on), except a
//    must-ask (who is in a photo, which edit wins, who says a line). The own-answer box waits behind "Something else"
//    until it is wanted (or already holds a draft).
//  - Picture options (STY-4; style-from-drawings.md § Reuse and refusals): an `image` visual is a picture the person
//    already has (another of their comics, their Images, this comic). On a question card one tap adopts it (pick_option,
//    free, no model call) and the toast says "Added … from “…” · free · Undo". A phone shows 4 at most, as above.
//    An `original` visual (STY-5) is a published Studio Original's look: its kit thumbnail, adopted the same way.

import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Check, CornerDownLeft } from 'lucide-react';
import { POS9, findCharacter, type Box, type Card, type ComicDoc, type Msg, type OptionChoice, type OptionVisual, type Pos9 } from '../../../../shared/comic/doc';
import { YOU_DECIDE, offersYouDecide } from '../../../../shared/comic/chipPolicy';
import { LETTERING_PRESETS, type LetteringPresetId } from '../../../../shared/comic/lettering/style';
import { aspectRatioOf } from '../../../../shared/comic/models';
import { panelBoxesFor } from '../../../../shared/comic/pageGeometry';
import { tileHolds } from '../../../../shared/comic/pickedTile';
import { reopenedReply } from '../../../../shared/comic/settle';
import { getStylePreset } from '../../../../shared/comic/stylePresets';
import type { Surface } from '../../../../shared/comic/voice';
import { cn } from '../../../../lib/utils';
import { toast } from '../../../ds/Toast';
import { LookArt } from '../../library/LookArt';
import { KitArt } from '../../library/KitArt';
import { BubblePreview } from '../../library/procedural/BubblePreview';
import { LayoutGlyph } from '../../library/procedural/LayoutGlyph';
import type { FormFactor } from '../../mobile/formFactor';
import { useFormFactor } from '../../mobile/useFormFactor';
import { actOutcomeOf } from '../../actOutcome';
import type { ComicStudioController } from '../../useStudio';
import { surfaceOf } from '../../voice/studioHint';
import { sendOutcomeOf } from '../../messageQueue';
import { DraftOwnerContext, useComposerDraft } from '../../../../services/composerDrafts';
import { CardShell, PrimaryButton } from '../ui';
import { NOT_NOW, QUESTION_LIST, QuestionFoot, QuestionPick, QuestionRow, QuietAction, choiceLine as lineOf, isRtl, onChoiceKeys, plainChoices } from './QuestionRows';
import { CastAvatar, KindIcon } from './castVisual';
import { SpeakChoices } from './SpeakChoices';
import { useVoice } from '../../voice/useVoice';
import { messageOf } from './messageOf';
import { useAction } from './useAction';
import { adoptToastWords, kitAdoptItem } from '../../style/sourceModel';
import { titleOfProject, useAdopt, useSourceImageUrl, useSourceProjects } from '../../style/useAdopt';

import { ACCENT_FILL, ACCENT_FILL_HOVER, FIELD_EMBEDDED, FIELD_GROUP, FOCUS_RING, MUTED, ON_ACCENT_TEXT, RADIUS_CONTROL, SHADOW_SOFT } from '../../../chat/studioDesign';

export { isRtl } from './QuestionRows';

type OptionsCardData = Extract<Card, { type: 'options' }>;

const replyFor = (c: OptionChoice) => (c.reply || c.label).trim();

/** "a", "a and b", "a, b and c" */
export const joinChoices = (items: string[]): string =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

const isVisual = (v: unknown): v is OptionVisual =>
  !!v && typeof v === 'object' && typeof (v as { kind?: unknown }).kind === 'string';

/** A small stack of pages with the count on top ("pages" visual). */
export const PagesGlyph: React.FC<{ count: number; size?: number }> = ({ count, size = 44 }) => {
  const n = Math.max(1, Math.min(99, Math.floor(count) || 1));
  const layers = Math.min(3, n);
  const w = 26;
  const h = 32;
  return (
    <svg width={size} height={size} viewBox="0 0 44 44" aria-hidden focusable="false" className="text-[var(--ds-muted)]">
      {Array.from({ length: layers }, (_, i) => {
        const off = (layers - 1 - i) * 3.5;
        return (
          <rect
            key={i}
            x={9 + off}
            y={4 + (layers - 1) * 3.5 - off}
            width={w}
            height={h}
            rx={2.5}
            style={{ fill: 'var(--ds-surface)' }}
            stroke="currentColor"
            strokeWidth={1.4}
            opacity={i === layers - 1 ? 1 : 0.55}
          />
        );
      })}
      <text x={22} y={4 + (layers - 1) * 3.5 + h / 2 + 4} textAnchor="middle" fontSize={12} fontWeight={700} style={{ fill: 'var(--ds-ink)' }} fontFamily="system-ui, sans-serif">
        {n}
      </text>
    </svg>
  );
};

type UrlFor = ComicStudioController['urlFor'];

/** The page's drawn image URL (a small variant), or undefined while it is not drawn or not signed yet. */
const pageImage = (doc: ComicDoc | null, pageId: string, urlFor: UrlFor): { page: ComicDoc['pages'][number]; src?: string } | undefined => {
  const page = doc?.pages.find((p) => p.id === pageId);
  if (!page) return undefined;
  const asset = page.render.status !== 'none' ? page.render.asset : undefined;
  return { page, src: asset ? urlFor(asset, { width: 480 }) : undefined };
};

const quoteOf = (text: string, max = 44): string => {
  const t = text.replace(/\s+/g, ' ').trim();
  return `“${t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`}”`;
};

/**
 * A `balloon` visual: a crop of the drawn page centred on that balloon, with the balloon outlined, so "Which line?" is
 * answered by seeing where it is. While the page is not drawn (or the balloon not placed yet) it is the line's words in
 * a bubble. Null when the line is gone (the tile's label still answers).
 */
export const BalloonVisual: React.FC<{ pageId: string; lineId: string; doc: ComicDoc | null; urlFor: UrlFor }> = ({ pageId, lineId, doc, urlFor }) => {
  const at = pageImage(doc, pageId, urlFor);
  const line = at?.page.panels.flatMap((p) => p.lines).find((l) => l.id === lineId);
  if (!at || !line || !doc) return null;
  const balloon = at.page.balloons.find((b) => b.lineId === lineId);
  if (at.src && balloon) {
    const aspect = aspectRatioOf(doc.format.pageAspect);
    // A window about twice the balloon's width, centred on the balloon (its height ≈ 0.6 × its width on the page).
    const cw = Math.min(1, Math.max(0.3, balloon.w * 2.2));
    const cx = Math.min(1, Math.max(0, balloon.x + balloon.w / 2));
    const cy = Math.min(1, Math.max(0, balloon.y + 0.3 * balloon.w * aspect));
    return (
      <span className="relative block h-full w-full overflow-hidden bg-[var(--ds-well)]" data-visual="balloon">
        <img
          src={at.src}
          alt=""
          draggable={false}
          loading="lazy"
          decoding="async"
          className="pointer-events-none absolute left-1/2 top-1/2 max-w-none select-none"
          style={{ width: `${(100 / cw).toFixed(2)}%`, transform: `translate(-${(cx * 100).toFixed(2)}%, -${(cy * 100).toFixed(2)}%)` }}
        />
        <span
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-1/2 aspect-[5/3] -translate-x-1/2 -translate-y-1/2 rounded-[50%] border-2 border-[var(--ds-accent)]"
          style={{ width: `${Math.min(96, (balloon.w / cw) * 100).toFixed(1)}%` }}
        />
      </span>
    );
  }
  return (
    <span className="grid h-full w-full place-items-center px-2" data-visual="balloon">
      <span className="line-clamp-2 max-w-full rounded-[1.1rem] border border-[var(--ds-hairline)] bg-[var(--ds-raised)] px-2.5 py-1 text-center text-[11px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">
        {quoteOf(line.text)}
      </span>
    </span>
  );
};

/** One of the nine cells of `frame` (a page-fraction box), row by row from the top left. */
export const cellOf = (frame: Box, cell: Pos9): Box => {
  const i = Math.max(0, POS9.indexOf(cell));
  const col = i % 3;
  const row = Math.floor(i / 3);
  return { x: frame.x + (col * frame.w) / 3, y: frame.y + (row * frame.h) / 3, w: frame.w / 3, h: frame.h / 3 };
};

const WHOLE_PAGE: Box = { x: 0, y: 0, w: 1, h: 1 };

/**
 * A `spot` visual: the page (drawn, or its panel outlines) with one cell highlighted — of the whole page (frame
 * 'page') or of panel `panelN` (frame 'panel', its frame outlined). Null when the page is gone.
 */
export const SpotVisual: React.FC<{ visual: Extract<OptionVisual, { kind: 'spot' }>; doc: ComicDoc | null; urlFor: UrlFor }> = ({ visual, doc, urlFor }) => {
  const at = doc ? pageImage(doc, visual.pageId, urlFor) : undefined;
  if (!at || !doc) return null;
  const aspect = aspectRatioOf(doc.format.pageAspect);
  const W = 100 * aspect;
  const H = 100;
  const boxes = panelBoxesFor(doc, at.page);
  const panel = visual.frame === 'panel' && typeof visual.panelN === 'number' ? boxes[visual.panelN - 1] : undefined;
  const frame = panel ?? WHOLE_PAGE;
  const cell = cellOf(frame, POS9.includes(visual.cell) ? visual.cell : 'center');
  const r = (b: Box) => ({ x: b.x * W, y: b.y * H, width: b.w * W, height: b.h * H });
  return (
    <svg viewBox={`0 0 ${W.toFixed(2)} ${H}`} className="block h-full max-w-full" aria-hidden focusable="false" data-visual="spot">
      <rect x={0} y={0} width={W} height={H} style={{ fill: 'var(--ds-surface)', stroke: 'var(--ds-hairline)' }} strokeWidth={1} />
      {at.src ? (
        <image href={at.src} x={0} y={0} width={W} height={H} preserveAspectRatio="xMidYMid slice" />
      ) : (
        boxes.map((b, i) => <rect key={i} {...r(b)} rx={1.5} style={{ fill: 'none', stroke: 'var(--ds-muted)' }} strokeWidth={0.8} />)
      )}
      {panel && <rect {...r(panel)} rx={1.5} style={{ fill: 'none', stroke: 'var(--ds-ink)' }} strokeWidth={1.6} data-frame="panel" />}
      <rect {...r(cell)} rx={1.5} style={{ fill: 'var(--ds-accent)', fillOpacity: 0.4, stroke: 'var(--ds-accent)' }} strokeWidth={1.6} data-cell={visual.cell} />
    </svg>
  );
};

/**
 * An `image` visual (STY-4): a picture the person already has (another of their comics, their Images, this comic). This
 * comic's own through urlFor; another one's signed once when the tile mounts. Alt text is the option's own words.
 */
const ImageVisual: React.FC<{ visual: Extract<OptionVisual, { kind: 'image' }>; doc: ComicDoc | null; urlFor: ComicStudioController['urlFor'] }> = ({ visual, doc, urlFor }) => {
  const src = useSourceImageUrl(visual, { doc, urlFor });
  if (!src) return <KindIcon className="h-5 w-5 text-[var(--ds-muted)]" />;
  return <img src={src} alt="" draggable={false} loading="lazy" decoding="async" className="block h-full w-full select-none object-cover" data-visual="image" />;
};

/** VIS-5: a direction (shot, light, pose, face) drawn by the Panel sheet's glyphs; lazy so the chat's first load stays. */
const DirectPictureArt = React.lazy(() => import('../../library/procedural/DirectPictureArt'));

/** The picture for one option visual (null when it can't be drawn; the tile still works). */
export const OptionVisualArt: React.FC<{ visual: OptionVisual; doc: ComicDoc | null; urlFor: ComicStudioController['urlFor'] }> = ({ visual, doc, urlFor }) => {
  switch (visual.kind) {
    case 'layout':
      return (
        <LayoutGlyph
          layout={typeof visual.layout === 'string' ? visual.layout : undefined}
          panels={Math.max(1, Math.min(12, Number(visual.panels) || 1))}
          aspect={doc?.format.pageAspect || '2:3'}
          size={36}
        />
      );
    case 'pages':
      return <PagesGlyph count={Number(visual.count) || 1} />;
    case 'preset': {
      const preset = getStylePreset(visual.presetId);
      if (!preset) return null;
      return (
        <span className="block h-full w-full overflow-hidden rounded-lg">
          <LookArt presetId={preset.id} size="tile" alt="" />
        </span>
      );
    }
    case 'cast': {
      const c = doc ? findCharacter(doc, visual.characterId) : undefined;
      if (!c) return <KindIcon className="h-5 w-5 text-[var(--ds-muted)]" />;
      return <CastAvatar character={c} urlFor={urlFor} size={44} />;
    }
    case 'lettering': {
      // Own keys only: an id like "__proto__" from a card payload must not reach the prototype.
      const id = String(visual.presetId);
      const preset = Object.prototype.hasOwnProperty.call(LETTERING_PRESETS, id) ? LETTERING_PRESETS[id as LetteringPresetId] : undefined;
      if (!preset?.base) return null;
      return <BubblePreview style={preset.base} kind="speech" size={52} />;
    }
    case 'balloon':
      return typeof visual.pageId === 'string' && typeof visual.lineId === 'string' ? <BalloonVisual pageId={visual.pageId} lineId={visual.lineId} doc={doc} urlFor={urlFor} /> : null;
    case 'spot':
      return typeof visual.pageId === 'string' && typeof visual.cell === 'string' ? <SpotVisual visual={visual} doc={doc} urlFor={urlFor} /> : null;
    case 'drawing': {
      // The child's own drawing (a stored upload): its picture, or the plain kind icon while it has no URL yet.
      const src = typeof visual.path === 'string' && visual.path ? urlFor(visual.path, { width: 320 }) : undefined;
      if (!src) return <KindIcon className="h-5 w-5 text-[var(--ds-muted)]" />;
      return <img src={src} alt="" draggable={false} loading="lazy" decoding="async" className="block h-full w-full select-none object-cover" data-visual="drawing" />;
    }
    case 'image':
      return typeof visual.path === 'string' && visual.path ? <ImageVisual visual={visual} doc={doc} urlFor={urlFor} /> : null;
    case 'shot':
    case 'mood':
    case 'pose':
    case 'face':
      return (
        <React.Suspense fallback={null}>
          <DirectPictureArt visual={visual} />
        </React.Suspense>
      );
    case 'original':
      // A published Studio Original's look (STY-5): the kit's own thumbnail (nothing for a key with no kit).
      return kitAdoptItem(String(visual.key)) ? (
        <span className="block h-full w-full overflow-hidden rounded-lg" data-visual="original">
          <KitArt kitKey={String(visual.key)} alt="" />
        </span>
      ) : null;
    default:
      return null;
  }
};

// ── Layout per screen (KID-2) ─────────────────────────────────────────────────

/** The picture-tile widths, as literal classes (88 px at 320, 104 px from 390, 128 px on a tablet, 160 px on a desktop). */
const TILE_W: Readonly<Record<number, string>> = { 88: 'w-[88px]', 104: 'w-[104px]', 128: 'w-[128px]', 160: 'w-[160px]' };
/** Three tiles always share one row: three columns, each the screen's tile width at most, narrower when the card is
 *  (a phone's chat column is ~208 px at 320 and ~280–320 px at 390–430, less than three fixed tiles and their gaps). */
export const TILE_ROW_3: Readonly<Record<number, string>> = {
  88: 'grid grid-cols-[repeat(3,minmax(0,88px))] gap-2',
  104: 'grid grid-cols-[repeat(3,minmax(0,104px))] gap-2',
  128: 'grid grid-cols-[repeat(3,minmax(0,128px))] gap-2',
  160: 'grid grid-cols-[repeat(3,minmax(0,160px))] gap-2'
};
/** A Picked card's text options per row: one (full width) on a phone, two on a tablet or a phone held sideways, three on a desktop
 *  once the card itself is 36rem wide (a narrow chat column keeps two, so words never squeeze). */
const TEXT_GRID: Readonly<Record<1 | 2 | 3, string>> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-2 [@container(min-width:36rem)]:grid-cols-3'
};

export interface OptionLayout {
  surface: Surface;
  /** A picture tile's width in px, or null when tiles share a row evenly (`across`). */
  tilePx: number | null;
  /** Tiles per row on a phone held sideways (4), else null. */
  across: number | null;
  /** Text options per row. */
  textCols: 1 | 2 | 3;
  /** The most options a card shows on this screen (a phone: 4), or null. */
  cap: number | null;
}

/** How an options card lays out on this screen (the hint's own surface rule: voice/studioHint.ts surfaceOf). */
export const optionLayoutFor = (ff: Pick<FormFactor, 'width' | 'widthClass' | 'heightClass' | 'coarse' | 'anyFine'>): OptionLayout => {
  const surface = surfaceOf(ff);
  if (surface === 'phone') {
    if (ff.heightClass === 'compact') return { surface, tilePx: null, across: 4, textCols: 2, cap: 4 };
    return { surface, tilePx: ff.width < 390 ? 88 : 104, across: null, textCols: 1, cap: 4 };
  }
  if (surface === 'tablet') return { surface, tilePx: 128, across: null, textCols: 2, cap: null };
  return { surface, tilePx: 160, across: null, textCols: 3, cap: null };
};

/** At most `cap` choices, in order, always keeping the ones in `keep` (the picked, the chosen, the Recommended). */
export const capChoices = (choices: OptionChoice[], cap: number | null, keep: ReadonlySet<string>): OptionChoice[] => {
  if (!cap || choices.length <= cap) return choices;
  const out = choices.slice();
  for (let i = out.length - 1; i >= 0 && out.length > cap; i -= 1) if (!keep.has(out[i].id)) out.splice(i, 1);
  return out;
};

// ── One option's words ───────────────────────────────────────────────────────

/** "Recommended": a word, never a colour. */
const RecommendedWord: React.FC = () => (
  <span data-recommended className="inline-flex w-fit shrink-0 items-center rounded-[var(--ds-radius-chip)] border border-[var(--ds-hairline)] px-1.5 text-[11px] font-medium leading-4 text-[var(--ds-ink)]">
    Recommended
  </span>
);

/** What picking it means (a paid option's price is in these words): muted ink, nothing coloured beside it. */
const ConsequenceLine: React.FC<{ text: React.ReactNode; clamp?: boolean }> = ({ text, clamp = true }) => (
  <span data-consequence className={cn('text-[11.5px] leading-snug [overflow-wrap:anywhere]', MUTED, clamp && 'line-clamp-2')}>
    {text}
  </span>
);

// ── Picture tiles ────────────────────────────────────────────────────────────

export const TILE_BASE = `group relative flex min-w-0 max-w-full flex-col overflow-hidden rounded-[var(--ds-radius-control)] border text-start transition-colors duration-[var(--ds-motion-medium)] motion-reduce:transition-none ${FOCUS_RING} disabled:cursor-not-allowed aria-disabled:cursor-not-allowed`;
/** Chosen or picked: an ink edge on the pressed tint (no hue). */
export const TILE_ON = 'border-[var(--ds-ink)] bg-[var(--ds-active)]';
export const TILE_OFF = 'border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] enabled:hover:border-[var(--ds-control-border-hover)] enabled:hover:bg-[var(--ds-hover)]';

/** Pictures of the comic itself (a style preview, a balloon crop, a page spot, a drawing) fill the tile edge to edge. */
const fillsTile = (v: OptionVisual | undefined): boolean =>
  !!v && (v.kind === 'preset' || v.kind === 'balloon' || v.kind === 'spot' || v.kind === 'drawing' || v.kind === 'image' || v.kind === 'original');

interface TileProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  choice: OptionChoice;
  on: boolean;
  /** The Picked card's checked tile: the check and the word "Picked". */
  pickedMark?: boolean;
  layout: OptionLayout;
  studio: Pick<ComicStudioController, 'doc' | 'urlFor'>;
  faded?: boolean;
  /** Fill its grid column (the row sets the width) instead of the screen's fixed tile width. */
  fit?: boolean;
}

const Tile = React.forwardRef<HTMLButtonElement, TileProps>(({ choice: c, on, pickedMark, layout, studio, faded, fit, className, ...rest }, ref) => {
  const v = isVisual(c.visual) ? c.visual : undefined;
  const line = lineOf(c);
  return (
    <button
      ref={ref}
      type="button"
      data-option-tile={c.id}
      data-tile-px={layout.tilePx ?? undefined}
      className={cn(TILE_BASE, on ? TILE_ON : TILE_OFF, layout.tilePx && !fit ? TILE_W[layout.tilePx] : 'w-full', faded && 'opacity-45', className)}
      {...rest}
    >
      <span className={cn('grid aspect-[4/3] w-full place-items-center overflow-hidden bg-[var(--ds-well)]', fillsTile(v) ? 'p-0' : 'p-1.5')} aria-hidden>
        {v ? <OptionVisualArt visual={v} doc={studio.doc} urlFor={studio.urlFor} /> : null}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 px-2 py-1.5">
        <span className="line-clamp-2 text-[12.5px] font-medium leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">{c.label}</span>
        {pickedMark && (
          <span data-picked-mark className="inline-flex items-center gap-1 text-[11.5px] font-semibold leading-4 text-[var(--ds-ink)]">
            <Check className="size-3 shrink-0" strokeWidth={2.75} aria-hidden />
            Picked
          </span>
        )}
        {line && <ConsequenceLine text={line} />}
        {c.recommended && <RecommendedWord />}
      </span>
      {on && !pickedMark && (
        <span className={`absolute end-1.5 top-1.5 grid size-5 place-items-center rounded-full border border-[var(--ds-hairline)] bg-[var(--ds-raised)] text-[var(--ds-ink)] ${SHADOW_SOFT}`} aria-hidden>
          <Check className="size-3" strokeWidth={2.75} />
        </span>
      )}
    </button>
  );
});
Tile.displayName = 'OptionTile';

/** The row of tiles: 4 across on a phone held sideways; three tiles in one row of three columns (never 2 + 1); else
 *  fixed widths that wrap. `fit`: the tiles fill their columns. */
const tileRowOf = (layout: OptionLayout, count: number): { row: string; fit: boolean } => {
  if (layout.across) return { row: 'grid grid-cols-4 gap-2', fit: true };
  const three = count === 3 && layout.tilePx ? TILE_ROW_3[layout.tilePx] : undefined;
  return three ? { row: three, fit: true } : { row: 'flex flex-wrap gap-2', fit: false };
};

// ── The card ─────────────────────────────────────────────────────────────────


type CardStudio = ComicStudioController;

/**
 * The question, with the speaker beside it (fn-readaloud) when `speaker` is set and this device has a voice: it reads
 * the question and the choices' words aloud. Without a question the speaker still reads the choices.
 */
const QuestionHead: React.FC<{ question?: string; choices: OptionChoice[]; speaker?: 'default' | 'kid' }> = ({ question, choices, speaker }) => {
  const speakerEl = speaker ? <SpeakChoices question={question} labels={choices.map((c) => c.label)} size={speaker} className={speaker === 'kid' ? '-my-3 -me-2.5' : '-my-2.5 -me-2'} /> : null;
  if (!question) return speakerEl ? <div className="mb-2 flex justify-end">{speakerEl}</div> : null;
  return (
    <div className="mb-3 flex min-w-0 items-start gap-2">
      <p className="min-w-0 flex-1 text-[14px] font-medium leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">{question}</p>
      {speakerEl}
    </div>
  );
};

/**
 * A Picked-for-you card: the choice the Director made, checked, and the others one free tap away. A radiogroup: the
 * checked tile takes Tab, arrows move (mirrored right to left), Enter or Space picks.
 */
const PickedCard: React.FC<{ card: OptionsCardData; studio: CardStudio; message?: Msg; layout: OptionLayout; choices: OptionChoice[]; kid: boolean }> = ({ card, studio, message, layout, choices, kid }) => {
  // The tap shows at once; the server's stamp (card.picked) takes over when it lands, or a refusal puts it back. The stamp
  // checks its tile only while the comic still holds it (shared/comic/pickedTile.ts, the rule pick_option uses): an Undo
  // from the reply's receipt, or an edit that took the pick back, leaves no tile checked, and a tap applies it again.
  const [local, setLocal] = useState<{ id: string; over: string | undefined } | null>(null);
  const [busy, setBusy] = useState(false);
  const stamped = typeof card.picked === 'string' ? card.picked : undefined;
  const stampedAction = choices.find((c) => c.id === stamped)?.action;
  const holds = useMemo(() => !studio.doc || tileHolds(studio.doc, stampedAction), [studio.doc, stampedAction]);
  const serverPicked = stamped && holds ? stamped : undefined;
  const current = local && local.over === stamped ? local.id : serverPicked;
  useEffect(() => {
    // A new stamp, or the comic now holding the tile this tap applied again (the same stamp), hands over to the server.
    if (local && (local.over !== stamped || (!busy && serverPicked === local.id))) setLocal(null);
  }, [local, stamped, serverPicked, busy]);
  const mounted = useRef(true);
  useEffect(() => () => void (mounted.current = false), []);
  const tiles = useRef(new Map<string, HTMLButtonElement>());
  const groupRef = useRef<HTMLDivElement>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const turnBusy = studio.turnLocked ?? studio.messageBusy;
  // Waiting (a pick applying, the Director busy) is aria-disabled, never `disabled`: the tile keeps keyboard focus, so a
  // keyboard or screen-reader user stays on the tile they picked and hears it become "Picked". A tap meanwhile does nothing.
  const disabled = !studio.doc || busy || !!turnBusy;
  const msgId = (message ?? messageOf(studio.doc, card.id))?.id;
  // The toast's Undo runs after later renders: it reads what is checked now, not what was checked when it was made.
  const live = useRef({ current, disabled, stamped, msgId });
  live.current = { current, disabled, stamped, msgId };

  const pick = async (c: OptionChoice, opts: { undo?: boolean } = {}) => {
    const now = live.current;
    if (now.disabled || c.id === now.current) return;
    // A tile with no free change of its own (a way forward for an idea) is the creator's words to the Director.
    if (!c.action || !now.msgId) {
      void studio.send((c.reply || c.label).trim());
      return;
    }
    const before = choices.find((o) => o.id === now.current);
    setLocal({ id: c.id, over: now.stamped });
    setBusy(true);
    let ok = true;
    let why: string | undefined;
    try {
      const outcome = actOutcomeOf(await studio.act({ type: 'pick_option', msgId: now.msgId, cardId: card.id, optionId: c.id }));
      ok = !outcome || (outcome.ok && !outcome.skipped);
      // A refusal the stream's closing `done` carried (no banner shows for it): its one line says why here.
      if (outcome && !outcome.ok && outcome.refused) why = outcome.error;
    } catch {
      ok = false;
    }
    if (!mounted.current) return;
    setBusy(false);
    // Refused (the chat moved on, the card was replaced): the check goes back, and the line says why.
    if (!ok) {
      setLocal(null);
      if (why) toast({ title: why, tone: 'attention' });
      return;
    }
    if (opts.undo || !before) {
      // Undo lands focus back on the tile it restored, so a screen reader hears "…, Picked".
      if (opts.undo) tiles.current.get(c.id)?.focus({ preventScroll: true });
      return;
    }
    toast({ title: `Picked “${c.label}”.`, tone: 'healthy', action: { label: 'Undo', onClick: () => void pick(before, { undo: true }) } });
  };

  const tabStop = focusId && choices.some((c) => c.id === focusId) ? focusId : current && choices.some((c) => c.id === current) ? current : choices[0]?.id;
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const keys = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(e.key) || !choices.length) return;
    e.preventDefault();
    const at = Math.max(0, choices.findIndex((c) => c.id === (focusId ?? tabStop)));
    const rtl = isRtl(groupRef.current);
    const forward = e.key === 'ArrowDown' || e.key === (rtl ? 'ArrowLeft' : 'ArrowRight');
    const next =
      e.key === 'Home' ? 0 : e.key === 'End' ? choices.length - 1 : (at + (forward ? 1 : -1) + choices.length) % choices.length;
    const id = choices[next].id;
    setFocusId(id);
    tiles.current.get(id)?.focus();
  };

  const visual = choices.some((c) => isVisual(c.visual));
  const tileRow = tileRowOf(layout, choices.length);
  return (
    <CardShell aria-label={card.question || 'Picked for you'} data-picked-card={card.about || ''} className="min-w-0 max-w-full">
      {/* Every Picked card can be heard: what the Director picked and the other choices. */}
      <QuestionHead question={card.question} choices={choices} speaker={kid ? 'kid' : 'default'} />
      {/* The text grid's three-across step reads the card's own width (a container), as the question card's does. */}
      <div className="[container-type:inline-size]">
        <div
          ref={groupRef}
          role="radiogroup"
          aria-label={card.question || 'Picked for you'}
          onKeyDown={onKeyDown}
          className={visual ? tileRow.row : cn('grid gap-2', TEXT_GRID[layout.textCols])}
        >
          {choices.map((c) => {
            const on = c.id === current;
            const common = {
              role: 'radio' as const,
              'aria-checked': on,
              tabIndex: c.id === tabStop ? 0 : -1,
              'aria-disabled': disabled || undefined,
              onFocus: () => setFocusId(c.id),
              onClick: () => void pick(c)
            };
            return visual ? (
              <Tile
                key={c.id}
                ref={(el) => {
                  if (el) tiles.current.set(c.id, el);
                  else tiles.current.delete(c.id);
                }}
                choice={c}
                on={on}
                pickedMark={on}
                layout={layout}
                fit={tileRow.fit}
                studio={studio}
                {...common}
              />
            ) : (
              <button
                key={c.id}
                ref={(el) => {
                  if (el) tiles.current.set(c.id, el);
                  else tiles.current.delete(c.id);
                }}
                type="button"
                data-option-text={c.id}
                className={cn(
                  `flex min-h-11 w-full min-w-0 items-start gap-2 rounded-[var(--ds-radius-control)] border px-3 py-2 text-start transition-colors duration-[var(--ds-motion-medium)] motion-reduce:transition-none ${FOCUS_RING} aria-disabled:cursor-not-allowed`,
                  on ? TILE_ON : `${TILE_OFF} aria-disabled:opacity-60`
                )}
                {...common}
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-[13px] font-medium leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">{c.label}</span>
                  {on && (
                    <span data-picked-mark className="inline-flex items-center gap-1 text-[11.5px] font-semibold leading-4 text-[var(--ds-ink)]">
                      <Check className="size-3 shrink-0" strokeWidth={2.75} aria-hidden />
                      Picked
                    </span>
                  )}
                  {lineOf(c) && <ConsequenceLine text={lineOf(c)!} clamp={false} />}
                  {c.recommended && <RecommendedWord />}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </CardShell>
  );
};

export interface OptionsCardProps {
  card: OptionsCardData;
  studio: ComicStudioController;
  message?: Msg;
  /** The question was over and the person tapped its line (CardRenderer). */
  reopened?: boolean;
  /** What "Not now" does here (CardRenderer folds the card at once); without it the tap asks the studio itself. */
  onNotNow?: () => void;
}

export const OptionsCard: React.FC<OptionsCardProps> = ({ card, studio, message, reopened, onNotNow }) => {
  const ff = useFormFactor();
  // A young or simple creator hears a question read aloud on a 48 px speaker (fn-readaloud).
  const { voice: creatorVoice } = useVoice(studio);
  const kid = creatorVoice === 'young' || creatorVoice === 'simple';
  const layout = optionLayoutFor(ff);
  const [picked, setPicked] = useState<string[]>([]);
  const [localAnswer, setLocalAnswer] = useState<string[] | null>(null);
  // The typed answer is a draft like the message box's (G20; services/composerDrafts.ts): it outlives the card, so
  // leaving the comic or a reload keeps it until it is sent.
  const draftOwner = useContext(DraftOwnerContext);
  const projectId = studio.doc?.id;
  const draftScope = useMemo(
    () => (draftOwner && projectId && typeof card.id === 'string' && card.id ? { owner: draftOwner, surface: 'director-answer' as const, id: `${projectId}:${card.id}` } : null),
    [draftOwner, projectId, card.id]
  );
  const customDraft = useComposerDraft(draftScope);
  const custom = customDraft.draft.text;
  const setCustom = customDraft.setText;
  // The own-answer box waits behind "Something else" (it opens on its own when it already holds words).
  const [customOpen, setCustomOpen] = useState(false);
  const customRef = useRef<HTMLInputElement>(null);
  const otherRef = useRef<HTMLButtonElement>(null);
  const { run, isPending } = useAction(studio.act);
  const adopter = useAdopt(studio);
  const projects = useSourceProjects();
  const all = Array.isArray(card.choices) ? card.choices.filter((c) => c && typeof c.label === 'string') : [];

  const serverAnswered = (card.answered || []).filter(Boolean);
  const answered = serverAnswered.length ? serverAnswered : localAnswer || [];
  const isAnswered = answered.length > 0;
  const wasChosen = (c: OptionChoice) => answered.includes(c.id) || answered.includes(c.label);
  // A phone shows 4 at most; the picked, the chosen and the Recommended one always stay.
  const keep = new Set<string>([...(typeof card.picked === 'string' ? [card.picked] : []), ...picked, ...all.filter((c) => c.recommended || wasChosen(c)).map((c) => c.id)]);
  const choices = capChoices(all, layout.cap, keep);
  const visual = choices.some((c) => isVisual(c.visual));

  // With the live queue on (agent-editor plan §3 A1) an answer can go whenever the server's turn lock is free — also
  // while renders still stream — and never while it is held (a director turn, a plan_pages run): send() would refuse it.
  // Without the queue, today's rule: not while a message is in flight.
  const turnBusy = studio.turnLocked ?? studio.messageBusy;
  const disabled = isAnswered || turnBusy || !studio.doc;

  if (card.blocking === false) return <PickedCard card={card} studio={studio} message={message} layout={layout} choices={choices} kid={kid} />;

  const answer = (ids: string[], text: string, opts: { decide?: boolean } = {}) => {
    const reply = text.trim();
    if (!reply || disabled) return;
    setLocalAnswer(ids.length ? ids : [reply]);
    // Name the card this answers (DIR-8): the server records it on THIS card — a typed answer
    // too — instead of guessing from the text (two open cards can share a label). "You decide" names no card: the
    // Director picks and says what in its reply, and the question it moves past settles on its own.
    const id = typeof card.id === 'string' && !opts.decide ? card.id : '';
    const ref = id ? { card: { id, ...(ids.length ? { choiceIds: ids } : { custom: reply }), ...(reopened ? { reopened: true } : {}) } } : undefined;
    const sent = studio.send(reopened ? reopenedReply(card.question, reply) : reply, ref);
    // Refused (the turn was locked after all; send() says why): the card opens again so the question can be answered,
    // with a typed answer back in its box.
    void Promise.resolve(sent)
      .then(sendOutcomeOf, () => 'refused' as const)
      .then((outcome) => {
        // A choice answered the card: words typed in its own-answer box have nowhere to go now.
        if (outcome !== 'refused') {
          if (ids.length) setCustom('');
          return;
        }
        setLocalAnswer(null);
        if (!ids.length && !opts.decide) setCustom((prev) => (prev.trim() ? prev : reply));
      });
  };

  const toggle = (c: OptionChoice) => setPicked((prev) => (prev.includes(c.id) ? prev.filter((id) => id !== c.id) : [...prev, c.id]));
  // A picture the person already has (find_images' options, STY-4): one tap adopts it (pick_option: free, no model call,
  // the question answered with it) and the Undo toast says what was added and from where.
  const adoptPicture = (c: OptionChoice) => {
    const act = c.action;
    const msgId = (message ?? messageOf(studio.doc, card.id))?.id;
    // A reopened question answers in words: the free tap belongs to the question while it is asked.
    if (!act || act.type !== 'library_use' || !msgId || disabled || reopened) return false;
    const v = isVisual(c.visual) && c.visual.kind === 'image' ? c.visual : undefined;
    const title = v?.from === 'comic' && v.projectId && v.projectId !== studio.doc?.id ? titleOfProject(projects, v.projectId) : undefined;
    const where = v?.from === 'image' ? ({ kind: 'image' } as const) : title ? ({ kind: 'comic', title } as const) : ({ kind: 'this' } as const);
    // A Studio Original's look (STY-5) names itself: "Added the look of West of the Glass Hills · free".
    const kit = kitAdoptItem(act.itemId);
    setLocalAnswer([c.id]);
    void adopter
      .pick({ msgId, cardId: card.id, optionId: c.id, itemId: act.itemId, owner: act.to ?? { kind: 'style' }, words: adoptToastWords(kit ? kit.label : c.label, kit ? { kind: 'this' } : where) })
      .then((ok) => {
        if (!ok) setLocalAnswer(null);
      });
    return true;
  };
  const onPick = (c: OptionChoice) => (card.multi ? toggle(c) : adoptPicture(c) ? undefined : answer([c.id], replyFor(c)));
  // Reopened, there is no open question for the Director to decide: the person came back to choose.
  const youDecide = offersYouDecide(card) && choices.length > 1 && !reopened;
  const showCustom = !!card.allowCustom && !isAnswered && (customOpen || !!custom.trim());
  const decided = isAnswered && !choices.some(wasChosen) && answered[0] === YOU_DECIDE;
  const tileRow = tileRowOf(layout, choices.length);
  // Free, and never waits on the Director: the question closes, the comic stays as it is.
  const notNow = onNotNow ?? (() => void run('not_now', { type: 'close_question', cardId: card.id }));
  const closeCustom = () => {
    setCustomOpen(false);
    requestAnimationFrame(() => otherRef.current?.focus());
  };
  const plain = !visual && plainChoices(choices);
  // A phone's tile is too narrow for what a choice means: there the picture leads a row and the words get the width.
  const pictureRows = visual && !!layout.tilePx && layout.tilePx <= 104 && choices.some((c) => lineOf(c) || c.recommended);
  const tiles = visual && !pictureRows;
  const artOf = (c: OptionChoice) => {
    const v = isVisual(c.visual) ? c.visual : undefined;
    return (
      <span className={cn('grid aspect-[4/3] w-[88px] shrink-0 place-items-center overflow-hidden rounded-[var(--ds-radius-control)] bg-[var(--ds-well)]', !fillsTile(v) && 'p-1.5')} aria-hidden>
        {v ? <OptionVisualArt visual={v} doc={studio.doc} urlFor={studio.urlFor} /> : null}
      </span>
    );
  };
  const Choice = plain ? QuestionPick : QuestionRow;

  return (
    <CardShell aria-label={card.question || 'Question'} className="min-w-0 max-w-full">
      <QuestionHead question={card.question} choices={choices} speaker={kid && !isAnswered ? 'kid' : undefined} />
      {tiles ? (
        <div className={cn(tileRow.row, 'mb-4')} role="group" aria-label="Choices" onKeyDown={onChoiceKeys}>
          {choices.map((c, i) => {
            const chosen = card.multi ? picked.includes(c.id) || wasChosen(c) : wasChosen(c);
            return (
              <Tile
                key={c.id}
                choice={c}
                on={chosen}
                layout={layout}
                fit={tileRow.fit}
                studio={studio}
                aria-pressed={chosen}
                aria-keyshortcuts={i < 9 ? String(i + 1) : undefined}
                disabled={disabled}
                title={c.description}
                onClick={() => onPick(c)}
                faded={isAnswered && !chosen}
                className={cn(!isAnswered && disabled && 'opacity-60')}
              />
            );
          })}
        </div>
      ) : (
        <div className={plain ? 'mb-4 flex flex-wrap gap-2' : cn(QUESTION_LIST, isAnswered && '-mb-4')} role="group" aria-label="Choices" onKeyDown={onChoiceKeys}>
          {choices.map((c, i) => {
            const chosen = card.multi ? picked.includes(c.id) || wasChosen(c) : wasChosen(c);
            return <Choice key={c.id} choice={c} n={i + 1} multi={card.multi} on={chosen} art={pictureRows ? artOf(c) : undefined} disabled={disabled} onClick={() => onPick(c)} faded={isAnswered && !chosen} />;
          })}
        </div>
      )}

      {showCustom && (
        <form
          className={cn('-mx-4 px-4 py-2', tiles || plain ? '-mt-2' : 'border-t border-[var(--ds-hairline)]')}
          onSubmit={(e) => {
            e.preventDefault();
            answer([], custom);
            setCustom('');
          }}
        >
          <div className={cn(FIELD_GROUP, 'min-h-10 py-1 pe-1 ps-3 coarse:min-h-[3.25rem]')}>
            <input
              ref={customRef}
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Escape' || custom.trim()) return;
                e.stopPropagation();
                closeCustom();
              }}
              disabled={disabled}
              placeholder="Your own answer"
              aria-label="Your own answer"
              className={cn(FIELD_EMBEDDED, 'text-[14px] text-[var(--ds-ink)] outline-none placeholder:text-[var(--ds-muted)] disabled:opacity-50 coarse:text-[16px]')}
            />
            <button
              type="submit"
              disabled={!custom.trim() || disabled}
              aria-label="Send answer"
              className={cn(`grid size-8 shrink-0 place-items-center ${RADIUS_CONTROL} ${ACCENT_FILL} ${ACCENT_FILL_HOVER} ${ON_ACCENT_TEXT} ${FOCUS_RING} transition-colors duration-[var(--ds-motion-fast)] motion-reduce:transition-none disabled:bg-transparent disabled:text-[var(--ds-muted)] coarse:size-11`)}
            >
              <CornerDownLeft className="size-4" aria-hidden />
            </button>
          </div>
        </form>
      )}

      {!isAnswered && (
        <QuestionFoot>
          {card.multi && (
            <PrimaryButton
              size="sm"
              className="tap-target me-1 ms-2"
              disabled={!picked.length || disabled}
              onClick={() => {
                const chosen = choices.filter((c) => picked.includes(c.id));
                answer(
                  chosen.map((c) => c.id),
                  joinChoices(chosen.map(replyFor))
                );
              }}
            >
              Done{picked.length ? ` (${picked.length})` : ''}
            </PrimaryButton>
          )}
          {youDecide && (
            <QuietAction disabled={disabled} data-you-decide onClick={() => answer([], YOU_DECIDE, { decide: true })}>
              {YOU_DECIDE}
            </QuietAction>
          )}
          {card.allowCustom && !showCustom && (
            <QuietAction
              ref={otherRef}
              disabled={disabled}
              aria-expanded={false}
              onClick={() => {
                setCustomOpen(true);
                requestAnimationFrame(() => customRef.current?.focus());
              }}
            >
              Something else
            </QuietAction>
          )}
          <QuietAction end data-not-now aria-disabled={isPending('not_now') || undefined} onClick={notNow}>
            {NOT_NOW}
          </QuietAction>
        </QuestionFoot>
      )}

      {adopter.toast}
      {decided && <p className="mt-2.5 text-[12px] text-[var(--ds-muted)]">You let the Director pick.</p>}
      {isAnswered && !decided && !choices.some(wasChosen) && answered[0] && (
        <p className="mt-2.5 text-[12px] text-[var(--ds-muted)] [overflow-wrap:anywhere]">
          You answered: <span className="text-[var(--ds-ink)]">“{answered[0]}”</span>
        </p>
      )}
    </CardShell>
  );
};
