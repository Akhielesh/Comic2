// The Library's search, at the top of the page: typing shows All comics filtered, in place of the shelves; clearing it
// brings the shelves back (components/PublicGallery.tsx).
import React from 'react';
import { Search, X } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { FOCUS_RING } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';

export interface LibrarySearchProps {
  /** The field, for the page to give the focus back to. */
  fieldRef: React.RefObject<HTMLInputElement | null>;
  value: string;
  /** What finds something besides a title: a style some comic on the page names, and the Studio Originals' formats. */
  finds: keyof typeof WORDS;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onClear: () => void;
}

/** The field's name and what stands in it while it is empty: only what the search can find. */
const WORDS = {
  titles: ['Search comic titles', 'Search comic titles'],
  styles: ['Search titles and art styles', 'Search titles or styles'],
  formats: ['Search titles, art styles and formats', 'Search titles, styles or formats']
} as const;
const underFinger = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

export const LibrarySearch: React.FC<LibrarySearchProps> = ({ fieldRef: field, value, finds, onChange, onSubmit, onClear }) => {
  const [name, hint] = WORDS[finds];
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
        <span className="sr-only">{name}</span>
        <input ref={field} type="search" enterKeyHint="search" value={value} maxLength={100} onChange={(event) => onChange(event.target.value)} placeholder={hint} />
      </label>
      {/* Clearing keeps the field: the button goes with the words. */}
      {value && <button type="button" className={cn('library-clear-search', FOCUS_RING)} aria-label="Clear search" onClick={() => { onClear(); field.current?.focus({ preventScroll: true }); }}><X aria-hidden /></button>}
      {/* Below 360 px the label steps aside and the button is the magnifier alone; its name stays "Search". */}
      <Button type="submit" variant="outline" className="library-search-submit" aria-label="Search"><Search aria-hidden className="library-search-submit-icon" /><span className="library-search-submit-label">Search</span></Button>
    </form>
  );
};
