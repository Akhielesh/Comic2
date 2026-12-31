// The looks drawn for this comic, to choose from ("Page 1 in 4 looks"; docs/features/comic-studio-v4.md § Choosing a
// look). The pictures stay open to compare until the next message or until drawing starts (settle.ts). A tap opens one
// large (LookViewer, its own chunk) with the others beside it and "Use this look": looking chooses nothing. A choice
// posts nothing in the chat: the card marks it and says so in one line, with Undo. The picture of a page becomes that
// page, so it is not paid again. One line of help before the choice; what a choice leads to is said after it.
//
// A picture over the comic's rating stays behind the content check's veil: it is never opened large, and only its own
// small "Use this look" chooses it. One that is withheld or did not come out has nothing to open and nothing to choose.
//
// With other pages drawn the choice is asked about once (style/SwitchLook.tsx). Looks that did not come out are tried
// again together, as what they were (a page's looks as that page), at the price on the button. Pictures load as ≤ 480w
// copies (perf F2); the large copy is asked for when it is opened.

import React, { Suspense, useRef, useState } from 'react';
import { Check, Palette, RotateCcw } from 'lucide-react';
import { findPage, type Card, type StyleOption } from '../../../../shared/comic/doc';
import { styleSamplesOn } from '../../../../shared/comic/capabilities';
import { chosenLookId, lookRetries, looksWaiting, newestLooks } from '../../../../shared/comic/keptLook';
import { otherPageLooksOf } from '../../../../shared/comic/pageLooks';
import { canServeToOwner, effectiveRating } from '../../../../shared/comic/safety';
import { samplesLed } from '../../../../shared/comic/style/sampleSet';
import { cn } from '../../../../lib/utils';
import { FOCUS_RING, INK, MUTED, RADIUS_CONTROL, WRAP_TEXT } from '../../../chat/studioDesign';
import type { ComicStudioController } from '../../useStudio';
import { ImageFrame, VIEW_MAX_W, frameSources } from '../../board/ImageFrame';
import { quoteStyleOptions } from '../../board/boardModel';
import { afterPickWords, lookPictureOf, pickLookWords, undoesPick } from '../../style/lookPick';
import { SwitchLook } from '../../style/SwitchLook';
import { useStudioPrices } from '../../usage/useStudioPrices';
import { useCostFormat } from '../cost';
import { CardShell, GhostButton, plural } from '../ui';
import { RenderThumb, tileModel, tileSources, unsignableOf } from './renderTile';
import { useAction, useStudioSequenceGuard } from './useAction';

const loadViewer = () => import('./LookViewer');
const LookViewer = React.lazy(loadViewer);
/** Fetched as soon as a picture is about to be opened, so the tap shows it at once. */
const warmViewer = () => void loadViewer().catch(() => undefined);

type StyleChoiceData = Extract<Card, { type: 'style_choice' }>;

/** Small samples drawn when nobody said how many. */
const SAMPLE_COUNT = 3;

const isBusy = (o: StyleOption) => o.render.status === 'queued' || o.render.status === 'rendering';

/** Four of a page: two by two, four in a row where there is room. Two or three always sit side by side. */
const GRID: Record<number, string> = { 1: 'grid-cols-2', 2: 'grid-cols-2', 3: 'grid-cols-3', 4: 'grid-cols-2 [@container(min-width:30rem)]:grid-cols-4' };
const WIDE_GRID = 'grid-cols-2 [@container(min-width:24rem)]:grid-cols-3';

