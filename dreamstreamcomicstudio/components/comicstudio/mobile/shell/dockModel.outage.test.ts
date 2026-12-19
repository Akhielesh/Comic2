// @vitest-environment node
// The Director Dock never shows money (dr-dock): the outage reply the server really writes (outageWords.ts
// outageReplyLine), in a dollar format and in a governed person's usage words, never lands on the dock as a sentence
// with a price, a charge or a money word in it. Synthetic cards only.
import { describe, expect, it } from 'vitest';
import type { Card } from '../../../../shared/comic/doc';
import { outageReplyLine } from '../../../../server/src/comic/outageWords';
import { DOLLAR_VIEW, costFormatter } from '../../../../server/src/comic/costText';
import { makeSampleDoc } from '../../conversation/testing/fixtures';
import { DOCK_REPLIED_LINE, lastDirectorSentence } from './dockModel';

type OutageCard = Extract<Card, { type: 'model_outage' }>;

const card = (over: Partial<OutageCard> = {}): OutageCard => ({
  type: 'model_outage',
  id: 'card_out_1',
  modelId: 'nano-banana-2.1',
  options: [
    { kind: 'wait_and_retry' },
    { kind: 'switch_model', modelId: 'nano-banana-pro', nickname: 'Nano Banana Pro', usdPerImage: 0.1747, consistency: 'same_family', redrawCount: 6, redrawUsd: 1.0675 }
  ],
  origin: 'preflight',
  ...over
});

const FORMATS = { dollars: costFormatter(DOLLAR_VIEW), governed: costFormatter({ governed: true, pctPerUsd: 40 }) };
/** Every money word a sentence on the dock must not carry. */
const MONEY_WORDS = /[$€£¥]|%|\bcents?\b|\bdollars?\b|\busage\b|\bcredits?\b|\bcharg|\bcosts?\b|\bpaid\b|\bspen[dt]\b|\bprices?\b|\bfree\b|\ballowance\b/i;
const dockLineFor = (text: string) => lastDirectorSentence(makeSampleDoc({ conversation: [{ id: 'm_out', role: 'assistant', text, at: 1 }] }));

describe('the dock and the outage reply', () => {
  for (const [format, cost] of Object.entries(FORMATS)) {
    it(`never shows a money sentence of the real outage reply (${format})`, () => {
      const replies = [
        outageReplyLine(card(), cost),
        outageReplyLine(card({ options: [{ kind: 'wait_and_retry' }] }), cost),
        outageReplyLine(card({ origin: 'mid_run', chargedUsd: 0, options: [{ kind: 'wait_and_retry' }] }), cost)
      ];
      // The reply itself names the charge (and, with a switch, the price): the dock must skip those sentences.
      expect(replies[0]).toMatch(/nothing was charged/);
      for (const reply of replies) {
        const line = dockLineFor(reply);
        expect(line).not.toMatch(MONEY_WORDS);
        expect(line).toBe(DOCK_REPLIED_LINE);
      }
    });
  }

  it('an outage line with no money claim and no options still shows on the dock', () => {
    const reply = outageReplyLine(card({ origin: undefined, options: [] }), FORMATS.dollars);
    expect(dockLineFor(reply)).toBe("Nano Banana 2.1 isn't drawing right now, so I paused.");
  });

  it('skips a sentence with any money word, keeping the one before it', () => {
    for (const money of ['Nothing was charged.', 'That costs a little.', 'You paid for two pages.', 'It spent most of the budget.', 'The price stays the same.', 'Waiting is free.', 'Your allowance resets soon.']) {
      expect(dockLineFor(`Page 2 is drawn. ${money}`)).toBe('Page 2 is drawn.');
    }
    // Words that only contain one ("costume", "freedom") are not money words.
    expect(dockLineFor('Page 2 is drawn. Maya keeps her costume.')).toBe('Maya keeps her costume.');
    expect(dockLineFor('Page 2 is drawn. The bird flies to freedom.')).toBe('The bird flies to freedom.');
  });
});
