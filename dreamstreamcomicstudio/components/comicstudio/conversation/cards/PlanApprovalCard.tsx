// The plan card older comics have (docs/features/comic-studio-v4.md § One approval; a new plan is offered on the Book
// card, simple/BookCard.tsx): a finished page plan, its price and one Approve, in one card. Every page is there as a
// wireframe with its one-sentence beat, so what is approved is what was read. It stands in for the page breakdown and the
// approval the server posts side by side (older clients still show those two).
//
// Only for a plan nothing has been drawn from: a budget stop, a redraw and a handmade book keep GateCard's own words.
// Prices read as they do there (conversation/cost.ts): ink, never tinted, a share of the usage for included plans.

import React from 'react';
import { CheckCircle2, ChevronDown, CircleSlash, TriangleAlert } from 'lucide-react';
import { layoutAudienceOf } from '../../../../shared/comic/composition/audience';
import { planInputHashOf, type Card, type ComicDoc, type Gate, type Msg } from '../../../../shared/comic/doc';
import { planUsd } from '../../../../shared/comic/priceBook';
import { gateClosedOf } from '../../../../shared/comic/settle';
import { splitHeldBack } from '../../../../shared/comic/pagePlanCheck';
import { drawnLayoutBoxes } from '../../../../shared/comic/pageGeometry';
import { STORY_SHAPES, isStoryShapeId, shapesOffered } from '../../../../shared/comic/storyShape';
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from '../../../ds/Menu';
import { FOCUS_RING, TONE_TEXT } from '../../../chat/studioDesign';
import { cssAspect } from '../../board/boardModel';
import { PageWireframe } from '../../breakdown/PageWireframe';
import { useStudioPrices } from '../../usage/useStudioPrices';
import type { ComicStudioController } from '../../useStudio';
import { composeInStudio } from '../composerBus';
import { usageSafeSpendText, useCostFormat } from '../cost';
import { MessageIdScope } from '../messageIdScope';
import { CardShell, GhostButton, PrimaryButton, plural } from '../ui';
import { useAction } from './useAction';

type GateCardData = Extract<Card, { type: 'gate' }>;

const hasPicture = (doc: ComicDoc): boolean => doc.pages.some((p) => !!p.render.asset?.path || !!p.render.history?.length);

/** Under an approval's price: how many pictures it draws, and which model draws them behind Details. */
export const DrawnBy: React.FC<{ images: number; modelName: string }> = ({ images, modelName }) => (
  <div className="mt-1 max-w-[16rem] text-[11px] text-[var(--ds-muted)]" data-testid="gate-model">
    {images > 0 ? <p className="m-0">{plural(images, 'picture')}</p> : null}
    {modelName ? (
      <details>
        <summary className={`tap-target cursor-pointer list-none underline decoration-dotted underline-offset-2 [&::-webkit-details-marker]:hidden ${FOCUS_RING}`}>Details</summary>
        <p className="m-0 [overflow-wrap:anywhere]">{`Drawn with ${modelName}`}</p>
      </details>
    ) : null}
  </div>
);

/** Whether this approval is a whole plan's first drawing, shown as the plan card. */
export const isPlanApproval = (doc: ComicDoc | null | undefined, gateId: string | undefined): boolean => {
  const gate = doc?.gate;
  if (!doc || !gate || gate.id !== gateId || doc.handmade || gate.action.type !== 'render_pages') return false;
  if (gate.reason !== 'plan_review' && gate.reason !== 'first_render') return false;
  const action = gate.action as { force?: unknown; pageIds?: unknown };
  if (action.force) return false;
  const drawing = Array.isArray(action.pageIds) ? action.pageIds.length : doc.pages.length;
  // One page of a longer plan is a page approval, not the plan's.
  if (!doc.pages.length || drawing * 2 < doc.pages.length) return false;
  return gate.status !== 'open' || !hasPicture(doc);
};

/** The breakdown the server posts beside that approval: the plan card shows its pages, so it is not drawn twice. */
export const shownOnPlanCard = (doc: ComicDoc | null | undefined, card: Card, message: Msg | undefined): boolean =>
  card.type === 'breakdown' && !!card.gateId && isPlanApproval(doc, card.gateId) && !!message?.cards?.some((c) => c.type === 'gate' && c.gateId === card.gateId);

/** Pages drawn by this approval; any other page is on the card, marked with why, and not in the price. */
const drawnBy = (gate: Gate, doc: ComicDoc): Set<string> => {
  const ids = (gate.action as { pageIds?: unknown }).pageIds;
  return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : doc.pages.map((p) => p.id));
};

