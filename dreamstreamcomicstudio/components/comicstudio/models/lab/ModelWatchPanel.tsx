// Admin → Model Lab · New and retiring models. What OpenRouter lists that we have no entry for, and which of ours has a
// shutdown date, each with what is known and what a person still has to check. It only reports: no button here turns a
// model or a price on. One request on open and one per Refresh (the server answers from the six-hour list it already
// keeps), never a timer.

import React, { useEffect, useState } from 'react';
import type { ModelWatch, WatchedImageModel } from '../../../../shared/comic/modelCatalog';
import { dayWords } from '../../../../shared/imageModelLifecycle';
import { RADIUS_PILL, TONE_CHIP } from '../../../chat/studioDesign';
import { cx } from '../../conversation/ui';
import { fetchModelWatch } from './labApi';
import { LAB_PANEL, WRAP } from './labStyles';

const STATUS: Record<WatchedImageModel['status'], { word: string; tone: string }> = {
  new: { word: 'New', tone: TONE_CHIP.info },
  retiring: { word: 'Retiring', tone: TONE_CHIP.warning }
};

const Row: React.FC<{ model: WatchedImageModel }> = ({ model }) => (
  <li className="min-w-0 border-t border-[var(--ds-hairline-soft)] py-2 first:border-t-0" data-watch={model.status} data-model={model.id}>
    <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
      <span className={cx('min-w-0 text-[13px] font-semibold text-[var(--ds-ink)]', WRAP)}>{model.name}</span>
      <span className={cx(RADIUS_PILL, 'shrink-0 border px-1.5 py-px text-[10.5px] font-semibold leading-4', STATUS[model.status].tone)}>{STATUS[model.status].word}</span>
      {model.listedOn && <span className="text-[12px] tabular-nums text-[var(--ds-muted)]">since {dayWords(model.listedOn)}</span>}
    </p>
    {model.known.length > 0 && <p className={cx('mt-0.5 text-[12.5px] leading-snug text-[var(--ds-ink)]', WRAP)}>{model.known.map((k) => k.replace(/\.$/, '')).join(' · ')}</p>}
    <p className={cx('mt-0.5 text-[12px] leading-snug text-[var(--ds-muted)]', WRAP)}>To check: {model.check.join(' · ')}</p>
  </li>
);

/** `version` changes on Refresh. */
export const ModelWatchPanel: React.FC<{ version: number }> = ({ version }) => {
  const [watch, setWatch] = useState<ModelWatch | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchModelWatch({ signal: ctrl.signal })
      .then((w) => {
        if (ctrl.signal.aborted) return;
        setWatch(w);
        setFailed(false);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setFailed(true);
      });
    return () => ctrl.abort();
  }, [version]);

  const listNote = !watch
    ? ''
    : !watch.read
      ? 'OpenRouter’s list could not be read, so new models may be missing.'
      : `OpenRouter’s list read ${watch.fetchedAt ? dayWords(watch.fetchedAt.slice(0, 10)) : 'earlier'}${watch.stale ? ', and it could not be refreshed' : ''}.`;

  return (
    <section aria-labelledby="model-watch-title" className={cx(LAB_PANEL, 'min-w-0 p-3')} data-model-watch="">
      <h3 id="model-watch-title" className="text-[14.5px] font-semibold tracking-tight text-[var(--ds-ink)]">
        New and retiring image models
      </h3>
      <p className={cx('mt-0.5 text-[12px] text-[var(--ds-muted)]', WRAP)}>Nothing here is switched on by itself. A model joins the app when its facts are added to the code.</p>
      <p aria-live="polite" className="mt-1 text-[12.5px] text-[var(--ds-muted)] empty:hidden">
        {failed ? 'The list could not be loaded. Refresh to try again.' : !watch ? 'Checking…' : ''}
      </p>
      {watch && (
        <>
          {watch.models.length > 0 ? (
            <ul className="mt-1 min-w-0" aria-label="New and retiring image models">
              {watch.models.map((m) => (
                <Row key={m.id} model={m} />
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-[12.5px] text-[var(--ds-muted)]">Nothing new and nothing retiring.</p>
          )}
          {watch.alsoListed.length > 0 && (
            <details className="mt-1 min-w-0">
              <summary className="flex min-h-11 cursor-pointer items-center text-[12.5px] font-medium text-[var(--ds-ink)]">
                {watch.alsoListed.length} older {watch.alsoListed.length === 1 ? 'model' : 'models'} we don’t offer
              </summary>
              <p className={cx('text-[12px] leading-snug text-[var(--ds-muted)]', WRAP)}>{watch.alsoListed.join(' · ')}</p>
            </details>
          )}
          <p className={cx('mt-1 text-[11.5px] text-[var(--ds-muted)]', WRAP)}>
            {listNote} Shutdown dates read from Google’s and OpenAI’s pages {dayWords(watch.datesCheckedOn)}.
          </p>
        </>
      )}
    </section>
  );
};

export default ModelWatchPanel;
