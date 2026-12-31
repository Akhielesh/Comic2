// Undo — the single inverse implementation (contract §6). Pure.
//
// inverseOps(before, ops) returns ops that, applied after `ops` (on applyOps(before, ops)), restore
// `before` for every CLIENT-PATCHABLE op. Non-patchable ops (message, render, spend…) get no inverse.
// The inverse is computed op by op against the evolving doc and returned in reverse order.
//
// Equality is "wire equality" (R4): shallow-merge ops store `null` for cleared keys and every consumer
// treats null as unset, so an undone doc may carry `key: null` where the original had no key.
//
// Every inverse op is itself CLIENT-PATCHABLE (P2-AMEND), so an undo can always be sent as a `patch`.
// Server-only ops (render, message, plan_input_hash, …) have no inverse: a batch holding one is not undoable.
// Ship 2 (K2a): the panels/consistency ops (ops.ts PRO_PAGE_PATCH_OPS) are inverted too; their inverses are Ship 2 ops
// and v5 patchable ops. While PRO_PAGE_OPS_PATCHABLE is off a client cannot send them, so isUndoable says false.
// Pro Edit (PE-0): `motion` and `page_motion` (ops.ts PRO_EDIT_OPS) are inverted exactly from day one; their inverses
// are the same two ops. While PRO_EDIT_OPS_PATCHABLE is off, isUndoable says false for a batch holding one.

import { invertCollectionPatch } from './release/collection.js';
import { legacyIssueDismissed } from './reviewNotes.js';
import {
  storedBookOf,
  findPage,
  knownLayersOf,
  letterStyleOf,
  readerOf,
  getRender,
  trashOf,
  type Balloon,
  type ComicDoc,
  type Line,
  type Page
} from './doc.js';
import { applyOp, CLIENT_PATCHABLE_OPS, INVERTIBLE_OPS, type DocOp, type PanelLineHome } from './ops.js';
import { refsOf } from './refs.js';
import { invertHandmadeOp } from './handmade/ops.js';
import { invertStyleOp } from './style/ops.js';
import { invertCompositionOp } from './composition/ops.js';
import { invertDesignOp } from './composition/designOps.js';
import { flowRefused, pagesFlowOp } from './pagesFlow.js';
import { i18nOf } from './i18n.js';

type Rec = Record<string, unknown>;

/** Previous values of every patched key; keys absent before → null (R4). */
const prevValues = (prev: object | undefined, patch: object | null | undefined, skip: readonly string[] = []): Rec => {
  const out: Rec = {};
  const p = (prev || {}) as Rec;
  for (const k of Object.keys(patch || {})) {
    if (skip.includes(k)) continue;
    out[k] = p[k] === undefined ? null : p[k];
  }
  return out;
};
/** Full previous object + null for keys that exist now but did not before. */
const restoreFull = (prev: object | undefined, now: object | undefined): Rec => {
  const out: Rec = { ...((prev || {}) as Rec) };
  for (const k of Object.keys(now || {})) if (!(k in out)) out[k] = null;
  return out;
};

const findLine = (page: Page | undefined, panelId: string, lineId: string): { line: Line; index: number } | undefined => {
  const panel = page?.panels.find((p) => p.id === panelId);
  if (!panel) return undefined;
  const index = panel.lines.findIndex((l) => l.id === lineId);
  return index >= 0 ? { line: panel.lines[index], index } : undefined;
};

const pageCountFix = (before: ComicDoc, after: ComicDoc): DocOp[] =>
  before.format.pageCount !== after.format.pageCount ? [{ op: 'format', patch: { pageCount: before.format.pageCount } }] : [];

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
/** A patch of an entity without its id (the op names it). */
const withoutId = (o: object): Rec => {
  const { id: _id, ...rest } = o as Rec;
  return rest;
};

/** Balloons, translations and edition overrides of `lineIds` as they were on `page` (the restore half of a deletion). */
const lettersRestore = (doc: ComicDoc, page: Page, lineIds: string[]): DocOp[] => {
  const ids = new Set(lineIds);
  const out: DocOp[] = [];
  if (page.balloons.some((b) => ids.has(b.lineId))) out.push({ op: 'balloons', pageId: page.id, balloons: page.balloons });
  for (const [lang, e] of Object.entries(i18nOf(doc).editions)) {
    for (const id of lineIds) {
      if (e.lines[id]) out.push({ op: 'translation', lang, lineId: id, patch: e.lines[id] });
      if (e.balloons[id]) out.push({ op: 'edition_balloon', lang, lineId: id, patch: e.balloons[id] });
    }
  }
  return out;
};

/**
 * What followed a page's frames (I6: balloons, clipped overlays' boxes, every edition's balloon overrides) put back
 * exactly from `doc` — snapshots, not a reverse affine, so no rounding drift. Empty when nothing moved.
 */
const followRestore = (doc: ComicDoc, after: ComicDoc, page: Page, now: Page): DocOp[] => {
  const restore: DocOp[] = [];
  if (!sameJson(page.balloons, now.balloons)) restore.push({ op: 'balloons', pageId: page.id, balloons: page.balloons });
  // Opaque layers never follow (ops.ts), so they are never patched back: the server refuses any patch to one.
  for (const layer of knownLayersOf(page)) {
    const moved = now.layers?.find((l) => l.id === layer.id);
    if (moved && !sameJson(moved.box, layer.box)) restore.push({ op: 'layer', pageId: page.id, id: layer.id, patch: { box: layer.box } });
  }
  const editionsNow = i18nOf(after).editions;
  for (const [lang, e] of Object.entries(i18nOf(doc).editions)) {
    for (const [lineId, prev] of Object.entries(e.balloons)) {
      const cur = editionsNow[lang]?.balloons[lineId];
      if (cur && !sameJson(prev, cur)) restore.push({ op: 'edition_balloon', lang, lineId, patch: restoreFull(prev, cur) as never });
    }
  }
  return restore;
};

