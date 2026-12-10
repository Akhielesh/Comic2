// @vitest-environment node
// Asks less and asks well (docs/features/live-agent.md § Asking and § Picked for you; simple-creation.md § Asks):
// ask_user v2 and who may be asked, offer_choices (Picked for you), pick_option (a tap: free, no model call), the
// drawings card, "you decide", the gaps per voice and the chips per voice. Scripted model replies, fake images and
// synthetic docs only: no network, $0.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { MUST_ASK_ABOUTS, PICK_A_LOOK, chipPolicy, offersYouDecide } from '../../../shared/comic/chipPolicy.js';
import { createEmptyDoc, newId, normalizeOptionsCard, type Card, type ComicDoc, type Msg, type RefAsset } from '../../../shared/comic/doc.js';
import { tileHolds } from '../../../shared/comic/pickedTile.js';
import { voiceProfile, type Voice } from '../../../shared/comic/voice.js';
import { runDirectorTurn } from './director.js';
import { JOB_TIMINGS, nextStepsFor, startAction } from './jobs.js';
import { newSession, plannedDoc, scriptedLlm, testContext, type TestContext } from './orchestrator.fakes.js';
import { materialGaps, openQuestionsLine, YOU_DECIDE_TEXT } from './replies.js';
import { buildDirectorTools, createDirectorTurn, MUST_ASK, mustAskOf, offerChoicesTool, pickedChoiceOf, type DirectorTurn } from './tools.js';
import { costFormatter } from './costText.js';
import type { TurnVoice } from './voice.js';
import { logger } from '../lib/logger.js';

beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  JOB_TIMINGS.turnLockWaitMs = 20;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

type OptionsCard = Extract<Card, { type: 'options' }>;
const ON: StudioCaps = { ...DEFAULT_CAPS, simple: true };
const GOVERNED: StudioCaps = { ...ON, usage: { governed: true, pctLeft: 50, exhausted: false, pctPerStandardPage: 1 } };
const toolCall = (id: string, name: string, args: unknown) => ({ id, name, arguments: JSON.stringify(args) });
const tv = (voice: Voice, surface: 'phone' | 'tablet' | 'desktop' = 'desktop'): TurnVoice => ({ voice, profile: voiceProfile(voice, surface), young: voice === 'young' });
/** A comic and caps that give this voice: young is an under-13 account; the others are the comic's own choice. */
const voiced = (voice: Voice, id = 'proj-1'): { doc: ComicDoc; caps: StudioCaps } => {
  const doc = createEmptyDoc(id);
  if (voice === 'young') return { doc, caps: { ...ON, youngCreator: true } };
  return { doc: { ...doc, settings: { ...doc.settings, voice } }, caps: ON };
};

/** A doc whose last message from the person carries these images (the upload check's verdicts on each). */
const withUpload = (doc: ComicDoc, attachments: RefAsset[], text = 'look'): ComicDoc => ({
  ...doc,
  conversation: [...doc.conversation, { id: newId('msg'), role: 'user', text, at: Date.now(), attachments } as Msg]
});
const PHOTO: RefAsset = { path: 'u/user-1/p/proj-1/ref/up-photo.webp', source: 'upload', at: 1, photo: true, subject: 'person', caption: 'a smiling woman in a park' } as RefAsset;
const DRAWING: RefAsset = { path: 'u/user-1/p/proj-1/ref/up-drawing.webp', source: 'upload', at: 1, photo: false, subject: 'person', caption: 'a crayon drawing of a girl with a red kite' } as RefAsset;

/** The core tools for one turn on a doc, by name. */
const toolsFor = (ctx: TestContext, turn: DirectorTurn) => new Map(buildDirectorTools(ctx, turn).map((t) => [t.spec.function.name, t]));
const askArgs = (labels: string[], extra: Record<string, unknown> = {}) => ({ question: 'Which look?', options: labels.map((label) => ({ label })), ...extra });

describe('gaps per voice: at most one material question, never the three young and simple are not asked', () => {
  const story = (): ComicDoc => ({ ...createEmptyDoc('p1'), brief: { ...createEmptyDoc('p1').brief, premise: 'A fox and other animals go to the moon.' } });

  it('young and simple never get page_count, vague_group or attachments_purpose; balanced and detailed do', () => {
    const doc = withUpload(story(), [{ path: 'u/user-1/p/p1/ref/up-x.webp', source: 'upload', at: 1 } as RefAsset]);
    for (const voice of ['young', 'simple'] as const) expect(materialGaps(doc, 'look', { voice }), voice).toEqual([]);
    for (const voice of ['balanced', 'detailed'] as const) expect(materialGaps(doc, 'look', { voice }), voice).toEqual(['attachments_purpose', 'vague_group', 'page_count']);
  });

  it('a real photo of a person is asked about in every voice; a drawing never is', () => {
    for (const voice of ['young', 'simple', 'balanced'] as const) {
      expect(materialGaps(withUpload(story(), [PHOTO]), 'look', { voice })[0], voice).toBe('photo_person');
      expect(materialGaps(withUpload(story(), [DRAWING]), 'look', { voice }), voice).not.toContain('photo_person');
      expect(materialGaps(withUpload(story(), [DRAWING]), 'look', { voice }), voice).not.toContain('attachments_purpose');
    }
  });

  it('the OPEN QUESTIONS line names one gap, and "you decide" closes it', () => {
    const doc = withUpload(story(), [PHOTO]);
    expect(openQuestionsLine(doc, 'look', { voice: 'young' })).toMatch(/^OPEN QUESTIONS: a real photo of a person.*ask once/);
    const fox: ComicDoc = { ...story(), brief: { ...story().brief, premise: 'A fox flies to the moon.' } };
    expect(openQuestionsLine(fox, 'a fox', { voice: 'simple' })).toBe('');
    expect(openQuestionsLine(fox, 'a fox', { voice: 'balanced' })).toMatch(/pick one, say so, offer_choices \(about pages\)/);
    expect(openQuestionsLine(doc, 'You decide', { voice: 'balanced' })).toBe(`OPEN QUESTIONS: none. ${YOU_DECIDE_TEXT}`);
  });
});

