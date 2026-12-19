// The words the Director says about a paused run (reliability.md §2): the outage card's options with their real prices,
// its history line and the honest paused reply. Pure and light (shared modules and the cost formatter's type only), so the
// reply guard (tools/models.ts) and the phone dock's money check (components/comicstudio/mobile/shell) read one wording.

import type { Card } from '../../../shared/comic/doc.js';
import { getImageModel } from '../../../shared/comic/models.js';
import type { OutageOption } from '../../../shared/comic/modelHealth.js';
import type { CostFormatter } from './costText.js';

type OutageCard = Extract<Card, { type: 'model_outage' }>;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);
const lower1 = (s: string) => (s ? s[0].toLowerCase() + s.slice(1) : s);

const OUTAGE_KIND_WORDS: Record<OutageOption['kind'], string> = {
  wait_and_retry: 'wait and retry',
  other_route: 'the same model on another route',
  switch_model: 'switch model',
  add_key: 'add a key'
};

const outageInputCostNote = (modelId: string): string => getImageModel(modelId)?.tokenRateCeilings ? ' (input costs vary)' : '';

/** The outage card's options in words, with their real prices (worded for this user). */
export const outageOptionWords = (options: readonly OutageOption[], c: CostFormatter): string[] =>
  options.slice(0, 4).map((o) => {
    if (o.kind === 'wait_and_retry') return `wait and retry (free${o.etaHint ? `, ${o.etaHint}` : ''})`;
    if (o.kind === 'other_route') return `${o.label} (same model)`;
    if (o.kind === 'add_key') return o.label;
    return `${o.nickname} ${c.approx(o.usdPerImage)} per image${outageInputCostNote(o.modelId)} (redraw ${plural(o.redrawCount, 'image')} ≈ ${c(o.redrawUsd).replace(/^≈\s?/, '')}; ${o.consistency === 'same_family' ? 'same family' : 'a different look'})`;
  });

/** History line for a model_outage card (no prices: the DOC SUMMARY words those for this user). */
export const outageCardText = (card: OutageCard): string => {
  const name = getImageModel(card.modelId)?.nickname ?? card.modelId;
  const what = card.origin === 'preflight' ? 'nothing started, nothing charged' : card.origin === 'mid_run' ? 'a run stopped part-way' : 'not drawing';
  const kinds = [...new Set(card.options.map((o) => (o.kind === 'switch_model' ? `switch to ${o.nickname}` : OUTAGE_KIND_WORDS[o.kind])))];
  // The creator's "Wait and retry" (dr-resume): what the studio will do or did by itself, so the Director never offers it
  // again or claims a run it did not see start.
  const wait = card.wait;
  const waitWords =
    wait?.state === 'waiting'
      ? `; the creator chose to wait: it starts once, by itself, on their next visit or request after ${name} is back`
      : wait?.state === 'started'
        ? `; it started again by itself once ${name} was back`
        : wait?.state === 'refused'
          ? '; the retry did not start (its own message says why)'
          : wait?.state === 'expired'
            ? '; the wait ended after a day, nothing started'
            : '';
  return `[paused: ${name} — ${what}; options offered: ${kinds.join(' / ') || 'none'}${waitWords}]`;
};

/** The honest line for a run the studio paused (reliability.md §2: never claims a start; options in words). */
export function outageReplyLine(card: OutageCard, c: CostFormatter, reason?: string): string {
  const name = getImageModel(card.modelId)?.nickname ?? card.modelId;
  const money =
    card.origin === 'preflight'
      ? ' — nothing was started and nothing was charged'
      : card.origin === 'mid_run' && card.chargedUsd === 0
        ? " — the part that didn't draw wasn't charged"
        : '';
  const head = `${name} isn't drawing right now${reason ? ` (${clip(reason, 90)})` : ''}, so I paused${money}.`;
  const ways: string[] = [];
  for (const o of card.options) {
    // No ETA here: nothing starts on a clock (dr-resume), so "about 2 min" would read as a start time it is not.
    if (o.kind === 'wait_and_retry') ways.push(`tap “Wait and retry” and it starts once, by itself, the next time you open or use this comic after it's back, even if you close this page (free to wait)`);
    else if (o.kind === 'other_route') ways.push(`use ${lower1(o.label)} (same model, same look)`);
    else if (o.kind === 'add_key') ways.push(lower1(o.label));
    else if (o.kind === 'switch_model') {
      ways.push(
        `switch to ${o.nickname} (${c.approx(o.usdPerImage)} per image${outageInputCostNote(o.modelId)}${o.redrawCount ? `; redrawing ${plural(o.redrawCount, 'image')} to match ≈ ${c(o.redrawUsd).replace(/^≈\s?/, '')}` : ''} — character consistency can be affected)`
      );
    }
  }
  if (!ways.length) return head;
  const said = ways.slice(0, 3);
  return `${head} You can ${said.length === 1 ? said[0] : `${said.slice(0, -1).join(', ')}, or ${said[said.length - 1]}`}.`;
}
