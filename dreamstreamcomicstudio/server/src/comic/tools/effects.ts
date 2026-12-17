// Director tool group "effects" (fn-effects; docs/features/pro-edit.md § Effects for everyone). Saying "make it rain on
// page 3" does what a tap in the Effects drawer does: the same tiles and the same ops (shared/comic/assets/effects.ts).
// Offered on a turn about effects or sound words (EFFECT_HINT_RE) when the book has a drawn page; every other turn's
// toolset and prompt are exactly what they were.
//
//   add_effect {pages, effect, panel?, whole_page?}
//                       FREE — an effect over drawn art, kept in its panel: weather without a panel goes in every panel
//                       of the page, other effects take the panel named (a one-panel page needs none), whole_page puts
//                       one over the page. Undrawn pages are named and left alone; an effect already there is kept.
//   remove_effects {pages, panel?, effect?}
//                       FREE — the effects on those pages (one panel, one kind, or all of them). A locked effect
//                       (Pro Layers) stays, named, as the drawer and the handles keep it.
//   add_sound_word {page, panel?, word, look?}
//                       FREE — a sound word (an sfx line in one of the base faces) placed in the panel; overlay
//                       lettering only (painted-in lettering needs a redraw, which is paid and not this tool).
// Each tool commits through the conflict guard with origin 'director' (an edit the person made meanwhile wins), so the
// reply's work receipt words it ("Added rain") with its own Undo. Nothing is redrawn, nothing spends, no page goes out
// of date.

import { type ComicDoc, type Page, type PageLayer } from '../../../../shared/comic/doc.js';
import { applyOps, type DocOp } from '../../../../shared/comic/ops.js';
import { sfxStyleOf } from '../../../../shared/comic/lettering/sfxCatalog.js';
import {
  EFFECT_HINT_RE,
  EFFECT_TILES,
  SOUND_FACES,
  SOUND_WORD_MAX,
  effectNameOf,
  effectTileByWords,
  effectTileOf,
  effectTileOps,
  effectsCanGoOn,
  effectsOn,
  isSoundFace,
  removeEffectOps,
  soundWordOps,
  tileOfLayer,
  type EffectTile
} from '../../../../shared/comic/assets/effects.js';
import { defineTool, toolArgError, type DirectorTool, type ToolGroup } from '../extensions.js';
import type { DirectorTurn } from '../tools.js';
import type { StudioContext } from '../types.js';
import { commitGuarded } from './lettering.js';

/** The group's prompt rule (only while it is offered). */
export const EFFECTS_RULE =
  'EFFECTS: rain, snow, petals, sparkles, speed lines, focus lines, a burst, shock rings, sweat, hearts, anger marks, a torn-paper edge and sound words (BOOM, WHOOSH, KRAK, or theirs) are FREE overlays on drawn art: add_effect, remove_effects, add_sound_word. Use them, never a redraw or edit_page, unless the person asks for the effect painted into the art itself; then quote the redraw as usual. Weather fills every panel of the page unless they name one; the others go in the panel they name. Say what you added in one short clause; Undo is on the receipt.';

