// The Book card (docs/features/simple-creation.md § The Book card): the comic's one offer, in every voice, from the first
// story until every page is drawn (WorkPlanCard renders this for a 'book' plan while it is offered; running, paused and
// closed the book keeps WorkPlanCard's stepper). About 300 px on a phone, six controls and nothing to scroll:
//   - the look's picture beside three short rows, each a free picker (PicturePicker: a sheet on phones, a popover else):
//       Look        the looks drawn for this book, the person's drawing or a Studio Original's look, then the six sample
//                   looks ("All looks" opens the Look tab). A tap chooses; with pages drawn it asks once first
//                   (style/SwitchLook.tsx), the same question as in the chat and on the Look tab;
//       Length      "12 pages"; once the pages are written it is their real number and opens the list of them (the count
//                   then changes in the chat, where the story changes with it);
//       Characters  "Bo + 2": rename, remove, add;
//     a pick is a free patch with its Undo; the server prices the offered book again under the same plan;
//   - In your book (BookParts.tsx): its pages in reading order, always there. Change opens the parts, who it is for, what
//     each step costs and, while the pages are not written, "Show me the pages before you draw";
//   - Approve with the whole price ("Make it!" for the young and simple voices) and Not now, the most it can cost and what
//     is left in one small line under them. How the price moved is said only on the card of the reply that moved it.
// While the book waits for something else (a look to pick, a question; workPlan.ts offerWaits) the card is one line without
// a button, and comes back by itself. When the money does not cover it, it says what it needs, and the shorter book that
// fits while the pages are still to be written; a young creator reads "Ask a grown-up for more" (never a top-up).
// Ink on paper: no colour sits on or beside the price or its button (the Colour layer rule).

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronDown, Palette, Plus, Trash2 } from 'lucide-react';
import { BOOK_LENGTHS, lengthCounts, minutesWords, pagesWords } from '../../../shared/comic/bookShape';
import { newId, type Character, type ComicDoc, type WorkPlan } from '../../../shared/comic/doc';
import { chosenLookId } from '../../../shared/comic/keptLook';
import type { DocOp } from '../../../shared/comic/ops';
import { pageTargets } from '../../../shared/comic/plan';
import { splitHeldBack } from '../../../shared/comic/pagePlanCheck';
import { isKidsAudience, isLittleKidsAudience } from '../../../shared/comic/safety';
import { isSampleLook } from '../../../shared/comic/sampleLooks';
import { styleSamplesOn } from '../../../shared/comic/capabilities';
import { samplesLed, styleSamplesOf } from '../../../shared/comic/style/sampleSet';
import { isLibraryLook, kitKeyOfRefs, kitRefsOf } from '../../../shared/comic/style/mix';
import { kitOf } from '../../../shared/comic/originalStyles';
import { getStylePreset, rankPresets } from '../../../shared/comic/stylePresets';
import { plainCopy } from '../../../shared/comic/voice';
import { youngPersonIn } from '../../../shared/comic/voiceDoc';
import { OFFER_WAIT_WORDS, offerWaits, pagesFirstRow, planMaxUsd, planTotalUsd, scaledBookTotal, stopHeadline, wasLine } from '../../../shared/comic/workPlan';
import { cn } from '../../../lib/utils';
import { DictationButton } from '../../chat/DictationButton';
import { FOCUS_RING, FOCUS_RING_FLUSH, INK, MUTED, OVERLINE, WRAP_TEXT } from '../../chat/studioDesign';
import { Segmented } from '../../ds/Segmented';
import { isPhoneLayout } from '../mobile/formFactor';
import { useFormFactor } from '../mobile/useFormFactor';
import type { ComicStudioController } from '../useStudio';
import { useVoice } from '../voice/useVoice';
import { useCostFormat } from '../conversation/cost';
import { CardShell, GhostButton, PrimaryButton } from '../conversation/ui';
import { CLEAR, presetOps } from '../board/boardModel';
import { HeldBackNote } from '../board/HeldBackNote';
import { SwitchRow } from '../board/ui';
import { PagesGlyph } from '../conversation/cards/OptionsCard';
import { useAction } from '../conversation/cards/useAction';
import { leftText, spendButtonName, stepPriceText } from '../conversation/cards/workPlanWords';
import { LookArt } from '../library/LookArt';
import { KitArt } from '../library/KitArt';
import { askForLooks } from '../style/openLooks';
import { SwitchLook, switchWords } from '../style/SwitchLook';
import { BookPartsPanel, BookPartsRow } from './BookParts';
import { chosenLookUrl, drawnLookTiles, type LookChoice } from './drawnLookTiles';
import { PicturePicker, PickerTiles, type PickerTile } from './PicturePicker';

