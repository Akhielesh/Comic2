// @vitest-environment node
// Library tools + the use_preset action (contract §12.2): suggest_presets posts a free
// style_presets card ranked by rankPresets; use_preset drafts the preset's style for $0 (no image
// generation, ever), keeps the user's own "avoid" rules, clears an off-style board and marks the
// card picked. The group is gated to an empty or drafted style.
import { describe, expect, it } from 'vitest';
import type { Card, ComicDoc } from '../../../../shared/comic/doc.js';
import { getStylePreset, rankPresets } from '../../../../shared/comic/stylePresets.js';
import { newSession, opsOf, plannedDoc, testContext } from '../orchestrator.fakes.js';
import { createDirectorTurn } from '../tools.js';
import { ACTION_HANDLERS } from '../actions/index.js';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities.js';
import { voiceProfile } from '../../../../shared/comic/voice.js';
import { runFeatureAction } from '../jobs.js';
import { FREE_NOTE, __setPresetBoardLookup, mergedAvoid, pickCardOps, runUsePreset } from '../actions/library.js';
import { libraryToolGroup, parsePresetIds } from './library.js';

const kidsDoc = (): ComicDoc => {
  const doc = plannedDoc('lib-1');
  doc.brief = { ...doc.brief, genre: 'picture book', audience: 'kids 2–6' };
  doc.style = { status: 'empty', refs: [], options: [] };
  doc.format = { ...doc.format, kind: 'storybook', colorMode: 'color' };
  return doc;
};

const setup = (doc = kidsDoc()) => {
  const session = newSession(doc);
  const ctx = testContext(session);
  const turn = createDirectorTurn();
  const tools = Object.fromEntries(libraryToolGroup.tools(ctx, turn).map((t) => [t.spec.function.name, t]));
  return { session, ctx, turn, tools };
};

describe('library tool group', () => {
  it('is free, phase-gated to an empty or drafted style, and describes itself as FREE', () => {
    const { ctx, turn, tools } = setup();
    expect(libraryToolGroup.when!(ctx, turn)).toBe(true);
    expect(Object.keys(tools).sort()).toEqual(['suggest_presets', 'use_preset']);
    for (const t of Object.values(tools)) {
      expect(t.cost).toBe('free');
      expect(t.spec.function.description.startsWith('FREE — ')).toBe(true);
    }
    const locked = kidsDoc();
    locked.style = { ...locked.style, status: 'locked', spec: 'x' };
    const s = setup(locked);
    expect(libraryToolGroup.when!(s.ctx, s.turn)).toBe(false);
    expect(libraryToolGroup.promptRules!(kidsDoc())).toMatch(/suggest_presets/);
    expect(libraryToolGroup.summaryLines!(kidsDoc(), turn)[0]).toMatch(/Storybook watercolor/);
  });

  it('suggest_presets posts one style_presets card (ranked when no ids), spends nothing', async () => {
    const { tools, turn, ctx } = setup();
    const text = await tools.suggest_presets.execute({});
    const card = turn.cards.find((c) => c.type === 'style_presets') as Extract<Card, { type: 'style_presets' }>;
    expect(card.presetIds).toEqual(rankPresets(kidsDoc(), { withSampleArt: true }).slice(0, 4));
    expect(card.presetIds[0]).toBe('watercolor-storybook');
    expect(text).toMatch(/Showing 4 looks/);
    // A second call replaces the card; ids are validated and capped.
    await tools.suggest_presets.execute({ presetIds: ['noir-ink', 'noir-ink', 'manga-screentone'], note: 'Moody\u0000 picks' });
    const cards = turn.cards.filter((c) => c.type === 'style_presets') as Extract<Card, { type: 'style_presets' }>[];
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ presetIds: ['noir-ink', 'manga-screentone'], note: 'Moody picks' });
    expect(await tools.suggest_presets.execute({ presetIds: ['tintin-ish'] })).toMatch(/^Error: Unknown preset tintin-ish/);
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(parsePresetIds(kidsDoc(), Array.from({ length: 9 }, (_, i) => ['noir-ink', 'retro-pop', 'webtoon-cel', 'cozy-anime', 'dark-fantasy', 'cartoon-strip', 'indie-risograph', 'ligne-claire', 'modern-heroic'][i]))).toHaveLength(6);
  });

  it('use_preset counts as the person’s choice only when they named the look, or looks were waiting for an answer', async () => {
    const run = async (userText: string, patch: Partial<ComicDoc['style']> = {}) => {
      const doc = kidsDoc();
      doc.style = { ...doc.style, ...patch };
      const session = newSession(doc);
      const ctx = testContext(session);
      const tools = Object.fromEntries(libraryToolGroup.tools(ctx, createDirectorTurn({ userText })).map((t) => [t.spec.function.name, t]));
      await tools.use_preset.execute({ presetId: 'noir-ink' });
      return session.doc.style.chosen;
    };
    expect(await run('make it noir')).toBe(true);
    expect(await run('a story about a lighthouse')).toBeUndefined();
    const option = { id: 'so_1', name: 'Misty', spec: 'soft', render: { status: 'ready' as const, asset: { path: 'a.webp', source: 'generated' as const, at: 1 }, history: [] } };
    expect(await run('you choose for me', { chosen: false, options: [option] })).toBe(true);
  });

  it('use_preset drafts the style for free and never draws', async () => {
    const { tools, session, ctx } = setup();
    const text = await tools.use_preset.execute({ presetId: 'watercolor-storybook' });
    expect(text).toContain(FREE_NOTE);
    expect(session.doc.style).toMatchObject({ status: 'drafted', presetId: 'watercolor-storybook', name: 'Storybook watercolor' });
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(await tools.use_preset.execute({ presetId: 'nope' })).toMatch(/^Error: Unknown preset/);
  });
});

