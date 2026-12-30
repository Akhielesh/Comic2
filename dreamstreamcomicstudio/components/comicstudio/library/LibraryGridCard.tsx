// One comic in All comics (components/PublicGallery.tsx): the cover, the title, the facts, and what can be done with it:
// a member comic's like, a Studio Original's look actions. With one or two comics in the whole Library it is a wide card.
import React from 'react';
import { ArrowRight, Eye, Heart } from 'lucide-react';
import type { LikeState } from '../../../services/libraryLikes';
import { cn } from '../../../lib/utils';
import { CHIP, CHIP_VARIANT, FOCUS_RING, RADIUS_CONTROL } from '../../chat/studioDesign';
import { RatingBadge } from '../safety/RatingBadge';
import { LibraryArt } from './LibraryArt';
import { coversOf, dateText, isOriginalCard, librarySlug, pagesText, readHref, readName, type LibraryCard, type PublicProject } from './libraryCards';
import { plainClick } from './LibraryTile';
import { LOOK_ACTIONS, originalDesign, originalLook } from './originalLooks';

/** What a Studio Original's card offers, and to whom (docs/features/public-library.md § A Studio Original's look). */
export interface LookActionsProps {
  onStart: (slug: string) => void;
  /** Signed in, with comics of their own to put the look in. */
  onUse?: (slug: string, title: string, anchor: HTMLElement) => void;
  /** The book whose "Use this look" sheet is open. */
  usingSlug?: string;
  /** Signed in, with composed pages on. */
  onDesign?: (slug: string) => void;
  /** Watches the row of a book that has a page design (the caps are read once one comes into view). */
  watchRow?: (el: HTMLDivElement | null) => void;
}

export interface LibraryGridCardProps {
  card: LibraryCard;
  /** The saved page of a comic the reader is in the middle of. */
  resumePage?: number;
  /** Why it leads the grid (a Discover pick), and whether it is one. */
  reason?: string;
  picked?: boolean;
  /** "Issue 2 · Moon Pirates", for an issue of a series. */
  issue?: string;
  /** One or two comics in all: a wide card. */
  wide?: boolean;
  like: LikeState;
  likeBusy?: boolean;
  /** Signed in: the heart is a button. */
  onLike?: (project: PublicProject) => void;
  look?: LookActionsProps;
  onReadComic: (projectId: string) => void;
  itemRef?: React.Ref<HTMLLIElement>;
}