/** Ship 2 (K2a): the exact inverse of a panels/consistency op (every op it returns is in INVERTIBLE_OPS). */
const invertShip2 = (doc: ComicDoc, op: DocOp, after: ComicDoc): DocOp[] | null => {
  switch (op.op) {
    case 'page_frames': {
      const page = findPage(doc, op.pageId);
      const now = findPage(after, op.pageId);
      if (!page || !now) return [];
      const frames: DocOp = { op: 'page_frames', pageId: op.pageId, moveBalloons: false };
      if (Object.prototype.hasOwnProperty.call(op, 'artMode')) frames.artMode = page.artMode ?? null;
      if (Object.prototype.hasOwnProperty.call(op, 'frameStyle')) frames.frameStyle = page.frameStyle ?? null;
      if (Array.isArray(op.frames)) {
        const ids = [...new Set(op.frames.map((f) => f?.panelId))].filter((id): id is string => typeof id === 'string' && page.panels.some((p) => p.id === id));
        frames.frames = ids.map((id) => ({ panelId: id, frame: page.panels.find((p) => p.id === id)!.frame ?? null }));
      }
      // What followed the frames comes back exactly.
      return [frames, ...followRestore(doc, after, page, now)];
    }
    case 'page_cuts': {
      const page = findPage(doc, op.pageId);
      const now = findPage(after, op.pageId);
      if (!page || !now) return [];
      // The cuts it replaced (keepBy: their provenance too), then the lettering that followed them, exactly.
      return [{ op: 'page_cuts', pageId: op.pageId, path: op.path, cuts: page.render.cuts ?? null, keepBy: true, moveBalloons: false }, ...followRestore(doc, after, page, now)];
    }
    case 'panels_order': {
      const page = findPage(doc, op.pageId);
      return page ? [{ op: 'panels_order', pageId: op.pageId, order: page.panels.map((p) => p.id) }] : [];
    }
    case 'panel_add': {
      const page = findPage(doc, op.pageId);
      const added = findPage(after, op.pageId)?.panels.find((p) => p.id === op.panel.id);
      if (!page || !added) return [];
      // Lines it took from other panels go back where they were, in ascending position (exact order restored).
      const homes: PanelLineHome[] = [];
      for (const panel of page.panels)
        panel.lines.forEach((l, index) => {
          if (added.lines.some((x) => x.id === l.id)) homes.push({ lineId: l.id, panelId: panel.id, index });
        });
      return [{ op: 'panel_remove', pageId: op.pageId, id: added.id, ...(homes.length ? { lineHomes: homes } : {}) }];
    }
    case 'panel_remove': {
      const page = findPage(doc, op.pageId);
      const index = page ? page.panels.findIndex((p) => p.id === op.id) : -1;
      if (!page || index < 0) return [];
      const removed = page.panels[index];
      const restore: DocOp[] = [{ op: 'panel_add', pageId: op.pageId, panel: removed, index }];
      const moved = new Set([...(op.lineHomes || []).map((h) => h.lineId), ...(op.linesTo ? removed.lines.map((l) => l.id) : [])]);
      const deleted = removed.lines.map((l) => l.id).filter((id) => !moved.has(id));
      if (deleted.length) restore.push(...lettersRestore(doc, page, deleted));
      // Only the overlays it unclipped: an opaque layer keeps its clip (ops.ts), and the server refuses a patch to one.
      for (const layer of knownLayersOf(page)) if (layer.clip === op.id) restore.push({ op: 'layer', pageId: op.pageId, id: layer.id, patch: { clip: op.id } });
      return restore;
    }
    case 'layer': {
      const page = findPage(doc, op.pageId);
      if (!page) return [];
      const layers = page.layers || [];
      const index = layers.findIndex((l) => l.id === op.id);
      if (index < 0) return [{ op: 'layer', pageId: op.pageId, id: op.id, patch: null }];
      const prev = layers[index];
      if (op.patch === null || op.patch === undefined) return [{ op: 'layer', pageId: op.pageId, id: op.id, patch: withoutId(prev), index }];
      // The whole previous overlay (a kind change drops keys the normalizer no longer allows).
      const now = findPage(after, op.pageId)?.layers?.find((l) => l.id === op.id);
      return [{ op: 'layer', pageId: op.pageId, id: op.id, patch: withoutId(restoreFull(prev, now)) }];
    }
    case 'continuity': {
      const page = findPage(doc, op.pageId);
      if (!page) return [];
      const prev = page.continuity;
      if (!prev) return [{ op: 'continuity', pageId: op.pageId, patch: null }];
      return [{ op: 'continuity', pageId: op.pageId, patch: restoreFull(prev, findPage(after, op.pageId)?.continuity) }];
    }
    case 'scene': {
      const scenes = doc.scenes || [];
      const index = scenes.findIndex((s) => s.id === op.id);
      if (index < 0) return [{ op: 'scene', id: op.id, patch: null }];
      const prev = scenes[index];
      if (op.patch === null || op.patch === undefined) return [{ op: 'scene', id: op.id, patch: withoutId(prev), index }];
      return [{ op: 'scene', id: op.id, patch: withoutId(restoreFull(prev, after.scenes?.find((s) => s.id === op.id))) }];
    }
    case 'consistency':
      return [{ op: 'consistency', patch: restoreFull(doc.consistency, after.consistency) }];
    case 'finding': {
      const qc = findPage(doc, op.pageId)?.render.qc;
      if (op.issueIndex !== undefined && op.check && qc) {
        return [{ ...op, patch: { dismissed: legacyIssueDismissed(qc, op.check.path, op.issueIndex) } }];
      }
      const prev = qc?.findings?.find((f) => f.id === op.id);
      return prev ? [{ ...op, patch: { dismissed: prev.dismissed ?? null } }] : [];
    }
    default:
      return null;
  }
};