describe('ask_user v2', () => {
  it('young and simple are not asked before Approve: the tool refuses and says to decide (no card)', async () => {
    for (const voice of ['young', 'simple'] as const) {
      const ctx = testContext(newSession(createEmptyDoc('p1')), { caps: ON });
      const turn = createDirectorTurn({ userText: 'a fox who flies', voice: tv(voice) });
      const out = await toolsFor(ctx, turn).get('ask_user')!.execute(askArgs(['Ink', 'Paint']));
      expect(out, voice).toMatch(/^Error: Decide this yourself and say what you picked in one clause, then call offer_choices\.$/);
      expect(turn.cards).toEqual([]);
      expect(turn.askedUser).toBe(false);
    }
  });

  it('the three must-ask cases are still asked: a photo of a person (MUST_ASK), read by the studio, not the model', async () => {
    const doc = withUpload(createEmptyDoc('p1'), [PHOTO]);
    const ctx = testContext(newSession(doc), { caps: ON });
    const turn = createDirectorTurn({ userText: 'look', voice: tv('young') });
    expect(mustAskOf(doc, turn, false)).toBe('photo_person');
    const out = await toolsFor(ctx, turn).get('ask_user')!.execute({ question: 'Who is this?', why: 'photo_person', options: [{ label: 'Our hero' }, { label: 'Someone new' }] });
    expect(out).not.toMatch(/^Error/);
    expect(turn.askedUser).toBe(true);
    // The card says which must-ask it is, so it offers no "You decide" (only the creator can say who is in a photo).
    expect(turn.cards[0]).toMatchObject({ type: 'options', about: 'photo_person' });
    expect(offersYouDecide(turn.cards[0])).toBe(false);
    // The client's list of must-ask kinds is the server's.
    expect([...MUST_ASK_ABOUTS].sort()).toEqual([...MUST_ASK].sort());
    // Labels stay short for young and simple: 3 words or fewer.
    const again = createDirectorTurn({ userText: 'look', voice: tv('simple') });
    expect(await toolsFor(ctx, again).get('ask_user')!.execute({ question: 'Who?', why: 'photo_person', options: [{ label: 'The brave new hero' }, { label: 'A friend' }] })).toMatch(/3 words or fewer/);
    // A contradiction is the conflict guard's (caps.liveAgent.conflicts): read with the guard on only.
    expect(mustAskOf(createEmptyDoc('p1'), createDirectorTurn({ userText: 'make it 8 pages' }), true)).toBeUndefined();
  });

  it('a must-ask turn asks that question only: another question is refused and names the one to ask, so the studio still asks it', async () => {
    const doc = withUpload(createEmptyDoc('p1'), [PHOTO]);
    const ctx = testContext(newSession(doc), { caps: ON });
    for (const voice of ['young', 'simple'] as const) {
      const turn = createDirectorTurn({ userText: 'look', voice: tv(voice) });
      const tools = toolsFor(ctx, turn);
      // A page count on a turn with a photo of a person to ask about: refused, with the question it may ask instead.
      const pages = await tools.get('ask_user')!.execute({ question: 'How many pages?', options: [{ label: '4 pages' }, { label: '6 pages' }] });
      expect(pages, voice).toMatch(/^Error: Decide this yourself.* The one question this turn may ask is who is in their photo: ask that, with why "photo_person"\.$/);
      // Naming another must-ask the studio did not find is refused the same way.
      expect(await tools.get('ask_user')!.execute({ question: 'Which line?', why: 'dialogue_target', options: [{ label: 'One' }, { label: 'Two' }] }), voice).toMatch(/^Error: Decide this yourself/);
      expect(turn.askedUser, voice).toBe(false);
      expect(turn.cards, voice).toEqual([]);
    }
    // The whole turn: the model asked the page count anyway, so the studio's own who-is card is the one question.
    const session = newSession(createEmptyDoc('p1'));
    const llm = scriptedLlm({
      director: [{ text: '', toolCalls: [toolCall('c1', 'ask_user', { question: 'How many pages?', options: [{ label: '4 pages' }, { label: '6 pages' }] })] }, { text: 'What a nice photo!' }]
    });
    const live = testContext(session, { llm, caps: { ...ON, youngCreator: true } });
    live.assetsFake.files.set(PHOTO.path, 'data:image/png;base64,UEhPVE8=');
    await runDirectorTurn(live, { text: 'look at this', attachments: [PHOTO] });
    const cards = (session.doc.conversation.at(-1)!.cards || []).filter((c): c is OptionsCard => c.type === 'options');
    expect(cards.map((c) => [c.question, c.about])).toEqual([['Who or what is in this photo?', 'photo_person']]);
    expect(offersYouDecide(cards[0])).toBe(false);
  });

  it('a who-is card is a must-ask only when a person may be in the photo: a place or a thing offers "You decide"', async () => {
    const place = { ...PHOTO, path: 'u/user-1/p/proj-1/ref/up-lake.webp', subject: 'place', caption: 'a lake at dawn' } as RefAsset;
    const unclear = { ...PHOTO, path: 'u/user-1/p/proj-1/ref/up-unclear.webp', photo: undefined } as RefAsset;
    const run = async (ref: RefAsset, voice: Voice) => {
      const { doc, caps } = voiced(voice);
      const session = newSession(doc);
      const ctx = testContext(session, { llm: scriptedLlm({ director: [{ text: 'Nice!' }] }), caps });
      ctx.assetsFake.files.set(ref.path, 'data:image/png;base64,UEhPVE8=');
      await runDirectorTurn(ctx, { text: 'look at this', attachments: [ref] });
      return (session.doc.conversation.at(-1)!.cards || []).find((c): c is OptionsCard => c.type === 'options');
    };
    const lake = await run(place, 'balanced');
    expect(lake).toMatchObject({ question: 'Who or what is in this photo?', about: 'photo_use' });
    expect(offersYouDecide(lake)).toBe(true);
    // A verdict that did not say photo or drawing is never read as a drawing: a person in it is still asked about.
    expect(materialGaps(withUpload(createEmptyDoc('p1'), [unclear]), 'look', { voice: 'young' })[0]).toBe('photo_person');
    const who = await run(unclear, 'young');
    expect(who).toMatchObject({ about: 'photo_person' });
    expect(who?.blocking).toBeUndefined();
  });

  it('after Approve young and simple may be asked; balanced and detailed may ask any time', async () => {
    const ctx = testContext(newSession({ ...plannedDoc(), planStatus: 'approved' }), { caps: ON });
    expect(await toolsFor(ctx, createDirectorTurn({ userText: 'change it', voice: tv('young') })).get('ask_user')!.execute(askArgs(['Ink', 'Paint']))).not.toMatch(/^Error/);
    const fresh = testContext(newSession(createEmptyDoc('p1')), { caps: ON });
    expect(await toolsFor(fresh, createDirectorTurn({ userText: 'a fox who flies', voice: tv('balanced') })).get('ask_user')!.execute(askArgs(['Ink', 'Paint']))).not.toMatch(/^Error/);
  });

  it('each option keeps a consequence line, one Recommended at most, the price in the person’s words, 4 on a phone', async () => {
    const ctx = testContext(newSession(plannedDoc()), { caps: GOVERNED });
    const turn = createDirectorTurn({ userText: 'what next?', voice: tv('balanced', 'phone') });
    await toolsFor(ctx, turn).get('ask_user')!.execute({
      question: 'What next?',
      options: [
        { label: 'Draw page 1', description: 'See it drawn', usd: 0.2, recommended: true },
        { label: 'Fix the plan', description: 'Free edits', recommended: true },
        { label: 'Add a page' },
        { label: 'Change the look' },
        { label: 'Something else' }
      ]
    });
    const card = turn.cards[0] as OptionsCard;
    expect(card.choices.map((c) => c.label)).toEqual(['Draw page 1', 'Fix the plan', 'Add a page', 'Change the look']);
    expect(card.choices[0].consequence).toMatch(/^See it drawn · ≈?<?[\d.]+% of your usage$/);
    expect(JSON.stringify(card)).not.toContain('$');
    expect(card.choices.filter((c) => c.recommended)).toHaveLength(1);
    expect(card.choices[0].recommended).toBe(true);
    expect(card.blocking).toBeUndefined();
  });

  it('a paid option keeps its whole price after a reload: the words give way, never the price', async () => {
    const ctx = testContext(newSession(plannedDoc()), { caps: ON });
    const turn = createDirectorTurn({ userText: 'what next?', voice: tv('balanced') });
    const words = 'See the whole first page drawn in your look, with each balloon and caption set';
    expect(words.length).toBe(78);
    await toolsFor(ctx, turn).get('ask_user')!.execute({ question: 'What next?', options: [{ label: 'Draw page 1', description: words, usd: 0.04 }, { label: 'Fix the plan' }] });
    const card = turn.cards[0] as OptionsCard;
    const line = card.choices[0].consequence!;
    // This person is on the allowance, so the price is in usage words, never $; it still arrives whole.
    expect(line).toMatch(/^See the whole first page drawn in your look, with each · a little of your usage$/);
    expect(line).not.toContain('$');
    expect(line.length).toBeLessThanOrEqual(80);
    // What a stored card keeps on every load (normalizeOptionsCard clips to 80): the same line, price and all.
    expect(normalizeOptionsCard(card).choices[0].consequence).toBe(line);
  });

  it('"you decide" is never asked back: the Director picks, says it in one clause and carries on', async () => {
    const ctx = testContext(newSession(createEmptyDoc('p1')), { caps: ON });
    for (const said of ['You decide', 'surprise me', 'just pick one!']) {
      const turn = createDirectorTurn({ userText: said, voice: tv('detailed') });
      expect(await toolsFor(ctx, turn).get('ask_user')!.execute(askArgs(['Ink', 'Paint'])), said).toMatch(/^Error: Decide this yourself/);
    }
  });
});

