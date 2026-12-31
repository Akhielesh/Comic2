// @vitest-environment node
// One calm reply, held as a rule (docs/features/comic-studio-v4.md § One calm reply). Invented comics go through whole
// turns and runs in every voice, for people who see dollars and people who see a share of their usage; then every reply
// the chat holds is read the way a person meets it:
//   - at most four blocks: the words, one card (or an approval beside its question), the chips, the receipt;
//   - at most one Approve or question to answer;
//   - no sentence twice, no price in the words beside a card that shows one;
//   - no long dash, and none of the studio's workshop words.
// No network, no paid call.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { chipPolicy, isBlockingCard } from '../../../shared/comic/chipPolicy.js';
import { createEmptyDoc, emptyRender, type Card, type ComicDoc, type Msg } from '../../../shared/comic/doc.js';
import { approvalPrices } from './replyEnd.js';
import { withoutRepeats } from '../../../shared/comic/replyShape.js';
import { VOICE_CHOICES, type Voice } from '../../../shared/comic/voice.js';
import { costFormatterFor } from './costText.js';
import { runDirectorTurn } from './director.js';
import { JOB_TIMINGS, startAction } from './jobs.js';
import { newSession, plannedDoc, scriptedLlm, testContext, type ScriptStep, type TestContext } from './orchestrator.fakes.js';
import type { StudioSession } from './session.js';
import { analyzePageRender } from './vision.js';

vi.mock('./vision.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./vision.js')>();
  return { ...actual, analyzePageRender: vi.fn() };
});

const T0 = 1_700_000_000_000;
const PEOPLE: [string, StudioCaps][] = [
  ['dollars', { ...DEFAULT_CAPS, simple: true }],
  ['a share of usage', { ...DEFAULT_CAPS, simple: true, usage: { governed: true, pctLeft: 50, exhausted: false, pctPerStandardPage: 1 } }]
];

beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  JOB_TIMINGS.saveRetryMs = 0;
  JOB_TIMINGS.turnLockWaitMs = 20;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(analyzePageRender).mockResolvedValue({ qc: { score: 0.95, issues: [], checkedAt: 1 }, balloons: [], model: 'vision-x' });
});
afterEach(() => vi.restoreAllMocks());

/** Words that belong to the workshop, never to a person. */
const WORKSHOP = /\b(?:sheets?|render(?:s|ed|ing)?|gates?|breakdowns?|tokens?|locked?|locks|plan of work)\b/i;
const MONEY = /\$\s?\d|\d%\s+of\s+your\s+usage|a little of your usage/i;

/** What is wrong with one reply as the chat shows it ([] when it is calm). */
const problemsOf = (msg: Msg, doc: ComicDoc, voice: Voice, caps: StudioCaps): string[] => {
  const out: string[] = [];
  const cards = (msg.cards ?? []) as Card[];
  const words = [msg.text, msg.more].filter(Boolean).join(' ');
  const chips = chipPolicy(msg.nextSteps ?? [], { voice, cards, doc });
  const blocks = (words ? 1 : 0) + cards.length + (chips.length ? 1 : 0) + (msg.receipt ? 1 : 0);
  if (blocks > 4) out.push(`${blocks} blocks: ${cards.map((c) => c.type).join(', ')}`);
  const waiting = cards.filter((c) => isBlockingCard(c, doc));
  if (waiting.length > 1) out.push(`${waiting.length} things to answer: ${waiting.map((c) => c.type).join(', ')}`);
  if (chips.length > 2) out.push(`${chips.length} chips`);
  if (withoutRepeats(words) !== words.trim()) out.push(`said twice: ${words}`);
  const cost = costFormatterFor({ caps });
  if (approvalPrices(cards, doc, cost).length && MONEY.test(words)) out.push(`the price in the words and on the card: ${words}`);
  const said = [msg.text, msg.more ?? '', ...chips.map((c) => c.label), ...cards.flatMap((c) => (c.type === 'notice' ? [c.text] : c.type === 'renders' ? [c.label] : c.type === 'options' ? [c.question] : []))];
  for (const s of said) {
    if (s.includes('—')) out.push(`a long dash: ${s}`);
    const workshop = WORKSHOP.exec(s);
    if (workshop) out.push(`"${workshop[0]}": ${s}`);
  }
  return out;
};

const calm = (session: StudioSession, voice: Voice, caps: StudioCaps) => {
  const replies = session.doc.conversation.filter((m) => m.role === 'assistant');
  expect(replies.length).toBeGreaterThan(0);
  for (const m of replies) expect(problemsOf(m, session.doc, voice, caps), m.text).toEqual([]);
  return replies;
};