describe('suggest_presets for a kids book (KID-3: one ranker, the book’s audience)', () => {
  it('a young creator’s spooky idea leads with a kid look, as the draft’s own look does, never a grim one', async () => {
    const doc = plannedDoc('lib-young');
    doc.brief = { ...doc.brief, genre: 'spooky mystery', audience: '' };
    doc.style = { status: 'empty', refs: [], options: [] };
    const session = newSession(doc);
    const ctx = testContext(session);
    const userText = 'a spooky mystery about a ghost in the attic';
    const turn = createDirectorTurn({ userText, voice: { voice: 'young', profile: voiceProfile('young', 'desktop'), young: true } });
    const tools = Object.fromEntries(libraryToolGroup.tools(ctx, turn).map((t) => [t.spec.function.name, t]));
    await tools.suggest_presets.execute({});
    const card = turn.cards.find((c) => c.type === 'style_presets') as Extract<Card, { type: 'style_presets' }>;
    // Without the audience the same brief leads with the noir look.
    expect(rankPresets(doc, { withSampleArt: true })[0]).toBe('noir-ink');
    expect(card.presetIds).toEqual(rankPresets(doc, { withSampleArt: true, audience: 'kids' }).slice(0, 4));
    expect(card.presetIds[0]).not.toBe('noir-ink');
  });
});

describe('suggest_presets for a first comic (fn-coach: the free looks with their sample art)', () => {
  it('everyone gets the looks with sample art first, ranked by the one ranker; named looks keep their order after those with a picture', async () => {
    const run = async (firstComic: boolean) => {
      const doc = plannedDoc(firstComic ? 'lib-first' : 'lib-usual');
      doc.brief = { ...doc.brief, genre: 'spooky mystery', tone: 'dark', audience: 'Adults' };
      doc.style = { status: 'empty', refs: [], options: [] };
      const session = newSession(doc);
      const ctx = testContext(session, { caps: { ...DEFAULT_CAPS, ...(firstComic ? { firstComic: true as const } : {}) } });
      const turn = createDirectorTurn({ userText: 'which look fits?', voice: { voice: 'balanced', profile: voiceProfile('balanced', 'desktop'), young: false } });
      const tools = Object.fromEntries(libraryToolGroup.tools(ctx, turn).map((t) => [t.spec.function.name, t]));
      await tools.suggest_presets.execute({});
      return { doc, card: turn.cards.find((c) => c.type === 'style_presets') as Extract<Card, { type: 'style_presets' }> };
    };
    const first = await run(true);
    expect(first.card.presetIds).toEqual(rankPresets(first.doc, { withSampleArt: true }).slice(0, 4));
    const usual = await run(false);
    expect(usual.card.presetIds).toEqual(first.card.presetIds);
    expect(parsePresetIds(usual.doc, ['woodcut', 'noir-ink', 'cozy-anime', 'retro-pop'], { withSampleArt: true })).toEqual(['noir-ink', 'retro-pop', 'woodcut', 'cozy-anime']);
  });
});

