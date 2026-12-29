// "Your look": what this comic looks like, shown with its own cover and pages, and everything that sets it (name, colours,
// art direction, linework, the never list), edited in place. The pictures take the room; the words are one column
// beside them. Before anything is drawn the look's real sample stands in and says so, and a look with no sample shows
// its colours large instead. Free throughout: nothing here draws.

import React, { useEffect, useMemo, useState } from 'react';
import { Images, Lock, PencilLine } from 'lucide-react';
import type { ComicDoc, StyleBible } from '../../../shared/comic/doc';
import { isPageStale } from '../../../shared/comic/doc';
import { getStylePreset } from '../../../shared/comic/stylePresets';
import { effectiveRating } from '../../../shared/comic/safety';
import { cn } from '../../../lib/utils';
import { FONT_DISPLAY, HAIRLINE, INK, MUTED, OVERLINE, RADIUS_CONTROL } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { Lightbox } from '../../ds/Lightbox';
import { ImageFrame, THUMB_MAX_W, VIEW_MAX_W, frameSources, variantCssWidth } from '../board/ImageFrame';
import { InlineField } from '../board/ui';
import { LookArt } from '../library/LookArt';
import { hasLookArt, lookSourcesOf } from '../library/lookSources';
import { TimelineDialog } from '../timeline/ui';
import type { TimelineEdit } from '../timeline/UndoToast';
import type { StudioController } from '../types';
import { ComicWall, type WallPicture } from './ComicWall';
import { NeverList } from './NeverList';
import { PaletteBars } from './PaletteBars';
import { coloursOf, newColours } from './colours';
import { bestPictures, comicPictures, drawnWords, type ComicPicture } from './comicArt';
import { mosaicLayout } from './mosaic';
import { useRoom } from './useRoom';

/** Beside the pictures from this width on; under them below it. */
const SIDE_BY_SIDE = 720;
const GAP = 28;

interface Shown extends WallPicture {
  /** The larger copy, asked for only when it is opened. */
  large(): string | undefined;
  pageId?: string;
}

/** The colours really found in the comic's drawn pages that its palette lacks; [] until read, or when they cannot be. */
const useFoundColours = (urls: readonly string[], palette: readonly string[]): string[] => {
  const [found, setFound] = useState<string[]>([]);
  const key = urls.join('\n');
  useEffect(() => {
    let alive = true;
    if (!key) setFound([]);
    else void coloursOf(key.split('\n')).then((c) => alive && setFound(c));
    return () => {
      alive = false;
    };
  }, [key]);
  return useMemo(() => newColours(found, palette).slice(0, 4), [found, palette]);
};

/** A field under the column's one kind of label (the field carries the name for a screen reader). */
const Labelled: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="min-w-0">
    <p aria-hidden className={cn('mb-0.5', OVERLINE)}>
      {label}
    </p>
    {children}
  </div>
);

export interface LookViewProps {
  studio: StudioController;
  doc: ComicDoc;
  edit: TimelineEdit;
  /** Go and choose another look. */
  onChoose(): void;
  /** Under the words: the person's own drawings or reference pictures. */
  foot?: React.ReactNode;
}

