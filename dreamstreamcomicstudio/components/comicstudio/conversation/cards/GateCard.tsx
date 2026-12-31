// "gate" card: a spend waiting for the user's OK — why it stopped, what (with the page
// breakdown when pages are involved, decisions-final #3), on which model, and how much —
// with Approve (showing the amount) and Not now. Renders the live gate, so it flips to
// approved/declined (or "replaced") as soon as the doc says so.
//
// Layout (visualqa P0-1): the summary and the price block WRAP instead of squeezing each
// other — real model ids are long unbroken tokens (OpenRouter slugs, 60+ characters), so
// the model line is truncated with the full id in its title and the registry nickname shown.
//
// Governed users (the included DreamStream usage) never see dollars here: the quote, the
// Approve button, the reason line and the server's summary all read as a share of their
// usage ("≈2% of your usage"); admins and own-key comics keep real prices (conversation/cost.ts).
//
// Closed gates read their past tense from the server's stamp (PROGRAM3 SETTLE-UI; shared/comic/settle.ts GateClosed,
// written by jobs.ts commitGate and session.ts's expiry): only the creator's own "Not now" reads "Not now"; a gate the
// studio closed (a newer request covered it, a day passed, the stale quote was re-quoted) says so, and an approval
// that a later gate followed still reads "Approved", never "replaced". An unstamped (older) card keeps today's words.
//
// "Page 1 in 4 looks" shows the looks it will draw, each with its sample picture and one tap from being another
// (LooksInGate): Approve then draws the ones on the card, at the same price (the same page, the same count). That card is
// one sentence, the looks and the two buttons, so Approve is on the screen with them on a phone: its price is on Approve
// alone. Only a stop at the budget adds the reason and the large price, as on every other approval.

import React from 'react';
import { CheckCircle2, CircleSlash, Coins, TriangleAlert } from 'lucide-react';
import { confirmPolicyFor, findPage, type Card, type ComicDoc, type Gate, type Msg } from '../../../../shared/comic/doc';
import type { StudioAction } from '../../../../shared/comic/ops';
import { getImageModel } from '../../../../shared/comic/models';
import { getStylePreset } from '../../../../shared/comic/stylePresets';
import { gateClosedOf, type GateClosed } from '../../../../shared/comic/settle';
import { CountUp } from '../../../studio/kit/streamMotion';
import { registeredCard } from '../../features';
import type { CardProps } from '../../extensions';
import type { ComicStudioController } from '../../useStudio';
import { DOLLAR_CONTEXT } from '../../../../services/costDisplay';
import { costFormat, useCostFormat, usageSafeSpendText, type CostFormat } from '../cost';
import { MessageIdScope } from '../messageIdScope';
import { FOCUS_RING, TONE_CHIP, TONE_TEXT } from '../../../chat/studioDesign';
import { CardShell, GhostButton, PrimaryButton, plural } from '../ui';
import { LooksInGate } from './LooksInGate';
import { DrawnBy, PlanApprovalCard, isPlanApproval } from './PlanApprovalCard';
import { useAction } from './useAction';

type GateCardData = Extract<Card, { type: 'gate' }>;

/** Model shown to people: the registry nickname when the id is known, else the raw id. */
export const gateModelName = (model: string | undefined): string => {
  const raw = (model || '').trim();
  if (!raw) return '';
  return getImageModel(raw)?.nickname || raw;
};

const DOLLARS = costFormat(DOLLAR_CONTEXT);

/**
 * One honest sentence: why the studio stopped to ask (contract §4.6 Gate.reason). `cost` decides
 * how amounts read (dollars by default; usage terms for governed users).
 */
/** A handmade book's drawing card: pages only, never the cover (the child's own), never a forced redraw. */
const handmadeDrawing = (gate: Gate, doc: ComicDoc): boolean => {
  if (!doc.handmade || gate.action.type !== 'render_pages') return false;
  const action = gate.action as { includeCover?: unknown; force?: unknown };
  return action.includeCover === false && !action.force;
};

