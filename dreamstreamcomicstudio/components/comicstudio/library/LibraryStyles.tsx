// "Browse by style" on the Library: one row of small tiles, a cover beside the style's name and how many comics it has.
// A tile shows that style's comics in place of the shelves. Only styles the app itself names get here
// (services/libraryStyles.ts).
import React from 'react';
import type { StyleTile } from '../../../services/libraryShelves';
import { cn } from '../../../lib/utils';
import { FOCUS_RING } from '../../chat/studioDesign';
import { Shelf } from '../../ds/Shelf';
import { LibraryArt } from './LibraryArt';
import { coversOf, isLandscape, type LibraryCard } from './libraryCards';

const TILE_PX = 232;

export const comicsText = (count: number): string => (count === 1 ? '1 comic' : `${count} comics`);

export const LibraryStyles: React.FC<{ styles: readonly StyleTile<LibraryCard>[]; onOpen: (style: string, from: HTMLElement) => void }> = ({ styles, onOpen }) => (
  <Shelf
    title="Browse by style"
    items={styles}
    getKey={(style) => style.name}
    cardPx={TILE_PX}
    gapPx={12}
    fit
    className="library-shelf"
    renderItem={(style) => (
      <button type="button" className={cn('library-style-tile', FOCUS_RING)} data-library-style={style.name} onClick={(event) => onOpen(style.name, event.currentTarget)}>
        <span className="library-style-art" aria-hidden="true"><LibraryArt sources={coversOf(style.cover.card)} whole={isLandscape(style.cover.card)} /></span>
        <span className="library-style-words"><span className="library-style-name">{style.name}</span><span className="library-style-count">{comicsText(style.count)}</span></span>
      </button>
    )}
  />
);