describe('page layouts are decided, never asked (LAY-1)', () => {
  it('ask_user refuses a layout question in every voice and points at the free layout tools; the person asking to choose is asked', async () => {
    for (const voice of ['balanced', 'detailed'] as const) {
      const ctx = testContext(newSession({ ...plannedDoc(), planStatus: 'approved' }), { caps: ON });
      const turn = createDirectorTurn({ userText: 'page 2 feels flat', voice: tv(voice) });
      const out = await toolsFor(ctx, turn).get('ask_user')!.execute({ question: 'Which layout should page 2 use?', options: [{ label: 'One big picture' }, { label: 'Three rows' }] });
      expect(out, voice).toMatch(/^Error: Decide the layout yourself, never ask: each page already has a layout/);
      expect(out, voice).toMatch(/when they are offered \(set_page_layout, shuffle_layout\)/);
      expect(turn.cards, voice).toHaveLength(0);
    }
    // A story question that happens to use a layout word is asked as usual.
    for (const question of [
      'Which flower arrangement should Nia bring?',
      'Should the fish splash out of the water or glide?',
      'Should Mara rearrange the shop before the party?',
      'Should I rearrange the scenes so the storm comes first?',
      'Should the robot shuffle or march?',
      'Which song composition does the band play?'
    ]) {
      const story = testContext(newSession({ ...plannedDoc(), planStatus: 'approved' }), { caps: ON });
      const asked = createDirectorTurn({ userText: 'what happens next?', voice: tv('balanced') });
      expect(await toolsFor(story, asked).get('ask_user')!.execute({ question, options: [{ label: 'This one' }, { label: 'That one' }] }), question).not.toMatch(/^Error: Decide the layout/);
    }
    const ctx = testContext(newSession({ ...plannedDoc(), planStatus: 'approved' }), { caps: ON });
    const turn = createDirectorTurn({ userText: 'show me some layout options for page 2', voice: tv('balanced') });
    expect(await toolsFor(ctx, turn).get('ask_user')!.execute({ question: 'Which layout for page 2?', options: [{ label: 'One big picture' }, { label: 'Three rows' }] })).not.toMatch(/^Error/);
    expect(materialGaps(plannedDoc(), 'page 2 feels flat, change the layout').some((g) => /layout/.test(g))).toBe(false);
  });
});

