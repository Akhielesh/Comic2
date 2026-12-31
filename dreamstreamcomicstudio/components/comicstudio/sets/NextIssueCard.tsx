// The Director's series card (card 'next_issue'; PUB-2): what start_next_issue / add_to_series offered, as one free
// button. "Start issue 2" (kids: "Make book 2") starts the next issue and opens it; "Make it a series" makes this comic
// issue 1 of a series and opens its series page. The Director never does either itself: the person taps. Ink only.

import React, { useState } from 'react';
import { Library } from 'lucide-react';
import type { Card, Msg } from '../../../shared/comic/doc';
import { nextIssueCardLabel, seriesOf } from '../../../shared/comic/release/set';
import { cn } from '../../../lib/utils';
import { RADIUS_PANEL, TONE_TEXT } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import type { StudioController } from '../types';
import { requestOpenComic } from './openComic';
import { makeSeries, seriesErrorWords, type startNextIssue } from './seriesApi';
import { StartIssueButton } from './StartIssue';

type NextIssueData = Extract<Card, { type: 'next_issue' }>;

export const NextIssueCard: React.FC<{
  card: NextIssueData;
  message?: Msg;
  studio: StudioController;
  /** Tests and the Gallery: the two requests the card can make (nothing is sent when given). */
  api?: { makeSeries?: typeof makeSeries; startIssue?: typeof startNextIssue; open?: (id: string) => boolean };
}> = ({ card, studio, api }) => {
  const doc = studio.doc;
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'busy' } | { kind: 'error'; words: string }>({ kind: 'idle' });
  if (!doc) return null;
  const pointer = seriesOf(doc);
  const faces = doc.cast.filter((c) => c.tier !== 'extra').slice(0, 4).map((c) => ({ name: c.name, url: c.sheet?.status === 'ready' || c.sheet?.status === 'stale' ? studio.urlFor(c.sheet.asset, { width: 480 }) : undefined }));
  const series = async () => {
    setState({ kind: 'busy' });
    try {
      const { setId } = await (api?.makeSeries ?? makeSeries)(doc.id);
      setState({ kind: 'idle' });
      (api?.open ?? requestOpenComic)(setId);
    } catch (err) {
      setState({ kind: 'error', words: seriesErrorWords(err, 'The series couldn’t be made. Try again.') });
    }
  };
  return (
    <div className={cn('w-full max-w-md border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-3', RADIUS_PANEL)} data-card="next_issue">
      <p className="m-0 text-[13px] text-[var(--ds-ink)]">
        {card.mode === 'series'
          ? 'Make this the first issue of a series: it gets its own series page, and readers see “Next issue”.'
          : `${pointer ? `The next issue of ${pointer.title}` : card.kids ? 'Book 2' : 'Issue 2'} keeps the cast, look, lettering and page design. Free.`}
      </p>
      <div className="mt-2">
        {card.mode === 'series' ? (
          pointer ? (
            <p className="m-0 text-[13px] text-[var(--ds-muted)]">It’s issue {pointer.n} of {pointer.title}.</p>
          ) : (
            <Button type="button" variant="outline" size="sm" loading={state.kind === 'busy'} disabled={state.kind === 'busy'} onClick={() => void series()}>
              <Library className="h-4 w-4" aria-hidden /> {nextIssueCardLabel(card)}
            </Button>
          )
        ) : (
          <StartIssueButton projectId={doc.id} n={pointer ? undefined : card.n ?? 2} seriesTitle={pointer?.title ?? card.seriesTitle} kids={!!card.kids} faces={faces} size="sm" api={api?.startIssue} open={api?.open} />
        )}
      </div>
      {state.kind === 'error' && (
        <p role="alert" className={cn('m-0 mt-2 text-[13px]', TONE_TEXT.danger)}>
          {state.words}
        </p>
      )}
    </div>
  );
};

export default NextIssueCard;
