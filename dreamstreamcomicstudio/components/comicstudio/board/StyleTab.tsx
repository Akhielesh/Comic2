// Style: what the comic looks like. Three places, one at a time:
//
//   • Your look: the comic's own cover and pages in its look, and everything that sets it, edited in place
//     (style/LookView.tsx), with the person's own drawings or reference pictures under it;
//   • Choose a look: the looks (style/LookGallery.tsx), the boards drawn from this story above them, and one priced
//     tap to have some drawn below them;
//   • Lettering: the comic's balloon and caption look (free, undoable).
//
// Picking a look with pages already drawn asks once and says what changes (style/SwitchLook.tsx); nothing here redraws a
// page. Boards keep the content check's veil, ≤ 480 px copies, calm failures and their versions; prices print through
// formatCostForUser (governed users never see dollars).

import React, { useState } from 'react';
import { Check } from 'lucide-react';
import type { ComicDoc, StyleOption } from '../../../shared/comic/doc';
import type { StylePreset } from '../../../shared/comic/stylePresets';
import { capFor } from '../../../shared/comic/refs';
import { effectiveRating, safetyStatusOf, type ContentRating } from '../../../shared/comic/safety';
import type { LetteringPresetId } from '../../../shared/comic/lettering/style';
import { IN_ART_LETTERING_NOTE } from '../../../shared/comic/pro/types';
import type { StudioController } from '../types';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../ds/Tabs';
import { HAIRLINE, INK, MUTED, OVERLINE, RADIUS_CONTROL, RADIUS_PANEL, SECTION_TITLE, Z } from '../../chat/studioDesign';
import { SelectPop } from '../../studio/kit/streamMotion';
import { LETTERING_STYLE_UNDO, PresetGallery } from '../lettering/PresetGallery';
import { presetOps as letteringPresetOps } from '../lettering/styleOps';
import { RefStrip } from '../refs/RefStrip';
import { RefsDrawer } from '../refs/RefsDrawer';
import { styleSamplesOn } from '../../../shared/comic/capabilities';
import { STYLE_OWNER } from '../style/drawingsModel';
import { LookGallery } from '../style/LookGallery';
import { LookView } from '../style/LookView';
import { SwitchLook, switchWords } from '../style/SwitchLook';
import { YourDrawingsTile } from '../style/YourDrawingsTile';
import { useStyleSwitch } from '../style/useStyleSwitch';
import { EmptyIllustration, ImageFrame, VersionsButton, frameSources } from './ImageFrame';
import { hasImage, isBusy, jobModel, quoteStyleOptions, sheetVisualStatus, studioByok } from './boardModel';
import { useCostFormat, type CostFormat } from './costFormat';
import { useStudioPrices } from '../usage/useStudioPrices';
import { PageDesignRow } from './PageDesignEntry';
import { EmptyHint, RenderOverlay, useClickGuard } from './ui';

export const STYLE_DIRECTIONS = 3;
const OPTION_ASPECT = '4 / 5';

