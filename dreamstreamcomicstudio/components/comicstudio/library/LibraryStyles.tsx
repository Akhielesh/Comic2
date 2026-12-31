// "Browse by style" on the Library: one row of small tiles, a cover beside the style's name and how many comics it has.
// A tile shows that style's comics in place of the shelves. Only styles the app itself names get here
// (services/libraryStyles.ts), each with something to browse (services/libraryShelves.ts).
import React from 'react';
import type { StyleTile } from '../../../services/libraryShelves';
import { cn } from '../../../lib/utils';
import { FOCUS_RING } from '../../chat/studioDesign';
import { Shelf } from '../../ds/Shelf';
import { LibraryArt } from './LibraryArt';
import { coversOf, isLandscape, type LibraryCard } from './libraryCards';
import { STYLE_LOOK } from './shelfLook';

export const comicsText = (count: number): string => (count === 1 ? '1 comic' : `${count} comics`);

export interface LibraryStylesProps {
  styles: readonly StyleTile<LibraryCard>[];
  /** Every comic of the Library is counted. While there are more to load, a number would be too small, and is left out. */
  counted: boolean;
  onOpen: (style: string, from: HTMLElement) => void;
}

export const LibraryStyles: React.FC<LibraryStylesProps> = ({ styles, counted, onOpen }) => (
  <Shelf
    title="Browse by style"
    items={styles}
    getKey={(style) => style.name}
    {...STYLE_LOOK}
    className="library-shelf"
    renderItem={(style) => (
      <button type="button" className={cn('library-style-tile', FOCUS_RING)} data-library-style={style.name} onClick={(event) => onOpen(style.name, event.currentTarget)}>
        <span className="library-style-art" aria-hidden="true"><LibraryArt sources={coversOf(style.cover.card)} whole={isLandscape(style.cover.card)} /></span>
        <span className="library-style-words"><span className="library-style-name">{style.name}</span>{counted && <span className="library-style-count">{comicsText(style.count)}</span>}</span>
      </button>
    )}
  />
);