export const gateReasonCopy = (gate: Gate, doc: ComicDoc, cost: CostFormat = DOLLARS): string => {
  switch (gate.reason) {
    case 'budget': {
      const cap = doc.settings.budgetUsd;
      const spent = doc.spend.totalUsd;
      if (cost.governed)
        return 'This would take this comic past the budget you set for it. Approve to go over it just this once, or raise the budget in Settings.';
      return typeof cap === 'number' && cap > 0
        ? `This would take you past your ${cost.exact(cap)} budget (${cost.exact(spent)} spent so far). Approve to go over it just this once, or raise the budget in Settings.`
        : 'This would take you past your budget. Approve to go over it just this once, or raise the budget in Settings.';
    }
    case 'first_render':
      return 'Your first pages cost real money, so here is exactly what I would draw. Nothing is spent until you approve.';
    case 'plan_review':
      // A handmade book's drawing after page 1 (never the cover): the storyboard isn't new, the pages left wait.
      if (handmadeDrawing(gate, doc)) return 'The pages drawn so far stay as they are. Nothing more is drawn until you approve.';
      return 'The page plan is new. Have a look at it first. Nothing is drawn until you approve.';
    case 'redraw':
      return 'These are already drawn. Drawing them again replaces them. The pictures you have now stay in history, so you can go back for free.';
    case 'no_intent':
      return 'This is the price if you want it drawn. Nothing is spent unless you approve.';
    case 'policy':
    default: {
      const s = doc.settings;
      if (s.confirm === 'always') return 'You asked me to check before every spend.';
      // Only claim the threshold when this spend really is over it. A smaller "policy" gate is a
      // re-quote (the price moved since a button showed it, or a chip carried no price), a turn
      // whose spends add up, or a style test the user asked for (every Director style test waits for
      // Approve, stylepick SC-0) — say what is true instead of blaming a setting.
      // A governed comic stored on 'never' asks like 'big' (confirmPolicyFor), so it reads the threshold words too.
      if (confirmPolicyFor(s, cost.governed) !== 'never' && Number.isFinite(s.bigSpendUsd) && gate.estimateUsd > s.bigSpendUsd)
        return cost.governed ? 'You asked me to check before bigger spends.' : `You asked me to check before spends over ${cost.exact(s.bigSpendUsd)}.`;
      if (gate.action.type === 'render_style_options') return 'Nothing is drawn or spent until you approve.';
      return 'Nothing is spent until you approve.';
    }
  }
};

/**
 * The looks a page is about to be drawn in, when every one of them is a ready look ("Page 1 in 4 looks"), or null. With one
 * in the person's own words among them the card's summary names them all: the tiles would show, and a swap send, only some.
 */
export const gatePageLooks = (gate: Gate, doc: ComicDoc): { pageId: string; n: number; presetIds: string[] } | null => {
  const action = gate.action;
  if (action.type !== 'render_style_options' || typeof action.pageId !== 'string' || !Array.isArray(action.presetIds) || action.directions?.length) return null;
  const page = findPage(doc, action.pageId);
  const presetIds = [...new Set(action.presetIds)].filter((id): id is string => typeof id === 'string' && !!getStylePreset(id));
  return page && presetIds.length > 1 && presetIds.length === action.presetIds.length ? { pageId: page.id, n: page.n, presetIds } : null;
};

/** The page breakdown a gate is quoting (render_pages only), or null. */
export const gateBreakdownCard = (gate: Gate, cardId: string): Extract<Card, { type: 'breakdown' }> | null => {
  const action = gate.action;
  if (action.type !== 'render_pages') return null;
  const pageIds = Array.isArray(action.pageIds) ? action.pageIds.filter((id): id is string => typeof id === 'string' && !!id) : [];
  return {
    type: 'breakdown',
    id: `${cardId}__breakdown`,
    gateId: gate.id,
    ...(pageIds.length ? { pageIds } : {}),
    ...(action.includeCover ? { cover: true } : {}),
    view: 'plan'
  };
};