const OptionCard: React.FC<{
  studio: StudioController;
  doc: ComicDoc;
  option: StyleOption;
  chosen: boolean;
  byok: boolean;
  cost: CostFormat;
  rating: ContentRating;
  /** Picks this look (asked first when pages are drawn). */
  onPick(option: StyleOption): unknown;
}> = ({ studio, doc, option, chosen, byok, cost, rating, onPick }) => {
  const { busyKey, fire } = useClickGuard(3000);
  const prices = useStudioPrices(studio);
  const status = sheetVisualStatus(option.render);
  const src = frameSources(studio.urlFor, option.render.asset, { sizes: '(max-width: 640px) 45vw, 220px' });
  const ready = option.render.status === 'ready' && hasImage(option.render);
  // One look drawn again from its own direction (no writer call): the price its Retry shows is the quote.
  const retryUsd = quoteStyleOptions(doc, 1, byok, true, prices);
  const retry = () => fire('retry', () => studio.act({ type: 'render_style_options', directions: [{ name: option.name, spec: option.spec }], quotedUsd: retryUsd }));
  const pick = () => {
    if (!ready || chosen) return;
    fire('pick', () => onPick(option));
  };
  const safety = { rating, onCheckAgain: () => void studio.act({ type: 'safety_recheck', target: { kind: 'style_option', id: option.id } }) };
  // A veiled board (over the comic's rating) carries its own buttons (Show, Check again): it is never
  // wrapped in the pick button (no button inside a button); "Use" below still picks it.
  const veil = safetyStatusOf(option.render.asset?.safety, rating);
  const veiled = veil === 'over_rating' || veil === 'blocked';
  const overlay = (
    <RenderOverlay
      status={status}
      since={option.render.updatedAt}
      render={option.render}
      label={`${option.name} style board`}
      model={jobModel(doc, 'style_option').nickname}
      error={option.render.error}
      onRetry={retry}
      retryLabel={`Retry · ${cost.quote(retryUsd)}`}
      compact
    />
  );
  return (
    <div data-testid="style-option" data-status={status} className={cn('h-full min-w-0 overflow-hidden bg-[var(--ds-surface)] [container-type:inline-size]', RADIUS_PANEL, HAIRLINE, chosen && 'border-[var(--ds-ink)] ring-1 ring-[var(--ds-ink)]')}>
      <div className="flex h-full min-w-0 flex-col gap-3 p-3 [@container(min-width:22rem)]:flex-row [@container(min-width:22rem)]:gap-4">
        <div className="w-full min-w-0 shrink-0 [@container(min-width:22rem)]:w-[46%] [@container(min-width:22rem)]:max-w-[15rem]">
          {ready && src.url && !veiled ? (
            <SelectPop selected={chosen} onClick={pick} ariaLabel={chosen ? `${option.name} (chosen)` : `Choose ${option.name}`} className="w-full overflow-hidden">
              <ImageFrame url={src.url} srcSet={src.srcSet} sizes={src.sizes} heavy={src.heavy} aspect={OPTION_ASPECT} alt={`${option.name} style board`} render={option.render} tone="paper" safety={safety} />
            </SelectPop>
          ) : (
            <ImageFrame
              url={src.url}
              srcSet={src.srcSet}
              sizes={src.sizes}
              heavy={src.heavy}
              aspect={OPTION_ASPECT}
              alt={`${option.name} style board`}
              render={option.render}
              tone={ready ? 'paper' : undefined}
              safety={safety}
              placeholder={<div className={cn('grid h-full place-items-center px-3 text-center text-[12.5px]', MUTED)}>Not drawn yet</div>}
              overlay={overlay}
            />
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
          <div className="min-w-0 max-w-full">
            <p className={cn('m-0 text-[15px] font-semibold leading-snug [overflow-wrap:anywhere]', INK)}>{option.name}</p>
            <p className={cn('m-0 mt-1 line-clamp-5 text-[12.5px] leading-snug', MUTED)} title={option.spec}>
              {option.spec}
            </p>
          </div>
          <div className="mt-auto flex min-w-0 max-w-full flex-wrap items-center gap-2">
            {ready && (
              <Button size="sm" variant="outline" loading={busyKey === 'pick'} disabled={chosen} onClick={pick} aria-label={chosen ? `${option.name} is your style` : `Use ${option.name}`}>
                {chosen ? <Check aria-hidden /> : null}
                {chosen ? 'Your look' : 'Use this look'}
              </Button>
            )}
            <VersionsButton studio={studio} target={{ kind: 'style_option', id: option.id }} label={`${option.name} style board`} />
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
  const go = (next: string) => {
    setAsking(null);
    setSection(next);
  };
  const exploring = style.options.some((o) => isBusy(o.render));
  // The boards and the writer call that proposes their directions: the server's estimate for this action.
  const explorePrice = quoteStyleOptions(doc, STYLE_DIRECTIONS, byok, false, prices);
  const refs = style.refs?.length ?? 0;
  const letterPreset = (doc.letterStyle?.presetId ?? 'classic') as LetteringPresetId;
  const chosenOption = (o: StyleOption) => !!style.board?.path && style.board.path === o.render.asset?.path;

  // With art already drawn (or a board locked) the switch is asked about once; otherwise it applies at once, with Undo.
  const choose = (to: Asking) => (switchWords(doc) ? setAsking(to) : to.apply());
  const choosePreset = (p: StylePreset) =>
    choose({
      id: p.id,
      name: p.name,
      apply: () => {
        sw.applyPreset(doc, p);
        go('look');
      }
    });
  const chooseOption = (o: StyleOption) => choose({ id: o.id, name: o.name, apply: () => void sw.pickLook(o) });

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
      <h3 id="style-options-title" className={cn('mb-3', SECTION_TITLE)}>
        Drawn from your story
      </h3>
      <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0 [@container(min-width:46rem)]:grid-cols-3 [@container(min-width:46rem)]:gap-4">
        {style.options.map((o) => (
          <li key={o.id} className="min-w-0">
            <OptionCard studio={studio} doc={doc} option={o} chosen={chosenOption(o)} byok={byok} cost={cost} rating={rating} onPick={chooseOption} />
          </li>
        ))}
      </ul>
    </section>
  );

  const draw = (
    <section aria-labelledby="style-draw-title" className={cn('flex min-w-0 flex-wrap items-center justify-between gap-x-6 gap-y-3 bg-[var(--ds-surface)] p-4 sm:p-5', RADIUS_PANEL, HAIRLINE)}>
      <div className="min-w-0 max-w-[40rem]">
        <h3 id="style-draw-title" className={SECTION_TITLE}>
          {style.options.length ? 'Draw more looks from your story' : 'See your own story in new looks'}
        </h3>
        <p className={cn('m-0 mt-1 text-[13px] leading-snug', MUTED)}>{STYLE_DIRECTIONS} small pictures of one moment from your comic, each in a look made for it. Keep one and every page is matched to it.</p>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        {!exploring && (
          <span id="style-explore-price" className={cn('text-[13px] tabular-nums', MUTED)}>
            {cost.quote(explorePrice)}
          </span>
        )}
        <Button
          loading={busyKey === 'explore'}
          disabled={exploring}
          aria-describedby={exploring ? undefined : 'style-explore-price'}
          onClick={() => fire('explore', () => studio.act({ type: 'render_style_options', quotedUsd: explorePrice }))}
        >
          {exploring ? 'Drawing looks' : `Draw ${STYLE_DIRECTIONS} looks`}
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
          <EmptyHint icon={<EmptyIllustration variant="style" />} title="No look yet" className="py-10">
            <p>Choose one to start from. You can change anything about it.</p>
            <Button className="mt-3" onClick={() => go('looks')}>
              Choose a look
            </Button>
          </EmptyHint>
        ) : (
          <LookView studio={studio} doc={doc} edit={sw.edit} onChoose={() => go('looks')} foot={drawings && samplesOn ? undefined : mine} />
        )}
        {empty && !(drawings && samplesOn) && mine}
      </TabsContent>

      <TabsContent value="looks" className="space-y-6">
        <LookGallery doc={doc} asking={asking?.id} onPick={choosePreset} lead={boards || undefined} tail={draw} />
        {asking && (
          <div className={cn('sticky bottom-3', Z.stage)}>
            <SwitchLook
              doc={doc}
              to={asking}
              className="mx-auto max-w-[56rem]"
              onKeep={() => setAsking(null)}
              onSwitch={() => {
                setAsking(null);
                asking.apply();
              }}
            />
          </div>
        )}
      </TabsContent>

      <TabsContent value="lettering">
        <section aria-labelledby="style-lettering-title">
          <h3 id="style-lettering-title" className={cn('mb-3', SECTION_TITLE)}>
            Lettering style
          </h3>
          {/* Lettered into the art: a style would change nothing, so say so instead of offering one. A run of picks
              (arrowing through the grid) is one undo entry (PresetGallery's LETTERING_STYLE_UNDO). */}
          {doc.format.lettering === 'overlay' ? (
            <PresetGallery value={letterPreset} lang={doc.format.language} onChange={(id) => void studio.patch(letteringPresetOps(id), LETTERING_STYLE_UNDO)} />
          ) : (
            <div role="note" className={`${RADIUS_CONTROL} bg-[var(--ds-well)] px-3 py-2 text-[12.5px] leading-snug ${INK}`}>
              {IN_ART_LETTERING_NOTE}
            </div>
          )}
        </section>
      </TabsContent>
      {samplesOn && <RefsDrawer studio={studio} owner={STYLE_OWNER} open={drawer} onClose={() => setDrawer(false)} />}
      {sw.toasts}
    </Tabs>
  );
};
