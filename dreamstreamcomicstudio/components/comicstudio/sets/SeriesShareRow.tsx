// The series row of the Share sheet (PUB-2): for an issue, "Issue 2 of Moon Pirates · Also update the series page" (on:
// after the issue publishes, the series page publishes too, at the issue's visibility or more); once a comic is live,
// "Start issue N" (kids: "Make book N"). Free; ink only. A series itself has its own page (SeriesStudio), never this row.

import React from 'react';
import type { ComicDoc } from '../../../shared/comic/doc';
import { isSetDoc, seriesOf } from '../../../shared/comic/release/set';
import { OVERLINE } from '../../chat/studioDesign';
import { StartIssueButton, type IssueFace } from './StartIssue';

export interface SeriesShareRowProps {
  doc: ComicDoc;
  /** The comic is published (the Start issue button shows). */
  live: boolean;
  kids?: boolean;
  faces?: IssueFace[];
  alsoUpdate: boolean;
  onAlsoUpdate(on: boolean): void;
  /** What happened to the series page after the last publish ("The series page is updated." or why not). */
  note?: string | null;
  disabled?: boolean;
}

export const SeriesShareRow: React.FC<SeriesShareRowProps> = ({ doc, live, kids, faces, alsoUpdate, onAlsoUpdate, note, disabled }) => {
  const id = React.useId();
  if (isSetDoc(doc) || doc.handmade) return null;
  const pointer = seriesOf(doc);
  if (!pointer && !live) return null;
  return (
    <section aria-label="Series" className="min-w-0 space-y-2" data-part="series-share">
      <div className={OVERLINE}>Series</div>
      {pointer && (
        <label htmlFor={id} className="flex min-h-[44px] items-center gap-3 text-[13px] text-[var(--ds-ink)]">
          <input id={id} type="checkbox" className="h-4 w-4 shrink-0 accent-[var(--ds-ink)]" checked={alsoUpdate} disabled={disabled} onChange={(e) => onAlsoUpdate(e.target.checked)} />
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {kids ? 'Book' : 'Issue'} {pointer.n} of {pointer.title} · Also update the series page
          </span>
        </label>
      )}
      {note && (
        <p className="m-0 text-[12px] text-[var(--ds-muted)]" role="status">
          {note}
        </p>
      )}
      {live && <StartIssueButton projectId={doc.id} n={pointer ? undefined : 2} seriesTitle={pointer?.title} kids={kids} faces={faces} variant="outline" size="sm" disabled={disabled} />}
    </section>
  );
};

export default SeriesShareRow;