/** Pro Edit (PE-0): the exact inverse of a page-motion op (every op it returns is in INVERTIBLE_OPS). */
const invertMotion = (doc: ComicDoc, op: DocOp, after: ComicDoc): DocOp[] | null => {
  switch (op.op) {
    case 'motion': {
      const page = findPage(doc, op.pageId);
      if (!page) return [];
      const clips = page.motion?.clips || [];
      const index = clips.findIndex((c) => c.id === op.id);
      if (index < 0) return [{ op: 'motion', pageId: op.pageId, id: op.id, patch: null }];
      const prev = clips[index];
      if (op.patch === null || op.patch === undefined) return [{ op: 'motion', pageId: op.pageId, id: op.id, patch: withoutId(prev) as never, index }];
      // The whole previous clip (null for keys it did not have), so a patch that adds keys is undone too.
      const now = findPage(after, op.pageId)?.motion?.clips.find((c) => c.id === op.id);
      return [{ op: 'motion', pageId: op.pageId, id: op.id, patch: withoutId(restoreFull(prev, now)) as never }];
    }
    case 'page_motion': {
      const page = findPage(doc, op.pageId);
      if (!page) return [];
      return [{ op: 'page_motion', pageId: op.pageId, patch: { camera: page.motion?.camera ?? null, hold: page.motion?.hold ?? null } }];
    }
    default:
      return null;
  }
};

