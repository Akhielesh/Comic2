// New comic's four choices (docs/features/simple-creation.md § Make my comic): Format, Length, Feel and Look. Each is one
// chip with its picture and its value, "You decide" until somebody says otherwise, and opens a small picture picker (a
// sheet on a phone, a popover elsewhere). A chip fills in from the words as they are typed ("a 12-page manga"), from what
// the person saved for their next comics, or from the Library book they came from. A pick always wins, and the first tile
// takes it back. A pick writes one line under the idea (shared/comic/startLines.ts), which the server sets the comic up
// from. Free, and nothing here is coloured: the pictures carry the colour.

import React, { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { minutesWords, pagesWords } from '../../../shared/comic/bookShape';
import {
  START_KINDS,
  joinIdea,
  lookOfLines,
  readStart,
  startFeel,
  startFeels,
  startKind,
  startLengths,
  startLooks,
  withFeel,
  withKind,
  withLook,
  withPages,
  type StartLines,
  type StartUsual
} from '../../../shared/comic/startLines';
import { isSampleLook } from '../../../shared/comic/sampleLooks';
import { getStylePreset } from '../../../shared/comic/stylePresets';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, INK, MUTED, RADIUS_CONTROL, TRANSITION } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { PagesGlyph } from '../conversation/cards/tiles';
import { LookArt } from '../library/LookArt';
import { isPhoneLayout } from '../mobile/formFactor';
import { useFormFactor } from '../mobile/useFormFactor';
import { PickerTiles, PicturePicker, type PickerTile } from '../simple/PicturePicker';
import { FeelArt, FeelMosaic, FormatArt, FormatFan, LookMosaic, OpenPages, OriginalArt } from './startArt';
import { originalOfDesign, originalOfLook } from './startOriginals';

export const YOU_DECIDE = 'You decide';

type ChipId = 'format' | 'length' | 'feel' | 'look';
/** Where a chip's value came from: a pick, the words, what the person saved, or nowhere yet. */
type ChipFrom = 'pick' | 'words' | 'usual' | 'open';
const FROM_WORDS: Readonly<Record<ChipFrom, string>> = { pick: '', words: 'from your words', usual: 'your usual', open: '' };

/**
 * The lines a start sends: the picks, and the person's usual kind and look where neither a pick nor the words chose. Their
 * drawings are a look of their own.
 */
export const linesToSend = (words: string, lines: StartLines, opts: { usual?: StartUsual; young?: boolean; maxPages?: number; drawings?: number }): StartLines => {
  const { usual } = opts;
  if (!usual) return lines;
  const read = readStart(joinIdea(words, lines), opts);
  let next = lines;
  if (usual.kind && !read.picked.kind && !read.said.kind && !read.shape) next = withKind(next, usual.kind);
  if (usual.look && !read.picked.look && !opts.drawings) next = { ...next, look: usual.look };
  return next;
};

interface ChipProps {
  id: ChipId;
  title: string;
  value: string;
  from: ChipFrom;
  art: React.ReactNode;
  picker: string;
  disabled?: boolean;
  open: boolean;
  onOpen(open: boolean): void;
  children: React.ReactNode;
}

const Chip: React.FC<ChipProps> = ({ id, title, value, from, art, picker, disabled, open, onOpen, children }) => (
  <PicturePicker
    title={picker}
    open={open}
    onOpenChange={onOpen}
    wide
    trigger={(props) => (
      <button
        type="button"
        {...props}
        disabled={disabled}
        data-start-chip={id}
        data-from={from}
        aria-label={`${title}: ${value}${FROM_WORDS[from] ? `, ${FROM_WORDS[from]}` : ''}`}
        className={cn(
          'flex min-h-14 w-full min-w-0 items-center gap-2 border bg-[var(--ds-surface)] p-1.5 pe-2 text-start [@container(min-width:22rem)]:gap-2.5 [@container(min-width:22rem)]:pe-2.5 hover:border-[var(--ds-control-border-hover)] hover:bg-[var(--ds-hover)] disabled:cursor-not-allowed disabled:opacity-50',
          from === 'open' ? 'border-[var(--ds-hairline)]' : 'border-[var(--ds-control-border)]',
          RADIUS_CONTROL,
          TRANSITION,
          FOCUS_RING
        )}
      >
        <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-[calc(var(--ds-radius-control)-4px)] bg-[var(--ds-well)] [@container(min-width:22rem)]:h-11 [@container(min-width:22rem)]:w-11">
          {art}
        </span>
        {/* Written in the order the name is spoken (title, value, where it came from); the last one is set beside the title. */}
        <span className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)]">
          <span className={cn('truncate text-[12px] leading-4', MUTED)}>{title}</span>{' '}
          <span className={cn('col-span-2 row-start-2 line-clamp-2 text-[length:var(--ds-text-base)] leading-5 [overflow-wrap:anywhere]', from === 'open' ? MUTED : cn('font-medium', INK))}>{value}</span>
          {FROM_WORDS[from] && <span className={cn('col-start-2 row-start-1 hidden min-w-0 truncate pl-1 text-[12px] leading-4 [@container(min-width:28rem)]:block', MUTED)}> · {FROM_WORDS[from]}</span>}
        </span>
        <ChevronDown aria-hidden className={cn('size-4 shrink-0', MUTED)} />
      </button>
    )}
  >
    {children}
  </PicturePicker>
);

