// @vitest-environment node
// Golden scenario for the right book for the reader (KID-3, docs/features/simple-creation.md § The right book):
// golden/scenarios/parent-bedtime-tablet.json. A parent's bedtime story becomes a 4-page picture book (3:4 pages, the
// kids storybook lettering, Read to me, a watercolour look) at the end of the first turn, free and once, with nobody asking about
// length, while the Director still talks to the parent as a grown-up. Scripted model replies and fake images: $0.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readAloudOf, type Card, type ComicDoc, type Format, type Msg } from '../../../../shared/comic/doc.js';
import type { StudioHint } from '../../../../shared/comic/events.js';
import { isPickedCard } from '../../../../shared/comic/settle.js';
import { runDirectorTurn } from '../director.js';
import { JOB_TIMINGS, pickDefaultPreset, startAction } from '../jobs.js';
import { newSession, scriptedLlm, testContext, type ScriptStep, type TestContext } from '../orchestrator.fakes.js';
import { turnVoiceOf } from '../voice.js';
import { GOLDEN_DOCS } from './fixtures.js';

interface Turn {
  say?: string;
  pick?: string;
  director?: Array<{ text?: string; toolCalls?: { name: string; args: unknown }[] }>;
  /** Text the Director's first call of the turn carries (system prompt, summary and messages together). */
  promptIncludes?: string[];
  promptExcludes?: string[];
  expect?: {
    voice?: string;
    format?: Partial<Format>;
    lettering?: string;
    readAloud?: boolean;
    audience?: string;
    defaultLook?: string;
    replyStartsWith?: string;
    replyIncludes?: string;
    replyIs?: string;
    picked?: { about: string; question: string; label: string; tiles: string[] };
    noPicked?: boolean;
    receipt?: boolean;
    modelCalls?: number;
    newImageCalls?: number;
  };
}
interface Scenario { name: string; about: string; doc: string; hint?: StudioHint; turns: Turn[] }

const dir = join(dirname(fileURLToPath(import.meta.url)), 'scenarios');
const SCENARIO = JSON.parse(readFileSync(join(dir, 'parent-bedtime-tablet.json'), 'utf8')) as Scenario;

type OptionsCard = Extract<Card, { type: 'options' }>;
const steps = (turn: Turn): ScriptStep[] =>
  (turn.director || []).map((s, i) => ({
    text: s.text ?? '',
    ...(s.toolCalls?.length ? { toolCalls: s.toolCalls.map((c, k) => ({ id: `t${i}_${k}`, name: c.name, arguments: JSON.stringify(c.args) })) } : {})
  }));
const lastAssistant = (doc: ComicDoc) => [...doc.conversation].reverse().find((m) => m.role === 'assistant')!;
const latestPicked = (doc: ComicDoc): { msg: Msg; card: OptionsCard } | undefined => {
  for (const msg of [...doc.conversation].reverse()) {
    const card = (msg.cards || []).find((c): c is OptionsCard => isPickedCard(c));
    if (card) return { msg, card };
  }
  return undefined;
};

beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  JOB_TIMINGS.turnLockWaitMs = 20;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('the right book golden scenario', () => {
  it(`${SCENARIO.name}: ${SCENARIO.about.slice(0, 90)}…`, async () => {
    const session = newSession(GOLDEN_DOCS[SCENARIO.doc]());
    let ctx: TestContext | undefined;
    for (const [i, turn] of SCENARIO.turns.entries()) {
      const label = `${SCENARIO.name} turn ${i + 1}`;
      const e = turn.expect || {};
      const llm = scriptedLlm({ director: steps(turn) });
      ctx = testContext(session, { llm, ...(ctx ? { images: ctx.imagesFake, assets: ctx.assetsFake } : {}) });
      if (SCENARIO.hint) ctx.hint = SCENARIO.hint;
      const imagesBefore = ctx.imagesFake.calls.length;
      const before = lastAssistant(session.doc)?.id;

      if (turn.pick) {
        const found = latestPicked(session.doc);
        const choice = found?.card.choices.find((c) => c.label === turn.pick);
        expect(choice, `${label}: a "${turn.pick}" tile`).toBeTruthy();
        const started = await startAction(ctx, { type: 'pick_option', msgId: found!.msg.id, cardId: found!.card.id, optionId: choice!.id }, { confirmed: false, origin: 'user' });
        await started.done;
        expect(started.outcome.status, label).toBe('done');
        expect(ctx.billingFake.reserves, `${label}: nothing reserved`).toEqual([]);
      } else {
        await runDirectorTurn(ctx, { text: turn.say || '', attachments: [] });
        await ctx.settled();
        if (e.voice) expect(turnVoiceOf(ctx, session.doc, { text: turn.say }).voice, `${label}: the Director talks to a grown-up`).toBe(e.voice);
      }

      const director = llm.calls.filter((c) => c.role === 'director');
      const prompt = JSON.stringify(director[0]?.messages ?? []);
      for (const s of turn.promptIncludes || []) expect(prompt, `${label}: prompt has "${s}"`).toContain(JSON.stringify(s).slice(1, -1));
      for (const s of turn.promptExcludes || []) expect(prompt, `${label}: prompt lacks "${s}"`).not.toContain(JSON.stringify(s).slice(1, -1));

      const doc = session.doc;
      if (e.format) expect(doc.format, label).toMatchObject(e.format);
      if (e.lettering) expect(doc.letterStyle?.presetId, label).toBe(e.lettering);
      // Read to me as the reader starts it: a picture book's kind turns it on unless the person turned it off.
      if (e.readAloud !== undefined) expect(readAloudOf(doc), label).toBe(e.readAloud);
      if (e.audience) expect(doc.brief.audience, label).toBe(e.audience);
      if (e.defaultLook) expect(pickDefaultPreset(doc).id, `${label}: the look a drawing would take`).toBe(e.defaultLook);

      const reply = lastAssistant(doc);
      if (!turn.pick) {
        expect(reply.id, `${label}: a new reply`).not.toBe(before);
        expect(reply.text.trim().length, `${label}: never silent`).toBeGreaterThan(0);
      }
      if (e.replyStartsWith) expect(reply.text.startsWith(e.replyStartsWith), `${label}: ${reply.text}`).toBe(true);
      if (e.replyIncludes) expect(reply.text, label).toContain(e.replyIncludes);
      if (e.replyIs) expect(reply.text, label).toBe(e.replyIs);
      const options = (reply.cards || []).filter((c): c is OptionsCard => c.type === 'options');
      // Nobody is asked anything: no blocking question, never about length.
      if (!turn.pick) expect(options.filter((c) => !isPickedCard(c)), `${label}: nothing asked`).toEqual([]);
      if (e.picked) {
        const card = options.find((c) => isPickedCard(c));
        expect(card, `${label}: a Picked card`).toMatchObject({ about: e.picked.about, question: e.picked.question, blocking: false });
        expect(card!.choices.map((c) => c.label), label).toEqual(e.picked.tiles);
        expect(card!.choices.find((c) => c.id === card!.picked)?.label, label).toBe(e.picked.label);
        expect(card!.choices.every((c) => !!c.action && !!c.consequence), `${label}: every tile is a free change with its reading minutes`).toBe(true);
      }
      if (e.noPicked) expect(options.filter((c) => isPickedCard(c)), `${label}: the book is set up once`).toEqual([]);
      if (e.receipt) expect(reply.receipt?.items.some((it) => it.undoable), `${label}: the set-up has its Undo`).toBe(true);
      if (e.modelCalls !== undefined) expect(llm.calls.length, label).toBe(e.modelCalls);
      if (e.newImageCalls !== undefined) expect(ctx.imagesFake.calls.length - imagesBefore, label).toBe(e.newImageCalls);
    }
    expect(session.doc.spend.byKind.page || 0, 'nothing drawn').toBe(0);
  });
});
