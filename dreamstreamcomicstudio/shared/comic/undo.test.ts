import { describe, expect, it } from 'vitest';
import { makeSampleDoc } from '../../components/comicstudio/board/__fixtures__/sampleDoc';
import { createEmptyDoc, normalizeDoc, trashOf, type ComicDoc, type RefOwner } from './doc';
import { applyOp, applyOps, CLIENT_PATCHABLE_OPS, type DocOp } from './ops';
import { describeOps, inverseOps, isUndoable } from './undo';
import { refsOf } from './refs';
import { defaultRecipe, recipeHashOf, type RecipePatch } from './handmade/recipe';
import { HANDMADE_ROLES, LINE_KINDS, ROTATIONS, type Quad } from './handmade/types';
import { synthRead, SYNTH_MODEL } from './handmade/__fixtures__/synthBook';
import { readKeyOf } from './handmade/reading';
import { ORIGINAL_STYLE_KITS, originalLookOf } from './originalStyles';
import { COMPOSITIONS, drawableFor } from './composition/catalog';
import { isLoosePage, type FlowPage } from './pagesFlow';

// ── Fixtures ─────────────────────────────────────────────────────────────────

const sampleV5 = (): ComicDoc =>
  applyOps(normalizeDoc(makeSampleDoc()), [
    { op: 'edition', lang: 'hi', patch: {} },
    { op: 'translation', lang: 'hi', lineId: 'pg_1_l2', patch: { text: 'बस एक और…', status: 'reviewed', sourceHash: 'x', at: 5, gloss: 'Just one more' } },
    { op: 'edition_balloon', lang: 'hi', lineId: 'pg_1_l2', patch: { x: 0.1, fontScale: 0.9 } },
    { op: 'edition_text', lang: 'hi', field: 'cover.title', value: { text: 'केसर चोर', status: 'edited', sourceHash: 't', at: 3 } },
    { op: 'glossary_term', id: 'g_maya', patch: { term: 'Maya', kind: 'character', refId: 'ch_maya', forms: { hi: 'माया' } } },
    { op: 'ref_add', owner: { kind: 'inbox' }, ref: { path: 'inbox1.jpg', source: 'upload', at: 3 } },
    { op: 'ref_add', owner: { kind: 'inbox' }, ref: { path: 'inbox2.jpg', source: 'upload', at: 4, label: 'face' } },
    { op: 'line_style', pageId: 'pg_1', lineIds: ['pg_1_l3'], patch: { shape: 'jagged' } },
    { op: 'letter_style', patch: { presetId: 'storybook', base: { fill: '#fafafa' } } }
  ], 1);

const ownerV4 = (): ComicDoc => {
  const doc = normalizeDoc({
    ...createEmptyDoc('lake', 'Playtime at the Lake', 5),
    letterStyle: undefined,
    brief: { title: 'Playtime at the Lake', audience: 'kids 2–6', notes: [] },
    format: { kind: 'storybook', pageCount: 1, pageAspect: '4:5', panelsPerPage: 4, readingDirection: 'ltr', lettering: 'overlay', colorMode: 'color', language: 'en' },
    cast: [{ id: 'c_baby', name: 'The Baby', tier: 'lead', look: { summary: 'Toddler in a yellow romper' }, refs: [], sheet: { status: 'ready', history: [], asset: { path: 'baby.webp', source: 'generated', at: 1 } } }],
    pages: [
      {
        id: 'pg_1', n: 1, summary: 'Lake', layout: '', balloons: [{ lineId: 'l1', x: 0, y: 0, w: 0.3 }],
        render: { status: 'ready', history: [{ path: 'p1_old.webp', source: 'generated', at: 1 }], asset: { path: 'p1.webp', source: 'generated', at: 2 } },
        panels: [1, 2, 3, 4].map((n) => ({
          id: `pn${n}`, n, size: 'medium' as const, shot: 'medium' as const, action: `Beat ${n}`, castIds: ['c_baby'],
          lines: [{ id: `l${n}`, kind: 'speech' as const, speakerId: 'c_baby', text: `Line ${n}` }]
        }))
      }
    ]
  });
  return doc;
};

// ── Wire-equality comparator (R4: null ≡ unset; trash/glossary order is presentation-only) ──

const canonical = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (val === null || val === undefined) continue;
      out[k] = canonical(val);
    }
    return out;
  }
  return v;
};
const comparable = (doc: ComicDoc) => {
  const c = canonical({ ...doc, updatedAt: 0 }) as ComicDoc;
  if (c.trash) c.trash = [...c.trash].sort((a, b) => a.page.id.localeCompare(b.page.id));
  if (c.i18n) c.i18n = { ...c.i18n, glossary: [...c.i18n.glossary].sort((a, b) => a.id.localeCompare(b.id)) };
  return c;
};

// ── Random op generator (seeded) ─────────────────────────────────────────────