describe('offer_choices (Picked for you)', () => {
  const styleArgs = (extra: Record<string, unknown> = {}) => ({
    about: 'style',
    picked: 1,
    options: [
      { label: 'Watercolor', id: 'watercolor-storybook' },
      { label: 'Bright cartoon', id: 'cartoon-strip' },
      { label: 'Soft chalk', id: 'chalk-pastel' }
    ],
    ...extra
  });

  it('applies the pick at once (free), posts a non-blocking card with picture tiles, and never ends the turn', async () => {
    const ctx = testContext(newSession(createEmptyDoc('p1')), { caps: ON });
    const turn = createDirectorTurn({ userText: 'a fox who flies', voice: tv('young', 'phone') });
    const out = await offerChoicesTool(ctx, turn, costFormatter()).execute(styleArgs());
    expect(out).toMatch(/^Applied "Watercolor"; the other 2 are free taps on screen/);
    expect(ctx.session.doc.style.presetId).toBe('watercolor-storybook');
    expect(turn.askedUser).toBe(false);
    const card = turn.cards.find((c): c is OptionsCard => c.type === 'options')!;
    expect(card).toMatchObject({ question: 'The look', about: 'style', blocking: false, picked: card.choices[0].id });
    expect(card.choices.map((c) => c.visual)).toEqual([
      { kind: 'preset', presetId: 'watercolor-storybook' },
      { kind: 'preset', presetId: 'cartoon-strip' },
      { kind: 'preset', presetId: 'chalk-pastel' }
    ]);
    expect(card.choices.every((c) => c.action?.type === 'use_preset')).toBe(true);
    // The stored card passes the validator unchanged (every tile's action is a free choice action).
    expect(normalizeOptionsCard(card)).toBe(card);
    expect(ctx.billingFake.reserves).toEqual([]);
  });

  it('refuses a paid pick, and strips a spend injected into another tile (it becomes words a tap says)', async () => {
    const ctx = testContext(newSession(createEmptyDoc('p1')), { caps: ON });
    const turn = createDirectorTurn({ userText: 'a fox who flies', voice: tv('balanced') });
    const tool = offerChoicesTool(ctx, turn, costFormatter());
    const paid = await tool.execute({ about: 'style', options: [{ label: 'Draw 3 looks', usd: 0.3, id: 'watercolor-storybook' }, { label: 'Ink', id: 'noir-ink' }] });
    expect(paid).toMatch(/free changes only/);
    expect(ctx.session.doc.style.presetId).toBeFalsy();
    expect(turn.cards).toEqual([]);
    const out = await tool.execute(styleArgs({ options: [{ label: 'Ink', id: 'noir-ink' }, { label: 'Draw 3 looks', id: 'cartoon-strip', action: { type: 'render_style_options', quotedUsd: 0.3 } }, { label: 'Chalk', id: 'chalk-pastel' }] }));
    expect(out).toMatch(/^Applied "Ink"/);
    const card = turn.cards[0] as OptionsCard;
    const injected = card.choices.find((c) => c.label === 'Draw 3 looks')!;
    expect(injected.action).toBeUndefined();
    expect(injected.reply).toBe('Draw 3 looks');
    expect(JSON.stringify(card)).not.toMatch(/render_|quotedUsd/);
  });

  it('one card per thing a turn; a tricky idea gets one for balanced, never for young and simple (adapt and go)', async () => {
    const ctx = testContext(newSession(createEmptyDoc('p1')), { caps: ON });
    const turn = createDirectorTurn({ userText: 'a fox who flies', voice: tv('balanced') });
    const tool = offerChoicesTool(ctx, turn, costFormatter());
    await tool.execute({ about: 'pages', options: [{ label: '4 pages', count: 4 }, { label: '6 pages', count: 6 }, { label: '8 pages', count: 8 }], picked: 2 });
    expect(ctx.session.doc.format.pageCount).toBe(6);
    expect(await tool.execute({ about: 'pages', options: [{ label: '2 pages', count: 2 }, { label: '3 pages', count: 3 }] })).toMatch(/already offered choices about pages/);
    const idea = await tool.execute({ about: 'idea', options: [{ label: 'Sneezes it away' }, { label: 'Eats the cake', reply: 'The monster eats the village cake instead.' }, { label: 'Moves it', reply: 'The monster moves the village.' }] });
    expect(idea).toMatch(/^Applied "Sneezes it away"/);
    const card = turn.cards.at(-1) as OptionsCard;
    expect(card).toMatchObject({ about: 'idea', blocking: false, question: 'I took it this way' });
    expect(card.choices.slice(1).map((c) => c.reply)).toEqual(['The monster eats the village cake instead.', 'The monster moves the village.']);
    for (const voice of ['young', 'simple'] as const) {
      const kid = createDirectorTurn({ userText: 'a monster eats the village', voice: tv(voice) });
      expect(await offerChoicesTool(ctx, kid, costFormatter()).execute({ about: 'idea', options: [{ label: 'A' }, { label: 'B' }] }), voice).toMatch(/Adapt and go/);
      expect(kid.cards).toEqual([]);
    }
  });

  it('young and simple: labels are 3 words or fewer, and a turn past the rating gets no tiles at all (adapt and go)', async () => {
    for (const voice of ['young', 'simple'] as const) {
      const ctx = testContext(newSession(createEmptyDoc('p1')), { caps: ON });
      const turn = createDirectorTurn({ userText: 'a fox who flies', voice: tv(voice) });
      const long = await offerChoicesTool(ctx, turn, costFormatter()).execute(
        styleArgs({ options: [{ label: 'Soft watercolor storybook with gentle light', id: 'watercolor-storybook' }, { label: 'Bright cartoon', id: 'cartoon-strip' }] })
      );
      expect(long, voice).toMatch(/3 words or fewer/);
      expect(ctx.session.doc.style.presetId, voice).toBeFalsy();
      const noted = createDirectorTurn({ userText: 'a monster eats the village', voice: tv(voice), safetyNote: 'SAFETY NOTE: adapt the gore.' });
      for (const about of ['style', 'pages']) {
        const args = about === 'style' ? styleArgs() : { about, options: [{ label: '4 pages', count: 4 }, { label: '6 pages', count: 6 }] };
        expect(await offerChoicesTool(ctx, noted, costFormatter()).execute(args), `${voice} ${about}`).toMatch(/^Error: Adapt and go/);
      }
      expect(noted.cards, voice).toEqual([]);
      expect(ctx.session.doc.style.presetId, voice).toBeFalsy();
    }
  });

  it('layout tiles offer only the panel counts the Format panel has (2–6)', async () => {
    expect(pickedChoiceOf('layout', { count: 4 })).toMatchObject({ action: { type: 'patch', ops: [{ op: 'format', patch: { panelsPerPage: 4 } }] } });
    for (const count of [1, 7, 8, 9]) expect(pickedChoiceOf('layout', { count }), String(count)).toBeUndefined();
    const ctx = testContext(newSession(createEmptyDoc('p1')), { caps: ON });
    const turn = createDirectorTurn({ userText: 'a fox who flies', voice: tv('balanced') });
    const out = await offerChoicesTool(ctx, turn, costFormatter()).execute({ about: 'layout', options: [{ label: '8 panels', count: 8 }, { label: '4 panels', count: 4 }] });
    expect(out).toMatch(/needs a known count/);
    expect(ctx.session.doc.format.panelsPerPage).toBe('auto');
  });

  it('is offered while the look and shape are open and there is an idea; not on a bare hello or a planned comic', () => {
    const names = (doc: ComicDoc, userText: string) => [...toolsFor(testContext(newSession(doc)), createDirectorTurn({ userText })).keys()];
    expect(names(createEmptyDoc('p1'), 'a fox who flies')).toContain('offer_choices');
    expect(names(createEmptyDoc('p1'), 'hello')).not.toContain('offer_choices');
    expect(names(plannedDoc(), 'a fox who flies')).not.toContain('offer_choices');
  });

  it('keeps the turn going: the model is called again after it, and the reply carries the Picked card and the chips', async () => {
    const session = newSession(createEmptyDoc('p1'));
    const llm = scriptedLlm({
      director: [
        { text: '', toolCalls: [toolCall('c1', 'offer_choices', styleArgs())] },
        { text: 'I picked watercolor — tap another look any time.' }
      ]
    });
    const ctx = testContext(session, { llm, caps: ON });
    await runDirectorTurn(ctx, { text: 'a fox who flies to the moon', attachments: [] });
    expect(llm.calls.filter((c) => c.role === 'director')).toHaveLength(2);
    const reply = session.doc.conversation.at(-1)!;
    expect(reply.text).toBe('I picked watercolor — tap another look any time.');
    const card = reply.cards?.find((c): c is OptionsCard => c.type === 'options');
    expect(card).toMatchObject({ blocking: false, about: 'style' });
    // A Picked card is not a question: chips stay under it.
    expect(reply.suggestions?.length ?? 0).toBeGreaterThan(0);
  });
});