type Studio = Pick<ComicStudioController, 'act' | 'doc' | 'byok' | 'caps' | 'patch' | 'undo' | 'canUndo' | 'urlFor' | 'openPage' | 'writingPages'> &
  // "All looks" opens the Look tab: shown where there is a board to open it on.
  Partial<Pick<ComicStudioController, 'setTab'>>;

/** "Bo", "Bo + 1", "Bo + 2"; "None yet" before the story names any. */
export const charactersWords = (cast: readonly Pick<Character, 'name' | 'tier'>[]): string => {
  if (!cast.length) return 'None yet';
  const lead = cast.find((c) => c.tier === 'lead') ?? cast[0];
  const name = lead.name.trim() || 'Your hero';
  return cast.length === 1 ? name : `${name} + ${cast.length - 1}`;
};

/** The characters in the order the card names them: the lead first. */
const leadFirst = (cast: readonly Character[]): Character[] => [...cast].sort((a, b) => Number(b.tier === 'lead') - Number(a.tier === 'lead'));

/** Was a sample look? (Only these have pictures to show; a handmade or a hand-made style has none.) */
const sampleLook = (id: string | undefined): boolean => !!id && isSampleLook(id);

/**
 * "Your drawing": the written style of the sample look or the drawn look taken away again, so the drawings (style.refs,
 * kept) guide the look as they did after the Simple start. One patch with its own Undo; nothing when it would change nothing.
 *
 * `samplesOn` (COMIC_STYLE_SAMPLES for this person; style-from-drawings.md): the drawings in Style LEAD the look again,
 * exactly as the Simple start set it (a picked look handed the lead back to the words), and the look counts as chosen.
 */
export const drawingLookOps = (doc: Pick<ComicDoc, 'style'>, samplesOn = false): DocOp[] => {
  const lead = samplesOn && styleSamplesOf(doc).length > 0 && doc.style.lead !== 'samples';
  const look = !!doc.style.presetId || !!chosenLookId(doc);
  if (!look && !lead) return [];
  const ops: DocOp[] = [];
  if (look) {
    ops.push({
      op: 'style',
      patch: {
        // Flag off: today's patch exactly (the written look taken away, nothing chosen).
        status: lead || (samplesOn && doc.style.lead === 'samples') ? 'drafted' : 'empty',
        presetId: CLEAR,
        name: CLEAR,
        spec: CLEAR,
        palette: CLEAR,
        linework: CLEAR,
        avoid: CLEAR,
        ...(doc.style.board ? { board: CLEAR } : {})
      }
    });
  } else if (doc.style.status === 'empty') {
    ops.push({ op: 'style', patch: { status: 'drafted' } });
  }
  if (lead) ops.push({ op: 'style_lead', lead: 'samples', strength: doc.style.strength ?? 'exact' });
  return ops;
};

const ROW = cn(
  'tap-target flex min-h-11 w-full min-w-0 items-center gap-2 px-3 text-start',
  'enabled:hover:bg-[var(--ds-hover)] disabled:cursor-not-allowed disabled:opacity-60',
  FOCUS_RING_FLUSH
);

/** One short row of the card. Its name is its own words ("Look: Storybook watercolour. Change"), so a person driving the
 *  screen by voice can say what they see; only the punctuation and "Change" are for screen readers alone. */