/** Inverse ops of ONE op, computed against the doc before it. null = no inverse (non-patchable / not undoable). */
const invertOne = (doc: ComicDoc, op: DocOp): DocOp[] | null => {
  if (!op || !INVERTIBLE_OPS.has(op.op)) return null;
  const after = applyOp(doc, op);
  if (after === doc) return [];
  switch (op.op) {
    case 'brief':
      return [{ op: 'brief', patch: prevValues(doc.brief, op.patch) }];
    case 'format':
      return [{ op: 'format', patch: prevValues(doc.format, op.patch) }];
    case 'settings':
      // Picking a model ends the studio's own step back (stepBack.ts), so its Undo brings that back too.
      return [{ op: 'settings', patch: prevValues(doc.settings, 'imageModelOverride' in op.patch && doc.settings.imageModelStepBack ? { ...op.patch, imageModelStepBack: undefined } : op.patch) }];
    case 'source':
      return [{ op: 'source', patch: prevValues(doc.source, op.patch) }];
    case 'style':
      return [{ op: 'style', patch: prevValues(doc.style, op.patch, ['options']) }];
    case 'cover':
      return [{ op: 'cover', patch: prevValues(doc.cover, op.patch, ['render']) }];
    case 'release':
      return [{ op: 'release', card: doc.release?.card ?? null }];
    case 'release_extras':
      return [{ op: 'release_extras', extras: doc.release?.extras ?? null }];
    case 'release_print':
      return [{ op: 'release_print', print: doc.release?.print ?? null }];
    case 'collection':
      return [{ op: 'collection', patch: invertCollectionPatch(doc.set, op.patch) }];
    case 'note_add':
      return [{ op: 'brief', patch: { notes: doc.brief.notes } }];
    case 'plan_status':
      return [{ op: 'plan_status', status: doc.planStatus }];
    case 'character': {
      const prev = doc.cast.find((c) => c.id === op.id);
      if (!prev) return [{ op: 'character_remove', id: op.id }];
      const patch = prevValues(prev, op.patch, ['sheet', 'id']);
      if (op.patch.look) patch.look = restoreFull(prev.look, after.cast.find((c) => c.id === op.id)?.look);
      return [{ op: 'character', id: op.id, patch }];
    }
    case 'place': {
      const prev = doc.places.find((p) => p.id === op.id);
      if (!prev) return [{ op: 'place_remove', id: op.id }];
      return [{ op: 'place', id: op.id, patch: prevValues(prev, op.patch, ['sheet', 'id']) }];
    }
    case 'character_remove': {
      const index = doc.cast.findIndex((c) => c.id === op.id);
      if (index < 0) return [];
      const restore: DocOp[] = [{ op: 'character', id: op.id, patch: doc.cast[index], index }];
      for (const page of doc.pages)
        for (const panel of page.panels)
          if (panel.castIds.includes(op.id)) restore.push({ op: 'panel', pageId: page.id, id: panel.id, patch: { castIds: panel.castIds } });
      return restore;
    }
    case 'place_remove': {
      const index = doc.places.findIndex((p) => p.id === op.id);
      if (index < 0) return [];
      const restore: DocOp[] = [{ op: 'place', id: op.id, patch: doc.places[index], index }];
      for (const page of doc.pages)
        for (const panel of page.panels)
          if (panel.placeId === op.id) restore.push({ op: 'panel', pageId: page.id, id: panel.id, patch: { placeId: op.id } });
      return restore;
    }
    case 'page': {
      const prev = findPage(doc, op.id);
      return prev ? [{ op: 'page', id: op.id, patch: prevValues(prev, op.patch, ['panels', 'render', 'balloons', 'id']) }] : [];
    }
    case 'panel': {
      const prev = findPage(doc, op.pageId)?.panels.find((p) => p.id === op.id);
      return prev ? [{ op: 'panel', pageId: op.pageId, id: op.id, patch: prevValues(prev, op.patch, ['lines', 'id']) }] : [];
    }
    case 'line': {
      const page = findPage(doc, op.pageId);
      const hit = findLine(page, op.panelId, op.id);
      if (op.patch === null) {
        if (!hit || !page) return [];
        const restore: DocOp[] = [
          { op: 'line', pageId: op.pageId, panelId: op.panelId, id: op.id, patch: hit.line, index: hit.index },
          { op: 'balloons', pageId: op.pageId, balloons: page.balloons }
        ];
        for (const [lang, e] of Object.entries(i18nOf(doc).editions)) {
          if (e.lines[op.id]) restore.push({ op: 'translation', lang, lineId: op.id, patch: e.lines[op.id] });
          if (e.balloons[op.id]) restore.push({ op: 'edition_balloon', lang, lineId: op.id, patch: e.balloons[op.id] });
        }
        return restore;
      }
      if (!hit) return [{ op: 'line', pageId: op.pageId, panelId: op.panelId, id: op.id, patch: null }];
      const restore: DocOp[] = [];
      const plain = prevValues(hit.line, op.patch, ['id', 'style']);
      if (Object.keys(plain).length) restore.push({ op: 'line', pageId: op.pageId, panelId: op.panelId, id: op.id, patch: plain as Partial<Line> });
      if ('style' in op.patch) restore.push({ op: 'line_style', pageId: op.pageId, lineIds: [op.id], mode: 'replace', patch: hit.line.style ?? null });
      return restore;
    }
    case 'line_move': {
      // Back to the panel it came from, at its old position (the panel minus the line is what it was).
      const from = findPage(doc, op.pageId)?.panels.find((p) => p.lines.some((l) => l.id === op.id));
      if (!from) return [];
      return [{ op: 'line_move', pageId: op.pageId, id: op.id, toPanelId: from.id, index: from.lines.findIndex((l) => l.id === op.id) }];
    }
    case 'line_style': {
      const page = findPage(doc, op.pageId);
      if (!page) return [];
      const ids = new Set(op.lineIds);
      const restore: DocOp[] = [];
      for (const panel of page.panels)
        for (const l of panel.lines)
          if (ids.has(l.id)) restore.push({ op: 'line_style', pageId: op.pageId, lineIds: [l.id], mode: 'replace', patch: l.style ?? null });
      return restore;
    }
    case 'letter_style': {
      const prev = letterStyleOf(doc);
      const restore: DocOp[] = [
        { op: 'letter_style', patch: null },
        {
          op: 'letter_style',
          patch: {
            presetId: prev.presetId,
            keepOverrides: true,
            auto: prev.auto ?? null,
            ...(prev.base ? { base: prev.base } : {}),
            ...(prev.kinds ? { kinds: prev.kinds } : {}),
            ...(prev.speakers ? { speakers: prev.speakers } : {}),
            safeMargin: prev.safeMargin ?? null
          }
        }
      ];
      if (prev.auto === undefined) restore.push({ op: 'letter_style', patch: { auto: null } });
      // Saved named styles (PE-LETTER): the reset keeps them, so only the entries this op touched are put back as they
      // were (null deletes one the op added).
      const named = op.patch && typeof op.patch === 'object' ? op.patch.named : undefined;
      if (named && typeof named === 'object') {
        restore.push({ op: 'letter_style', patch: { named: Object.fromEntries(Object.keys(named).map((id) => [id, prev.named?.[id] ?? null])) } });
      }
      return restore;
    }
    case 'balloon':
    case 'balloons': {
      const page = findPage(doc, op.pageId);
      return page ? [{ op: 'balloons', pageId: op.pageId, balloons: page.balloons as Balloon[] }] : [];
    }
    case 'pages_reorder':
      return [{ op: 'pages_reorder', order: doc.pages.map((p) => p.id) }, ...pageCountFix(doc, after)];
    case 'page_insert':
      return [{ op: 'page_delete', id: op.id, deletedAt: 0, purge: true }, ...pageCountFix(doc, after)];
    case 'page_duplicate': {
      const copy = findPage(after, op.newId);
      const restore: DocOp[] = [];
      if (copy) {
        const ids = copy.panels.flatMap((p) => p.lines.map((l) => l.id));
        for (const [lang, e] of Object.entries(i18nOf(after).editions)) {
          for (const id of ids) {
            if (e.lines[id]) restore.push({ op: 'translation', lang, lineId: id, patch: null });
            if (e.balloons[id]) restore.push({ op: 'edition_balloon', lang, lineId: id, patch: null });
          }
        }
      }
      restore.push({ op: 'page_delete', id: op.newId, deletedAt: 0, purge: true });
      return [...restore, ...pageCountFix(doc, after)];
    }
    case 'page_delete': {
      const page = findPage(doc, op.id);
      if (!page) return [];
      const trashed = trashOf(after).some((t) => t.page.id === op.id);
      return trashed ? [{ op: 'page_restore', id: op.id, n: page.n }, ...pageCountFix(doc, after)] : null;
    }
    case 'page_restore': {
      const entry = trashOf(doc).find((t) => t.page.id === op.id);
      return entry ? [{ op: 'page_delete', id: op.id, deletedAt: entry.deletedAt }, ...pageCountFix(doc, after)] : [];
    }
    case 'book':
      return [{ op: 'book', patch: restoreFull(storedBookOf(doc), after.book) }];
    case 'reader':
      return [{ op: 'reader', patch: restoreFull(readerOf(doc), after.reader) }];
    case 'render_use': {
      const was = getRender(doc, op.target);
      const prev = was?.asset?.path;
      if (!prev) return null;
      const back: DocOp = { op: 'render_use', target: op.target, path: prev, at: op.at };
      // The cover comes back as it stood: kept if they had kept it, out of date if it was.
      return [op.target.kind === 'cover' ? { ...back, kept: was.kept === true } : back];
    }
    case 'version_star': {
      // Previous starred state of the first matching entry (every entry with one path shares one flag in practice).
      const all = [
        ...doc.pages.flatMap((p) => p.render.history),
        ...doc.cover.render.history,
        ...doc.cast.flatMap((c) => c.sheet.history),
        ...doc.places.flatMap((p) => p.sheet.history),
        ...doc.style.options.flatMap((o) => o.render.history),
        ...(doc.archive || [])
      ];
      const prev = all.find((v) => v.path === op.path);
      return [{ op: 'version_star', path: op.path, starred: !!prev?.starred }];
    }
    case 'ref_add': {
      // VIS-3: a page's doodles come and go only through the refs route and their pin (never a client ref op).
      if (op.owner?.kind === 'page') return null;
      return [{ op: 'ref_remove', owner: op.owner, path: op.ref.path }];
    }
    case 'ref_remove': {
      // A photo of a handmade book carries its cleanup and flat, which a client cannot write back: removing one is
      // not undoable (the bench asks first). A page's doodle likewise (VIS-3).
      if (op.owner?.kind === 'handmade' || op.owner?.kind === 'page') return null;
      const refs = refsOf(doc, op.owner) || [];
      const index = refs.findIndex((r) => r.path === op.path);
      // A Library look's picture in Style (a Studio Original's crop, a preset's preview; style/mix.ts isLibraryLook):
      // where it came from is server-only, and a client's re-add never carries it, so a plain re-add would come back as
      // the person's own drawing. Not undoable here: the surfaces that take one away bring the look back whole
      // (library_use, free) instead.
      const prov = index >= 0 ? refs[index].provenance?.kind : undefined;
      if (op.owner?.kind === 'style' && (prov === 'original' || prov === 'preset')) return null;
      return index >= 0 ? [{ op: 'ref_add', owner: op.owner, ref: refs[index], index }] : [];
    }
    case 'ref_move': {
      const refs = refsOf(doc, op.owner) || [];
      const index = refs.findIndex((r) => r.path === op.path);
      return index >= 0 ? [{ op: 'ref_move', owner: op.owner, path: op.path, to: index }] : [];
    }
    case 'ref_patch': {
      const refs = refsOf(doc, op.owner) || [];
      const prev = refs.find((r) => r.path === op.path);
      if (!prev) return [];
      const newPath = typeof op.patch.path === 'string' && op.patch.path ? op.patch.path : op.path;
      const patch = prevValues(prev, op.patch);
      if ('path' in op.patch) patch.path = op.path;
      return [{ op: 'ref_patch', owner: op.owner, path: newPath, patch }];
    }
    case 'ref_transfer': {
      const refs = refsOf(doc, op.from) || [];
      const index = refs.findIndex((r) => r.path === op.path);
      return index >= 0 ? [{ op: 'ref_transfer', from: op.to, to: op.from, path: op.path, index }] : [];
    }
    case 'edition': {
      const prev = i18nOf(doc).editions[op.lang];
      if (!prev) return [{ op: 'edition', lang: op.lang, patch: null }];
      if (op.patch !== null) return [{ op: 'edition', lang: op.lang, patch: { register: prev.register } }];
      const restore: DocOp[] = [{ op: 'edition', lang: op.lang, patch: { register: prev.register } }];
      // Client-patchable per-line restores (contract §6; the batch 'translations' op is server-only).
      for (const [lineId, t] of Object.entries(prev.lines)) restore.push({ op: 'translation', lang: op.lang, lineId, patch: t });
      if (prev.cover?.title) restore.push({ op: 'edition_text', lang: op.lang, field: 'cover.title', value: prev.cover.title });
      if (prev.cover?.tagline) restore.push({ op: 'edition_text', lang: op.lang, field: 'cover.tagline', value: prev.cover.tagline });
      if (prev.brief?.title) restore.push({ op: 'edition_text', lang: op.lang, field: 'brief.title', value: prev.brief.title });
      if (prev.brief?.logline) restore.push({ op: 'edition_text', lang: op.lang, field: 'brief.logline', value: prev.brief.logline });
      for (const [lineId, b] of Object.entries(prev.balloons)) restore.push({ op: 'edition_balloon', lang: op.lang, lineId, patch: b });
      return restore;
    }
    case 'translation': {
      const prev = i18nOf(doc).editions[op.lang]?.lines[op.lineId];
      const now = i18nOf(after).editions[op.lang]?.lines[op.lineId];
      return [{ op: 'translation', lang: op.lang, lineId: op.lineId, patch: prev ? (restoreFull(prev, now) as never) : null }];
    }
    case 'edition_text': {
      const e = i18nOf(doc).editions[op.lang];
      const [group, key] = op.field.split('.') as ['cover' | 'brief', string];
      const prev = (e?.[group] as Record<string, never> | undefined)?.[key];
      return [{ op: 'edition_text', lang: op.lang, field: op.field, value: prev ?? null }];
    }
    case 'edition_balloon': {
      const prev = i18nOf(doc).editions[op.lang]?.balloons[op.lineId];
      const now = i18nOf(after).editions[op.lang]?.balloons[op.lineId];
      return [{ op: 'edition_balloon', lang: op.lang, lineId: op.lineId, patch: prev ? (restoreFull(prev, now) as never) : null }];
    }
    // --- Ship 2 (K2a) ---
    case 'page_frames':
    case 'page_cuts':
    case 'panels_order':
    case 'panel_add':
    case 'panel_remove':
    case 'layer':
    case 'continuity':
    case 'scene':
    case 'consistency':
    case 'finding':
      return invertShip2(doc, op, after);
    // --- Pro Edit (PE-0) ---
    case 'motion':
    case 'page_motion':
      return invertMotion(doc, op, after);
    case 'glossary_term': {
      const prev = i18nOf(doc).glossary.find((t) => t.id === op.id);
      if (!prev) return [{ op: 'glossary_term', id: op.id, patch: null }];
      const now = i18nOf(after).glossary.find((t) => t.id === op.id);
      if (!now) {
        // Deleted: re-create (appended; glossary order is presentation-only).
        return [{ op: 'glossary_term', id: op.id, patch: prev }];
      }
      const patch = restoreFull(prev, now);
      patch.forms = restoreFull(prev.forms, now.forms);
      return [{ op: 'glossary_term', id: op.id, patch: patch as never }];
    }
    // --- Handmade Books ---
    case 'handmade_order':
    case 'handmade_role':
    case 'handmade_recipe':
    case 'handmade_line':
    case 'handmade_choices':
    case 'handmade_gap':
    case 'handmade_figure':
    case 'handmade_pick':
    case 'handmade_pilot':
    case 'handmade_share':
      return invertHandmadeOp(doc, op);
    // --- Your drawings lead ---
    case 'style_lead':
    case 'style_sample':
    case 'style_trait':
    case 'style_tune':
    case 'style_look':
    case 'style_mix':
      return invertStyleOp(doc, op);
    // --- Composed pages ---
    case 'page_composition':
      return invertCompositionOp(doc, op);
    case 'page_design':
      return invertDesignOp(doc, op);
    // --- Reshape the book: the same op back, saying what the comic was ---
    case 'pages_flow':
      return [pagesFlowOp(after, doc)];
    default:
      return null;
  }
};