const call = (name: string, args: unknown, i = 0): ScriptStep => ({ text: '', toolCalls: [{ id: `t${i}`, name, arguments: JSON.stringify(args) }] });
const inVoice = (doc: ComicDoc, voice: Voice): ComicDoc => ({ ...doc, settings: { ...doc.settings, voice: voice as never } });
const withSheets = (doc: ComicDoc): ComicDoc => {
  doc.cast.forEach((c) => (c.sheet = { ...emptyRender(), status: 'ready', asset: { path: `${c.id}.webp`, source: 'generated', at: 1 } }));
  return doc;
};
const turn = async (session: StudioSession, caps: StudioCaps, text: string, steps: ScriptStep[], hint?: TestContext['hint']) => {
  const ctx = testContext(session, { llm: scriptedLlm({ director: steps }), caps });
  if (hint) ctx.hint = hint;
  await runDirectorTurn(ctx, { text, attachments: [] });
  await ctx.settled();
  return ctx;
};
const phone: TestContext['hint'] = { surface: 'phone', input: 'touch', viewing: 'chat', start: 'simple' };

describe.each(PEOPLE)('for people who see %s', (_who, caps) => {
  describe.each(VOICE_CHOICES.map((v) => [v]))('in the %s voice', (voice) => {
    it('the first answer, an answer that changes nothing, and one that only changed something', async () => {
      const session = newSession(inVoice(createEmptyDoc('g1', 'Untitled comic', T0), voice));
      await turn(session, caps, 'a mole who wants to see the sea', [
        call('update_brief', { premise: 'A mole digs a tunnel to the sea.' }),
        { text: 'A mole digs all night to see the sea. He comes up in a sandcastle, and a crab lets him stay. A mole digs all night to see the sea.' }
      ], phone);
      await turn(session, caps, 'is it sad?', [{ text: 'It is gentle, not sad.' }]);
      await turn(session, caps, 'call it Salt and Soil', [call('update_brief', { title: 'Salt and Soil' }), { text: '' }]);
      expect(calm(session, voice, caps).length).toBeGreaterThanOrEqual(3);
    });

    it('a cover asked for in words, and the Director’s own view', async () => {
      const session = newSession(inVoice(withSheets(plannedDoc()), voice));
      await turn(session, caps, 'draw the cover', [call('render_cover', {}), { text: 'The cover shows the harbour at dawn. It costs about $0.09.' }]);
      await turn(session, caps, 'What would you change?', [{ text: 'Two things stand out.' }]);
      calm(session, voice, caps);
    });

    it('a run of pages, one page drawn again, and a page that could not be drawn', async () => {
      const session = newSession(inVoice(withSheets(plannedDoc()), voice));
      const ctx = testContext(session, { caps });
      ctx.assetsFake.generatedSize = () => ({ w: 1000, h: 1500 });
      const ids = session.doc.pages.map((p) => p.id);
      await (await startAction(ctx, { type: 'render_pages', pageIds: ids }, { confirmed: true, origin: 'user' })).done;
      calm(session, voice, caps);
      await (await startAction(ctx, { type: 'render_pages', pageIds: [ids[0]], force: true }, { confirmed: true, origin: 'user' })).done;
      await (await startAction(ctx, { type: 'render_cover' }, { confirmed: true, origin: 'user' })).done;
      const replies = calm(session, voice, caps);
      expect(replies.at(-1)!.cards?.some((c) => c.type === 'renders')).toBe(true);
    });
  });
});

describe('the rule itself catches what it is for', () => {
  const doc = createEmptyDoc('r1', 'Salt and Soil', T0);
  const problems = (over: Partial<Msg>, d: ComicDoc = doc) => problemsOf({ id: 'a1', role: 'assistant', text: 'It is ready.', at: 1, ...over }, d, 'balanced', PEOPLE[0][1]).join('\n');
  const question = (id: string): Card => ({ type: 'options', id, question: 'Which one?', choices: [{ id: 'a', label: 'One' }, { id: 'b', label: 'Two' }] });
  it('two questions, five blocks, a sentence said twice, a long dash, workshop words', () => {
    expect(problems({})).toBe('');
    expect(problems({ cards: [question('q1'), question('q2')] })).toMatch(/2 things to answer/);
    expect(problems({ cards: [1, 2, 3, 4].map((n) => ({ type: 'notice', id: `n${n}`, tone: 'info', text: `Line ${n}.` })) })).toMatch(/5 blocks/);
    expect(problems({ text: 'The mole reached the sea. He waved. The mole reached the sea.' })).toMatch(/said twice/);
    expect(problems({ text: 'It is ready — have a look.' })).toMatch(/a long dash/);
    expect(problems({ text: 'I drew two character sheets.' })).toMatch(/"sheets"/);
  });
  it('a price said beside its own Approve', () => {
    const gate = { id: 'g', action: { type: 'render_cover' }, title: 'Draw the cover?', summary: '', estimateUsd: 0.09, imageCount: 1, model: '', createdAt: 1, status: 'open', reason: 'policy' } as ComicDoc['gate'];
    const cards: Card[] = [{ type: 'gate', id: 'c1', gateId: 'g' }];
    expect(problems({ text: 'The cover costs $0.09.', cards }, { ...doc, gate })).toMatch(/the price in the words/);
    expect(problems({ text: 'Here is the cover to approve.', cards }, { ...doc, gate })).toBe('');
  });
});