const BookRow = React.forwardRef<HTMLButtonElement, { name: string; label: string; value: string; disabled?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>>(function BookRow(
  { name, label, value, disabled, ...rest },
  ref
) {
  return (
    <button ref={ref} type="button" disabled={disabled} data-book-row={name} className={ROW} {...rest}>
      <span className={cn(OVERLINE, 'shrink-0')} style={{ width: '5.25rem' }}>
        {label}
        <span className="sr-only">:</span>
      </span>{' '}
      <span className={cn('line-clamp-2 min-w-0 flex-1 py-1 text-[13px] font-medium leading-snug [overflow-wrap:anywhere]', INK)}>
        {value}
        <span className="sr-only">.</span>
      </span>{' '}
      <span className="sr-only">Change</span>
      <ChevronDown className="size-3.5 shrink-0 text-[var(--ds-muted)]" aria-hidden />
    </button>
  );
});

/** The Characters picker's rows: a name to type or say, Remove; then Add a character. */
const CharactersEditor: React.FC<{
  cast: Character[];
  disabled: boolean;
  onRename(id: string, name: string): void;
  onRemove(id: string): void;
  onAdd(name: string): void;
}> = ({ cast, disabled, onRename, onRemove, onAdd }) => {
  const [adding, setAdding] = useState('');
  const addId = useId();
  return (
    <div className="flex min-w-0 flex-col gap-2" data-characters-editor>
      <ul className="flex min-w-0 flex-col gap-2" aria-label="Characters">
        {cast.map((c) => (
          <CharacterRow key={c.id} character={c} disabled={disabled} onRename={onRename} onRemove={onRemove} />
        ))}
      </ul>
      <form
        className="flex min-w-0 items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const name = adding.trim();
          if (!name || disabled) return;
          onAdd(name);
          setAdding('');
        }}
      >
        <label htmlFor={addId} className="sr-only">
          A new character’s name
        </label>
        <input
          id={addId}
          value={adding}
          disabled={disabled}
          maxLength={60}
          onChange={(e) => setAdding(e.target.value)}
          placeholder="A new character’s name"
          className={cn(
            'h-11 min-w-0 flex-1 rounded-[var(--ds-radius-control)] border border-[var(--ds-control-border)] bg-[var(--ds-surface)] px-3 text-[16px] text-[var(--ds-ink)]',
            FOCUS_RING
          )}
        />
        <GhostButton type="submit" className="tap-target min-h-11" disabled={disabled || !adding.trim()}>
          <Plus className="h-4 w-4" aria-hidden />
          Add a character
        </GhostButton>
      </form>
    </div>
  );
};

const CharacterRow: React.FC<{
  character: Character;
  disabled: boolean;
  onRename(id: string, name: string): void;
  onRemove(id: string): void;
}> = ({ character, disabled, onRename, onRemove }) => {
  const [name, setName] = useState(character.name);
  const editing = useRef(false);
  // The stored name wins whenever the field is not being typed in (the server trims, an Undo brings an old name back).
  useEffect(() => {
    if (!editing.current) setName(character.name);
  }, [character.name]);
  const inputId = useId();
  const commit = (next: string) => {
    const clean = next.trim().slice(0, 60);
    if (clean && clean !== character.name) onRename(character.id, clean);
    else setName(character.name);
  };
  return (
    <li className="flex min-w-0 items-center gap-2" data-character={character.id}>
      <label htmlFor={inputId} className="sr-only">{`Name of ${character.name || 'this character'}`}</label>
      <input
        id={inputId}
        value={name}
        disabled={disabled}
        maxLength={60}
        onChange={(e) => setName(e.target.value)}
        onFocus={() => {
          editing.current = true;
        }}
        onBlur={() => {
          editing.current = false;
          commit(name);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit(name);
          }
        }}
        className={cn(
          'h-11 min-w-0 flex-1 rounded-[var(--ds-radius-control)] border border-[var(--ds-control-border)] bg-[var(--ds-surface)] px-3 text-[16px] text-[var(--ds-ink)]',
          FOCUS_RING
        )}
      />
      <DictationButton
        disabled={disabled}
        onFinal={(said) => {
          const clean = said.trim();
          if (!clean) return;
          setName(clean);
          commit(clean);
        }}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => onRemove(character.id)}
        aria-label={`Remove ${character.name || 'this character'}`}
        className={cn(
          'tap-target grid size-11 shrink-0 place-items-center rounded-[var(--ds-radius-control)] text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]',
          FOCUS_RING
        )}
      >
        <Trash2 className="h-4 w-4" aria-hidden />
      </button>
    </li>
  );
};

/** Who the book is for, in the words the brief and its safety limits read (shared/comic/safety.ts). */
const AUDIENCES = [
  { value: 'little', label: 'Little kids', audience: 'Little kids' },
  { value: 'kids', label: 'Kids', audience: 'Kids' },
  { value: 'teens', label: 'Teens and up', audience: 'Teens and up' }
] as const;
type Audience = (typeof AUDIENCES)[number]['value'];
const audienceNow = (doc: ComicDoc): Audience => (isLittleKidsAudience(doc) ? 'little' : isKidsAudience(doc) ? 'kids' : 'teens');

/**
 * "Show me the pages before you draw", as the person left it: one answer per comic while the studio is open, so a card
 * that moved into a newer reply keeps it. Until they touch it, the card shows what the server ticked.
 */