/** Ops that, applied after `ops` (on applyOps(before, ops)), restore `before` for every CLIENT-PATCHABLE op.
 *  Non-patchable ops in `ops` (message, render, spend…) get no inverse and are ignored.
 *  Computed op by op against the evolving doc, returned in reverse order. Pure. */
export function inverseOps(before: ComicDoc, ops: DocOp[]): DocOp[] {
  let cur = before;
  const groups: DocOp[][] = [];
  for (const op of ops) {
    const inv = invertOne(cur, op);
    if (inv && inv.length) groups.push(inv);
    cur = applyOp(cur, op);
  }
  return groups.reverse().flat();
}

/** True when every patchable op in the batch can be undone exactly (render_use without a previous asset,
 *  purged page deletes and non-patchable ops cannot). */
export function isUndoable(before: ComicDoc, ops: DocOp[]): boolean {
  let cur = before;
  for (const op of ops) {
    if (!CLIENT_PATCHABLE_OPS.has(op.op)) return false;
    if (invertOne(cur, op) === null) return false;
    cur = applyOp(cur, op);
  }
  return true;
}

const LABELS: Partial<Record<DocOp['op'], [string, string?]>> = {
  brief: ['edit the story details'],
  note_add: ['add a note'],
  format: ['change the format'],
  settings: ['change settings'],
  source: ['edit the script'],
  style: ['change the style'],
  character: ['edit a character', 'edit {n} characters'],
  character_remove: ['remove a character', 'remove {n} characters'],
  place: ['edit a place', 'edit {n} places'],
  place_remove: ['remove a place', 'remove {n} places'],
  page: ['edit a page', 'edit {n} pages'],
  panel: ['edit a panel', 'edit {n} panels'],
  line: ['edit a line', 'edit {n} lines'],
  line_move: ['move a line to another panel', 'move {n} lines to other panels'],
  balloons: ['rearrange balloons'],
  balloon: ['move a balloon', 'move {n} balloons'],
  cover: ['edit the cover'],
  release: ['change the link card'],
  release_extras: ['change the Extras'],
  release_print: ['change the print choices'],
  collection: ['change the collection'],
  plan_status: ['change the plan status'],
  letter_style: ['change the lettering style'],
  pages_reorder: ['reorder pages'],
  page_insert: ['add a page', 'add {n} pages'],
  page_duplicate: ['duplicate a page', 'duplicate {n} pages'],
  page_delete: ['delete a page', 'delete {n} pages'],
  page_restore: ['restore a page', 'restore {n} pages'],
  pages_flow: ['change the format'],
  book: ['change book pages'],
  reader: ['change reader options'],
  render_use: ['switch versions'],
  version_star: ['star a version'],
  ref_add: ['add a reference', 'add {n} references'],
  ref_patch: ['edit a reference', 'edit {n} references'],
  ref_move: ['reorder references'],
  ref_remove: ['remove a reference', 'remove {n} references'],
  ref_transfer: ['move a reference', 'move {n} references'],
  edition: ['change a language edition'],
  translation: ['edit a translation', 'edit {n} translations'],
  edition_text: ['edit a translated title'],
  edition_balloon: ['move a translated balloon', 'move {n} translated balloons'],
  glossary_term: ['edit the glossary'],
  // --- Ship 2 (K2a) ---
  page_frames: ['rearrange the panels', 'rearrange the panels on {n} pages'],
  page_cuts: ['adjust the panel cuts'],
  panels_order: ['reorder panels'],
  panel_add: ['add a panel', 'add {n} panels'],
  panel_remove: ['delete a panel', 'delete {n} panels'],
  layer: ['edit an overlay', 'edit {n} overlays'],
  continuity: ['edit continuity', 'edit continuity on {n} pages'],
  scene: ['edit a scene', 'edit {n} scenes'],
  consistency: ['change consistency settings'],
  // Neutral: a finding op both dismisses a check and brings one back.
  finding: ['change a check', 'change {n} checks'],
  // --- Pro Edit (PE-0) ---
  motion: ['change an animation', 'change {n} animations'],
  page_motion: ['change the page animation'],
  // --- Handmade Books ---
  handmade_order: ['reorder the book’s pages'],
  handmade_role: ['change the cover photo'],
  handmade_recipe: ['change a page’s corners', 'change {n} pages’ corners'],
  handmade_line: ['fix a line of the book', 'fix {n} lines of the book'],
  handmade_choices: ['change how the words are kept'],
  handmade_gap: ['answer a missing page']
};