export const LibraryGridCard: React.FC<LibraryGridCardProps> = ({ card, resumePage, reason, picked = false, issue, wide = false, like, likeBusy = false, onLike, look: actions, onReadComic, itemRef }) => {
  const slug = librarySlug(card);
  const look = isOriginalCard(card) ? originalLook(card.slug) : undefined;
  // Every cover is the same 2:3 frame, so a row's titles line up; landscape art sits whole inside it.
  const cover = (
    <div className="library-cover" data-orientation={look?.landscape ? 'landscape' : undefined}>
      <LibraryArt sources={coversOf(card)} whole={look?.landscape} />
      {!wide && <span className="library-cover-read" aria-hidden>{resumePage ? 'Continue reading' : 'Read comic'} <ArrowRight /></span>}
    </div>
  );
  // Beside the facts, never on the art: a cover carries its own title.
  const rating = card.contentRating && <RatingBadge rating={card.contentRating} />;
  const published = <p className="library-published">{dateText(card)}</p>;
  // A member comic says its pages and style when its row says them well.
  const facts = isOriginalCard(card) ? [] : [...(card.pageCount ? [pagesText(card.pageCount)] : []), ...(card.styleName ? [card.styleName] : [])];
  // A wide card keeps one link (cover, title, date and "Read comic"); the likes sit beside it, outside the link.
  return (
    <li ref={itemRef} data-testid="gallery-card" data-share-slug={slug} data-layout={wide ? 'wide' : undefined} className="library-card">
      <a href={readHref(card, resumePage)} aria-label={readName(card, resumePage)} className={cn('library-card-read', FOCUS_RING)} onClick={slug ? undefined : (event) => { if (plainClick(event)) { event.preventDefault(); onReadComic(card.id); } }}>
        {cover}
        {wide
          ? <div className="library-wide-copy"><h3 dir="auto">{card.name}</h3>{reason && <p className="library-discovery-reason">{reason}</p>}<div className="library-card-meta">{rating}{published}</div><span className="library-read-link" aria-hidden>{resumePage ? 'Continue reading' : 'Read comic'} <ArrowRight /></span></div>
          : <h3 dir="auto">{card.name}</h3>}
        {issue && <span className="library-issue-line">{issue}</span>}
      </a>
      {reason && !wide && <p className="library-discovery-reason">{reason}</p>}
      {picked && !wide && card.publicOverview && <p className="library-discovery-summary" dir="auto">{card.publicOverview}</p>}
      {!wide && !isOriginalCard(card) && <div className="library-card-meta">
        {rating}
        <div>
          {facts.length > 0 && <p className="library-card-facts" dir="auto">{facts.join(' · ')}</p>}
          {published}
        </div>
      </div>}
      {isOriginalCard(card) ? <>
        {/* One line of facts (each part kept whole, so a narrow card breaks between them), then the
            art technique as a chip, and the format only where it is not the usual portrait page. */}
        <div className="library-card-meta">{rating}<p className="library-original-meta"><span>Studio Original ·</span> <span>{card.pageCount} pages</span></p></div>
        {look && <div className="library-technique">
          <p className="library-chips">
            <span className={cn(CHIP, CHIP_VARIANT.filled, 'library-chip whitespace-normal')}>{look.label}</span>
            {(look.landscape || look.rtl) && <span className={cn(CHIP, CHIP_VARIANT.outline, 'library-chip whitespace-normal')}>{look.landscape ? 'Landscape' : 'Right to left'}</span>}
          </p>
          {/* The book's look actions are one row: "Use this look" asks where it goes (signed in), "Start a
              comic like this" opens New comic led by it, "Use this page design" (LAY-5, signed in with
              composed pages) opens it with the book's page design. Stacked full width on a phone. */}
          {actions && <div className="library-look-actions" data-look-actions="" ref={originalDesign(card.slug) ? actions.watchRow : undefined}>
            <button type="button" className={cn('library-look-action', FOCUS_RING)} aria-label={LOOK_ACTIONS.startLabel(card.name)} onClick={() => actions.onStart(card.slug)}><span>Start a comic like <span className="library-look-tail">this<ArrowRight aria-hidden /></span></span></button>
            {actions.onUse && <button type="button" data-use-look={card.slug} className={cn('library-look-action', FOCUS_RING)} aria-label={LOOK_ACTIONS.useLabel(card.name)} aria-haspopup="dialog" aria-expanded={actions.usingSlug === card.slug} onClick={(event) => actions.onUse?.(card.slug, card.name, event.currentTarget)}><span>{LOOK_ACTIONS.use}</span></button>}
            {actions.onDesign && originalDesign(card.slug) && <button type="button" data-use-design={card.slug} className={cn('library-look-action', FOCUS_RING)} aria-label={LOOK_ACTIONS.designLabel(card.name)} onClick={() => actions.onDesign?.(card.slug)}><span>{LOOK_ACTIONS.design}</span></button>}
          </div>}
        </div>}
      </> : (
        <div className="library-card-stats">
          {/* Reading needs no account: a visitor sees the likes, a signed-in reader can add one. */}
          {onLike
            ? <button type="button" onClick={() => onLike(card)} aria-pressed={like.liked} aria-label={`${like.liked ? 'Unlike' : 'Like'} ${card.name}, ${like.count} likes`} disabled={likeBusy} className={cn('library-like', RADIUS_CONTROL, FOCUS_RING)}><Heart aria-hidden className={like.liked ? 'fill-current' : undefined} />{like.count}</button>
            : <span><Heart aria-hidden /><span className="sr-only">Likes: </span>{like.count}</span>}
          {/* A current-studio comic's reads are counted with its publication, not on this row (whose count stays
              0), so a zero is left out rather than shown as if nobody had read it. */}
          {(card.viewsCount || 0) > 0 && <span><Eye aria-hidden /><span className="sr-only">Views: </span>{card.viewsCount}</span>}
        </div>
      )}
    </li>
  );
};
