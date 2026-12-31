// The Library's one large comic (docs/features/public-library.md § The featured comic). The words stand beside the art
// and never on it: on a wide page the art fills the end of the frame, on a phone it is above the words. It is always shown
// whole, on the well colour, so no face is cut. The frame's height is set before the picture arrives.
import React from 'react';
import { ArrowRight } from 'lucide-react';
import { openingWords } from '../../../services/libraryShelves';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, OVERLINE } from '../../chat/studioDesign';
import { buttonClasses } from '../../ds/Button';
import { Skeleton } from '../../ds/Skeleton';
import { LibraryArt } from './LibraryArt';
import { coversOf, coverShapeOf, factsOf, isLandscape, isOriginalCard, librarySlug, pagesText, readHref, readName, styleOf, type LibraryCard } from './libraryCards';
import { LOOK_ACTIONS } from './originalLooks';
import { plainClick } from './LibraryTile';

export interface LibraryFeaturedProps {
  card: LibraryCard;
  resume?: { page: number; pages: number };
  /** The comic is the person's own choice, not the day's. */
  mine?: boolean;
  onReadComic: (projectId: string) => void;
  /** "Start a comic like this", on a Studio Original. */
  onStartLike?: (slug: string) => void;
}

const LABEL = (card: LibraryCard, mine: boolean): string => (mine ? 'Your featured comic' : isOriginalCard(card) ? 'Featured original' : 'Featured comic');

export const LibraryFeatured: React.FC<LibraryFeaturedProps> = ({ card, resume, mine = false, onReadComic, onStartLike }) => {
  const style = styleOf(card);
  const shape = coverShapeOf(card);
  const facts = [card.pageCount ? pagesText(card.pageCount) : '', card.contentRating ? `Rated ${card.contentRating}` : '', style ?? ''].filter(Boolean);
  const opening = openingWords(card.publicOverview ?? '');
  const href = readHref(card, resume?.page);
  const open = librarySlug(card) ? undefined : (event: React.MouseEvent<HTMLAnchorElement>) => { if (plainClick(event)) { event.preventDefault(); onReadComic(card.id); } };
  return (
    <section aria-labelledby="library-featured-title" className="library-featured" data-art={isLandscape(card) ? 'landscape' : 'portrait'}>
      {/* The picture opens the comic too; the button beside it is the one that is read out and reached by Tab. */}
      <a className="library-featured-art" href={href} onClick={open} tabIndex={-1} aria-hidden="true">
        <span className="library-featured-frame" style={shape ? ({ '--featured-shape': shape } as React.CSSProperties) : undefined}><LibraryArt sources={coversOf(card)} whole priority /></span>
      </a>
      <div className="library-featured-words">
        <p className={OVERLINE}>{LABEL(card, mine)}</p>
        <h2 id="library-featured-title" dir="auto">{card.name}</h2>
        <p className="library-featured-facts">{(facts.length ? facts : factsOf(card)).map((fact, index, all) => <span key={fact}>{fact}{index < all.length - 1 && ' · '}</span>)}</p>
        {opening && <p className="library-featured-opening" dir="auto">{opening}</p>}
        <div className="library-featured-actions">
          <a className={cn(buttonClasses({ size: 'lg' }), 'library-featured-read')} href={href} onClick={open} aria-label={readName(card, resume?.page)}>
            {resume ? `Continue from page ${resume.page}` : 'Read'}
          </a>
          {isOriginalCard(card) && onStartLike && (
            <button type="button" className={cn('library-featured-like', FOCUS_RING)} aria-label={LOOK_ACTIONS.startLabel(card.name)} onClick={() => onStartLike(card.slug)}>
              <span>Start a comic like <span className="library-look-tail">this<ArrowRight aria-hidden /></span></span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
};

/** The same frame while the first comics load. */
export const LibraryFeaturedLoading: React.FC = () => (
  <div className="library-featured" data-art="portrait" aria-hidden="true">
    <span className="library-featured-art"><span className="library-featured-frame"><Skeleton className="absolute inset-0 h-full w-full" /></span></span>
    <div className="library-featured-words">
      <Skeleton shape="text" className="h-8 w-3/4" />
      <Skeleton shape="text" className="mt-4 w-1/2" />
      <Skeleton shape="text" className="mt-6 w-full" />
      <Skeleton shape="text" className="mt-2 w-5/6" />
    </div>
  </div>
);
