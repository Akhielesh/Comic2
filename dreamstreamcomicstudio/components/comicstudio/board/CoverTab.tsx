// Cover: the cover as large as the window allows, and beside it the words on it, what it shows, how the title is set and
// every version of it. The pages grid keeps its small cover card; this is where the cover is worked on.
//
// Words, title looks and choosing a version are free and undoable. Drawing keeps its own priced button (CoverDesigner),
// and gives way to the approval above while that approval already covers the cover.

import React, { Suspense, lazy } from 'react';
import { BOOK_NAME_MAX, bookName, type ComicDoc } from '../../../shared/comic/doc';
import { bookHasCover } from '../../../shared/comic/book';
import { quoteRenderPages } from '../../../shared/comic/plan';
import { effectiveRating } from '../../../shared/comic/safety';
import { ART_PLACEHOLDER } from '../../chat/studioDesign';
import { CoverTitleLayer } from '../lettering/CoverTitleLayer';
import type { StudioController } from '../types';
import { redrawPrice, versionCount } from '../timeline/bookModel';
import { VersionStack } from '../timeline/VersionStack';
import { useStudioPrices } from '../usage/useStudioPrices';
import { aspectNumber } from './balloonGeometry';
import { BoardHead, BoardPage, Fact, FactList, artTint } from './boardLayout';
import { estimateOne, hasImage, isBusy, jobModel, openPageRenderGate, renderModelNickname, sheetVisualStatus, studioByok } from './boardModel';
import { COVER_CARD_ID } from './cardIds';
import { useCostFormat } from './costFormat';
import { ImageFrame, VIEW_MAX_W, frameSources } from './ImageFrame';
import { coverHold } from './bookHold';
import { GhostButton, InlineField, RenderOverlay, StatusChip, cx, useClickGuard, useElementSize } from './ui';

const CoverDesigner = lazy(() => import('../publish/CoverDesigner'));

/** There is a cover to work on once the book has pages, or a cover was drawn first. */
export const coverTabVisible = (doc: ComicDoc): boolean => doc.pages.length > 0 || hasImage(doc.cover.render);

/** An open approval that already draws (and prices) the cover. */
const coverWaits = (doc: ComicDoc): boolean => {
  const gate = openPageRenderGate(doc);
  if (gate?.action.type !== 'render_pages') return false;
  const { pageIds, force, includeCover } = gate.action;
  return quoteRenderPages(doc, { pageIds, force, includeCover, byok: false, tier: doc.settings.quality, modelOverride: doc.settings.imageModelOverride }).cover;
};

export const CoverTab: React.FC<{ studio: StudioController }> = ({ studio }) => (studio.doc ? <Cover studio={studio} doc={studio.doc} /> : null);

const MONTH_YEAR = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' });