const mulberry32 = (seed: number) => {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const LANGS = ['hi', 'te', 'es', 'ja'];

function randomOp(doc: ComicDoc, r: () => number, step: number): DocOp {
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(r() * list.length)];
  const chance = (p: number) => r() < p;
  const uid = (p: string) => `${p}_${step}_${Math.floor(r() * 1e6)}`;
  const pages = doc.pages;
  const page = pages.length ? pick(pages) : undefined;
  const panel = page?.panels.length ? pick(page.panels) : undefined;
  const line = panel?.lines.length ? pick(panel.lines) : undefined;
  const allLines = pages.flatMap((p) => p.panels.flatMap((pn) => pn.lines));
  const anyLine = allLines.length ? pick(allLines) : undefined;
  const char = doc.cast.length ? pick(doc.cast) : undefined;
  const owners: RefOwner[] = [{ kind: 'style' }, { kind: 'inbox' }, ...doc.cast.map((c) => ({ kind: 'character' as const, id: c.id })), ...doc.places.map((p) => ({ kind: 'place' as const, id: p.id }))];
  const owner = pick(owners);
  const ownerRefs = refsOf(doc, owner) || [];
  const ref = ownerRefs.length ? pick(ownerRefs) : undefined;
  const editions = Object.keys(doc.i18n?.editions || {});
  const lang = chance(0.7) && editions.length ? pick(editions) : pick(LANGS);
  const historyPaths = pages.flatMap((p) => p.render.history.map((v) => v.path));
  const kinds = [
    'brief', 'note_add', 'format', 'settings', 'source', 'style', 'cover', 'plan_status', 'character', 'character_remove', 'place',
    'place_remove', 'page', 'panel', 'line', 'line_del', 'line_move', 'line_style', 'letter_style', 'balloon', 'balloons', 'pages_reorder',
    'page_insert', 'page_duplicate', 'page_delete', 'page_restore', 'pages_flow', 'book', 'reader', 'version_star', 'ref_add', 'ref_patch',
    'ref_move', 'ref_remove', 'ref_transfer', 'edition', 'translation', 'edition_text', 'edition_balloon', 'glossary_term',
    // --- Ship 2 (K2b): the ten panels/consistency ops, client-patchable since PRO_PAGE_OPS_PATCHABLE (shapes from
    //     comic.contract.test.ts k2Op) ---
    'k2_frames', 'k2_mode', 'k2_style', 'k2_cuts', 'k2_order', 'k2_add', 'k2_remove', 'k2_layer', 'k2_continuity', 'k2_scene',
    'k2_consistency', 'k2_finding',
    // --- Handmade Books (NB-1): story order, a photo's role, its cleanup recipe (corners, turn, half, mode) ---
    'handmade_order', 'handmade_role', 'handmade_recipe',
    // --- Handmade Books (NB-2): fix or check a read line, the book's word choices, a suspected missing page ---
    'handmade_line', 'handmade_choices', 'handmade_gap',
    // --- Handmade Books (NB-3): who a cover figure is and its box, a figure boxed on another page ---
    'handmade_figure', 'handmade_pick',
    // --- Handmade Books (NB-5): hide the artist's name on shared copies, the box over it ---
    'handmade_share',
    // --- Your drawings lead (STY-1): the drawings lead the look, a drawing starred, hidden or only an inspiration ---
    'style_lead', 'style_sample',
    // --- What I learned (STY-2): a trait corrected or struck, the Look's steps, its name and "Looks right" ---
    'style_trait', 'style_tune', 'style_look',
    // --- Studio Originals as looks (STY-5): which source a trait follows, "Mix them" ---
    'style_mix',
    // --- Composed pages (LAY-1): a page's composition, sentence and sizes together ---
    'page_composition',
    // --- Page designs (LAY-4): the book's paper, margins, words outside the art, type and furniture ---
    'page_design',
    // --- Releases (PUB-1): the link card's design ---
    'release',
    // --- Collections (PUB-3): a collection's design (a no-op on these comics: none is a collection) ---
    'collection',
    // --- Print & keep and the Extras edition (PUB-4): what the published book carries, the last print choices ---
    'release_extras', 'release_print'
  ] as const;
  const photos = doc.handmade?.photos || [];
  const photoId = photos.length ? pick(photos).id : 'ghost';
  const pageQuad = (): Quad => {
    const a = Math.round((0.02 + r() * 0.15) * 1000) / 1000;
    const b = Math.round((0.02 + r() * 0.15) * 1000) / 1000;
    return [[a, b], [1 - b, a], [1 - a, 1 - b], [b, 1 - a]];
  };
  const k2Box = () => {
    const w = 0.1 + r() * 0.5;
    const h = 0.1 + r() * 0.4;
    return { x: Math.round(r() * (1 - w) * 1000) / 1000, y: Math.round(r() * (1 - h) * 1000) / 1000, w: Math.round(w * 1000) / 1000, h: Math.round(h * 1000) / 1000 };
  };
  switch (pick(kinds)) {
    case 'brief':
      return { op: 'brief', patch: chance(0.5) ? { logline: `L${step}` } : { title: `T${step}`, tone: chance(0.5) ? 'warm' : undefined } };
    case 'note_add':
      return { op: 'note_add', text: `note ${step % 3}` };
    case 'format':
      return {
        op: 'format',
        patch: chance(0.5)
          ? { pageAspect: pick(['2:3', '4:5', '1:1'] as const) }
          : chance(0.6)
            ? { lettering: pick(['overlay', 'in_art'] as const) }
            : { layoutFamily: pick(['cinematic', 'manga', 'picturebook'] as const), layoutVariety: pick(['steady', 'varied', 'bold'] as const) }
      };
    case 'settings':
      return { op: 'settings', patch: chance(0.5) ? { rating: pick(['G', 'PG', 'PG-13'] as const) } : { bigSpendUsd: Math.round(r() * 100) / 100 } };
    case 'source':
      return { op: 'source', patch: { script: `S${step}` } };
    case 'style':
      return { op: 'style', patch: { name: `Style ${step}`, ...(chance(0.5) ? { spec: `spec ${step}` } : {}) } };
    case 'cover':
      return {
        op: 'cover',
        patch: chance(0.4)
          ? { title: `C${step}` }
          : chance(0.5)
            ? { lettering: 'overlay', tagline: `tag ${step}` }
            : { kicker: `K${step}`, badge: { kind: 'text', text: `No. ${step % 9}` }, titleStyle: { preset: pick(['poster', 'minimal'] as const) } }
      };
    case 'release':
      return chance(0.25)
        ? { op: 'release', card: null }
        : { op: 'release', card: { template: pick(['poster', 'panel', 'quote', 'peek'] as const), line: `L${step}`, tone: pick(['paper', 'ink'] as const) } };
    case 'collection':
      return { op: 'collection', patch: chance(0.5) ? { masthead: `M${step}`, wrapper: pick(['zine', 'treasury'] as const) } : { masthead: null, family: chance(0.5) } };
    case 'release_extras':
      return chance(0.25)
        ? { op: 'release_extras', extras: null }
        : { op: 'release_extras', extras: { on: chance(0.7), ...(chance(0.5) ? { notes: true } : {}), ...(chance(0.4) ? { sketches: [`art/sheet-${step % 3}.png`] } : {}) } };
    case 'release_print':
      return chance(0.25)
        ? { op: 'release_print', print: null }
        : { op: 'release_print', print: { trim: pick(['comic', 'digest', 'a5', 'square'] as const), ...(chance(0.5) ? { marks: true } : {}), ...(chance(0.5) ? { paper: pick(['a4', 'letter'] as const) } : {}) } };
    case 'plan_status':
      return { op: 'plan_status', status: pick(['none', 'draft', 'approved'] as const) };
    case 'character':
      return chance(0.4) || !char
        ? { op: 'character', id: uid('ch'), patch: { name: `New ${step}`, kind: 'animal', count: 3, look: { summary: 'ducklings' } } }
        : { op: 'character', id: char.id, patch: { name: `Renamed ${step}`, look: { hair: `hair ${step}` } as never, ...(chance(0.3) ? { voice: 'squeaky' } : {}) } };
    case 'character_remove':
      return { op: 'character_remove', id: char?.id || 'ghost' };
    case 'place':
      return chance(0.5) || !doc.places.length
        ? { op: 'place', id: uid('pl'), patch: { name: `Lake ${step}`, look: 'reeds' } }
        : { op: 'place', id: doc.places[0].id, patch: { look: `look ${step}` } };
    case 'place_remove':
      return { op: 'place_remove', id: doc.places.length ? pick(doc.places).id : 'ghost' };
    case 'page':
      return { op: 'page', id: page?.id || 'ghost', patch: chance(0.5) ? { summary: `sum ${step}` } : { chapterTitle: `Ch ${step}` } };
    case 'panel':
      return { op: 'panel', pageId: page?.id || 'ghost', id: panel?.id || 'ghost', patch: chance(0.5) ? { action: `act ${step}` } : { castIds: char ? [char.id] : [] } };
    case 'line':
      if (!line || chance(0.4)) {
        return { op: 'line', pageId: page?.id || 'ghost', panelId: panel?.id || 'ghost', id: uid('ln'), patch: { kind: 'caption', text: `new ${step}`, ...(chance(0.5) ? { style: { italic: true } } : {}) }, index: Math.floor(r() * 3) };
      }
      return { op: 'line', pageId: page!.id, panelId: panel!.id, id: line.id, patch: chance(0.5) ? { text: `edit ${step}` } : { style: { fill: '#ffeeaa' }, kind: 'shout' } };
    case 'line_del':
      return { op: 'line', pageId: page?.id || 'ghost', panelId: panel?.id || 'ghost', id: line?.id || 'ghost', patch: null };
    case 'line_move': {
      const to = page?.panels.length ? pick(page.panels) : undefined;
      return { op: 'line_move', pageId: page?.id || 'ghost', id: line?.id || 'ghost', toPanelId: to?.id || 'ghost', ...(chance(0.7) ? { index: Math.floor(r() * 4) } : {}) };
    }
    case 'line_style': {
      const ids = page ? page.panels.flatMap((p) => p.lines.map((l) => l.id)).filter(() => chance(0.5)) : [];
      const mode = pick(['merge', 'replace', undefined] as const);
      return { op: 'line_style', pageId: page?.id || 'ghost', lineIds: ids, patch: chance(0.2) ? null : { shape: pick(['oval', 'cloud', 'rect'] as const), sizeScale: 1.2 }, ...(mode ? { mode } : {}) };
    }
    case 'letter_style':
      return pick<DocOp>([
        { op: 'letter_style', patch: { presetId: pick(['classic', 'manga', 'noir', 'storybook'] as const) } },
        { op: 'letter_style', patch: { presetId: 'webtoon', keepOverrides: true } },
        { op: 'letter_style', patch: { base: { textColor: '#222222' }, kinds: { sfx: { font: 'ultra' } }, safeMargin: 0.05 } },
        { op: 'letter_style', patch: { base: null, auto: true } },
        { op: 'letter_style', patch: { speakers: { ch_maya: { shape: 'electronic' } } } },
        { op: 'letter_style', patch: null }
      ]);
    case 'balloon':
      return { op: 'balloon', pageId: page?.id || 'ghost', lineId: anyLine?.id || 'ghost', patch: { x: Math.round(r() * 100) / 100, y: 0.2, w: 0.3, ...(chance(0.3) ? { locked: true } : {}) } };
    case 'balloons':
      return { op: 'balloons', pageId: page?.id || 'ghost', balloons: line ? [{ lineId: line.id, x: 0.1, y: 0.1, w: 0.2 }] : [] };
    case 'pages_reorder': {
      const ids = pages.map((p) => p.id).sort(() => r() - 0.5).slice(0, Math.max(1, Math.floor(r() * pages.length)));
      return { op: 'pages_reorder', order: ids };
    }
    case 'page_insert':
      return { op: 'page_insert', id: uid('pg'), after: Math.floor(r() * (pages.length + 1)), ...(chance(0.5) ? { patch: { summary: 'inserted', chapterTitle: 'New chapter' } } : {}) };
    case 'page_duplicate':
      return { op: 'page_duplicate', id: page?.id || 'ghost', newId: uid('dup'), ...(chance(0.5) ? { after: 0 } : {}) };
    case 'page_delete':
      return { op: 'page_delete', id: page?.id || 'ghost', deletedAt: 1000 + step };
    case 'pages_flow': {
      // Two pages side by side trade their panels as one list, or become one page; a drawn one refuses.
      const i = pages.findIndex((p, k) => k + 1 < pages.length && isLoosePage(p) && isLoosePage(pages[k + 1]) && p.panels.length + pages[k + 1].panels.length > 1);
      if (i < 0) return { op: 'pages_flow', pages: pages.map((p) => ({ id: p.id })), format: { readingDirection: chance(0.5) ? 'rtl' : 'ltr' } };
      const list = [...pages[i].panels, ...pages[i + 1].panels].map((p) => p.id);
      const cut = 1 + Math.floor(r() * (list.length - 1));
      const one = chance(0.4) && list.length <= 9;
      return {
        op: 'pages_flow',
        ...(chance(0.5) ? { format: { kind: pick(['comic', 'webtoon'] as const) } } : {}),
        pages: pages.flatMap((p, k): FlowPage[] => (k === i ? [{ id: p.id, layout: `Row ${step}`, turnHook: chance(0.3) ? null : `hook ${step}`, panels: one ? list : [{ id: list[0], size: 'wide' }, ...list.slice(1, cut)] }] : k === i + 1 ? (one ? [] : [{ id: p.id, panels: list.slice(cut) }]) : [{ id: p.id }])),
        ...(one ? { gone: [pages[i + 1].id] } : {})
      };
    }
    case 'page_restore': {
      const t = trashOf(doc);
      return { op: 'page_restore', id: t.length ? pick(t).page.id : 'ghost', ...(chance(0.5) ? { n: 1 } : {}) };
    }
    case 'book':
      return { op: 'book', patch: chance(0.5) ? { titlePage: chance(0.5), blurb: `blurb ${step}` } : { credits: ['Me'], backCover: 'auto' } };
    case 'reader':
      return { op: 'reader', patch: chance(0.5) ? { turn: pick(['paper', 'slide', 'fade'] as const) } : { dedication: `For ${step}`, ambient: false } };
    case 'version_star':
      return { op: 'version_star', path: historyPaths.length ? pick(historyPaths) : 'ghost', starred: chance(0.7) };
    case 'ref_add':
      return { op: 'ref_add', owner, ref: { path: uid('ref') + '.jpg', source: 'upload', at: step, ...(chance(0.5) ? { label: 'front' } : {}) }, ...(chance(0.5) ? { index: 0 } : {}) };
    case 'ref_patch':
      return { op: 'ref_patch', owner, path: ref?.path || 'ghost', patch: chance(0.5) ? { label: 'side', note: `n${step}` } : { path: uid('crop') + '.jpg' } };
    case 'ref_move': {
      const busy = owners.find((o) => (refsOf(doc, o) || []).length >= 2);
      if (!busy) return { op: 'ref_add', owner, ref: { path: uid('ref') + '.jpg', source: 'upload', at: step } };
      const list = refsOf(doc, busy)!;
      const from = Math.floor(r() * list.length);
      return { op: 'ref_move', owner: busy, path: list[from].path, to: (from + 1 + Math.floor(r() * (list.length - 1))) % list.length };
    }
    case 'ref_remove':
      return { op: 'ref_remove', owner, path: ref?.path || 'ghost' };
    case 'ref_transfer': {
      const to = pick(owners);
      return { op: 'ref_transfer', from: owner, to, path: ref?.path || 'ghost', ...(chance(0.5) ? { index: 0 } : {}) };
    }
    case 'edition':
      // Removing an edition while a translated page sits in Deleted is covered too: applyOp 'translation' and
      // 'edition_balloon' see the trashed pages' lines, so the undo puts that page's translations back (seed 77).
      return { op: 'edition', lang, patch: chance(0.3) ? null : chance(0.5) ? {} : { register: pick(['formal', 'everyday', 'code_mixed'] as const) } };
    case 'translation':
      return chance(0.3)
        ? { op: 'translation', lang, lineId: anyLine?.id || 'ghost', patch: null }
        : { op: 'translation', lang, lineId: anyLine?.id || 'ghost', patch: chance(0.5) ? { text: `t${step}`, status: 'machine', sourceHash: 'h', at: step } : { status: 'reviewed', issue: { severity: 'minor', note: 'n' } } };
    case 'edition_text':
      return { op: 'edition_text', lang, field: pick(['cover.title', 'cover.tagline', 'brief.title', 'brief.logline'] as const), value: chance(0.3) ? null : { text: `x${step}`, status: 'edited', sourceHash: 's', at: step } };
    case 'edition_balloon':
      return { op: 'edition_balloon', lang, lineId: anyLine?.id || 'ghost', patch: chance(0.3) ? null : { y: Math.round(r() * 100) / 100, ...(chance(0.5) ? { fontScale: 0.8 } : {}) } };
    case 'glossary_term':
      return chance(0.3)
        ? { op: 'glossary_term', id: pick(['g_maya', 'g_new']), patch: null }
        : { op: 'glossary_term', id: pick(['g_maya', 'g_new']), patch: { term: 'Term', forms: { te: `f${step}` }, ...(chance(0.5) ? { note: 'n' } : {}) } };
    case 'k2_frames':
      return { op: 'page_frames', pageId: page?.id || 'ghost', frames: [{ panelId: panel?.id ?? 'ghost', frame: chance(0.15) ? null : { box: k2Box(), ...(chance(0.3) ? { fit: { s: 1 + Math.round(r() * 100) / 100, x: 0, y: 0 } } : {}) } }], ...(chance(0.2) ? { moveBalloons: false } : {}) };
    case 'k2_mode':
      return { op: 'page_frames', pageId: page?.id || 'ghost', artMode: chance(0.5) ? 'panels' : null };
    case 'k2_style':
      return { op: 'page_frames', pageId: page?.id || 'ghost', frameStyle: chance(0.3) ? null : { gutter: Math.round(r() * 60) / 1000, color: '#223344' } };
    case 'k2_cuts': {
      const path = page?.render.asset?.path;
      return {
        op: 'page_cuts',
        pageId: page?.id || 'ghost',
        path: chance(0.9) && path ? path : 'u/other.webp',
        cuts: chance(0.2) ? null : { status: 'unsure', by: 'detect', at: step, cuts: (page?.panels || []).map((pn, j) => ({ panelId: pn.id, drawn: j + 1, box: k2Box(), conf: 0.8 })) }
      };
    }
    case 'k2_order':
      return { op: 'panels_order', pageId: page?.id || 'ghost', order: (page?.panels || []).map((p) => p.id).sort(() => r() - 0.5) };
    case 'k2_add': {
      const take = panel?.lines.length && chance(0.5) ? [panel.lines[0]] : [];
      return {
        op: 'panel_add',
        pageId: page?.id || 'ghost',
        index: Math.floor(r() * ((page?.panels.length || 0) + 1)),
        panel: { id: uid('pn'), n: 0, size: 'medium', shot: 'medium', action: 'A new beat', castIds: [], lines: [...take, ...(chance(0.5) ? [{ id: uid('ln'), kind: 'speech' as const, text: 'Hey!' }] : [])], ...(chance(0.7) ? { frame: { box: k2Box() } } : {}) }
      };
    }
    case 'k2_remove': {
      const others = (page?.panels || []).filter((p) => p.id !== panel?.id);
      return { op: 'panel_remove', pageId: page?.id || 'ghost', id: panel?.id ?? 'ghost', ...(others.length && chance(0.5) ? { linesTo: pick(others).id } : {}) };
    }
    case 'k2_layer': {
      const existing = page?.layers || [];
      if (existing.length && chance(0.6)) {
        const l = pick(existing);
        if (chance(0.3)) return { op: 'layer', pageId: page?.id || 'ghost', id: l.id, patch: null };
        return { op: 'layer', pageId: page?.id || 'ghost', id: l.id, patch: chance(0.5) ? { box: k2Box(), opacity: chance(0.5) ? null : 0.5 } : { name: `Sticker ${step}`, print: chance(0.5) ? false : null } };
      }
      return { op: 'layer', pageId: page?.id || 'ghost', id: uid('ly'), index: 0, patch: { kind: 'shape', box: k2Box(), shape: { type: 'rect', fill: '#ff0000' }, ...(panel && chance(0.6) ? { clip: panel.id } : {}) } };
    }
    case 'k2_continuity':
      return { op: 'continuity', pageId: page?.id || 'ghost', patch: chance(0.2) ? null : { ...(chance(0.5) ? { notes: [`note ${step}`] } : {}), cast: { [char?.id ?? 'c_x']: { outfit: 'red coat' } }, ...(chance(0.3) ? { sceneId: 'sc_a' } : {}) } };
    case 'k2_scene': {
      const scenes = doc.scenes || [];
      if (scenes.length && chance(0.5)) {
        const s = pick(scenes);
        return chance(0.4) ? { op: 'scene', id: s.id, patch: null } : { op: 'scene', id: s.id, patch: { light: chance(0.5) ? 'golden' : null } };
      }
      return { op: 'scene', id: uid('sc'), patch: { name: `Scene ${step}`, time: 'dusk' }, index: 0 };
    }
    case 'k2_consistency':
      return { op: 'consistency', patch: chance(0.3) ? { maxRefs: null, skip: null } : { maxRefs: 1 + Math.floor(r() * 10), skip: [`place:${step}`] } };
    case 'k2_finding': {
      const withFindings = pages.filter((p) => p.render.qc?.findings?.length);
      const p = withFindings.length ? pick(withFindings) : page;
      const f = p?.render.qc?.findings?.length ? pick(p.render.qc.findings) : undefined;
      return { op: 'finding', pageId: p?.id || 'ghost', id: f?.id ?? 'ghost', patch: { dismissed: chance(0.5) ? true : null } };
    }
    case 'handmade_order': {
      const keys = (doc.handmade?.order || []).map((it) => ('photoId' in it ? it.photoId : `gap:${it.gapId}`));
      return { op: 'handmade_order', order: [...keys].sort(() => r() - 0.5) };
    }
    case 'handmade_line': {
      const read = photos.filter((p) => p.read?.lines.length);
      const ph = read.length ? pick(read) : undefined;
      const line = ph ? pick(ph.read!.lines) : undefined;
      const text = line?.text ?? 'x';
      return {
        op: 'handmade_line',
        photoId: ph?.id ?? 'ghost',
        lineId: line?.id ?? 'ghost',
        patch: pick([
          { text: `${text.slice(0, Math.floor(r() * text.length))}${chance(0.5) ? ' and then' : 'x'}${text.slice(Math.floor(r() * text.length))}` },
          { checked: chance(0.7) },
          { kind: pick(LINE_KINDS) },
          { breakAfter: chance(0.6) },
          { story: chance(0.5) },
          { resolve: Math.floor(r() * 3) },
          { speaker: { at: Math.floor(r() * Math.max(1, text.length)), speakerId: chance(0.8) ? pick(['n_pip', 'n_tam', 'narrator']) : null, ...(chance(0.3) ? { unsure: true } : {}) } }
        ])
      };
    }
    case 'handmade_choices':
      return { op: 'handmade_choices', patch: pick([{ spelling: chance(0.5) ? 'tidy' : 'as_written' }, { tags: chance(0.5) ? 'drop' : 'keep' }, { narratorId: chance(0.7) ? pick(['n_pip', 'n_tam']) : null }] as const) };
    case 'handmade_gap': {
      const gaps = (doc.handmade?.order || []).filter((it): it is { gapId: string; state: 'suspected' | 'dismissed' | 'continue' } => 'gapId' in it);
      return { op: 'handmade_gap', gapId: gaps.length ? pick(gaps).gapId : 'ghost', state: pick(['suspected', 'dismissed', 'continue'] as const) };
    }
    case 'handmade_role':
      return { op: 'handmade_role', photoId, role: pick(HANDMADE_ROLES) };
    case 'handmade_figure': {
      const figs = doc.handmade?.cover?.figures || [];
      const x = Math.round(r() * 500);
      return {
        op: 'handmade_figure',
        figureId: figs.length ? pick(figs).id : 'ghost',
        patch: pick([{ characterId: doc.cast.length && chance(0.7) ? pick(doc.cast).id : null }, { box: [x, 100, 200 + Math.round(r() * 200), 300] }, { box: [x, 50, 150, 250], characterId: doc.cast.length ? pick(doc.cast).id : null }] as const) as never
      };
    }
    case 'style_lead':
      return { op: 'style_lead', lead: chance(0.7) ? 'samples' : null, ...(chance(0.6) ? { strength: pick(['exact', 'inspired', null] as const) } : {}) };
    case 'style_sample': {
      const styleRefs = doc.style.refs || [];
      const path = styleRefs.length ? pick(styleRefs).path : 'ghost.png';
      return pick([
        { op: 'style_sample', path, best: chance(0.7) },
        { op: 'style_sample', path, hidden: chance(0.5) },
        { op: 'style_sample', path, role: pick(['sample', 'inspiration', null] as const) },
        { op: 'style_sample', path, best: true, hidden: false, role: 'inspiration' }
      ] as const) as never;
    }
    case 'style_trait': {
      const traits = doc.style.profile?.traits || [];
      const id = traits.length ? pick(traits).id : 'ghost';
      return pick([
        { op: 'style_trait', id, choice: pick([0, 1, null] as const) },
        { op: 'style_trait', id, custom: chance(0.6) ? `own words ${step}` : null },
        { op: 'style_trait', id, off: chance(0.5) },
        { op: 'style_trait', id, choice: 0, custom: null, off: false }
      ] as const) as never;
    }
    case 'style_tune':
      return { op: 'style_tune', tune: pick([{ lines: pick([-2, -1, 1, 2, 0, null] as const) }, { colour: pick([-1, 1, null] as const), detail: pick([2, null] as const) }] as const) as never };
    case 'style_look':
      return pick([
        { op: 'style_look', name: chance(0.6) ? `Look ${step}` : null },
        { op: 'style_look', confirmed: chance(0.6), at: 1000 + step }
      ] as const) as never;
    case 'page_composition': {
      if (!page) return { op: 'page_composition', pageId: 'pg_ghost', composition: null };
      const fits = COMPOSITIONS.filter((c) => drawableFor(c) && c.panels === page.panels.length);
      if (!fits.length || chance(0.2)) return { op: 'page_composition', pageId: page.id, composition: null };
      const entry = pick(fits);
      const params = entry.params.mirror && chance(0.4) ? { mirror: true as const } : entry.params.hero && chance(0.4) ? { hero: 1 + Math.floor(r() * entry.panels) } : undefined;
      return { op: 'page_composition', pageId: page.id, composition: { id: entry.id, v: 1, by: pick(['director', 'person'] as const), ...(params ? { params } : {}) } };
    }
    case 'page_design':
      return pick<DocOp>([
        { op: 'page_design', design: { id: pick(['studio', 'classic', 'picturebook', 'editorial', 'story_under', 'manga_margin', 'poster'] as const) } },
        { op: 'page_design', design: { id: 'picturebook', paper: 'kraft', words: 'tagged_strips', frames: 'shadow', folio: 'none', head: 'title' } },
        { op: 'page_design', design: null }
      ]);
    case 'style_mix':
      return pick([
        { op: 'style_mix', axis: pick(['colour', 'lines', 'fill'] as const), from: pick(['samples', 'original', null] as const) },
        { op: 'style_mix', confirmed: chance(0.6), at: 1000 + step }
      ] as const) as never;
    case 'handmade_share':
      return {
        op: 'handmade_share',
        patch: pick([{ hideByline: chance(0.5) }, { box: [Math.round(r() * 500), 850, 300, 100] }, { box: null }, { hideByline: chance(0.5), box: [100, 880, 400, 60] }] as const) as never
      };
    case 'handmade_pick': {
      const id = pick(['p_1', 'p_2']);
      return chance(0.25)
        ? { op: 'handmade_pick', id, pick: null }
        : { op: 'handmade_pick', id, pick: { id, photoId, box: [Math.round(r() * 400), 100, 300, 400], kind: chance(0.5) ? 'figure' : 'prop', ...(doc.cast.length && chance(0.6) ? { characterId: pick(doc.cast).id } : {}) } };
    }
    case 'handmade_recipe':
      return {
        op: 'handmade_recipe',
        photoId,
        patch: pick<RecipePatch>([
          { quad: pageQuad() },
          { reset: true, quad: pageQuad() },
          { rotate: pick(ROTATIONS) },
          { mode: chance(0.5) ? 'art' : 'text' },
          { geometryOnly: chance(0.7) },
          { asIs: chance(0.7) },
          { half: pick(['left', 'right', null] as const) },
          { quad: pageQuad(), rotate: pick(ROTATIONS), asIs: false }
        ])
      };
    default:
      return { op: 'note_add', text: 'x' };
  }
}