describe('pick_option: a tap on another tile', () => {
  /** A finished turn whose reply carries a Picked style card (watercolor picked). */
  const pickedTurn = async (voice: Voice = 'balanced') => {
    const { doc, caps } = voiced(voice, 'p1');
    const session = newSession(doc);
    const llm = scriptedLlm({
      director: [
        {
          text: '',
          toolCalls: [
            toolCall('c1', 'offer_choices', {
              about: 'style',
              options: [{ label: 'Watercolor', id: 'watercolor-storybook' }, { label: 'Bright cartoon', id: 'cartoon-strip' }, { label: 'Soft chalk', id: 'chalk-pastel' }]
            })
          ]
        },
        { text: 'Watercolor it is.' }
      ]
    });
    await runDirectorTurn(testContext(session, { llm, caps }), { text: 'a fox who flies to the moon', attachments: [] });
    const msg = session.doc.conversation.at(-1)!;
    const card = msg.cards!.find((c): c is OptionsCard => c.type === 'options')!;
    return { session, msg, card };
  };

  it('applies at once: no model call, nothing reserved or spent, the check moves, and Undo is another tap', async () => {
    const { session, msg, card } = await pickedTurn();
    const llm = scriptedLlm();
    const ctx = testContext(session, { llm, caps: ON });
    const spendBefore = JSON.stringify(session.doc.spend);
    const cartoon = card.choices.find((c) => c.label === 'Bright cartoon')!;
    const started = await startAction(ctx, { type: 'pick_option', msgId: msg.id, cardId: card.id, optionId: cartoon.id }, { confirmed: false, origin: 'user' });
    await started.done;
    expect(started.outcome).toMatchObject({ status: 'done' });
    expect(session.doc.style.presetId).toBe('cartoon-strip');
    const stored = session.doc.conversation.find((m) => m.id === msg.id)!.cards!.find((c) => c.id === card.id) as OptionsCard;
    expect(stored).toMatchObject({ picked: cartoon.id, answered: [cartoon.id] });
    expect(llm.calls).toHaveLength(0);
    expect(ctx.billingFake.reserves).toEqual([]);
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(JSON.stringify(session.doc.spend)).toBe(spendBefore);
    // Undo: pick the tile that was picked before.
    await (await startAction(ctx, { type: 'pick_option', msgId: msg.id, cardId: card.id, optionId: card.picked! }, { confirmed: false, origin: 'user' })).done;
    expect(session.doc.style.presetId).toBe('watercolor-storybook');
    expect(llm.calls).toHaveLength(0);
  });

  it('a changed pick is counted by what it was about, and nothing else (KID-5 counter)', async () => {
    const { session, msg, card } = await pickedTurn();
    const info = vi.spyOn(logger, 'info');
    const ctx = testContext(session, { llm: scriptedLlm(), caps: ON });
    const chalk = card.choices.find((c) => c.label === 'Soft chalk')!;
    await (await startAction(ctx, { type: 'pick_option', msgId: msg.id, cardId: card.id, optionId: chalk.id }, { confirmed: false, origin: 'user' })).done;
    // Already picked: no change, no count.
    await (await startAction(ctx, { type: 'pick_option', msgId: msg.id, cardId: card.id, optionId: chalk.id }, { confirmed: false, origin: 'user' })).done;
    expect(info.mock.calls.filter(([event]) => event === 'comic_picked_change')).toEqual([['comic_picked_change', { about: 'style' }]]);
    info.mockRestore();
  });

  it('an Undo on the reply’s receipt takes the pick back: its tile is no longer "already picked", and a tap applies it again', async () => {
    const { session, msg, card } = await pickedTurn();
    const watercolor = card.choices.find((c) => c.id === card.picked)!;
    const reply = session.doc.conversation.find((m) => m.id === msg.id)!;
    const look = reply.receipt?.items.find((i) => i.undoable && i.undo?.some((op) => op.op === 'style'));
    expect(look).toBeTruthy();
    session.commit(look!.undo!, { origin: 'user', label: 'take back the look' });
    expect(session.doc.style.presetId).not.toBe('watercolor-storybook');
    // The card's stamp still names watercolor, but the comic no longer holds it (the card shows no tile checked).
    expect(tileHolds(session.doc, watercolor.action)).toBe(false);
    const ctx = testContext(session, { llm: scriptedLlm(), caps: ON });
    const started = await startAction(ctx, { type: 'pick_option', msgId: msg.id, cardId: card.id, optionId: watercolor.id }, { confirmed: false, origin: 'user' });
    await started.done;
    expect(started.outcome).toMatchObject({ status: 'done', message: expect.stringMatching(/^Picked “Watercolor”/) });
    expect(session.doc.style.presetId).toBe('watercolor-storybook');
    expect(tileHolds(session.doc, watercolor.action)).toBe(true);
    // Held again, the same tap is "already picked" and changes nothing.
    const again = await startAction(ctx, { type: 'pick_option', msgId: msg.id, cardId: card.id, optionId: watercolor.id }, { confirmed: false, origin: 'user' });
    expect(again.outcome.message).toMatch(/already picked/);
  });

  it('refuses a stale card (the chat moved on, or a newer card about the same thing) and changes nothing', async () => {
    const { session, msg, card } = await pickedTurn();
    session.commit([{ op: 'message', msg: { id: newId('msg'), role: 'user', text: 'make the fox red', at: Date.now() + 1000 } }], { origin: 'user' });
    const ctx = testContext(session, { caps: ON });
    const chalk = card.choices.find((c) => c.label === 'Soft chalk')!;
    const started = await startAction(ctx, { type: 'pick_option', msgId: msg.id, cardId: card.id, optionId: chalk.id }, { confirmed: false, origin: 'user' });
    expect(started.outcome).toMatchObject({ status: 'blocked', message: expect.stringMatching(/replaced/) });
    expect(session.doc.style.presetId).toBe('watercolor-storybook');
    // An unknown card or tile, or a blocking question, is never picked.
    expect((await startAction(ctx, { type: 'pick_option', msgId: msg.id, cardId: 'nope', optionId: chalk.id }, { confirmed: false, origin: 'user' })).outcome.status).toBe('blocked');
  });

  it('re-checks the tile on the server: a stored card with a paid action is refused', async () => {
    const { session, msg, card } = await pickedTurn();
    const tampered = { ...card, choices: card.choices.map((c, i) => (i === 2 ? { ...c, action: { type: 'render_pages', quotedUsd: 1 } } : c)) } as unknown as OptionsCard;
    session.commit([{ op: 'message_patch', id: msg.id, patch: { cards: msg.cards!.map((c) => (c.id === card.id ? tampered : c)) } }], { origin: 'user' });
    const ctx = testContext(session, { caps: ON });
    const started = await startAction(ctx, { type: 'pick_option', msgId: msg.id, cardId: card.id, optionId: card.choices[2].id }, { confirmed: false, origin: 'user' });
    expect(started.outcome.status).toBe('blocked');
    expect(ctx.billingFake.reserves).toEqual([]);
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });
});

