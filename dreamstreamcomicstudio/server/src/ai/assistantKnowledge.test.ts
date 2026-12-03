// code-chat-assistant-stale-knowledge + code-chat-assistant-dollars: the assistant's product knowledge goes into every
// system prompt. It used to teach a CT-to-dollar rate ("10,000 CT equals $1.00"), "CT + USD settlement" and the retired
// classic wizard (paste a script, run analysis, choose layout, check estimated CT, generate panels). It now speaks in
// shares of the included usage and walks the Comic Director flow.
import { describe, expect, it } from 'vitest';
import { PUBLIC_FAQ_ENTRIES, PUBLIC_SETUP_STEPS, buildPublicKnowledgeBlock } from './assistantKnowledge.js';

describe('assistant product knowledge', () => {
  const block = buildPublicKnowledgeBlock();

  it('names no money amount, currency, CT figure or rate', () => {
    expect(block).not.toMatch(/\$|¢|\bUSD\b|\bdollars?\b|\bcents?\b/i);
    expect(block).not.toMatch(/\bCT\b|Comic Tokens?/);
    expect(block).not.toMatch(/\d[\d,]*\s*(?:CT|tokens?)\b/i);
    // Billing is off in production: no payment processor, stored payment methods, packs or checkout to point at.
    expect(block).not.toMatch(/settlement|credit packs?|checkout|Stripe|stored payment/i);
  });

  it('walks the Director flow, not the classic wizard', () => {
    const steps = PUBLIC_SETUP_STEPS.join('\n');
    for (const word of ['Comic Director', 'page plan', 'Approve the drawing estimate', 'reader', 'Share sheet', 'Draft it for me']) expect(steps).toContain(word);
    expect(steps).not.toMatch(/run analysis|choose layout|generate panels|estimated CT|wallet/i);
    // The approval comes before drawing, and the plan before the approval.
    const at = (s: string) => PUBLIC_SETUP_STEPS.findIndex((step) => step.includes(s));
    expect(at('page plan')).toBeLessThan(at('Approve'));
    expect(at('Approve')).toBeLessThan(at('pages draw'));
  });

  it('answers usage questions in shares: percent left, a share before a paid step, what to do when it runs out', () => {
    const faq = PUBLIC_FAQ_ENTRIES.map((e) => `${e.question} ${e.answer}`).join('\n');
    expect(faq).toMatch(/percent left/);
    expect(faq).toContain('≈2% of your usage');
    expect(faq).toMatch(/top-up/);
    expect(faq).toMatch(/Settings → API keys/);
    expect(block).toContain('How to make a comic');
  });

  it("sends an owner to the download their own reader has (Share & export → PDF), and a link's readers to its Download menu", () => {
    const download = PUBLIC_FAQ_ENTRIES.find((e) => /download/i.test(e.question))!.answer;
    expect(download).toContain('Share & export');
    expect(download).toMatch(/\bPDF\b/);
    expect(download).toMatch(/Download menu/);
    expect(download).toMatch(/read-only/);
    // The owner's studio reader has no "More" menu; the old answer sent people to one.
    expect(download).not.toMatch(/More →/);
  });
});