describe('inverseOps (contract §6)', () => {
  // CPU-heavy (about 2 s alone): a generous time limit so a busy machine running many files at once never fails it on time.
  it('property: 1200 random patchable sequences on three fixtures undo exactly (wire equality)', { timeout: 30_000 }, () => {
    // Ship 2 (K2b): each fixture carries a check finding on its first drawn page and a scene, so `finding` and `scene`
    // ops have something to change (no client op creates a finding).
    const withShip2Seed = (doc: ComicDoc): ComicDoc => {
      const drawn = doc.pages.findIndex((p) => !!p.render.asset);
      const pages = doc.pages.map((p, i) =>
        i === drawn
          ? { ...p, render: { ...p.render, qc: { score: 0.8, issues: [], checkedAt: 1, ...(p.render.qc || {}), checkV: 2 as const, findings: [{ id: 'f_1', kind: 'identity' as const, panel: 1, severity: 'minor' as const, note: 'Scarf colour' }, { id: 'f_2', kind: 'beat' as const, panel: 2, severity: 'major' as const, note: 'Panel 2 shows another moment', dismissed: true as const }] } } }
          : p
      );
      return withHandmadeSeed(normalizeDoc({ ...doc, pages, scenes: [{ id: 'sc_a', name: 'Market' }] }));
    };
    // Handmade Books (NB-1): a book of three photos, one the cover, one straightened (its flat waits after a recipe
    // change and is current again after the Undo), one a spread's left half.
    const withHandmadeSeed = (doc: ComicDoc): ComicDoc => {
      const ref = (n: number) => ({ path: `u/u1/p/${doc.id}/ref/book-${n}.webp`, source: 'upload' as const, at: n });
      let out = applyOps(doc, [{ op: 'handmade_status', status: 'collecting' }, ...[1, 2, 3].map((n): DocOp => ({ op: 'ref_add', owner: { kind: 'handmade' }, ref: ref(n) }))], 1);
      const [a, b, c] = out.handmade!.photos;
      const found: Quad = [[0.08, 0.06], [0.93, 0.05], [0.95, 0.94], [0.06, 0.95]];
      const recipe = defaultRecipe('text', found);
      out = applyOps(out, [
        { op: 'handmade_photo', photoId: a.id, patch: { recipe: defaultRecipe('art', found), cleanup: { confidence: 0.9, flags: [] }, role: 'cover' } },
        { op: 'handmade_photo', photoId: b.id, patch: { recipe, cleanup: { confidence: 0.8, flags: ['cut_edge'] }, captureRank: 2 } },
        { op: 'handmade_flat', photoId: b.id, recipeHash: recipeHashOf(recipe), flat: { path: `u/u1/p/${doc.id}/ref/flat-2.webp`, source: 'derived', at: 2, derivedFrom: ref(2).path } },
        { op: 'handmade_photo', photoId: c.id, patch: { recipe: { ...recipe, half: 'left' } } }
      ], 1);
      expect(out.handmade!.photos[1].flat).toBeTruthy();
      // NB-2: two pages read (unclear words, a cut-off edge, a quote with its speaker), the order with a suspected gap.
      const [, rb, rc] = out.handmade!.photos;
      const readB = synthRead(rb, ['"Can we go?" asked Pip.', 'The rocket was redy to fly over the hil']);
      readB.lines[1] = { ...readB.lines[1], unclear: [{ start: 15, end: 19, guess: 'ready', why: 'faint', alts: ['red'] }, { start: 36, end: 39, guess: 'hill', why: 'cut_off' }], cut: 'end', tidy: 'The rocket was ready to fly over the hill' };
      readB.lines[0] = { ...readB.lines[0], quotes: [{ start: 1, end: 11, speakerId: 'n_pip' }] };
      out = applyOps(out, [
        { op: 'handmade_page_read', photoId: rb.id, read: readB },
        { op: 'handmade_page_read', photoId: rc.id, read: synthRead(rc, ['* * *', 'Tam said "yes" and they went.']) },
        { op: 'handmade_story', order: [{ photoId: a.id }, { photoId: b.id }, { gapId: 'g_1', state: 'suspected' }, { photoId: c.id }], names: [{ id: 'n_pip', name: 'Pip' }, { id: 'n_tam', name: 'Tam' }] },
        {
          op: 'handmade_cover_read',
          cover: {
            key: readKeyOf(out.handmade!.photos[0], SYNTH_MODEL),
            model: SYNTH_MODEL,
            photoId: out.handmade!.photos[0].id,
            figures: [
              { id: 'f1', box: [100, 200, 300, 400], kind: 'person', look: {}, palette: [] },
              { id: 'f2', box: [500, 200, 300, 400], kind: 'person', look: {}, palette: [] }
            ],
            objects: []
          }
        }
      ], 1);
      expect(out.handmade!.cover?.figures.length).toBe(2);
      expect(out.handmade!.photos[1].read?.lines.length).toBe(2);
      expect(out.handmade!.photos[2].read?.lines.length).toBe(2);
      return out;
    };
    // What I learned (STY-2): a read profile with two traits, so trait edits, the name and "Looks right" really change it.
    const withLookSeed = (doc: ComicDoc): ComicDoc =>
      applyOps(doc, [{
        op: 'style_profile',
        fps: [],
        profile: {
          v: 1, key: 'k1', status: 'read', at: 1, samples: ['d1.png'], bands: {} as never, centre: {} as never, palette: ['#d23c3c'],
          readKey: 'k1', readAt: 2, medium: 'marker_crayon', finish: 'naive',
          traits: [
            { id: 't_lines', axis: 'lines', value: 'thick wobbly marker outlines', alts: ['thin neat outlines', 'no outlines'], conf: 0.8 },
            { id: 't_faces', axis: 'faces', value: 'dot eyes and a curve smile', alts: ['big round eyes'], conf: 0.7 }
          ],
          // A Studio Original's look beside the drawings (STY-5), so style_mix has rows to swap.
          original: originalLookOf(ORIGINAL_STYLE_KITS.harbor)
        }
      }], 1);
    // The third is a printed book (no handmade photos), so the ops a handmade book refuses (a page design, LAY-4) run too.
    // The third also carries a collection's set (PUB-3), so a `collection` op changes it (and only it) and undoes exactly.
    const asCollection = (d: ComicDoc): ComicDoc => ({ ...d, set: { v: 1, kind: 'collection', members: [{ projectId: 'story-1', n: 1 }], masthead: 'Seed' } });
    const fixtures = [withLookSeed(withShip2Seed(sampleV5())), withLookSeed(withShip2Seed(ownerV4())), asCollection(withLookSeed(sampleV5()))];
    let checked = 0;
    let effective = 0;
    const kinds = new Set<string>();
    // 400 seeds × 3 fixtures: enough sequences that a page is deleted and then restored within one, for every op the pool holds.
    for (let seed = 1; seed <= 400; seed += 1) {
      for (const fixture of fixtures) {
        const r = mulberry32(seed * 7919 + fixtures.indexOf(fixture));
        const before = fixture;
        const ops: DocOp[] = [];
        let cur = before;
        const n = 1 + Math.floor(r() * 10);
        // Handmade Books (NB-4): page 1 named and the family's verdict on it, at the end of every fifth sequence, without
        // drawing from the generator (every other op of every sequence stays exactly as it was).
        const pilotOps = (d: ComicDoc): DocOp[] => (seed % 5 === 0 && d.pages.length ? [{ op: 'handmade_pilot', pageId: d.pages[seed % d.pages.length].id }, { op: 'handmade_pilot', verdict: (['looks_right', 'not_quite'] as const)[seed % 2] }] : []);
        const step = (op: DocOp) => {
          expect(CLIENT_PATCHABLE_OPS.has(op.op)).toBe(true);
          ops.push(op);
          const next = applyOps(cur, [op], 2);
          if (JSON.stringify(comparable(next)) !== JSON.stringify(comparable(cur))) {
            effective += 1;
            kinds.add(op.op);
          }
          cur = next;
        };
        for (let i = 0; i < n; i += 1) step(randomOp(cur, r, i));
        for (const op of pilotOps(cur)) step(op);
        const inv = inverseOps(before, ops);
        const undone = applyOps(cur, inv, 3);
        const want = comparable(before);
        const got = comparable(undone);
        if (JSON.stringify(got) !== JSON.stringify(want)) {
          // Surface the failing sequence for debugging.
          expect({ seed, ops, inv, got }).toEqual({ seed, ops, inv, got: want });
        }
        checked += 1;
      }
    }
    expect(checked).toBe(1200);
    // The generator must mostly produce ops that really change the doc, across every patchable op kind
    // except render_use (whose inverse restores the asset but not the exact history order; tested below).
    expect(effective).toBeGreaterThan(1200);
    expect([...CLIENT_PATCHABLE_OPS].filter((k) => k !== 'render_use' && !kinds.has(k))).toEqual([]);
  });

  it('removing an edition while a translated page sits in Deleted: undo puts that page\'s translation and balloon back', () => {
    // pg_1 (with the hi translation and edition balloon of pg_1_l2) is deleted, then the hi edition is removed.
    const before = applyOps(sampleV5(), [{ op: 'page_delete', id: 'pg_1', deletedAt: 7 }], 2);
    expect(trashOf(before).map((t) => t.page.id)).toEqual(['pg_1']);
    expect(before.i18n?.editions.hi.lines.pg_1_l2?.text).toBe('बस एक और…');
    const remove: DocOp = { op: 'edition', lang: 'hi', patch: null };
    const after = applyOps(before, [remove], 3);
    expect(after.i18n?.editions.hi).toBeUndefined();
    const undone = applyOps(after, inverseOps(before, [remove]), 4);
    expect(undone.i18n?.editions.hi.lines.pg_1_l2).toEqual(before.i18n?.editions.hi.lines.pg_1_l2);
    expect(undone.i18n?.editions.hi.balloons.pg_1_l2).toEqual(before.i18n?.editions.hi.balloons.pg_1_l2);
    expect(comparable(undone)).toEqual(comparable(before));
    // A line id that is on no page, live or deleted, still changes nothing (R6).
    expect(applyOp(undone, { op: 'translation', lang: 'hi', lineId: 'ghost', patch: { text: 'x', status: 'machine', sourceHash: 'h', at: 1 } })).toBe(undone);
  });

  it('ignores non-patchable ops and reports undoability', () => {
    const doc = sampleV5();
    const ops: DocOp[] = [
      { op: 'message', msg: { id: 'm', role: 'assistant', text: 'hi', at: 1 } },
      { op: 'brief', patch: { logline: 'x' } }
    ];
    expect(inverseOps(doc, ops)).toEqual([{ op: 'brief', patch: { logline: 'A pickpocket steals saffron to pay for her brother’s surgery.' } }]);
    expect(isUndoable(doc, ops)).toBe(false);
    expect(isUndoable(doc, [ops[1]])).toBe(true);
  });

  it('render_use undoes back to the previous current asset; without one it is not undoable', () => {
    const doc = sampleV5();
    const op: DocOp = { op: 'render_use', target: { kind: 'page', id: 'pg_1' }, path: 'u/proj/pages/p1.png.old', at: 9 };
    const after = applyOps(doc, [op]);
    const undone = applyOps(after, inverseOps(doc, [op]));
    expect(undone.pages[0].render.asset?.path).toBe('u/proj/pages/p1.png');
    const adopt: DocOp = { op: 'render_use', target: { kind: 'page', id: 'pg_2' }, path: 'u/proj/pages/p1.png', at: 9 };
    expect(isUndoable(doc, [adopt])).toBe(false);
  });

  it('line_move: across panels and within one, undo is exact; balloons and editions are never touched', () => {
    const before = sampleV5();
    const page = before.pages[0];
    const order = (d: ComicDoc) => d.pages[0].panels.map((p) => p.lines.map((l) => l.id));
    const move: DocOp = { op: 'line_move', pageId: 'pg_1', id: 'pg_1_l2', toPanelId: 'pg_1_p3', index: 1 };
    const after = applyOp(before, move);
    expect(order(after)).toEqual([['pg_1_l1'], [], ['pg_1_l3', 'pg_1_l2', 'pg_1_l4', 'pg_1_l5']]);
    expect(after.pages[0].panels[2].lines[1]).toBe(page.panels[1].lines[0]); // the same Line object
    expect(after.pages[0].balloons).toBe(page.balloons);
    expect(after.i18n).toBe(before.i18n); // the hi translation and edition balloon of pg_1_l2 stay
    expect(inverseOps(before, [move])).toEqual([{ op: 'line_move', pageId: 'pg_1', id: 'pg_1_l2', toPanelId: 'pg_1_p2', index: 0 }]);
    expect(comparable(applyOps(after, inverseOps(before, [move])))).toEqual(comparable(before));
    expect(isUndoable(before, [move])).toBe(true);
    // Within one panel: no index = last; moving to where it already sits is a no-op (nothing to undo).
    const reorder: DocOp = { op: 'line_move', pageId: 'pg_1', id: 'pg_1_l3', toPanelId: 'pg_1_p3' };
    const reordered = applyOp(before, reorder);
    expect(order(reordered)[2]).toEqual(['pg_1_l4', 'pg_1_l5', 'pg_1_l3']);
    expect(comparable(applyOps(reordered, inverseOps(before, [reorder])))).toEqual(comparable(before));
    expect(applyOp(before, { op: 'line_move', pageId: 'pg_1', id: 'pg_1_l3', toPanelId: 'pg_1_p3', index: 0 })).toBe(before);
    // Unknown page, line or panel: no-op (R6), so no inverse.
    for (const ghost of [{ pageId: 'ghost', id: 'pg_1_l3', toPanelId: 'pg_1_p3' }, { pageId: 'pg_1', id: 'ghost', toPanelId: 'pg_1_p3' }, { pageId: 'pg_1', id: 'pg_1_l3', toPanelId: 'ghost' }]) {
      expect(applyOp(before, { op: 'line_move', ...ghost })).toBe(before);
      expect(inverseOps(before, [{ op: 'line_move', ...ghost }])).toEqual([]);
    }
    expect(describeOps([move])).toBe('move a line to another panel');
    expect(describeOps([move, reorder])).toBe('move 2 lines to other panels');
  });

  it('describeOps labels', () => {
    expect(describeOps([{ op: 'line_style', pageId: 'p', lineIds: ['a', 'b', 'c'], patch: { italic: true } }])).toBe('restyle 3 balloons');
    expect(describeOps([{ op: 'page_delete', id: 'p', deletedAt: 1 }])).toBe('delete a page');
    expect(describeOps([{ op: 'balloon', pageId: 'p', lineId: 'a', patch: {} }, { op: 'balloon', pageId: 'p', lineId: 'b', patch: {} }])).toBe('move 2 balloons');
    expect(describeOps([{ op: 'pages_reorder', order: [] }, { op: 'book', patch: {} }])).toBe('reorder pages and 1 more change');
    expect(describeOps([{ op: 'message', msg: { id: 'm', role: 'user', text: '', at: 1 } }])).toBe('change');
  });
});
