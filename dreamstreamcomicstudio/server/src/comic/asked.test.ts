// @vitest-environment node
// The Director never asks the same thing twice in one comic (asked.ts), whatever words it uses. Synthetic docs only.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, type Card, type ComicDoc, type Msg } from '../../../shared/comic/doc.js';
import { askedBeforeLine, askedQuestions, repeatAskRefusal, sameQuestion } from './asked.js';
import { summarizeDocForDirector } from './director.js';
import { newSession, testContext } from './orchestrator.fakes.js';
import { buildDirectorTools, createDirectorTurn } from './tools.js';

const GROW = 'To grow this to 16 pages and keep your drawn art, shall we re-plan the 16-page layout now?';
const ask = (id: string, question: string, labels: string[], over: Record<string, unknown> = {}): Card =>
  ({ type: 'options', id, question, choices: labels.map((label, i) => ({ id: `${id}_${i}`, label })), allowCustom: true, ...over }) as Card;
const said = (id: string, text: string, at: number): Msg => ({ id, role: 'user', text, at });
const reply = (id: string, at: number, cards: Card[], over: Partial<Msg> = {}): Msg => ({ id, role: 'assistant', text: 'Here.', at, cards, ...over });
const docOf = (conversation: Msg[]): ComicDoc => ({ ...createEmptyDoc('p1'), conversation });

const LABELS = ['Re-plan the layout', 'Add the pages one at a time', 'Keep it at 12 pages'];
const answered = docOf([said('u1', 'more pages', 1), reply('a1', 2, [ask('c1', GROW, LABELS, { answered: ['c1_2'] })]), said('u2', 'Keep it at 12 pages', 3), reply('a2', 4, []), said('u3', 'translate it to Spanish', 5)]);
const passed = docOf([said('u1', 'more pages', 1), reply('a1', 2, [ask('c1', GROW, LABELS)]), said('u2', 'draw the cover again', 3), reply('a2', 4, []), said('u3', 'thanks', 5)]);
const declined = docOf([said('u1', 'more pages', 1), reply('a1', 2, [ask('c1', GROW, LABELS)], { closedAsks: { c1: { how: 'not_now', at: 3 } } }), said('u2', 'draw the cover again', 4)]);

describe('what was asked before', () => {
  it('reads each question and how it ended from the conversation alone', () => {
    expect(askedQuestions(answered)).toEqual([{ question: GROW, labels: LABELS, answered: ['Keep it at 12 pages'], declined: false, current: false }]);
    expect(askedQuestions(passed)[0]).toMatchObject({ answered: [], declined: false, current: false });
    expect(askedQuestions(declined)[0]).toMatchObject({ answered: [], declined: true, current: true });
    // A Picked-for-you card asked nothing.
    expect(askedQuestions(docOf([reply('a1', 1, [ask('c1', 'Which look?', ['Ink', 'Paint'], { blocking: false, picked: 'c1_0' })])]))).toEqual([]);
  });

  it('one line of the DOC SUMMARY names the settled ones and how they ended', () => {
    expect(askedBeforeLine(docOf([said('u1', 'hi', 1)]))).toBe('');
    expect(askedBeforeLine(answered)).toMatch(/^ASKED BEFORE \(settled; never ask again.*\): "To grow this to 16 pages.*" they chose "Keep it at 12 pages"$/);
    expect(askedBeforeLine(passed)).toMatch(/they moved on without answering$/);
    expect(summarizeDocForDirector(answered, false, [], { userText: 'thanks' })).toContain('ASKED BEFORE');
    // The question they may be answering right now, in their own words, stands in the history as asked.
    expect(askedBeforeLine(docOf([reply('a1', 1, [ask('c1', GROW, LABELS)]), said('u1', 'yes, go for it', 2)]))).toBe('');
  });
});

describe('the same question in other words', () => {
  const q = (question: string, labels: string[] = []) => ({ question, labels });

  it.each([
    ['the same words', q(GROW), q('To grow this to 16 pages and keep your drawn art, shall we re-plan the 16-page layout now?')],
    ['another order and tense', q('Which style should the cover use?'), q('What style do you want to use for the cover?')],
    ['asked shorter', q(GROW, LABELS), q('Want me to plan the 16-page layout?', ['Plan the layout', 'Keep it at 12 pages'])],
    ['the same choices about the same thing', q('How long should the comic be, in pages?', ['8 pages', '12 pages', '16 pages']), q('How many pages do you want?', ['12 pages', '16 pages'])]
  ])('%s', (_name, a, b) => {
    expect(sameQuestion(a, b)).toBe(true);
    expect(sameQuestion(b, a)).toBe(true);
  });

  it.each([
    ['another subject', q('Which style should the cover use?', ['Ink', 'Paint']), q('Who tells the story?', ['Maya', 'A narrator'])],
    ['the same frame about another thing', q('Which style for the cover?'), q('Which style for the pages?')],
    ['two story questions', q('How does Maya get into the vault?', ['The roof', 'The front door']), q('Who catches Maya at the end?', ['Nobody', 'The guard'])],
    ['pages alone never match', q('How many panels on page 4?', ['3', '5']), q('How many pages, 4 or 8?', ['4 pages', '8 pages'])]
  ])('is not: %s', (_name, a, b) => {
    expect(sameQuestion(a, b)).toBe(false);
  });
});

describe('ask_user refuses a repeat', () => {
  const again = 'Want me to plan the 16-page layout?';
  const labels = ['Plan the layout', 'Keep it at 12 pages'];

  it('after an answer, after they moved on and after "Not now", in later turns too', () => {
    expect(repeatAskRefusal(answered, again, labels, 'thanks')).toMatch(/You already asked "To grow this.*they chose "Keep it at 12 pages"\. Never ask it again.*Go by that answer/);
    expect(repeatAskRefusal(passed, again, labels, 'thanks')).toMatch(/they moved on without answering.*Take the choice that costs nothing and can be undone/);
    expect(repeatAskRefusal(declined, again, labels, 'draw the cover again')).toMatch(/they said not now/);
    expect(repeatAskRefusal(answered, 'Who tells the story?', ['Maya', 'A narrator'], 'thanks')).toBeUndefined();
  });

  it('but the person may bring it up, or ask back about the question just put to them', () => {
    expect(repeatAskRefusal(passed, again, labels, 'let us do the new layout after all')).toBeUndefined();
    expect(repeatAskRefusal(passed, again, labels, 'make it 16 pages')).toBeUndefined();
    const justAsked = docOf([reply('a1', 1, [ask('c1', GROW, LABELS)]), said('u1', "what's the difference?", 2)]);
    expect(repeatAskRefusal(justAsked, again, labels, "what's the difference?")).toBeUndefined();
    expect(repeatAskRefusal(justAsked, again, labels, 'hmm')).toMatch(/You already asked/);
  });

  it('through the tool: no card, and the turn goes on', async () => {
    const ctx = testContext(newSession(passed));
    const turn = createDirectorTurn({ userText: 'thanks' });
    const tool = buildDirectorTools(ctx, turn).find((t) => t.spec.function.name === 'ask_user')!;
    expect(await tool.execute({ question: again, options: labels.map((label) => ({ label })) })).toMatch(/^Error: You already asked/);
    expect(turn.cards).toEqual([]);
    expect(turn.askedUser).toBe(false);
    expect(await tool.execute({ question: 'Who tells the story?', options: [{ label: 'Maya' }, { label: 'A narrator' }] })).toMatch(/^Asked/);
  });
});