describe('drawings: decided, never "Who is in this photo?"', () => {
  const drawingTurn = async (voice: Voice) => {
    const { doc, caps } = voiced(voice);
    const session = newSession(doc);
    const llm = scriptedLlm({ director: [{ text: 'What a great drawing!' }] });
    const ctx = testContext(session, { llm, caps });
    ctx.assetsFake.files.set(DRAWING.path, 'data:image/png;base64,RFJBVw==');
    await runDirectorTurn(ctx, { text: 'my drawing', attachments: [DRAWING] });
    return session;
  };

  it('young and simple: the drawing is the look and the hero, with a Picked card and no who-is question', async () => {
    for (const voice of ['young', 'simple'] as const) {
      const session = await drawingTurn(voice);
      const reply = session.doc.conversation.at(-1)!;
      const options = (reply.cards || []).filter((c): c is OptionsCard => c.type === 'options');
      expect(options.map((c) => c.question), voice).toEqual(['Your drawing is the look, and the girl in it is the hero.']);
      const card = options[0];
      expect(card).toMatchObject({ blocking: false, about: 'drawing' });
      expect(card.choices.map((c) => c.label)).toEqual(['Draw like this', 'Just the hero', 'Just the look']);
      expect(card.choices[2].consequence).toBe('Shows how to draw it');
      expect(card.picked).toBe(card.choices[0].id);
      const hero = session.doc.cast.find((c) => c.tier === 'lead')!;
      expect(hero.name).toBe('Hero');
      expect(hero.refs.map((r) => r.path)).toContain(DRAWING.path);
      expect(session.doc.style.refs.map((r) => r.path)).toContain(DRAWING.path);
    }
  });

  it('the look and hero a drawing set are on the reply’s receipt, each with its Undo', async () => {
    const session = await drawingTurn('young');
    const reply = session.doc.conversation.at(-1)!;
    const items = reply.receipt?.items ?? [];
    const look = items.find((i) => i.undo?.some((op) => op.op === 'ref_remove' && op.owner.kind === 'style'));
    const hero = items.find((i) => i.undo?.some((op) => op.op === 'character_remove'));
    expect(look?.undoable).toBe(true);
    expect(hero?.undoable).toBe(true);
    // The look's Undo takes the drawing off the look and leaves the hero.
    session.commit(look!.undo!, { origin: 'user', label: 'take back the look' });
    expect(session.doc.style.refs.map((r) => r.path)).not.toContain(DRAWING.path);
    expect(session.doc.cast.map((c) => c.name)).toEqual(['Hero']);
  });

  it('"Just the look" leaves the cast as it was before the drawing; the hero tiles bring the hero back', async () => {
    const session = await drawingTurn('young');
    const msg = session.doc.conversation.at(-1)!;
    const card = msg.cards!.find((c): c is OptionsCard => c.type === 'options')!;
    expect(session.doc.cast.map((c) => c.name)).toEqual(['Hero']);
    const tap = async (label: string) => {
      const ctx = testContext(session, { llm: scriptedLlm(), caps: { ...ON, youngCreator: true } });
      const choice = card.choices.find((c) => c.label === label)!;
      const started = await startAction(ctx, { type: 'pick_option', msgId: msg.id, cardId: card.id, optionId: choice.id }, { confirmed: false, origin: 'user' });
      await started.done;
      expect(started.outcome.status, label).toBe('done');
    };
    await tap('Just the look');
    expect(session.doc.cast).toEqual([]);
    expect(session.doc.style.refs.map((r) => r.path)).toContain(DRAWING.path);
    await tap('Just the hero');
    expect(session.doc.cast.map((c) => [c.name, c.tier])).toEqual([['Hero', 'lead']]);
    expect(session.doc.cast[0].refs.map((r) => r.path)).toContain(DRAWING.path);
    expect(session.doc.style.refs.map((r) => r.path)).not.toContain(DRAWING.path);
    // A hero the creator renamed meanwhile is never re-patched by a tile.
    session.commit([{ op: 'character', id: session.doc.cast[0].id, patch: { name: 'Kiki' } }], { origin: 'user' });
    await tap('Draw like this');
    expect(session.doc.cast.map((c) => c.name)).toEqual(['Kiki']);
    expect(session.doc.style.refs.map((r) => r.path)).toContain(DRAWING.path);
  });

  it('"Just the hero" names an existing lead as written', async () => {
    const { doc, caps } = voiced('balanced');
    const session = newSession({ ...doc, cast: [] });
    session.commit([{ op: 'character', id: 'c_mira', patch: { name: 'Mira', tier: 'lead' } }], { origin: 'user' });
    const ctx = testContext(session, { llm: scriptedLlm({ director: [{ text: 'Lovely!' }] }), caps });
    ctx.assetsFake.files.set(DRAWING.path, 'data:image/png;base64,RFJBVw==');
    await runDirectorTurn(ctx, { text: 'my drawing', attachments: [DRAWING] });
    const card = session.doc.conversation.at(-1)!.cards!.find((c): c is OptionsCard => c.type === 'options')!;
    expect(card.choices.find((c) => c.label === 'Just the hero')!.consequence).toBe('Mira only; the look stays as it was');
    // The lead was there before: no tile ever takes it away.
    expect(JSON.stringify(card.choices.map((c) => c.action))).not.toContain('character_remove');
  });

  it('balanced reads what the Director did, with the same tiles; a photo still gets the one question', async () => {
    const session = await drawingTurn('balanced');
    const card = session.doc.conversation.at(-1)!.cards!.find((c): c is OptionsCard => c.type === 'options')!;
    expect(card.question).toBe('I used your drawing for the look, and the girl in it as the hero.');
    expect(card.question).toMatch(/\bdrawing\b/);
  });
});