/**
 * How the plan is paced (§ Story shapes): the shape its genre asked for, or another one they pick. Picking is free and
 * changes nothing on the pages; writing them again to it is its own button, with its own price.
 */
const Pacing: React.FC<{ studio: ComicStudioController; doc: ComicDoc; disabled: boolean }> = ({ studio, doc, disabled }) => {
  const { run, isPending } = useAction(studio.act);
  const cost = useCostFormat(studio);
  const prices = useStudioPrices(studio);
  const shape = isStoryShapeId(doc.format.storyShape) ? STORY_SHAPES[doc.format.storyShape] : null;
  if (!shape) return null;
  const offered = shapesOffered(doc.format.kind, layoutAudienceOf(doc, studio.caps));
  const repaced = doc.format.storyShapeBy === 'person' && !!doc.planInputHash && doc.planInputHash !== planInputHashOf(doc);
  const usd = planUsd(doc.format.pageCount || doc.pages.length, studio.byok, prices);
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[12.5px] text-[var(--ds-muted)]">
      <span className="inline-flex items-center gap-1.5">
        Paced as
        <Menu>
          <MenuTrigger asChild>
            <GhostButton size="sm" className="tap-target" disabled={disabled} aria-label={`Paced as ${shape.label}. Choose another pace`}>
              {shape.label} <ChevronDown className="h-3.5 w-3.5" aria-hidden />
            </GhostButton>
          </MenuTrigger>
          <MenuContent align="start">
            <MenuRadioGroup
              value={shape.id}
              onValueChange={(id) => {
                if (isStoryShapeId(id) && id !== shape.id) void studio.patch([{ op: 'format', patch: { storyShape: id, storyShapeBy: 'person' } }], { label: `Pace: ${STORY_SHAPES[id].label}` });
              }}
            >
              {offered.map((s) => (
                <MenuRadioItem key={s.id} value={s.id}>
                  <span className="min-w-0">
                    <span className="block font-medium">{s.label}</span>
                    <span className="block text-[12px] text-[var(--ds-muted)]">{s.about}</span>
                  </span>
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuContent>
        </Menu>
      </span>
      {repaced && (
        <GhostButton size="sm" className="tap-target" busy={isPending('replan')} disabled={disabled} onClick={() => void run('replan', { type: 'plan_pages', replaces: true, quotedUsd: usd, of: doc.keptPlan?.id ?? '' })}>
          {`Write the pages again this way · ${cost.approx(usd)}`}
        </GhostButton>
      )}
    </div>
  );
};

export const PlanApprovalCard: React.FC<{ card: GateCardData; studio: ComicStudioController; price: React.ReactNode; modelName: string }> = ({ card, studio, price, modelName }) => {
  const doc = studio.doc!;
  const gate = doc.gate!;
  const { run, isPending } = useAction(studio.act);
  const cost = useCostFormat(studio);
  const approveId = `${React.useContext(MessageIdScope)}gate-approve-${card.id}`;
  const open = gate.status === 'open';
  const deciding = isPending('approve') || isPending('decline');
  const pages = [...doc.pages].sort((a, b) => a.n - b.n);
  const drawing = drawnBy(gate, doc);
  const left = pages.filter((p) => !drawing.has(p.id)).map((p) => p.id);
  // Left out because the words do not fit yet, or only because the page came after this price was made.
  const tooFull = new Set(left.length ? splitHeldBack(doc, left).heldBack.map((h) => h.pageId) : []);
  const later = open ? left.length - tooFull.size : 0;
  const panels = pages.reduce((sum, p) => sum + p.panels.length, 0);
  const stamp = gateClosedOf(card);
  return (
    <CardShell
      title={`Your plan: ${plural(pages.length, 'page')}`}
      right={plural(panels, 'panel')}
      aria-label="Your plan and its price"
      tabIndex={open ? -1 : undefined}
      data-approval-open={open}
      className={`min-w-0 max-w-full ${open ? FOCUS_RING : ''}`}
    >
      <ul className="-mx-4 m-0 flex list-none snap-x gap-3 overflow-x-auto overscroll-x-contain px-4 pb-3 pt-0.5 [scroll-padding-inline:16px] [scrollbar-width:thin]" aria-label="Planned pages">
        {pages.map((page) => {
          const boxes = drawnLayoutBoxes(doc, page);
          const held = !drawing.has(page.id) && tooFull.has(page.id);
          const unpriced = open && !drawing.has(page.id) && !held;
          const idea = page.summary?.trim() || page.panels[0]?.action?.trim() || '';
          return (
            <li key={page.id} className="w-28 shrink-0 snap-start sm:w-32">
              <button
                type="button"
                onClick={() => studio.openPage(page.id)}
                aria-label={`Page ${page.n}, ${plural(page.panels.length, 'panel')}. ${idea}${held ? ' Too much text to draw yet.' : unpriced ? ' Not in this price.' : ''}`}
                className={`press block w-full rounded-[var(--ds-radius-sm)] text-left ${FOCUS_RING}`}
              >
                <span className="block w-full overflow-hidden rounded-[var(--ds-radius-sm)] border border-[var(--ds-hairline)]" style={{ aspectRatio: cssAspect(doc.format.pageAspect) }}>
                  <PageWireframe
                    aspect={doc.format.pageAspect}
                    panels={page.panels.map((panel, i) => ({
                      n: i + 1,
                      box: boxes[i] ?? { x: 0, y: 0, w: 1, h: 1 },
                      shot: panel.shot,
                      speech: panel.lines.filter((l) => l.kind !== 'caption' && l.kind !== 'sfx').length,
                      captions: panel.lines.filter((l) => l.kind === 'caption').length,
                      sfx: panel.lines.filter((l) => l.kind === 'sfx').length
                    }))}
                  />
                </span>
                <span className="mt-1.5 block text-[12px] font-semibold text-[var(--ds-ink)]">Page {page.n}</span>
                {held && (
                  <span className={`flex items-center gap-1 text-[11px] font-medium ${TONE_TEXT.warning}`}>
                    <TriangleAlert className="h-3 w-3 shrink-0" aria-hidden /> Too much text
                  </span>
                )}
                {unpriced && <span className="block text-[11px] font-medium text-[var(--ds-muted)]">Not in this price</span>}
                {idea && <span className="mt-0.5 line-clamp-3 block text-[12px] leading-snug text-[var(--ds-muted)]">{idea}</span>}
              </button>
            </li>
          );
        })}
      </ul>

      {open ? (
        <>
          <Pacing studio={studio} doc={doc} disabled={deciding} />
          <div className="mt-1 flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-t border-[var(--ds-hairline)] pt-3">
            <p className="min-w-0 flex-1 basis-[13rem] text-[12.5px] leading-snug text-[var(--ds-muted)] [overflow-wrap:anywhere]">
              {usageSafeSpendText(gate.summary, cost)} {tooFull.size ? `${plural(tooFull.size, 'page')} left out until the words fit. ` : ''}{later ? `${plural(later, 'page')} not in this price. You can draw ${later === 1 ? 'it' : 'them'} after. ` : ''}Nothing is drawn until you approve.
            </p>
            <div className="ml-auto min-w-0 max-w-full shrink-0 text-right">
              {price}
              <DrawnBy images={gate.imageCount} modelName={modelName} />
            </div>
          </div>
          <div className="mt-3.5 flex flex-wrap gap-2">
            <PrimaryButton
              id={approveId}
              className="tap-target !h-auto min-h-9 max-w-full py-1.5 text-center coarse:min-h-11"
              busy={isPending('approve')}
              disabled={deciding}
              onClick={() => void run('approve', { type: 'approve_gate', gateId: gate.id })}
            >
              {`Approve and draw · ${cost.governed ? cost.approx(gate.estimateUsd) : cost.exact(gate.estimateUsd)}`}
            </PrimaryButton>
            <GhostButton className="tap-target" disabled={deciding} onClick={() => composeInStudio({ hint: 'What should change? “Make page 3 quieter”, “end on a cliffhanger”…' })}>
              Change something
            </GhostButton>
            <GhostButton className="tap-target" busy={isPending('decline')} disabled={deciding} onClick={() => void run('decline', { type: 'decline_gate', gateId: gate.id })}>
              Not now
            </GhostButton>
          </div>
        </>
      ) : gate.status === 'approved' ? (
        <p className={`mt-1 flex items-center gap-1.5 text-[12.5px] font-medium ${TONE_TEXT.success}`}>
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden /> Approved. Drawing now.
        </p>
      ) : (
        <p className="mt-1 flex items-center gap-1.5 text-[12.5px] text-[var(--ds-muted)]">
          <CircleSlash className="h-4 w-4 shrink-0" aria-hidden />
          {stamp?.status === 'superseded' ? 'Drawn another way. Nothing was spent here.' : stamp?.status === 'expired' ? 'Closed after a day without an answer. Nothing was spent.' : 'Not now. The plan is saved and nothing was spent.'}
        </p>
      )}
    </CardShell>
  );
};
