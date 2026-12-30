// The Book card (KID-4, docs/features/simple-creation.md § The Book card): a Simple start's whole book on one card,
// the 'book' plan of work while it is offered (WorkPlanCard renders this for it; running, paused and closed the book
// keeps WorkPlanCard's stepper, in book words). What the person sees, top to bottom:
//   - the book's title and its story line;
//   - three tiles, each a free picker (PicturePicker: a bottom sheet on phones, a popover elsewhere):
//       Look     the sample look's picture, or the child's drawing ("Your drawing guides the look"; "Like your drawing"
//                while the drawings lead, COMIC_STYLE_SAMPLES, style-from-drawings.md), or the Studio Original's look a
//                "Start a comic like this" brought (its title, "A Studio Original's look", STY-5);
//       Length   the page stack, "4 pages · about 3 minutes";
//       Friends  the friends' faces, "Bo + 2";
//     a pick is a free patch (an Undo on the line under the tiles, the patch's own undo entry: a sample look is the
//     same style patch the Style tab makes, "Your drawing" takes the sample look away again); the server re-prices the
//     offered book under the same plan, so the total below moves and Make it! sends the new quote;
//   - "What happens" (closed): "I write the story · I draw Bo · I draw 4 pages and a cover", then each row's price;
//     with the drawings leading, "I study your drawing" first (the read, its own row of the one Approve);
//   - when the money does not cover it: what it needs and what is left, the shorter book that fits as a free tile, and
//     for a young creator "Ask a grown-up for more" (never a top-up);
//   - the total, what is left, and Make it! (young and simple voices; "Approve" otherwise), the one Approve: its name
//     says what it shows, its description is the total. Not now closes the offer; nothing is spent before Make it!.
// Ink on paper: no colour sits on or beside the total or Make it! (the Colour layer rule).

import React, { useEffect, useId, useRef, useState } from 'react';
import { BookOpen, ChevronDown, Plus, Trash2 } from 'lucide-react';
import { BOOK_LENGTHS, lengthCounts, minutesWords, pagesWords } from '../../../shared/comic/bookShape';
import { newId, type Character, type ComicDoc, type WorkPlan } from '../../../shared/comic/doc';
import type { DocOp } from '../../../shared/comic/ops';
import { sheetTargets } from '../../../shared/comic/plan';
import { isSampleLook } from '../../../shared/comic/sampleLooks';
import { styleSamplesOn } from '../../../shared/comic/capabilities';
import { samplesLed, styleSamplesOf } from '../../../shared/comic/style/sampleSet';
import { isLibraryLook, kitKeyOfRefs, kitRefsOf } from '../../../shared/comic/style/mix';
import { kitOf } from '../../../shared/comic/originalStyles';
import { getStylePreset, rankPresets } from '../../../shared/comic/stylePresets';
import { plainCopy } from '../../../shared/comic/voice';
import { bookHappens, planMaxUsd, planTotalUsd, scaledBookTotal, stopHeadline } from '../../../shared/comic/workPlan';
import { cn } from '../../../lib/utils';
import { DictationButton } from '../../chat/DictationButton';
import { FOCUS_RING, INK, MUTED, OVERLINE, WRAP_TEXT } from '../../chat/studioDesign';
import type { ComicStudioController } from '../useStudio';
import { useVoice } from '../voice/useVoice';
import { useCostFormat } from '../conversation/cost';
import { CardShell, GhostButton, PrimaryButton } from '../conversation/ui';
import { CLEAR, presetOps } from '../board/boardModel';
import { CastAvatar } from '../conversation/cards/castVisual';
import { PagesGlyph } from '../conversation/cards/OptionsCard';
import { useAction } from '../conversation/cards/useAction';
import { leftText, spendButtonName, stepPriceText } from '../conversation/cards/workPlanWords';
import { LookArt } from '../library/LookArt';
import { KitArt } from '../library/KitArt';
import { chosenLookUrl, drawnLookTiles } from './drawnLookTiles';
import { PicturePicker, PickerTiles, type PickerTile } from './PicturePicker';

type Studio = Pick<ComicStudioController, 'act' | 'doc' | 'byok' | 'caps' | 'patch' | 'undo' | 'canUndo' | 'urlFor'>;

