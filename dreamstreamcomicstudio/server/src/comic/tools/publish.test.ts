// @vitest-environment node
// Director publish tools never act (sharing.md §11 #36) + the publish actions (card lifecycle).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeDoc, type ComicDoc } from '../../../../shared/comic/doc.js';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities.js';
import { fakeAssetStore, newSession, plannedDoc, testContext } from '../orchestrator.fakes.js';
import { createDirectorTurn } from '../tools.js';
import * as publication from '../publication/publication.js';
import { createMemoryPublicationStore } from '../publication/store.js';
import { PUBLISH_ACTIONS } from '../actions/publish.js';
import { lineSourceHash } from '../../../../shared/comic/i18n.js';
import { leftOutLine, MAX_CARD_LANGUAGES, publicationSummary, publishCardFor, publishPromptRules, publishToolGroup, releaseSummaryLine } from './publish.js';
import { configureSafety } from '../safety/deps.js';
import { installSafetyFakes, resetSafety } from '../safety/testkit.js';
import { applyOps } from '../../../../shared/comic/ops.js';
import { releaseLookUndoOps, type ReleaseLookCard } from '../../../../shared/comic/release/look.js';
import { rememberTurnTimeZone } from '../history/hooks.js';

const drawn = (): ComicDoc => {
  const doc = plannedDoc('proj-1');
  doc.pages = doc.pages.map((p) => ({
    ...p,
    render: { status: 'ready', history: [], asset: { path: `u/user-1/p/proj-1/img/p${p.n}.webp`, source: 'generated', at: 1, w: 800, h: 1200, safety: { assessed: 'G', at: 1 } } }
  }));
  return doc;
};

const toolsFor = (doc: ComicDoc) => {
  const session = newSession(doc);
  const ctx = testContext(session);
  const turn = createDirectorTurn();
  const tools = Object.fromEntries(publishToolGroup.tools(ctx, turn).map((t) => [t.spec.function.name, t]));
  return { ctx, turn, tools };
};

afterEach(() => vi.restoreAllMocks());

