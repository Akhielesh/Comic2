// The Look card (style-from-drawings.md § The Look card): the one card that shows a comic's look. Three variants:
//   • 'card'     the chat card the read posts (CardRenderer 'look', registered by ./index.ts): the drawings in a small
//                strip, then what I learned;
//   • 'panel'    inside "Your drawings" (YourDrawingsTile: the Style tab hero, the Style panel, the drawer), under the
//                tile's own strip and strength; the read's approval card shows here when the read must wait for one;
//   • 'handmade' the Book bench's look ("Drawn like the cover", NB-3): the drawing-only board, the measured crayons and
//                Change / Pick a look / Snap a drawing.
//
// What I learned (adults): an editable name, "Learned from 4 drawings", strength (card variant; locked to Inspired on
// published art), up to eight rows (the words, a CSS crop of the drawing it was seen in, "As drawn" then the read's
// alternatives as one radio group, Lines/Colour/Detail steps written to the comic's shared tune, "Say it your way" and
// "Not this"), the palette in its own row (the comic's own colour, ART_SCOPE, away from any price), and the footer:
// [Looks right] and "See the words". Every edit is free, with Undo. The kids card (an under-13 account, or a young or
// simple voice): Lines, Colours, Faces as chips of four words at most, 56 px, no strength, no words, no model names,
// "Yes, like that!" and Read to me.
//
// Characters in your drawings (adults; style-from-drawings.md § Same hand): the read found people and animals in the
// drawings. Each one's crop says what it is and offers [This is… ▸ name] or [Someone new]: a tap uses that drawing as
// the character's own picture, exactly as drawn and never drawn again (adopt_figure, free, with Undo). A suggestion,
// never a question; a figure already used reads "<name> · Drawn by you: used exactly as drawn".
//
// Reading costs: [Read my drawings · ≈X] is a direct ask (it starts on the tap and states its cost; the balance check
// still applies; a big spend waits for the approval card). The amount is the one quote the server gates with
// (shared/comic/style/readQuote.ts) and travels with the tap, so a price that grew asks again. Ink only: no hue, no
// spark, and the palette never sits beside the price.
//
// A Studio Original's look (STY-5; § Studio Originals as looks): only the Original leads → "The look", its 2-3 crops
// (alt "Texture: cut paper"), its words and palette, "From: West of the Glass Hills", Inspired by default (Exactly is
// allowed). The drawings lead too → each row's tag says where it comes from ("Your drawings" / "Original"; a tap swaps
// it when the other source has that row, free, with Undo), and the card asks once "Your drawings and Harbor both lead."
// [Mix them] (the default mix, answered) [Only my drawings] (the Original's crops leave Style; Undo adds the look back).

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, BookOpenText, Camera, Check, ChevronDown, Eye, Images, Palette, ScanSearch, UserPlus, UserRound } from 'lucide-react';
import { styleSamplesOn, youngCreatorOf } from '../../../shared/comic/capabilities';
import type { Card, ComicDoc } from '../../../shared/comic/doc';
import { effectiveRating } from '../../../shared/comic/safety';
import type { StyleStrength } from '../../../shared/comic/style/ops';
import { quoteStyleReadOf } from '../../../shared/comic/style/readQuote';
import { LOOK_NAME_MAX, personBannedWords, plainWords, TRAIT_CUSTOM_MAX } from '../../../shared/comic/style/traits';
import { kidsFinishFor } from '../../../shared/comic/voiceDoc';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { FilterChips } from '../../ds/FilterChips';
import { Segmented } from '../../ds/Segmented';
import { endToastClaim } from '../../ds/Toast';
import { ART_SCOPE, CHIP, CHIP_VARIANT, FIELD, FOCUS_RING, HAIRLINE, INK, MUTED, OVERLINE, RADIUS_CONTROL, RADIUS_PANEL, SECTION_CARD, SHADOW_SOFT, WRAP_TEXT } from '../../chat/studioDesign';
import { actOutcomeOf } from '../actOutcome';
import { InlineField } from '../board/ui';
import { SpeakChoices } from '../conversation/cards/SpeakChoices';
import { useCostFormat } from '../conversation/cost';
import type { CardProps } from '../extensions';
import type { LookView as HandmadeLookView } from '../handmade/castModel';
import { SafetyVeil } from '../safety/SafetyVeil';
import { UndoToast, claimUndoToast, useTimelineEdit, type TimelineEdit, type UndoEntry } from '../timeline/UndoToast';
import type { StudioController } from '../types';
import type { ComicStudioController } from '../useStudio';
import { useVoice } from '../voice/useVoice';
import { leadOps, STRENGTH_OPTIONS } from './drawingsModel';
import {
  chipOp,
  customWordsOf,
  groupLeadOps,
  kidsSpeech,
  LOOK_COPY,
  lookView,
  mixOp,
  onlyMineOps,
  sourceWord,
  swapOp,
  tuneOp,
  type LookCardView,
  type LookKit,
  type LookTraitRow
} from './lookModel';
import { fromLineOf, kitAdoptItem, SOURCE_COPY } from './sourceModel';
import { SourceSheet } from './SourceSheet';
import { figureCast, figureRows, SAME_HAND_COPY, type FigureRow } from './sameHandModel';
import '../handmade/handmade.css';

// The read's approval card, loaded when a read waits for one. A static import would close a loop (the refs drawer →
// Your drawings → this card → GateCard → the feature registry → the refs feature) that registers the refs card before
// it exists whenever the drawer loads first. The studio has GateCard loaded already, so this resolves at once.
const GateCard = React.lazy(() => import('../conversation/cards/GateCard').then((m) => ({ default: m.GateCard })));

export interface DrawingsLookCardProps {
  variant?: 'card' | 'panel';
  studio: StudioController;
  /** Force the kids card (the Gallery and tests); by default the account and the voice decide. */
  kids?: boolean;
  /** The caller's Undo bookkeeping (YourDrawingsTile shares its toast); without it the card shows its own. */
  edit?: TimelineEdit;
  className?: string;
}