/** Human label for an undo entry ("restyle 3 balloons", "move page 4"). */
export function describeOps(ops: DocOp[]): string {
  const relevant = ops.filter((o) => o && INVERTIBLE_OPS.has(o.op));
  if (!relevant.length) return 'change';
  const kinds = [...new Set(relevant.map((o) => o.op))];
  if (kinds.length === 1 && kinds[0] === 'line_style') {
    const n = new Set(relevant.flatMap((o) => (o.op === 'line_style' ? o.lineIds : []))).size;
    return n === 1 ? 'restyle a balloon' : `restyle ${n} balloons`;
  }
  if (kinds.length === 1 && kinds[0] === 'page_delete' && relevant.length === 1) return 'delete a page';
  if (kinds.length === 1) {
    const [one, many] = LABELS[kinds[0]] || ['edit'];
    return relevant.length > 1 && many ? many.replace('{n}', String(relevant.length)) : one;
  }
  const [first] = LABELS[relevant[0].op] || ['edit'];
  return `${first} and ${relevant.length - 1} more ${relevant.length - 1 === 1 ? 'change' : 'changes'}`;
}

// ── Wire helpers (the studio's undo stack, components/comicstudio/useUndo.ts, and the work receipts, receipt.ts) ──

/**
 * Ops the server accepts in a client patch. `translations` (server-only) — which inverseOps emits
 * when an edition removal is undone — becomes the equivalent per-line `translation` ops.
 */
