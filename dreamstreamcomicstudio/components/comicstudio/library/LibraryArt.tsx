// A comic's picture in the Library: the first cover candidate that loads, in a box the caller has already reserved, so
// nothing moves when it lands. Lazy and shown once decoded (components/ds/CoverImage.tsx RevealImage: no entrance under
// reduced motion); a comic with no picture, or whose every picture fails, shows the book icon.
import React from 'react';
import { BookOpen } from 'lucide-react';
import { RevealImage } from '../../ds/CoverImage';

export interface LibraryArtProps {
  sources: readonly (string | undefined)[];
  /** Landscape art shows whole; the rest fills its frame. */
  whole?: boolean;
  /** On the first screen: loads at once. */
  priority?: boolean;
}

export const LibraryArt: React.FC<LibraryArtProps> = ({ sources, whole = false, priority = false }) => {
  const [src, ...rest] = sources.filter((source): source is string => !!source);
  if (!src) return <span className="library-no-art" data-no-art=""><BookOpen aria-hidden /></span>;
  return <RevealImage key={src} src={src} revealKey={src} alt="" fit={whole ? 'contain' : 'cover'} priority={priority} fallback={<LibraryArt sources={rest} whole={whole} priority={priority} />} />;
};
