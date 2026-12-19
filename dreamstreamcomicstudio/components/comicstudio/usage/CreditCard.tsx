// The `credit` conversation card (docs/features/credit-safety.md): money is why a paid step did not run.
//
//   stopped  a run reached a key with no credit part-way: what was drawn, that the rest was not started and cost
//            nothing, and what to do — Top up (the provider's own page), Switch key (Settings → API keys), and
//            Draw the rest once that is done (priced fresh for exactly what did not start).
//   short    a paid step would not fit what is left: what it needs, what is left, Top up / Switch key, and
//            Draw what fits (the leading pages whose quote fits) where that makes sense.
//
// Who pays decides the words. Own key: real dollars (the person's own provider balance). DreamStream's allowance:
// percentages and plain words only — what is left and what the step needs are stored as shares of the usage, and the
// price of the spend it offers again goes through the viewer's cost format. There is no self-serve top-up for the
// allowance, so "Ask for a top-up" writes to support. Ink on paper throughout: no colour on or beside a price or a
// control that spends.
//
// A young creator (an under-13 account, or a young age said in this comic; owner decision #3) on the allowance reads
// only "Ask a grown-up for more": no top-up request, no own key, no credit. Draw what fits stays (it spends nothing new).

import React, { useMemo } from 'react';
import { ExternalLink, KeyRound, Mail, Wallet } from 'lucide-react';
import { youngCreatorOf } from '../../../shared/comic/capabilities';
import { creditProviderName, creditShareWords, type CreditCard as CreditCardData, type CreditKey } from '../../../shared/comic/credit';
import { youngPersonIn } from '../../../shared/comic/voiceDoc';
import { getProviderDef } from '../../../shared/providers';
import { readingAge } from '../../../services/keyBalance';
import { SUPPORT_EMAIL } from '../../legal/contacts';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, HAIRLINE, INK, MUTED, RADIUS_CONTROL, TRANSITION } from '../../chat/studioDesign';
import type { CardProps } from '../extensions';
import { costFormat, useCostFormat } from '../conversation/cost';
import { DOLLAR_CONTEXT } from '../../../services/costDisplay';
import { useAction } from '../conversation/cards/useAction';
import { CardShell, GhostButton } from '../conversation/ui';
import { useBuyLinks } from '../../../services/appBridge';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Every own key the card is about, in order (one, or both when the run moved to the other key and that one ran out too). */
const keysOf = (card: CreditCardData): CreditKey[] =>
  card.keys?.length ? card.keys : [{ provider: card.provider ?? 'openrouter', ...(card.noQuota ? { noQuota: true } : {}) }];

/** "Your OpenRouter key ran out of credit" · "Your OpenRouter and Gemini keys ran out of credit" · mixed reasons. */
const stoppedTitle = (keys: CreditKey[]): string => {
  const names = keys.map((k) => creditProviderName(k.provider));
  if (keys.length === 1) return keys[0].noQuota ? `Your ${names[0]} key has no image quota` : `Your ${names[0]} key ran out of credit`;
  if (keys.every((k) => k.noQuota)) return `Your ${names.join(' and ')} keys have no image quota`;
  if (keys.every((k) => !k.noQuota)) return `Your ${names.join(' and ')} keys ran out of credit`;
  return 'Neither of your keys can draw right now';
};

/** The mailto behind a governed person's "Ask for a top-up" (support reads it; no account detail is prefilled). */
export const TOP_UP_REQUEST_HREF = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Comic Studio: more usage, please')}`;

export interface CreditWords {
  title: string;
  body: string;
  /** A quieter line: when the provider reported the balance. */
  detail?: string;
  /** "Switch key" (own key) · "Use my own key" (the allowance) · null: no key button (a young creator). */
  keyLabel: string | null;
}

export interface CreditWordsOptions {
  /** A young creator: the allowance reads "Ask a grown-up for more" and offers no top-up and no own key. */
  young?: boolean;
}

/** Own-key money is the person's own dollars, printed by the studio's one format (conversation/cost.ts). */
const OWN = costFormat(DOLLAR_CONTEXT);

