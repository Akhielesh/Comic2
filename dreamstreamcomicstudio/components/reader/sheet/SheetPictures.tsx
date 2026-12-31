// The pictures of a sheet, where the file puts them: on the cells. One is read from the file once it is near, and a press
// goes through it to the cells below. They are drawn again in the held rows and columns, which hide the rest of the sheet.
import React, { useEffect, useState } from 'react';
import type { SheetPicture, SheetSpot } from '../../../packages/platform-read/src/cells';
import type { Layout } from './layout';

export interface SheetPicturesProps {
  layout: Layout;
  source(part: string): Promise<string | null>;
  /** Where the part they are drawn in begins, in the sheet. */
  above: number;
  before: number;
  /** The rows drawn there. */
  near: { first: number; last: number };
}

const Picture: React.FC<{ picture: SheetPicture; said: boolean; source(part: string): Promise<string | null>; style: React.CSSProperties }> = ({ picture, said, source, style }) => {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let gone = false;
    source(picture.part).then((next) => gone || setUrl(next));
    return () => void (gone = true);
  }, [picture.part, source]);
  if (url === undefined) return null;
  if (url === null)
    return said ? (
      <div className="sheet-picture" data-missing="" style={style}>
        <span>{picture.alt || 'A picture that cannot be shown here'}</span>
      </div>
    ) : null;
  return <img className="sheet-picture" src={url} alt={said ? picture.alt || 'Picture' : ''} draggable={false} decoding="async" style={style} />;
};

export const SheetPictures: React.FC<SheetPicturesProps> = ({ layout, source, above, before, near }) => {
  const { rows, columns, pinned, zoom } = layout;
  const held = { bottom: rows.start(pinned.rows), end: columns.start(pinned.columns) };
  const [low, high] = [rows.start(near.first), rows.start(near.last + 1)];
  // No further than its own cell reaches: the cell may be narrower here than where the file was made.
  const x = (s: SheetSpot): number => columns.start(s.column) + Math.min((s.x ?? 0) * zoom, columns.size(s.column));
  const y = (s: SheetSpot): number => rows.start(s.row) + Math.min((s.y ?? 0) * zoom, rows.size(s.row));
  return layout.pictures.map((picture, i) => {
    const { at, to } = picture;
    const [left, top] = [x(at), y(at)];
    const width = to ? x(to) - left : (picture.width ?? 0) * zoom;
    const height = to ? y(to) - top : (picture.height ?? 0) * zoom;
    if (width < 1 || height < 1 || top > high || top + height < low) return null;
    // Of the four parts of a sheet, those it reaches into.
    if (before < held.end ? left >= held.end : left + width <= held.end) return null;
    if (near.first < pinned.rows ? top >= held.bottom : top + height <= held.bottom) return null;
    const said = left < held.end === before < held.end && top < held.bottom === near.first < pinned.rows;
    return <Picture key={i} picture={picture} said={said} source={source} style={{ insetInlineStart: left - before, top: top - above, width, height }} />;
  });
};