export interface HandmadeLookCardProps {
  variant: 'handmade';
  look: HandmadeLookView;
  urlFor(path: string | undefined, width?: number): string | undefined;
  onChange(): void;
  onSnap?(): void;
}

export type LookCardProps = DrawingsLookCardProps | HandmadeLookCardProps;

/** The one Look card. */
export function LookCard(props: LookCardProps) {
  if (props.variant === 'handmade') return <HandmadeLook {...props} />;
  return <DrawingsLook {...props} />;
}

/** The chat card ('look'): the live card for the comic as it is now (an older one settles to its line). */
export const LookChatCard: React.FC<CardProps<Extract<Card, { type: 'look' }>>> = ({ studio }) => <LookCard variant="card" studio={studio} />;

/** Whether the Look card would show anything for this comic (the flag is on and the drawings lead). */
export const lookCardShows = (studio: Pick<StudioController, 'doc' | 'caps'>): boolean => {
  const doc = studio.doc;
  return !!doc && styleSamplesOn(studio.caps) && !doc.handmade && doc.style.lead === 'samples';
};

// ── The palette (the comic's own colour) ─────────────────────────────────────────────────────────

function Swatches({ palette, label }: { palette: readonly string[]; label: string }) {
  if (!palette.length) return null;
  return (
    <ul className={cn(ART_SCOPE, 'm-0 flex list-none flex-wrap gap-1.5 p-0')} aria-label={label} data-slot="look-palette">
      {palette.map((hex) => (
        <li key={hex} className="size-6 rounded-full border border-[var(--ds-hairline)]" style={{ backgroundColor: hex }} title={hex} />
      ))}
    </ul>
  );
}

// ── The handmade variant (NB-3's look card, unchanged) ───────────────────────────────────────────

function HandmadeLook({ look, urlFor, onChange, onSnap }: HandmadeLookCardProps) {
  const board = look.boardPath ? urlFor(look.boardPath, 480) : undefined;
  if (look.kind === 'none') {
    return (
      <section className={cn(SECTION_CARD, 'flex flex-col gap-3 p-4')} aria-label="The look">
        <p className={OVERLINE}>The look</p>
        <p className="m-0 text-[13px] leading-5 text-[var(--ds-ink)]">The book has no drawings to take the look from. Pick a look, or snap a drawing and it becomes the look.</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={onChange}>
            <Palette aria-hidden />
            Pick a look
          </Button>
          {onSnap && (
            <Button size="sm" variant="ghost" onClick={onSnap}>
              <Camera aria-hidden />
              Snap a drawing
            </Button>
          )}
        </div>
      </section>
    );
  }
  return (
    <section className={cn(SECTION_CARD, 'flex min-w-0 gap-3 p-3')} aria-label="The look">
      <div className={cn('relative aspect-[3/4] w-24 shrink-0 overflow-hidden border border-[var(--ds-hairline)] bg-[var(--ds-surface)]', RADIUS_CONTROL)}>
        {board ? <img src={board} alt="The cover's drawing, the look every page follows" className="absolute inset-0 size-full object-contain" /> : <span className={cn('absolute inset-0 flex items-center justify-center text-[12px]', MUTED)}>Getting it ready</span>}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="min-w-0">
          <p className={OVERLINE}>The look</p>
          <h3 className="m-0 text-[15px] font-semibold leading-6 text-[var(--ds-ink)]">{look.name}</h3>
          <p className={cn('m-0 text-[13px] leading-5', MUTED)}>{look.words}</p>
        </div>
        <Swatches palette={look.palette} label="The artist's crayons" />
        <div>
          <Button size="sm" variant="ghost" onClick={onChange}>
            <Palette aria-hidden />
            Change
          </Button>
        </div>
      </div>
    </section>
  );
}

// ── What I learned ───────────────────────────────────────────────────────────────────────────────

const KID_CHIPS = '[&_button]:min-h-14 [&_button]:px-4 [&_button]:text-[15px]';

/** A crop of the drawing a trait was seen in (CSS only, the signed sample; no new file). */
function EvidenceCrop({ studio, row, rating }: { studio: StudioController; row: LookTraitRow; rating: ReturnType<typeof effectiveRating>['rating'] }) {
  const ev = row.evidence;
  if (!ev) return null;
  const src = studio.urlFor(ev.ref, { width: 480 });
  return (
    <div className={cn('relative size-14 shrink-0 overflow-hidden bg-[var(--ds-well)]', RADIUS_CONTROL, HAIRLINE)} data-slot="look-evidence">
      <SafetyVeil asset={ev.ref} rating={rating}>
        {src ? (
          <img src={src} alt={ev.alt} loading="lazy" decoding="async" draggable={false} className="absolute max-w-none" style={{ width: ev.crop.width, height: ev.crop.height, left: ev.crop.left, top: ev.crop.top }} />
        ) : (
          <span className="studio-shimmer block h-full w-full" role="img" aria-label={ev.alt} />
        )}
      </SafetyVeil>
    </div>
  );
}

interface RowActions {
  chip(row: LookTraitRow, chip: string): void;
  step(row: LookTraitRow, step: 'less' | 'same' | 'more'): void;
  words(row: LookTraitRow, text: string): string | null;
  off(row: LookTraitRow, off: boolean): void;
  swap(row: LookTraitRow): void;
}