describe('publish tool group', () => {
  it('is offered only once a page is drawn (or a publication exists), all tools FREE', () => {
    const undrawn = newSession(plannedDoc('p0'));
    expect(publishToolGroup.when!(testContext(undrawn), createDirectorTurn())).toBe(false);
    const { ctx, tools } = toolsFor(drawn());
    expect(publishToolGroup.when!(ctx, createDirectorTurn())).toBe(true);
    expect(Object.keys(tools).sort()).toEqual(['add_to_series', 'design_release', 'get_share_link', 'make_collection', 'propose_release_copy', 'publish_comic', 'start_next_issue', 'unpublish_comic', 'update_publication']);
    for (const t of Object.values(tools)) {
      expect(t.cost).toBe('free');
      expect(t.spec.function.description.startsWith('FREE — ')).toBe(true);
    }
    expect(publishToolGroup.promptRules!(drawn())).toContain('Never say a comic is published');
  });

  it('publish_comic NEVER publishes: it posts a pending card and says so', async () => {
    const spy = vi.spyOn(publication, 'publish');
    const spy2 = vi.spyOn(publication, 'publishWithOutcome');
    const { tools, turn } = toolsFor(drawn());
    const text = await tools.publish_comic.execute({ visibility: 'unlisted' });
    expect(spy).not.toHaveBeenCalled();
    expect(spy2).not.toHaveBeenCalled();
    expect(turn.cards).toEqual([expect.objectContaining({ type: 'publish', mode: 'publish', status: 'pending', request: { visibility: 'unlisted' } })]);
    expect(text).toMatch(/3\/3 pages drawn/);
    expect(text).toMatch(/NOT published yet/);
  });

  it('publish_comic refuses bad args and unknown editions honestly', async () => {
    const { tools, turn } = toolsFor(drawn());
    expect(await tools.publish_comic.execute({ visibility: 'everyone' })).toMatch(/^Error: visibility/);
    expect(await tools.publish_comic.execute({ visibility: 'public', languages: ['te'] })).toMatch(/No Telugu edition exists yet/);
    expect(turn.cards).toHaveLength(0);
  });

  it('get_share_link: honest when unpublished; the canonical comics link when live', async () => {
    const { tools } = toolsFor(drawn());
    expect(await tools.get_share_link.execute({})).toMatch(/^Not published yet — offer publish_comic/);
    const doc = drawn();
    doc.publication = { visibility: 'unlisted', status: 'live', slug: 'Ab3dEf6hIj9kLm2nP', publishedRev: 4, publishedAt: Date.now(), languages: ['en'] };
    const live = toolsFor(doc);
    const text = await live.tools.get_share_link.execute({ page: 2 });
    expect(text).toContain('https://comics.dreamstreamstudio.ai/c/Ab3dEf6hIj9kLm2nP?p=2');
    expect(live.turn.cards).toEqual([expect.objectContaining({ type: 'share' })]);
    expect(await live.tools.get_share_link.execute({ language: 'hi' })).toMatch(/edition isn't published/);
  });

  it('on a live link, publish_comic only names the editions it would publish as blockers (readiness lists every edition the doc holds)', async () => {
    const doc = drawn();
    doc.format = { ...doc.format, lettering: 'overlay' };
    doc.i18n = { editions: { hi: { lang: 'hi', lines: {}, balloons: {}, register: 'everyday' } }, glossary: [] };
    doc.publication = { visibility: 'unlisted', status: 'live', slug: 'Ab3dEf6hIj9kLm2nP', publishedRev: 4, publishedAt: Date.now(), languages: ['en'] };
    const { tools } = toolsFor(doc);
    const sourceOnly = await tools.publish_comic.execute({ visibility: 'unlisted' });
    expect(sourceOnly).not.toMatch(/Hindi/);
    expect(sourceOnly).toMatch(/NOT published yet/);
    const withHindi = await tools.publish_comic.execute({ visibility: 'unlisted', languages: ['en', 'hi'] });
    expect(withHindi).toMatch(/Heads-up: Hindi: /);
  });

  it('unpublish_comic posts a confirmation card; update_publication can only offer a new link via a card', async () => {
    const doc = drawn();
    doc.publication = { visibility: 'public', status: 'live', slug: 'Ab3dEf6hIj9kLm2nP', publishedRev: 4, publishedAt: Date.now(), languages: ['en'] };
    const { tools, turn } = toolsFor(doc);
    expect(await tools.unpublish_comic.execute({})).toMatch(/keeps working until the user confirms/);
    expect(await tools.update_publication.execute({ regenerate_link: true })).toMatch(/until the user confirms/);
    expect(turn.cards.map((c) => (c.type === 'publish' ? c.mode : c.type))).toEqual(['unpublish', 'regenerate']);
    // Embedding and the username can be changed from the director too (never only by unpublishing).
    expect(await tools.update_publication.execute({ allow_embed: false, show_creator: false })).toMatch(/Update card shown \(public, embedding off, username hidden\)/);
    expect(turn.cards.at(-1)).toMatchObject({ type: 'publish', mode: 'update', request: { visibility: 'public', languages: ['en'], allowEmbed: false, showCreator: false } });
    expect(await tools.update_publication.execute({})).toMatch(/^Nothing to change\. Settings: .*allow_embed, show_creator/);
    expect(publicationSummary(doc)[0]).toMatch(/^Published: public · \/c\/Ab3…/);
    expect(publicationSummary(doc)[0]).not.toContain('Ab3dEf6hIj9kLm2nP');
  });
});

describe('a young creator’s byline (always off)', () => {
  it('update_publication never offers or carries show_creator for a young creator', async () => {
    const doc = drawn();
    doc.publication = { visibility: 'unlisted', status: 'live', slug: 'Ab3dEf6hIj9kLm2nP', publishedRev: 4, publishedAt: Date.now(), languages: ['en'] };
    const session = newSession(doc);
    const ctx = testContext(session, { caps: { ...DEFAULT_CAPS, youngCreator: true } });
    const turn = createDirectorTurn();
    const tools = Object.fromEntries(publishToolGroup.tools(ctx, turn).map((t) => [t.spec.function.name, t]));
    expect(JSON.stringify(tools.update_publication.spec.function.parameters)).not.toContain('show_creator');
    expect(await tools.update_publication.execute({ show_creator: true })).toMatch(/name never shows/);
    expect(turn.cards).toHaveLength(0);
    expect(await tools.update_publication.execute({ show_creator: true, allow_download: false })).toMatch(/Update card shown/);
    const card = turn.cards.at(-1) as { request?: Record<string, unknown> };
    expect(card.request).not.toHaveProperty('showCreator');
  });
});

// PUB-5: the director's card never asks the server to publish a language that is not ready.
/** Overlay lettering; every `ready` edition fully translated and reviewed, every `unready` one waiting for review. */
const withEditions = (doc: ComicDoc, ready: string[], unready: string[] = []): ComicDoc => {
  doc.format = { ...doc.format, lettering: 'overlay' };
  const lines = doc.pages.flatMap((p) => p.panels.flatMap((pn) => pn.lines));
  const edition = (lang: string, status: 'reviewed' | 'machine') => ({
    lang,
    lines: Object.fromEntries(lines.map((l) => [l.id, { text: `${lang}: ${l.text}`, status, sourceHash: lineSourceHash(l), at: 1 }])),
    balloons: {},
    register: 'everyday' as const
  });
  doc.i18n = { editions: Object.fromEntries([...ready.map((l) => [l, edition(l, 'reviewed')]), ...unready.map((l) => [l, edition(l, 'machine')])]), glossary: [] };
  return doc;
};
// The Share sheet adds a finished language for every account (Edit languages…); the one-tap row is staged.
const LEFT_OUT_TELUGU = "Telugu isn't reviewed yet, so the card leaves it out. Add it from the Share sheet once it's ready.";

describe('publish_comic asks only for finished languages (PUB-5)', () => {
  it('first publish, nothing named: the original plus every finished edition; an unfinished one is named, never a blocker', async () => {
    const { tools, turn } = toolsFor(withEditions(drawn(), ['hi'], ['te']));
    const text = await tools.publish_comic.execute({ visibility: 'unlisted' });
    expect(turn.cards).toEqual([expect.objectContaining({ type: 'publish', mode: 'publish', status: 'pending', request: { visibility: 'unlisted', languages: ['en', 'hi'] } })]);
    expect(text).toContain(LEFT_OUT_TELUGU);
    expect(text).not.toMatch(/Heads-up/);
    expect(text).toMatch(/Publish card shown: unlisted, in English \+ Hindi, 3\/3 pages drawn/);
    expect(text).toMatch(/NOT published yet/);
  });

  it('first publish with the model naming Hindi and Telugu: the card carries Hindi only and names Telugu', async () => {
    const { tools, turn } = toolsFor(withEditions(drawn(), ['hi'], ['te']));
    const text = await tools.publish_comic.execute({ visibility: 'public', languages: ['en', 'hi', 'te'] });
    expect(turn.cards).toEqual([expect.objectContaining({ request: { visibility: 'public', languages: ['en', 'hi'] } })]);
    expect(text).toContain(LEFT_OUT_TELUGU);
    expect(text).not.toMatch(/Heads-up/);
  });

  it('the model names Telugu only: the card publishes the original and names Telugu', async () => {
    const { tools, turn } = toolsFor(withEditions(drawn(), ['hi'], ['te']));
    const text = await tools.publish_comic.execute({ visibility: 'unlisted', languages: ['te'], default_language: 'te' });
    expect(turn.cards).toEqual([expect.objectContaining({ request: { visibility: 'unlisted', languages: ['en'] } })]);
    expect(text).toContain(LEFT_OUT_TELUGU);
  });

  it('"publish it in Hindi" keeps readers starting in Hindi once the original is added to the request', async () => {
    const { tools, turn } = toolsFor(withEditions(drawn(), ['hi'], ['te']));
    await tools.publish_comic.execute({ visibility: 'unlisted', languages: ['hi'] });
    expect(turn.cards).toEqual([expect.objectContaining({ request: { visibility: 'unlisted', languages: ['en', 'hi'], defaultLang: 'hi' } })]);
  });

  it('a code the model spells differently ("HI", "hi-IN") is the doc\'s own edition: a finished Hindi is published, never called untranslated', async () => {
    for (const spelling of ['HI', 'hi-IN', 'Hi']) {
      const { tools, turn } = toolsFor(withEditions(drawn(), ['hi'], ['te']));
      const text = await tools.publish_comic.execute({ visibility: 'unlisted', languages: [spelling] });
      expect(turn.cards).toEqual([expect.objectContaining({ request: { visibility: 'unlisted', languages: ['en', 'hi'], defaultLang: 'hi' } })]);
      expect(text).not.toMatch(/Hindi isn't/);
      expect(text).not.toMatch(/leaves/);
    }
    // The original spelled differently is still the original; the request carries the doc's own keys.
    const { tools, turn } = toolsFor(withEditions(drawn(), ['hi'], ['te']));
    await tools.publish_comic.execute({ visibility: 'unlisted', languages: ['EN', 'HI'] });
    expect(turn.cards).toEqual([expect.objectContaining({ request: { visibility: 'unlisted', languages: ['en', 'hi'] } })]);
    // A live link keeps the model's languages, in the doc's own keys (the server looks editions up by key).
    const doc = withEditions(drawn(), ['hi'], ['te']);
    doc.publication = { visibility: 'unlisted', status: 'live', slug: 'Ab3dEf6hIj9kLm2nP', publishedRev: 4, publishedAt: Date.now(), languages: ['en'] };
    const live = toolsFor(doc);
    const liveText = await live.tools.publish_comic.execute({ visibility: 'unlisted', languages: ['en', 'HI'] });
    expect(live.turn.cards).toEqual([expect.objectContaining({ mode: 'update', request: { visibility: 'unlisted', languages: ['en', 'hi'] } })]);
    expect(liveText).not.toMatch(/Heads-up/);
  });

  it('default_language that is not on the card never moves readers off the edition the card starts them in', async () => {
    // Telugu is unfinished (left out); French has no edition at all (a model slip). Readers still start in Hindi.
    for (const def of ['te', 'fr']) {
      const { tools, turn } = toolsFor(withEditions(drawn(), ['hi'], ['te']));
      await tools.publish_comic.execute({ visibility: 'unlisted', languages: ['hi'], default_language: def });
      expect(turn.cards).toEqual([expect.objectContaining({ request: { visibility: 'unlisted', languages: ['en', 'hi'], defaultLang: 'hi' } })]);
    }
    // An edition on the card is honoured, in the card's own spelling.
    const { tools, turn } = toolsFor(withEditions(drawn(), ['hi', 'ta'], ['te']));
    await tools.publish_comic.execute({ visibility: 'unlisted', default_language: 'TA' });
    expect(turn.cards).toEqual([expect.objectContaining({ request: { visibility: 'unlisted', languages: ['en', 'hi', 'ta'], defaultLang: 'ta' } })]);
    const orig = toolsFor(withEditions(drawn(), ['hi'], ['te']));
    await orig.tools.publish_comic.execute({ visibility: 'unlisted', languages: ['hi'], default_language: 'en' });
    expect(orig.turn.cards).toEqual([expect.objectContaining({ request: { visibility: 'unlisted', languages: ['en', 'hi'], defaultLang: 'en' } })]);
  });

  it('the card cap is the server\'s own: parsePublishRequest takes MAX_CARD_LANGUAGES languages and refuses one more', () => {
    const codes = ['en', 'hi', 'te', 'ta', 'ml', 'kn', 'bn', 'mr', 'gu', 'pa', 'ur', 'es', 'fr', 'de'];
    expect(codes.length).toBeGreaterThan(MAX_CARD_LANGUAGES);
    expect(publication.parsePublishRequest({ visibility: 'unlisted', languages: codes.slice(0, MAX_CARD_LANGUAGES) }).languages).toHaveLength(MAX_CARD_LANGUAGES);
    expect(() => publication.parsePublishRequest({ visibility: 'unlisted', languages: codes.slice(0, MAX_CARD_LANGUAGES + 1) })).toThrow();
  });

  it('several unfinished editions are named together; a comic with no editions keeps the plain request', async () => {
    const doc = withEditions(drawn(), [], ['te', 'ta']);
    const { tools, turn } = toolsFor(doc);
    const text = await tools.publish_comic.execute({ visibility: 'unlisted' });
    expect(turn.cards).toEqual([expect.objectContaining({ request: { visibility: 'unlisted' } })]);
    expect(text).toContain("Telugu and Tamil aren't reviewed yet, so the card leaves them out. Add them from the Share sheet once they're ready.");
    const plain = toolsFor(drawn());
    expect(await plain.tools.publish_comic.execute({ visibility: 'unlisted' })).not.toMatch(/leaves/);
    expect(plain.turn.cards).toEqual([expect.objectContaining({ request: { visibility: 'unlisted' } })]);
  });

  it('caps the card at 12 languages and names the edition past the cap', async () => {
    const ready = ['hi', 'te', 'ta', 'ml', 'kn', 'bn', 'mr', 'gu', 'pa', 'ur', 'es', 'fr'];
    const { tools, turn } = toolsFor(withEditions(drawn(), ready));
    const text = await tools.publish_comic.execute({ visibility: 'unlisted' });
    const card = turn.cards[0] as { request?: { languages?: string[] } };
    expect(card.request?.languages).toEqual(['en', ...ready.slice(0, 11)]);
    expect(text).toContain('One link carries at most 12 languages, so the card leaves out French.');
  });

  it('live link: languages unchanged (a plain Update never adds or drops one); an unready live language stays a named blocker', async () => {
    const doc = withEditions(drawn(), ['hi'], ['te']);
    doc.publication = { visibility: 'unlisted', status: 'live', slug: 'Ab3dEf6hIj9kLm2nP', publishedRev: 4, publishedAt: Date.now(), languages: ['en', 'te'] };
    const { tools, turn } = toolsFor(doc);
    const text = await tools.publish_comic.execute({ visibility: 'unlisted' });
    expect(turn.cards).toEqual([expect.objectContaining({ type: 'publish', mode: 'update', request: { visibility: 'unlisted' } })]);
    expect(text).toMatch(/Heads-up: Telugu: /);
    expect(text).not.toMatch(/leaves/);
    expect(text).not.toMatch(/Hindi/);
  });

  it('publishCardFor is the one builder: the free router gets the same card the tool shows', () => {
    const { card, leftOut } = publishCardFor(withEditions(drawn(), ['hi'], ['te']), 'unlisted');
    expect(card).toMatchObject({ type: 'publish', mode: 'publish', status: 'pending', request: { visibility: 'unlisted', languages: ['en', 'hi'] } });
    expect(leftOut).toEqual([{ lang: 'te', why: 'unreviewed' }]);
    expect(leftOutLine(leftOut)).toBe(LEFT_OUT_TELUGU);
    expect(leftOutLine([])).toBe('');
  });
});

// P2-GATE: the doc mirror keeps saying 'suspended' after a moderator lifts a hold (the row stays
// suspended until the owner republishes). The REST/UI publish checks the live hold flag
// (publishWithOutcome → projectFlags), so the director must too — never the mirror alone.
describe('publish_comic after a moderation pause', () => {
  const suspendedDoc = (): ComicDoc => {
    const doc = drawn();
    doc.publication = { visibility: 'unlisted', status: 'suspended', slug: 'Ab3dEf6hIj9kLm2nP', publishedRev: 4, publishedAt: Date.now(), languages: ['en'] };
    return doc;
  };
  afterEach(() => resetSafety());

  it('while the hold is on: refuses, shows no card', async () => {
    const fakes = installSafetyFakes();
    fakes.store.projects.set('proj-1', { ownerUserId: 'user-1', isForcedPrivate: true });
    const { tools, turn } = toolsFor(suspendedDoc());
    expect(await tools.publish_comic.execute({ visibility: 'unlisted' })).toMatch(/paused by moderation/);
    expect(turn.cards).toEqual([]);
  });

  it('once a moderator lifted the hold: offers the Publish card like the Share sheet does (a fresh publish, not an update)', async () => {
    const fakes = installSafetyFakes();
    fakes.store.projects.set('proj-1', { ownerUserId: 'user-1', isForcedPrivate: false });
    const { tools, turn } = toolsFor(suspendedDoc());
    const text = await tools.publish_comic.execute({ visibility: 'unlisted' });
    expect(text).toMatch(/Publish card shown/);
    expect(text).toMatch(/NOT published yet/);
    expect(turn.cards).toEqual([expect.objectContaining({ type: 'publish', mode: 'publish', status: 'pending', request: { visibility: 'unlisted' } })]);
    // The summary no longer forbids the offer outright: publish_comic itself checks the hold.
    expect(publicationSummary(suspendedDoc())[0]).toMatch(/publish_comic.*checks/);
    // publishWithOutcome keeps a suspended row's slug (only the asset key is fresh), so nothing here may
    // promise the user a NEW link — the director would repeat it.
    expect(publicationSummary(suspendedDoc())[0]).not.toMatch(/new link/i);
    expect(publicationSummary(suspendedDoc())[0]).toMatch(/same link/i);
    expect(text).not.toMatch(/new link/i);
  });

  it('once the hold is lifted, the paused link keeps its own languages: finished editions are never added to the republish', async () => {
    const fakes = installSafetyFakes();
    fakes.store.projects.set('proj-1', { ownerUserId: 'user-1', isForcedPrivate: false });
    const doc = withEditions(drawn(), ['hi']);
    doc.publication = { visibility: 'unlisted', status: 'suspended', slug: 'Ab3dEf6hIj9kLm2nP', publishedRev: 4, publishedAt: Date.now(), languages: ['en'] };
    const { tools, turn } = toolsFor(doc);
    const text = await tools.publish_comic.execute({ visibility: 'unlisted' });
    expect(turn.cards).toEqual([expect.objectContaining({ type: 'publish', mode: 'publish', status: 'pending', request: { visibility: 'unlisted' } })]);
    expect(text).not.toMatch(/leaves/);
    expect(text).not.toMatch(/Hindi/);
  });

  it("can't tell (lookup failed, no row, someone else's project): stays refused, honestly", async () => {
    const fakes = installSafetyFakes();
    configureSafety({
      store: Object.assign(Object.create(fakes.store), {
        projectInfo: async () => {
          throw Object.assign(new Error('connection failure'), { code: '08006' });
        }
      })
    });
    const failing = toolsFor(suspendedDoc());
    expect(await failing.tools.publish_comic.execute({ visibility: 'unlisted' })).toMatch(/couldn.t check/i);
    expect(failing.turn.cards).toEqual([]);

    const none = installSafetyFakes();
    const missing = toolsFor(suspendedDoc());
    expect(await missing.tools.publish_comic.execute({ visibility: 'unlisted' })).toMatch(/couldn.t check/i);
    none.store.projects.set('proj-1', { ownerUserId: 'someone-else', isForcedPrivate: false });
    expect(await missing.tools.publish_comic.execute({ visibility: 'unlisted' })).toMatch(/couldn.t check/i);
    expect(missing.turn.cards).toEqual([]);
  });
});

describe('publish actions (the user tap)', () => {
  it('publish: card pending → done with the link, a success message, and failures stay honest', async () => {
    const doc = drawn();
    doc.conversation = [{ id: 'm1', role: 'assistant', text: 'Ready?', at: 1, cards: [{ type: 'publish', id: 'card-1', mode: 'publish', status: 'pending', request: { visibility: 'unlisted' } }] }];
    const session = newSession(doc);
    const ctx = testContext(session, { assets: fakeAssetStore() });
    const store = createMemoryPublicationStore();
    store.seedProject('proj-1', 'user-1');
    const gate = async (_c: unknown, _d: ComicDoc, o: { pageIds: string[]; includeCover: boolean }) => ({
      status: 'cleared' as const,
      rating: 'PG' as const,
      pages: Object.fromEntries(o.pageIds.map((id) => [id, { status: 'pass' as const, reasons: [] }])),
      cover: null,
      text: { status: 'pass' as const, reasons: [] },
      checkedHash: '',
      costUsd: 0
    });
    const restore = publication.configurePublication({ store, gate, renderOg: async () => ({ jpeg: Buffer.from('x'), w: 1200, h: 630, themeColor: '#000000' }), publicUrl: (p) => `https://cdn.test/${p}` });
    publication.__resetPublishBudget();
    try {
      const handler = PUBLISH_ACTIONS.find((h) => h.type === 'publish')!;
      const started = await handler.run(ctx, { type: 'publish', cardId: 'card-1', request: { visibility: 'unlisted' } }, { confirmed: true });
      expect(started.outcome.status).toBe('done');
      const card = ctx.session.doc.conversation[0].cards![0];
      expect(card).toMatchObject({ status: 'done', result: { url: expect.stringMatching(/^https:\/\/comics\.dreamstreamstudio\.ai\/c\/[A-Za-z0-9]{17}$/) } });
      const last = ctx.session.doc.conversation.at(-1)!;
      expect(last.role).toBe('assistant');
      expect(last.text).toMatch(/^Published!/);

      // Decline only marks the card.
      const decline = PUBLISH_ACTIONS.find((h) => h.type === 'decline_publish')!;
      await decline.run(ctx, { type: 'decline_publish', cardId: 'card-1' }, { confirmed: false });
      expect(ctx.session.doc.conversation[0].cards![0]).toMatchObject({ status: 'declined' });

      // A refusal marks the card failed with the honest reason.
      store.forcePrivate('proj-1');
      const again = await handler.run(ctx, { type: 'publish', cardId: 'card-1', request: { visibility: 'public' } }, { confirmed: true });
      expect(again.outcome.status).toBe('blocked');
      expect(ctx.session.doc.conversation[0].cards![0]).toMatchObject({ status: 'failed', result: { error: expect.stringMatching(/paused by DreamStream moderation/) } });
    } finally {
      restore();
    }
  });

  it('publish: a cover the safety check blocks is left out AND the owner is told so', async () => {
    const doc = drawn();
    doc.cover = { title: 'Spice Run', render: { status: 'ready', history: [], asset: { path: 'u/user-1/p/proj-1/img/cover.webp', source: 'generated', at: 1, w: 800, h: 1200 } } };
    const session = newSession(doc);
    const ctx = testContext(session, { assets: fakeAssetStore() });
    const store = createMemoryPublicationStore();
    store.seedProject('proj-1', 'user-1');
    const gate = async (_c: unknown, _d: ComicDoc, o: { pageIds: string[]; includeCover: boolean }) => ({
      status: 'cleared' as const,
      rating: 'PG' as const,
      pages: Object.fromEntries(o.pageIds.map((id) => [id, { status: 'pass' as const, reasons: [] }])),
      cover: { status: 'blocked' as const, reasons: ['violence'] },
      text: { status: 'pass' as const, reasons: [] },
      checkedHash: '',
      costUsd: 0
    });
    const restore = publication.configurePublication({ store, gate, renderOg: async () => ({ jpeg: Buffer.from('x'), w: 1200, h: 630, themeColor: '#000000' }), publicUrl: (p) => `https://cdn.test/${p}` });
    publication.__resetPublishBudget();
    try {
      const handler = PUBLISH_ACTIONS.find((h) => h.type === 'publish')!;
      const started = await handler.run(ctx, { type: 'publish', request: { visibility: 'unlisted' } }, { confirmed: true });
      expect(started.outcome.status).toBe('done');
      expect(ctx.session.doc.conversation.at(-1)!.text).toMatch(/cover didn’t pass the content check/);
      expect(store.rows.get('proj-1')!.snapshot!.cover.render.asset).toBeUndefined();
    } finally {
      restore();
    }
  });

  it('Library naming (DS-R0): the replies say "listed in the Library", "in the Library + link" and "Link only", never the gallery', async () => {
    const doc = drawn();
    const session = newSession(doc);
    const ctx = testContext(session, { assets: fakeAssetStore() });
    const store = createMemoryPublicationStore();
    store.seedProject('proj-1', 'user-1');
    const gate = async (_c: unknown, _d: ComicDoc, o: { pageIds: string[]; includeCover: boolean }) => ({
      status: 'cleared' as const,
      rating: 'PG' as const,
      pages: Object.fromEntries(o.pageIds.map((id) => [id, { status: 'pass' as const, reasons: [] }])),
      cover: null,
      text: { status: 'pass' as const, reasons: [] },
      checkedHash: '',
      costUsd: 0
    });
    const restore = publication.configurePublication({ store, gate, renderOg: async () => ({ jpeg: Buffer.from('x'), w: 1200, h: 630, themeColor: '#000000' }), publicUrl: (p) => `https://cdn.test/${p}` });
    publication.__resetPublishBudget();
    try {
      const publish = PUBLISH_ACTIONS.find((h) => h.type === 'publish')!;
      const update = PUBLISH_ACTIONS.find((h) => h.type === 'update_publication')!;
      expect((await publish.run(ctx, { type: 'publish', request: { visibility: 'public' } }, { confirmed: true })).outcome.status).toBe('done');
      expect(ctx.session.doc.conversation.at(-1)!.text).toMatch(/^Published! Anyone with the link, and it’s listed in the Library can read it/);
      expect((await update.run(ctx, { type: 'update_publication', patch: { visibility: 'unlisted' } }, { confirmed: true })).outcome.status).toBe('done');
      expect(ctx.session.doc.conversation.at(-1)!.text).toBe("Link settings saved — it's now Link only.");
      expect((await update.run(ctx, { type: 'update_publication', patch: { visibility: 'public' } }, { confirmed: true })).outcome.status).toBe('done');
      expect(ctx.session.doc.conversation.at(-1)!.text).toBe("Link settings saved — it's now in the Library + link.");
      expect(ctx.session.doc.conversation.map((m) => m.text).join('\n')).not.toMatch(/gallery|unlisted \(link only\)/i);
    } finally {
      restore();
    }
    // The director's rule and the publish_comic description use the same names as the Share sheet.
    const rules = String(publishToolGroup.promptRules?.(drawn()) ?? '');
    expect(rules).toContain('mention that Library + link (public) also lists it in the Library.');
    const { tools } = toolsFor(drawn());
    expect(tools.publish_comic.spec.function.description).toContain('Link only (unlisted) = anyone with the link; Library + link (public) = also listed in the Library.');
    expect(`${rules}\n${tools.publish_comic.spec.function.description}`).not.toMatch(/gallery/i);
  });

  it('update_publication tells the director that Update republishes the current version', async () => {
    const doc = drawn();
    doc.publication = { visibility: 'unlisted', status: 'live', slug: 'Ab3dEf6hIj9kLm2nP', publishedRev: 4, publishedAt: Date.now(), languages: ['en'] };
    const { tools, turn } = toolsFor(doc);
    expect(await tools.update_publication.execute({ allow_download: false })).toMatch(/edits made since publishing go live too/);
    expect(turn.cards).toMatchObject([{ type: 'publish', mode: 'update', request: { visibility: 'unlisted', allowDownload: false } }]);
  });
});

describe('release look tools (PUB-1): free, applied at once, with Undo on the card', () => {
  const lettered = (): ComicDoc => {
    const doc = drawn();
    doc.cover = { ...doc.cover, title: 'Spice Run', lettering: 'overlay', render: { status: 'ready', history: [], asset: { path: 'u/user-1/p/proj-1/img/cover.webp', source: 'generated', at: 1, w: 800, h: 1200, safety: { assessed: 'G', at: 1 } } } };
    return doc;
  };

  it('design_release applies a title look, kicker, badge and card in one commit and shows the before/after card (nothing spent, nothing asked)', async () => {
    const { ctx, turn, tools } = toolsFor(lettered());
    const text = await tools.design_release.execute({ title_look: 'storybook', title_colour: '#FFCC00', kicker: 'Book one', badge: 'No. 2', card: 'poster', card_line: 'Maya races the market' });
    expect(text).toMatch(/Release look is now: Poster card · Storybook title · “Book one” · No\. 2 \(free, applied; the card shows Undo\)/);
    const doc = ctx.session.doc;
    expect(doc.cover.titleStyle?.preset).toBe('storybook');
    expect(doc.cover.titleStyle?.title?.textColor).toBe('#ffcc00');
    expect([doc.cover.kicker, doc.cover.badge]).toEqual(['Book one', { kind: 'text', text: 'No. 2' }]);
    expect(doc.release).toEqual({ v: 1, card: { template: 'poster', line: 'Maya races the market' } });
    expect(turn.cards).toEqual([expect.objectContaining({ type: 'release_look', before: {}, after: expect.objectContaining({ preset: 'storybook', kicker: 'Book one' }) })]);
    expect(turn.cards.some((c) => c.type === 'options' || c.type === 'publish')).toBe(false);
    expect(ctx.billingFake.reserves).toHaveLength(0);
    expect(tools.design_release.cost).toBe('free');
    // Asking again for the same look changes nothing.
    expect(await tools.design_release.execute({ title_look: 'storybook' })).toMatch(/Nothing to change/);
  });

  it('design_release refuses sales words, links and a card line that names nobody from the book; an Issue card needs a badge number', async () => {
    const { ctx, tools, turn } = toolsFor(lettered());
    expect(await tools.design_release.execute({ card_line: 'The most epic must-read of the year!' })).toMatch(/^Error: card_line/);
    expect(await tools.design_release.execute({ kicker: 'Read it at example.com' })).toMatch(/^Error: kicker/);
    expect(await tools.design_release.execute({ card_line: 'A story about a day' })).toMatch(/^Error: card_line/);
    expect(await tools.design_release.execute({ card: 'issue' })).toMatch(/can't be drawn for this comic yet: Add a badge/);
    expect(await tools.design_release.execute({ title_look: 'gothic' })).toMatch(/^Error: title_look/);
    expect(ctx.session.doc.release).toBeUndefined();
    expect(turn.cards).toHaveLength(0);
  });

  it('a live comic says readers see the new look after Update; a painted title is named honestly', async () => {
    const doc = drawn();
    doc.cover = { ...doc.cover, title: 'Spice Run', lettering: 'in_art' };
    doc.publication = { visibility: 'unlisted', status: 'live', slug: 'Ab3dEf6hIj9kLm2nP', publishedRev: 4, publishedAt: Date.now(), languages: ['en'] };
    const { tools } = toolsFor(doc);
    const text = await tools.design_release.execute({ title_look: 'manga' });
    expect(text).toMatch(/painted into the art/);
    expect(text).toMatch(/Readers see it after the user taps Update/);
  });

  it('a handmade book keeps its cover: only its card can change', async () => {
    const doc = normalizeDoc({ ...lettered(), handmade: { v: 1 } as unknown as ComicDoc['handmade'] });
    const { ctx, tools } = toolsFor(doc);
    expect(await tools.design_release.execute({ kicker: 'Book one' })).toMatch(/handmade book keeps its cover/);
    expect(ctx.session.doc.cover.kicker).toBeUndefined();
    expect(await tools.design_release.execute({ kicker: 'Book one', card: 'poster' })).toMatch(/only the link card changed/);
    expect(ctx.session.doc.cover.kicker).toBeUndefined();
    expect(ctx.session.doc.release?.card?.template).toBe('poster');
  });

  it('propose_release_copy gives the facts and passing lines from the first part of the book, never a question', async () => {
    const { tools, turn } = toolsFor(lettered());
    const text = await tools.propose_release_copy.execute({});
    expect(text).toContain('Title: Spice Run');
    expect(text).toContain('Leads: Maya');
    expect(text).toContain('Places: Spice Market');
    expect(text).toMatch(/Copy rules:/);
    expect(turn.cards).toHaveLength(0);
  });

  it('the card keeps the cover’s exact title style from before, so its Undo puts the title back where it was', async () => {
    const { ctx, turn, tools } = toolsFor(lettered());
    expect(ctx.session.doc.cover.titleStyle).toBeUndefined();
    await tools.design_release.execute({ title_look: 'poster' });
    expect(turn.cards[0]).toMatchObject({ type: 'release_look', beforeTitleStyle: null });
    const undo = releaseLookUndoOps(ctx.session.doc, turn.cards[0] as ReleaseLookCard);
    const back = applyOps(ctx.session.doc, undo);
    expect(back.cover).not.toHaveProperty('titleStyle');
  });

  it('the Quote card takes one of the book’s own lines, word for word; the Cover card takes no line, tone or quote', async () => {
    const { ctx, tools } = toolsFor(lettered());
    const facts = await tools.propose_release_copy.execute({});
    const quoted = /Lines from the book[^\n]*\n- "([^"]+)"/.exec(facts)?.[1];
    expect(quoted).toBeTruthy();
    expect(await tools.design_release.execute({ quote: `“${quoted}”` })).toMatch(/Quote card/);
    expect(ctx.session.doc.release?.card).toMatchObject({ template: 'quote', quoteLineId: expect.any(String) });
    expect(await tools.design_release.execute({ quote: 'Words nobody in this book ever said' })).toMatch(/^Error: quote/);
    expect(await tools.design_release.execute({ card: 'cover', card_line: 'Maya races the market' })).toMatch(/Cover card shows the comic's own title/);
    // Going back to the Cover card drops the design's choices (nothing stored that nobody can see).
    await tools.design_release.execute({ card: 'poster', card_line: 'Maya races the market' });
    await tools.design_release.execute({ card: 'cover' });
    expect(ctx.session.doc.release).toBeUndefined();
  });

  it('the summary names the release look only when there is one, and the rules forbid asking', () => {
    const doc = lettered();
    expect(releaseSummaryLine(doc)).toEqual([]);
    doc.release = { v: 1, card: { template: 'quote' } };
    expect(releaseSummaryLine(doc)).toEqual(['Release look: Quote card. Change it with design_release (free).']);
    expect(publishPromptRules()).toMatch(/no ask_user/);
    expect(publishPromptRules(true)).not.toMatch(/Library \+ link/);
  });
});


describe('publish_comic release_at (PUB-5: "send it to grandma Sunday morning")', () => {
  const NOW = Date.UTC(2026, 11, 11, 10, 0); // a Friday morning in London
  const scheduled = (on: boolean, tz?: string) => {
    const session = newSession(drawn());
    const ctx = testContext(session, { caps: { ...DEFAULT_CAPS, ...(on ? { releaseScheduling: true } : {}) } });
    if (tz) rememberTurnTimeZone(ctx, tz);
    const turn = createDirectorTurn();
    const tools = Object.fromEntries(publishToolGroup.tools(ctx, turn).map((t) => [t.spec.function.name, t]));
    return { ctx, turn, tools };
  };
  afterEach(() => vi.useRealTimers());

  it('is offered only once scheduling is on, and the rules say how to ask', () => {
    const off = scheduled(false);
    expect(off.tools.publish_comic.spec.function.parameters).not.toHaveProperty('properties.release_at');
    expect(publishToolGroup.promptRules!(drawn(), off.ctx)).not.toContain('SCHEDULE');
    const on = scheduled(true);
    expect(on.tools.publish_comic.spec.function.parameters).toHaveProperty('properties.release_at');
    expect(publishToolGroup.promptRules!(drawn(), on.ctx)).toContain('SCHEDULE (publish_comic release_at');
  });

  it('reads the day in the person’s zone, puts the time on the card, and says it back; "now" releases', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const { tools, turn } = scheduled(true, 'Europe/London');
    const text = await tools.publish_comic.execute({ visibility: 'unlisted', release_at: 'sunday morning' });
    expect(turn.cards[0]).toMatchObject({ type: 'publish', status: 'pending', request: { visibility: 'unlisted', releaseAt: Date.UTC(2026, 11, 13, 9, 0), releaseTz: 'Europe/London' } });
    expect(text).toContain('It comes out Sunday 13 December at 9:00 am, London time.');
    expect(text).toMatch(/NOT published yet/);

    const ny = scheduled(true, 'America/New_York');
    await ny.tools.publish_comic.execute({ visibility: 'public', release_at: 'friday 18:00' });
    expect(ny.turn.cards[0]).toMatchObject({ request: { releaseAt: Date.UTC(2026, 11, 11, 23, 0), releaseTz: 'America/New_York' } });

    const now = scheduled(true, 'Europe/London');
    await now.tools.publish_comic.execute({ visibility: 'public', release_at: 'now' });
    expect(now.turn.cards[0]).toMatchObject({ request: { visibility: 'public', releaseAt: null } });
  });

  it('a time it cannot read, or one too far off, is an error to fix; without scheduling no card is shown', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const { tools, turn } = scheduled(true, 'Europe/London');
    expect(await tools.publish_comic.execute({ visibility: 'unlisted', release_at: 'next blue moon' })).toMatch(/^Error: /);
    expect(await tools.publish_comic.execute({ visibility: 'unlisted', release_at: '2027-06-01 09:00' })).toMatch(/^Error: .*60 days/);
    expect(turn.cards).toEqual([]);
    const off = scheduled(false, 'Europe/London');
    expect(await off.tools.publish_comic.execute({ visibility: 'unlisted', release_at: 'sunday morning' })).toMatch(/isn’t switched on yet/);
    expect(off.turn.cards).toEqual([]);
  });

  it('the summary tells the Director a link is scheduled, and when, in the zone it was set in', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const doc = drawn();
    const friday6 = Date.UTC(2026, 11, 18, 18, 0);
    doc.publication = { status: 'live', visibility: 'unlisted', slug: 'AbCdEfGhIjKlMnOpQ', languages: ['en'], publishedRev: 1, publishedAt: 1, releaseAt: friday6, releaseTz: 'America/Los_Angeles' };
    expect(publicationSummary(doc).join('\n')).toContain('Scheduled: comes out Friday 18 December at 10:00 am, Los Angeles time');
    // A mirror from before the zone was kept: UTC, said as UTC.
    doc.publication = { ...doc.publication!, releaseTz: undefined };
    expect(publicationSummary(doc).join('\n')).toContain('Scheduled: comes out Friday 18 December at 6:00 pm, UTC time');
    doc.publication = { ...doc.publication!, releaseAt: NOW - 1000 };
    expect(publicationSummary(doc).join('\n')).not.toContain('Scheduled');
  });

  it('a comic readers already have is never scheduled again: no card, and the way forward said', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const { tools, turn, ctx } = scheduled(true, 'Europe/London');
    ctx.session.doc.publication = { status: 'live', visibility: 'unlisted', slug: 'AbCdEfGhIjKlMnOpQ', languages: ['en'], publishedRev: 1, publishedAt: 1 };
    expect(await tools.publish_comic.execute({ visibility: 'unlisted', release_at: 'friday 18:00' })).toMatch(/already out.*No card was shown/);
    expect(turn.cards).toEqual([]);
    // Still scheduled: a new time is a new card.
    ctx.session.doc.publication = { ...ctx.session.doc.publication!, releaseAt: Date.UTC(2026, 11, 13, 9, 0) };
    await tools.publish_comic.execute({ visibility: 'unlisted', release_at: 'friday 18:00' });
    expect(turn.cards[0]).toMatchObject({ request: { releaseAt: Date.UTC(2026, 11, 11, 18, 0) } });
  });
});