const Cover: React.FC<{ studio: StudioController; doc: ComicDoc }> = ({ studio, doc }) => {
  const cost = useCostFormat(studio.caps);
  const prices = useStudioPrices(studio);
  const byok = studioByok(studio, doc);
  const rating = effectiveRating(doc, studio.caps?.ratingCeiling).rating;
  const { fire } = useClickGuard();
  const { render } = doc.cover;
  const asset = render.asset;
  const drawn = hasImage(render);
  const busy = isBusy(render);
  // One thing for sale at a time (docs/features/direct.md): the cover's own designer says what comes first.
  const held = !!coverHold(doc, { planning: !!studio.writingPages });
  const status = render.status === 'none' ? 'planned' : sheetVisualStatus(render);
  const aspect = asset?.w && asset?.h ? asset.w / asset.h : aspectNumber(doc.format.pageAspect);
  const src = frameSources(studio.urlFor, asset, { maxW: VIEW_MAX_W });
  const price = estimateOne(doc, 'cover', byok, 1, prices).usd;
  const saferUsd = redrawPrice(doc, 'cover', byok, prices);
  const draw = (safe = false) => fire('cover', () => studio.act({ type: 'render_cover', ...(safe ? { safe: true } : {}), quotedUsd: safe ? saferUsd : price }));
  const title = doc.cover.title || doc.brief.title;
  const set = (patch: Partial<Pick<ComicDoc['cover'], 'title' | 'tagline' | 'direction'>>) => void studio.patch([{ op: 'cover', patch }]);
  // The line for a name and a date (free: lettered over the picture, never painted into it). Empty takes it off.
  const setByline = (v: string) => void studio.patch([{ op: 'cover', patch: { byline: bookName(v) ?? null } as never }]);
  const versions = versionCount(doc, { kind: 'cover' });
  const [grid, { width }] = useElementSize<HTMLDivElement>();

  return (
    <BoardPage id={COVER_CARD_ID} label="Cover">
      <div
        ref={grid}
        className="board-cover-grid grid min-w-0 items-start gap-x-8 gap-y-6"
        // The cover is never taller than the pane: its column is only as wide as that height needs.
        style={{ ['--cover-w' as string]: `calc((100dvh - 11rem) * ${aspect.toFixed(4)})` }}
      >
        <div className="mx-auto w-full min-w-0 max-w-[var(--cover-w)]" style={artTint(doc.style.palette, 'cover')}>
          <ImageFrame
            url={src.url}
            heavy={src.heavy}
            aspect={aspect}
            alt={`Cover of ${title}`}
            render={render}
            tone="paper"
            onArt={<CoverTitleLayer doc={doc} aspect={aspect} />}
            safety={{
              rating,
              onRedrawSafer: held ? undefined : () => draw(true),
              redrawPrice: cost.quote(saferUsd),
              onCheckAgain: () => void studio.act({ type: 'safety_recheck', target: { kind: 'cover' } }),
              onChangeRating: () => studio.setTab('story')
            }}
            placeholder={
              <div className={cx('flex h-full flex-col items-center justify-center gap-3 p-6 text-center', ART_PLACEHOLDER)}>
                <p data-user-content className="line-clamp-4 text-[24px] font-semibold leading-tight tracking-tight text-[var(--ds-ink)] [overflow-wrap:anywhere]">
                  {title}
                </p>
                {doc.cover.tagline && (
                  <p data-user-content className="line-clamp-3 text-[13.5px] leading-snug text-[var(--ds-ink)]">
                    {doc.cover.tagline}
                  </p>
                )}
              </div>
            }
            overlay={
              <RenderOverlay
                status={status}
                since={render.updatedAt}
                render={render}
                label="Cover"
                model={renderModelNickname(doc, busy ? undefined : render, 'cover')}
                typicalSec={jobModel(doc, 'cover').latencySec}
                error={render.error}
                onRetry={held ? undefined : () => draw()}
                overImage={drawn && !!src.url}
                compact
              />
            }
          />
        </div>

        <div className="min-w-0 space-y-6">
          {!bookHasCover(doc) && (
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-[var(--ds-hairline)] px-3 py-2">
              <p className="m-0 min-w-0 flex-1 text-[12.5px] leading-snug text-[var(--ds-ink)]">Your book has no cover. {drawn ? 'This one is kept, and left out of the book.' : 'It starts with page 1.'}</p>
              <GhostButton size="sm" onClick={() => void studio.patch([{ op: 'book', patch: { cover: null } }], { label: 'Put the cover back' })}>
                Put the cover back
              </GhostButton>
            </div>
          )}
          <section aria-label="Words on the cover" className="min-w-0 space-y-2">
            <BoardHead title="Cover">{status !== 'planned' && status !== 'ready' && <StatusChip status={status} />}</BoardHead>
            <FactList>
              <Fact label="Title">
                <InlineField
                  label="Title on the cover"
                  multiline
                  rows={1}
                  submitOnEnter
                  value={doc.cover.title || ''}
                  placeholder={doc.brief.title}
                  maxLength={200}
                  onCommit={(v) => set({ title: v })}
                  inputClassName="text-[15px] font-semibold"
                />
              </Fact>
              <Fact label="Tagline">
                <InlineField label="Tagline" multiline rows={1} submitOnEnter value={doc.cover.tagline || ''} placeholder="A short line under the title" maxLength={200} onCommit={(v) => set({ tagline: v })} />
              </Fact>
              {!doc.handmade && (
                <Fact label="Name and date">
                  <InlineField
                    label="Name and date on the cover"
                    value={doc.cover.byline || ''}
                    placeholder={`${doc.book?.author || 'Your name'} · ${MONTH_YEAR.format(new Date())}`}
                    maxLength={BOOK_NAME_MAX}
                    onCommit={setByline}
                  />
                </Fact>
              )}
              <Fact label="It shows">
                <InlineField
                  label="Cover direction"
                  multiline
                  rows={1}
                  value={doc.cover.direction || ''}
                  placeholder="The story’s key moment, with the leads"
                  onCommit={(v) => set({ direction: v })}
                />
              </Fact>
            </FactList>
            {drawn && doc.cover.lettering !== 'overlay' && !doc.handmade && (
              <p className="text-[12.5px] leading-snug text-[var(--ds-muted)]">The title and tagline are painted into this cover, so new words show the next time it is drawn.</p>
            )}
          </section>
          {versions > 1 && (
            <section aria-label="Versions" className="min-w-0 space-y-2">
              <BoardHead title="Versions" note={String(versions)} />
              <VersionStack studio={studio} target={{ kind: 'cover' }} compact wall />
            </section>
          )}
        </div>
        {/* Beside the words when there is room for a third column, under the cover and the words when there is not. */}
        <div className="board-cover-design min-w-0">
          <Suspense fallback={<div className="h-40" aria-hidden />}>
            <CoverDesigner studio={studio} doc={doc} waiting={coverWaits(doc)} noCoverSaid columns={width >= 900 && width < 1272 ? 8 : 4} />
          </Suspense>
        </div>
      </div>
    </BoardPage>
  );
};