/** The card's words (pure). Own-key amounts are dollars; the allowance is only ever a share of the usage. */
export function creditWords(card: CreditCardData, now: number = Date.now(), opts: CreditWordsOptions = {}): CreditWords {
  const provider = creditProviderName(card.provider);
  const own = card.payer === 'own_key';
  const young = !own && opts.young === true;
  const keyLabel = own ? 'Switch key' : young ? null : 'Use my own key';
  if (card.reason === 'stopped') {
    const drawn = card.drawn ?? 0;
    const rest = card.notStarted ?? 0;
    const counts = [
      drawn ? `${plural(drawn, 'picture')} ${drawn === 1 ? 'was' : 'were'} drawn first.` : '',
      rest ? `${plural(rest, 'picture')} ${rest === 1 ? 'wasn’t' : 'weren’t'} started and cost nothing.` : ''
    ]
      .filter(Boolean)
      .join(' ');
    if (!own) {
      return {
        title: 'Drawing paused',
        body: `DreamStream’s drawing service ran out of capacity, so I stopped before the rest of this run. ${counts} Nothing more was used from your usage. ${young ? 'Try again later.' : 'Try again later, or use your own key.'}`
          .replace(/\s+/g, ' ')
          .trim(),
        keyLabel
      };
    }
    const keys = keysOf(card);
    if (keys.length > 1) {
      // Both of the person's keys were refused: say what each one needs.
      const why = keys
        .map((k) => `your ${creditProviderName(k.provider)} key ${k.noQuota ? 'has no image quota (its Google project has no billing)' : 'ran out of credit'}`)
        .join(' and ');
      const fixes = keys.map((k) => (k.noQuota ? 'turn on billing for that Google project' : `top up ${creditProviderName(k.provider)}`)).join(' or ');
      return {
        title: stoppedTitle(keys),
        body: `I stopped before the rest of this run: ${why}. ${counts} ${fixes.charAt(0).toUpperCase()}${fixes.slice(1)}, or switch key in Settings, then draw the rest.`
          .replace(/\s+/g, ' ')
          .trim(),
        keyLabel
      };
    }
    const todo = card.noQuota
      ? `Turn on billing for that key’s Google project, or switch key in Settings, then draw the rest.`
      : `Top up ${provider} (or raise the key’s spending limit), or switch key in Settings, then draw the rest.`;
    return {
      title: stoppedTitle(keys),
      body: `I stopped before the rest of this run. ${counts} ${todo}`.replace(/\s+/g, ' ').trim(),
      keyLabel
    };
  }
  // "It needs ≈ $0.21 for pages 1–3": reads right for one picture or many ("the cover", "an edit of page 2").
  const forWhat = card.what ? ` for ${card.what}` : '';
  // The figure left already sets aside what this comic is drawing right now.
  const after = card.held ? ' after what’s drawing now' : '';
  if (own) {
    const need = typeof card.needUsd === 'number' && card.needUsd > 0 ? OWN.approx(card.needUsd) : 'more than is left';
    const left = typeof card.leftUsd === 'number' ? OWN.exact(card.leftUsd) : 'too little';
    return {
      title: 'Not enough credit',
      body: `It needs ${need}${forWhat}, and your ${provider} key has ${left} left${after}. Nothing was started or charged.`,
      ...(typeof card.checkedAt === 'number' ? { detail: `${provider} reported the balance ${readingAge(card.checkedAt, now)}.` } : {}),
      keyLabel
    };
  }
  const leftPct = card.leftPct ?? 0;
  if (young) {
    return {
      title: leftPct > 0 ? 'Not enough drawing time' : 'Drawing time is used up',
      body: `There is not enough drawing time left${forWhat || ' for this'}. Nothing was started. Ask a grown-up for more.`,
      keyLabel
    };
  }
  const need = typeof card.needPct === 'number' ? `about ${creditShareWords(card.needPct)} of your usage` : 'more of your usage than is left';
  const left = leftPct > 0 ? `${creditShareWords(leftPct)} is left${after}` : `none is left${after}`;
  return {
    title: 'Not enough credit',
    body: `It needs ${need}${forWhat}, and ${left}. Nothing was started. Ask for a top-up, or use your own key.`,
    keyLabel
  };
}