const int = (v: unknown): number | undefined => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) ? n : undefined;
};
const intList = (v: unknown): number[] => {
  const list = Array.isArray(v) ? v.map(int) : [int(v)];
  return [...new Set(list.filter((n): n is number => n !== undefined))].slice(0, 40);
};
/** Drawn, with art its owner may see (the Effects button's own test): anything else is named and left alone. */
const drawn = (page: Page): boolean => effectsCanGoOn(page);
const hasDrawnPage = (doc: ComicDoc): boolean => doc.pages.some(drawn);
const lower = (s: string): string => (s ? s[0].toLowerCase() + s.slice(1) : s);
const cap = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);
const list = (words: readonly string[]): string => (words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const panelWords = (ns: readonly number[]): string => (ns.length === 1 ? `panel ${ns[0]}` : `panels ${list(ns.map(String))}`);
/** An effect by name and place ("rain in page 2 panel 1"). */
const effectWhere = (page: Page, l: PageLayer): string => `${lower(effectNameOf(l))} in page ${page.n}${l.clip ? ` panel ${page.panels.find((p) => p.id === l.clip)?.n ?? '?'}` : ''}`;

/** The tile an argument names: its id, or the words for it ("rainy"). */
const tileArg = (v: unknown): EffectTile | undefined => effectTileOf(v) ?? (typeof v === 'string' ? effectTileByWords(v) : undefined);
const TILE_IDS = EFFECT_TILES.map((t) => t.id);

/** The pages named, in order; a missing number throws with the range. */
const pagesArg = (doc: ComicDoc, args: Record<string, unknown>): Page[] => {
  const ns = intList(args.pages ?? args.page);
  if (!ns.length) throw toolArgError('Pass the page number(s).');
  const missing = ns.filter((n) => !doc.pages.some((p) => p.n === n));
  if (missing.length) throw toolArgError(doc.pages.length ? `This comic has pages 1–${doc.pages.length}.` : 'This comic has no pages yet.');
  return ns.map((n) => doc.pages.find((p) => p.n === n)!);
};

/** Where each effect goes: one panel by number, every panel (weather), the page, or the page's only panel. */
const targetsOf = (page: Page, tile: EffectTile, args: Record<string, unknown>): ({ panelId: string; n: number } | 'page')[] => {
  if (args.whole_page === true) return ['page'];
  const n = int(args.panel);
  if (n !== undefined) {
    const panel = page.panels.find((p) => p.n === n);
    if (!panel) throw toolArgError(`Page ${page.n} has panels 1–${page.panels.length}.`);
    return [{ panelId: panel.id, n: panel.n }];
  }
  if (tile.group === 'weather' || page.panels.length === 1) return page.panels.map((p) => ({ panelId: p.id, n: p.n }));
  throw toolArgError(`Which panel of page ${page.n} gets ${lower(tile.name)}? It has panels 1–${page.panels.length}.`);
};

export function addEffectTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return defineTool(
    'add_effect',
    'free',
    'Add a FREE effect over drawn art, kept in its panel: rain, snow, petals, sparkles, speed lines, focus lines, burst, shock rings, sweat, hearts, anger marks, torn paper. Nothing is redrawn.',
    {
      type: 'object',
      properties: {
        pages: { type: 'array', items: { type: 'integer' }, description: 'Page numbers.' },
        effect: { type: 'string', enum: TILE_IDS },
        panel: { type: 'integer', description: 'The panel. Weather without one fills every panel of the page.' },
        whole_page: { type: 'boolean', description: 'One effect over the whole page (a torn-paper edge round it).' }
      },
      required: ['pages', 'effect']
    },
    (args) => {
      const doc = ctx.session.doc;
      const tile = tileArg(args.effect);
      if (!tile) throw toolArgError(`Pass one of: ${TILE_IDS.join(', ')}.`);
      const pages = pagesArg(doc, args);
      // Left alone: a page not drawn yet, or one whose art the safety check holds back (said apart: it IS drawn).
      const held = pages.filter((p) => !drawn(p) && p.render.status === 'ready' && !!p.render.asset?.path).map((p) => p.n);
      const undrawn = pages.filter((p) => !drawn(p) && !held.includes(p.n)).map((p) => p.n);
      const ops: DocOp[] = [];
      const added = new Map<number, number[] | 'page'>();
      const already: string[] = [];
      /** Each refusal once, with where it applied ("A page holds up to 12 effects — remove one first. (page 2 panels 3 and 4)"). */
      const refused = new Map<string, string[]>();
      let working = doc;
      for (const page of pages.filter(drawn)) {
        for (const target of targetsOf(page, tile, args)) {
          const now = working.pages.find((p) => p.id === page.id)!;
          const there = effectsOn(now, target === 'page' ? null : target.panelId).some((l) => tileOfLayer(l)?.id === tile.id);
          const where = target === 'page' ? `page ${page.n}` : `page ${page.n} panel ${target.n}`;
          if (there) {
            already.push(where);
            continue;
          }
          const r = effectTileOps(working, now, tile.id, target === 'page' ? 'page' : { panelId: target.panelId });
          if (!r.ok) {
            refused.set(r.reason, [...(refused.get(r.reason) ?? []), where]);
            continue;
          }
          ops.push(...r.ops);
          working = applyOps(working, r.ops);
          const prev = added.get(page.n);
          added.set(page.n, target === 'page' ? 'page' : [...(prev && prev !== 'page' ? prev : []), target.n]);
        }
      }
      const notes = [
        undrawn.length ? `${undrawn.length === 1 ? `Page ${undrawn[0]} isn't` : `Pages ${list(undrawn.map(String))} aren't`} drawn yet, so ${undrawn.length === 1 ? 'it was' : 'they were'} left alone (effects go over drawn art).` : '',
        held.length ? `The art on ${held.length === 1 ? `page ${held[0]} is` : `pages ${list(held.map(String))} is`} held back by the safety check, so ${held.length === 1 ? 'it was' : 'they were'} left alone.` : '',
        already.length ? `${cap(list(already))} already ${already.length === 1 ? 'has' : 'have'} ${lower(tile.name)}.` : '',
        ...[...refused].map(([reason, wheres]) => `${reason} (${list(wheres)})`)
      ].filter(Boolean);
      if (!ops.length) return notes.join(' ') || 'Nothing to add.';
      const g = commitGuarded(ctx, turn, ops, `Add ${lower(tile.name)}`);
      if (!g.allowed.length) return [g.note, ...notes].filter(Boolean).join(' ');
      const where = [...added].map(([n, at]) => (at === 'page' ? `all of page ${n}` : `page ${n} (${panelWords(at)})`));
      return [`Added ${lower(tile.name)} to ${list(where)}. Free — nothing is redrawn; Undo is on the receipt.`, ...notes, g.note].filter(Boolean).join(' ');
    }
  );
}

