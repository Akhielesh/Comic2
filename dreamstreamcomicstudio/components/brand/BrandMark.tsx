import React from 'react';
import { MARK_BOX, markPath, type MarkId } from '../../shared/brand/marks';

/**
 * One of the four marks (shared/brand/marks.ts, docs/design/brand.md) in the ink of whatever it sits in: the tile is the
 * text colour and the glyph is a hole, so the page shows through and light, dark and Paper all follow by themselves.
 * Decoration by default, since a name is always beside it or on its button; `title` makes it a picture with that name.
 * The ink colour belongs on the element around it, never in `className`: with forced colours (high contrast) an svg
 * with a colour of its own keeps it and can vanish, one without follows its parent. In the main app `className` also
 * gives the size in rem (`size-5` for 20), so the mark grows with the text beside it.
 */
export function BrandMark({ mark, size = 28, className, title }: { mark: MarkId; size?: number; className?: string; title?: string }): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${MARK_BOX} ${MARK_BOX}`}
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      data-mark={mark}
    >
      <path fill="currentColor" fillRule="evenodd" d={markPath(mark, size)} />
    </svg>
  );
}
