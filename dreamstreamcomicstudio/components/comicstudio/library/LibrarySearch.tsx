// The Library's search, at the top of the page: typing shows All comics filtered, in place of the shelves; clearing it
// brings the shelves back (components/PublicGallery.tsx).
import React, { useRef } from 'react';
import { Search, X } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { FOCUS_RING } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';

export interface LibrarySearchProps {
  value: string;
  /** Studio Originals are on the page, so a style or a format finds something too. */
  styles: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onClear: () => void;
}

const underFinger = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

export const LibrarySearch: React.FC<LibrarySearchProps> = ({ value, styles, onChange, onSubmit, onClear }) => {
  const field = useRef<HTMLInputElement>(null);
  return (
    <form
      role="search"
      className="library-search-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
        // On a phone the keyboard steps aside, so the results are in view.
        if (underFinger()) field.current?.blur();
      }}
    >
      <label className="library-search-field">
        <Search aria-hidden />
        <span className="sr-only">{styles ? 'Search titles, art styles and formats' : 'Search comic titles'}</span>
        <input ref={field} type="search" enterKeyHint="search" value={value} maxLength={100} onChange={(event) => onChange(event.target.value)} placeholder={styles ? 'Search titles, styles or formats' : 'Search comic titles'} />
      </label>
      {/* Clearing keeps the field: the button goes with the words. */}
      {value && <button type="button" className={cn('library-clear-search', FOCUS_RING)} aria-label="Clear search" onClick={() => { onClear(); field.current?.focus({ preventScroll: true }); }}><X aria-hidden /></button>}
      {/* Below 360 px the label steps aside and the button is the magnifier alone; its name stays "Search". */}
      <Button type="submit" variant="outline" className="library-search-submit" aria-label="Search"><Search aria-hidden className="library-search-submit-icon" /><span className="library-search-submit-label">Search</span></Button>
    </form>
  );
};
