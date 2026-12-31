// @vitest-environment node
// P1-PUBLISH server tests (sharing.md §11 #18–27, contract §9.3 exact key sets).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { DEFAULT_SETTINGS, normalizeDoc, type AssetRef, type ComicDoc, type RenderState } from '../../../../shared/comic/doc.js';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities.js';
import { editionProgress, editionReadiness, fallbackLineIds, lineSourceHash, localizeDoc } from '../../../../shared/comic/i18n.js';
import { ASSET_KEY_RE, SLUG_RE, type ShareCard } from '../../../../shared/comic/publication.js';
import { effectiveRating, publishableText, safetyStatusOf, type SafetyStatus } from '../../../../shared/comic/safety.js';
import { __resetSharpSlotPeakForTests, sharpSlotStats, withSharpSlot } from '../imageMeasure.js';
import { fakeAssetStore, newSession, plannedDoc, testContext, type FakeAssetStore, type TestContext } from '../orchestrator.fakes.js';
import { runPublishGate, type PublishGateResult } from '../safety/index.js';
import { installSafetyFakes, resetSafety, TERMS } from '../safety/testkit.js';
import { buildPublicSnapshot, getReadiness, loadPublicByProjectId, newAssetKey, newSlug, publish, regenerateLink, removePublicationObjects, unpublish, updatePublication } from './index.js';
import { escPango, ogHash, ratingMeta, renderOgCard, scriptsCovered, vendoredFontFiles, type OgRenderInput } from './ogImage.js';
import {
  __resetOrphanSweep,
  __resetPublishBudget,
  cardPatchOps,
  maybeSweepOrphans,
  ORPHAN_SWEEP_EVERY_MS,
  OUTSIDE_IMAGE_STATUS,
  SWEEP_GRACE_MS,
  ALREADY_OUT,
  configurePublication,
  parsePublishRequest,
  parseSettingsPatch,
  payloadOf,
  publicationRatingOf,
  PublishError,
  publishWithOutcome,
  SCHEDULING_OFF,
  sweepOrphanPublications
} from './publication.js';
import { contentFingerprint, fingerprintMatches, languagesLabel, legacyContentFingerprint, planSnapshot, snapshotPaths } from './snapshot.js';
import { castPageShown, castPlateMembers } from '../../../../shared/comic/finish.js';
import { tableReadStatus } from '../../../../shared/comic/tableRead.js';
import { createMemoryPublicationStore, type MemoryPublicationStore } from './store.js';
import { createEmptyDoc } from '../../../../shared/comic/doc.js';
import { readPublicPointer, readPublicSeries } from '../../../../shared/comic/release/set.js';
import { __resetSessionsForTests } from '../session.js';
import { createMemoryDocStore } from '../store.js';
import { configureSeriesRefresh } from '../sets/refresh.js';
import type { PublicationRow } from './index.js';

const USER = 'user-1';
const PRIVATE = {
  premise: 'PRIVATE-PREMISE secret recipe theft',
  spec: 'PRIVATE-STYLE-SPEC clean outlines',
  look: 'PRIVATE-LOOK red scarf',
  action: 'PRIVATE-ACTION Maya leaps',
  summary: 'PRIVATE-SUMMARY page beat',
  convo: 'PRIVATE-CONVO my phone number is 555',
  memory: 'PRIVATE-MEMORY',
  script: 'PRIVATE-SCRIPT',
  gloss: 'PRIVATE-GLOSS',
  qcIssue: 'PRIVATE-QC-ISSUE',
  model: 'PRIVATE-MODEL-ID',
  direction: 'PRIVATE-COVER-DIRECTION',
  turnHook: 'PRIVATE-TURN-HOOK'
};

const asset = (name: string, extra: Partial<AssetRef> = {}): AssetRef => ({
  path: `u/${USER}/p/proj-1/img/${name}.webp`,
  w: 1024,
  h: 1536,
  source: 'generated',
  at: 1,
  model: PRIVATE.model,
  safety: { assessed: 'G', at: 1, by: 'qc' },
  derivedFrom: `u/${USER}/p/proj-1/img/${name}-draft.webp`,
  variants: [
    { path: `u/${USER}/p/proj-1/img/${name}_w480.webp`, w: 480, h: 720 },
    { path: `u/${USER}/p/proj-1/img/${name}_w1080.webp`, w: 1080, h: 1620 }
  ],
  ...extra
});

const ready = (name: string, extra: Partial<AssetRef> = {}): RenderState => ({
  status: 'ready',
  asset: asset(name, extra),
  history: [{ ...asset(`${name}-old`), note: 'PRIVATE-HISTORY' }],
  model: PRIVATE.model,
  qc: { score: 0.9, issues: [PRIVATE.qcIssue], checkedAt: 2, model: PRIVATE.model, panelBoxes: [{ x: 0, y: 0, w: 1, h: 0.5 }] },
  specHash: 'spec'
});

/** plannedDoc enriched with every kind of private data, 3 drawn pages + cover. */
function richDoc(): ComicDoc {
  const doc = plannedDoc('proj-1');
  doc.directorDraft = { status: 'ready', idea: 'PRIVATE-DIRECTOR-DRAFT' };
  doc.brief = { ...doc.brief, premise: PRIVATE.premise, notes: ['PRIVATE-NOTE'], audience: 'kids 8+' };
  doc.style = { ...doc.style, status: 'locked', spec: PRIVATE.spec, palette: ['#fff'], refs: [{ ...asset('style-ref'), path: `u/${USER}/p/proj-1/ref/style.webp` }], options: [] };
  doc.cast = doc.cast.map((c) => ({ ...c, look: { ...c.look, summary: PRIVATE.look }, personality: 'PRIVATE-PERSONALITY', voice: 'PRIVATE-VOICE', refs: [{ ...asset('face'), path: `u/${USER}/p/proj-1/ref/face.webp` }], sheet: ready(`sheet-${c.id}`) }));
  doc.pages = doc.pages.map((p) => ({
    ...p,
    summary: PRIVATE.summary,
    turnHook: PRIVATE.turnHook,
    panels: p.panels.map((pn) => ({ ...pn, action: PRIVATE.action, mood: 'PRIVATE-MOOD', angle: 'PRIVATE-ANGLE' })),
    render: ready(`p${p.n}`),
    balloons: [{ lineId: `ln_${p.n}_2`, x: 0.1, y: 0.1, w: 0.3 }]
  }));
  doc.cover = { title: 'Spice Run', tagline: 'Hot on the trail', direction: PRIVATE.direction, render: ready('cover') };
  doc.conversation = [{ id: 'm1', role: 'user', text: PRIVATE.convo, at: 1, attachments: [{ ...asset('att'), path: `u/${USER}/p/proj-1/ref/att.webp` }] }];
  doc.memory = PRIVATE.memory;
  doc.source = { script: PRIVATE.script };
  doc.spend = { totalUsd: 1.23, byKind: { page: 1.23 }, entries: [{ id: 's', at: 1, kind: 'page', label: 'x', usd: 1.23, byok: false, estimated: false }] };
  doc.settings = { ...doc.settings, budgetUsd: 50, imageModelOverride: PRIVATE.model };
  doc.i18n = {
    editions: {
      hi: { lang: 'hi', lines: { ln_1_2: { text: 'नमस्ते', status: 'machine', sourceHash: 'x', gloss: PRIVATE.gloss, at: 1 } }, balloons: {}, register: 'everyday' }
    },
    glossary: [{ id: 'g', term: 'Maya', kind: 'character', policy: 'keep', forms: {}, note: 'PRIVATE-GLOSSARY' }]
  };
  doc.archive = [{ ...asset('archived'), targetKey: 'page:pg_1', label: 'Page 1', archivedAt: 1 }];
  doc.safety = { ipNoted: ['PRIVATE-IP'] };
  doc.planStatus = 'approved';
  return doc;
}

/** A complete, reviewed, current edition of every spoken line: what editionReadiness() calls publishable. */
function withReviewedEdition(doc: ComicDoc, lang: string): ComicDoc {
  doc.format = { ...doc.format, lettering: 'overlay' };
  const lines = doc.pages.flatMap((p) => p.panels.flatMap((pn) => pn.lines)).filter((l) => l.text.trim());
  const translated = Object.fromEntries(lines.map((l) => [l.id, { text: `${lang.toUpperCase()}:${l.text}`, status: 'reviewed' as const, sourceHash: lineSourceHash(l), at: 1 }]));
  doc.i18n = { editions: { ...(doc.i18n?.editions || {}), [lang]: { lang, lines: translated, balloons: {}, register: 'everyday' } }, glossary: doc.i18n?.glossary || [] };
  return doc;
}

const gateFor =
  (statuses: Record<string, SafetyStatus> = {}, overall?: PublishGateResult['status'], rating: PublishGateResult['rating'] = 'PG') =>
  async (_ctx: unknown, _doc: ComicDoc, opts: { pageIds: string[]; includeCover: boolean }): Promise<PublishGateResult> => {
    const pages = Object.fromEntries(opts.pageIds.map((id) => [id, { status: statuses[id] ?? 'pass', reasons: statuses[id] === 'blocked' ? ['violence'] : [] }]));
    const anyBad = Object.values(pages).some((p) => p.status === 'blocked');
    const anyUnsure = Object.values(pages).some((p) => p.status === 'unchecked');
    return {
      status: overall ?? (anyBad ? 'blocked' : anyUnsure ? 'needs_check' : 'cleared'),
      rating,
      pages,
      cover: opts.includeCover ? { status: statuses.cover ?? 'pass', reasons: [] } : null,
      text: { status: statuses.text ?? 'pass', reasons: [] },
      checkedHash: 'h1',
      costUsd: 0
    };
  };

/** A gate that judges the asset it is handed (verdict → status), like the real one minus the network. */
const judgingGate = async (_ctx: unknown, doc: ComicDoc, opts: { pageIds: string[]; includeCover: boolean }): Promise<PublishGateResult> => {
  const statusOf = (a?: AssetRef): SafetyStatus => (safetyStatusOf(a?.safety, 'PG') === 'pass' ? 'pass' : 'blocked');
  const pages = Object.fromEntries(opts.pageIds.map((id) => [id, { status: statusOf(doc.pages.find((p) => p.id === id)?.render.asset), reasons: [] }]));
  const anyBad = Object.values(pages).some((p) => p.status === 'blocked');
  return { status: anyBad ? 'blocked' : 'cleared', rating: 'PG', pages, cover: opts.includeCover ? { status: statusOf(doc.cover.render.asset), reasons: [] } : null, text: { status: 'pass', reasons: [] }, checkedHash: 'h2', costUsd: 0 };
};

const fakeOg = async () => ({ jpeg: Buffer.from('fake-jpeg'), w: 1200 as const, h: 630 as const, themeColor: '#123456' });

let store: MemoryPublicationStore;
let ctx: TestContext;
let assets: FakeAssetStore;
let restore: () => void;
let clock = 1_800_000_000_000;

const setup = (doc: ComicDoc = richDoc(), statuses: Record<string, SafetyStatus> = {}) => {
  const session = newSession(doc);
  assets = fakeAssetStore();
  ctx = testContext(session, { assets });
  store = createMemoryPublicationStore();
  store.seedProject(doc.id, USER);
  restore?.();
  restore = configurePublication({ store, gate: gateFor(statuses) as never, now: () => clock, renderOg: fakeOg, publicUrl: (p) => `https://cdn.test/${p}` });
};

beforeEach(() => {
  __resetPublishBudget();
  clock += 3_600_000;
  setup();
});
afterEach(() => restore?.());

const keys = (o: object) => Object.keys(o).sort();

describe('identifiers', () => {
  it('newSlug: 10k unique 17-char base62 slugs with no modulo bias (χ² sanity)', () => {
    const seen = new Set<string>();
    const counts = new Map<string, number>();
    for (let i = 0; i < 10_000; i += 1) {
      const s = newSlug();
      expect(SLUG_RE.test(s)).toBe(true);
      seen.add(s);
      for (const ch of s) counts.set(ch, (counts.get(ch) || 0) + 1);
    }
    expect(seen.size).toBe(10_000);
    expect(counts.size).toBe(62);
    const total = 10_000 * 17;
    const expected = total / 62;
    const chi2 = [...counts.values()].reduce((sum, c) => sum + (c - expected) ** 2 / expected, 0);
    // 61 degrees of freedom: p = 0.0001 critical value ≈ 110. A modulo bias (byte % 62) gives > 300.
    expect(chi2).toBeLessThan(110);
    expect(ASSET_KEY_RE.test(newAssetKey())).toBe(true);
  });
});

describe('buildPublicSnapshot (allow-list, exact key sets)', () => {
  const snap = () => {
    const doc = richDoc();
    const plan = { ...planSnapshot(doc, { assetKey: 'K'.repeat(22), pageIds: doc.pages.map((p) => p.id), includeCover: true, languages: ['en'] }), publicationId: 'pub-uuid', publishedAt: 77, rev: 9 };
    return { doc, snapshot: buildPublicSnapshot(doc, plan) };
  };

  it('has exactly the allow-listed keys at every level', () => {
    const { snapshot } = snap();
    expect(keys(snapshot)).toEqual(
      ['book', 'brief', 'cast', 'conversation', 'cover', 'createdAt', 'format', 'gate', 'i18n', 'id', 'letterStyle', 'pages', 'places', 'planStatus', 'reader', 'rev', 'settings', 'source', 'spend', 'style', 'updatedAt', 'v'].sort()
    );
    expect(JSON.stringify(snapshot)).not.toContain('PRIVATE-DIRECTOR-DRAFT');
    expect(snapshot.id).toBe('pub-uuid');
    expect([snapshot.createdAt, snapshot.updatedAt, snapshot.rev]).toEqual([77, 77, 9]);
    // The brief's audience is a category word only ('kids 8+' → 'children': the kids' coverage cap reaches the reader).
    expect(keys(snapshot.brief)).toEqual(['audience', 'logline', 'notes', 'title']);
    expect(snapshot.brief.audience).toBe('children');
    expect(keys(snapshot.format)).toEqual(['colorMode', 'kind', 'language', 'lettering', 'pageAspect', 'pageCount', 'panelsPerPage', 'readingDirection']);
    expect(keys(snapshot.style)).toEqual(['name', 'options', 'refs', 'status']);
    expect(snapshot.style).toMatchObject({ status: 'locked', refs: [], options: [] });
    for (const c of snapshot.cast) {
      expect(keys(c)).toEqual(['id', 'look', 'name', 'refs', 'sheet', 'tier']);
      expect(c.look).toEqual({ summary: '' });
      expect(c.sheet).toEqual({ status: 'none', history: [] });
    }
    expect(snapshot.places).toEqual([]);
    expect(snapshot.source).toEqual({});
    expect(snapshot.settings).toEqual(DEFAULT_SETTINGS);
    expect(snapshot.spend).toEqual({ totalUsd: 0, byKind: {}, entries: [] });
    expect([snapshot.gate, snapshot.conversation, snapshot.planStatus]).toEqual([null, [], 'approved']);
    for (const p of snapshot.pages) {
      expect(keys(p)).toEqual(['balloons', 'id', 'layout', 'n', 'panels', 'render', 'summary']);
      expect(p.summary).toBe('');
      expect(keys(p.render)).toEqual(['asset', 'history', 'qc', 'status']);
      expect(p.render.history).toEqual([]);
      expect(keys(p.render.qc!)).toEqual(['checkedAt', 'heads', 'issues', 'keepOut', 'panelBoxes', 'score']);
      expect([p.render.qc!.score, p.render.qc!.issues, p.render.qc!.checkedAt, p.render.qc!.keepOut, p.render.qc!.heads]).toEqual([0, [], 0, [], []]);
      expect(keys(p.render.asset!)).toEqual(['at', 'h', 'path', 'source', 'variants', 'w']);
      for (const v of p.render.asset!.variants!) expect(keys(v)).toEqual(['h', 'path', 'w']);
      for (const pn of p.panels) {
        expect(keys(pn)).toEqual(['action', 'castIds', 'id', 'lines', 'n', 'shot', 'size']);
        expect([pn.action, pn.shot]).toEqual(['', 'medium']);
        // Who is in the panel (the lettering stages speakers by it): only ids of the published cast list.
        expect(pn.castIds.every((id) => snapshot.cast.some((c) => c.id === id))).toBe(true);
        for (const l of pn.lines) expect(keys(l).every((k) => ['id', 'kind', 'speakerId', 'text', 'style', 'noTranslate'].includes(k))).toBe(true);
      }
      for (const b of p.balloons) expect(keys(b).every((k) => ['lineId', 'x', 'y', 'w', 'tailX', 'tailY', 'pinned', 'z', 'locked', 'linkTo'].includes(k))).toBe(true);
    }
    expect(keys(snapshot.cover)).toEqual(['render', 'tagline', 'title']);
    expect(keys(snapshot.cover.render)).toEqual(['asset', 'history', 'status']);
    expect(keys(snapshot.i18n!)).toEqual(['editions', 'glossary']);
  });

  it('contains no private string, no u/ path, no project id, and only pub/<key>/ images', () => {
    const { snapshot } = snap();
    const json = JSON.stringify(snapshot);
    for (const secret of [...Object.values(PRIVATE), 'PRIVATE-NOTE', 'PRIVATE-PERSONALITY', 'PRIVATE-VOICE', 'PRIVATE-HISTORY', 'PRIVATE-GLOSSARY', 'PRIVATE-IP', 'PRIVATE-MOOD', 'PRIVATE-ANGLE']) {
      expect(json).not.toContain(secret);
    }
    expect(json).not.toMatch(/u\/user-1|\/ref\/|proj-1/);
    expect(json).not.toContain('हिन्दी'); // the unpublished Hindi edition is absent
    expect(snapshot.i18n!.editions).toEqual({});
    const paths = [...json.matchAll(/"path":"([^"]+)"/g)].map((m) => m[1]);
    expect(paths.length).toBeGreaterThan(0);
    for (const p of paths) expect(p).toMatch(/^pub\/K{22}\/(cover|page)-[0-9a-f]{12}(-w(480|1080))?\.webp$/);
  });
});

