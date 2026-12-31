// Style: what the comic looks like. Three places, one at a time:
//
//   • Your look: the comic's own cover and pages in its look, and everything that sets it, edited in place
//     (style/LookView.tsx), with the person's own drawings or reference pictures under it;
//   • Choose a look: the looks (style/LookGallery.tsx), the ones drawn from this story above them, and one priced tap to
//     see more: page 1 itself in four looks once it is written (its approval names them), small samples before that;
//   • Lettering: the comic's balloon and caption look, on one of its own pages (style/LetteringView.tsx; free, undoable).
//
// A picture drawn for this comic opens large on a tap, in the chat's own viewer (LookViewer), and "Use this look" there
// chooses it; a small sample of a look is chosen by the tap, with Undo. A picture behind the content check's veil is never
// opened large, so it keeps a small "Use this look" of its own; one that failed has a calm, priced Try again instead.
// Picking a look with pages already drawn asks once and says what changes (style/SwitchLook.tsx); nothing here redraws a
// page. Drawn looks keep ≤ 480 px copies and their versions; prices print through formatCostForUser (governed users never
// see dollars).

import React, { Suspense, useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import type { ComicDoc, StyleOption } from '../../../shared/comic/doc';
import { chosenLookId, lookRetries } from '../../../shared/comic/keptLook';
import type { StylePreset } from '../../../shared/comic/stylePresets';
import { capFor } from '../../../shared/comic/refs';
import { effectiveRating, type ContentRating } from '../../../shared/comic/safety';
import { IN_ART_LETTERING_NOTE } from '../../../shared/comic/pro/types';
import type { StudioController } from '../types';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../ds/Tabs';
import { HAIRLINE, INK, MUTED, OVERLINE, RADIUS_CONTROL, RADIUS_PANEL, SECTION_TITLE, Z } from '../../chat/studioDesign';
import { RefStrip } from '../refs/RefStrip';
import { RefsDrawer } from '../refs/RefsDrawer';
import { styleSamplesOn } from '../../../shared/comic/capabilities';
import { STYLE_OWNER } from '../style/drawingsModel';
import { lookPictureOf, pageLooksOffer, pickLookWords } from '../style/lookPick';
import { LetteringView } from '../style/LetteringView';
import { LookGallery, LookStarters } from '../style/LookGallery';
import { LookView } from '../style/LookView';
import { onLooksAsked, takeLooksAsked } from '../style/openLooks';
import { SwitchLook, switchWords } from '../style/SwitchLook';
import { YourDrawingsTile } from '../style/YourDrawingsTile';
import { useStyleSwitch } from '../style/useStyleSwitch';
import { ImageFrame, VIEW_MAX_W, VersionsButton, frameSources } from './ImageFrame';
import { isBusy, jobModel, quoteStyleOptions, sheetVisualStatus, studioByok } from './boardModel';
import { useCostFormat, type CostFormat } from './costFormat';
import { useStudioPrices } from '../usage/useStudioPrices';
import { PageDesignRow } from './PageDesignEntry';
import { RenderOverlay, useClickGuard } from './ui';

export const STYLE_DIRECTIONS = 3;
const SAMPLE_ASPECT = '4 / 5';

const loadViewer = () => import('../conversation/cards/LookViewer');
const LookViewer = React.lazy(loadViewer);
/** Fetched as soon as a picture is about to be opened, so the tap shows it at once. */
const warmViewer = () => void loadViewer().catch(() => undefined);

const OptionCard: React.FC<{
  studio: StudioController;
  doc: ComicDoc;
  option: StyleOption;
  chosen: boolean;
  byok: boolean;
  cost: CostFormat;
  rating: ContentRating;
  /** A choice of this look on its way to the server. */
  using: boolean;
  /** Shows its picture large (looking chooses nothing). */
  onOpen(option: StyleOption): void;
  /** Uses this look (asked first when pages are drawn): only where its picture cannot be opened. */
  onUse(option: StyleOption): void;
}> = ({ studio, doc, option, chosen, byok, cost, rating, using, onOpen, onUse }) => {
  const { fire } = useClickGuard(3000);
  const prices = useStudioPrices(studio);
  const status = sheetVisualStatus(option.render);
  const src = frameSources(studio.urlFor, option.render.asset, { sizes: '(max-width: 640px) 45vw, 220px' });
  const picture = lookPictureOf(option, rating);
  // A look of a page is that page: its shape, and its price when it is tried again. A small sample is a quick picture.
  const kind = option.pageId ? 'page' : 'style_option';
  const aspect = option.pageId ? doc.format.pageAspect.replace(':', ' / ') : SAMPLE_ASPECT;
  // One look drawn again from its own words (no writer call): the price its button shows is the quote.
  const retryUsd = quoteStyleOptions(doc, 1, byok, true, prices, kind);
  const again = lookRetries([option])[0];
  const retry = again ? () => fire('retry', () => studio.act({ ...again.action, quotedUsd: retryUsd })) : undefined;
  const safety = { rating, onCheckAgain: () => void studio.act({ type: 'safety_recheck', target: { kind: 'style_option', id: option.id } }) };
  // A veiled picture (over the comic's rating, or withheld) carries its own buttons (Show, Check again): it is never a
  // button itself, and it is used from the small button under its name. So is one whose file has no link to show it by.
  const opens = picture === 'open' && !!src.url;
  const overlay = (
    <RenderOverlay
      status={status}
      since={option.render.updatedAt}
      render={option.render}
      label={option.name}
      model={jobModel(doc, kind).nickname}
      error={option.render.error}
      onRetry={retry}
      retryLabel={`Try again · ${cost.quote(retryUsd)}`}
      compact
    />
  );
  return (
    <div data-testid="style-option" data-status={status} data-look-option={option.id} onPointerEnter={opens ? warmViewer : undefined} onFocus={opens ? warmViewer : undefined} className={cn('h-full min-w-0 overflow-hidden bg-[var(--ds-surface)] [container-type:inline-size]', RADIUS_PANEL, HAIRLINE, chosen && 'border-[var(--ds-ink)] ring-1 ring-[var(--ds-ink)]')}>
      <div className="flex h-full min-w-0 flex-col gap-3 p-3 [@container(min-width:22rem)]:flex-row [@container(min-width:22rem)]:gap-4">
        <div className="w-full min-w-0 shrink-0 [@container(min-width:22rem)]:w-[46%] [@container(min-width:22rem)]:max-w-[15rem]">
          <ImageFrame
            url={src.url}
            srcSet={src.srcSet}
            sizes={src.sizes}
            heavy={src.heavy}
            aspect={aspect}
            alt={option.name}
            render={option.render}
            tone={picture === 'none' ? undefined : 'paper'}
            safety={safety}
            onClick={opens ? () => onOpen(option) : undefined}
            clickLabel={chosen ? `${option.name}, the look your book uses. See it large` : `See ${option.name} large`}
            placeholder={<div className={cn('grid h-full place-items-center px-3 text-center text-[12.5px]', MUTED)}>Not drawn yet</div>}
            overlay={opens ? undefined : overlay}
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
          <div className="min-w-0 max-w-full">
            <p className={cn('m-0 text-[15px] font-semibold leading-snug [overflow-wrap:anywhere]', INK)}>{option.name}</p>
            <p className={cn('m-0 mt-1 line-clamp-5 text-[12.5px] leading-snug', MUTED)} title={option.spec}>
              {option.spec}
            </p>
          </div>
          <div className="mt-auto flex min-w-0 max-w-full flex-wrap items-center gap-2">
            {chosen ? (
              <span className={cn('inline-flex min-h-8 items-center gap-1.5 text-[13px] font-medium', INK)}>
                <Check className="size-4 shrink-0" aria-hidden />
                Your look
              </span>
            ) : picture !== 'none' && !opens ? (
              <Button size="sm" variant="outline" loading={using} onClick={() => onUse(option)} aria-label={`Use the ${option.name} look`}>
                Use this look
              </Button>
            ) : null}
            <VersionsButton studio={studio} target={{ kind: 'style_option', id: option.id }} label={option.name} />
          </div>
        </div>
      </div>
    </div>
  );
};

/** A look waiting for "Switch to this look?": what it is called and what saying yes does. */
interface Asking {
  id: string;
  name: string;
  /** What it changes, when it isn't what a ready look changes (style/lookPick.ts pickLookWords). */
  words?: string;
  apply(): void;
}

export const StyleTab: React.FC<{ studio: StudioController; doc: ComicDoc }> = ({ studio, doc }) => {
  const style = doc.style;
  // Who pays is the server's answer (caps.byok): drawing looks and Retry bind the price they show.
  const byok = studioByok(studio, doc);
  const cost = useCostFormat(studio.caps);
  const prices = useStudioPrices(studio);
  const rating = effectiveRating(doc, studio.caps?.ratingCeiling).rating;
  const { busyKey, fire } = useClickGuard(4000);
  const samplesOn = styleSamplesOn(studio.caps);
  const sw = useStyleSwitch(studio);
  const [drawer, setDrawer] = useState(false);
  const [section, setSection] = useState(style.status === 'empty' && !sw.led ? 'looks' : 'look');
  const [asking, setAsking] = useState<Asking | null>(null);
  // The drawn look open large, and the one being used right now.
  const [open, setOpen] = useState<string | null>(null);
  const [using, setUsing] = useState<string | null>(null);
  const question = useRef<HTMLDivElement>(null);
  // "All looks" in the chat opens this tab where the looks are, also when it is on screen already.
  useEffect(() => {
    const show = () => {
      if (takeLooksAsked()) setSection('looks');
    };
    show();
    return onLooksAsked(show);
  }, []);
  const drawnList = useRef<HTMLUListElement>(null);
  const go = (next: string) => {
    setAsking(null);
    setSection(next);
  };
  const exploring = style.options.some((o) => isBusy(o.render));
  // Page 1 in four looks once it is written and nothing is drawn; quick samples while there is no page to show.
  const pageLooks = pageLooksOffer(doc, byok, prices);
  const sampling = !pageLooks && (doc.planStatus === 'none' || !doc.pages.length);
  // The samples and the writer call that thinks of them: the server's estimate for this action.
  const drawPrice = pageLooks ? pageLooks.usd : quoteStyleOptions(doc, STYLE_DIRECTIONS, byok, false, prices);
  const refs = style.refs?.length ?? 0;
  // The same answer the chat's card and the Book card give. While the person's drawings lead, no drawn look is the look.
  const chosenId = sw.led ? null : chosenLookId(doc);
  const large = style.options.filter((o) => lookPictureOf(o, rating) === 'open');
  const openAt = large.findIndex((o) => o.id === open);

  // With art already drawn the switch is asked about once; otherwise it applies at once, with Undo.
  const choose = (to: Asking) => {
    if (!(to.words ?? switchWords(doc))) return to.apply();
    setSection('looks'); // where the question is asked
    return setAsking(to);
  };
  const choosePreset = (p: StylePreset) =>
    choose({
      id: p.id,
      name: p.name,
      apply: () => {
        sw.applyPreset(doc, p);
        go('look');
      }
    });
  // The large picture stays until the choice is through, as in the chat; a question is asked on the page, not over it.
  const useLook = (o: StyleOption) => {
    const words = pickLookWords(doc, o);
    if (words) setOpen(null);
    choose({
      id: o.id,
      name: o.name,
      words,
      apply: () => {
        setUsing(o.id);
        const done = () => (setUsing(null), setOpen(null));
        void sw.pickLook(o).then(done, done);
      }
    });
  };

  // The person's own drawings: on top while they lead or wait in Style, one quiet block beside the look when there are none.
  const drawings = refs > 0 || sw.led;
  const mine = samplesOn ? (
    <YourDrawingsTile studio={studio} variant={drawings ? 'hero' : 'bare'} edit={sw.edit} onManage={() => setDrawer(true)} />
  ) : (
    <section aria-labelledby="style-refs-title" className="min-w-0">
      <h3 id="style-refs-title" className={cn('m-0 mb-2', OVERLINE)}>
        Your style references ({refs}/{capFor({ kind: 'style' })})
      </h3>
      <RefStrip studio={studio} owner={{ kind: 'style' }} />
      <p className={cn('m-0 mt-1.5 text-[12.5px] leading-snug', MUTED)}>Pictures whose line, colour or mood you like. We borrow the look, never what is in them.</p>
    </section>
  );
  const empty = style.status === 'empty' && !style.spec && !sw.led;

  const boards = style.options.length > 0 && (
    <section aria-labelledby="style-options-title">
      <h3 id="style-options-title" className={cn(SECTION_TITLE, 'mb-3')}>
        Drawn from your story
      </h3>
      <ul ref={drawnList} className="m-0 grid list-none grid-cols-1 gap-3 p-0 [@container(min-width:40rem)]:grid-cols-3 [@container(min-width:46rem)]:gap-4">
        {style.options.map((o) => (
          <li key={o.id} className="min-w-0">
            <OptionCard studio={studio} doc={doc} option={o} chosen={o.id === chosenId} byok={byok} cost={cost} rating={rating} using={using === o.id} onOpen={() => setOpen(o.id)} onUse={useLook} />
          </li>
        ))}
      </ul>
    </section>
  );

  const draw = (pageLooks || sampling) && (
    <section aria-labelledby="style-draw-title" className={cn('flex min-w-0 flex-wrap items-center justify-between gap-x-6 gap-y-3 bg-[var(--ds-surface)] p-4 sm:p-5', RADIUS_PANEL, HAIRLINE)}>
      <div className="min-w-0 max-w-[40rem]">
        <h3 id="style-draw-title" className={SECTION_TITLE}>
          {pageLooks ? `${pageLooks.label.replace(/^See p/, 'P')}` : style.options.length ? 'Draw more looks from your story' : 'See your own story in new looks'}
        </h3>
        <p className={cn('m-0 mt-1 text-[13px] leading-snug', MUTED)}>
          {pageLooks
            ? `${pageLooks.names}. You can swap any of them first. The one you use becomes the page.`
            : `${STYLE_DIRECTIONS} quick pictures of one moment from your comic, each in a look made for it. Your pages may differ a little.`}
          {style.options.some((o) => o.render.asset?.path) ? ' The looks you have stay.' : ''}
        </p>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        {!exploring && (
          <span id="style-explore-price" className={cn('text-[13px] tabular-nums', MUTED)}>
            {cost.quote(drawPrice)}
          </span>
        )}
        <Button
          loading={busyKey === 'explore'}
          disabled={exploring}
          aria-describedby={exploring ? undefined : 'style-explore-price'}
          onClick={() => fire('explore', () => studio.act(pageLooks ? pageLooks.action : { type: 'render_style_options', quotedUsd: drawPrice }))}
        >
          {exploring ? 'Drawing looks' : pageLooks ? 'See the looks' : `Draw ${STYLE_DIRECTIONS} looks`}
        </Button>
      </div>
    </section>
  );

  return (
    <Tabs value={section} onValueChange={go} className="min-w-0 p-3 sm:p-5">
      <div className="mb-4 flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 sm:mb-5">
        <TabsList label="Style sections" className="max-w-full">
          <TabsTrigger value="look" className="flex-none">Your look</TabsTrigger>
          <TabsTrigger value="looks" className="flex-none">Choose a look</TabsTrigger>
          <TabsTrigger value="lettering" className="flex-none">Lettering</TabsTrigger>
        </TabsList>
        {/* LAY-4: the page design (paper, margins, page numbers, where the words go), free with Undo. */}
        {section === 'look' && !empty && <PageDesignRow studio={studio} doc={doc} />}
      </div>

      <TabsContent value="look" className="space-y-5">
        {drawings && samplesOn && mine}
        {empty ? (
          <LookStarters doc={doc} onPick={choosePreset} onAll={() => go('looks')} />
        ) : (
          <LookView studio={studio} doc={doc} edit={sw.edit} onChoose={() => go('looks')} foot={drawings && samplesOn ? undefined : mine} />
        )}
        {empty && !(drawings && samplesOn) && mine}
      </TabsContent>

      <TabsContent value="looks" className="space-y-6">
        <LookGallery doc={doc} asking={asking?.id} onPick={choosePreset} lead={boards || undefined} tail={draw || undefined} />
        {asking && (
          <div ref={question} className={cn('sticky bottom-3', Z.stage)}>
            <SwitchLook
              doc={doc}
              to={asking}
              words={asking.words}
              className="mx-auto max-w-[56rem]"
              onKeep={() => setAsking(null)}
              onSwitch={() => {
                setAsking(null);
                asking.apply();
              }}
              returnFocus={() => drawnList.current?.querySelector<HTMLElement>(`[data-look-option="${asking.id}"] button`)}
            />
          </div>
        )}
      </TabsContent>

      <TabsContent value="lettering">
        {/* Lettered into the art: a style would change nothing, so say so instead of offering one. */}
        {doc.format.lettering === 'overlay' ? (
          <LetteringView studio={studio} doc={doc} />
        ) : (
          <section aria-labelledby="style-lettering-title">
            <h3 id="style-lettering-title" className={cn(SECTION_TITLE, 'mb-3')}>
              Lettering style
            </h3>
            <div role="note" className={`${RADIUS_CONTROL} bg-[var(--ds-well)] px-3 py-2 text-[12.5px] leading-snug ${INK}`}>
              {IN_ART_LETTERING_NOTE}
            </div>
          </section>
        )}
      </TabsContent>
      {samplesOn && <RefsDrawer studio={studio} owner={STYLE_OWNER} open={drawer} onClose={() => setDrawer(false)} />}
      {openAt >= 0 && (
        <Suspense fallback={null}>
          <LookViewer
            label="Looks drawn for your story"
            looks={large.map((option) => ({
              option,
              src: frameSources(studio.urlFor, option.render.asset, { maxW: VIEW_MAX_W, sizes: '100vw' }).url,
              thumb: frameSources(studio.urlFor, option.render.asset).url
            }))}
            index={openAt}
            onIndex={(i) => setOpen(large[i]?.id ?? null)}
            onClose={() => setOpen(null)}
            chosenId={chosenId}
            busy={using !== null}
            onUse={useLook}
            // The question it may leave behind takes the focus; else the picture that was opened gets it back.
            returnFocus={() => question.current?.querySelector('button')}
          />
        </Suspense>
      )}
      {sw.toasts}
    </Tabs>
  );
};