/** Where a row comes from when the drawings and an Original both lead: a tag; a tap swaps it when the other has it. */
function SourceTag({ row, kitTitle, onSwap }: { row: LookTraitRow; kitTitle: string; onSwap(): void }) {
  if (!row.source) return null;
  const word = sourceWord(row.source);
  // A label that names where the row comes from: the soft ink fill (ink words, no colour).
  const tag = cn(CHIP, CHIP_VARIANT.filled);
  if (!row.swap) {
    return (
      <span className={tag} data-source={row.source}>
        {word}
      </span>
    );
  }
  const now = row.source === 'original' ? kitTitle : LOOK_COPY.fromSamples.toLowerCase();
  const to = row.swap === 'original' ? kitTitle : LOOK_COPY.fromSamples.toLowerCase();
  return (
    <button type="button" className={cn(tag, 'hover:bg-[var(--ds-hover)] coarse:min-h-11 coarse:px-3', FOCUS_RING)} aria-label={LOOK_COPY.swapLabel(row.label, now, to)} data-source={row.source} onClick={onSwap}>
      {word}
      <ArrowLeftRight className="size-3 shrink-0" aria-hidden />
    </button>
  );
}

/** A Studio Original's crops (the signed copies in this comic's Style), each named for what it shows. */
function KitCrops({ studio, kit, rating, from }: { studio: StudioController; kit: LookKit; rating: ReturnType<typeof effectiveRating>['rating']; from: boolean }) {
  if (!kit.crops.length && !from) return null;
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-slot="look-kit">
      {kit.crops.length > 0 && (
        <ul className="m-0 flex min-w-0 list-none flex-wrap gap-2 p-0" aria-label={LOOK_COPY.kitCrops(kit.title)}>
          {kit.crops.map(({ ref, alt }) => {
            const src = studio.urlFor(ref, { width: 240 });
            return (
              <li key={ref.path} className={cn('relative size-16 shrink-0 overflow-hidden bg-[var(--ds-well)]', RADIUS_CONTROL, HAIRLINE)}>
                <SafetyVeil asset={ref} rating={rating}>
                  {src ? (
                    <img src={src} alt={alt} loading="lazy" decoding="async" draggable={false} className="h-full w-full object-cover" />
                  ) : (
                    <span className="studio-shimmer block h-full w-full" role="img" aria-label={alt} />
                  )}
                </SafetyVeil>
              </li>
            );
          })}
        </ul>
      )}
      {from && <p className={cn('m-0 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>{kit.from}</p>}
    </div>
  );
}

function TraitRow({
  studio,
  row,
  kids,
  rating,
  act,
  kitTitle
}: {
  studio: StudioController;
  row: LookTraitRow;
  kids: boolean;
  rating: ReturnType<typeof effectiveRating>['rating'];
  act: RowActions;
  kitTitle: string;
}) {
  const [saying, setSaying] = useState(false);
  const [draft, setDraft] = useState(row.custom);
  const [problem, setProblem] = useState<string | null>(null);
  const fieldId = useId();
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const why = act.words(row, draft);
    setProblem(why);
    if (!why) setSaying(false);
  };
  return (
    <li className="flex min-w-0 gap-3 border-t border-[var(--ds-hairline-soft)] py-3 first:border-t-0 first:pt-0" data-trait={row.id} data-off={row.off ? '' : undefined}>
      <EvidenceCrop studio={studio} row={row} rating={rating} />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="min-w-0">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <p className={cn(OVERLINE, 'm-0')}>{row.label}</p>
            <SourceTag row={row} kitTitle={kitTitle} onSwap={() => act.swap(row)} />
          </div>
          <p className={cn('m-0 font-medium leading-snug', INK, WRAP_TEXT, kids ? 'text-[16px]' : 'text-[14px]', row.off && 'line-through decoration-[var(--ds-muted)]')}>{row.shown}</p>
        </div>
        {row.off ? (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <p className={cn('m-0 text-[12.5px]', MUTED)}>{LOOK_COPY.offNote}</p>
            <Button size="sm" variant="ghost" onClick={() => act.off(row, false)}>
              {LOOK_COPY.bringBack}
            </Button>
          </div>
        ) : (
          <>
            <FilterChips<string>
              label={LOOK_COPY.chipsLabel(row.label)}
              value={row.selected}
              onChange={(chip) => act.chip(row, chip)}
              options={row.chips.map((c) => ({ value: c.id, label: c.label }))}
              className={cn('[&_button]:h-auto [&_button]:min-h-8 [&_button]:whitespace-normal [&_button]:py-1 [&_button]:text-left', kids && KID_CHIPS)}
            />
            {row.tune && (
              <FilterChips<'less' | 'same' | 'more'>
                label={LOOK_COPY.stepsLabel(row.label)}
                value={row.tune.value}
                onChange={(step) => act.step(row, step)}
                options={[
                  { value: 'less', label: row.tune.less },
                  { value: 'same', label: LOOK_COPY.same },
                  { value: 'more', label: row.tune.more }
                ]}
              />
            )}
            {!kids && (
              <div className="flex min-w-0 flex-wrap gap-1">
                <Button size="sm" variant="ghost" aria-expanded={saying} aria-controls={saying ? fieldId : undefined} onClick={() => setSaying((s) => !s)}>
                  {LOOK_COPY.sayIt}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => act.off(row, true)}>
                  {LOOK_COPY.notThis}
                </Button>
              </div>
            )}
            {!kids && saying && (
              <form id={fieldId} className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start" onSubmit={save}>
                <input
                  className={cn(FIELD, 'h-9 min-w-0 flex-1 px-3 text-[14px] coarse:h-11')}
                  value={draft}
                  maxLength={TRAIT_CUSTOM_MAX}
                  autoFocus
                  aria-label={`${LOOK_COPY.sayIt}: ${row.label}`}
                  aria-invalid={problem ? true : undefined}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setSaying(false);
                      setProblem(null);
                    }
                  }}
                />
                <div className="flex gap-1">
                  <Button size="sm" type="submit">
                    {LOOK_COPY.save}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setSaying(false);
                      setProblem(null);
                      setDraft(row.custom);
                    }}
                  >
                    {LOOK_COPY.cancel}
                  </Button>
                </div>
              </form>
            )}
            {problem && (
              <p className="m-0 text-[12.5px] leading-snug text-[var(--ds-ink)]" role="alert">
                {problem}
              </p>
            )}
          </>
        )}
      </div>
    </li>
  );
}