export const LookView: React.FC<LookViewProps> = ({ studio, doc, edit, onChoose, foot }) => {
  const style = doc.style;
  const preset = getStylePreset(style.presetId);
  const rating = effectiveRating(doc, studio.caps?.ratingCeiling).rating;
  const [ref, room] = useRoom<HTMLDivElement>({ width: 1100, height: 700 });
  const [open, setOpen] = useState<number | null>(null);
  const beside = room.width >= SIDE_BY_SIDE;

  const { isUnsignable } = studio;
  // A file that is gone for good (the signer gave up on it) leaves the wall; the next page takes its place.
  const drawn = useMemo(() => comicPictures(doc, rating).filter((p) => !isUnsignable?.(p.asset.path)), [doc, rating, isUnsignable]);
  // A wall holds about a dozen; more pages than that are taken evenly from the whole book.
  const wall = useMemo(() => bestPictures(doc, drawn, beside ? 11 : 5), [doc, drawn, beside]);
  const sample = useMemo(() => (preset ? lookSourcesOf(preset.id) : { pages: [] }), [preset]);
  const mine = wall.length > 0;

  const { urlFor } = studio;
  const pictures = useMemo<Shown[]>(() => {
    const of = (p: ComicPicture): Shown => {
      const src = frameSources(urlFor, p.asset, { maxW: THUMB_MAX_W });
      return { key: p.key, label: p.label, aspect: p.aspect, src: src.url, srcSet: src.srcSet, pageId: p.pageId, large: () => urlFor(p.asset, { width: variantCssWidth(VIEW_MAX_W) }) };
    };
    if (wall.length) {
      // The lead is drawn large, so it asks for the larger copy at once.
      return wall.map((p, i) => (i === 0 && beside ? { ...of(p), src: frameSources(urlFor, p.asset, { maxW: VIEW_MAX_W }).url, srcSet: undefined } : of(p)));
    }
    const size = sample.pageSize;
    return sample.pages.map((src, i) => ({ key: src, label: `${preset?.name} sample, page ${i + 1}`, aspect: size ? size.width / size.height : 1.2, src, large: () => src }));
  }, [wall, urlFor, beside, sample, preset]);

  const found = useFoundColours(
    useMemo(() => (mine ? pictures.slice(0, 4).map((p) => p.src).filter((u): u is string => !!u) : []), [mine, pictures]),
    style.palette ?? []
  );

  const set = (patch: Partial<Omit<StyleBible, 'options'>>) => void studio.patch([{ op: 'style', patch }]);
  const change = (patch: Partial<Omit<StyleBible, 'options'>>, message: string) => edit.commit([{ op: 'style', patch }], message, { label: 'Change the look' });

  const locked = style.status === 'locked';
  const board = style.board ? frameSources(urlFor, style.board, { sizes: '96px' }) : null;
  const pages = doc.pages.filter((p) => p.render.status === 'ready' && !!p.render.asset?.path);
  const stale = pages.filter((p) => isPageStale(doc, p)).length;
  const words = drawnWords(doc);
  // Every page was drawn before the look (or its script) last changed: the wall says so, and the look shows its sample.
  const older = mine && pages.length > 0 && stale === pages.length;
  const asPreset = !!preset && preset.spec === style.spec;

  // The words need about this much; the pictures take the rest. Few pictures leave the column wider, never a gap.
  const column = Math.round(Math.min(440, Math.max(320, room.width * 0.27)));
  const wallRoom = beside
    ? { width: room.width - column - GAP, height: Math.min(1180, Math.max(420, room.height - 24)), gap: 8, minTile: 116 }
    : { width: room.width, height: Math.min(520, Math.max(300, room.width * 1.12)), gap: 6, minTile: 84 };
  const wallPictures = pictures.map((p, i) => ({ ...p, onOpen: () => setOpen(i), openLabel: `See ${mine ? p.label.toLowerCase() : p.label} larger` }));
  const opened = open === null ? null : pictures[Math.min(open, pictures.length - 1)];
  const bare = !pictures.length;

  // A short wall (a look's two sample pages) leaves room under it: the palette stands there, large, and the column of
  // words gets shorter. Otherwise the palette is in the column.
  const wallHeight = bare ? 0 : (mosaicLayout(wallPictures.map((p) => p.aspect), wallRoom)?.height ?? 0);
  const under = beside && !bare && wallRoom.height - wallHeight >= 190;
  // With no picture at all the colours take what the heading and the words leave of the screen.
  const barHeight = under
    ? Math.round(Math.min(208, Math.max(64, wallRoom.height - wallHeight - 150)))
    : bare && beside
      ? Math.round(Math.min(480, Math.max(128, room.height - 500)))
      : undefined;
  const palette = <PaletteBars palette={style.palette ?? []} found={found} tall={bare} barHeight={barHeight} onChange={(next, what) => change({ palette: next }, what)} />;

  const nothing = bare && style.palette?.length ? 'Nothing is drawn yet, and this look has no sample drawing. These are the colours it asks for.' : 'Nothing is drawn yet.';
  const heading = (
    <div className="min-w-0">
      {/* The tab already says "Your look"; the name is the heading people see. */}
      <h3 className="sr-only">Your look</h3>
      <InlineField
        label="Style name"
        value={style.name || ''}
        placeholder="Name this look"
        multiline
        rows={1}
        submitOnEnter
        maxLength={80}
        onCommit={(name) => set({ name })}
        className="-mx-2 -mt-1"
        inputClassName={cn(FONT_DISPLAY, 'text-2xl font-semibold !leading-tight tracking-tight sm:text-3xl')}
      />
      {asPreset && <p className={cn('m-0 mt-0.5 text-[13.5px] leading-snug', INK)}>{preset.tagline}</p>}
      <p className={cn('m-0 mt-1.5 text-[12.5px] leading-snug', MUTED)}>
        {words ? `Drawn so far: ${words}.` : nothing}
        {stale > 0 ? ` ${older ? 'All of it is from before your latest changes.' : stale === 1 ? '1 page is out of date.' : `${stale} pages are out of date.`} Nothing is redrawn until you ask.` : ''}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={onChoose}>
          Change look
        </Button>
        {pages.length > 0 && (
          <Button variant="ghost" onClick={() => studio.setTab('pages')}>
            <Images aria-hidden />
            All pages
          </Button>
        )}
      </div>
    </div>
  );
  const boardRow = style.board && board && (
    <div className="flex min-w-0 items-center gap-3">
      <div className="w-14 shrink-0">
        <ImageFrame
          url={board.url}
          srcSet={board.srcSet}
          sizes={board.sizes}
          heavy={board.heavy}
          asset={style.board}
          aspect={style.board.w && style.board.h ? style.board.w / style.board.h : '4 / 5'}
          alt={locked ? 'Locked style board' : 'Style board'}
          tone="paper"
          safety={{ rating }}
        />
      </div>
      <p className={cn('m-0 min-w-0 text-[12.5px] leading-snug', MUTED)}>
        {locked && <Lock className="mr-1 inline h-3.5 w-3.5 align-[-2px]" aria-hidden />}
        {locked ? 'Locked to this board. Every character and page is matched to it.' : 'The style board this look came from.'}
      </p>
    </div>
  );
  // Pages from an earlier look say nothing about this one, so its sample stands beside the words.
  const sampleRow = older && asPreset && !style.board && hasLookArt(preset.id) && (
    <div className="flex min-w-0 items-center gap-3">
      <span className={cn('relative block aspect-[6/5] w-28 shrink-0 overflow-hidden', RADIUS_CONTROL, HAIRLINE)}>
        <LookArt presetId={preset.id} size="card" alt={`${preset.name} sample`} sizes="112px" className="absolute inset-0" />
      </span>
      <p className={cn('m-0 min-w-0 text-[12.5px] leading-snug', MUTED)}>What {preset.name} looks like, from a sample story.</p>
    </div>
  );
  const direction = (
    <Labelled label="Art direction">
      <InlineField
        label="Art direction"
        multiline
        rows={2}
        value={style.spec || ''}
        placeholder="Medium, line, colour, shading: what you would tell an artist."
        onCommit={(spec) => set({ spec, ...(style.status === 'empty' ? { status: 'drafted' as const } : {}) })}
        className="-mx-2"
      />
    </Labelled>
  );
  const linework = (
    <Labelled label="Linework">
      <InlineField label="Linework" multiline rows={1} submitOnEnter value={style.linework || ''} placeholder="Tapered brush inks" onCommit={(value) => set({ linework: value })} className="-mx-2" />
    </Labelled>
  );
  const never = <NeverList avoid={style.avoid ?? []} onChange={(avoid, what) => change({ avoid }, what)} />;

  return (
    <section aria-label="Your look" ref={ref} className="min-w-0" data-testid="look-view">
      {bare ? (
        // No picture to show: the colours are the picture, across the whole page, with the words in columns under them.
        <div className="min-w-0 space-y-5 [container-type:inline-size]">
          {heading}
          {palette}
          <div className="grid min-w-0 gap-x-10 gap-y-5 [@container(min-width:40rem)]:grid-cols-2 [@container(min-width:64rem)]:grid-cols-3">
            <div className="min-w-0 space-y-5">{direction}</div>
            <div className="min-w-0 space-y-5">
              {linework}
              {never}
            </div>
            <div className="min-w-0 space-y-5">
              {boardRow}
              {foot}
            </div>
          </div>
        </div>
      ) : (
        <div className={cn('min-w-0', beside ? 'flex items-start' : 'space-y-5')} style={beside ? { gap: GAP } : undefined}>
          <div className={cn('min-w-0 shrink-0', beside && 'sticky top-4')}>
            <ComicWall pictures={wallPictures} room={wallRoom} label={mine ? (older ? 'Your comic so far' : 'Your comic in this look') : `${preset?.name ?? 'This look'}, sample pages`} />
            {!mine && <p className={cn('m-0 mt-2 text-[12.5px] leading-snug', MUTED)}>A sample of {preset?.name ?? 'this look'} from another story. Yours appears here once a page is drawn.</p>}
            {under && <div className="mt-4">{palette}</div>}
          </div>
          <div className={cn('min-w-0 [container-type:inline-size]', beside && 'flex-1')} style={beside ? { minWidth: column } : undefined}>
            <div className="grid min-w-0 gap-x-8 gap-y-5 [@container(min-width:44rem)]:grid-cols-2">
              <div className="min-w-0 space-y-5">
                {heading}
                {sampleRow}
                {boardRow}
                {!under && palette}
              </div>
              <div className="min-w-0 space-y-5">
                {direction}
                {linework}
                {never}
                {foot}
              </div>
            </div>
          </div>
        </div>
      )}

      <TimelineDialog
        open={!!opened}
        onClose={() => setOpen(null)}
        title={opened?.label ?? ''}
        wide
        footer={
          opened?.pageId ? (
            <Button
              variant="outline"
              onClick={() => {
                const id = opened.pageId!;
                setOpen(null);
                studio.openPage(id);
              }}
            >
              <PencilLine aria-hidden />
              Edit this page
            </Button>
          ) : undefined
        }
      >
        {opened && (
          <Lightbox
            className="h-[min(72dvh,720px)]"
            label="Pictures in this look"
            index={Math.min(open ?? 0, pictures.length - 1)}
            onIndexChange={setOpen}
            items={pictures.map((p) => ({ key: p.key, src: p === opened ? p.large() : p.src, alt: p.label }))}
          />
        )}
      </TimelineDialog>
    </section>
  );
};