describe('suggest_presets on an ask to see drawn looks (stylepick SC-0)', () => {
  const asking = (userText: string) => {
    const session = newSession(kidsDoc());
    const ctx = testContext(session);
    const turn = createDirectorTurn({ userText });
    const tools = Object.fromEntries(libraryToolGroup.tools(ctx, turn).map((t) => [t.spec.function.name, t]));
    return { ctx, turn, tools };
  };

  it('"generate 3 style options" is refused toward propose_styles with the count; no card, nothing drawn', async () => {
    const { ctx, turn, tools } = asking('generate 3 style options');
    const out = await tools.suggest_presets.execute({});
    expect(out).toBe(
      'Error: The user asked to see drawn looks. Call propose_styles with count 3 (and presetIds or directions only for looks they named). It shows the price and waits for their Approve.'
    );
    expect(turn.cards).toEqual([]);
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(await asking('show me 5 looks').tools.suggest_presets.execute({})).toMatch(/count 5 /);
  });

  it('"which style fits this?" still gets the free style_presets card', async () => {
    const { turn, tools } = asking('which style fits this?');
    expect(await tools.suggest_presets.execute({})).toMatch(/^Showing 4 looks/);
    expect(turn.cards.map((c) => c.type)).toEqual(['style_presets']);
  });

  it('an ask to browse the free presets, or words about looks already there, gets the free card', async () => {
    for (const userText of ['show me the free styles', 'show me the preset styles', 'can I see the styles in the library', 'none of the 3 looks work']) {
      const { turn, tools } = asking(userText);
      expect(await tools.suggest_presets.execute({}), userText).toMatch(/^Showing 4 looks/);
      expect(turn.cards.map((c) => c.type), userText).toEqual(['style_presets']);
    }
  });

  it('use_preset refuses an ask to see drawn looks the same way (the style stays as it was)', async () => {
    const { ctx, tools } = asking('draw 4 styles for this');
    expect(await tools.use_preset.execute({ presetId: 'noir-ink' })).toBe(
      'Error: The user asked to see drawn looks. Call propose_styles with count 4 (and presetIds or directions only for looks they named). It shows the price and waits for their Approve.'
    );
    expect(ctx.session.doc.style.status).toBe('empty');
    const named = asking('use the noir look');
    expect(await named.tools.use_preset.execute({ presetId: 'noir-ink' })).toContain(FREE_NOTE);
  });

  it('the group rule sends a see/draw ask to propose_styles and a which ask to suggest_presets', () => {
    const rule = libraryToolGroup.promptRules!(kidsDoc())!;
    expect(rule).toMatch(/asks which look fits, call suggest_presets/);
    expect(rule).toMatch(/see, draw or generate looks or style options, call propose_styles instead/);
    expect(rule).not.toMatch(/before offering paid style options/);
  });
});