export const sendableOps = (ops: readonly DocOp[]): DocOp[] => {
  const out: DocOp[] = [];
  for (const op of ops) {
    if (!op || typeof op !== 'object') continue;
    if (op.op === 'translations') {
      for (const [lineId, t] of Object.entries(op.lines || {})) if (t) out.push({ op: 'translation', lang: op.lang, lineId, patch: t });
      continue;
    }
    if (CLIENT_PATCHABLE_OPS.has(op.op)) out.push(op);
  }
  return out;
};

const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);
const SHALLOW_TARGET: Partial<Record<DocOp['op'], (op: Rec) => string>> = {
  brief: () => '',
  format: () => '',
  settings: () => '',
  source: () => '',
  style: () => '',
  cover: () => '',
  book: () => '',
  reader: () => '',
  page: (o) => String(o.id),
  panel: (o) => `${o.pageId}/${o.id}`
};

/** Identity of an op for compaction: two adjacent ops with the same key can merge exactly. */
const compactKey = (op: DocOp): string | null => {
  const o = op as unknown as Rec;
  switch (op.op) {
    case 'balloons':
      return `balloons:${op.pageId}`;
    case 'pages_reorder':
    case 'plan_status':
      return op.op;
    case 'line_style':
      return op.mode === 'replace' && op.lineIds.length === 1 ? `line_style:${op.pageId}:${op.lineIds[0]}` : null;
    case 'balloon':
      return isRec(op.patch) && !('locked' in op.patch) ? `balloon:${op.pageId}:${op.lineId}` : null;
    case 'line':
      return isRec(op.patch) && !('style' in op.patch) && op.index === undefined ? `line:${op.pageId}:${op.panelId}:${op.id}` : null;
    case 'edition_balloon':
      return isRec(op.patch) ? `edition_balloon:${op.lang}:${op.lineId}` : null;
    default: {
      const target = SHALLOW_TARGET[op.op];
      return target && isRec(o.patch) ? `${op.op}:${target(o)}` : null;
    }
  }
};

/** Replace-type ops: the later one fully wins. Everything else with a key is a shallow merge. */
const REPLACES = new Set<DocOp['op']>(['balloons', 'pages_reorder', 'plan_status', 'line_style']);

/**
 * Merge ADJACENT ops on the same target when applying the merged op is exactly the same as
 * applying both (replace ops: keep the later; shallow patches: union, later keys win).
 * A 300-tick slider scrub becomes one op instead of 300.
 */
export const compactOps = (ops: readonly DocOp[]): DocOp[] => {
  const out: DocOp[] = [];
  let lastKey: string | null = null;
  for (const op of ops) {
    const key = compactKey(op);
    if (key !== null && key === lastKey && out.length) {
      const prev = out[out.length - 1];
      out[out.length - 1] = REPLACES.has(op.op)
        ? op
        : ({ ...op, patch: { ...((prev as unknown as Rec).patch as Rec), ...((op as unknown as Rec).patch as Rec) } } as DocOp);
    } else {
      out.push(op);
    }
    lastKey = key;
  }
  return out;
};