const pagesFirst = new Map<string, boolean>();

export interface BookCardProps {
  plan: WorkPlan;
  studio: Studio;
  /** Forces the pickers' presentation (the gallery); by default the screen decides. */
  pickerPresentation?: 'sheet' | 'popover';
  /** A picker open from the first frame (the picture-picker QA scene); by default none is. */
  initialPicker?: 'look' | 'length' | 'characters' | 'parts';
}

export const BookCard: React.FC<BookCardProps> = ({ plan, studio, pickerPresentation, initialPicker }) => {
  const doc = studio.doc!;
  const cost = useCostFormat(studio);
  const { voice } = useVoice(studio);
  const plain = voice === 'young' || voice === 'simple';
  const young = studio.caps?.youngCreator === true;
  const say = (text: string) => plainCopy(text, voice);
  const { run, isPending } = useAction(studio.act);
  const lineId = useId();
  const phone = isPhoneLayout(useFormFactor().layout);
  const [picker, setPicker] = useState<'look' | 'length' | 'characters' | 'parts' | null>(initialPicker ?? null);
  // The look the picker is asking about ("Switch to Noir ink?"), while it is open.
  const [askLook, setAskLook] = useState<string | null>(null);
  const [changed, setChanged] = useState<string | null>(null);
  // How many picks are still on their way. Only Approve and its neighbours wait for them: a switch or a field that went
  // dead while the one before it saves would swallow the next tap and drop the keyboard's place.
  const [saves, setSaves] = useState(0);
  const picking = saves > 0;
  const [first, setFirst] = useState<boolean | undefined>(() => pagesFirst.get(doc.id));
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const steps = plan.steps;
  const total = planTotalUsd(steps);
  const max = planMaxUsd(steps);
  const left = leftText(plan.left, cost);
  const deciding = isPending('approve') || isPending('decline');
  const busy = deciding || picking;
  // Written pages are the length: the count asked for belongs to a story that is not written yet.
  const written = doc.pages.length > 0;
  const pages = doc.pages.length || doc.format.pageCount;
  const cast = leadFirst(doc.cast);
  // The person's own drawing (a Library look's picture in Style, a Studio Original's crop or a preset's preview, is not).
  const drawing = doc.style.refs.find((r) => !isLibraryLook(r));
  const drawingUrl = drawing ? studio.urlFor(drawing.path, { width: 320 }) : undefined;
  const presetId = sampleLook(doc.style.presetId) ? doc.style.presetId : undefined;
  const preset = presetId ? getStylePreset(presetId) : undefined;
  const samplesOn = styleSamplesOn(studio.caps);
  // The Studio Original's look "Start a comic like this" brought (STY-5), when no drawing of their own is in Style.
  const kit = samplesOn && !drawing ? kitOf(kitKeyOfRefs(kitRefsOf(doc))) : undefined;
  // Your drawings lead (flag on): "Your drawing" is the look exactly while they lead what is drawn; flag off, while no
  // sample look and no drawn look is set (today's card). The Original's look is the look while its crops lead.
  const led = samplesOn ? samplesLed(doc, true) : !presetId && !!drawing && !chosenLookId(doc);
  const kitLook = led && !!kit;
  const drawingLook = led && !kitLook;
  // Flag on, the pages are drawn like the drawing (its words studied first); flag off, today's.
  const drawingName = samplesOn ? 'Like your drawing' : 'Your drawing';
  const lookName = kitLook && kit ? kit.title : (preset?.name ?? (drawingLook ? drawingName : doc.style.name?.trim() || undefined));
  const named = (doc.brief.title || '').trim();
  const title = named && named !== 'Untitled comic' ? named : 'Your book';
  const shown = `${plain ? 'Make it!' : 'Approve'} · ${cost.approx(total)}`;
  // Pages whose words don't fit yet are left out of the price: named here, with the free fix.
  const heldIds = useMemo(() => (written ? splitHeldBack(doc, pageTargets(doc).map((p) => p.id)).heldBack.map((h) => h.pageId) : []), [doc, written]);

  // While the pages are being written (a draft, or written again) the price is not one to approve yet.
  const wait = offerWaits(doc, { planning: !!studio.writingPages || (!written && doc.directorDraft?.status === 'planning') });
  if (wait) {
    return (
      <CardShell aria-label="Your book" tabIndex={-1} data-book-waiting="" className={cn('min-w-0 max-w-full', FOCUS_RING)} style={{ paddingBlock: '0.75rem' }}>
        <p className={cn('flex min-w-0 items-start gap-2 text-[13px] leading-snug', INK, WRAP_TEXT)} data-book-waits={wait}>
          <BookOpen className={cn('mt-px h-4 w-4 shrink-0', MUTED)} aria-hidden />
          <span className="min-w-0">
            {OFFER_WAIT_WORDS[wait]}
            {wait === 'writing' || wait === 'sheets' ? null : (
              <span className={MUTED}>{wait === 'looks' ? ' Pick one in the chat, or tell me to keep the one you have.' : ' The price comes back once you answer.'}</span>
            )}
          </span>
        </p>
      </CardShell>
    );
  }

  /**
   * A free pick: patched now (with its Undo), said on the line under the rows; the server prices the book again. A tile
   * pick closes its picker; an edit inside Characters or the parts keeps it open for the next one.
   */
  const pick = (what: string, apply: () => Promise<unknown>, keepOpen = false) => {
    if (!keepOpen) setPicker(null);
    setSaves((n) => n + 1);
    Promise.resolve()
      .then(apply)
      .then(
        () => mounted.current && setChanged(what),
        () => undefined
      )
      .finally(() => mounted.current && setSaves((n) => Math.max(0, n - 1)));
  };
  const openLooks = (o: boolean) => {
    setAskLook(null);
    setPicker(o ? 'look' : null);
  };
  const setPages = (n: number) => {
    if (n === pages || written) return setPicker(null);
    pick(`Changed to ${pagesWords(n)}`, () => studio.patch([{ op: 'format', patch: { pageCount: n } }], { label: `${pagesWords(n)}` }));
  };
  // The Style tab's own patch for a sample look (and its colour mode), with its own Undo.
  const setLook = (id: string) => {
    const next = getStylePreset(id);
    if (next) pick(`Changed the look to ${next.name}`, () => studio.patch(presetOps(doc, next), { label: `look: ${next.name}` }));
  };
  const drawingOps = drawingLookOps(doc, samplesOn);
  const setDrawingLook = () => pick('Changed the look to your drawing', () => studio.patch(drawingOps, { label: 'look: your drawing' }));
  // Back to the Original's look after a sample look was picked: its crops (kept in Style) lead again, as inspiration.
  const setKitLook = (title: string) =>
    pick(`Changed the look to ${title}`, () =>
      studio.patch(
        drawingOps.map((op) => (op.op === 'style_lead' ? { ...op, strength: doc.style.strength ?? 'inspired' } : op)),
        { label: `look: ${title}` }
      )
    );

  const lookUrl = drawingLook || kitLook ? undefined : chosenLookUrl(doc, studio);
  // What a new look does to the pages that are drawn: asked about once, here as everywhere else. Nothing drawn, nothing to ask.
  const words = switchWords(doc);
  const drawnLooks = drawnLookTiles(doc, studio, pick);
  const inUse = drawnLooks.find((l) => l.on)?.name;
  const looks: LookChoice[] = [
    ...drawnLooks,
    ...(kit
      ? [
          {
            id: 'original',
            label: kit.title,
            name: kit.title,
            line: "A Studio Original's look",
            art: <KitArt kitKey={kit.key} alt="" />,
            on: kitLook,
            words,
            use: () => setKitLook(kit.title)
          }
        ]
      : []),
    ...(drawing && (drawingLook || drawingOps.length)
      ? [
          {
            id: 'drawing',
            label: drawingName,
            name: 'your drawing',
            line: 'Your drawing guides the look',
            art: drawingUrl ? <img src={drawingUrl} alt="" className="h-full w-full object-cover" draggable={false} /> : null,
            on: drawingLook,
            words,
            use: setDrawingLook
          }
        ]
      : []),
    ...rankPresets(doc, { withSampleArt: true })
      .map((id) => ({ id, name: getStylePreset(id)?.name ?? id }))
      // The look the book is drawn in stands above, as its own page: never offered again as if it were another.
      .filter(({ name }) => name !== inUse)
      .map(({ id, name }) => ({ id, label: name, name, art: <LookArt presetId={id} size="tile" alt="" />, on: id === presetId, words, use: () => setLook(id) }))
  ];
  const lookTiles: PickerTile[] = looks.map(({ name: _name, words: asks, use, ...tile }) => ({
    ...tile,
    onPick: () => (tile.on ? openLooks(false) : asks ? setAskLook(tile.id) : use())
  }));
  const asked = picker === 'look' ? looks.find((l) => l.id === askLook && !l.on && !!l.words) : undefined;

  // The book lengths from bookShape.ts (owner decision 5), the comic's own count joining when it is none of them.
  const lengthTiles: PickerTile[] = lengthCounts(BOOK_LENGTHS, pages).map((n) => ({
    id: `pages-${n}`,
    label: pagesWords(n),
    line: minutesWords(n),
    art: <PagesGlyph count={n} size={40} />,
    on: n === pages,
    onPick: () => setPages(n)
  }));

  const short = plan.short;
  const fits = written ? undefined : short?.fits;
  const fitsUsd = fits ? scaledBookTotal(steps, pages, fits) : 0;

  // "Show me the pages before you draw": the stop on the first paid row after the writing (only while they are to write).
  const firstRow = pagesFirstRow(steps);
  const showFirst = !!firstRow && (first ?? !!firstRow.checkpoint);
  const checkpoints = steps.filter((s) => (s === firstRow ? showFirst : s.checkpoint)).map((s) => s.id);
  const writing = firstRow ? steps.slice(0, steps.indexOf(firstRow)).reduce((sum, s) => sum + s.usd, 0) : 0;
  const moved = wasLine(plan.was, total, (usd) => cost.approx(usd));

  // One small line under the button: the look it is drawn in, the most it can cost, and what is left.
  const facts = [
    lookName ? (drawingLook ? 'Drawn like your drawing' : `Drawn in ${lookName}`) : '',
    max > total ? `at most ${cost.exact(max)}` : '',
    left ?? ''
  ].filter(Boolean);
  const factLine = facts.length ? `${facts.join(' · ').replace(/^./, (c) => c.toUpperCase())}.` : '';

  return (
    <CardShell title={title} icon={<BookOpen className="h-4 w-4" />} aria-label="Your book" tabIndex={-1} data-approval-open className={cn('min-w-0 max-w-full', FOCUS_RING)}>
      <div className="min-w-0" data-book-card>
        {plan.stop ? <p className={cn('mb-2 text-[12.5px] font-semibold leading-snug', INK, WRAP_TEXT)}>{say(stopHeadline(plan.stop.reason))}</p> : null}
        {moved ? (
          <p className={cn('mb-2 text-[12.5px] leading-snug tabular-nums', INK, WRAP_TEXT)} data-book-moved>
            {moved}
          </p>
        ) : null}

        {/* The rows measure the card, not the window: beside a board, on a small phone or with large text the picture gives
            its room to the words, which are what the person changes. */}
        <div className="min-w-0 [container-type:inline-size]">
        <div className="flex min-w-0 overflow-hidden rounded-[var(--ds-radius-control)] border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)]" data-book-rows>
          <span aria-hidden className="relative hidden w-20 shrink-0 self-stretch overflow-hidden bg-[var(--ds-well)] [@container(min-width:19rem)]:block" data-book-look-art>
            <span className="absolute inset-0 grid place-items-center text-[var(--ds-muted)]">
              {kitLook && kit ? (
                <KitArt kitKey={kit.key} alt="" />
              ) : presetId ? (
                <LookArt presetId={presetId} size="tile" alt="" />
              ) : lookUrl || drawingUrl ? (
                <img src={lookUrl ?? drawingUrl} alt="" className="h-full w-full object-cover" draggable={false} />
              ) : (
                <Palette className="size-5" />
              )}
            </span>
          </span>
          <div className="min-w-0 flex-1 divide-y divide-[var(--ds-hairline)] border-s border-[var(--ds-hairline)]">
            <PicturePicker
              title="Pick a look"
              wide
              open={picker === 'look'}
              onOpenChange={openLooks}
              presentation={pickerPresentation}
              trigger={(t) => <BookRow {...t} name="look" label="Look" value={lookName ?? 'Picked for you'} disabled={deciding} />}
            >
              <PickerTiles label="Looks" tiles={lookTiles} columns={(pickerPresentation ?? (phone ? 'sheet' : 'popover')) === 'sheet' ? 2 : 3} disabled={busy} />
              {studio.setTab && (
                <button
                  type="button"
                  className={cn('tap-target min-h-11 self-start text-[13px] font-medium underline underline-offset-2', INK, FOCUS_RING)}
                  onClick={() => {
                    openLooks(false);
                    askForLooks();
                    studio.setTab?.('style');
                  }}
                >
                  All looks
                </button>
              )}
              {asked && (
                <SwitchLook
                  doc={doc}
                  to={asked}
                  words={asked.words}
                  className="sticky bottom-3"
                  onKeep={() => setAskLook(null)}
                  onSwitch={() => {
                    setAskLook(null);
                    asked.use();
                  }}
                />
              )}
            </PicturePicker>

            <PicturePicker
              title={written ? 'Your pages' : 'How long'}
              open={picker === 'length'}
              onOpenChange={(o) => setPicker(o ? 'length' : null)}
              presentation={pickerPresentation}
              trigger={(t) => <BookRow {...t} name="length" label="Length" value={pagesWords(pages)} disabled={deciding} />}
            >
              {written ? (
                <PageList doc={doc} onOpen={(id) => (setPicker(null), studio.openPage(id))} />
              ) : (
                <PickerTiles label="Lengths" tiles={lengthTiles} columns={lengthTiles.length > 3 ? 2 : 3} disabled={busy} />
              )}
            </PicturePicker>

            <PicturePicker
              title="Characters"
              open={picker === 'characters'}
              onOpenChange={(o) => setPicker(o ? 'characters' : null)}
              presentation={pickerPresentation}
              trigger={(t) => <BookRow {...t} name="characters" label="Characters" value={charactersWords(cast)} disabled={deciding} />}
            >
              <CharactersEditor
                cast={cast}
                disabled={deciding}
                onRename={(id, name) => pick(`Renamed to ${name}`, () => studio.patch([{ op: 'character', id, patch: { name } }], { label: `rename to ${name}` }), true)}
                onRemove={(id) => pick(`Took ${cast.find((c) => c.id === id)?.name || 'a character'} out`, () => studio.patch([{ op: 'character_remove', id }], { label: 'remove a character' }), true)}
                onAdd={(name) =>
                  pick(`Added ${name}`, () => studio.patch([{ op: 'character', id: newId('c'), patch: { name, tier: cast.length ? 'support' : 'lead' } }], { label: `add ${name}` }), true)
                }
              />
            </PicturePicker>
          </div>
        </div>
        </div>

        <PicturePicker
          title="In your book"
          wide
          open={picker === 'parts'}
          onOpenChange={(o) => setPicker(o ? 'parts' : null)}
          presentation={pickerPresentation}
          trigger={(t) => <BookPartsRow doc={doc} urlFor={studio.urlFor} className="mt-3" disabled={deciding} {...t} />}
        >
          <BookPartsPanel
            doc={doc}
            urlFor={studio.urlFor}
            young={youngPersonIn(young, doc)}
            readOnly={deciding}
            commit={(patch, said) => pick(said, () => studio.patch([{ op: 'book', patch }], { label: said }), true)}
            audienceSlot={
              <div className="min-w-0" data-book-audience>
                <p className={cn('mb-1.5', OVERLINE)}>Who it’s for</p>
                <Segmented<Audience>
                  label="Who it’s for"
                  fullWidth
                  value={audienceNow(doc)}
                  // A picture book is a kids’ book, and a young creator’s comics stay inside their own limits.
                  options={AUDIENCES.filter((a) => a.value !== 'teens' || (!young && doc.format.kind !== 'storybook'))}
                  disabled={deciding}
                  onChange={(value) => {
                    const audience = AUDIENCES.find((a) => a.value === value)!.audience;
                    pick(`For ${audience.toLowerCase()}`, () => studio.patch([{ op: 'brief', patch: { audience } }], { label: `for ${audience.toLowerCase()}` }), true);
                  }}
                />
              </div>
            }
            firstSlot={
              firstRow ? (
                <SwitchRow
                  className="-mx-2"
                  label="Show me the pages before you draw"
                  description="I write them, then wait for you"
                  checked={showFirst}
                  disabled={deciding}
                  onChange={(on) => {
                    pagesFirst.set(doc.id, on);
                    setFirst(on);
                  }}
                />
              ) : undefined
            }
            stepsSlot={
              <div className="min-w-0" data-book-steps>
                <p className={cn('mb-1.5', OVERLINE)}>What each step costs</p>
                <ol className="min-w-0 space-y-1" aria-label="What each step costs">
                  {steps.map((s) => (
                    <li key={s.id} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 text-[12.5px]">
                      <span className={cn(INK, WRAP_TEXT)}>{say(s.label)}</span>
                      <span className={cn('tabular-nums', MUTED)} data-testid="work-step-price">
                        {stepPriceText(s, cost)}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            }
          />
        </PicturePicker>

        <p role="status" className={cn('text-[12px]', changed && 'mt-2', MUTED)} data-book-status>
          {changed ? (
            <>
              {say(changed)}
              {studio.canUndo ? (
                <>
                  {' · '}
                  <button
                    type="button"
                    className={cn('tap-target font-medium text-[var(--ds-ink)] underline underline-offset-2', FOCUS_RING)}
                    onClick={() => {
                      studio.undo();
                      setChanged(null);
                    }}
                  >
                    Undo
                  </button>
                </>
              ) : null}
            </>
          ) : null}
        </p>

        {heldIds.length ? (
          <div className="mt-3 min-w-0" data-book-held>
            <HeldBackNote doc={doc} ids={heldIds} onOpenPage={(id) => studio.openPage(id)} onFix={(ops, label) => pick('The words fit now', () => studio.patch(ops, { label }))} />
          </div>
        ) : null}

        {short ? (
          <div className={cn('mt-3 rounded-[var(--ds-radius-control)] border border-[var(--ds-hairline)] p-2.5 text-[12.5px] leading-snug', INK)} data-book-short>
            <p className={WRAP_TEXT}>
              {left ? `This needs ${cost.spoken(total)}; you have ${left.replace(/ left( on your key)?$/, '')} left.` : `This needs ${cost.spoken(total)}, more than is left.`}
            </p>
            {fits ? (
              <GhostButton className="tap-target mt-2 min-h-11" disabled={busy} onClick={() => setPages(fits)} data-book-fits={fits}>
                {`Make it ${pagesWords(fits)}: that fits`}
                <span className="sr-only">{`, about ${cost.approx(fitsUsd)}`}</span>
              </GhostButton>
            ) : null}
            {young ? <p className={cn('mt-2', MUTED)}>Ask a grown-up for more.</p> : null}
          </div>
        ) : null}

        <div className="mt-3 flex flex-wrap gap-2">
          <PrimaryButton
            className="tap-target !h-auto min-h-11 max-w-full py-1.5 text-center"
            busy={isPending('approve')}
            disabled={busy}
            aria-label={spendButtonName(shown, 'the whole book')}
            aria-describedby={factLine || showFirst ? lineId : undefined}
            data-book-approve
            onClick={() =>
              void run('approve', {
                type: 'approve_work_plan',
                planId: plan.id,
                quotedUsd: total,
                ...(checkpoints.length ? { checkpoints } : {})
              })
            }
          >
            {shown}
          </PrimaryButton>
          <GhostButton className="tap-target min-h-11" busy={isPending('decline')} disabled={busy} onClick={() => void run('decline', { type: 'decline_work_plan', planId: plan.id })}>
            Not now
          </GhostButton>
        </div>
        {factLine || showFirst ? (
          <p id={lineId} className={cn('mt-2 text-[12px] leading-snug tabular-nums', MUTED, WRAP_TEXT)} data-testid="book-facts">
            {factLine}
            {showFirst ? ` I write the pages first (${cost.approx(writing)}), then ask you before I draw.` : ''}
          </p>
        ) : null}
      </div>
    </CardShell>
  );
};

/** The written pages, one short row each: tap one to open it. The count changes in the chat, where the story follows. */
const PageList: React.FC<{ doc: ComicDoc; onOpen(id: string): void }> = ({ doc, onOpen }) => (
  <div className="flex min-w-0 flex-col gap-2" data-book-pages>
    <p className={cn('text-[12.5px] leading-snug', INK, WRAP_TEXT)}>Want it longer or shorter? Tell me in the chat.</p>
    <ol className="min-w-0 divide-y divide-[var(--ds-hairline)]" aria-label="Your pages">
      {[...doc.pages]
        .sort((a, b) => a.n - b.n)
        .map((p) => (
          <li key={p.id} className="min-w-0">
            <button type="button" onClick={() => onOpen(p.id)} className={cn(ROW, 'px-1 py-1.5')} data-book-page={p.n}>
              <span className={cn('w-14 shrink-0 text-[12.5px] font-medium tabular-nums', INK)}>{`Page ${p.n}`}</span>{' '}
              <span className={cn('line-clamp-2 min-w-0 flex-1 text-[12.5px] leading-snug', MUTED, WRAP_TEXT)}>{p.chapterTitle || p.summary}</span>
            </button>
          </li>
        ))}
    </ol>
  </div>
);

export default BookCard;