export interface StartChipsProps {
  words: string;
  lines: StartLines;
  onLines(lines: StartLines): void;
  /** What the person saved for their next comics. */
  usual?: StartUsual;
  /** Their drawings lead the look unless one is picked: how many, and the first one's picture. */
  drawings?: { count: number; previewUrl?: string };
  young?: boolean;
  maxPages: number;
  disabled?: boolean;
}

export const StartChips: React.FC<StartChipsProps> = ({ words, lines, onLines, usual, drawings, young, maxPages, disabled }) => {
  const [open, setOpen] = useState<ChipId | null>(null);
  const [allLooks, setAllLooks] = useState(false);
  const read = useMemo(() => readStart(joinIdea(words, lines), { young, maxPages }), [words, lines, young, maxPages]);
  const kids = !!young || !!read.shape;
  const columns = isPhoneLayout(useFormFactor().layout) ? 3 : 4;
  const chip = (id: ChipId) => ({ id, disabled, open: open === id, onOpen: (next: boolean) => setOpen(next ? id : null) });
  /** A pick closes its picker, and the focus goes back to the chip. */
  const pick = (next: StartLines) => () => {
    onLines(next);
    setOpen(null);
  };

  // Format. A Library book's page design is a format of its own, until another kind is picked.
  const design = originalOfDesign(lines);
  const usualKind = read.shape ? undefined : usual?.kind;
  const openKind = read.said.kind ?? usualKind;
  const kind = read.picked.kind ?? openKind;
  const kindFrom: ChipFrom = design || read.picked.kind ? 'pick' : read.said.kind ? 'words' : usualKind ? 'usual' : 'open';
  const formatTiles: PickerTile[] = [
    {
      ...openTile(read.said.kind ? 'words' : usualKind ? 'usual' : 'open', openKind && startKind(openKind).label, 'We pick what fits the story'),
      art: openKind ? <FormatArt kind={openKind} /> : <FormatFan />,
      on: kindFrom !== 'pick',
      onPick: pick(withKind(lines, undefined))
    },
    ...START_KINDS.map((k) => ({
      id: k.kind,
      label: k.label,
      line: k.line,
      art: <FormatArt kind={k.kind} />,
      on: !design && read.picked.kind === k.kind,
      onPick: pick(withKind(design ? withKind(lines, undefined) : lines, k.kind))
    }))
  ];

  // Length.
  const pages = read.picked.pages ?? read.said.pages;
  const lengths = startLengths(read.shape, maxPages, read.picked.pages);
  const lengthTiles: PickerTile[] = [
    {
      ...openTile(read.said.pages ? 'words' : 'open', read.said.pages && pagesWords(read.said.pages), 'As long as the story needs'),
      art: read.said.pages ? <PagesGlyph count={read.said.pages} size={56} /> : <OpenPages />,
      on: !read.picked.pages,
      onPick: pick(withPages(lines, undefined))
    },
    ...lengths.map((n) => ({
      id: `pages-${n}`,
      label: pagesWords(n),
      line: minutesWords(n),
      art: <PagesGlyph count={n} size={56} />,
      on: read.picked.pages === n,
      onPick: pick(withPages(lines, n))
    }))
  ];

  // Feel.
  const said = startFeel(read.said.feel);
  const feel = startFeel(read.picked.feel) ?? said;
  const feelTiles: PickerTile[] = [
    {
      ...openTile(said ? 'words' : 'open', said?.label, 'The story sets the mood'),
      art: said ? <FeelArt feel={said.id} /> : <FeelMosaic />,
      on: !read.picked.feel,
      onPick: pick(withFeel(lines, undefined))
    },
    ...startFeels(kids).map((f) => ({
      id: f.id,
      label: f.label,
      line: f.line,
      art: <FeelArt feel={f.id} />,
      on: read.picked.feel === f.id,
      onPick: pick(withFeel(lines, f.id))
    }))
  ];

  // Look. Their drawings lead unless one of the studio's looks is picked; a Library book's look shows as that book.
  const count = drawings?.count ?? 0;
  const drawn = count > 0;
  const picked = read.picked.look;
  const chosen = picked?.presetId;
  const like = drawn ? undefined : originalOfLook(lines);
  const own = !drawn && !like && picked && !chosen ? picked : undefined;
  const usualLook = drawn || !usual?.look ? undefined : lookOfLines({ look: usual.look });
  const drawnWords = count === 1 ? 'Your drawing' : 'Your drawings';
  const drawnArt = drawings?.previewUrl ? (
    <img src={drawings.previewUrl} alt="" draggable={false} data-comic-art="" className="block h-full w-full select-none object-cover" />
  ) : (
    <LookMosaic />
  );
  const lookArt = (presetId: string | undefined) => (presetId ? <LookArt presetId={presetId} size="tile" alt="" className="h-full w-full" /> : <LookMosaic />);
  const looks = startLooks(kids);
  const samples = looks.filter((l) => isSampleLook(l.id));
  // The looks with drawn sample pages first; the rest on "All looks". The one picked always shows.
  const shown = allLooks ? [...samples, ...looks.filter((l) => !isSampleLook(l.id))] : samples;
  const tiles = chosen && !shown.some((l) => l.id === chosen) ? [{ id: chosen, name: getStylePreset(chosen)?.name ?? '' }, ...shown] : shown;
  const stay = () => setOpen(null);
  const lookTiles: PickerTile[] = [
    {
      ...(drawn ? { id: 'open', label: drawnWords, line: 'Every page drawn that way' } : openTile(usualLook ? 'usual' : 'open', usualLook?.name, 'We pick what suits the story')),
      art: drawn ? drawnArt : lookArt(usualLook?.presetId),
      on: drawn ? !chosen : !picked,
      onPick: pick(withLook(lines, undefined))
    },
    ...(like ? [{ id: 'original', label: `Like ${like.title}`, line: 'From the Library', art: <OriginalArt src={like.thumb} />, on: true, onPick: stay }] : []),
    ...(own ? [{ id: 'own', label: own.name, line: 'In your own words', art: <LookMosaic />, on: true, onPick: stay }] : []),
    ...tiles.map((l) => ({ id: l.id, label: l.name, art: lookArt(l.id), on: chosen === l.id, onPick: pick(withLook(lines, l.id)) }))
  ];
  const look: { value: string; from: ChipFrom; art: React.ReactNode } = chosen
    ? { value: picked!.name, from: 'pick', art: lookArt(chosen) }
    : drawn
      ? { value: drawnWords, from: 'pick', art: drawnArt }
      : like
        ? { value: `Like ${like.title}`, from: 'pick', art: <OriginalArt src={like.thumb} /> }
        : own
          ? { value: own.name, from: 'pick', art: <LookMosaic /> }
          : usualLook
            ? { value: usualLook.name, from: 'usual', art: lookArt(usualLook.presetId) }
            : { value: YOU_DECIDE, from: 'open', art: <LookMosaic /> };

  return (
    // The columns follow the width this row has, not the window: the panel or the seeds can sit beside it.
    <div role="group" aria-label="What to make" data-start-chips="" className="min-w-0 [container-type:inline-size]">
      <div className="grid min-w-0 grid-cols-2 gap-2 [@container(min-width:52rem)]:grid-cols-4">
        <Chip
          {...chip('format')}
          title="Format"
          picker="Pick a format"
          value={design ? `Like ${design.title}` : kind ? startKind(kind).label : YOU_DECIDE}
          from={kindFrom}
          art={design ? <OriginalArt src={design.thumb} /> : kind ? <FormatArt kind={kind} /> : <FormatFan />}
        >
          <PickerTiles label="Format" tiles={formatTiles} columns={columns} />
          {design && <PickerNote>Its pages are laid out like {design.title}. Picking a format here lets go of that.</PickerNote>}
        </Chip>
        <Chip
          {...chip('length')}
          title="Length"
          picker="How long"
          value={pages ? pagesWords(pages) : YOU_DECIDE}
          from={read.picked.pages ? 'pick' : read.said.pages ? 'words' : 'open'}
          art={pages ? <PagesGlyph count={pages} size={40} /> : <OpenPages small />}
        >
          <PickerTiles label="Length" tiles={lengthTiles} columns={columns} />
          <PickerNote>More pages cost more to draw. You see the cost before anything is drawn.</PickerNote>
        </Chip>
        <Chip
          {...chip('feel')}
          title="Feel"
          picker="How it feels"
          value={feel?.label ?? YOU_DECIDE}
          from={read.picked.feel ? 'pick' : said ? 'words' : 'open'}
          art={feel ? <FeelArt feel={feel.id} /> : <FeelMosaic />}
        >
          <PickerTiles label="Feel" tiles={feelTiles} columns={columns} />
        </Chip>
        <Chip {...chip('look')} title="Look" picker="Pick a look" {...look}>
          <PickerTiles label="Look" tiles={lookTiles} columns={columns} />
          {looks.length > samples.length && (
            <Button type="button" variant="ghost" size="sm" className="self-start" aria-expanded={allLooks} onClick={() => setAllLooks((v) => !v)}>
              {allLooks ? 'Fewer looks' : `All ${looks.length} looks`}
            </Button>
          )}
        </Chip>
      </div>
    </div>
  );
};

/** The first tile of a picker: what stands when nobody picks. */
const openTile = (from: ChipFrom, value: string | undefined | false | 0, otherwise: string): Pick<PickerTile, 'id' | 'label' | 'line'> => ({
  id: 'open',
  label: from === 'words' ? 'From your words' : from === 'usual' ? 'Your usual' : YOU_DECIDE,
  line: value || otherwise
});

const PickerNote: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className={cn('m-0 text-[12.5px] leading-snug', MUTED)}>{children}</p>;

export default StartChips;