/** Wire equality (R4): null ≡ unset; reference-equal subtrees short-circuit (cheap on immutable docs). */
export const sameWire = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (a === null || a === undefined || b === null || b === undefined) return (a ?? null) === (b ?? null);
  if (typeof a !== 'object' || typeof b !== 'object') return Number.isNaN(a) && Number.isNaN(b);
  const arrA = Array.isArray(a);
  if (arrA !== Array.isArray(b)) return false;
  if (arrA) {
    const x = a as unknown[];
    const y = b as unknown[];
    return x.length === y.length && x.every((v, i) => sameWire(v, y[i]));
  }
  const x = a as Rec;
  const y = b as Rec;
  for (const k of Object.keys(x)) if (!sameWire(x[k], y[k])) return false;
  for (const k of Object.keys(y)) if (!(k in x) && !sameWire(undefined, y[k])) return false;
  return true;
};

/** True when applying `ops` to `doc` would change nothing (target gone, or already in that state). */
export const isNoopOn = (doc: ComicDoc, ops: readonly DocOp[]): boolean => {
  if (!ops.length) return true;
  const next = ops.reduce((d, op) => applyOp(d, op), doc);
  return next === doc || sameWire({ ...next, updatedAt: 0 }, { ...doc, updatedAt: 0 });
};

const isDrawing = (r: { status?: unknown } | undefined): boolean => !!r && (r.status === 'queued' || r.status === 'rendering');

/**
 * True when `ops` touch an image that is queued or drawing right now (applyOp leaves `render_use`,
 * `page_delete` and `page_duplicate` alone while the target is busy, and the server answers 409).
 * Such an entry is not "gone": it applies once the drawing finishes, so it must not be skipped.
 */
export const waitsOnDrawing = (doc: ComicDoc, ops: readonly DocOp[]): boolean =>
  ops.some((op) => {
    switch (op?.op) {
      case 'render_use':
        return !!op.target && typeof op.target === 'object' && isDrawing(getRender(doc, op.target));
      case 'page_delete':
      case 'page_duplicate':
        return isDrawing(doc.pages.find((p) => p.id === op.id)?.render);
      default:
        return false;
    }
  });

/**
 * True when `ops` move the book's panels between pages (pages_flow) and the book is not the one they were made for any
 * more: a page or a panel added since, a page drawn or lettered since. They change nothing then, and unlike a step whose
 * target is gone, that has to be said: skipping it would undo something older in its place.
 */
export const flowOutdated = (doc: ComicDoc, ops: readonly DocOp[]): boolean => {
  if (!ops.some((op) => op?.op === 'pages_flow')) return false;
  let cur = doc;
  for (const op of ops) {
    if (op?.op === 'pages_flow' && flowRefused(cur, op)) return true;
    cur = applyOp(cur, op);
  }
  return false;
};

// ── VIS-2: undo of what the server commits for the person ────────────────────

/** What a paid take's Undo says after "Undid: …" (docs/features/direct.md § Undo). */
export const PAID_TAKE_UNDO_NOTE = 'The new take stays in Versions; what was spent stays spent.';

/** Ops a server action may carry beside its edit without making the Undo partial: the chat's own record. */
const UNDO_BOOKKEEPING: ReadonlySet<DocOp['op']> = new Set<DocOp['op']>(['message', 'message_patch']);

/**
 * The `undo` an ops event carries (events.ts OpsUndo), or null when the change can't be undone exactly. `want: true`
 * inverts the batch: every client-patchable op must invert exactly and everything else must be bookkeeping (a message,
 * a card stamp, a free ledger line). `want: {forward, inverse}` names the exact pair (a fit, a paid take): every op in
 * both must be client-patchable. Pure; the server calls it before applying `ops`.
 */
export function undoOfCommit(
  before: ComicDoc,
  ops: readonly DocOp[],
  want: true | { forward: DocOp[]; inverse: DocOp[]; note?: string },
  label: string
): import('./events.js').OpsUndo | null {
  const name = label.trim().slice(0, 80);
  if (!name) return null;
  if (want !== true) {
    const ok = (list: readonly DocOp[]) => list.length > 0 && list.every((op) => !!op && CLIENT_PATCHABLE_OPS.has(op.op));
    if (!ok(want.forward) || !ok(want.inverse)) return null;
    return { label: name, forward: [...want.forward], inverse: [...want.inverse], ...(want.note ? { note: want.note } : {}) };
  }
  let cur = before;
  let patchable = 0;
  for (const op of ops) {
    if (CLIENT_PATCHABLE_OPS.has(op.op)) {
      if (!isUndoable(cur, [op])) return null;
      patchable += 1;
    } else if (!UNDO_BOOKKEEPING.has(op.op) && !(op.op === 'spend' && !(op.entry.usd > 0))) return null;
    cur = applyOp(cur, op);
  }
  if (!patchable) return null;
  const inverse = sendableOps(inverseOps(before, ops.filter((op) => CLIENT_PATCHABLE_OPS.has(op.op))));
  if (!inverse.length || inverse.some((op) => !CLIENT_PATCHABLE_OPS.has(op.op))) return null;
  return { label: name };
}

/**
 * A server-named render_use pair (a paid take, a fit) still applies only while the drawing it switches FROM is on
 * screen: an undo needs the forward's drawing current, a redo the inverse's. After a later drawing landed (a page
 * redraw with no undo of its own), replaying the pair would silently throw that drawing off the page.
 */
export const renderPairCurrent = (doc: ComicDoc, entry: { forward: readonly DocOp[]; inverse: readonly DocOp[] }, dir: 'undo' | 'redo'): boolean =>
  (dir === 'undo' ? entry.forward : entry.inverse).every((op) => op?.op !== 'render_use' || getRender(doc, op.target)?.asset?.path === op.path);
