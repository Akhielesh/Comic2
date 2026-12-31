// The Page design sheet's tweak rows (LAY-4; docs/features/page-compositions.md § Page designs): Paper (five papers,
// an Original's own paper first, and grain), Words, Type, Frames, Page numbers and Running head, each a Segmented row that changes the design at once
// (free, one Undo; a run of arrow keys on one row is one Undo). A Type change brings the balloon lettering look it
// pairs with in the same change. The Words row is left out when the words are lettered into the picture (they stay
// there), and the Frames row when no page has editable panels (a frame look draws only on those). In a narrow sheet the longer rows stand up (one choice a line), so nothing scrolls sideways at 320 px.

import React, { useId } from 'react';
import type { ComicDoc, DesignFolio, DesignFrames, DesignHead, DesignType, DesignWords, PaperId } from '../../../shared/comic/doc';
import { artModeOf, DESIGN_FOLIOS, DESIGN_FRAMES, DESIGN_HEADS, DESIGN_TYPES, DESIGN_WORDS, PAPER_IDS } from '../../../shared/comic/doc';
import {
  designOf,
  FOLIO_LABEL,
  FRAMES_LABEL,
  HEAD_LABEL,
  PAPER_LABEL,
  PAPER_TONES,
  TYPE_LABEL,
  WORDS_LABEL,
  wordsCanMove
} from '../../../shared/comic/composition/designs';
import { cn } from '../../../lib/utils';
import { ART_SCOPE, MUTED, OVERLINE } from '../../chat/studioDesign';
import { Segmented, type SegmentedOption } from '../../ds/Segmented';
import { Switch } from '../../ds/Switch';
import { useElementSize } from '../board/ui';
import { folioShown } from '../../../shared/comic/composition/designPick';
import { OWN_PAPER, ownPaperOf, tweaksOf, type DesignTweaks as Tweaks, type TweakKey } from './designModel';

const opts = <T extends string>(ids: readonly T[], labels: Readonly<Record<T, string>>): SegmentedOption<T>[] => ids.map((value) => ({ value, label: labels[value] }));

const swatch = (background: string) => <span aria-hidden className="inline-block h-3 w-3 shrink-0 rounded-full border border-[var(--ds-hairline)]" style={{ background }} />;

/** Paper swatches: the comic's own colour (ART_SCOPE), each with its name. */
const PAPER_OPTIONS: SegmentedOption<PaperId>[] = PAPER_IDS.map((value) => ({ value, label: PAPER_LABEL[value], icon: swatch(PAPER_TONES[value]) }));

/** An Original's design (LAY-5) has a paper of its own, the tone measured from the book: offered first, so a swatch
 *  (its nearest one too) replaces it and this puts it back. */
const paperOptions = (own: string | undefined): SegmentedOption<PaperId | typeof OWN_PAPER>[] =>
  own ? [{ value: OWN_PAPER, label: 'Its own', title: 'The paper as in the book', icon: swatch(own) }, ...PAPER_OPTIONS] : PAPER_OPTIONS;

/** Below this width the longer rows stand up. */
const NARROW_PX = 460;

export interface DesignTweaksProps {
  doc: ComicDoc;
  /** Send one tweak (the sheet turns it into ops and patches them). */
  onTweak: <K extends TweakKey>(key: K, value: Tweaks[K]) => void;
  className?: string;
}

export const DesignTweaks: React.FC<DesignTweaksProps> = ({ doc, onTweak, className }) => {
  const [ref, size] = useElementSize<HTMLDivElement>();
  const grainId = useId();
  const d = designOf(doc);
  if (!d) return null;
  const t = tweaksOf(d);
  const own = ownPaperOf(d);
  // A frame look draws only on pages with editable panels (the composer's panels mode); a page drawn whole keeps the
  // frames in its picture, so the row is offered only where it changes something.
  const framed = doc.pages.filter((p) => artModeOf(p) === 'panels').length;
  const narrow = size.width > 0 && size.width < NARROW_PX;
  const row = (title: string, control: React.ReactNode, note?: React.ReactNode) => (
    <div className="flex min-w-0 flex-col gap-1">
      <span className={cn('m-0', OVERLINE)}>{title}</span>
      {control}
      {note}
    </div>
  );
  const seg = <T extends string>(label: string, key: TweakKey, value: T, options: SegmentedOption<T>[], long = options.length > 3) => (
    <Segmented<T>
      label={label}
      value={value}
      onChange={(v) => onTweak(key, v as never)}
      options={options}
      size="sm"
      fullWidth={!narrow || !long}
      orientation={narrow && long ? 'vertical' : 'horizontal'}
    />
  );
  return (
    <div ref={ref} className={cn('flex min-w-0 flex-col gap-3', className)} data-testid="design-tweaks">
      {row(
        'Paper',
        <div className={cn('flex min-w-0 flex-col gap-2', ART_SCOPE)}>
          {seg<PaperId | typeof OWN_PAPER>('Paper', 'paper', t.paper, paperOptions(own))}
          {own ? <p className={cn('m-0 text-[11.5px] leading-snug', MUTED)}>Its own is the paper as in the book; a swatch replaces it.</p> : null}
          <label htmlFor={grainId} className={cn('inline-flex items-center gap-2 text-[12.5px]', MUTED)}>
            <Switch id={grainId} checked={t.grain} onCheckedChange={(grain) => onTweak('grain', grain)} />
            Paper grain
          </label>
        </div>
      )}
      {wordsCanMove(doc)
        ? row('Words', seg<DesignWords>('Words', 'words', t.words, opts(DESIGN_WORDS, WORDS_LABEL), true))
        : row('Words', <p className={cn('m-0 text-[12.5px] leading-snug', MUTED)}>The words are drawn into the pictures, so they stay there.</p>)}
      {row(
        'Type',
        seg<DesignType>('Type', 'type', t.type, opts(DESIGN_TYPES, TYPE_LABEL)),
        doc.format.lettering === 'overlay' ? <p className={cn('m-0 text-[11.5px] leading-snug', MUTED)}>The balloons take the lettering that goes with it.</p> : null
      )}
      {framed > 0
        ? row(
            'Frames',
            seg<DesignFrames>('Frames', 'frames', t.frames, opts(DESIGN_FRAMES, FRAMES_LABEL)),
            framed < doc.pages.length ? <p className={cn('m-0 text-[11.5px] leading-snug', MUTED)}>Pages with editable panels take it; the others keep the frames drawn into them.</p> : null
          )
        : row('Frames', <p className={cn('m-0 text-[12.5px] leading-snug', MUTED)}>The frames are drawn into the pictures, so they stay as drawn. Make panels editable on a page to give it a frame look.</p>)}
      {row('Page numbers', seg<DesignFolio>('Page numbers', 'folio', folioShown(doc), opts(DESIGN_FOLIOS, FOLIO_LABEL)))}
      {row('Running head', seg<DesignHead>('Running head', 'head', t.head, opts(DESIGN_HEADS, HEAD_LABEL)))}
    </div>
  );
};