/** "4 pages · about 3 minutes". */
export const lengthWords = (pages: number): string => `${pagesWords(pages)} · ${minutesWords(pages)}`;

/** "Bo", "Bo + 1", "Bo + 2"; "No friends yet" before the story names any. */
export const friendsWords = (cast: readonly Pick<Character, 'name' | 'tier'>[]): string => {
  if (!cast.length) return 'No friends yet';
  const lead = cast.find((c) => c.tier === 'lead') ?? cast[0];
  const name = lead.name.trim() || 'Your hero';
  return cast.length === 1 ? name : `${name} + ${cast.length - 1}`;
};

/** The friends in the order the card names them: the lead first. */
const friendsOf = (cast: readonly Character[]): Character[] => [...cast].sort((a, b) => Number(b.tier === 'lead') - Number(a.tier === 'lead'));

/** The sample looks the Look picker offers, best fit first, a page of three at a time. */
export const lookChoicesFor = (doc: Parameters<typeof rankPresets>[0], page = 0): string[] => {
  const ranked = rankPresets(doc, { withSampleArt: true });
  if (!ranked.length) return [];
  const start = (page * 3) % ranked.length;
  return [...ranked.slice(start), ...ranked.slice(0, start)].slice(0, 3);
};

/** Was a sample look? (Only these have pictures to show; a handmade or a hand-made style has none.) */
const sampleLook = (id: string | undefined): boolean => !!id && isSampleLook(id);

/**
 * "Your drawing": the sample look's written style taken away again, so the drawings (style.refs, kept) guide the look
 * as they did after the Simple start. One patch with its own Undo; nothing when it would change nothing.
 *
 * `samplesOn` (COMIC_STYLE_SAMPLES for this person; style-from-drawings.md): the drawings in Style LEAD the look again,
 * exactly as the Simple start set it (a picked look handed the lead back to the words), and the look counts as chosen.
 */
