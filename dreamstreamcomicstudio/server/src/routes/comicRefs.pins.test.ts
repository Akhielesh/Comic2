// @vitest-environment node
//
// VIS-3 (Point and say): a pin's doodle through POST /projects/:id/refs?to=page:<id>&pin=<pinId>. Only with
// COMIC_DRAW_GUIDES (caps.drawGuides); only for a pin on that page; the content screen applies (a refused doodle stores
// nothing and says why); one commit adds the guide and points the pin at it, replacing the pin's earlier doodle and any
// doodle no pin points at; at most two a panel. Synthetic doc and images only.
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicDoc, GuideRef, PagePin } from '../../../shared/comic/doc.js';
import { KEYS, fakeAssetStore, fakeBilling, fakeDocStore, fakeImages, plannedDoc, scriptedLlm, type FakeAssetStore, type FakeDocStore } from '../comic/orchestrator.fakes.js';
import { __resetSessionsForTests, getStudioSession } from '../comic/session.js';
import { pinsLandedOps } from '../../../shared/comic/direct/pins.js';
import { __resetRefUploadsForTests, createComicRefsRouter } from './comicRefs.js';

type Deps = NonNullable<Parameters<typeof createComicRefsRouter>[0]>;

let png: Buffer;
beforeAll(async () => {
  png = await sharp({ create: { width: 512, height: 512, channels: 3, background: { r: 255, g: 255, b: 255 } } }).png().toBuffer();
});

interface Harness {
  base: string;
  store: FakeDocStore;
  assets: FakeAssetStore;
  doc(): ComicDoc;
  close(): Promise<void>;
}
const servers: Harness[] = [];

const pin = (id: string, panelId: string, extra: Partial<PagePin> = {}): PagePin => ({ id, x: 0.3, y: 0.3, text: 'add a kite', panelId, at: 1, ...extra });
const guide = (path: string, panelId: string): GuideRef => ({ path, source: 'upload', at: 1, panelId, guide: 'object', safety: { assessed: 'G', at: 1 } });

const pinnedDoc = (pins: PagePin[], guides?: GuideRef[]): ComicDoc => {
  const doc = plannedDoc();
  const page = doc.pages[0];
  doc.pages[0] = { ...page, pins, ...(guides ? { guides } : {}) };
  return doc;
};

async function harness(doc: ComicDoc, opts: { drawGuides?: boolean; screen?: Deps['screen'] } = {}): Promise<Harness> {
  const store = fakeDocStore();
  store.docs.set(doc.id, { userId: 'user-1', doc });
  const assets = fakeAssetStore();
  const app = express();
  app.use((req, _res, next) => {
    (req as unknown as { user: { id: string } }).user = { id: 'user-1' };
    next();
  });
  app.use(
    '/api/comic',
    createComicRefsRouter({
      store,
      screen: (opts.screen ?? (async () => ({ decision: 'allow' as const, verdict: { assessed: 'G' as const, by: 'upload' as const, at: 1 } }))) as Deps['screen'],
      capsFor: async () => ({ drawGuides: opts.drawGuides !== false }),
      contextDeps: () => ({ assets, keys: KEYS, llm: scriptedLlm(), images: fakeImages().generate, billing: fakeBilling() })
    })
  );
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const h: Harness = {
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    store,
    assets,
    doc: () => store.docs.get(doc.id)!.doc,
    close: () => new Promise<void>((resolve) => server.close(() => resolve()))
  };
  servers.push(h);
  return h;
}

const upload = (h: Harness, query: string) =>
  fetch(`${h.base}/api/comic/projects/proj-1/refs?${query}`, { method: 'POST', headers: { 'content-type': 'image/png' }, body: png });

const refFiles = (h: Harness) => [...h.assets.files.keys()].filter((p) => p.includes('/ref/'));