/**
 * The card's own strip (chat card): the drawings it learned from, a neutral ink scan line on each while it studies. A
 * sample adopted from another comic or from Images says where it came from under it ("From: Sky Lanterns"); the last
 * tile opens "Use a look from…" (STY-4: a picture the person already has, adopted free with Undo).
 */
function SampleStrip({ studio, view, studying, rating }: { studio: StudioController; view: LookCardView; studying: boolean; rating: ReturnType<typeof effectiveRating>['rating'] }) {
  const [sourceOpen, setSourceOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  if (!view.samples.length) return null;
  return (
    <>
      <ul className="m-0 flex min-w-0 list-none gap-2 overflow-x-auto p-0 pb-1 [scrollbar-width:thin]" aria-label="The drawings I learn from" data-slot="look-strip">
        {view.samples.map(({ ref, n }) => {
          const src = studio.urlFor(ref, { width: 160 });
          const from = fromLineOf(ref);
          const name = from ? `Drawing ${n}, ${from.replace(/^From: /, 'from ')}` : `Drawing ${n}`;
          return (
            <li key={ref.path} className="flex w-16 shrink-0 flex-col gap-0.5">
              <div className={cn('relative size-16 overflow-hidden bg-[var(--ds-well)]', RADIUS_CONTROL, HAIRLINE)}>
                <SafetyVeil asset={ref} rating={rating}>
                  {src ? <img src={src} alt={name} loading="lazy" decoding="async" draggable={false} className="h-full w-full object-cover" /> : <span className="studio-shimmer block h-full w-full" role="img" aria-label={name} />}
                </SafetyVeil>
                {studying && <span className="hm-scan" aria-hidden />}
              </div>
              {from && (
                <span className={cn('truncate text-[10.5px] leading-4', MUTED)} title={from} aria-hidden data-slot="look-from">
                  {from}
                </span>
              )}
            </li>
          );
        })}
        {styleSamplesOn(studio.caps) && (
          <li className="shrink-0">
            <button
              ref={opener}
              type="button"
              onClick={() => setSourceOpen(true)}
              aria-label={SOURCE_COPY.open}
              title={SOURCE_COPY.open}
              data-source-open=""
              className={cn('grid size-16 place-items-center bg-[var(--ds-surface-soft)] hover:bg-[var(--ds-hover)]', MUTED, RADIUS_CONTROL, HAIRLINE, FOCUS_RING)}
            >
              <Images className="size-5" aria-hidden />
            </button>
          </li>
        )}
      </ul>
      {styleSamplesOn(studio.caps) && <SourceSheet open={sourceOpen} onClose={() => setSourceOpen(false)} studio={studio} anchorRef={opener} />}
    </>
  );
}

// ── Characters in your drawings ─────────────────────────────────────────────────────────────────

type Rating = ReturnType<typeof effectiveRating>['rating'];

/** A figure's crop of the drawing it was found in (CSS only, the signed sample; no new file). */
function FigureCrop({ studio, row, rating }: { studio: StudioController; row: FigureRow; rating: Rating }) {
  const src = studio.urlFor(row.ref, { width: 480 });
  return (
    <div className={cn('relative size-14 shrink-0 overflow-hidden bg-[var(--ds-well)]', RADIUS_CONTROL, HAIRLINE)} data-slot="figure-crop">
      <SafetyVeil asset={row.ref} rating={rating}>
        {src ? (
          <img src={src} alt={row.alt} loading="lazy" decoding="async" draggable={false} className="absolute max-w-none" style={{ width: row.crop.width, height: row.crop.height, left: row.crop.left, top: row.crop.top }} />
        ) : (
          <span className="studio-shimmer block h-full w-full" role="img" aria-label={row.alt} />
        )}
      </SafetyVeil>
    </div>
  );
}

interface AdoptToast extends UndoEntry {
  /** What Undo names: the character and the crop it was given (adopt_figure_undo puts back what that crop replaced). */
  characterId: string;
  path: string;
}

/**
 * The figures the read found, each with [This is… ▸ name] and [Someone new]. A tap is adopt_figure (free); once the
 * character shows the drawing, an Undo toast takes it back exactly: adopt_figure_undo, one server commit that puts back
 * the character's picture, its drawings and how it was made (or removes someone new), and refuses if it changed since.
 */
function DrawingFigures({ studio, doc, rating }: { studio: StudioController; doc: ComicDoc; rating: Rating }) {
  const rows = useMemo(() => figureRows(doc), [doc]);
  const cast = useMemo(() => figureCast(doc), [doc]);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const [pending, setPending] = useState<{ key: string; characterId?: string } | null>(null);
  const [toast, setToast] = useState<AdoptToast | null>(null);
  const titleId = useId();
  const castId = useId();

  // The adoption lands as a server commit: once the row shows its character, the Undo is exact.
  useEffect(() => {
    if (!pending) return;
    const row = rows.find((r) => r.key === pending.key);
    const who = row?.adoptedBy;
    if (!who || (pending.characterId && who.id !== pending.characterId)) return;
    setPending(null);
    setToast({ id: claimUndoToast(), message: SAME_HAND_COPY.adopted(who.name), inverse: [], characterId: who.id, path: who.path });
  }, [pending, rows]);
  useEffect(() => {
    if (!toast) return;
    const id = toast.id;
    return () => endToastClaim(id);
  }, [toast]);

  if (!rows.length) return null;

  const adopt = async (row: FigureRow, characterId?: string) => {
    if (busy) return;
    setProblem(null);
    setSaid('');
    setBusy(row.key);
    try {
      const out = actOutcomeOf(await studio.act({ type: 'adopt_figure', sample: row.figure.sample, box: row.figure.box, ...(characterId ? { characterId } : {}) }));
      if (out && !out.ok && !out.aborted) setProblem(out.error || SAME_HAND_COPY.problem);
      else {
        setOpen(null);
        setPending({ key: row.key, ...(characterId ? { characterId } : {}) });
      }
    } catch {
      setProblem(SAME_HAND_COPY.problem);
    } finally {
      setBusy(null);
    }
  };

  const undo = async (entry: UndoEntry) => {
    const mine = toast?.id === entry.id ? toast : null;
    setToast(null);
    if (!mine) return;
    setProblem(null);
    try {
      const out = actOutcomeOf(await studio.act({ type: 'adopt_figure_undo', characterId: mine.characterId, path: mine.path }));
      if (out && !out.ok && !out.aborted) setProblem(out.error || SAME_HAND_COPY.problem);
      else setSaid(SAME_HAND_COPY.undone);
    } catch {
      setProblem(SAME_HAND_COPY.problem);
    }
  };

  return (
    <section className="flex min-w-0 flex-col gap-2 border-t border-[var(--ds-hairline-soft)] pt-3" aria-labelledby={titleId} data-slot="look-figures">
      <div className="min-w-0">
        <h4 id={titleId} className={cn(OVERLINE, 'm-0')}>
          {SAME_HAND_COPY.figuresTitle}
        </h4>
        <p className={cn('m-0 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>{SAME_HAND_COPY.figuresNote}</p>
      </div>
      <ul className="m-0 flex min-w-0 list-none flex-col p-0">
        {rows.map((row) => {
          const expanded = open === row.key;
          return (
            <li key={row.key} className="flex min-w-0 gap-3 border-t border-[var(--ds-hairline-soft)] py-3 first:border-t-0 first:pt-1" data-figure={row.figure.kind}>
              <FigureCrop studio={studio} row={row} rating={rating} />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <p className={cn('m-0 text-[14px] font-medium leading-snug', INK, WRAP_TEXT)}>
                  {row.kind} <span className={cn('font-normal', MUTED)}>· drawing {row.n}</span>
                </p>
                {row.adoptedBy ? (
                  <p className={cn('m-0 flex items-start gap-1.5 text-[13px] leading-5', INK, WRAP_TEXT)} data-slot="figure-adopted">
                    <Check className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span>
                      {row.adoptedBy.name} · {SAME_HAND_COPY.asDrawn}
                    </span>
                  </p>
                ) : (
                  <>
                    <div className="flex min-w-0 flex-wrap gap-1">
                      {cast.length > 0 && (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-expanded={expanded}
                          aria-controls={expanded ? `${castId}-${row.key}` : undefined}
                          disabled={!!busy}
                          onClick={() => setOpen(expanded ? null : row.key)}
                        >
                          <UserRound aria-hidden />
                          {SAME_HAND_COPY.thisIs}
                          <ChevronDown aria-hidden className={cn(expanded && 'rotate-180')} />
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" loading={busy === row.key && !expanded} disabled={!!busy} onClick={() => void adopt(row)}>
                        <UserPlus aria-hidden />
                        {SAME_HAND_COPY.someoneNew}
                      </Button>
                    </div>
                    {expanded && (
                      <ul id={`${castId}-${row.key}`} className="m-0 flex min-w-0 list-none flex-wrap gap-1 p-0" aria-label={SAME_HAND_COPY.thisIs}>
                        {cast.map((c) => (
                          <li key={c.id} className="min-w-0">
                            <Button size="sm" variant="outline" className="max-w-full" aria-label={SAME_HAND_COPY.thisIsName(c.name)} disabled={!!busy} onClick={() => void adopt(row, c.id)}>
                              <span className="truncate">{c.name}</span>
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {problem && (
        <p className="m-0 text-[12.5px] leading-snug text-[var(--ds-ink)]" role="alert">
          {problem}
        </p>
      )}
      <p className="sr-only" role="status" aria-live="polite">
        {said}
      </p>
      <UndoToast entry={toast} onUndo={(e) => void undo(e)} onDismiss={() => setToast(null)} />
    </section>
  );
}

function DrawingsLook({ studio, variant = 'card', kids: forced, edit: shared, className }: DrawingsLookCardProps) {
  const own = useTimelineEdit(studio);
  const edit = shared ?? own;
  const cost = useCostFormat(studio);
  const { voice } = useVoice(studio);
  const [problem, setProblem] = useState<string | null>(null);
  const [nameProblem, setNameProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [showWords, setShowWords] = useState(false);
  const titleId = useId();
  const wordsId = useId();
  const questionId = useId();
  // "Only my drawings": its Undo adds the Original's look back (free), so the kit comes back whole.
  const [kitOff, setKitOff] = useState<(UndoEntry & { itemId: string }) | null>(null);
  useEffect(() => {
    if (!kitOff) return undefined;
    const id = kitOff.id;
    return () => endToastClaim(id);
  }, [kitOff]);
  const doc = studio.doc;
  const kids = forced ?? kidsFinishFor(youngCreatorOf(studio.caps), doc, voice);
  const byok = !!studio.caps?.byok;
  const view = useMemo(() => (doc ? lookView(doc, studio.caps, { kids, byok }) : null), [doc, studio.caps, kids, byok]);
  if (!doc || !view || !view.on) return null;

  const rating = effectiveRating(doc, studio.caps?.ratingCeiling).rating;
  const gate = doc.gate && doc.gate.status === 'open' && doc.gate.action.type === 'read_style' ? doc.gate : null;
  const card = variant === 'card';
  const studying = view.state === 'studying';
  // What a read learned stays on show while stale or after a failed read again: the pages still follow it.
  const hasWords = view.learned;

  const read = async () => {
    if (sending) return;
    setProblem(null);
    setSending(true);
    try {
      // The price the button showed travels with the tap: a server price that grew since asks again.
      const quotedUsd = quoteStyleReadOf(studio.doc ?? doc, { byok }).usd;
      const out = actOutcomeOf(await studio.act({ type: 'read_style', quotedUsd }));
      if (out && !out.ok && !out.aborted) setProblem(out.error || LOOK_COPY.problem);
    } catch {
      // act resolves its outcome; a throw here is a transport failure, shown in the card's own calm words.
      setProblem(LOOK_COPY.problem);
    } finally {
      setSending(false);
    }
  };

  const act: RowActions = {
    chip: (row, chip) => {
      if (chip === row.selected || chip === 'custom') return;
      const label = row.chips.find((c) => c.id === chip)?.label ?? LOOK_COPY.asDrawn;
      edit.commit([chipOp(row.id, chip)], `${row.label}: ${chip === 'drawn' ? LOOK_COPY.asDrawn.toLowerCase() : label}.`, { label: `Change ${row.label.toLowerCase()}` });
    },
    step: (row, step) => {
      if (!row.tune || step === row.tune.value) return;
      const words = step === 'less' ? row.tune.less : step === 'more' ? row.tune.more : null;
      const message = words ? `${row.label}: a step ${words.toLowerCase()} than your drawings.` : `${row.label}: as your drawings.`;
      edit.commit([tuneOp(row.tune.key, step)], message, { label: `Tune ${row.label.toLowerCase()}` });
    },
    words: (row, text) => {
      const { words, banned } = customWordsOf(text);
      if (banned) return LOOK_COPY.banned(banned);
      if (words === row.custom) return null;
      edit.commit([{ op: 'style_trait', id: row.id, custom: words || null }], words ? `${row.label}: your words are kept.` : `${row.label}: back to what I saw.`, { label: `Say ${row.label.toLowerCase()} your way` });
      return null;
    },
    off: (row, off) =>
      edit.commit([{ op: 'style_trait', id: row.id, off }], off ? `${row.label}: kept off the pages.` : `${row.label}: back on the pages.`, { label: off ? 'Not this' : 'Bring a trait back' }),
    swap: (row) => {
      if (!row.swap || !view.kit) return;
      const to = row.swap === 'original' ? view.kit.title : LOOK_COPY.fromSamples.toLowerCase();
      edit.commit(swapOp(row), LOOK_COPY.swapped(row.label, to), { label: `Swap where ${row.label.toLowerCase()} comes from` });
    }
  };

  const rename = (value: string) => {
    const name = plainWords(value, LOOK_NAME_MAX);
    const banned = name ? personBannedWords(name)[0] : undefined;
    if (banned) {
      setNameProblem(LOOK_COPY.banned(banned));
      return;
    }
    setNameProblem(null);
    if (name === (doc.style.profile?.name ?? '').trim() || (!name && !view.nameEdited)) return;
    edit.commit([{ op: 'style_look', name: name || null }], name ? `The look is called “${name}”.` : 'The look takes its name from your drawings again.', { label: 'Name the look' });
  };
  const confirm = () => edit.commit([{ op: 'style_look', confirmed: true }], LOOK_COPY.confirmed, { label: LOOK_COPY.looksRight });
  const strength = (value: StyleStrength) => void studio.patch(leadOps(doc, value), { label: value === 'exact' ? 'Exactly like mine' : 'Inspired by them' });
  const leaveOut = (path: string) => edit.commit([{ op: 'style_sample', path, hidden: true }], LOOK_COPY.leftOut, { label: 'Leave a picture out' });
  const pickGroup = (index: number) =>
    edit.commit(groupLeadOps(doc, view.mixed ?? [], index), `Style ${index} leads. The other drawings are kept in Style.`, { label: 'Pick the style that leads' });
  const mix = () => edit.commit([{ op: 'style_look', confirmed: true }], 'Both styles are mixed.', { label: LOOK_COPY.mixThem });
  // The drawings and a Studio Original both lead: "Mix them" answers the question (the pages already follow the mix).
  const mixKit = () => edit.commit([mixOp(Date.now())], LOOK_COPY.mixDone, { label: LOOK_COPY.mixThem });
  const onlyMine = () => {
    const kit = view.kit;
    const ops = onlyMineOps(doc);
    const item = kit ? kitAdoptItem(kit.key) : null;
    if (!kit || !ops.length) return;
    // Off the studio's own stack: its Undo (a plain re-add) could not bring the look back; this toast's Undo does.
    void studio.patch(ops, { undo: false, label: LOOK_COPY.onlyMine });
    if (item) setKitOff({ id: claimUndoToast(), message: LOOK_COPY.onlyMineDone(kit.title), inverse: [], itemId: item.itemId });
  };

  const readLabel = `${view.state === 'measured' ? LOOK_COPY.read : LOOK_COPY.readAgain} · ${cost.approx(view.readUsd)}`;
  const spoken = studying
    ? LOOK_COPY.studying
    : hasWords
      ? `${view.from}. ${view.state === 'stale' ? LOOK_COPY.stale : ''}`.trim()
      : view.state === 'failed'
        ? LOOK_COPY.failed
        : view.from;

  const header = (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="min-w-0">
        {!kids && <p className={cn(OVERLINE, 'm-0')}>{view.kitOnly ? LOOK_COPY.kitOverline : LOOK_COPY.overline}</p>}
        {hasWords && !kids ? (
          <InlineField label={LOOK_COPY.nameLabel} value={view.name} maxLength={LOOK_NAME_MAX} onCommit={rename} allowEmpty={view.nameEdited} inputClassName="text-[15px] font-semibold" />
        ) : (
          <h3 id={titleId} className={cn('m-0 font-semibold leading-snug', INK, WRAP_TEXT, kids ? 'text-[18px]' : 'text-[15px]')}>
            {kids ? LOOK_COPY.kidsTitle : view.name}
          </h3>
        )}
        {nameProblem && (
          <p className="m-0 text-[12.5px] leading-snug text-[var(--ds-ink)]" role="alert">
            {nameProblem}
          </p>
        )}
        <p className={cn('m-0 text-[12.5px] leading-snug', MUTED)}>{view.from}</p>
      </div>
      {card && !kids && hasWords && (
        <div className="flex min-w-0 flex-col gap-1">
          <Segmented<StyleStrength> label={LOOK_COPY.strengthLabel} value={view.strength} onChange={strength} options={STRENGTH_OPTIONS} disabled={view.strengthLocked} fullWidth />
          {view.strengthLocked && <p className={cn('m-0 text-[12px] leading-snug', MUTED)}>{LOOK_COPY.strengthLocked}</p>}
        </div>
      )}
      <div className="min-w-0">
        <Swatches palette={view.palette} label={LOOK_COPY.palette} />
      </div>
    </div>
  );

  const notes = (
    <div className="flex min-w-0 flex-col gap-2 empty:hidden">
      {studying && (
        <p className={cn('m-0 flex items-center gap-2 text-[13px] leading-5', INK)}>
          <ScanSearch className="size-4 shrink-0" aria-hidden />
          <span>
            {LOOK_COPY.studying} <span className={MUTED}>{LOOK_COPY.studyingLeave}</span>
          </span>
        </p>
      )}
      {!view.kitOnly && view.state === 'measured' && <p className={cn('m-0 text-[13px] leading-5', MUTED)}>{view.fresh ? LOOK_COPY.freshLine : LOOK_COPY.measuredLine}</p>}
      {!view.kitOnly && view.state === 'failed' && <p className={cn('m-0 text-[13px] leading-5', INK)}>{LOOK_COPY.failed}</p>}
      {!view.kitOnly && view.state === 'stale' && <p className={cn('m-0 text-[13px] leading-5', INK)}>{LOOK_COPY.stale}</p>}
      {view.mixOffer && view.kit && (
        <div className="flex min-w-0 flex-col gap-2" role="group" aria-label={LOOK_COPY.bothLead(view.kit.title)} data-slot="look-mix">
          <p className={cn('m-0 text-[13px] font-medium leading-5', INK, WRAP_TEXT)}>
            {LOOK_COPY.bothLeadBefore}
            <em>{view.kit.title}</em>
            {LOOK_COPY.bothLeadAfter}
          </p>
          {!kids && <p className={cn('m-0 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>{LOOK_COPY.mixLine}</p>}
          <div className="flex min-w-0 flex-wrap gap-2">
            <Button size="sm" variant="outline" className={cn(kids && 'min-h-14 px-5 text-[16px]')} onClick={mixKit}>
              {LOOK_COPY.mixThem}
            </Button>
            <Button size="sm" variant="ghost" className={cn(kids && 'min-h-14 px-5 text-[16px]')} onClick={onlyMine}>
              {LOOK_COPY.onlyMine}
            </Button>
          </div>
        </div>
      )}
      {view.published && <p className={cn('m-0 text-[13px] leading-5', INK)}>{LOOK_COPY.published}</p>}
      {view.thin && !studying && <p className={cn('m-0 text-[13px] leading-5', MUTED)}>{LOOK_COPY.thin}</p>}
      {view.mixed && (
        <div className="flex min-w-0 flex-col gap-2" role="group" aria-label={LOOK_COPY.mixed} data-slot="look-mixed">
          <p className={cn('m-0 text-[13px] font-medium leading-5', INK)}>{LOOK_COPY.mixed}</p>
          <div className="grid min-w-0 grid-cols-2 gap-2">
            {view.mixed.map((g) => {
              const src = g.cover ? studio.urlFor(g.cover, { width: 240 }) : undefined;
              return (
                <button
                  key={g.index}
                  type="button"
                  aria-label={LOOK_COPY.styleTileName(g.index, g.paths.length)}
                  onClick={() => pickGroup(g.index)}
                  className={cn('flex min-w-0 flex-col items-stretch gap-1 bg-[var(--ds-surface-soft)] p-1.5 text-left hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, HAIRLINE, FOCUS_RING, kids && 'min-h-14')}
                >
                  <span className="relative block aspect-square overflow-hidden bg-[var(--ds-well)]">
                    {g.cover && src ? (
                      <SafetyVeil asset={g.cover} rating={rating}>
                        <img src={src} alt="" loading="lazy" decoding="async" draggable={false} className="h-full w-full object-cover" />
                      </SafetyVeil>
                    ) : null}
                  </span>
                  <span className={cn('text-[12.5px] font-medium leading-snug', INK)}>{LOOK_COPY.styleTile(g.index, g.paths.length)}</span>
                </button>
              );
            })}
          </div>
          {!kids && (
            <div>
              <Button size="sm" variant="ghost" onClick={mix}>
                {LOOK_COPY.mixThem}
              </Button>
            </div>
          )}
        </div>
      )}
      {view.blocked.length > 0 && (
        <ul className="m-0 flex min-w-0 list-none flex-col gap-2 p-0" aria-label="Pictures that look like a photo or writing" data-slot="look-blocked">
          {view.blocked.map((b) => {
            const src = studio.urlFor(b.ref, { width: 120 });
            return (
              <li key={b.ref.path} className="flex min-w-0 flex-wrap items-center gap-2">
                <span className={cn('relative size-10 shrink-0 overflow-hidden bg-[var(--ds-well)]', RADIUS_CONTROL, HAIRLINE)}>
                  <SafetyVeil asset={b.ref} rating={rating}>
                    {src ? <img src={src} alt={`Drawing ${b.n}`} loading="lazy" decoding="async" draggable={false} className="h-full w-full object-cover" /> : null}
                  </SafetyVeil>
                </span>
                <p className={cn('m-0 min-w-0 flex-1 text-[13px] leading-snug', INK, WRAP_TEXT)}>
                  Drawing {b.n}: {LOOK_COPY.blocked}
                </p>
                <Button size="sm" variant="outline" onClick={() => leaveOut(b.ref.path)}>
                  {LOOK_COPY.leaveOut}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  const rows = hasWords && view.rows.length > 0 && (
    <ul className="ds-fade-in m-0 flex min-w-0 list-none flex-col p-0" aria-label={kids ? LOOK_COPY.kidsTitle : LOOK_COPY.title} data-slot="look-rows">
      {view.rows.map((row) => (
        <TraitRow key={row.id} studio={studio} row={row} kids={kids} rating={rating} act={act} kitTitle={view.kit?.title ?? ''} />
      ))}
    </ul>
  );

  const never = !kids && hasWords && view.never.length > 0 && (
    <p className={cn('m-0 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>
      {LOOK_COPY.never}: {view.never.join(', ')}
    </p>
  );

  const footer = (
    <div className="flex min-w-0 flex-col gap-2" data-slot="look-footer">
      {hasWords && view.state === 'read' && kids && !view.confirmed && (
        <p id={questionId} className={cn('m-0 text-[16px] font-semibold leading-snug', INK, WRAP_TEXT)}>
          {LOOK_COPY.kidsQuestion}
        </p>
      )}
      {hasWords && view.state === 'read' && (
        <div
          className="flex min-w-0 flex-wrap items-center gap-2"
          {...(kids && !view.confirmed ? { role: 'group', 'aria-labelledby': questionId } : {})}
        >
          {view.confirmed ? (
            <p className={cn('m-0 flex items-center gap-1.5 text-[13px] leading-5', INK)}>
              <Check className="size-4 shrink-0" aria-hidden />
              {LOOK_COPY.confirmed}
            </p>
          ) : (
            <Button variant="outline" className={cn(kids && 'min-h-14 px-5 text-[16px]')} onClick={confirm}>
              <Check aria-hidden />
              {kids ? LOOK_COPY.kidsYes : LOOK_COPY.looksRight}
            </Button>
          )}
          {!kids && view.words && (
            <Button variant="ghost" size="sm" aria-expanded={showWords} aria-controls={wordsId} onClick={() => setShowWords((s) => !s)}>
              <Eye aria-hidden />
              {showWords ? LOOK_COPY.hideWords : LOOK_COPY.seeWords}
            </Button>
          )}
          {kids && <SpeakChoices question={LOOK_COPY.kidsQuestion} labels={kidsSpeech(view)} size="kid" />}
        </div>
      )}
      {!kids && showWords && view.words && (
        <div id={wordsId} className={cn('bg-[var(--ds-surface-soft)] p-3', RADIUS_CONTROL)}>
          <p className={cn(OVERLINE, 'm-0 mb-1')}>{LOOK_COPY.wordsNote}</p>
          <p className={cn('m-0 text-[13px] leading-5', INK, WRAP_TEXT)}>{view.words}</p>
        </div>
      )}
      {view.canRead && !studying && !gate && (
        <div className="flex min-w-0 flex-col items-stretch gap-1.5 sm:flex-row sm:items-center sm:gap-3">
          {/* The label ends in what it costs, so on a phone it wraps rather than being cut. */}
          <Button className={cn('h-auto min-h-9 py-1.5 coarse:min-h-11', kids && 'min-h-14 px-5 text-[16px]')} loading={sending} onClick={() => void read()}>
            <BookOpenText aria-hidden />
            <span data-slot="button-label" className={cn(WRAP_TEXT, 'whitespace-normal text-left leading-5')}>
              {readLabel}
            </span>
          </Button>
          <p className={cn('m-0 min-w-0 text-[12px] leading-4', MUTED)}>{kids ? LOOK_COPY.kidsReadNote : LOOK_COPY.readNote}</p>
        </div>
      )}
      {gate && !card && (
        <React.Suspense fallback={null}>
          <GateCard card={{ type: 'gate', id: `look_${gate.id}`, gateId: gate.id }} studio={studio as ComicStudioController} />
        </React.Suspense>
      )}
      {problem && (
        <p className="m-0 text-[13px] leading-5 text-[var(--ds-ink)]" role="alert">
          {problem}
        </p>
      )}
    </div>
  );

  const body = (
    <>
      <p className="sr-only" role="status" aria-live="polite" data-slot="look-live">
        {spoken}
      </p>
      {header}
      {view.kit && card && <KitCrops studio={studio} kit={view.kit} rating={rating} from={!view.kitOnly} />}
      {card && <SampleStrip studio={studio} view={view} studying={studying} rating={rating} />}
      {notes}
      {rows}
      {never}
      {!kids && hasWords && <DrawingFigures studio={studio} doc={doc} rating={rating} />}
      {footer}
    </>
  );

  const kitToast = (
    <UndoToast
      entry={kitOff}
      onUndo={(entry) => {
        setKitOff(null);
        void studio.act({ type: 'library_use', itemId: (entry as UndoEntry & { itemId: string }).itemId });
      }}
      onDismiss={() => setKitOff(null)}
    />
  );

  if (card) {
    return (
      <section
        aria-label={kids ? LOOK_COPY.kidsTitle : view.kitOnly ? LOOK_COPY.kitTitle : LOOK_COPY.title}
        data-slot="look-card"
        data-state={view.state}
        data-kids={kids ? '' : undefined}
        className={cn('flex min-w-0 max-w-full flex-col gap-3 bg-[var(--ds-surface)] p-4', RADIUS_PANEL, HAIRLINE, SHADOW_SOFT, className)}
      >
        {body}
        {!shared && <UndoToast entry={own.toast} onUndo={own.undo} onDismiss={own.dismiss} />}
        {kitToast}
      </section>
    );
  }
  return (
    <div
      role="group"
      aria-label={kids ? LOOK_COPY.kidsTitle : LOOK_COPY.title}
      data-slot="look-panel"
      data-state={view.state}
      data-kids={kids ? '' : undefined}
      className={cn('flex min-w-0 flex-col gap-3 border-t border-[var(--ds-hairline-soft)] pt-3', className)}
    >
      {body}
      {!shared && <UndoToast entry={own.toast} onUndo={own.undo} onDismiss={own.dismiss} />}
      {kitToast}
    </div>
  );
}

export default LookCard;