export const StyleChoiceCard: React.FC<{ card: StyleChoiceData; studio: ComicStudioController }> = ({ studio }) => {
  const doc = studio.doc;
  const guard = useStudioSequenceGuard(studio);
  const { run, isPending } = useAction(studio.act, { guard });
  const cost = useCostFormat(studio);
  const prices = useStudioPrices(studio);
  // The look open large, by its id: one that gets ready meanwhile never takes its place.
  const [open, setOpen] = useState<string | null>(null);
  const [asking, setAsking] = useState<StyleOption | null>(null);
  const question = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  if (!doc) return null;

  const looks = newestLooks(doc);
  const page = looks[0]?.pageId ? findPage(doc, looks[0].pageId) : undefined;
  const kind = page ? 'page' : 'style_option';
  // While the person's drawings lead, no drawn look is the look; using one is the person asking to replace that
  // (style-from-drawings.md): the drawings stay in Style.
  const led = samplesLed(doc, styleSamplesOn(studio.caps));
  const chosenId = led ? null : chosenLookId(doc);
  const chosen = looks.find((o) => o.id === chosenId);
  const waiting = looksWaiting(doc);
  const drawing = looks.filter(isBusy).length;
  const { rating } = effectiveRating(doc, studio.caps?.ratingCeiling);
  const shown = looks.filter((o) => lookPictureOf(o, rating) === 'open');
  const openAt = shown.findIndex((o) => o.id === open);
  const failed = looks.filter((o) => o.render.status === 'failed');
  const picking = looks.some((o) => isPending(`pick:${o.id}`));
  const isUnsignable = unsignableOf(studio);
  const { typicalSec } = tileModel(doc, kind);
  const aspect = page ? doc.format.pageAspect.replace(':', ' / ') : '4 / 5';

  const switchFrom = led ? { switchFrom: 'samples' as const } : {};
  const pick = async (option: StyleOption) => {
    setAsking(null);
    await run(`pick:${option.id}`, { type: 'pick_style', optionId: option.id, ...switchFrom });
    setOpen(null);
  };
  const use = (option: StyleOption) => {
    if (!pickLookWords(doc, option)) return void pick(option);
    setOpen(null);
    return setAsking(option);
  };

  const retries = lookRetries(failed).map((r) => ({ ...r.action, quotedUsd: quoteStyleOptions(doc, r.count, studio.byok, true, prices, r.kind) }));
  const retryUsd = retries.reduce((sum, r) => sum + r.quotedUsd, 0);
  // A page's other looks open the approval, where they are named (a quote of 0 always asks); small samples are drawn at
  // the price on the button.
  const others = page ? otherPageLooksOf(doc, page.id) : null;
  const moreCount = others ? others.presetIds.length : page ? 0 : SAMPLE_COUNT;
  const moreUsd = others ? quoteStyleOptions(doc, moreCount, studio.byok, true, prices, 'page') : quoteStyleOptions(doc, SAMPLE_COUNT, studio.byok, false, prices);

  const young = studio.caps?.youngCreator === true;
  const title = looks.length ? `${page ? `Page ${page.n} in ` : ''}${plural(looks.length, 'look')}` : 'Looks';
  const hint = page ? `Tap a picture to see it large. The one you use becomes page ${page.n}, so it isn't ${young ? 'drawn' : 'paid'} again.` : 'Tap a picture to see it large. These are quick samples, so your pages may differ a little.';
  const after = chosen ? afterPickWords(doc, chosen, young) : '';

  return (
    <CardShell title={title} icon={<Palette className="h-4 w-4" />} right={drawing ? `Drawing ${drawing} of ${looks.length}` : undefined} aria-label={title}>
      {looks.length === 0 ? (
        <p className={cn('m-0 text-[13px]', MUTED)}>These looks are gone. Ask to see page 1 in 4 looks for new ones.</p>
      ) : (
        <>
          {waiting && shown.length > 0 && <p className={cn('m-0 mb-3 text-[13px] leading-snug', MUTED, WRAP_TEXT)}>{hint}</p>}
          <div className="[container-type:inline-size]">
            <ul ref={list} className={cn('m-0 grid list-none gap-2.5 p-0', GRID[looks.length] ?? WIDE_GRID)}>
              {looks.map((o) => {
                const selected = o.id === chosenId;
                const src = tileSources(studio.urlFor, o.render.asset, '(max-width: 640px) 46vw, 220px', isUnsignable);
                const thumb = (
                  <RenderThumb
                    render={o.render}
                    label={o.name}
                    aspect={aspect}
                    url={src.url}
                    srcSet={src.srcSet}
                    sizes={src.sizes}
                    heavy={src.heavy}
                    unavailable={src.unavailable}
                    typicalSec={typicalSec}
                    selected={selected}
                    compact
                    badge={
                      selected ? (
                        <span className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-[var(--ds-ink)] text-[var(--ds-canvas)]" aria-hidden>
                          <Check className="h-3.5 w-3.5" />
                        </span>
                      ) : undefined
                    }
                  />
                );
                return (
                  <li key={o.id} className="min-w-0">
                    {shown.includes(o) ? (
                      <button
                        type="button"
                        data-look-picture={o.id}
                        onClick={() => setOpen(o.id)}
                        onPointerEnter={warmViewer}
                        onFocus={warmViewer}
                        aria-busy={isPending(`pick:${o.id}`) || undefined}
                        aria-label={selected ? `${o.name}, the look your book uses. See it large` : `See ${o.name} large`}
                        className={cn('block w-full min-w-0 text-start', RADIUS_CONTROL, FOCUS_RING)}
                      >
                        {thumb}
                      </button>
                    ) : lookPictureOf(o, rating) === 'veiled' && canServeToOwner(o.render.asset) ? (
                      <>
                        <ImageFrame url={src.url} aspect={aspect} alt={o.name} render={o.render} safety={{ rating }} />
                        <p className={cn('m-0 mt-1 truncate text-[11px] font-medium', INK)} title={o.name}>
                          {o.name}
                        </p>
                        {selected ? (
                          <p className={cn('m-0 mt-1.5 inline-flex min-w-0 items-center gap-1 text-[12.5px] font-medium', INK)}>
                            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden /> Your look
                          </p>
                        ) : (
                          <GhostButton
                            size="sm"
                            data-look-picture={o.id}
                            className="tap-target mt-1.5 !h-auto min-h-8 max-w-full py-1 text-center coarse:min-h-11"
                            busy={isPending(`pick:${o.id}`)}
                            disabled={picking}
                            aria-label={`Use the ${o.name} look`}
                            onClick={() => use(o)}
                          >
                            Use this look
                          </GhostButton>
                        )}
                      </>
                    ) : (
                      thumb
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
          {/* Said politely when it changes: the choice posts nothing in the chat. */}
          <div role="status" className="empty:hidden">
            {chosen && (
              <p className={cn('m-0 mt-3 text-[13px] leading-snug', INK, WRAP_TEXT)}>
                Your book now uses <strong className="font-semibold">{chosen.name}</strong>
                {undoesPick(studio, chosen.name) && (
                  <>
                    {' · '}
                    <button type="button" onClick={(e) => studio.undo(e.currentTarget)} className={cn('tap-target font-medium underline underline-offset-2', FOCUS_RING)}>
                      Undo
                    </button>
                  </>
                )}
                {after && <span className={cn('mt-0.5 block', MUTED)}>{after}</span>}
              </p>
            )}
          </div>
        </>
      )}
      {asking && (
        <div ref={question} className="mt-3">
          <SwitchLook
            doc={doc}
            to={asking}
            words={pickLookWords(doc, asking)}
            onKeep={() => setAsking(null)}
            onSwitch={() => void pick(asking)}
            returnFocus={() => list.current?.querySelector<HTMLElement>(`[data-look-picture="${asking.id}"]`)}
          />
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2 empty:hidden">
        {retries.length > 0 && (
          <GhostButton
            size="sm"
            className="tap-target !h-auto min-h-8 max-w-full flex-wrap py-1 text-center coarse:min-h-11"
            busy={isPending('retry-all')}
            disabled={drawing > 0}
            title={drawing > 0 ? 'Waiting for the looks that are drawing now' : undefined}
            onClick={() => void run('retry-all', ...retries)}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden /> {failed.length === 1 ? `Try ${failed[0].name} again` : `Try ${failed.length} looks again`}
            <span className="text-[var(--ds-muted)]">{cost.approx(retryUsd)}</span>
          </GhostButton>
        )}
        {moreCount > 0 && !drawing && (
          <GhostButton
            size="sm"
            className="tap-target !h-auto min-h-8 max-w-full flex-wrap py-1 text-center coarse:min-h-11"
            busy={isPending('more')}
            disabled={picking}
            onClick={() => void run('more', others ? { ...others, quotedUsd: 0 } : { type: 'render_style_options', quotedUsd: moreUsd })}
          >
            See {moreCount} other looks <span className="text-[var(--ds-muted)]">{cost.approx(moreUsd)}</span>
          </GhostButton>
        )}
      </div>
      {openAt >= 0 && (
        <Suspense fallback={null}>
          <LookViewer
            label={title}
            looks={shown.map((option) => ({
              option,
              src: frameSources(studio.urlFor, option.render.asset, { maxW: VIEW_MAX_W, sizes: '100vw' }).url,
              thumb: tileSources(studio.urlFor, option.render.asset, undefined, isUnsignable).url
            }))}
            index={openAt}
            onIndex={(i) => setOpen(shown[i]?.id ?? null)}
            onClose={() => setOpen(null)}
            chosenId={chosenId}
            busy={picking}
            onUse={use}
            // The question it may leave behind takes the focus; else the picture that was opened gets it back.
            returnFocus={() => question.current?.querySelector('button')}
          />
        </Suspense>
      )}
    </CardShell>
  );
};