export function removeEffectsTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return defineTool(
    'remove_effects',
    'free',
    'Remove effects (FREE) from pages: all of them, one panel’s, or one kind.',
    {
      type: 'object',
      properties: {
        pages: { type: 'array', items: { type: 'integer' }, description: 'Page numbers.' },
        panel: { type: 'integer', description: 'Only this panel’s effects.' },
        effect: { type: 'string', enum: TILE_IDS, description: 'Only this kind.' }
      },
      required: ['pages']
    },
    (args) => {
      const doc = ctx.session.doc;
      const pages = pagesArg(doc, args);
      const tile = args.effect === undefined || args.effect === null || args.effect === '' ? undefined : tileArg(args.effect);
      if (args.effect !== undefined && args.effect !== null && args.effect !== '' && !tile) throw toolArgError(`Pass one of: ${TILE_IDS.join(', ')}.`);
      const panelN = int(args.panel);
      const ops: DocOp[] = [];
      const gone: string[] = [];
      /** Locked effects (Pro Layers: "so it stays put"): kept, as the drawer's Remove and the handles keep them. */
      const kept: string[] = [];
      for (const page of pages) {
        const panel = panelN === undefined ? undefined : page.panels.find((p) => p.n === panelN);
        if (panelN !== undefined && !panel) throw toolArgError(`Page ${page.n} has panels 1–${page.panels.length}.`);
        const layers = effectsOn(page, panel ? panel.id : undefined).filter((l) => !tile || tileOfLayer(l)?.id === tile.id);
        const free = layers.filter((l) => !l.locked);
        kept.push(...layers.filter((l) => l.locked).map((l) => effectWhere(page, l)));
        ops.push(...removeEffectOps(page, free.map((l) => l.id)));
        if (free.length) gone.push(`page ${page.n}`);
      }
      const keptNote = kept.length
        ? `${cap(list(kept))} ${kept.length === 1 ? 'is locked, so it stayed. Unlock it' : 'are locked, so they stayed. Unlock them'} in Layers to remove ${kept.length === 1 ? 'it' : 'them'}.`
        : '';
      if (!ops.length && keptNote) return keptNote;
      if (!ops.length) {
        const what = tile ? lower(tile.name) : 'effects';
        const have = pages.flatMap((p) => effectsOn(p).map((l) => `${effectNameOf(l)} (page ${p.n}${l.clip ? ` panel ${p.panels.find((pn) => pn.id === l.clip)?.n ?? '?'}` : ''})`));
        return `No ${what} there${panelN !== undefined ? ` in panel ${panelN}` : ''}.${have.length ? ` On ${pages.length === 1 ? 'that page' : 'those pages'}: ${have.slice(0, 8).join(', ')}.` : ''}`;
      }
      const g = commitGuarded(ctx, turn, ops, tile ? `Remove ${lower(tile.name)}` : 'Remove effects');
      if (!g.allowed.length) return [g.note, keptNote].filter(Boolean).join(' ');
      const n = g.allowed.length;
      return [`Removed ${n === 1 ? (tile ? lower(tile.name) : 'one effect') : `${n} effects`} from ${list(gone)}. Free; Undo is on the receipt.`, keptNote, g.note].filter(Boolean).join(' ');
    }
  );
}

