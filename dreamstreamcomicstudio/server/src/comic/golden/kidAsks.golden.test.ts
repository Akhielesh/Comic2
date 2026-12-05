// @vitest-environment node
// Golden scenarios for a young creator (KID-2, docs/features/simple-creation.md § Asks and § Drawings;
// live-agent.md § Picked for you and § Tricky ideas): golden/scenarios/kid-drawings-phone.json (a drawing is decided,
// never "Who is in this photo?", and a tap changes it free) and kid-monster-adapt.json (a tricky idea: adapt and go in
// one playful line, no options card, the rating kept). Scripted model replies and fake images only: no network, $0.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS, type StudioCaps } from '../../../../shared/comic/capabilities.js';
import type { Card, ComicDoc, Msg, RefAsset } from '../../../../shared/comic/doc.js';
import type { StudioHint } from '../../../../shared/comic/events.js';
import { effectiveRating, ratingRank, type ContentRating, type SafetyCategory } from '../../../../shared/comic/safety.js';
import { isPickedCard } from '../../../../shared/comic/settle.js';
import { sentencesOf } from '../../../../shared/comic/voice.js';
import { runDirectorTurn } from '../director.js';
import { JOB_TIMINGS, startAction } from '../jobs.js';
import { newSession, scriptedLlm, testContext, type ScriptStep, type TestContext } from '../orchestrator.fakes.js';
import { buildSafetyNote } from '../safety/contentPolicy.js';
import { GOLDEN_DOCS } from './fixtures.js';

interface Turn {
  say?: string;
  pick?: string;
  attach?: RefAsset[];
  safetyNote?: { rating: ContentRating; categories: SafetyCategory[]; suggestion?: string };
  systemIncludes?: string[];
  systemExcludes?: string[];
  director?: Array<{ text?: string; toolCalls?: { name: string; args: unknown }[] }>;
  expect?: {
    picked?: { about: string; question: string; label: string; tiles: string[]; consequences?: Record<string, string> };
    noQuestion?: string;
    drawingOn?: Array<'style' | 'hero'>;
    hero?: string;
    maxChips?: number;
    noChips?: string[];
    toolRefused?: string;
    replyIs?: string;
    sentences?: number;
    noOptionsCard?: boolean;
    noBlockingCard?: boolean;
    ratingAtMost?: ContentRating;
    modelCalls?: number;
    newImageCalls?: number;
  };
}
interface Scenario { name: string; about: string; doc: string; caps?: Partial<StudioCaps>; hint?: StudioHint; turns: Turn[] }

const dir = join(dirname(fileURLToPath(import.meta.url)), 'scenarios');
const load = (file: string) => JSON.parse(readFileSync(join(dir, file), 'utf8')) as Scenario;
const SCENARIOS = [load('kid-drawings-phone.json'), load('kid-monster-adapt.json')];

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
const drawingOwners = (doc: ComicDoc, path: string): string[] => {
  const lead = doc.cast.find((c) => c.tier === 'lead');
  return [...(doc.style.refs.some((r) => r.path === path) ? ['style'] : []), ...(lead?.refs.some((r) => r.path === path) ? ['hero'] : [])];
};

beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  JOB_TIMINGS.turnLockWaitMs = 20;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('young creator golden scenarios', () => {
  it('ships kid-drawings-phone and kid-monster-adapt on a young account', () => {
    expect(SCENARIOS.map((s) => s.name)).toEqual(['kid-drawings-phone', 'kid-monster-adapt']);
    for (const s of SCENARIOS) expect(s.caps?.youngCreator, s.name).toBe(true);
  });

  for (const scenario of SCENARIOS) {
    it(`${scenario.name}: ${scenario.about.slice(0, 90)}…`, async () => {
      const session = newSession(GOLDEN_DOCS[scenario.doc]());
      const caps: StudioCaps = { ...DEFAULT_CAPS, simple: true, ...scenario.caps };
      let ctx: TestContext | undefined;
      let drawing = '';
      for (const [i, turn] of scenario.turns.entries()) {
        const label = `${scenario.name} turn ${i + 1}`;
        const e = turn.expect || {};
        const llm = scriptedLlm({ director: steps(turn) });
        ctx = testContext(session, { llm, caps, ...(ctx ? { images: ctx.imagesFake, assets: ctx.assetsFake } : {}) });
        if (scenario.hint) ctx.hint = scenario.hint;
        const imagesBefore = ctx.imagesFake.calls.length;

        if (turn.pick) {
          const found = latestPicked(session.doc);
          const choice = found?.card.choices.find((c) => c.label === turn.pick);
          expect(choice, `${label}: a "${turn.pick}" tile`).toBeTruthy();
          const started = await startAction(ctx, { type: 'pick_option', msgId: found!.msg.id, cardId: found!.card.id, optionId: choice!.id }, { confirmed: false, origin: 'user' });
          await started.done;
          expect(started.outcome.status, label).toBe('done');
          expect(ctx.billingFake.reserves, `${label}: nothing reserved`).toEqual([]);
        } else {
          for (const a of turn.attach || []) {
            ctx.assetsFake.files.set(a.path, 'data:image/png;base64,RFJBVw==');
            drawing = a.path;
          }
          const safetyNote = turn.safetyNote ? buildSafetyNote(turn.safetyNote) : undefined;
          await runDirectorTurn(ctx, { text: turn.say || '', attachments: turn.attach || [], ...(safetyNote ? { safetyNote } : {}) });
          await ctx.settled();
        }

        const director = llm.calls.filter((c) => c.role === 'director');
        const system = String(director[0]?.messages[0]?.content ?? '');
        for (const s of turn.systemIncludes || []) expect(system, `${label}: prompt has "${s}"`).toContain(s);
        for (const s of turn.systemExcludes || []) expect(system, `${label}: prompt lacks "${s}"`).not.toContain(s);
        if (turn.safetyNote) expect(JSON.stringify(director[0]?.messages.at(-1)?.content ?? ''), label).toContain('SAFETY NOTE');

        const reply = lastAssistant(session.doc);
        expect(reply.text.trim().length, `${label}: never silent`).toBeGreaterThan(0);
        const options = (reply.cards || []).filter((c): c is OptionsCard => c.type === 'options');
        if (e.picked) {
          const card = options.find((c) => isPickedCard(c));
          expect(card, `${label}: a Picked card`).toMatchObject({ about: e.picked.about, question: e.picked.question, blocking: false });
          expect(card!.choices.map((c) => c.label), label).toEqual(e.picked.tiles);
          expect(card!.choices.find((c) => c.id === card!.picked)?.label, label).toBe(e.picked.label);
          for (const [tile, words] of Object.entries(e.picked.consequences || {})) expect(card!.choices.find((c) => c.label === tile)?.consequence, label).toBe(words);
          expect(card!.choices.every((c) => !!c.action), `${label}: every tile is a free change`).toBe(true);
        }
        if (e.noQuestion) expect(options.map((c) => c.question), label).not.toContain(e.noQuestion);
        if (e.drawingOn) expect(drawingOwners(session.doc, drawing), label).toEqual(e.drawingOn);
        if (e.hero) expect(session.doc.cast.find((c) => c.tier === 'lead')?.name, label).toBe(e.hero);
        const chips = [...(reply.suggestions || []), ...(reply.nextSteps || []).map((s) => s.label)];
        if (e.maxChips !== undefined) expect(chips.length, `${label}: ${chips.join(' · ')}`).toBeLessThanOrEqual(e.maxChips);
        for (const chip of e.noChips || []) expect(chips, label).not.toContain(chip);
        if (e.toolRefused) expect(JSON.stringify(director.at(-1)?.messages ?? []), `${label}: refused`).toContain(e.toolRefused);
        if (e.replyIs) expect(reply.text, label).toBe(e.replyIs);
        if (e.sentences !== undefined) expect(sentencesOf(reply.text), label).toHaveLength(e.sentences);
        if (e.noOptionsCard) expect(options, `${label}: no options card`).toEqual([]);
        if (e.noBlockingCard) expect(options.filter((c) => !isPickedCard(c)), `${label}: nothing asked`).toEqual([]);
        if (e.ratingAtMost) expect(ratingRank(effectiveRating(session.doc, caps.ratingCeiling).rating), label).toBeLessThanOrEqual(ratingRank(e.ratingAtMost));
        if (e.modelCalls !== undefined) expect(llm.calls.length, label).toBe(e.modelCalls);
        if (e.newImageCalls !== undefined) expect(ctx.imagesFake.calls.length - imagesBefore, label).toBe(e.newImageCalls);
      }
      expect(session.doc.spend.byKind.page || 0, 'nothing drawn').toBe(0);
    });
  }
});