describe('chips per voice (nextStepsFor)', () => {
  it('the fillers are gone for everyone; young and simple get Pick a look (free) and no sheets before a plan', () => {
    const doc = { ...createEmptyDoc('p1'), brief: { ...createEmptyDoc('p1').brief, premise: 'A fox flies to the moon.' } };
    for (const voice of ['young', 'simple', 'balanced', 'detailed'] as const) {
      const labels = nextStepsFor(doc, { voice }).map((s) => s.label);
      expect(labels, voice).not.toContain('Make it funnier');
      expect(labels, voice).not.toContain('Add a twist on the last page');
    }
    for (const voice of ['young', 'simple'] as const) {
      const steps = nextStepsFor(doc, { voice });
      expect(steps.some((s) => s.label === PICK_A_LOOK.label && (s.usd ?? 0) === 0), voice).toBe(true);
      expect(steps.some((s) => /sheet/i.test(s.label)), voice).toBe(false);
    }
  });

  it('a finished comic: young hears Read to me first, simple reads first; Make another is quiet (outside the cap of 2)', () => {
    const drawn = { status: 'ready' as const, history: [], asset: { path: 'u/x/p/y/img/a.png', source: 'generated' as const, at: 1 } };
    const base = plannedDoc('p1');
    const done: ComicDoc = { ...base, planStatus: 'approved', cover: { ...base.cover, render: drawn }, pages: base.pages.map((p) => ({ ...p, render: drawn })) };
    const labels = (voice: Voice) => nextStepsFor(done, { voice }).map((s) => s.label);
    expect(labels('young')).toEqual(['Read to me', 'Read it', 'Make another']);
    expect(labels('simple')).toEqual(['Read it', 'Read to me', 'Make another']);
    expect(labels('balanced')).not.toContain('Read to me');
    const toMe = nextStepsFor(done, { voice: 'young' })[0];
    expect(toMe.client).toEqual({ type: 'open_reader', immersive: true, readAloud: true });
    for (const voice of ['young', 'simple'] as const) expect(chipPolicy(nextStepsFor(done, { voice }), { voice }), voice).toHaveLength(3);
  });
});