export function addSoundWordTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return defineTool(
    'add_sound_word',
    'free',
    `Add a FREE sound word (BOOM!, WHOOSH, KRAK! or theirs, ≤ ${SOUND_WORD_MAX} characters) to a panel, in one of the sound-effect looks. Overlay lettering only.`,
    {
      type: 'object',
      properties: {
        page: { type: 'integer' },
        panel: { type: 'integer', description: 'Needed when the page has more than one panel.' },
        word: { type: 'string', description: 'The sound, exactly as it should read.' },
        look: { type: 'string', enum: [...SOUND_FACES] }
      },
      required: ['page', 'word']
    },
    (args) => {
      const doc = ctx.session.doc;
      const [page] = pagesArg(doc, { pages: args.page });
      const panelN = int(args.panel);
      const panel = panelN !== undefined ? page.panels.find((p) => p.n === panelN) : page.panels.length === 1 ? page.panels[0] : undefined;
      if (!panel) throw toolArgError(panelN === undefined ? `Which panel of page ${page.n}? It has panels 1–${page.panels.length}.` : `Page ${page.n} has panels 1–${page.panels.length}.`);
      // The rule add_effect and the drawer follow: a page not drawn yet, or one whose art the safety check holds back
      // (said apart: it IS drawn), is named and left alone.
      if (!drawn(page)) {
        return page.render.status === 'ready' && !!page.render.asset?.path
          ? `The art on page ${page.n} is held back by the safety check, so it was left alone.`
          : `Page ${page.n} isn't drawn yet, so it was left alone (sound words go over drawn art).`;
      }
      const look = isSoundFace(args.look) ? args.look : 'filled_stroke';
      const r = soundWordOps(doc, page, panel.id, String(args.word ?? ''), look);
      if (!r.ok) return doc.format.lettering === 'in_art' ? `${r.reason} Painting a sound word into the art itself needs a redraw (paid).` : r.reason;
      const g = commitGuarded(ctx, turn, r.ops, r.label);
      if (!g.allowed.length) return g.note;
      const line = r.ops[0];
      const word = line.op === 'line' ? line.patch?.text ?? '' : '';
      return [`Added “${word}” to page ${page.n} panel ${panel.n} (${sfxStyleOf(look).label}). Free; it moves like any balloon and Undo is on the receipt.`, g.note].filter(Boolean).join(' ');
    }
  );
}

/** The effects on the book, by page and panel (the summary line while the group is offered). */
export const effectsSummaryLines = (doc: ComicDoc): string[] => {
  const where = (page: Page, l: PageLayer) => `p${page.n}${l.clip ? ` panel ${page.panels.find((p) => p.id === l.clip)?.n ?? '?'}` : ''} ${effectNameOf(l)}`;
  const all = [...doc.pages].sort((a, b) => a.n - b.n).flatMap((p) => effectsOn(p).map((l) => where(p, l)));
  if (!all.length) return ['Effects: none yet'];
  return [`Effects: ${all.slice(0, 16).join(', ')}${all.length > 16 ? ` (+${all.length - 16} more)` : ''}`];
};

/** A turn about effects or sound words on a book with a drawn page. */
const effectsTurn = (doc: ComicDoc, text: string): boolean => hasDrawnPage(doc) && EFFECT_HINT_RE.test(text);

export const effectsToolGroup: ToolGroup = {
  id: 'effects',
  priority: 42,
  when: (ctx, turn) => effectsTurn(ctx.session.doc, turn.userText || ''),
  tools: (ctx, turn) => [addEffectTool(ctx, turn), removeEffectsTool(ctx, turn), addSoundWordTool(ctx, turn)],
  promptRules: () => EFFECTS_RULE,
  summaryLines: (doc) => (hasDrawnPage(doc) ? effectsSummaryLines(doc) : []),
  activity: {
    add_effect: 'Adding an effect',
    remove_effects: 'Removing effects',
    add_sound_word: 'Adding a sound word'
  }
};