const LINK_BUTTON = cn(
  'inline-flex h-8 items-center justify-center gap-1.5 bg-[var(--ds-surface-soft)] px-3 text-[12px] font-medium hover:bg-[var(--ds-hover)] coarse:h-11 coarse:px-3.5',
  HAIRLINE,
  RADIUS_CONTROL,
  INK,
  TRANSITION,
  FOCUS_RING
);

export const CreditCardView: React.FC<CardProps<CreditCardData>> = ({ card, studio }) => {
  const own = card?.payer === 'own_key';
  // Own-key amounts are the person's own money: dollars. The allowance's prices follow the viewer (governed: usage words).
  const viewerCost = useCostFormat(studio);
  const ownCost = useCostFormat({ byok: true });
  // Inside the iOS app a top-up link shows only where the app allows a link out to buy (a v2 app's canBuyLink, a v1
  // app's buyOnWeb; owner decision 27), and never to a viewer on DreamStream's allowance, whatever the app says; the app
  // opens it in the browser. On the web nothing changes.
  const buyLinks = useBuyLinks(viewerCost.governed);
  const { run, isPending } = useAction(studio.act);
  const youngCreator = youngCreatorOf(studio.caps);
  const young = useMemo(() => !own && youngPersonIn(youngCreator, studio.doc), [own, youngCreator, studio.doc]);
  if (!card || card.type !== 'credit') return null;
  const cost = own ? ownCost : viewerCost;
  const words = creditWords(card, Date.now(), { young });
  // Own key: one Top up per key that ran out of credit (a key with no image quota needs billing turned on, which its
  // provider page also is); named when there are two. The allowance has no self-serve top-up: ask support.
  const keys = own ? keysOf(card) : [];
  const fundLinks = (buyLinks ? keys : [])
    .map((k) => ({ provider: k.provider, href: getProviderDef(k.provider)?.fundsUrl ?? null }))
    .filter((k): k is { provider: CreditKey['provider']; href: string } => !!k.href);
  const offer = card.reason === 'short' ? card.fits : card.rest;
  const offerLabel = card.reason === 'short' && card.fits ? `Draw what fits · ${plural(card.fits.pages, 'page')}` : 'Draw the rest';
  const askSupport = !own && !young && card.reason === 'short';
  const hasWays = fundLinks.length > 0 || askSupport || !!words.keyLabel || !!offer;
  return (
    <CardShell title={words.title} icon={<Wallet className="h-4 w-4" aria-hidden />} aria-label={words.title} className="min-w-0">
      <div className="min-w-0 space-y-3" data-card="credit">
        <p className="text-[13.5px] leading-relaxed text-[var(--ds-ink)] [overflow-wrap:anywhere]">{words.body}</p>
        {words.detail && <p className={cn('text-[11.5px] [overflow-wrap:anywhere]', MUTED)}>{words.detail}</p>}
        {hasWays && (
          <div className="flex min-w-0 flex-wrap gap-2" role="group" aria-label="Ways to continue">
            {fundLinks.map((link) => (
              <a key={link.provider} href={link.href} target="_blank" rel="noreferrer" className={LINK_BUTTON}>
                {fundLinks.length > 1 ? `Top up ${creditProviderName(link.provider)}` : 'Top up'}
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                <span className="sr-only">(opens {link.provider === 'gemini' ? 'Google AI Studio' : 'OpenRouter'} in a new tab)</span>
              </a>
            ))}
            {askSupport && (
              <a href={TOP_UP_REQUEST_HREF} className={LINK_BUTTON}>
                <Mail className="h-3.5 w-3.5" aria-hidden />
                Ask for a top-up
                <span className="sr-only">(writes to {SUPPORT_EMAIL})</span>
              </a>
            )}
            {words.keyLabel && (
              <GhostButton size="sm" onClick={() => studio.runClientAction({ type: 'open_settings', section: 'keys' })}>
                <KeyRound className="h-3.5 w-3.5" aria-hidden /> {words.keyLabel}
              </GhostButton>
            )}
            {offer && (
              <GhostButton size="sm" busy={isPending('offer')} keepFocusWhileBusy onClick={() => void run('offer', offer.action)}>
                {offerLabel} · <span className="tabular-nums">{cost.approx(offer.usd)}</span>
              </GhostButton>
            )}
          </div>
        )}
      </div>
    </CardShell>
  );
};

export default CreditCardView;