type EmbeddedCard = React.ComponentType<CardProps<Card> & { compact?: boolean }>;

/** The message already shows this gate's breakdown as its own card (v5 servers put it above the gate). */
export const messageHasGateBreakdown = (message: Msg | undefined, gateId: string): boolean =>
  !!message?.cards?.some((c) => c && c.type === 'breakdown' && (c as { gateId?: unknown }).gateId === gateId);

/**
 * A closed gate's sentence from its stamp, in the past tense; null for an approval of the gate the doc still holds
 * (that one is "Approved — drawing now."). Never "Not now" for a close the creator did not make; never a dollar for a
 * governed user (the amount goes through `cost`).
 */
export const gateClosedCopy = (stamp: GateClosed, cost: CostFormat, current: boolean): string | null => {
  switch (stamp.status) {
    case 'approved': {
      if (current) return null;
      const parts = ['Approved'];
      if (typeof stamp.usd === 'number' && stamp.usd > 0) parts.push(cost.approx(stamp.usd));
      if (typeof stamp.imageCount === 'number' && stamp.imageCount > 0) parts.push(plural(stamp.imageCount, 'picture'));
      return `${parts.join(' · ')}.`;
    }
    case 'declined':
      return stamp.by === 'user' ? 'Not now. Nothing was spent.' : 'Closed by the studio. Nothing was spent.';
    case 'nothing_to_draw':
      return 'Nothing left to draw. Nothing was spent.';
    case 'replaced':
      return 'This approval was replaced by a newer one.';
    case 'superseded':
      return 'Closed. A newer request covered it, and nothing was spent here.';
    case 'expired':
      return 'Closed after a day without an answer. Nothing was spent.';
    default:
      return null;
  }
};

/** "drawing now" / "translating now" — what an approved gate is doing. */
export const approvedCopy = (gate: Gate): string =>
  gate.action.type === 'translate'
    ? 'Approved. Translating now.'
    : gate.action.type === 'edit_page'
      ? 'Approved. Editing now.'
      : gate.action.type === 'handmade_read'
        ? 'Approved. Reading now.'
        : gate.action.type === 'read_style'
          ? 'Approved. Studying your drawings now.'
          : 'Approved. Drawing now.';

/**
 * The big quote. Dollars count up ("≈ $0.21"); a share of the usage reads "≈2%" large with
 * "of your usage" under it, so the number stays scannable without ever showing a dollar.
 */
export const GatePrice: React.FC<{ usd: number; cost: CostFormat }> = ({ usd, cost }) => {
  if (!cost.governed) {
    return (
      <div className="text-[22px] font-semibold leading-none tracking-tight tabular-nums text-[var(--ds-ink)]">
        ≈ <CountUp value={usd} prefix="$" decimals={2} />
      </div>
    );
  }
  const text = cost.approx(usd);
  const m = /^([≈<][\d.]+%)\s+(of your usage)$/.exec(text);
  return m ? (
    <div className="leading-none text-[var(--ds-ink)]" data-testid="gate-usage-price">
      <span className="text-[22px] font-semibold tracking-tight tabular-nums">{m[1]}</span>
      <span className="ml-1 text-[12px] font-medium text-[var(--ds-muted)]">{m[2]}</span>
    </div>
  ) : (
    <div className="text-[14px] font-semibold leading-tight text-[var(--ds-ink)]" data-testid="gate-usage-price">
      {text}
    </div>
  );
};

/**
 * A host that shows the card in its own place (the Book bench's Draw step) may word it for that place: its own title
 * and reason, the Approve's label (it still approves this gate at its quote), and one alternative priced click on the
 * same card ("Draw all 15 pages · ≈8%": an action that is its own confirmation, quoted on the button). The host's
 * reason replaces only a first-drawing or new-plan reason: a budget stop (or a moved price) always says so itself.
 */
export interface GateCardHost {
  title?: string;
  reason?: string;
  approveLabel?: string;
  /** Spoken for the Approve (the price in words). */
  approveSpoken?: string;
  alternative?: { label: string; spoken?: string; action: StudioAction };
  /** The Approve takes the focus when the card appears (the default choice). */
  focusApprove?: boolean;
}