/** richDoc with the Extras on (PUB-4): its earlier cover, both drawn sheets and a note under page 1. */
function extrasRichDoc(): ComicDoc {
  const doc = richDoc();
  doc.pages = doc.pages.map((p) => (p.n === 1 ? { ...p, readerNote: 'The spice market is my grandmother’s street.' } : p));
  doc.release = { v: 1, extras: { on: true, altCovers: [asset('cover-old').path], notes: true, sketches: doc.cast.map((c) => c.sheet.asset!.path) } };
  return doc;
}

describe('PUB-4: the Extras in the published comic (allow-list, exact key sets)', () => {
  it('adds exactly `extras` (pub/ copies, names, the notes mark) and `readerNote` on a noted page, nothing private', () => {
    const doc = extrasRichDoc();
    const cleared = new Set([asset('cover-old').path, ...doc.cast.map((c) => c.sheet.asset!.path)]);
    const plan = { ...planSnapshot(doc, { assetKey: 'K'.repeat(22), pageIds: doc.pages.map((p) => p.id), includeCover: true, languages: ['en'], extrasCleared: cleared }), publicationId: 'pub-uuid', publishedAt: 77, rev: 9 };
    const snapshot = buildPublicSnapshot(doc, plan);
    expect(keys(snapshot)).toEqual(
      ['book', 'brief', 'cast', 'conversation', 'cover', 'createdAt', 'extras', 'format', 'gate', 'i18n', 'id', 'letterStyle', 'pages', 'places', 'planStatus', 'reader', 'rev', 'settings', 'source', 'spend', 'style', 'updatedAt', 'v'].sort()
    );
    expect(keys(snapshot.extras)).toEqual(['covers', 'notes', 'sketches', 'v']);
    const extras = snapshot.extras as { covers: AssetRef[]; sketches: { asset: AssetRef; label: string }[] };
    for (const c of extras.covers) expect(keys(c)).toEqual(['at', 'h', 'path', 'source', 'w']);
    for (const sk of extras.sketches) {
      expect(keys(sk)).toEqual(['asset', 'label']);
      expect(keys(sk.asset)).toEqual(['at', 'h', 'path', 'source', 'w']);
    }
    const noted = snapshot.pages.find((p) => p.n === 1)!;
    expect(keys(noted)).toEqual(['balloons', 'id', 'layout', 'n', 'panels', 'readerNote', 'render', 'summary']);
    for (const p of snapshot.pages.filter((x) => x.n !== 1)) expect(keys(p)).toEqual(['balloons', 'id', 'layout', 'n', 'panels', 'render', 'summary']);
    const json = JSON.stringify(snapshot);
    for (const secret of [...Object.values(PRIVATE), 'PRIVATE-HISTORY']) expect(json).not.toContain(secret);
    expect(json).not.toMatch(/u\/user-1|proj-1/);
    for (const path of [...json.matchAll(/"path":"([^"]+)"/g)].map((m) => m[1])) expect(path).toMatch(/^pub\/K{22}\/(cover|page|x)-[0-9a-f]{12}(-w(480|1080))?\.webp$/);
  });

  it('publish hands the gate the Extras pictures and copies only those it passed; a blocked one is left out, never the publish', async () => {
    const doc = extrasRichDoc();
    setup(doc);
    const [maya, arjun] = doc.cast.map((c) => c.sheet.asset!.path);
    let handed: string[] = [];
    restore();
    restore = configurePublication({
      store,
      gate: (async (c: unknown, d: ComicDoc, o: { pageIds: string[]; includeCover: boolean; extras?: AssetRef[] }) => {
        handed = (o.extras ?? []).map((a) => a.path);
        const verdicts: Record<string, SafetyStatus> = { [asset('cover-old').path]: 'pass', [maya]: 'pass', [arjun]: 'blocked' };
        return { ...(await gateFor()(c, d, o)), extras: Object.fromEntries(handed.map((p) => [p, verdicts[p] ?? 'unchecked'])) };
      }) as never,
      now: () => clock,
      renderOg: fakeOg,
      publicUrl: (p) => `https://cdn.test/${p}`
    });
    const view = await publish(ctx, { visibility: 'unlisted' });
    expect(view.status).toBe('live');
    expect(handed.sort()).toEqual([asset('cover-old').path, maya, arjun].sort());
    const row = store.rows.get('proj-1')!;
    const published = row.snapshot!.extras as { covers?: AssetRef[]; sketches?: { asset: AssetRef; label: string }[]; notes?: true };
    expect(published.covers).toHaveLength(1);
    expect(published.sketches?.map((s) => s.label)).toEqual([doc.cast[0].name]);
    expect(published.notes).toBe(true);
    // Only the passed pictures were copied, under the publication's own prefix.
    const extraCopies = assets.copies.filter((c) => /\/(x|cover)-[0-9a-f]{12}\.webp$/.test(c.dst) && [asset('cover-old').path, maya, arjun].includes(c.src));
    expect(extraCopies.map((c) => c.src).sort()).toEqual([asset('cover-old').path, maya].sort());
    expect(extraCopies.every((c) => c.dst.startsWith(`pub/${row.assetKey}/`))).toBe(true);
  });
});

describe('PUB-1: the release look in the published comic', () => {
  const designed = () => {
    const doc = richDoc();
    doc.cover = {
      ...doc.cover,
      kicker: 'Book one',
      badge: { kind: 'text', text: 'No. 2' },
      titleStyle: { preset: 'poster' },
      source: { kind: 'page', pageId: 'pg_1', box: { x: 0, y: 0, w: 1, h: 0.6 }, prev: { readerAlt: 'PRIVATE-PREV-ALT' } }
    };
    doc.release = { v: 1, card: { template: 'poster', line: 'Maya and the market', crop: { pageId: 'pg_2', box: { x: 0, y: 0, w: 1, h: 0.5 } } } };
    return doc;
  };

  it('the kicker and badge are published with the cover; where a cut cover came from and the card design never are', () => {
    const doc = designed();
    const plan = { ...planSnapshot(doc, { assetKey: 'K'.repeat(22), pageIds: doc.pages.map((p) => p.id), includeCover: true, languages: ['en'] }), publicationId: 'pub-uuid', publishedAt: 77, rev: 9 };
    const snapshot = buildPublicSnapshot(doc, plan);
    expect(keys(snapshot.cover)).toEqual(['badge', 'kicker', 'render', 'tagline', 'title', 'titleStyle']);
    expect([snapshot.cover.kicker, snapshot.cover.badge]).toEqual(['Book one', { kind: 'text', text: 'No. 2' }]);
    const json = JSON.stringify(snapshot);
    expect(json).not.toContain('PRIVATE-PREV-ALT');
    expect(json).not.toContain('"source":{"kind":"page"');
    expect(snapshot).not.toHaveProperty('release');
    expect(json).not.toContain('Maya and the market');
  });

  it('a kicker, a badge or a card change is a change since publishing; a comic without them keeps its fingerprint', () => {
    const plain = richDoc();
    const base = contentFingerprint(plain, ['en']);
    expect(contentFingerprint(normalizeDoc(JSON.parse(JSON.stringify(plain))), ['en'])).toBe(base);
    expect(contentFingerprint({ ...plain, cover: { ...plain.cover, kicker: 'Book one' } }, ['en'])).not.toBe(base);
    expect(contentFingerprint({ ...plain, cover: { ...plain.cover, badge: { kind: 'text', text: 'No. 2' } } }, ['en'])).not.toBe(base);
    expect(contentFingerprint({ ...plain, release: { v: 1, card: { template: 'quote' } } }, ['en'])).not.toBe(base);
    // Where a cut cover came from is not something readers see.
    expect(contentFingerprint({ ...plain, cover: { ...plain.cover, source: { kind: 'page', pageId: 'pg_1', box: { x: 0, y: 0, w: 1, h: 1 } } } }, ['en'])).toBe(base);
  });

  it('a designed card is drawn by software from the published art (a real JPEG, not the Cover card), and the gate reads its words', async () => {
    setup(designed());
    const art = await sharp({ create: { width: 64, height: 96, channels: 3, background: '#335577' } }).png().toBuffer();
    const dataUrl = `data:image/png;base64,${art.toString('base64')}`;
    for (const p of ctx.session.doc.pages) assets.files.set(p.render.asset!.path, dataUrl);
    assets.files.set(ctx.session.doc.cover.render.asset!.path, dataUrl);
    const view = await publish(ctx, { visibility: 'unlisted' });
    expect(view.status).toBe('live');
    const og = assets.puts.find((p) => p.contentType === 'image/jpeg')!;
    // fakeOg (the Cover card in this suite) writes the 9 bytes 'fake-jpeg'.
    expect(og.bytes).toBeGreaterThan(1000);
    const card = store.rows.get('proj-1')!.card as ShareCard;
    expect(card.og.en.alt).toMatch(/^A picture from Spice Run/);
    expect(publishableText(ctx.session.doc)).toContain('Book one');
    expect(publishableText(ctx.session.doc)).toContain('Maya and the market');
  });

  it('a designed card in two languages reads each picture once for the whole publish', async () => {
    setup(withReviewedEdition(designed(), 'hi'));
    const art = await sharp({ create: { width: 64, height: 96, channels: 3, background: '#335577' } }).png().toBuffer();
    const dataUrl = `data:image/png;base64,${art.toString('base64')}`;
    for (const p of ctx.session.doc.pages) assets.files.set(p.render.asset!.path, dataUrl);
    assets.files.set(ctx.session.doc.cover.render.asset!.path, dataUrl);
    const reads: string[] = [];
    const load = assets.loadDataUrl.bind(assets);
    assets.loadDataUrl = async (path: string) => {
      reads.push(path);
      return load(path);
    };
    await publish(ctx, { visibility: 'unlisted', languages: ['en', 'hi'] });
    const card = store.rows.get('proj-1')!.card as ShareCard;
    expect(Object.keys(card.og).sort()).toEqual(['en', 'hi']);
    const pagePath = ctx.session.doc.pages.find((p) => p.id === 'pg_2')!.render.asset!.path;
    const pageReads = reads.filter((r) => r === pagePath || r.startsWith(pagePath.replace(/\.webp$/, '')));
    expect(pageReads.length).toBeLessThanOrEqual(1);
  });
});

describe('publish', () => {
  it('publishes an unlisted comic: copies, snapshot, card, OG, mirror, doc op', async () => {
    const view = await publish(ctx, { visibility: 'unlisted' });
    expect(view.visibility).toBe('unlisted');
    expect(view.status).toBe('live');
    expect(SLUG_RE.test(view.slug!)).toBe(true);
    expect(view.url).toBe(`https://comics.dreamstreamstudio.ai/c/${view.slug}`);
    expect(view.allowDownload).toBe(true); // addendum default
    expect(view.behind).toBe(false);
    const row = store.rows.get('proj-1')!;
    expect(row.snapshot!.pages).toHaveLength(3);
    // originals + both variants for 3 pages + cover, copied server-side
    expect(assets.copies).toHaveLength(12);
    expect(assets.copies.every((c) => c.dst.startsWith(`pub/${row.assetKey}/`))).toBe(true);
    const card = row.card as ShareCard;
    expect(card.title).toBe('Spice Run');
    expect(card.coverUrl).toMatch(new RegExp(`^https://cdn.test/pub/${row.assetKey}/cover-[0-9a-f]{12}-w1080\\.webp$`));
    expect(card.og.en.path).toMatch(/^pub\/[A-Za-z0-9]{22}\/og-en-[0-9a-f]{12}\.jpg$/);
    expect(view.ogImageUrl).toBe(`/og/${card.og.en.path.slice(4)}`);
    expect(assets.puts.map((p) => p.contentType)).toEqual(['image/jpeg']);
    const project = store.projects.get('proj-1')!;
    expect(project.isPublic).toBe(false);
    expect(project.state.shareSlug).toBe(view.slug);
    expect(ctx.session.doc.publication).toMatchObject({ visibility: 'unlisted', status: 'live', slug: view.slug });
    expect(store.rpcPayload(view.slug!)?.doc?.pages).toHaveLength(3);
  });

  it('public: mirrors is_public, the opaque gallery cover and the slug', async () => {
    const view = await publish(ctx, { visibility: 'public' });
    const p = store.projects.get('proj-1')!;
    expect(p.isPublic).toBe(true);
    expect(p.state.shareSlug).toBe(view.slug);
    expect(String(p.state.publicCover)).toMatch(/^pub\//);
    expect(p.state.coverImageId).toBe(p.state.publicCover);
    // The gallery row shows the PUBLISHED (gated) title and blurb.
    expect(p.name).toBe('Spice Run');
    expect(p.state.overview).toBe('A courier races through a spice market.');
    const payload = await loadPublicByProjectId('proj-1');
    expect(payload?.publication.visibility).toBe('public');
    const snapshotPathList = Object.keys(payload!.urls);
    expect(snapshotPathList.every((k) => k.startsWith(`pub/${store.rows.get('proj-1')!.assetKey}/`))).toBe(true);
    expect(payload!.urls[snapshotPathList[0]]).toBe(`https://cdn.test/${snapshotPathList[0]}`);
  });

  it('public: the row’s card facts are the published snapshot’s, and an update publish refreshes them', async () => {
    const doc = richDoc();
    doc.pages[2].render = { status: 'none', history: [] };
    setup(doc);
    await publish(ctx, { visibility: 'public' });
    // Page 3 is planned but not drawn, so it is not published: the card counts what readers get.
    expect(store.projects.get('proj-1')!.state).toMatchObject({ styleCategory: 'Ligne claire', styleAspectRatio: doc.format.pageAspect, studioPages: 2, studioRendered: 2 });

    // The owner draws page 3, restyles, and publishes the update: the row stays public and shows the update.
    ctx.session.commit([
      { op: 'render', target: { kind: 'page', id: 'pg_3' }, patch: { status: 'ready', asset: asset('p3-v2') } },
      { op: 'style', patch: { name: 'Gouache noir' } }
    ]);
    clock += 1000;
    await publish(ctx, { visibility: 'public' });
    const p = store.projects.get('proj-1')!;
    expect(p.isPublic).toBe(true);
    expect(p.state).toMatchObject({ styleCategory: 'Gouache noir', studioPages: 3, studioRendered: 3 });
  });

  it('never maps a project id to an UNLISTED publication', async () => {
    await publish(ctx, { visibility: 'unlisted' });
    expect(await loadPublicByProjectId('proj-1')).toBeNull();
    // An unlisted row stays private: the owner's live title is never overwritten by the listing mirror.
    expect(store.projects.get('proj-1')!.name).toBeUndefined();
  });

  it('refuses with nothing drawn (422 NOT_READY) and changes nothing', async () => {
    const doc = richDoc();
    doc.pages = doc.pages.map((p) => ({ ...p, render: { status: 'none', history: [] } }));
    setup(doc);
    await expect(publish(ctx, { visibility: 'unlisted' })).rejects.toMatchObject({ status: 422, reason: 'NOT_READY' });
    expect(store.rows.size).toBe(0);
    expect(assets.copies).toHaveLength(0);
  });

  it('a safety-blocked page: 422 SAFETY_BLOCKED with no row, no copies, no is_public; consented exclusion renumbers', async () => {
    setup(richDoc(), { pg_2: 'blocked' });
    const err = await publish(ctx, { visibility: 'public' }).catch((e) => e);
    expect(err).toBeInstanceOf(PublishError);
    expect(err).toMatchObject({ status: 422, reason: 'SAFETY_BLOCKED' });
    expect(err.details.blockedPages).toEqual([2]);
    expect(store.rows.size).toBe(0);
    expect(assets.copies).toHaveLength(0);
    expect(store.projects.get('proj-1')!.isPublic).toBe(false);

    const view = await publish(ctx, { visibility: 'public', excludePageIds: ['pg_2'] });
    const pages = store.rows.get('proj-1')!.snapshot!.pages;
    expect(pages.map((p) => [p.id, p.n])).toEqual([
      ['pg_1', 1],
      ['pg_3', 2]
    ]);
    expect(view.status).toBe('live');
  });

  it('a consented exclusion survives an Update: the owner view carries it and the Share sheet resends it (blocked stays blocked)', async () => {
    const { getPublicationView } = await import('./index.js');
    const doc = richDoc();
    doc.pages[2].render = ready('p3', { safety: { assessed: 'X', at: 1, categories: ['graphic_gore'] } });
    setup(doc, { pg_3: 'blocked' });
    const first = await publishWithOutcome(ctx, { visibility: 'unlisted', excludePageIds: ['pg_3'] });
    expect(first.view.status).toBe('live');
    expect(first.view.excludedPageIds).toEqual(['pg_3']);
    expect(store.rpcPayload(first.view.slug!)!.doc!.pages.map((p) => p.n)).toEqual([1, 2]);

    // The owner edits the logline: "You've made changes since publishing — Update".
    ctx.session.commit([{ op: 'brief', patch: { logline: 'A courier races through a spice market — now with a twist.' } }], { origin: 'user' });
    const view = await getPublicationView(ctx);
    expect(view.behind).toBe(true);
    expect(view.excludedPageIds).toEqual(['pg_3']);
    // Readiness still names the blocked page (it is excluded, not cleared): the sheet knows it is already out.
    expect(view.readiness.safety).toMatchObject({ status: 'blocked', blockedPages: [3] });

    // What the sheet's Update sends: visibility + languages + the exclusions it was told about.
    const rev = ctx.session.doc.rev;
    const updated = await publish(ctx, { visibility: view.visibility === 'public' ? 'public' : 'unlisted', languages: view.languages, excludePageIds: view.excludedPageIds });
    expect(updated).toMatchObject({ status: 'live', slug: first.view.slug, publishedRev: rev, behind: false, excludedPageIds: ['pg_3'] });
    expect(store.rpcPayload(updated.slug!)!.doc!.brief.logline).toMatch(/now with a twist/);
    // Without them the gate refuses again, as before (the verdict is kept).
    await expect(publish(ctx, { visibility: 'unlisted', languages: view.languages })).rejects.toMatchObject({ status: 422, reason: 'SAFETY_BLOCKED' });
  });

  it('an excluded page redrawn clean goes back in: the owner view stops listing it, so the sheet\'s Update publishes the fix (a blocked redraw is still refused)', async () => {
    const { getPublicationView } = await import('./index.js');
    const doc = richDoc();
    doc.pages[2].render = ready('p3', { safety: { assessed: 'X', at: 1, categories: ['graphic_gore'] } });
    setup(doc);
    restore();
    restore = configurePublication({ store, gate: judgingGate as never, now: () => clock, renderOg: fakeOg, publicUrl: (p) => `https://cdn.test/${p}` });
    const first = await publish(ctx, { visibility: 'unlisted', excludePageIds: ['pg_3'] });
    expect(first.excludedPageIds).toEqual(['pg_3']);
    expect(store.rpcPayload(first.slug!)!.doc!.pages).toHaveLength(2);

    // The owner redraws page 3 and it comes back clean.
    ctx.session.commit([{ op: 'render', target: { kind: 'page', id: 'pg_3' }, patch: { status: 'ready', asset: asset('p3-clean') } }], { origin: 'job' });
    const view = await getPublicationView(ctx);
    expect(view.behind).toBe(true);
    expect(view.readiness.safety.status).toBe('cleared');
    expect(view.excludedPageIds).toBeUndefined();
    // Exactly what the sheet's Update sends: the fixed page goes live.
    const updated = await publish(ctx, { visibility: view.visibility === 'public' ? 'public' : 'unlisted', languages: view.languages, ...(view.excludedPageIds ? { excludePageIds: view.excludedPageIds } : {}) });
    expect(store.rpcPayload(updated.slug!)!.doc!.pages.map((p) => p.id)).toEqual(['pg_1', 'pg_2', 'pg_3']);
    expect(updated.excludedPageIds).toBeUndefined();

    // A redraw that is blocked again: listed as blocked and not excluded, so the gate refuses and the sheet offers "Publish without page 3".
    ctx.session.commit([{ op: 'render', target: { kind: 'page', id: 'pg_3' }, patch: { status: 'ready', asset: asset('p3-again', { safety: { assessed: 'X', at: 3, categories: ['graphic_gore'] } }) } }], { origin: 'job' });
    const again = await getPublicationView(ctx);
    expect([again.readiness.safety.blockedPages, again.excludedPageIds]).toEqual([[3], undefined]);
    await expect(publish(ctx, { visibility: 'unlisted', languages: again.languages })).rejects.toMatchObject({ status: 422, reason: 'SAFETY_BLOCKED' });
  });

  it('unchecked content is never published (503, fail closed)', async () => {
    setup(richDoc(), { pg_1: 'unchecked' });
    // Contract §12.6: needs_check → 503 NOT_AVAILABLE (the route sends `reason` as the wire code; the client retries it).
    await expect(publish(ctx, { visibility: 'unlisted' })).rejects.toMatchObject({ status: 503, reason: 'NOT_AVAILABLE', code: 'NOT_AVAILABLE' });
    expect(store.rows.size).toBe(0);
    setup(richDoc(), { text: 'blocked' });
    await expect(publish(ctx, { visibility: 'unlisted' })).rejects.toMatchObject({ status: 422, reason: 'SAFETY_BLOCKED' });
  });

  it('a blocked cover is left out (preview falls back to page 1)', async () => {
    setup(richDoc(), { cover: 'blocked' });
    await publish(ctx, { visibility: 'unlisted' });
    const row = store.rows.get('proj-1')!;
    expect(row.snapshot!.cover.render.status).toBe('none');
    expect((row.card as ShareCard).coverUrl).toMatch(/page-[0-9a-f]{12}-w1080\.webp$/);
  });

  it('the gate reads the live doc itself (no helper doc): every published author text is in its publishableText', async () => {
    const doc = richDoc();
    doc.pages[0].chapterTitle = 'CHAPTER-TEXT';
    doc.book = { titlePage: true, endPage: true, backCover: 'auto', blurb: 'BLURB-TEXT', credits: ['CREDIT-TEXT'], firstPageRight: true, uniformTrim: true };
    doc.reader = { turn: 'paper', guidedOverview: true, paperTexture: true, ambient: true, credits: 'ENDCARD-TEXT', dedication: 'DEDICATION-TEXT' };
    doc.style = { ...doc.style, name: 'STYLE-NAME-TEXT' };
    setup(doc);
    let seen: ComicDoc | null = null;
    const inner = gateFor();
    restore();
    restore = configurePublication({ store, gate: (async (c: unknown, d: ComicDoc, o: { pageIds: string[]; includeCover: boolean }) => ((seen = d), inner(c, d, o))) as never, now: () => clock, renderOg: fakeOg, publicUrl: (p) => `https://cdn.test/${p}` });
    const before = ctx.session.doc;
    await publish(ctx, { visibility: 'unlisted' });
    // The gate got the session's own doc — no extra "cast" entries smuggling text in.
    expect(seen).toBe(before);
    expect(seen!.cast.map((c) => c.id)).toEqual(doc.cast.map((c) => c.id));
    const words = publishableText(seen!, []);
    for (const t of ['CHAPTER-TEXT', 'BLURB-TEXT', 'CREDIT-TEXT', 'ENDCARD-TEXT', 'DEDICATION-TEXT', 'STYLE-NAME-TEXT']) expect(words).toContain(t);
    expect(ctx.session.doc.cast.some((c) => c.id.startsWith('_published_text_'))).toBe(false);
    expect(store.rows.get('proj-1')!.snapshot!.cast.some((c) => c.id.startsWith('_published_text_'))).toBe(false);
  });

  describe('with the REAL publish gate (P1-SAFETY; platform classifier faked, $0)', () => {
    afterEach(() => resetSafety());
    const authorTexts = (doc: ComicDoc) => {
      doc.pages[0].chapterTitle = 'CHAPTER-TEXT';
      doc.book = { titlePage: true, endPage: true, backCover: 'auto', blurb: 'BLURB-TEXT', credits: ['CREDIT-TEXT'], firstPageRight: true, uniformTrim: true };
      doc.reader = { turn: 'paper', guidedOverview: true, paperTexture: true, ambient: true, credits: 'ENDCARD-TEXT', dedication: 'DEDICATION-TEXT' };
      doc.style = { ...doc.style, name: 'STYLE-NAME-TEXT' };
      return doc;
    };
    const useRealGate = () => {
      restore();
      restore = configurePublication({ store, gate: runPublishGate, now: () => clock, renderOg: fakeOg, publicUrl: (p) => `https://cdn.test/${p}` });
    };

    it('its one text check carries every author text the snapshot publishes, and it freezes the effective rating', async () => {
      const doc = authorTexts(richDoc());
      setup(doc);
      const fakes = installSafetyFakes();
      useRealGate();
      const view = await publish(ctx, { visibility: 'public' });
      const textCalls = fakes.llm.calls.filter((c) => c.jsonSchema?.name === 'comic_safety_text');
      expect(textCalls).toHaveLength(1);
      const sent = JSON.stringify(textCalls[0].messages);
      for (const t of ['CHAPTER-TEXT', 'BLURB-TEXT', 'CREDIT-TEXT', 'ENDCARD-TEXT', 'DEDICATION-TEXT', 'STYLE-NAME-TEXT', 'Spice Run', 'Line on page 2']) expect(sent).toContain(t);
      const rating = effectiveRating(doc).rating;
      expect(store.rows.get('proj-1')!.safety.rating).toBe(rating);
      expect(view.rating).toBe(rating);
      expect(store.projects.get('proj-1')!.contentRating).toBe(rating);
      expect(store.rpcPayload(view.slug!)!.publication.rating).toBe(rating);
    });

    it('a blocked word in a CHAPTER TITLE (not a line) still stops the publish: 422 SAFETY_BLOCKED, nothing goes live', async () => {
      const doc = richDoc();
      doc.pages[1].chapterTitle = `Chapter of ${TERMS['<SEXUAL_TERM>']}`;
      setup(doc);
      installSafetyFakes({ classifier: false }); // pre-filter only: the lexicon decides, no model call
      useRealGate();
      const err = await publish(ctx, { visibility: 'unlisted' }).catch((e) => e);
      expect(err).toBeInstanceOf(PublishError);
      expect(err).toMatchObject({ status: 422, reason: 'SAFETY_BLOCKED', details: { text: true } });
      expect(store.rows.size).toBe(0);
      expect(assets.copies).toHaveLength(0);
    });
  });

  it('only pages the gate PASSED go out: pending, unknown or missing verdicts fail closed (503), even if the gate says "cleared"', async () => {
    for (const statuses of [{ pg_2: 'pending' }, { pg_2: 'mystery' }, { cover: 'pending' }, { text: 'pending' }, { text: 'mystery' }] as Record<string, SafetyStatus>[]) {
      setup(richDoc());
      restore();
      restore = configurePublication({ store, gate: gateFor(statuses, 'cleared') as never, now: () => clock, renderOg: fakeOg, publicUrl: (p) => `https://cdn.test/${p}` });
      await expect(publish(ctx, { visibility: 'unlisted' })).rejects.toMatchObject({ status: 503, reason: 'NOT_AVAILABLE' });
      expect(store.rows.size).toBe(0);
      expect(assets.copies).toHaveLength(0);
    }
    // A verdict missing for a page entirely is "could not check" too.
    setup(richDoc());
    restore();
    const partial = async (c: unknown, d: ComicDoc, o: { pageIds: string[]; includeCover: boolean }) => {
      const r = await gateFor()(c, d, o);
      delete r.pages.pg_3;
      return r;
    };
    restore = configurePublication({ store, gate: partial as never, now: () => clock, renderOg: fakeOg, publicUrl: (p) => `https://cdn.test/${p}` });
    await expect(publish(ctx, { visibility: 'unlisted' })).rejects.toMatchObject({ status: 503 });
  });

  it('refuses unfinished languages (422 LANG_INCOMPLETE), unknown fields (400) and moderation holds (403)', async () => {
    await expect(publish(ctx, { visibility: 'unlisted', languages: ['en', 'hi'] })).rejects.toMatchObject({ status: 422, reason: 'LANG_INCOMPLETE' });
    await expect(publish(ctx, { visibility: 'unlisted', owner: 'x' } as never)).rejects.toMatchObject({ status: 400 });
    await expect(publish(ctx, { visibility: 'everyone' } as never)).rejects.toMatchObject({ status: 400 });
    expect(() => parsePublishRequest({ visibility: 'unlisted', languages: ['<script>'] })).toThrow();
    store.forcePrivate('proj-1');
    await expect(publish(ctx, { visibility: 'unlisted' })).rejects.toMatchObject({ status: 403 });
    expect(store.rows.size).toBe(0);
  });

  it('404 for a project this user does not own', async () => {
    store.projects.get('proj-1')!.userId = 'someone-else';
    await expect(publish(ctx, { visibility: 'unlisted' })).rejects.toMatchObject({ status: 404 });
  });

  it('409 while a page is still drawing', async () => {
    const doc = richDoc();
    doc.pages[1].render = { ...doc.pages[1].render, status: 'rendering' };
    setup(doc);
    await expect(publish(ctx, { visibility: 'unlisted' })).rejects.toMatchObject({ status: 409, reason: 'CONFLICT' });
  });

  it('republish keeps the slug, copies only changed art, deletes what is no longer referenced', async () => {
    const first = await publish(ctx, { visibility: 'unlisted' });
    const key = store.rows.get('proj-1')!.assetKey!;
    const oldPage2 = store.rows.get('proj-1')!.snapshot!.pages[1].render.asset!.path;
    // Edit: page 2 gets new art.
    ctx.session.commit([{ op: 'render', target: { kind: 'page', id: 'pg_2' }, patch: { status: 'ready', asset: asset('p2-v2') } }]);
    expect((await (await import('./index.js')).getPublicationView(ctx)).behind).toBe(true);
    const before = assets.copies.length;
    clock += 1000;
    const second = await publish(ctx, { visibility: 'unlisted' });
    expect(second.slug).toBe(first.slug);
    expect(store.rows.get('proj-1')!.assetKey).toBe(key);
    expect(assets.copies.length - before).toBe(3); // the new page 2 original + 2 variants
    expect(assets.removed).toContain(oldPage2);
    expect(second.behind).toBe(false);
    expect(second.publishedRev).toBeGreaterThan(first.publishedRev);
  });

  it('the owner view carries the frozen card (default-language title, description, cover copy), unchanged by edits made since', async () => {
    const { getPublicationView } = await import('./index.js');
    const view = await publish(ctx, { visibility: 'unlisted' });
    const row = store.rows.get('proj-1')!;
    expect(view.card).toEqual({ title: 'Spice Run', pageCount: 3, description: expect.any(String), coverUrl: (row.card as ShareCard).coverUrl });
    expect(view.card!.coverUrl).toMatch(/^https:\/\/cdn\.test\/pub\//);
    ctx.session.commit([{ op: 'brief', patch: { title: 'Brand new title nobody has seen', logline: 'Not published yet.' } }], { origin: 'user' });
    const later = await getPublicationView(ctx);
    expect(later.behind).toBe(true);
    expect(later.card).toEqual(view.card);
    // A paused link's copies are taken down: the card text stays, the cover goes.
    store.forcePrivate('proj-1');
    const paused = await getPublicationView(ctx);
    expect(paused.status).toBe('suspended');
    expect(paused.card).toEqual({ title: 'Spice Run', pageCount: 3, description: view.card!.description });
    await unpublish(ctx);
    expect((await getPublicationView(ctx)).card).toBeUndefined();
  });

  it('the public snapshot’s doc.id is the stored row id and survives an update (readers key their place and the intro on it)', async () => {
    const first = await publish(ctx, { visibility: 'unlisted' });
    const row = store.rows.get('proj-1')!;
    const firstDoc = store.rpcPayload(first.slug!)!.doc!;
    expect(firstDoc.id).toBe(row.id);
    expect(firstDoc.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    ctx.session.commit([{ op: 'brief', patch: { logline: 'edited' } }], { origin: 'user' });
    clock += 1000;
    const second = await publish(ctx, { visibility: 'unlisted' });
    expect(second.slug).toBe(first.slug);
    expect(store.rpcPayload(second.slug!)!.doc!.id).toBe(firstDoc.id);
  });

  it('regenerate: new slug + new key, old link dead at once, old objects deleted', async () => {
    const first = await publish(ctx, { visibility: 'unlisted' });
    const oldKey = store.rows.get('proj-1')!.assetKey!;
    const next = await regenerateLink(ctx);
    const row = store.rows.get('proj-1')!;
    expect(next.slug).not.toBe(first.slug);
    expect(SLUG_RE.test(next.slug!)).toBe(true);
    expect(row.assetKey).not.toBe(oldKey);
    expect(store.rpcPayload(first.slug!)).toBeNull();
    expect(store.rpcPayload(next.slug!)).not.toBeNull();
    expect([...assets.files.keys()].some((p) => p.startsWith(`pub/${oldKey}/`))).toBe(false);
    expect(JSON.stringify(row.snapshot)).not.toContain(oldKey);
    expect(JSON.stringify(row.card)).not.toContain(oldKey);
    expect(store.projects.get('proj-1')!.state.shareSlug).toBe(next.slug);
  });

  it('unpublish: slug/snapshot/key gone, objects deleted, idempotent; publishing again mints a NEW slug', async () => {
    const first = await publish(ctx, { visibility: 'public' });
    const key = store.rows.get('proj-1')!.assetKey!;
    const view = await unpublish(ctx);
    const row = store.rows.get('proj-1')!;
    expect(view.visibility).toBe('private');
    expect([row.status, row.slug, row.assetKey, row.snapshot]).toEqual(['unpublished', null, null, null]);
    expect([...assets.files.keys()].some((p) => p.startsWith(`pub/${key}/`))).toBe(false);
    expect(store.projects.get('proj-1')!.isPublic).toBe(false);
    expect(store.projects.get('proj-1')!.state.shareSlug).toBeUndefined();
    expect(store.rpcPayload(first.slug!)).toBeNull();
    expect(ctx.session.doc.publication).toBeUndefined();
    await expect(unpublish(ctx)).resolves.toMatchObject({ visibility: 'private' });
    const again = await publish(ctx, { visibility: 'unlisted' });
    expect(again.slug).not.toBe(first.slug);
  });

  it('moderation suspends: the RPC returns null, the owner sees why', async () => {
    const view = await publish(ctx, { visibility: 'public' });
    store.forcePrivate('proj-1');
    expect(store.rpcPayload(view.slug!)).toBeNull();
    expect(await loadPublicByProjectId('proj-1')).toBeNull();
    const owner = await (await import('./index.js')).getPublicationView(ctx);
    expect(owner.status).toBe('suspended');
    expect(owner.suspendedReason).toBeTruthy();
  });

  it('owner stats: absent until a read is recorded (no misleading zeros), then summarized', async () => {
    const { getPublicationView } = await import('./index.js');
    await publish(ctx, { visibility: 'unlisted' });
    expect((await getPublicationView(ctx)).stats).toBeUndefined();
    const id = store.rows.get('proj-1')!.id!;
    const today = new Date(clock).toISOString().slice(0, 10);
    store.statsRows.set(id, [{ day: today, views: 4, uniques: 3, completes: 1, byChannel: { whatsapp: 3, direct: 1 } }]);
    const stats = (await getPublicationView(ctx)).stats!;
    expect(stats).toMatchObject({ uniques7d: 3, completes7d: 1, byChannel7d: { whatsapp: 3, direct: 1 }, daily: [{ day: today, views: 4 }] });
  });

  it('counts channel opens and finish events across exactly seven UTC dates', async () => {
    const { getPublicationView } = await import('./index.js');
    await publish(ctx, { visibility: 'unlisted' });
    const id = store.rows.get('proj-1')!.id!;
    const at = (daysAgo: number) => new Date(clock - daysAgo * 86_400_000).toISOString().slice(0, 10);
    store.statsRows.set(id, [7, 6, 0].map((n) => ({
      day: at(n), views: 2, uniques: 1, completes: 2, byChannel: { email: 2 }
    })));
    const stats = (await getPublicationView(ctx)).stats!;
    expect(stats).toMatchObject({ uniques7d: 2, completes7d: 4, byChannel7d: { email: 4 } });
  });

  it('settings: visibility flips the mirror (public re-runs the gate); defaults must be published languages', async () => {
    await publish(ctx, { visibility: 'unlisted' });
    const v = await updatePublication(ctx, { visibility: 'public', allowDownload: false });
    expect(v.visibility).toBe('public');
    expect(v.allowDownload).toBe(false);
    expect(store.projects.get('proj-1')!.isPublic).toBe(true);
    await expect(updatePublication(ctx, { defaultLang: 'hi' })).rejects.toMatchObject({ status: 400 });
    await expect(updatePublication(ctx, { startPage: 9 })).rejects.toMatchObject({ status: 400 });
    await expect(updatePublication(ctx, { languages: ['en'] } as never)).rejects.toMatchObject({ status: 400 });
  });

  it('a young creator’s byline is always off: a publish or an update asking for it stores it off, and an update turns a kept one off', async () => {
    // The same comic and session, read by an under-13 account.
    const young = testContext(ctx.session as unknown as Parameters<typeof testContext>[0], { assets, caps: { ...(ctx.caps ?? DEFAULT_CAPS), youngCreator: true } });
    await publish(young, { visibility: 'unlisted', showCreator: true });
    expect(store.rows.get('proj-1')!.showCreator).toBe(false);
    expect((store.rows.get('proj-1')!.card as ShareCard).creator).toBeUndefined();
    await updatePublication(young, { showCreator: true });
    expect(store.rows.get('proj-1')!.showCreator).toBe(false);
    expect((store.rows.get('proj-1')!.card as ShareCard).creator).toBeUndefined();
    // A byline kept from before (shown while the account was a grown-up's): any update takes it off.
    const row = store.rows.get('proj-1')!;
    store.rows.set('proj-1', { ...row, showCreator: true, card: { ...(row.card as ShareCard), creator: 'maya_draws' } as never });
    await updatePublication(young, { allowDownload: false });
    expect(store.rows.get('proj-1')!.showCreator).toBe(false);
    expect((store.rows.get('proj-1')!.card as ShareCard).creator).toBeUndefined();
    // A grown-up's byline still follows their choice.
    await updatePublication(ctx, { showCreator: true });
    expect((store.rows.get('proj-1')!.card as ShareCard).creator).toBe('maya_draws');
  });

  it('the name a young creator typed stays at home, on a link too; an account whose age is not known is treated the same', async () => {
    const session = ctx.session as unknown as Parameters<typeof testContext>[0];
    (session as unknown as { doc: ComicDoc }).doc.book = { titlePage: false, endPage: true, backCover: 'auto', firstPageRight: true, uniformTrim: true, auto: [], author: 'Mina Vale' };
    for (const caps of [{ youngCreator: true as const }, { ratingCeiling: 'PG' as const }]) {
      await publish(testContext(session, { assets, caps: { ...(ctx.caps ?? DEFAULT_CAPS), ...caps } }), { visibility: 'unlisted' });
      expect(JSON.stringify(store.rows.get('proj-1')!.snapshot)).not.toContain('Mina Vale');
    }
    await publish(ctx, { visibility: 'unlisted' });
    expect(store.rows.get('proj-1')!.snapshot!.book?.author).toBe('Mina Vale');
  });

  it('a young age said in the chat keeps the name at home as well, wherever it was typed', async () => {
    const session = ctx.session as unknown as Parameters<typeof testContext>[0];
    const live = (session as unknown as { doc: ComicDoc }).doc;
    live.book = { titlePage: true, endPage: true, backCover: 'auto', firstPageRight: true, uniformTrim: true, auto: ['backCover'], author: 'Mina Vale' };
    live.conversation = [{ id: 'm_age', role: 'user', text: "I'm 9 and this is my first comic", at: 1 }];
    const copy = async () => {
      await publish(testContext(session, { assets, caps: ctx.caps ?? DEFAULT_CAPS }), { visibility: 'unlisted' });
      return JSON.stringify(store.rows.get('proj-1')!.snapshot);
    };
    expect(await copy()).not.toContain('Mina Vale');
    const now = (session as unknown as { doc: ComicDoc }).doc;
    now.book = { ...now.book!, credits: ['Story by Mina Vale', 'Made on a rainy week'] };
    const own = await copy();
    expect(own).not.toContain('Mina Vale');
    expect(own).toContain('Made on a rainy week');
  });

  it('"Make it public" gates the PUBLISHED art: a page redrawn since (not yet updated) does not block it, while publishing that redraw still does', async () => {
    restore();
    restore = configurePublication({ store, gate: judgingGate as never, now: () => clock, renderOg: fakeOg, publicUrl: (p) => `https://cdn.test/${p}` });
    await publish(ctx, { visibility: 'unlisted' });
    // Page 3 is redrawn into something the check blocks; the owner has not tapped Update, so readers still see the cleared art.
    ctx.session.commit([{ op: 'render', target: { kind: 'page', id: 'pg_3' }, patch: { status: 'ready', asset: asset('p3-redrawn', { safety: { assessed: 'X', at: 2, categories: ['graphic_gore'] } }) } }], { origin: 'job' });
    expect(ctx.session.doc.pages[2].render.history[0].path).toMatch(/\/p3\.webp$/); // the published version is still in the doc
    const view = await updatePublication(ctx, { visibility: 'public' });
    expect([view.visibility, view.behind]).toEqual(['public', true]);
    expect(store.projects.get('proj-1')!.isPublic).toBe(true);
    // …and the redraw itself cannot be published as it is.
    await expect(publish(ctx, { visibility: 'public' })).rejects.toMatchObject({ status: 422, reason: 'SAFETY_BLOCKED' });
    // A published version that has left the doc entirely falls back to gating the current render (as before).
    ctx.session.commit([{ op: 'render', target: { kind: 'page', id: 'pg_3' }, patch: { history: [] } }], { origin: 'job' });
    await updatePublication(ctx, { visibility: 'unlisted' });
    await expect(updatePublication(ctx, { visibility: 'public' })).rejects.toMatchObject({ status: 422, reason: 'SAFETY_BLOCKED' });
  });

  it('going public when the published pages are gone from the live doc: blocked words say so (422), an outage is 503', async () => {
    await publish(ctx, { visibility: 'unlisted' });
    const row = store.rows.get('proj-1')!;
    store.rows.set('proj-1', { ...row, snapshot: { ...row.snapshot!, pages: row.snapshot!.pages.map((p) => ({ ...p, id: `${p.id}_old` })) } });
    for (const [text, expected] of [
      ['blocked', { status: 422, reason: 'SAFETY_BLOCKED' }],
      ['unchecked', { status: 503, reason: 'NOT_AVAILABLE' }]
    ] as const) {
      restore();
      restore = configurePublication({ store, gate: gateFor({ text }, text === 'blocked' ? 'blocked' : 'needs_check') as never, now: () => clock, renderOg: fakeOg, publicUrl: (p) => `https://cdn.test/${p}` });
      await expect(updatePublication(ctx, { visibility: 'public' })).rejects.toMatchObject(expected);
      expect(store.rows.get('proj-1')!.visibility).toBe('unlisted');
      expect(store.projects.get('proj-1')!.isPublic).toBe(false);
    }
  });

  it('rate-limits publishing writes per user (10/min)', async () => {
    for (let i = 0; i < 10; i += 1) await publish(ctx, { visibility: 'unlisted' });
    await expect(publish(ctx, { visibility: 'unlisted' })).rejects.toMatchObject({ status: 429 });
    // Unpublishing (taking content down) is never rate-limited.
    await expect(unpublish(ctx)).resolves.toBeTruthy();
  });

  it('readiness lists missing, stale and blocked pages honestly', async () => {
    const doc = richDoc();
    doc.pages[0].render = { status: 'none', history: [] };
    doc.pages[1].render = { ...doc.pages[1].render, status: 'stale' };
    doc.pages[2].render = ready('p3', { safety: { assessed: 'X', at: 1, categories: ['graphic_gore'] } });
    const r = await getReadiness(ctx, doc);
    expect(r.ok).toBe(false);
    expect(r.drawnPages).toBe(2);
    expect(r.missing).toEqual([{ kind: 'page', n: 1, status: 'not drawn yet' }]);
    expect(r.stalePages).toEqual([2]);
    expect(r.safety).toMatchObject({ status: 'blocked', blockedPages: [3] });
  });

  it('readiness lists every edition the comic holds: a finished one is publishable before it is published (the sheet can offer it); an unfinished one never blocks a publish that does not ask for it', async () => {
    const { getPublicationView } = await import('./index.js');
    // richDoc's Hindi edition is one machine line with a stale hash: listed, not publishable, not requested.
    const partial = await getReadiness(ctx, richDoc());
    expect(partial.languages).toEqual([
      { lang: 'en', publishable: true, blocking: [], requested: true },
      { lang: 'hi', publishable: false, blocking: expect.arrayContaining([expect.any(String)]), requested: false }
    ]);
    expect(partial.ok).toBe(true);
    // Asked for, the same edition blocks (and says why).
    expect((await getReadiness(ctx, richDoc(), { visibility: 'unlisted', languages: ['en', 'hi'] })).ok).toBe(false);

    const doc = withReviewedEdition(richDoc(), 'hi');
    expect(editionReadiness(doc, 'hi').publishable).toBe(true);
    setup(doc);
    const before = await getPublicationView(ctx);
    expect(before.readiness.languages).toEqual([
      { lang: 'en', publishable: true, blocking: [], requested: true },
      { lang: 'hi', publishable: true, blocking: [], requested: false }
    ]);
    await publish(ctx, { visibility: 'unlisted', languages: ['en'] });
    const after = await getPublicationView(ctx);
    expect(after.languages).toEqual(['en']);
    expect(after.readiness.languages).toEqual([
      { lang: 'en', publishable: true, blocking: [], requested: true },
      { lang: 'hi', publishable: true, blocking: [], requested: false }
    ]);
    // …and adding it later is a plain update of the same link.
    const both = await publish(ctx, { visibility: 'unlisted', languages: ['en', 'hi'] });
    expect([both.slug, both.languages]).toEqual([after.slug, ['en', 'hi']]);
    expect((await getPublicationView(ctx)).readiness.languages.map((l) => [l.lang, l.requested])).toEqual([['en', true], ['hi', true]]);
  });

  it('the original is always published, first: a request naming only an edition still publishes the source (readers, downloads and the card agree)', async () => {
    const { getPublicationView } = await import('./index.js');
    setup(withReviewedEdition(richDoc(), 'hi'));
    const view = await publish(ctx, { visibility: 'unlisted', languages: ['hi'], defaultLang: 'hi' });
    expect(view.languages).toEqual(['en', 'hi']);
    expect(view.defaultLang).toBe('hi'); // the author's choice of default edition stands
    const payload = store.rpcPayload(view.slug!)!;
    expect(payload.publication.languages).toEqual(['en', 'hi']);
    expect(Object.keys((payload.publication.card as ShareCard).i18n)).toEqual(['en', 'hi']);
    expect((await getReadiness(ctx, ctx.session.doc, { visibility: 'unlisted', languages: ['hi'] })).languages.map((l) => l.lang)).toEqual(['en', 'hi']);
    expect((await getPublicationView(ctx)).readiness.languages.map((l) => [l.lang, l.requested])).toEqual([['en', true], ['hi', true]]);
  });

  it('"publish it in Hindi": a request naming only editions starts readers in the first one named, though the original is published too', async () => {
    setup(withReviewedEdition(richDoc(), 'hi'));
    const first = await publish(ctx, { visibility: 'unlisted', languages: ['hi'] });
    expect([first.languages, first.defaultLang]).toEqual([['en', 'hi'], 'hi']);
    // The sheet's Update resends the published list (the original named): the live default stands.
    const update = await publish(ctx, { visibility: 'unlisted', languages: first.languages });
    expect(update.defaultLang).toBe('hi');
    // Dropping the default edition falls back to the original.
    expect((await publish(ctx, { visibility: 'unlisted', languages: ['en'] })).defaultLang).toBe('en');
    // A first publish naming the original starts readers in it, unless the request picks another.
    await unpublish(ctx);
    expect((await publish(ctx, { visibility: 'unlisted', languages: ['en', 'hi'] })).defaultLang).toBe('en');
    expect((await publish(ctx, { visibility: 'unlisted', languages: ['en', 'hi'], defaultLang: 'hi' })).defaultLang).toBe('hi');
    expect(store.rows.get('proj-1')!.defaultLang).toBe('hi');
  });

  it('card patch ops update only the publish card in its message', () => {
    const doc = ctx.session.doc;
    ctx.session.commit([{ op: 'message', msg: { id: 'm9', role: 'assistant', text: 'x', at: 1, cards: [{ type: 'publish', id: 'c1', mode: 'publish', status: 'pending' }, { type: 'notice', id: 'n', tone: 'info', text: 'y' }] } }]);
    const ops = cardPatchOps(ctx.session.doc, 'c1', { status: 'done' });
    expect(ops).toHaveLength(1);
    expect(cardPatchOps(doc, 'missing', { status: 'done' })).toEqual([]);
  });

  it('the orphan sweep only removes well-formed pub/<key>/ prefixes', async () => {
    store.orphanKeys = async () => ['A'.repeat(22), '../etc', ''];
    const removed: string[] = [];
    await sweepOrphanPublications({ removePrefix: async (p) => (removed.push(p), 1) });
    expect(removed).toEqual([`pub/${'A'.repeat(22)}/`]);
  });

  it('the orphan sweep never removes a Studio Original edition folder, which has no publication row', async () => {
    const original = 'O'.repeat(22);
    const orphan = 'P'.repeat(22);
    store.orphanKeys = async () => [original, orphan];
    store.editorialKeys = async () => [original];
    const removed: string[] = [];
    await sweepOrphanPublications({ removePrefix: async (p) => (removed.push(p), 1) });
    expect(removed).toEqual([`pub/${orphan}/`]);
  });

  it('the orphan sweep deletes nothing when it cannot read which folders belong to Studio Originals', async () => {
    store.orphanKeys = async () => ['Q'.repeat(22)];
    const removed: string[] = [];
    const sweeper = { removePrefix: async (p: string) => (removed.push(p), 1) };
    store.editorialKeys = async () => null;
    await expect(sweepOrphanPublications(sweeper)).resolves.toBe(0);
    store.editorialKeys = async () => {
      throw new Error('database down');
    };
    await expect(sweepOrphanPublications(sweeper)).resolves.toBe(0);
    expect(removed).toEqual([]);
  });

  it('the sweep is scheduled without a timer: it piggybacks on publication writes, at most once a day, never twice at once', async () => {
    __resetOrphanSweep();
    let scans = 0;
    store.orphanKeys = async () => (scans += 1, ['B'.repeat(22)]);
    const orphan = `pub/${'B'.repeat(22)}/page-0123456789ab.webp`;
    assets.files.set(orphan, 'data:image/webp;base64,AA==');
    await publish(ctx, { visibility: 'unlisted' }); // first write of the day starts one sweep
    await new Promise((r) => setTimeout(r, 0));
    expect(scans).toBe(1);
    expect(assets.files.has(orphan)).toBe(false);
    expect(assets.removed).toContain(orphan);
    clock += 1000;
    await unpublish(ctx); // same day: not again
    expect(scans).toBe(1);
    // Due again a day later; a second caller while it runs gets null (no overlap); failures never throw.
    const removePrefix = async () => {
      throw new Error('storage down');
    };
    const first = maybeSweepOrphans({ removePrefix }, clock + ORPHAN_SWEEP_EVERY_MS + 1);
    expect(first).not.toBeNull();
    expect(maybeSweepOrphans({ removePrefix }, clock + 2 * ORPHAN_SWEEP_EVERY_MS)).toBeNull();
    await expect(first).resolves.toBe(0);
    expect(scans).toBe(2);
  });

  it('a failed copy publishes nothing and cleans up', async () => {
    assets.missing.add(`u/${USER}/p/proj-1/img/p2.webp`);
    await expect(publishWithOutcome(ctx, { visibility: 'unlisted' })).rejects.toMatchObject({ status: 503 });
    expect(store.rows.size).toBe(0);
    expect([...assets.files.keys()].some((p) => p.startsWith('pub/'))).toBe(false);
  });
});

describe('content rating (G / PG / PG-13), frozen at publish time, end to end', () => {
  const withGate = (gate: ReturnType<typeof gateFor>, renderOg: (i: OgRenderInput) => ReturnType<typeof fakeOg> = fakeOg) => {
    restore();
    restore = configurePublication({ store, gate: gate as never, now: () => clock, renderOg, publicUrl: (p) => `https://cdn.test/${p}` });
  };

  it('publish records the gate rating once: row, owner view, anon RPC, legacy /public/:id payload, gallery mirror', async () => {
    const view = await publish(ctx, { visibility: 'public' });
    const row = store.rows.get('proj-1')!;
    expect(row.safety.rating).toBe('PG');
    expect(view.rating).toBe('PG');
    expect(publicationRatingOf(row)).toBe('PG');
    expect(store.rpcPayload(view.slug!)!.publication.rating).toBe('PG');
    expect(payloadOf(row)!.publication.rating).toBe('PG');
    expect((await loadPublicByProjectId('proj-1'))!.publication.rating).toBe('PG');
    expect(store.projects.get('proj-1')!.contentRating).toBe('PG');
    // The snapshot itself stays the exact allow-list (the rating lives beside it, not in the doc).
    expect(row.snapshot!.settings).toEqual(DEFAULT_SETTINGS);
  });

  it('the preview card is drawn with the rating ("Rated PG") under a rating-specific URL', async () => {
    const inputs: OgRenderInput[] = [];
    withGate(gateFor(), async (i) => (inputs.push(i), fakeOg()));
    await publish(ctx, { visibility: 'unlisted' });
    expect(inputs.map((i) => i.rating)).toEqual(['PG']);
    const { coverBuf: _c, fallbackPageBuf: _f, themeColor: _t, ...hashInput } = inputs[0];
    const row = store.rows.get('proj-1')!;
    const coverPath = `u/${USER}/p/proj-1/img/cover_w1080.webp`; // the 1080 variant the renderer read
    expect((row.card as ShareCard).og.en.path).toBe(`pub/${row.assetKey}/og-en-${ogHash({ ...hashInput, coverPath })}.jpg`);
    expect(ogHash({ ...hashInput, coverPath, rating: 'G' })).not.toBe(ogHash({ ...hashInput, coverPath }));
    expect([ratingMeta('PG'), ratingMeta('PG-13'), ratingMeta('G'), ratingMeta(undefined), ratingMeta('R'), ratingMeta('X')]).toEqual(['Rated PG', 'Rated PG-13', 'Rated G', '', '', '']);
  });

  it('stays frozen: a settings change re-runs the gate but keeps the published rating; only a republish changes it', async () => {
    await publish(ctx, { visibility: 'unlisted' });
    withGate(gateFor({}, undefined, 'G'));
    clock += 1000;
    await updatePublication(ctx, { visibility: 'public' });
    expect(store.rows.get('proj-1')!.safety.rating).toBe('PG');
    expect(store.projects.get('proj-1')!.contentRating).toBe('PG');
    const regenerated = await regenerateLink(ctx);
    expect(store.rpcPayload(regenerated.slug!)!.publication.rating).toBe('PG');
    clock += 1000;
    const republished = await publish(ctx, { visibility: 'public' });
    expect(republished.rating).toBe('G');
    expect(store.projects.get('proj-1')!.contentRating).toBe('G');
  });

  it('a rating change after publishing marks the published version behind (its label would change); republishing clears it', async () => {
    const view = await publish(ctx, { visibility: 'public' });
    expect([view.rating, view.behind]).toEqual(['PG', false]);
    ctx.session.commit([{ op: 'settings', patch: { rating: 'G' } }], { origin: 'user' });
    const { getPublicationView } = await import('./index.js');
    const after = await getPublicationView(ctx);
    expect([after.rating, after.behind]).toEqual(['PG', true]); // the published label stays frozen until a republish
    withGate(gateFor({}, undefined, 'G'));
    clock += 1000;
    const republished = await publish(ctx, { visibility: 'public' });
    expect([republished.rating, republished.behind]).toEqual(['G', false]);
    // A legacy row without a recorded rating never trips it.
    const row = store.rows.get('proj-1')!;
    const { rating: _r, ...legacySafety } = row.safety;
    store.rows.set('proj-1', { ...row, safety: legacySafety });
    ctx.session.commit([{ op: 'settings', patch: { rating: 'PG' } }], { origin: 'user' });
    expect((await getPublicationView(ctx)).behind).toBe(false);
  });

  it('unpublish clears the gallery rating mirror and the owner view', async () => {
    await publish(ctx, { visibility: 'public' });
    const view = await unpublish(ctx);
    expect(store.projects.get('proj-1')!.contentRating).toBeNull();
    expect(view.rating).toBeUndefined();
  });

  it('a publication from before ratings still loads, with no rating key; a malformed stored rating is dropped', async () => {
    const view = await publish(ctx, { visibility: 'public' });
    const row = store.rows.get('proj-1')!;
    const { rating: _gone, ...legacySafety } = row.safety;
    store.rows.set('proj-1', { ...row, safety: legacySafety });
    const legacy = store.rpcPayload(view.slug!)!;
    expect(legacy.doc?.pages).toHaveLength(3);
    expect('rating' in legacy.publication).toBe(false);
    const fromId = await loadPublicByProjectId('proj-1');
    expect(fromId!.doc.pages).toHaveLength(3);
    expect('rating' in fromId!.publication).toBe(false);
    for (const bad of ['R', 'X', 'pg', 13, null, { r: 'PG' }]) {
      store.rows.set('proj-1', { ...row, safety: { ...legacySafety, rating: bad } });
      expect('rating' in store.rpcPayload(view.slug!)!.publication).toBe(false);
      expect('rating' in payloadOf(store.rows.get('proj-1')!)!.publication).toBe(false);
    }
  });

  it('a gate answer without a known rating publishes unlabelled (never guessed kids-friendly) and clears the mirror', async () => {
    withGate(gateFor({}, undefined, 'X' as never));
    const view = await publish(ctx, { visibility: 'public' });
    expect(store.rows.get('proj-1')!.safety.rating).toBeUndefined();
    expect(view.rating).toBeUndefined();
    expect(store.projects.get('proj-1')!.contentRating).toBeNull();
    expect('rating' in store.rpcPayload(view.slug!)!.publication).toBe(false);
  });
});

describe('Ship 2 pictures at publish: the gate rating decides frame pictures; readiness lists what is left out (PD-5)', () => {
  const withGate = (gate: ReturnType<typeof gateFor>) => {
    restore();
    restore = configurePublication({ store, gate: gate as never, now: () => clock, renderOg: fakeOg, publicUrl: (p) => `https://cdn.test/${p}` });
  };
  const ref = (name: string, extra: Partial<AssetRef> = {}): AssetRef => ({ path: `u/${USER}/p/proj-1/ref/${name}.webp`, source: 'upload', at: 2, ...extra });
  const BOXES = [{ x: 0.02, y: 0.02, w: 0.96, h: 0.46 }, { x: 0.02, y: 0.52, w: 0.46, h: 0.46 }, { x: 0.52, y: 0.52, w: 0.46, h: 0.46 }];
  /**
   * richDoc rated G with page 1 shown in frames: frame 1 shows another take of the page (assessed `takeRating`),
   * frame 2 an image brought in from outside the studio (an upload in the img lane), frame 3 the page's own cut; overlays:
   * a printed sticker never checked, a printed sticker checked G, and a real person's photo kept as a guide (print: false).
   */
  const framedDoc = (takeRating: 'G' | 'PG' = 'G'): ComicDoc => {
    const doc = richDoc();
    doc.settings = { ...doc.settings, rating: 'G' };
    const take = asset('p1-take', { safety: { assessed: takeRating, at: 1, by: 'qc' } });
    const outside = asset('pasted', { source: 'upload' });
    doc.cast[0].refs = [ref('sticker-unchecked'), ref('sticker-ok', { safety: { assessed: 'G', at: 1, by: 'qc' } }), ref('face', { safety: { assessed: 'G', at: 1, by: 'qc' } })];
    const p1 = doc.pages[0];
    doc.pages[0] = {
      ...p1,
      artMode: 'panels',
      render: { ...p1.render, history: [...p1.render.history, take, outside] },
      panels: p1.panels.map((pn, j) => ({ ...pn, frame: { box: BOXES[j], ...(j === 0 ? { src: { path: take.path } } : j === 1 ? { src: { path: outside.path } } : {}) } })),
      layers: [
        { id: 'ly_unchecked', kind: 'image', box: { x: 0.7, y: 0.05, w: 0.2, h: 0.2 }, src: { path: ref('sticker-unchecked').path } },
        { id: 'ly_ok', kind: 'image', box: { x: 0.1, y: 0.7, w: 0.2, h: 0.2 }, src: { path: ref('sticker-ok').path } },
        { id: 'ly_face', kind: 'image', box: { x: 0.4, y: 0.1, w: 0.2, h: 0.2 }, src: { path: ref('face').path }, print: false }
      ]
    };
    return doc;
  };

  it('publish passes the gate rating to planSnapshot: a frame picture checked PG goes out under a PG gate though the comic reads G', async () => {
    const doc = framedDoc('PG');
    expect(effectiveRating(doc).rating).toBe('G');
    setup(doc);
    withGate(gateFor({}, undefined, 'PG'));
    await publish(ctx, { visibility: 'unlisted' });
    const row = store.rows.get('proj-1')!;
    const frame = row.snapshot!.pages[0].panels[0].frame!;
    expect(frame.src?.path).toMatch(new RegExp(`^pub/${row.assetKey}/`));
    // The outside image never goes out (S6), whatever the rating: frame 2 shows its cut of the page's drawing.
    expect(row.snapshot!.pages[0].panels[1].frame!.src).toBeUndefined();
  });

  it('…and under a G gate the same PG picture stays out (frame 1 then shows its cut of the page)', async () => {
    setup(framedDoc('PG'));
    withGate(gateFor({}, undefined, 'G'));
    await publish(ctx, { visibility: 'unlisted' });
    expect(store.rows.get('proj-1')!.snapshot!.pages[0].panels[0].frame!.src).toBeUndefined();
  });

  it('readiness lists, per page, the printed photos and frame pictures publishing leaves out — never as a blocker', async () => {
    const doc = framedDoc('G');
    setup(doc);
    const readiness = await getReadiness(ctx, doc);
    // Frame 2 (outside image) and the unchecked printed sticker; not the checked take, the checked sticker, the guide photo.
    expect(readiness.leftOutPictures).toEqual([{ n: 1, photos: 1, frames: 1 }]);
    expect(readiness.ok).toBe(true);
    expect(readiness.missing).toEqual([]);
    // Parity with the snapshot plan: exactly the listed pictures get no public copy.
    const plan = planSnapshot(doc, { assetKey: 'K'.repeat(22), pageIds: doc.pages.map((p) => p.id), includeCover: true, languages: ['en'], rating: 'G' });
    const p1 = doc.pages[0];
    const notCopied = [...p1.panels.map((pn) => pn.frame?.src?.path), ...(p1.layers || []).filter((l) => l.print !== false).map((l) => l.src?.path)].filter((path): path is string => !!path && !plan.paths[path]);
    expect(notCopied).toEqual([`u/${USER}/p/proj-1/img/pasted.webp`, `u/${USER}/p/proj-1/ref/sticker-unchecked.webp`]);
    // A comic without frames or overlays lists nothing (the field is absent, as in older views).
    expect('leftOutPictures' in (await getReadiness(ctx, richDoc()))).toBe(false);
  });

  it('an excluded page is not listed; a PG take is listed when the comic reads G', async () => {
    const doc = framedDoc('PG');
    setup(doc);
    expect((await getReadiness(ctx, doc)).leftOutPictures).toEqual([{ n: 1, photos: 1, frames: 2 }]);
    expect((await getReadiness(ctx, doc, { visibility: 'unlisted', excludePageIds: ['pg_1'] })).leftOutPictures).toBeUndefined();
  });
});

describe('S6: only art the server wrote to a lane clients cannot rewrite is published', () => {
  const spyGate = () => {
    const calls: unknown[] = [];
    restore();
    restore = configurePublication({
      store,
      gate: (async (c: unknown, d: ComicDoc, o: { pageIds: string[]; includeCover: boolean }) => (calls.push(o), gateFor()(c, d, o))) as never,
      now: () => clock,
      renderOg: fakeOg,
      publicUrl: (p) => `https://cdn.test/${p}`
    });
    return calls;
  };
  const withArt = (pageArt: Record<number, Partial<AssetRef>>, coverArt?: Partial<AssetRef>) => {
    const doc = richDoc();
    for (const p of doc.pages) if (pageArt[p.n]) p.render = { ...p.render, asset: { ...asset(`p${p.n}`), variants: undefined, ...pageArt[p.n] } as AssetRef };
    if (coverArt) doc.cover.render = { ...doc.cover.render, asset: { ...asset('cover'), variants: undefined, ...coverArt } as AssetRef };
    setup(doc);
    return spyGate();
  };

  it('a page using a classic-lane, tmp-lane or planted public upload is refused (422) before any check is paid for, nothing is copied', async () => {
    for (const outside of [
      { path: `${USER}/x.png`, source: 'upload' as const },
      { path: `u/${USER}/tmp/a.gif`, source: 'upload' as const },
      { path: `u/${USER}/p/proj-1/img/planted.webp`, source: 'upload' as const },
      { path: `u/${USER}/p/proj-1/img/../img/x.webp`, source: 'generated' as const },
      { path: 'somewhere/else/x.webp', source: 'generated' as const }
    ]) {
      const gateCalls = withArt({ 2: outside });
      const err = await publish(ctx, { visibility: 'unlisted' }).catch((e) => e);
      expect(err).toBeInstanceOf(PublishError);
      expect(err).toMatchObject({ status: 422, reason: 'NOT_READY', details: { outsideImages: { pages: [2], cover: false } } });
      expect(err.message).toMatch(/^Page 2 uses an image brought in from outside the studio/);
      expect(gateCalls).toHaveLength(0); // no platform-paid check spent
      expect(assets.copies).toHaveLength(0);
      expect(store.rows.size).toBe(0);
    }
  });

  it('a cover using an outside image is refused honestly too', async () => {
    const gateCalls = withArt({}, { path: `${USER}/cover.png`, source: 'upload' });
    await expect(publish(ctx, { visibility: 'unlisted' })).rejects.toMatchObject({ status: 422, reason: 'NOT_READY', details: { outsideImages: { pages: [], cover: true } } });
    expect(gateCalls).toHaveLength(0);
    expect(store.rows.size).toBe(0);
  });

  it('excluding the outside page publishes the rest', async () => {
    withArt({ 2: { path: `${USER}/x.png`, source: 'upload' } });
    await publish(ctx, { visibility: 'unlisted', excludePageIds: ['pg_2'] });
    const row = store.rows.get('proj-1')!;
    expect(row.snapshot!.pages).toHaveLength(2);
    expect(assets.copies.some((c) => c.src === `${USER}/x.png`)).toBe(false);
    // Still an outside image: the owner view keeps the exclusion, so the sheet's Update resends it.
    expect((await (await import('./index.js')).getPublicationView(ctx)).excludedPageIds).toEqual(['pg_2']);
  });

  it('server-made art publishes: an uploaded photo in the private ref lane, a derived crop, a library image (regression guard)', async () => {
    withArt({
      1: { path: `u/${USER}/p/proj-1/ref/photo.webp`, source: 'upload' },
      2: { path: `u/${USER}/p/proj-1/img/fit-1.webp`, source: 'derived' },
      3: { path: 'library/v1/style.noir-ink/3.webp', source: 'library' }
    });
    const view = await publish(ctx, { visibility: 'unlisted' });
    expect(view.status).toBe('live');
    expect(store.rows.get('proj-1')!.snapshot!.pages).toHaveLength(3);
  });

  it('readiness says so: never ok while publishing would refuse', async () => {
    const doc = richDoc();
    doc.pages[2].render = { ...doc.pages[2].render, asset: { ...asset('p3'), path: `u/${USER}/tmp/a.gif`, source: 'upload' } };
    doc.cover.render = { ...doc.cover.render, asset: { ...asset('cover'), path: `${USER}/c.png`, source: 'upload' } };
    const r = await getReadiness(ctx, doc);
    expect(r.ok).toBe(false);
    expect(r.missing).toEqual([
      { kind: 'cover', status: OUTSIDE_IMAGE_STATUS },
      { kind: 'page', n: 3, status: OUTSIDE_IMAGE_STATUS }
    ]);
    expect((await getReadiness(ctx, richDoc())).ok).toBe(true);
  });

  it('the share image (OG card) is drawn only from a server-derived variant, never another path the asset names', async () => {
    withArt({}, { variants: [{ path: `u/${USER}/tmp/evil_w1080.webp`, w: 1080, h: 1620 }] });
    const loaded: string[] = [];
    const load = assets.loadDataUrl.bind(assets);
    assets.loadDataUrl = async (p) => (loaded.push(p), load(p));
    await publish(ctx, { visibility: 'unlisted' });
    expect(loaded.some((p) => p.includes('evil'))).toBe(false);
    expect(loaded).toContain(`u/${USER}/p/proj-1/img/cover.webp`);
  });

  it('a size variant is copied only from its deterministic server path (anything else is left out)', async () => {
    withArt({
      1: {
        variants: [
          { path: `u/${USER}/tmp/evil_w480.webp`, w: 480, h: 720 },
          { path: `u/${USER}/p/proj-1/img/p1_w1080.webp`, w: 1080, h: 1620 }
        ]
      }
    });
    await publish(ctx, { visibility: 'unlisted' });
    expect(assets.copies.some((c) => c.src.includes('evil'))).toBe(false);
    expect(assets.copies.some((c) => c.src === `u/${USER}/p/proj-1/img/p1_w1080.webp`)).toBe(true);
    const page1 = store.rows.get('proj-1')!.snapshot!.pages[0].render.asset!;
    expect(page1.variants!.map((v) => v.w)).toEqual([1080]);
  });
});

describe('S5: the owner-readable publication row carries no dollars', () => {
  it('safety keeps the rating and hash but never the platform cost', async () => {
    restore();
    restore = configurePublication({
      store,
      gate: (async (c: unknown, d: ComicDoc, o: { pageIds: string[]; includeCover: boolean }) => ({ ...(await gateFor()(c, d, o)), costUsd: 0.0042 })) as never,
      now: () => clock,
      renderOg: fakeOg,
      publicUrl: (p) => `https://cdn.test/${p}`
    });
    await publish(ctx, { visibility: 'unlisted' });
    const safety = store.rows.get('proj-1')!.safety;
    expect(safety).not.toHaveProperty('costUsd');
    expect(safety).toMatchObject({ rating: 'PG', checkedHash: 'h1' });
    expect(JSON.stringify(safety)).not.toContain('0.0042');
  });
});

describe('L11: a moderation hold takes the pub/ copies down', () => {
  const useAssets = () => {
    restore();
    restore = configurePublication({ store, gate: gateFor() as never, now: () => clock, renderOg: fakeOg, publicUrl: (p) => `https://cdn.test/${p}`, assets: async () => assets });
  };
  const pubFiles = (key: string) => [...assets.files.keys()].filter((p) => p.startsWith(`pub/${key}/`));

  it('after a hold suspends the row, removePublicationObjects deletes every pub/<key>/ object; the owner view shows no broken preview', async () => {
    useAssets();
    await publish(ctx, { visibility: 'public' });
    const key = store.rows.get('proj-1')!.assetKey!;
    expect(pubFiles(key).length).toBeGreaterThan(10);
    store.forcePrivate('proj-1');
    await removePublicationObjects('proj-1');
    expect(pubFiles(key)).toEqual([]);
    expect(store.rows.get('proj-1')!.status).toBe('suspended');
    const { getPublicationView } = await import('./index.js');
    const view = await getPublicationView(ctx);
    expect(view.status).toBe('suspended');
    expect(view.ogImageUrl).toBeUndefined();
  });

  it('never touches a live publication that is not held; never throws', async () => {
    useAssets();
    await publish(ctx, { visibility: 'public' });
    const key = store.rows.get('proj-1')!.assetKey!;
    const before = pubFiles(key).length;
    await removePublicationObjects('proj-1');
    expect(pubFiles(key)).toHaveLength(before);
    await expect(removePublicationObjects('missing-project')).resolves.toBeUndefined();
    await expect(removePublicationObjects('../etc')).resolves.toBeUndefined();
    store.forcePrivate('proj-1');
    assets.removePrefix = async () => {
      throw new Error('storage down');
    };
    await expect(removePublicationObjects('proj-1')).resolves.toBeUndefined();
  });

  it('a publish that raced the hold (row still live, project held) is suspended first, then taken down', async () => {
    useAssets();
    await publish(ctx, { visibility: 'public' });
    const key = store.rows.get('proj-1')!.assetKey!;
    store.projects.get('proj-1')!.forcedPrivate = true; // held, but the row was written live after the trigger ran
    await removePublicationObjects('proj-1');
    expect(store.rows.get('proj-1')!.status).toBe('suspended');
    expect(pubFiles(key)).toEqual([]);
  });

  it('republishing after the hold is lifted copies everything again under a fresh key and keeps the link', async () => {
    useAssets();
    const first = await publish(ctx, { visibility: 'public' });
    const oldKey = store.rows.get('proj-1')!.assetKey!;
    store.forcePrivate('proj-1');
    await removePublicationObjects('proj-1');
    store.projects.get('proj-1')!.forcedPrivate = false; // a moderator lifted the hold
    clock += 1000;
    const again = await publish(ctx, { visibility: 'public' });
    const row = store.rows.get('proj-1')!;
    expect(again.slug).toBe(first.slug);
    expect(row.status).toBe('live');
    expect(row.assetKey).not.toBe(oldKey);
    // Every object the reader payload points at exists again.
    const payload = payloadOf(row)!;
    expect(Object.keys(payload.urls).length).toBeGreaterThan(10);
    for (const p of Object.keys(payload.urls)) expect(assets.files.has(p)).toBe(true);
    expect(pubFiles(oldKey)).toEqual([]);
  });

  it('the sweep also removes copies of publications suspended longer than the grace period', async () => {
    useAssets();
    await publish(ctx, { visibility: 'public' });
    const key = store.rows.get('proj-1')!.assetKey!;
    store.rows.set('proj-1', { ...store.rows.get('proj-1')!, status: 'suspended', updatedAt: clock });
    const removed: string[] = [];
    const sweeper = { removePrefix: async (p: string) => (removed.push(p), 1) };
    await sweepOrphanPublications(sweeper);
    expect(removed).toEqual([]); // inside the grace period: left alone
    clock += SWEEP_GRACE_MS + 1;
    await sweepOrphanPublications(sweeper);
    expect(removed).toEqual([`pub/${key}/`]);
  });

  it('the sweep leaves the pictures of an account that asked to be deleted: Keep my account brings them back', async () => {
    useAssets();
    await publish(ctx, { visibility: 'public' });
    store.rows.set('proj-1', { ...store.rows.get('proj-1')!, status: 'suspended', updatedAt: clock });
    store.leaving.add(ctx.userId);
    clock += 2 * 86_400_000 + SWEEP_GRACE_MS;
    const removed: string[] = [];
    await sweepOrphanPublications({ removePrefix: async (p) => (removed.push(p), 1) });
    expect(removed).toEqual([]);
  });

  // A hold lands (projects trigger + the takedown F4 runs right after it) while a publication write
  // is still checking or copying: the write must not leave a LIVE row on a held comic.
  const holdNow = async () => {
    store.forcePrivate('proj-1');
    await removePublicationObjects('proj-1');
  };
  const holdDuringGate = () => {
    restore();
    restore = configurePublication({
      store,
      gate: (async (c: unknown, d: ComicDoc, o: { pageIds: string[]; includeCover: boolean }) => (await holdNow(), gateFor()(c, d, o))) as never,
      now: () => clock,
      renderOg: fakeOg,
      publicUrl: (p) => `https://cdn.test/${p}`,
      assets: async () => assets
    });
  };
  const allPub = () => [...assets.files.keys()].filter((p) => p.startsWith('pub/'));

  it('a first publish whose checks outlast a hold ends suspended with no copies left, and says so honestly', async () => {
    holdDuringGate();
    const err = await publish(ctx, { visibility: 'public' }).catch((e) => e);
    expect(err).toBeInstanceOf(PublishError);
    expect(err).toMatchObject({ status: 403, reason: 'FORBIDDEN' });
    expect(err.message).toMatch(/paused by DreamStream moderation/);
    expect(store.rows.get('proj-1')!.status).toBe('suspended');
    expect(allPub()).toEqual([]);
    expect(store.projects.get('proj-1')!.isPublic).toBe(false);
    expect(ctx.session.doc.publication?.status).toBe('suspended');
    expect(payloadOf(store.rows.get('proj-1')!)).toBeNull();
  });

  it('an update whose checks outlast a hold is suspended too (never a live row pointing at copies the takedown deleted)', async () => {
    useAssets();
    await publish(ctx, { visibility: 'public' });
    const key = store.rows.get('proj-1')!.assetKey!;
    holdDuringGate();
    clock += 1000;
    await expect(publish(ctx, { visibility: 'public' })).rejects.toMatchObject({ status: 403, reason: 'FORBIDDEN' });
    expect(store.rows.get('proj-1')!.status).toBe('suspended');
    expect(pubFiles(key)).toEqual([]);
    // Once the hold is lifted, republishing heals it under a fresh key (nothing points at deleted copies).
    store.projects.get('proj-1')!.forcedPrivate = false;
    useAssets();
    clock += 1000;
    await publish(ctx, { visibility: 'public' });
    const row = store.rows.get('proj-1')!;
    expect(row.status).toBe('live');
    for (const p of Object.keys(payloadOf(row)!.urls)) expect(assets.files.has(p)).toBe(true);
  });

  it('going public while a hold lands is refused and the row suspended', async () => {
    useAssets();
    await publish(ctx, { visibility: 'unlisted' });
    holdDuringGate();
    await expect(updatePublication(ctx, { visibility: 'public' })).rejects.toMatchObject({ status: 403, reason: 'FORBIDDEN' });
    expect(store.rows.get('proj-1')!.status).toBe('suspended');
    expect(allPub()).toEqual([]);
  });

  it('a new link made while a hold lands is suspended and both keys are taken down', async () => {
    useAssets();
    await publish(ctx, { visibility: 'public' });
    const copy = assets.copyObject.bind(assets);
    let first = true;
    assets.copyObject = async (src, dst) => {
      if (first) {
        first = false;
        await holdNow();
      }
      return copy(src, dst);
    };
    await expect(regenerateLink(ctx)).rejects.toMatchObject({ status: 403, reason: 'FORBIDDEN' });
    expect(store.rows.get('proj-1')!.status).toBe('suspended');
    expect(allPub()).toEqual([]);
  });

  it('no hold: the extra check changes nothing (publish, settings, new link all stay live)', async () => {
    useAssets();
    await publish(ctx, { visibility: 'unlisted' });
    await updatePublication(ctx, { visibility: 'public' });
    await regenerateLink(ctx);
    const row = store.rows.get('proj-1')!;
    expect(row.status).toBe('live');
    for (const p of Object.keys(payloadOf(row)!.urls)) expect(assets.files.has(p)).toBe(true);
  });
});

describe('published editions stay complete over the snapshot itself (queue: editionProgress needs)', () => {
  /** A doc whose Hindi edition is publishable: every line translated + reviewed against its CURRENT source, one never-translated line. */
  const translatedDoc = () => {
    const doc = richDoc();
    doc.format = { ...doc.format, lettering: 'overlay' };
    const lines = doc.pages.flatMap((p) => p.panels.flatMap((pn) => pn.lines));
    const spell = lines[0];
    spell.noTranslate = true;
    spell.text = 'ZZZAP-SPELL';
    const translated = Object.fromEntries(
      lines.filter((l) => l !== spell && l.text.trim()).map((l) => [l.id, { text: `HI:${l.text}`, status: 'reviewed' as const, sourceHash: lineSourceHash(l), gloss: PRIVATE.gloss, at: 1 }])
    );
    doc.i18n = { editions: { hi: { lang: 'hi', lines: translated, balloons: {}, register: 'everyday' } }, glossary: [] };
    return { doc, spell };
  };
  const snapOf = (doc: ComicDoc, pageIds = doc.pages.map((p) => p.id)) =>
    buildPublicSnapshot(doc, { ...planSnapshot(doc, { assetKey: 'K'.repeat(22), pageIds, includeCover: true, languages: ['en', 'hi'] }), publicationId: 'pub-uuid', publishedAt: 1, rev: 1 });

  it('a publishable edition is still publishable, complete and fallback-free when read from the public snapshot', () => {
    const { doc, spell } = translatedDoc();
    expect(editionReadiness(doc, 'hi').publishable).toBe(true); // precondition: what publish() requires
    const snapshot = snapOf(doc);
    const p = editionProgress(snapshot, 'hi');
    expect([p.missing, p.stale, p.staleEdited]).toEqual([0, 0, 0]); // routes readerLanguages → complete: true
    expect(p.done).toBe(p.total);
    expect(editionReadiness(snapshot, 'hi').publishable).toBe(true); // the legacy reader's language list offers it
    expect(fallbackLineIds(localizeDoc(snapshot, 'hi'))).toEqual([]); // no "N lines untranslated" chip on a published edition
    const pubSpell = snapshot.pages.flatMap((pg) => pg.panels.flatMap((pn) => pn.lines)).find((l) => l.id === spell.id)!;
    expect(pubSpell).toMatchObject({ noTranslate: true, text: 'ZZZAP-SPELL' });
    // The localized reader keeps the spell in the source language (its script font), not a translation.
    const localizedSpell = localizeDoc(snapshot, 'hi').pages.flatMap((pg) => pg.panels.flatMap((pn) => pn.lines)).find((l) => l.id === spell.id)!;
    expect(localizedSpell).toMatchObject({ text: 'ZZZAP-SPELL', lang: doc.format.language });
    // Still the public projection: no gloss, model or issue; status reviewed; at 0.
    const entry = Object.values(snapshot.i18n!.editions.hi.lines)[0];
    expect(Object.keys(entry).sort()).toEqual(['at', 'sourceHash', 'status', 'text']);
    expect(JSON.stringify(snapshot)).not.toContain(PRIVATE.gloss);
  });

  it('a translation that was stale in the live doc keeps an empty hash (never vouched for), and only published lines carry one', () => {
    const { doc } = translatedDoc();
    const lines = doc.pages.flatMap((p) => p.panels.flatMap((pn) => pn.lines)).filter((l) => !l.noTranslate && l.text.trim());
    const staleId = lines[1].id;
    doc.i18n!.editions.hi.lines[staleId] = { ...doc.i18n!.editions.hi.lines[staleId], sourceHash: 'old-hash' };
    const snapshot = snapOf(doc);
    const hi = snapshot.i18n!.editions.hi.lines;
    expect(hi[staleId].sourceHash).toBe('');
    expect(editionProgress(snapshot, 'hi').stale).toBe(1);
    for (const l of lines.filter((x) => x.id !== staleId)) expect(hi[l.id].sourceHash).toBe(lineSourceHash(l));
  });

  it('render error details and other private render fields never reach the snapshot', () => {
    const doc = richDoc();
    doc.pages[0].render = { ...doc.pages[0].render, error: 'PRIVATE-RENDER-ERROR', errorDetail: { code: 'PROVIDER_429', provider: 'PRIVATE-PROVIDER', at: 1, text: 'PRIVATE-ERROR-DETAIL' }, attempts: 3 };
    const json = JSON.stringify(snapOf(doc));
    for (const leaked of ['PRIVATE-RENDER-ERROR', 'PRIVATE-PROVIDER', 'PRIVATE-ERROR-DETAIL', 'errorDetail', '"attempts"']) expect(json).not.toContain(leaked);
  });
});

describe('withheld content never reaches the public payload', () => {
  it('an excluded page: no art, no text, no translation of its lines, no balloons override; only pub/<key>/ images', () => {
    const doc = richDoc();
    doc.pages[1].panels = doc.pages[1].panels.map((pn) => ({ ...pn, lines: pn.lines.map((l) => ({ ...l, text: 'WITHHELD-SOURCE-LINE' })) }));
    doc.i18n = {
      editions: {
        hi: {
          lang: 'hi',
          lines: {
            ln_1_2: { text: 'पहला', status: 'machine', sourceHash: 'x', at: 1 },
            ln_2_2: { text: 'WITHHELD-HI-LINE', status: 'machine', sourceHash: 'x', at: 1 },
            ln_gone: { text: 'ORPHAN-HI-LINE', status: 'machine', sourceHash: 'x', at: 1 }
          },
          cover: { title: { text: 'मसाला दौड़', status: 'machine', sourceHash: 'x', at: 1 } },
          balloons: { ln_1_2: { x: 0.2 }, ln_2_2: { x: 0.3 }, ln_gone: { x: 0.4 } } as never,
          register: 'everyday'
        }
      },
      glossary: []
    };
    const keep = ['pg_1', 'pg_3'];
    const plan = { ...planSnapshot(doc, { assetKey: 'K'.repeat(22), pageIds: keep, includeCover: true, languages: ['en', 'hi'] }), publicationId: 'pub-uuid', publishedAt: 1, rev: 1 };
    const snapshot = buildPublicSnapshot(doc, plan);
    const json = JSON.stringify(snapshot);
    for (const leaked of ['WITHHELD-SOURCE-LINE', 'WITHHELD-HI-LINE', 'ORPHAN-HI-LINE', 'p2.webp', 'p2_w480', 'pg_2']) expect(json).not.toContain(leaked);
    const hi = snapshot.i18n!.editions.hi;
    expect(Object.keys(hi.lines)).toEqual(['ln_1_2']);
    expect(Object.keys(hi.balloons)).toEqual(['ln_1_2']);
    expect(hi.cover?.title?.text).toBe('मसाला दौड़');
    expect(snapshot.pages.map((p) => p.id)).toEqual(keep);
    expect(Object.keys(plan.paths).some((p) => p.includes('/p2'))).toBe(false);
  });

  it('a blocked cover and an excluded page are absent from the anon RPC payload; every url is a pub/<key>/ path', async () => {
    setup(richDoc(), { pg_2: 'blocked', cover: 'blocked' });
    const view = await publish(ctx, { visibility: 'unlisted', excludePageIds: ['pg_2'] });
    const row = store.rows.get('proj-1')!;
    const payload = payloadOf(row)!;
    expect(payload.doc.cover.render.status).toBe('none');
    expect(payload.doc.pages.map((p) => p.id)).toEqual(['pg_1', 'pg_3']);
    expect(Object.keys(payload.urls).every((p) => p.startsWith(`pub/${row.assetKey}/`) && !p.includes('cover'))).toBe(true);
    expect(JSON.stringify(store.rpcPayload(view.slug!))).not.toMatch(/u\/user-1|proj-1|\/ref\//);
    // The anon RPC never hands out the owner, the project or the safety summary.
    expect(Object.keys(store.rpcPayload(view.slug!)!.publication).sort()).toEqual(
      ['allowDownload', 'allowEmbed', 'assetKey', 'card', 'defaultLang', 'languages', 'publishedAt', 'rating', 'slug', 'startPage', 'updatedAt', 'visibility'].sort()
    );
  });
});

describe('OG image (sharp + Pango, $0)', () => {
  const cover = () =>
    sharp({ create: { width: 800, height: 1000, channels: 3, background: '#4a8f5c' } })
      .png()
      .toBuffer();

  it('escapes Pango markup and detects uncovered scripts', () => {
    expect(escPango('<span foreground="red">x</span>&')).toBe('&lt;span foreground=&quot;red&quot;&gt;x&lt;/span&gt;&amp;');
    expect(scriptsCovered('Hello नमस्ते తెలుగు')).toBe(true);
    expect(scriptsCovered('日本語')).toBe(false);
  });

  it('the meta row names the editions in English, whatever they are (owner decision 24), so it always draws', () => {
    expect(languagesLabel(['en', 'hi', 'ja'])).toBe('English / Hindi / Japanese');
    expect(languagesLabel(['te', 'ar', 'zh-Hans', 'ko', 'es'])).toBe('Telugu / Arabic / Chinese (Simplified) / Korean');
    expect(scriptsCovered(languagesLabel(['ja', 'ko', 'zh-Hans']))).toBe(true);
  });

  it('hash is stable and changes with title, cover, language and template', () => {
    const base = { title: 'A', subtitle: 'B', kindLabel: 'Comic', pageCount: 2, lang: 'en', showMark: true as const, coverPath: 'x' };
    expect(ogHash(base)).toBe(ogHash({ ...base }));
    expect(ogHash(base)).toMatch(/^[0-9a-f]{12}$/);
    for (const change of [{ title: 'Z' }, { coverPath: 'y' }, { lang: 'hi' }]) expect(ogHash({ ...base, ...change })).not.toBe(ogHash(base));
    // The rating joins the hash only when set: an unrated card keeps its earlier URL; rated cards differ by rating.
    expect(ogHash({ ...base, rating: undefined })).toBe(ogHash(base));
    expect(ogHash({ ...base, rating: 'PG' })).not.toBe(ogHash(base));
    expect(ogHash({ ...base, rating: 'PG' })).not.toBe(ogHash({ ...base, rating: 'PG-13' }));
    expect(ogHash({ ...base, rating: 'R' as never })).toBe(ogHash(base));
  });

  it('renders inside the shared 3-slot sharp gate: waits while every slot is busy, then completes', async () => {
    await renderOgCard({ title: 'Warm-up', subtitle: '', kindLabel: 'Comic', pageCount: 1, lang: 'en', coverBuf: null, fallbackPageBuf: null, showMark: true, themeColor: '#336699' });
    __resetSharpSlotPeakForTests();
    let release!: () => void;
    const latch = new Promise<void>((r) => (release = r));
    const holders = [0, 1, 2].map(() => withSharpSlot(() => latch));
    let done = false;
    const card = renderOgCard({ title: 'Queued', subtitle: 'Rated card', kindLabel: 'Comic', pageCount: 2, lang: 'en', coverBuf: await cover(), fallbackPageBuf: null, showMark: true, rating: 'PG' }).then((o) => ((done = true), o));
    await new Promise((r) => setTimeout(r, 30));
    expect(done).toBe(false);
    expect(sharpSlotStats().queued).toBeGreaterThanOrEqual(1);
    release();
    await Promise.all(holders);
    const out = await card;
    expect(done).toBe(true);
    expect((await sharp(out.jpeg).metadata()).width).toBe(1200);
    expect(sharpSlotStats().peak).toBeLessThanOrEqual(3);
  }, 30_000);

  it('renders a 1200×630 JPEG ≤ 300 KB with a markup-injection title rendered literally, and a no-art gradient', async () => {
    const out = await renderOgCard({ title: '"><script>alert(1)</script><span foreground="red">x</span>&', subtitle: 'Logline with   control', kindLabel: 'Comic', pageCount: 3, lang: 'en', coverBuf: await cover(), fallbackPageBuf: null, showMark: true });
    const meta = await sharp(out.jpeg).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['jpeg', 1200, 630]);
    expect(out.jpeg.byteLength).toBeLessThanOrEqual(300 * 1024);
    const plain = await renderOgCard({ title: 'No art', subtitle: '', kindLabel: 'Comic', pageCount: 1, lang: 'en', coverBuf: null, fallbackPageBuf: null, showMark: true, themeColor: '#336699' });
    expect((await sharp(plain.jpeg).metadata()).width).toBe(1200);
    expect(plain.themeColor).toBe('#336699');
  }, 30_000);

  it.skipIf(!vendoredFontFiles().length)('draws a Devanagari title (non-empty ink in the title box)', async () => {
    const out = await renderOgCard({ title: 'झील के किनारे', subtitle: '', kindLabel: 'Storybook', pageCount: 1, lang: 'hi', coverBuf: null, fallbackPageBuf: null, showMark: true, themeColor: '#000000' });
    const { data, info } = await sharp(out.jpeg).extract({ left: 120, top: 92, width: 600, height: 80 }).greyscale().raw().toBuffer({ resolveWithObject: true });
    let bright = 0;
    for (let i = 0; i < info.width * info.height; i += 1) if (data[i] > 200) bright += 1;
    expect(bright).toBeGreaterThan(500);
  }, 30_000);
});

// ── Canonical content fingerprint (K1 fixer note 5) ──────────────────────────
// Postgres jsonb reorders object keys on save (shorter keys first, then bytewise). The "changes since publishing"
// fingerprint hashed JSON.stringify of the in-memory order, so a save and reload showed "Update the published
// version" when nothing had changed. It is now canonical (keys sorted at every depth); the pre-F1 form a row may
// still carry is accepted until the next publish stores the canonical one.

/** What jsonb does to object key order on save (the same helper as comic.contract.test.ts). */
const jsonbOrder = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(jsonbOrder)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.keys(v as object)
            .sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0))
            .map((k) => [k, jsonbOrder((v as Record<string, unknown>)[k])])
        )
      : v;
/** A save and reload through jsonb, then the load path. */
const jsonbReload = (doc: ComicDoc): ComicDoc => normalizeDoc(jsonbOrder(JSON.parse(JSON.stringify(doc))) as ComicDoc);

/** richDoc with reader-visible objects whose keys jsonb reorders: balloons, line styles, letterStyle. */
const styledDoc = (): ComicDoc => {
  const doc = richDoc();
  doc.pages = doc.pages.map((p) => ({
    ...p,
    balloons: [{ lineId: `ln_${p.n}_2`, x: 0.1, y: 0.1, w: 0.3, tailX: 0.2, tailY: 0.4, pinned: true }],
    panels: p.panels.map((pn) => ({ ...pn, lines: pn.lines.map((l) => ({ ...l, style: { sizeScale: 1.1, italic: true, align: 'left' as const } })) }))
  }));
  return doc;
};

describe('content fingerprint is canonical (a jsonb reload never marks the publication behind)', () => {
  it('a key reorder keeps the canonical fingerprint; the legacy one changes (so the reorder is real)', () => {
    const doc = styledDoc();
    const reloaded = jsonbReload(doc);
    expect(contentFingerprint(reloaded, ['en'])).toBe(contentFingerprint(doc, ['en']));
    expect(legacyContentFingerprint(reloaded, ['en'])).not.toBe(legacyContentFingerprint(doc, ['en']));
  });

  it('a real change still changes it (text, a balloon move, new art, page order)', () => {
    const doc = styledDoc();
    const base = contentFingerprint(doc, ['en']);
    const text = structuredClone(doc);
    text.pages[0].panels[1].lines[0].text = 'A new line';
    const moved = structuredClone(doc);
    moved.pages[0].balloons[0].x = 0.12;
    const art = structuredClone(doc);
    art.pages[1].render.asset = { ...art.pages[1].render.asset!, path: `u/${USER}/p/proj-1/img/p2-v2.webp` };
    const order = structuredClone(doc);
    [order.pages[0], order.pages[1]] = [order.pages[1], order.pages[0]];
    for (const changed of [text, moved, art, order]) expect(contentFingerprint(changed, ['en'])).not.toBe(base);
  });

  it('fingerprintMatches accepts the canonical and the legacy form, nothing else', () => {
    const doc = styledDoc();
    expect(fingerprintMatches(doc, ['en'], contentFingerprint(doc, ['en']))).toBe(true);
    expect(fingerprintMatches(doc, ['en'], legacyContentFingerprint(doc, ['en']))).toBe(true);
    expect(fingerprintMatches(doc, ['en'], '')).toBe(false);
    expect(fingerprintMatches(doc, ['en'], 'deadbeef')).toBe(false);
  });

  it('publish, then a jsonb save and reload: not behind; a real edit after the reload: behind', async () => {
    const { getPublicationView } = await import('./index.js');
    setup(styledDoc());
    const view = await publish(ctx, { visibility: 'unlisted' });
    expect(view.behind).toBe(false);
    const row = store.rows.get('proj-1')!;
    expect(row.safety?.contentHash).toBe(contentFingerprint(ctx.session.doc, row.languages));
    // The next request loads the doc back from jsonb: same comic, other key order.
    const reloaded = testContext(newSession(jsonbReload(ctx.session.doc)), { assets });
    expect(legacyContentFingerprint(reloaded.session.doc, row.languages)).not.toBe(legacyContentFingerprint(ctx.session.doc, row.languages));
    expect((await getPublicationView(reloaded)).behind).toBe(false);
    reloaded.session.commit([{ op: 'balloon', pageId: 'pg_1', lineId: 'ln_1_2', patch: { x: 0.3 } }], { origin: 'user' });
    expect((await getPublicationView(reloaded)).behind).toBe(true);
  });

  it('a row published before canonical fingerprints (legacy hash) reads as current; the next publish stores the canonical one', async () => {
    const { getPublicationView } = await import('./index.js');
    setup(styledDoc());
    await publish(ctx, { visibility: 'unlisted' });
    const row = store.rows.get('proj-1')!;
    const legacy = legacyContentFingerprint(ctx.session.doc, row.languages);
    expect(legacy).not.toBe(contentFingerprint(ctx.session.doc, row.languages));
    row.safety = { ...row.safety!, contentHash: legacy };
    expect((await getPublicationView(ctx)).behind).toBe(false);
    // A real change is still seen against the legacy hash.
    ctx.session.commit([{ op: 'brief', patch: { title: 'A new title' } }], { origin: 'user' });
    expect((await getPublicationView(ctx)).behind).toBe(true);
    clock += 1000;
    await publish(ctx, { visibility: 'unlisted' });
    expect(store.rows.get('proj-1')!.safety?.contentHash).toBe(contentFingerprint(ctx.session.doc, row.languages));
  });
});

describe('Meet the cast at publish (fn-premiere): crops of drawn sheets, public only through the gate', () => {
  const sheetPng = async (w: number, h: number) =>
    `data:image/png;base64,${(await sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 120, b: 40 } } }).png().toBuffer()).toString('base64')}`;
  const castDoc = () => {
    const doc = richDoc();
    doc.book = { ...(doc.book || { titlePage: false, endPage: false, backCover: 'none', firstPageRight: true, uniformTrim: true }), castPage: true, premieredAt: 1_799_000_000_000 };
    // A studio turnaround (landscape) for the lead, a portrait sheet for the support member.
    doc.cast = doc.cast.map((c, i) => ({ ...c, sheet: ready(`sheet-${c.id}`, i === 0 ? { w: 1536, h: 1024 } : { w: 1024, h: 1536 }) }));
    return doc;
  };
  const seedSheets = async (doc: ComicDoc) => {
    for (const c of doc.cast) if (c.sheet.asset) assets.files.set(c.sheet.asset.path, await sheetPng(c.sheet.asset.w!, c.sheet.asset.h!));
  };

  it('cuts each figure into pub/ (3:4, named by the live sheet), and the snapshot carries only those crops', async () => {
    const doc = castDoc();
    setup(doc);
    await seedSheets(doc);
    await publish(ctx, { visibility: 'unlisted' });
    const row = store.rows.get('proj-1')!;
    const crops = assets.puts.filter((p) => p.contentType === 'image/webp');
    expect(crops).toHaveLength(2);
    expect(crops.every((p) => new RegExp(`^pub/${row.assetKey}/cast-[0-9a-f]{12}\\.webp$`).test(p.path))).toBe(true);
    const snap = row.snapshot!;
    for (const c of snap.cast) {
      expect(c.sheet.status).toBe('ready');
      expect(c.sheet.asset!.path).toMatch(new RegExp(`^pub/${row.assetKey}/cast-`));
      expect(c.sheet.asset!.w! / c.sheet.asset!.h!).toBeCloseTo(3 / 4, 1);
      expect(keys(c.sheet.asset!)).toEqual(['at', 'h', 'path', 'source', 'w']);
    }
    // The public reader shows the same page from the crops alone, each used whole.
    expect(castPageShown(snap)).toBe(true);
    expect(castPlateMembers(snap).map((m) => m.crop.w)).toEqual([1, 1]);
    expect(snapshotPaths(snap)).toEqual(expect.arrayContaining(crops.map((p) => p.path)));
    const json = JSON.stringify(snap);
    expect(json).not.toMatch(/u\/user-1|proj-1|PRIVATE-LOOK/);
    // The owner's premiere mark never reaches readers, and never makes the published version "behind".
    expect(snap.book).toMatchObject({ castPage: true });
    expect(snap.book).not.toHaveProperty('premieredAt');
    const replayed = { ...ctx.session.doc, book: { ...ctx.session.doc.book!, premieredAt: 1_799_999_999_999 } };
    expect(contentFingerprint(replayed, row.languages)).toBe(contentFingerprint(ctx.session.doc, row.languages));
  });

  it('never publishes an uploaded, handmade, over-rated or unchecked sheet; a crop that fails drops that member, not the publish', async () => {
    const doc = castDoc();
    const [lead, support] = doc.cast;
    const variants = [
      { ...support, sheet: ready(`sheet-${support.id}`, { source: 'upload' }) },
      { ...support, artSource: 'artwork' as const },
      { ...support, sheet: ready(`sheet-${support.id}`, { safety: { assessed: 'PG-13', at: 1, by: 'qc' } }) },
      { ...support, sheet: ready(`sheet-${support.id}`, { safety: undefined }) }
    ];
    for (const other of variants) {
      const plan = planSnapshot({ ...doc, cast: [lead, other] }, { assetKey: 'K'.repeat(22), pageIds: doc.pages.map((p) => p.id), includeCover: true, languages: ['en'] });
      expect(Object.keys(plan.castCrops || {})).toEqual([lead.id]);
    }
    expect(planSnapshot({ ...doc, book: { ...doc.book!, castPage: undefined } }, { assetKey: 'K'.repeat(22), pageIds: [], includeCover: false, languages: ['en'] }).castCrops).toBeUndefined();

    setup(doc);
    await seedSheets(doc);
    assets.missing.add(support.sheet.asset!.path);
    const view = await publish(ctx, { visibility: 'unlisted' });
    expect(view.status).toBe('live');
    const snap = store.rows.get('proj-1')!.snapshot!;
    expect(snap.cast.find((c) => c.id === lead.id)!.sheet.status).toBe('ready');
    expect(snap.cast.find((c) => c.id === support.id)!.sheet).toEqual({ status: 'none', history: [] });
  });

  it('a book without the page publishes exactly as before: no crops, no sheets', async () => {
    const doc = richDoc();
    setup(doc);
    await publish(ctx, { visibility: 'unlisted' });
    expect(assets.puts.map((p) => p.contentType)).toEqual(['image/jpeg']);
    for (const c of store.rows.get('proj-1')!.snapshot!.cast) expect(c.sheet).toEqual({ status: 'none', history: [] });
  });

  it('a republish reuses the crops it already published (no download, no re-cut); only a redrawn sheet is cut again', async () => {
    const doc = castDoc();
    const [lead, support] = doc.cast;
    setup(doc);
    await seedSheets(doc);
    await publish(ctx, { visibility: 'unlisted' });
    const first = store.rows.get('proj-1')!.snapshot!;
    const loaded: string[] = [];
    const load = assets.loadDataUrl.bind(assets);
    assets.loadDataUrl = async (p) => (loaded.push(p), load(p));
    assets.puts.length = 0;

    clock += 1000;
    ctx.session.commit([{ op: 'brief', patch: { title: 'A new title' } }], { origin: 'user' });
    await publish(ctx, { visibility: 'unlisted' });
    expect(loaded.filter((p) => p.includes('sheet-'))).toEqual([]);
    expect(assets.puts.filter((p) => p.contentType === 'image/webp')).toEqual([]);
    // The reused crops keep their published size and path.
    const again = store.rows.get('proj-1')!.snapshot!;
    expect(again.cast.map((c) => c.sheet.asset)).toEqual(first.cast.map((c) => c.sheet.asset));
    expect(again.cast.every((c) => c.sheet.status === 'ready')).toBe(true);

    // A redrawn lead sheet is a new crop: that one is downloaded and cut, the support member's is still reused.
    const v2 = ready(`sheet-${lead.id}-v2`, { w: 1536, h: 1024 });
    assets.files.set(v2.asset!.path, await sheetPng(1536, 1024));
    ctx.session.commit([{ op: 'character', id: lead.id, patch: { sheet: v2 } }], { origin: 'user' });
    clock += 1000;
    await publish(ctx, { visibility: 'unlisted' });
    expect(loaded.filter((p) => p.includes('sheet-'))).toEqual([v2.asset!.path]);
    expect(assets.puts.filter((p) => p.contentType === 'image/webp')).toHaveLength(1);
    const third = store.rows.get('proj-1')!.snapshot!;
    expect(third.cast.find((c) => c.id === support.id)!.sheet.asset!.path).toBe(first.cast.find((c) => c.id === support.id)!.sheet.asset!.path);
    expect(third.cast.find((c) => c.id === lead.id)!.sheet.asset!.path).not.toBe(first.cast.find((c) => c.id === lead.id)!.sheet.asset!.path);
  });

  it('a redrawn or newly drawn sheet is a change since publishing while the page is in the book, and only then', async () => {
    const { getPublicationView } = await import('./index.js');
    const doc = castDoc();
    const [lead, support] = doc.cast;
    const base = contentFingerprint(doc, ['en']);
    const redrawn = { ...doc, cast: [{ ...lead, sheet: ready(`sheet-${lead.id}-v2`, { w: 1536, h: 1024 }) }, support] };
    expect(contentFingerprint(redrawn, ['en'])).not.toBe(base);
    const firstSheet = { ...doc, cast: [lead, { ...support, sheet: { status: 'none' as const, history: [] } }] };
    expect(contentFingerprint(firstSheet, ['en'])).not.toBe(base);
    // Without the page, a sheet is not on any published page: the fingerprint is the one an old comic was published with.
    const off = (d: ComicDoc): ComicDoc => ({ ...d, book: { ...d.book!, castPage: undefined } });
    expect(contentFingerprint(off(redrawn), ['en'])).toBe(contentFingerprint(off(doc), ['en']));
    expect(contentFingerprint(off(doc), ['en'])).toBe(contentFingerprint({ ...off(doc), cast: doc.cast.map((c) => ({ ...c, sheet: { status: 'none' as const, history: [] } })) }, ['en']));

    // End to end: publish, redraw the lead's sheet, and the publication reads as behind.
    setup(doc);
    await seedSheets(doc);
    await publish(ctx, { visibility: 'unlisted' });
    expect((await getPublicationView(ctx)).behind).toBe(false);
    ctx.session.commit([{ op: 'character', id: lead.id, patch: { sheet: ready(`sheet-${lead.id}-v2`, { w: 1536, h: 1024 }) } }], { origin: 'user' });
    expect((await getPublicationView(ctx)).behind).toBe(true);
  });
});

describe('PUB-2: every change to an issue’s publication rebuilds its series page (the real publish functions)', () => {
  const SET = 'set-1';
  const SET_SLUG = 'Ser1esPage0000001';
  const SET_KEY = 'Ser1esKey00000000000001';
  let undoSeries: () => void = () => undefined;

  const seriesRow = (): PublicationRow => ({
    id: 'pub-set',
    projectId: SET,
    userId: USER,
    status: 'live',
    visibility: 'public',
    slug: SET_SLUG,
    assetKey: SET_KEY.slice(0, 22),
    languages: ['en'],
    allowDownload: true,
    allowEmbed: true,
    showCreator: false,
    snapshot: normalizeDoc({ ...createEmptyDoc('pub-set', 'Spice Run Saga', 1) }),
    card: { v: 1, title: 'Spice Run Saga', kindLabel: 'Series', pageCount: 0, og: {}, i18n: {} } as never,
    publishedRev: 1,
    safety: {},
    publishedAt: 1,
    updatedAt: 1
  });

  beforeEach(async () => {
    __resetSessionsForTests();
    const docs = createMemoryDocStore();
    const doc = { ...richDoc(), memberOf: [{ setId: SET, kind: 'series' as const, n: 1, title: 'Spice Run' }] };
    await docs.create({ projectId: SET, userId: USER, doc: normalizeDoc({ ...createEmptyDoc(SET, 'Spice Run', 1), set: { v: 1, kind: 'series', members: [{ projectId: 'proj-1', n: 1 }] } }) });
    await docs.create({ projectId: 'proj-1', userId: USER, doc });
    setup(doc);
    store.seedProject(SET, USER);
    store.rows.set(SET, seriesRow());
    restore();
    restore = configurePublication({ store, gate: gateFor() as never, now: () => clock, renderOg: fakeOg, publicUrl: (p) => `https://cdn.test/${p}`, assets: async () => assets });
    undoSeries = configureSeriesRefresh({ docs, assets });
  });
  afterEach(() => undoSeries());

  const listed = () => readPublicSeries(store.rows.get(SET)!.snapshot!.series)?.members ?? [];
  const covers = () => [...assets.files.keys()].filter((p) => p.startsWith(`pub/${SET_KEY.slice(0, 22)}/m/`));
  const issueLink = () => readPublicPointer(store.rows.get('proj-1')?.snapshot?.issueOf);

  it('publish, Update, a new link, unpublish and a takedown each change the list, its covers and the issue’s link', async () => {
    await publishWithOutcome(ctx, { visibility: 'public' });
    const first = store.rows.get('proj-1')!.slug;
    expect(listed().map((m) => m.slug)).toEqual([first]);
    expect(covers()).toHaveLength(1);
    expect(store.rows.get(SET)!.safety.rating).toBe('PG');
    expect(issueLink()).toMatchObject({ slug: SET_SLUG, title: 'Spice Run Saga', n: 1, count: 1 });

    // Update to a link only: a public series page lists public issues only, so the issue and its cover copy leave it.
    await updatePublication(ctx, { visibility: 'unlisted' });
    expect(listed()).toEqual([]);
    expect(covers()).toEqual([]);
    await updatePublication(ctx, { visibility: 'public' });
    expect(listed()).toHaveLength(1);

    await regenerateLink(ctx);
    const second = store.rows.get('proj-1')!.slug;
    expect(second).not.toBe(first);
    expect(listed().map((m) => m.slug)).toEqual([second]);

    await unpublish(ctx);
    expect(listed()).toEqual([]);
    expect(covers()).toEqual([]);

    await publishWithOutcome(ctx, { visibility: 'public' });
    expect(listed()).toHaveLength(1);
    expect(covers()).toHaveLength(1);
    store.forcePrivate('proj-1');
    await removePublicationObjects('proj-1');
    expect(listed()).toEqual([]);
    expect(covers()).toEqual([]);
  });
});

describe('PUB-5: Out on Friday (a scheduled release)', () => {
  const DAY = 86_400_000;
  let painted = 0;
  const fakeCard = async () => {
    painted += 1;
    return { jpeg: Buffer.from(`teaser-${painted}`), w: 1200 as const, h: 630 as const };
  };
  const scheduling = (on = true) => {
    restore();
    restore = configurePublication({ store, gate: gateFor() as never, now: () => clock, renderOg: fakeOg, renderCard: fakeCard, publicUrl: (p) => `https://cdn.test/${p}` });
    // The session setup() made (the context's view of it is narrower than the fake's).
    ctx = testContext(ctx.session as never, { assets, caps: { ...DEFAULT_CAPS, ...(on ? { releaseScheduling: true } : {}) } });
  };
  const row = () => store.rows.get('proj-1')!;
  const card = () => row().card as ShareCard;

  beforeEach(() => {
    painted = 0;
    scheduling(true);
  });

  it('checks the time asked for: five minutes to sixty days ahead, a real zone, and a patch that only names a zone changes nothing', () => {
    const now = clock;
    expect(parsePublishRequest({ visibility: 'public', releaseAt: now + 2 * DAY, releaseTz: 'Europe/London' }, now)).toMatchObject({ releaseAt: now + 2 * DAY, releaseTz: 'Europe/London' });
    expect(parsePublishRequest({ visibility: 'public', releaseAt: null }, now)).toMatchObject({ releaseAt: null });
    for (const bad of [now + 60_000, now + 61 * DAY, now - DAY, 'friday', Number.NaN]) expect(() => parsePublishRequest({ visibility: 'public', releaseAt: bad }, now), String(bad)).toThrow();
    expect(() => parsePublishRequest({ visibility: 'public', releaseTz: 'Mars/Olympus' }, now)).toThrow();
    expect(() => parseSettingsPatch({ releaseTz: 'Europe/London' }, now)).toThrow(/Nothing to change/);
    expect(() => parseSettingsPatch({ releaseAt: null }, now)).toThrow();
    expect(parseSettingsPatch({ releaseAt: now + DAY, releaseTz: 'Asia/Kolkata' }, now)).toEqual({ releaseAt: now + DAY, releaseTz: 'Asia/Kolkata' });
  });

  it('without the release column a time is refused before anything is published or counted (409)', async () => {
    scheduling(false);
    await expect(publish(ctx, { visibility: 'public', releaseAt: clock + DAY })).rejects.toMatchObject({ status: 409, userMessage: SCHEDULING_OFF });
    expect(store.rows.size).toBe(0);
    expect(assets.copies).toHaveLength(0);
    // "Now" still publishes as it always did, and never names the column.
    await publish(ctx, { visibility: 'public', releaseAt: null });
    expect(row().releaseAt).toBeUndefined();
    // Moving a release is refused the same way, and nothing on the row changes.
    const before = { ...row() };
    await expect(updatePublication(ctx, { releaseAt: clock + DAY })).rejects.toMatchObject({ status: 409, userMessage: SCHEDULING_OFF });
    expect(row()).toEqual(before);
  });

  it('schedules: the gate runs now, the row and card carry the time, the link previews a teaser, and every list waits', async () => {
    const at = clock + 2 * DAY;
    const view = await publish(ctx, { visibility: 'public', releaseAt: at, releaseTz: 'America/New_York' });
    expect(view).toMatchObject({ status: 'live', releaseAt: at, released: false });
    expect(row().releaseAt).toBe(at);
    expect(row().safety).toMatchObject({ rating: 'PG', releaseTz: 'America/New_York' });
    expect(card().releaseAt).toBe(at);
    expect(card().ogTeaser?.en?.path).toMatch(new RegExp(`^pub/${row().assetKey}/og-en-[0-9a-f]{12}\\.jpg$`));
    expect(card().ogTeaser!.en!.alt).toMatch(/^Coming soon: Spice Run\. Out .* (EST|GMT-5)$/);
    expect(assets.puts.map((p) => p.path)).toEqual([card().og.en.path, card().ogTeaser!.en!.path]);
    // The listing mirror: public, with the time, so Discover and the Library leave it out until then.
    expect(store.projects.get('proj-1')!.state).toMatchObject({ shareSlug: view.slug, releaseAt: at });
    // Readers: the slug answers a teaser (no pages) until the time, by project id nothing; then the comic.
    const early = store.rpcPayload(view.slug!, clock)!;
    expect(early).toMatchObject({ teaser: true, publication: { releaseAt: at, rating: 'PG' } });
    expect(early).not.toHaveProperty('doc');
    expect(await loadPublicByProjectId('proj-1')).toBeNull();
    expect(payloadOf(row(), (p) => p, clock)).toBeNull();
    expect(store.rpcPayload(view.slug!, at + 1)?.doc?.pages).toHaveLength(3);
    expect(payloadOf(row(), (p) => p, at + 1)?.publication.slug).toBe(view.slug);
    expect(painted).toBe(1);
  });

  it('an Update keeps the schedule, Change moves it (a new teaser, the old one removed), and Release now clears it', async () => {
    const at = clock + 2 * DAY;
    await publish(ctx, { visibility: 'public', releaseAt: at, releaseTz: 'Europe/London' });
    const first = card().ogTeaser!.en!.path;
    clock += 1000;
    await publish(ctx, { visibility: 'public' });
    expect(row().releaseAt).toBe(at);
    expect(card().releaseAt).toBe(at);
    expect(card().ogTeaser!.en!.path).toBe(first);
    expect(painted).toBe(1); // the unchanged teaser is reused, never painted again

    const later = at + DAY;
    const moved = await updatePublication(ctx, { releaseAt: later });
    expect(moved.releaseAt).toBe(later);
    expect(row().releaseAt).toBe(later);
    expect(card().ogTeaser!.en!.path).not.toBe(first);
    expect(assets.removed).toContain(first);
    expect(store.projects.get('proj-1')!.state.releaseAt).toBe(later);

    const now = await publish(ctx, { visibility: 'public', releaseAt: null });
    expect(now.releaseAt).toBeUndefined();
    expect(row().releaseAt).toBeNull();
    expect(card()).not.toHaveProperty('releaseAt');
    expect(card()).not.toHaveProperty('ogTeaser');
    expect(store.projects.get('proj-1')!.state).not.toHaveProperty('releaseAt');
    expect(store.rpcPayload(row().slug!, clock)?.doc).toBeTruthy();
  });

  it('once it is out its time can no longer move, an Update clears the column, and unpublishing takes a schedule with it', async () => {
    const at = clock + DAY;
    await publish(ctx, { visibility: 'unlisted', releaseAt: at });
    clock = at + 1;
    const view = await updatePublication(ctx, { visibility: 'unlisted', allowDownload: false });
    expect(view.released).toBe(true);
    await expect(updatePublication(ctx, { releaseAt: clock + DAY })).rejects.toMatchObject({ status: 409, userMessage: ALREADY_OUT });
    clock += 1000;
    await publish(ctx, { visibility: 'unlisted' });
    expect(row().releaseAt).toBeNull();
    expect(card()).not.toHaveProperty('releaseAt');

    // A comic readers already have never turns back into a Coming soon page: a time on an Update is refused, unchanged.
    const before = { ...row() };
    await expect(publish(ctx, { visibility: 'unlisted', releaseAt: clock + DAY })).rejects.toMatchObject({ status: 409, userMessage: ALREADY_OUT });
    expect(row()).toEqual(before);
    expect(store.rpcPayload(row().slug!, clock)?.doc).toBeTruthy();

    // Taken down and published again it is a new link, which may be scheduled; unpublishing takes the schedule with it.
    await unpublish(ctx);
    await publish(ctx, { visibility: 'unlisted', releaseAt: clock + DAY });
    expect(row().releaseAt).toBe(clock + DAY);
    await unpublish(ctx);
    expect(row()).toMatchObject({ status: 'unpublished', releaseAt: null });
  });

  it('a new link keeps the schedule and its teaser under the new key', async () => {
    const at = clock + DAY;
    await publish(ctx, { visibility: 'public', releaseAt: at });
    const oldKey = row().assetKey!;
    await regenerateLink(ctx);
    expect(row().assetKey).not.toBe(oldKey);
    expect(card().releaseAt).toBe(at);
    expect(card().ogTeaser!.en!.path.startsWith(`pub/${row().assetKey}/`)).toBe(true);
    expect(assets.copies.some((c) => c.dst === card().ogTeaser!.en!.path)).toBe(true);
    expect(store.rpcPayload(row().slug!, clock)).toMatchObject({ teaser: true });
    expect(store.projects.get('proj-1')!.state.releaseAt).toBe(at);
  });
});

describe('Readers hear the cast (TR-1): the cast’s recordings in shared and public readers', () => {
  const CAST_CAPS = { ...DEFAULT_CAPS, tableRead: true };
  /** richDoc with every line of its script recorded by the cast (current), one stale take, and the switch as given. */
  const recorded = (on: boolean): ComicDoc => {
    const doc = richDoc();
    const status = tableReadStatus(doc);
    const clips = Object.fromEntries(status.script.map((l) => [l.key, { hash: status.hashes[l.key], path: `u/${USER}/p/proj-1/audio/${l.key}.wav`, ms: 900, at: 1 }]));
    // A take recorded before the words changed: never published (readers would hear the old words).
    clips.ln_1_2 = { ...clips.ln_1_2, hash: 'deadbeef' };
    doc.tableRead = { cast: {}, editions: { en: { clips } } };
    if (on) doc.reader = { ...(doc.reader ?? { turn: 'paper', guidedOverview: true, paperTexture: true, ambient: true }), castAudio: true };
    return doc;
  };
  const setupWith = (doc: ComicDoc, caps = CAST_CAPS) => {
    setup(doc);
    ctx = testContext(newSession(doc), { assets, caps });
  };
  const audioCopies = () => assets.copies.filter((c) => c.dst.endsWith('.wav'));

  it('off (the default): a publish copies no recording and the snapshot carries none', async () => {
    setupWith(recorded(false));
    await publish(ctx, { visibility: 'public' });
    expect(audioCopies()).toEqual([]);
    expect(store.rows.get('proj-1')!.snapshot!.castAudio).toBeUndefined();
  });

  it('on: the current recordings of the published lines go out as pub/<key>/ copies, path and length only; a withheld page’s never do', async () => {
    setupWith(recorded(true));
    await publish(ctx, { visibility: 'public', excludePageIds: ['pg_3'] });
    const row = store.rows.get('proj-1')!;
    const audio = row.snapshot!.castAudio!.editions.en;
    expect(Object.keys(audio).length).toBeGreaterThan(0);
    // The stale take and every line of the withheld page stay private.
    expect(audio.ln_1_2).toBeUndefined();
    expect(Object.keys(audio).some((k) => k.startsWith('ln_3_'))).toBe(false);
    for (const clip of Object.values(audio)) {
      expect(keys(clip)).toEqual(['ms', 'path']);
      expect(clip.path).toMatch(new RegExp(`^pub/${row.assetKey}/audio-[0-9a-f]{12}\\.wav$`));
    }
    expect(JSON.stringify(row.snapshot!.castAudio)).not.toMatch(/u\/user-1|proj-1|hash|deadbeef/);
    expect(audioCopies().map((c) => c.src).every((p) => p.startsWith(`u/${USER}/p/proj-1/audio/`))).toBe(true);
    expect(audioCopies()).toHaveLength(Object.keys(audio).length);
    // The publication's object list holds them (the cleanup of an update and of an unpublish reaches them).
    expect(snapshotPaths(row.snapshot!)).toEqual(expect.arrayContaining(Object.values(audio).map((c) => c.path)));
    // An update copies nothing again.
    const before = audioCopies().length;
    await publish(ctx, { visibility: 'public', excludePageIds: ['pg_3'] });
    expect(audioCopies()).toHaveLength(before);
  });

  it('the cast Table read switched off (the kill switch) publishes no recording, whatever the comic says', async () => {
    setupWith(recorded(true), { ...DEFAULT_CAPS, tableRead: false });
    await publish(ctx, { visibility: 'public' });
    expect(audioCopies()).toEqual([]);
    expect(store.rows.get('proj-1')!.snapshot!.castAudio).toBeUndefined();
  });

  it('a recording that cannot be copied is left out; the comic still publishes (that line keeps the reader’s device voice)', async () => {
    const doc = recorded(true);
    setupWith(doc);
    assets.missing.add(`u/${USER}/p/proj-1/audio/ln_2_2.wav`);
    await publish(ctx, { visibility: 'unlisted' });
    const audio = store.rows.get('proj-1')!.snapshot!.castAudio!.editions.en;
    expect(audio.ln_2_2).toBeUndefined();
    expect(Object.keys(audio).length).toBeGreaterThan(0);
  });

  it('while it is on, a line recorded again is a change since publishing; while it is off, recordings never are', () => {
    const off = recorded(false);
    const retake = (d: ComicDoc): ComicDoc => {
      const clips = { ...d.tableRead!.editions.en.clips };
      clips.ln_2_2 = { ...clips.ln_2_2, path: `u/${USER}/p/proj-1/audio/ln_2_2-b.wav`, at: 2 };
      return { ...d, tableRead: { cast: {}, editions: { en: { clips } } } };
    };
    expect(contentFingerprint(retake(off), ['en'])).toBe(contentFingerprint(off, ['en']));
    // A comic that never had recordings keeps the fingerprint it was published with.
    expect(contentFingerprint({ ...off, tableRead: undefined }, ['en'])).toBe(contentFingerprint(off, ['en']));
    const on = recorded(true);
    expect(contentFingerprint(retake(on), ['en'])).not.toBe(contentFingerprint(on, ['en']));
  });
});