beforeEach(() => {
  __resetSessionsForTests();
  __resetRefUploadsForTests();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(async () => {
  while (servers.length) await servers.pop()!.close();
  __resetSessionsForTests();
  vi.restoreAllMocks();
});

describe('a pin’s doodle (to=page:<id>&pin=<pinId>)', () => {
  it('201: stores it privately, as a guide for the pin’s panel, and points the pin at it in the same commit', async () => {
    const doc = pinnedDoc([pin('pin_a', doc0PanelId())]);
    const h = await harness(doc);
    const res = await upload(h, `to=page:${doc.pages[0].id}&pin=pin_a&name=doodle.png`);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.ref.path).toMatch(/^u\/user-1\/p\/proj-1\/ref\//);
    expect(body.ref).toMatchObject({ guide: 'object', panelId: doc0PanelId(), source: 'upload' });
    const page = h.doc().pages[0];
    expect(page.guides?.map((g) => g.path)).toEqual([body.ref.path]);
    expect(page.pins?.[0].guide).toBe(body.ref.path);
    expect(body.ops.map((op: { op: string }) => op.op)).toEqual(['ref_add', 'page']);
  });

  it('a new doodle for the same pin replaces its earlier one, and a doodle no pin points at is tidied away', async () => {
    const panel = doc0PanelId();
    const doc = pinnedDoc([pin('pin_a', panel, { guide: 'u/user-1/p/proj-1/ref/old.webp' })], [guide('u/user-1/p/proj-1/ref/old.webp', panel), guide('u/user-1/p/proj-1/ref/orphan.webp', panel)]);
    const h = await harness(doc);
    const res = await upload(h, `to=page:${doc.pages[0].id}&pin=pin_a`);
    expect(res.status).toBe(201);
    const body = await res.json();
    const page = h.doc().pages[0];
    expect(page.guides?.map((g) => g.path)).toEqual([body.ref.path]);
    expect(body.ops.map((op: { op: string }) => op.op)).toEqual(['ref_remove', 'ref_remove', 'ref_add', 'page']);
  });

  it('403 without COMIC_DRAW_GUIDES: nothing stored, and the words say to type instead', async () => {
    const doc = pinnedDoc([pin('pin_a', doc0PanelId())]);
    const h = await harness(doc, { drawGuides: false });
    const res = await upload(h, `to=page:${doc.pages[0].id}&pin=pin_a`);
    expect(res.status).toBe(403);
    expect((await res.json()).error.message).toMatch(/Say what to change instead/);
    expect(refFiles(h)).toEqual([]);
  });

  it('409 for a pin that is not on the page', async () => {
    const doc = pinnedDoc([pin('pin_a', doc0PanelId())]);
    const h = await harness(doc);
    const res = await upload(h, `to=page:${doc.pages[0].id}&pin=pin_zz`);
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toMatch(/no longer on the page/);
    expect(refFiles(h)).toEqual([]);
  });

  it('409 once a panel holds two doodles of other pins', async () => {
    const panel = doc0PanelId();
    const doc = pinnedDoc(
      [pin('pin_a', panel, { guide: 'u/user-1/p/proj-1/ref/a.webp' }), pin('pin_b', panel, { guide: 'u/user-1/p/proj-1/ref/b.webp' }), pin('pin_c', panel)],
      [guide('u/user-1/p/proj-1/ref/a.webp', panel), guide('u/user-1/p/proj-1/ref/b.webp', panel)]
    );
    const h = await harness(doc);
    const res = await upload(h, `to=page:${doc.pages[0].id}&pin=pin_c`);
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toMatch(/A panel holds 2 drawings/);
  });

  it('409 when pose drawings hold the panel’s two slots: the words say to remove a pose drawing, not a pin', async () => {
    const doc = plannedDoc();
    const page = doc.pages[0];
    const panel = page.panels[0];
    const [a, b] = ['u/user-1/p/proj-1/ref/pose-a.webp', 'u/user-1/p/proj-1/ref/pose-b.webp'];
    const castA = panel.castIds[0];
    const poses: GuideRef[] = [
      { path: a, source: 'upload', at: 1, panelId: panel.id, castId: castA, guide: 'pose', photo: false, safety: { assessed: 'G', at: 1 } },
      { path: b, source: 'upload', at: 1, panelId: panel.id, castId: 'c_arjun', guide: 'pose', photo: false, safety: { assessed: 'G', at: 1 } }
    ];
    // Both pose drawings are pointed at (never orphans), so neither is tidied away for the doodle.
    doc.pages[0] = { ...page, pins: [pin('pin_a', panel.id)], guides: poses, panels: [{ ...panel, direction: { cast: { [castA]: { poseGuide: { v: 1, guide: a } }, c_arjun: { poseGuide: { v: 1, guide: b } } } } }, ...page.panels.slice(1)] };
    const h = await harness(doc);
    const res = await upload(h, `to=page:${doc.pages[0].id}&pin=pin_a`);
    expect(res.status).toBe(409);
    expect((await res.json()).error.message).toBe('A panel holds 2 drawings: remove a pin’s drawing or a pose drawing in it first.');
    expect(refFiles(h)).toEqual([]);
  });

  it('a fix that lands while the doodle is stored is never undone: its pin stays gone (409, nothing kept) and other pins stay as they are', async () => {
    const panel = doc0PanelId();
    const doc = pinnedDoc([pin('pin_a', panel), pin('pin_b', panel, { text: 'add a dog' })]);
    const h = await harness(doc);
    const save = h.assets.saveRef.bind(h.assets);
    // The landing of a fix that drew `drawn` commits while the picture is being stored.
    const landDuringSave = (drawn: string) => {
      h.assets.saveRef = async (args) => {
        const session = await getStudioSession('proj-1', 'user-1', h.store);
        session.commit(pinsLandedOps(session.doc.pages[0], [drawn]), { origin: 'job', label: 'Fix 1 spot' });
        return save(args);
      };
    };
    landDuringSave('pin_a');
    const gone = await upload(h, `to=page:${doc.pages[0].id}&pin=pin_a`);
    expect(gone.status).toBe(409);
    expect(refFiles(h)).toEqual([]);
    const session = await getStudioSession('proj-1', 'user-1', h.store);
    expect(session.doc.pages[0].pins?.map((p) => p.id)).toEqual(['pin_b']);
    // A doodle for pin_b while pin_c's fix lands: the commit is built from the page as it is then (pin_c stays gone).
    session.commit([{ op: 'page', id: doc.pages[0].id, patch: { pins: [pin('pin_b', panel, { text: 'add a dog' }), pin('pin_c', panel, { text: 'add a cat' })] } }], { origin: 'user', label: 'Pins' });
    landDuringSave('pin_c');
    const kept = await upload(h, `to=page:${doc.pages[0].id}&pin=pin_b`);
    expect(kept.status).toBe(201);
    const body = await kept.json();
    expect(session.doc.pages[0].pins).toEqual([expect.objectContaining({ id: 'pin_b', guide: body.ref.path })]);
  });

  it('422 when the content screen refuses it: nothing is stored and the pin is unchanged', async () => {
    const doc = pinnedDoc([pin('pin_a', doc0PanelId())]);
    const h = await harness(doc, { screen: (async () => ({ decision: 'block' as const })) as Deps['screen'] });
    const res = await upload(h, `to=page:${doc.pages[0].id}&pin=pin_a`);
    expect(res.status).toBe(422);
    expect(refFiles(h)).toEqual([]);
    expect(h.doc().pages[0].pins?.[0].guide).toBeUndefined();
  });
});

function doc0PanelId(): string {
  return plannedDoc().pages[0].panels[0].id;
}