export const GateCard: React.FC<{ card: GateCardData; studio: ComicStudioController; message?: Msg; host?: GateCardHost }> = ({ card, studio, message, host }) => {
  const doc = studio.doc;
  const { run, isPending } = useAction(studio.act);
  const cost = useCostFormat(studio);
  const openNow = !!doc?.gate && doc.gate.id === card.gateId && doc.gate.status === 'open';
  // Scoped per surface (messageIdScope.ts): the chat pane and the phone's ask sheet can both show this card at once.
  const approveId = `${React.useContext(MessageIdScope)}gate-approve-${card.id}`;
  // The looks as swapped on this card, for this approval only (a new one starts from its own).
  const [swapped, setSwapped] = React.useState<{ gateId: string; presetIds: string[] } | null>(null);
  React.useEffect(() => {
    if (host?.focusApprove && openNow && typeof document !== 'undefined') document.getElementById(approveId)?.focus({ preventScroll: true });
  }, [host?.focusApprove, openNow, approveId]);
  if (!doc) return null;
  const gate = doc.gate && doc.gate.id === card.gateId ? doc.gate : null;
  const stamp = gateClosedOf(card);

  if (!gate) {
    // Gone from the doc: the stamp says how it closed (an approval a newer gate followed is still an approval).
    const closed = stamp ? gateClosedCopy(stamp, cost, false) : null;
    const approved = stamp?.status === 'approved';
    return (
      <CardShell aria-label="Spend approval">
        <p className={`flex items-center gap-2 text-[13px] ${approved ? TONE_TEXT.success : 'text-[var(--ds-muted)]'}`}>
          {approved ? <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden /> : <CircleSlash className="h-4 w-4 shrink-0" aria-hidden />}{' '}
          {closed ?? 'This approval was replaced by a newer one.'}
        </p>
      </CardShell>
    );
  }

  const open = gate.status === 'open';
  const deciding = isPending('approve') || isPending('decline') || isPending('alternative');
  const overBudget = gate.reason === 'budget';
  const modelName = gateModelName(gate.model);
  // A plan nothing has been drawn from yet: the plan, its price and Approve in one card (§ One approval).
  if (!host && isPlanApproval(doc, gate.id)) return <PlanApprovalCard card={card} studio={studio} price={<GatePrice usd={gate.estimateUsd} cost={cost} />} modelName={modelName} />;
  // Embed the breakdown only when the message doesn't already carry it (older conversations had
  // the gate alone; v5 servers emit a sibling breakdown card above the gate — never show it twice).
  const breakdown = open && !messageHasGateBreakdown(message, gate.id) ? gateBreakdownCard(gate, card.id) : null;
  // The breakdown card lives in its own feature (P1-BOOKMODEL); embed it through the registry.
  const Breakdown = breakdown ? (registeredCard('breakdown')?.Component as EmbeddedCard | undefined) : undefined;
  const looks = open ? gatePageLooks(gate, doc) : null;
  // The looks say what is drawn and Approve says the price: a reason and a second price only when it goes over the budget.
  const brief = !!looks && !overBudget;
  const drawIn = looks ? (swapped?.gateId === gate.id ? swapped.presetIds : looks.presetIds) : null;
  const approve = (): StudioAction =>
    looks && drawIn && drawIn !== looks.presetIds && drawIn.join() !== looks.presetIds.join()
      ? { type: 'render_style_options', pageId: looks.pageId, presetIds: drawIn, quotedUsd: gate.estimateUsd }
      : { type: 'approve_gate', gateId: gate.id };
  const msg: Msg = message || { id: `gate_${card.id}`, role: 'assistant', text: '', at: 0, cards: [card] };

  return (
    <CardShell
      title={host?.title || gate.title || 'Approve this spend?'}
      icon={<Coins className="h-4 w-4" />}
      right={
        overBudget ? (
          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${TONE_CHIP.warning}`}>
            <TriangleAlert className="h-3 w-3" aria-hidden /> Over budget
          </span>
        ) : undefined
      }
      aria-label="Spend approval"
      // Open: the stage strip's "Next: review the estimate" scrolls here and focuses the card (never its Approve).
      tabIndex={open ? -1 : undefined}
      data-approval-open={open}
      className={open ? `min-w-0 max-w-full ${FOCUS_RING}` : 'min-w-0 max-w-full'}
    >
      {open && !brief && <p className="mb-2.5 text-[12.5px] leading-snug text-[var(--ds-muted)] [overflow-wrap:anywhere]">{host?.reason && (gate.reason === 'first_render' || gate.reason === 'plan_review') ? host.reason : gateReasonCopy(gate, doc, cost)}</p>}

      {/* Wraps: the price block drops under the summary when space is short, never squeezing it. */}
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1 basis-[14rem] text-[13px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">
          {/* A look may be swapped below, so the card says what stays true; the pictures say which looks. */}
          {looks ? `Page ${looks.n} drawn ${looks.presetIds.length} times, once in each look. The one you use becomes page ${looks.n}, so it isn't ${studio.caps?.youngCreator ? 'drawn' : 'paid'} again.` : usageSafeSpendText(gate.summary, cost)}
        </p>
        {!brief && (
          <div className="ml-auto min-w-0 max-w-full shrink-0 text-right">
            <GatePrice usd={gate.estimateUsd} cost={cost} />
            <DrawnBy images={gate.imageCount} modelName={looks ? '' : modelName} />
          </div>
        )}
      </div>

      {looks && drawIn && <LooksInGate doc={doc} presetIds={drawIn} disabled={deciding} onChange={(presetIds) => setSwapped({ gateId: gate.id, presetIds })} />}

      {breakdown && Breakdown && (
        <div className="mt-3 min-w-0">
          <Breakdown card={breakdown} message={msg} studio={studio} compact />
        </div>
      )}

      {open ? (
        <div className="mt-3.5 flex flex-wrap gap-2">
          <PrimaryButton
            id={approveId}
            // Grows (never clips) when a usage-terms price makes the label longer on a phone.
            className="tap-target !h-auto min-h-9 max-w-full py-1.5 text-center coarse:min-h-11"
            busy={isPending('approve')}
            disabled={deciding}
            aria-label={host?.approveSpoken}
            onClick={() => void run('approve', approve())}
          >
            {host?.approveLabel ?? `Approve · ${cost.governed ? cost.approx(gate.estimateUsd) : cost.exact(gate.estimateUsd)}`}
          </PrimaryButton>
          {host?.alternative && (
            <GhostButton
              className="tap-target !h-auto min-h-9 max-w-full py-1.5 text-center coarse:min-h-11"
              busy={isPending('alternative')}
              disabled={deciding}
              aria-label={host.alternative.spoken}
              onClick={() => void run('alternative', host.alternative!.action)}
            >
              {host.alternative.label}
            </GhostButton>
          )}
          <GhostButton className="tap-target" busy={isPending('decline')} disabled={deciding} onClick={() => void run('decline', { type: 'decline_gate', gateId: gate.id })}>
            Not now
          </GhostButton>
        </div>
      ) : gate.status === 'approved' ? (
        <p className={`mt-3 flex items-center gap-1.5 text-[12.5px] font-medium ${TONE_TEXT.success}`}>
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden /> {approvedCopy(gate)}
        </p>
      ) : (
        <p className="mt-3 flex items-center gap-1.5 text-[12.5px] text-[var(--ds-muted)]">
          <CircleSlash className="h-4 w-4 shrink-0" aria-hidden />{' '}
          {(stamp && stamp.status !== 'approved' ? gateClosedCopy(stamp, cost, true) : null) ??
            (gate.closedReason === 'nothing_to_draw' ? 'Nothing left to draw. Nothing was spent.' : 'Not now. Nothing was spent.')}
        </p>
      )}
    </CardShell>
  );
};