describe('use_preset action', () => {
  it('is registered as a non-spend action', () => {
    expect(ACTION_HANDLERS.use_preset?.spend).toBe(false);
  });

  it('keeps user avoid rules, clears an off-style board, aligns colour mode, marks the card picked', async () => {
    const doc = kidsDoc();
    doc.style = {
      status: 'locked',
      presetId: 'retro-pop',
      name: 'Retro pop',
      spec: 'old',
      avoid: ['gradients', 'no gore'],
      refs: [],
      options: [],
      board: { path: 'u/user-1/p/lib-1/img/board.webp', source: 'generated', at: 1 }
    };
    doc.conversation = [
      ...doc.conversation,
      { id: 'm-presets', role: 'assistant', text: 'Pick a look', at: 1, cards: [{ type: 'style_presets', id: 'c1', presetIds: ['noir-ink', 'retro-pop'] }] }
    ];
    const session = newSession(doc);
    const ctx = testContext(session);
    const out = await runUsePreset(ctx, { type: 'use_preset', presetId: 'noir-ink' }, { confirmed: true });
    expect(out.outcome.status).toBe('done');
    const style = session.doc.style;
    expect(style.status).toBe('drafted');
    expect(style.board ?? null).toBeNull();
    expect(style.avoid).toEqual(['full color', 'soft airbrushing', 'cute proportions', 'no gore']);
    expect(session.doc.format.colorMode).toBe('bw');
    const card = session.doc.conversation.find((m) => m.id === 'm-presets')!.cards![0] as Extract<Card, { type: 'style_presets' }>;
    expect(card.picked).toBe('noir-ink');
    // The card marks it: a tap posts nothing in the conversation. The look is theirs from now on.
    expect(session.doc.conversation.at(-1)!.id).toBe('m-presets');
    expect(style.chosen).toBe(true);
    expect(opsOf(ctx.events).some((o) => o.op === 'style')).toBe(true);
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });

  it('is idempotent for the current preset and honest for an unknown one', async () => {
    const doc = kidsDoc();
    const session = newSession(doc);
    const ctx = testContext(session);
    await runUsePreset(ctx, { type: 'use_preset', presetId: 'cartoon-strip' }, { confirmed: true });
    const rev = session.doc.conversation.length;
    const again = await runUsePreset(ctx, { type: 'use_preset', presetId: 'cartoon-strip' }, { confirmed: true });
    expect(again.outcome.message).toMatch(/already/);
    expect(session.doc.conversation.length).toBe(rev);
    const bad = await runUsePreset(ctx, { type: 'use_preset', presetId: 'x' }, { confirmed: true });
    expect(bad.outcome).toMatchObject({ status: 'blocked', code: 'BAD_REQUEST' });
  });

  it('withBoard stays off unless the flag is on (the lookup is never called)', async () => {
    let looked = 0;
    const prev = __setPresetBoardLookup(async () => {
      looked += 1;
      return null;
    });
    const session = newSession(kidsDoc());
    const out = await runUsePreset(testContext(session), { type: 'use_preset', presetId: 'noir-ink', withBoard: true }, { confirmed: true });
    // STY-5: off, the words only (the picture is never the board, and never named when it is not added).
    expect(out.outcome.message).toMatch(/^Your book now uses “Noir ink”\./);
    expect(out.outcome.message).not.toMatch(/sample picture/);
    expect(looked).toBe(0);
    expect(session.doc.style.board).toBeFalsy();
    expect(session.doc.style.refs ?? []).toEqual([]);
    __setPresetBoardLookup(prev);
  });

  it('helpers: mergedAvoid drops the old preset’s rules; pickCardOps is a no-op without a card', () => {
    const doc = kidsDoc();
    doc.style = { ...doc.style, presetId: 'noir-ink', avoid: ['full color', 'my rule'] };
    expect(mergedAvoid(doc, { ...getStylePreset('retro-pop')!, avoid: ['neon'] })).toEqual(['neon', 'my rule']);
    expect(pickCardOps(kidsDoc(), 'noir-ink')).toEqual([]);
  });
});

describe('Library actions that are not here yet', () => {
  const ON = { ...DEFAULT_CAPS, simple: true };
  const refuse = async (type: 'library_save' | 'library_use' | 'import_classic_cast', caps = ON) => {
    const session = newSession(kidsDoc());
    const ctx = testContext(session, { caps });
    const out = await runFeatureAction(ctx, ACTION_HANDLERS[type]!, { type } as never, { confirmed: true });
    const said = session.doc.conversation.at(-1)!;
    return { out, said: said.text };
  };

  it('say what the Director can do instead, before anything runs, and charge nothing', async () => {
    for (const type of ['library_save', 'library_use', 'import_classic_cast'] as const) {
      expect(ACTION_HANDLERS[type]?.spend).toBe(false);
      const { out, said } = await refuse(type);
      expect(out.outcome).toMatchObject({ status: 'blocked', code: 'NOT_AVAILABLE' });
      expect(said, type).toMatch(/characters/);
      expect(said, type).toMatch(/any page|again/);
    }
  });

  it('never name the Library to a young creator (owner decision #4)', async () => {
    for (const type of ['library_save', 'library_use', 'import_classic_cast'] as const) {
      const { out, said } = await refuse(type, { ...ON, youngCreator: true });
      expect(said, type).not.toMatch(/librar/i);
      expect(out.outcome.message, type).not.toMatch(/librar/i);
    }
  });
});