export const drawingLookOps = (doc: Pick<ComicDoc, 'style'>, samplesOn = false): DocOp[] => {
  const lead = samplesOn && styleSamplesOf(doc).length > 0 && doc.style.lead !== 'samples';
  if (!doc.style.presetId && !lead) return [];
  const ops: DocOp[] = [];
  if (doc.style.presetId) {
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

// The tiles sit three in a row once their row is 19rem wide (each tile's words then have about 78 px: "watercolor",
// "FRIENDS" and its chevron fit). Narrower (a phone's conversation column) each tile is a row of its own, the picture at
// its start and the words beside it, so no word is cut. The row of tiles is the size container.
const TILE = cn(
  'tap-target group flex min-h-[4.5rem] min-w-0 flex-row overflow-hidden rounded-[var(--ds-radius-control)] border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] text-start [@container(min-width:19rem)]:flex-col',
  'enabled:hover:border-[var(--ds-control-border-hover)] enabled:hover:bg-[var(--ds-hover)] disabled:cursor-not-allowed disabled:opacity-60',
  FOCUS_RING
);

const BookTile = React.forwardRef<
  HTMLButtonElement,
  {
    name: string;
    label: string;
    value: string;
    line?: string;
    art: React.ReactNode;
    disabled?: boolean;
  } & React.ButtonHTMLAttributes<HTMLButtonElement>
>(function BookTile({ name, label, value, line, art, disabled, ...rest }, ref) {
  // The name is the tile's own words ("Look: Storybook watercolour. Change"), read from what it shows, so a person
  // driving the screen by voice can say any of them: the art (its page count, a friend's initials) stays out of it, and
  // only the punctuation and "Change" are for screen readers alone.
  return (
    <button ref={ref} type="button" disabled={disabled} data-book-tile={name} className={TILE} {...rest}>
      {/* The picture fills its box and never sizes it: 4:3 above the words, or as tall as the words beside them. */}
      <span
        aria-hidden
        className="relative w-24 shrink-0 self-stretch overflow-hidden bg-[var(--ds-well)] [@container(min-width:19rem)]:aspect-[4/3] [@container(min-width:19rem)]:w-full [@container(min-width:19rem)]:self-auto"
      >
        <span className="absolute inset-0 grid place-items-center">{art}</span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 px-2 py-1.5 [@container(min-width:19rem)]:justify-start">
        <span className={cn(OVERLINE, 'flex items-center justify-between gap-1')}>
          <span className="min-w-0">
            {label}
            <span className="sr-only">:</span>
          </span>
          <ChevronDown className="size-3 shrink-0" aria-hidden />
        </span>
        {/* The spaces between the parts are text of their own (a flex box shows none of them), so every reader of the
            name keeps them: a part's own edges are trimmed when the name is put together. */}{' '}
        <span className="line-clamp-2 text-[12.5px] font-medium leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">
          {value}
          <span className="sr-only">.</span>
        </span>
        {line ? (
          <>
            {' '}
            <span className="line-clamp-2 text-[11.5px] leading-snug text-[var(--ds-muted)] [overflow-wrap:anywhere]">
              {line}
              <span className="sr-only">.</span>
            </span>
          </>
        ) : null}{' '}
        <span className="sr-only">Change</span>
      </span>
    </button>
  );
});

/** The Friends picker's rows: a name to type or say, Remove; then Add a friend. */
const FriendsEditor: React.FC<{
  cast: Character[];
  disabled: boolean;
  onRename(id: string, name: string): void;
  onRemove(id: string): void;
  onAdd(name: string): void;
}> = ({ cast, disabled, onRename, onRemove, onAdd }) => {
  const [adding, setAdding] = useState('');
  const addId = useId();
  return (
    <div className="flex min-w-0 flex-col gap-2" data-friends-editor>
      <ul className="flex min-w-0 flex-col gap-2" aria-label="Friends">
        {cast.map((c) => (
          <FriendRow key={c.id} friend={c} disabled={disabled} onRename={onRename} onRemove={onRemove} />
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
          A new friend’s name
        </label>
        <input
          id={addId}
          value={adding}
          disabled={disabled}
          maxLength={60}
          onChange={(e) => setAdding(e.target.value)}
          placeholder="A new friend’s name"
          className={cn(
            'h-11 min-w-0 flex-1 rounded-[var(--ds-radius-control)] border border-[var(--ds-control-border)] bg-[var(--ds-surface)] px-3 text-[16px] text-[var(--ds-ink)]',
            FOCUS_RING
          )}
        />
        <GhostButton type="submit" className="tap-target min-h-11" disabled={disabled || !adding.trim()}>
          <Plus className="h-4 w-4" aria-hidden />
          Add a friend
        </GhostButton>
      </form>
    </div>
  );
};

const FriendRow: React.FC<{
  friend: Character;
  disabled: boolean;
  onRename(id: string, name: string): void;
  onRemove(id: string): void;
}> = ({ friend, disabled, onRename, onRemove }) => {
  const [name, setName] = useState(friend.name);
  const editing = useRef(false);
  // The stored name wins whenever the field is not being typed in (the server trims, an Undo brings an old name back).
  useEffect(() => {
    if (!editing.current) setName(friend.name);
  }, [friend.name]);
  const inputId = useId();
  const commit = (next: string) => {
    const clean = next.trim().slice(0, 60);
    if (clean && clean !== friend.name) onRename(friend.id, clean);
    else setName(friend.name);
  };
  return (
    <li className="flex min-w-0 items-center gap-2" data-friend={friend.id}>
      <label htmlFor={inputId} className="sr-only">{`Name of ${friend.name || 'this friend'}`}</label>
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
        onClick={() => onRemove(friend.id)}
        aria-label={`Remove ${friend.name || 'this friend'}`}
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

export interface BookCardProps {
  plan: WorkPlan;
  studio: Studio;
  /** Forces the pickers' presentation (the gallery); by default the screen decides. */
  pickerPresentation?: 'sheet' | 'popover';
  /** A picker open from the first frame (the picture-picker QA scene); by default none is. */
  initialPicker?: 'look' | 'length' | 'friends';
}

export const BookCard: React.FC<BookCardProps> = ({ plan, studio, pickerPresentation, initialPicker }) => {
  const doc = studio.doc!;
  const cost = useCostFormat(studio);
  const { voice } = useVoice(studio);
  const plain = voice === 'young' || voice === 'simple';
  const young = studio.caps?.youngCreator === true;
  const say = (text: string) => plainCopy(text, voice);
  const { run, isPending } = useAction(studio.act);
  const totalId = useId();
  const [picker, setPicker] = useState<'look' | 'length' | 'friends' | null>(initialPicker ?? null);
  const [lookPage, setLookPage] = useState(0);
  const [changed, setChanged] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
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
  const pages = doc.format.pageCount;
  const cast = friendsOf(doc.cast);
  // The person's own drawing (a Library look's picture in Style, a Studio Original's crop or a preset's preview, is not).
  const drawing = doc.style.refs.find((r) => !isLibraryLook(r));
  const drawingUrl = drawing ? studio.urlFor(drawing.path, { width: 320 }) : undefined;
  const presetId = sampleLook(doc.style.presetId) ? doc.style.presetId : undefined;
  const preset = presetId ? getStylePreset(presetId) : undefined;
  const samplesOn = styleSamplesOn(studio.caps);
  // The Studio Original's look "Start a comic like this" brought (STY-5), when no drawing of their own is in Style.
  const kit = samplesOn && !drawing ? kitOf(kitKeyOfRefs(kitRefsOf(doc))) : undefined;
  // Your drawings lead (flag on): "Your drawing" is the look exactly while they lead what is drawn; flag off, while no
  // sample look is set (today's card). The Original's look is the look while its crops lead.
  const led = samplesOn ? samplesLed(doc, true) : !presetId && !!drawing;
  const kitLook = led && !!kit;
  const drawingLook = led && !kitLook;
  // Flag on, the pages are drawn like the drawing (its words studied first, "What happens" says so); flag off, today's.
  const drawingName = samplesOn ? 'Like your drawing' : 'Your drawing';
  const story = (doc.brief.logline || doc.brief.premise || '').trim();
  const named = (doc.brief.title || '').trim();
  const title = named && named !== 'Untitled comic' ? named : 'Your book';
  const shown = `${plain ? 'Make it!' : 'Approve'} · ${cost.approx(total)}`;

  /**
   * A free pick: patched now (with its Undo), said on the line under the tiles; the server re-prices the book. A tile
   * pick closes its picker; an edit inside Friends (rename, add, remove) keeps it open for the next one.
   */
  const pick = (what: string, apply: () => Promise<unknown>, keepOpen = false) => {
    if (!keepOpen) setPicker(null);
    setPicking(true);
    Promise.resolve()
      .then(apply)
      .then(
        () => mounted.current && setChanged(what),
        () => undefined
      )
      .finally(() => mounted.current && setPicking(false));
  };
  const setPages = (n: number) => {
    if (n === pages) return setPicker(null);
    pick(`Changed to ${pagesWords(n)}`, () =>
      studio.patch([{ op: 'format', patch: { pageCount: n } }], {
        label: `${pagesWords(n)}`
      })
    );
  };
  const setLook = (id: string) => {
    const next = getStylePreset(id);
    if (id === presetId || !next) return setPicker(null);
    // The Style tab's own patch for a sample look (and its colour mode), with its own Undo.
    pick(`Changed the look to ${next.name}`, () => studio.patch(presetOps(doc, next), { label: `look: ${next.name}` }));
  };
  const pickDrawingLook = () => {
    const ops = drawingLookOps(doc, samplesOn);
    if (drawingLook || !ops.length) return setPicker(null);
    pick('Changed the look to your drawing', () => studio.patch(ops, { label: 'look: your drawing' }));
  };
  // Back to the Original's look after a sample look was picked: its crops (kept in Style) lead again, as inspiration.
  const pickKitLook = () => {
    const ops = drawingLookOps(doc, samplesOn).map((op) => (op.op === 'style_lead' ? { ...op, strength: doc.style.strength ?? 'inspired' } : op));
    if (!kit || kitLook || !ops.length) return setPicker(null);
    pick(`Changed the look to ${kit.title}`, () => studio.patch(ops, { label: `look: ${kit.title}` }));
  };

  const lookUrl = drawingLook || kitLook ? undefined : chosenLookUrl(doc, studio.urlFor);
  const lookTiles: PickerTile[] = [
    ...drawnLookTiles(doc, studio, pick, () => setPicker(null)),
    ...(kit
      ? [
          {
            id: 'original',
            label: kit.title,
            line: "A Studio Original's look",
            art: <KitArt kitKey={kit.key} alt="" />,
            on: kitLook,
            onPick: pickKitLook
          }
        ]
      : []),
    ...(drawing
      ? [
          {
            id: 'drawing',
            label: drawingName,
            line: 'Your drawing guides the look',
            art: drawingUrl ? <img src={drawingUrl} alt="" className="h-full w-full object-cover" draggable={false} /> : null,
            on: drawingLook,
            onPick: pickDrawingLook
          }
        ]
      : []),
    ...lookChoicesFor(doc, lookPage).map((id) => ({
      id,
      label: getStylePreset(id)?.name ?? id,
      art: <LookArt presetId={id} size="tile" alt="" />,
      on: id === presetId,
      onPick: () => setLook(id)
    }))
  ];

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
  const fits = short?.fits;
  const fitsUsd = fits ? scaledBookTotal(steps, pages, fits) : 0;

  return (
    <CardShell
      title={title}
      icon={<BookOpen className="h-4 w-4" />}
      aria-label="Your book"
      tabIndex={-1}
      data-approval-open
      className={cn('min-w-0 max-w-full', FOCUS_RING)}
    >
      <div className="min-w-0" data-book-card>
        {plan.stop ? <p className={cn('mb-2 text-[12.5px] font-semibold leading-snug', INK, WRAP_TEXT)}>{say(stopHeadline(plan.stop.reason))}</p> : null}
        {story ? <p className={cn('mb-3 line-clamp-3 text-[13px] leading-snug', INK, WRAP_TEXT)}>{story}</p> : null}

        <div className="min-w-0 [container-type:inline-size]">
          <div className="grid min-w-0 grid-cols-1 gap-2 [@container(min-width:19rem)]:grid-cols-3" data-book-tiles>
            <PicturePicker
              title="Pick a look"
              open={picker === 'look'}
              onOpenChange={(o) => setPicker(o ? 'look' : null)}
              presentation={pickerPresentation}
              trigger={(t) => (
                <BookTile
                  {...t}
                  name="look"
                  label="Look"
                  value={kitLook && kit ? kit.title : (preset?.name ?? (drawingLook ? drawingName : 'Picked for you'))}
                  line={kitLook ? "A Studio Original's look" : drawingLook ? 'Your drawing guides the look' : undefined}
                  disabled={deciding}
                  art={
                    kitLook && kit ? (
                      <KitArt kitKey={kit.key} alt="" />
                    ) : presetId ? (
                      <LookArt presetId={presetId} size="tile" alt="" />
                    ) : lookUrl || drawingUrl ? (
                      <img src={lookUrl ?? drawingUrl} alt="" className="h-full w-full object-cover" draggable={false} />
                    ) : null
                  }
                />
              )}
            >
              <PickerTiles label="Looks" tiles={lookTiles} columns={2} disabled={busy} />
              <GhostButton className="tap-target min-h-11 self-start" disabled={busy} onClick={() => setLookPage((p) => p + 1)}>
                Different ones
              </GhostButton>
            </PicturePicker>

            <PicturePicker
              title="How long"
              open={picker === 'length'}
              onOpenChange={(o) => setPicker(o ? 'length' : null)}
              presentation={pickerPresentation}
              trigger={(t) => (
                <BookTile
                  {...t}
                  name="length"
                  label="Length"
                  value={pagesWords(pages)}
                  line={minutesWords(pages)}
                  disabled={deciding}
                  art={<PagesGlyph count={pages} size={44} />}
                />
              )}
            >
              <PickerTiles label="Lengths" tiles={lengthTiles} columns={lengthTiles.length > 3 ? 2 : 3} disabled={busy} />
            </PicturePicker>

            <PicturePicker
              title="Friends"
              open={picker === 'friends'}
              onOpenChange={(o) => setPicker(o ? 'friends' : null)}
              presentation={pickerPresentation}
              trigger={(t) => (
                <BookTile
                  {...t}
                  name="friends"
                  label="Friends"
                  value={friendsWords(cast)}
                  disabled={deciding}
                  art={
                    cast.length ? (
                      <span className="flex -space-x-2 rtl:space-x-reverse">
                        {cast.slice(0, 3).map((c) => (
                          <CastAvatar key={c.id} character={c} urlFor={studio.urlFor} size={34} showCount={false} />
                        ))}
                      </span>
                    ) : null
                  }
                />
              )}
            >
              <FriendsEditor
                cast={cast}
                disabled={busy}
                onRename={(id, name) =>
                  pick(
                    `Renamed to ${name}`,
                    () =>
                      studio.patch([{ op: 'character', id, patch: { name } }], {
                        label: `rename to ${name}`
                      }),
                    true
                  )
                }
                onRemove={(id) =>
                  pick(
                    `Took ${cast.find((c) => c.id === id)?.name || 'a friend'} out`,
                    () =>
                      studio.patch([{ op: 'character_remove', id }], {
                        label: 'remove a friend'
                      }),
                    true
                  )
                }
                onAdd={(name) =>
                  pick(
                    `Added ${name}`,
                    () =>
                      studio.patch(
                        [
                          {
                            op: 'character',
                            id: newId('c'),
                            patch: { name, tier: cast.length ? 'support' : 'lead' }
                          }
                        ],
                        { label: `add ${name}` }
                      ),
                    true
                  )
                }
              />
            </PicturePicker>
          </div>
        </div>

        <p role="status" className={cn('mt-2 min-h-5 text-[12px]', MUTED)} data-book-status>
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

        <details className="mt-1 min-w-0" data-book-happens>
          <summary className={cn('tap-target cursor-pointer list-none text-[12.5px] font-medium [&::-webkit-details-marker]:hidden', INK, FOCUS_RING)}>
            <span className="inline-flex items-center gap-1">
              What happens
              <ChevronDown className="size-3.5" aria-hidden />
            </span>
          </summary>
          <p className={cn('mt-1.5 text-[12.5px] leading-snug', INK, WRAP_TEXT)}>
            {say(
              bookHappens(
                steps,
                friendsOf(sheetTargets(doc)).map((c) => c.name)
              )
            )}
          </p>
          <ol className="mt-2 min-w-0 space-y-1" aria-label="Steps">
            {steps.map((s) => (
              <li key={s.id} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 text-[12px]">
                <span className={cn(INK, WRAP_TEXT)}>{say(s.label)}</span>
                <span className={cn('tabular-nums', MUTED)} data-testid="work-step-price">
                  {stepPriceText(s, cost)}
                </span>
              </li>
            ))}
          </ol>
        </details>

        {short ? (
          <div
            className={cn('mt-3 rounded-[var(--ds-radius-control)] border border-[var(--ds-hairline)] p-2.5 text-[12.5px] leading-snug', INK)}
            data-book-short
          >
            <p className={WRAP_TEXT}>
              {left
                ? `This needs ${cost.spoken(total)}; you have ${left.replace(/ left( on your key)?$/, '')} left.`
                : `This needs ${cost.spoken(total)}, more than is left.`}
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

        <div className={cn('mt-3 flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-[var(--ds-hairline)] pt-3')}>
          <span className={OVERLINE}>Total</span>
          <span id={totalId} className={cn('text-right text-[14px] font-semibold tabular-nums', INK)} data-testid="work-plan-total">
            {cost.approx(total)}
            {max > total && <span className={cn('ml-1 text-[12px] font-normal', MUTED)}>{`(at most ${cost.exact(max)})`}</span>}
          </span>
          {left && (
            <span className={cn('basis-full text-right text-[12px]', MUTED)} data-testid="work-plan-left">
              {left}
            </span>
          )}
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <PrimaryButton
            className="tap-target !h-auto min-h-11 max-w-full py-1.5 text-center"
            busy={isPending('approve')}
            disabled={busy}
            aria-label={spendButtonName(shown, 'the whole book')}
            aria-describedby={totalId}
            data-book-approve
            onClick={() =>
              void run('approve', {
                type: 'approve_work_plan',
                planId: plan.id,
                quotedUsd: total
              })
            }
          >
            {shown}
          </PrimaryButton>
          <GhostButton
            className="tap-target min-h-11"
            busy={isPending('decline')}
            disabled={busy}
            onClick={() =>
              void run('decline', {
                type: 'decline_work_plan',
                planId: plan.id
              })
            }
          >
            Not now
          </GhostButton>
        </div>
      </div>
    </CardShell>
  );
};

export default BookCard;
