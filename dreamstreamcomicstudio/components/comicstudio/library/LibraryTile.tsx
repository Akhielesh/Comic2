// One comic on a Library shelf: its cover, its title and one quiet line, all one link. The line is why it is there (a
// pick's reason, the reader's place, its place in a series) or else its facts (pages and style). Nothing else sits on a
// shelf: likes, chips and the look actions are on the comic's card in All comics.
import React, { useId } from 'react';
import { cn } from '../../../lib/utils';
import { Skeleton } from '../../ds/Skeleton';
import { LibraryArt } from './LibraryArt';
import { coversOf, factsOf, isLandscape, librarySlug, readHref, readName, type LibraryCard } from './libraryCards';
import { RatingWord } from './RatingWord';
import { TILE, TILE_BESIDE, TILE_BESIDE_WORDS, TILE_COVER, TILE_LINE, TILE_TITLE } from './tileLook';

export const plainClick = (event: React.MouseEvent<HTMLAnchorElement>): boolean =>
  !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0;

export interface LibraryTileProps {
  card: LibraryCard;
  /** The saved page, for a comic the reader is in the middle of: the link opens there. */
  resume?: { page: number; pages: number };
  /** Shows how far the reader is instead of the comic's facts (Continue reading). */
  progress?: boolean;
  /** Said instead of the facts, or before them in For you: a pick's reason, an issue's place in its series. */
  line?: string;
  /** For you: the cover beside its words, with the comic's overview, so three picks fill a row. */
  beside?: boolean;
  /** Opens a comic that has no share page. */
  onReadComic: (projectId: string) => void;
}

export const LibraryTile: React.FC<LibraryTileProps> = ({ card, resume, progress = false, line, beside = false, onReadComic }) => {
  const lineId = useId();
  const factsId = useId();
  const place = progress && resume ? `Page ${resume.page} of ${resume.pages}` : undefined;
  const cover = (
    <span className={TILE_COVER}>
      <LibraryArt sources={coversOf(card)} whole={isLandscape(card)} />
    </span>
  );
  const link = {
    href: readHref(card, resume?.page),
    'aria-label': readName(card, resume?.page),
    // Read out after the title: why it is here, then its rating and facts.
    'aria-describedby': !beside ? lineId : line ? `${lineId} ${factsId}` : factsId,
    'data-library-tile': librarySlug(card) ?? card.id,
    onClick: librarySlug(card) ? undefined : (event: React.MouseEvent<HTMLAnchorElement>) => { if (plainClick(event)) { event.preventDefault(); onReadComic(card.id); } }
  };
  const facts = <><RatingWord rating={card.contentRating} /><span>{factsOf(card).join(' · ')}</span></>;
  if (beside) {
    return (
      <a {...link} className={TILE_BESIDE}>
        {cover}
        <span className={TILE_BESIDE_WORDS}>
          <h3 className={cn(TILE_TITLE, 'mt-0')} dir="auto">{card.name}</h3>
          {line && <span id={lineId} className="library-pick-line" dir="auto">{line}</span>}
          {card.publicOverview && <span className="library-pick-overview" dir="auto">{card.publicOverview}</span>}
          <span id={factsId} className="library-pick-facts" dir="auto">{facts}</span>
        </span>
      </a>
    );
  }
  return (
    <a {...link} className={TILE}>
      {cover}
      {place && <span className="library-place" aria-hidden="true"><span style={{ inlineSize: `${Math.round((resume!.page / resume!.pages) * 100)}%` }} /></span>}
      <h3 className={TILE_TITLE} dir="auto">{card.name}</h3>
      <p id={lineId} className={TILE_LINE} dir="auto">{place ?? (line ? <><RatingWord rating={card.contentRating} /><span>{line}</span></> : facts)}</p>
    </a>
  );
};

/** A For you card's place while the comics load, in its own shape: the row keeps its height when they land. */
export const LibraryTileLoading: React.FC = () => (
  <span className="library-pick">
    <Skeleton className="aspect-[2/3]" />
    <span className="library-pick-words"><Skeleton shape="text" className="w-3/4" /><Skeleton shape="text" className="w-1/2" /><Skeleton shape="text" className="w-full" /></span>
  </span>
);
