// USER-SET (VIS-1; docs/features/direct.md § The Director keeps your picks): what the person chose for a panel in the
// Panel sheet stays theirs. Pure (the caller logs).
//
//   camera  shot, angle and the direction's lens
//   mood    the panel's mood and the direction's light
//   people  who is in the panel (castIds) and how each acts (the direction's cast and off-panel voices)
//
// respectUserSet keeps those fields on a Director `panel` or `page_panels` op aimed at a panel the turn did not name
// (the person's focus — the editor's selected panels or panel — or words like "page 3 panel 2", "panel 2 on page 3", or
// "panel 2" with one page named in the same words ("On page 3, make panel 2 a close-up"), a page in focus or a one-page
// book). A turn that names the panel may change them. The Director's direct_panel (tools/direct.ts) reads the same
// function, so what it says it changed is what this guard lets through. carryUserSet is the writer's re-plan
// merge: a rewritten page keeps the person's fields on the same-numbered panel (writer.ts normalizePlan).
// userSetLine is the Director summary's one line, so it knows what not to touch.

import type { ComicDoc, Page, Panel, PanelDirection, PanelUserSet } from '../../../../shared/comic/doc.js';
import type { DocOp } from '../../../../shared/comic/ops.js';
import type { StudioFocus } from '../../../../shared/comic/events.js';

/** The turn a Director commit belongs to: the person's words and what they had selected. */
export interface UserSetTurn {
  text?: string;
  focus?: StudioFocus;
}

const PAGE_PANEL = /\bpage\s*(\d{1,3})\s*,?\s*panel\s*(\d{1,2})\b/gi;
const PANEL_PAGE = /\bpanel\s*(\d{1,2})\s*(?:on|of|in)\s*page\s*(\d{1,3})\b/gi;
const PANEL_ALONE = /\bpanel\s*(\d{1,2})\b/gi;
const PAGE_ALONE = /\bpage\s*(\d{1,3})\b/gi;

/** The panels a turn names (ids): its focus, then "page 3 panel 2", "panel 2 on page 3", then "panel 2" on the one page the
 *  words name ("On page 3, make panel 2 a close-up"), else on the focused page or a one-page book. */
export function targetedPanelIds(doc: Pick<ComicDoc, 'pages'>, turn: UserSetTurn | null | undefined): Set<string> {
  const out = new Set<string>();
  if (!turn) return out;
  const pageByN = (n: number): Page | undefined => doc.pages.find((p) => p.n === n);
  const add = (page: Page | undefined, n: number) => {
    const panel = page?.panels.find((p) => p.n === n);
    if (panel) out.add(panel.id);
  };
  const focus = turn.focus;
  const focusPage = focus?.pageId ? doc.pages.find((p) => p.id === focus.pageId) : undefined;
  for (const id of focus?.panelIds ?? []) if (focusPage?.panels.some((p) => p.id === id)) out.add(id);
  if (focusPage && typeof focus?.panelN === 'number') add(focusPage, focus.panelN);
  const text = typeof turn.text === 'string' ? turn.text.slice(0, 4000) : '';
  if (!text) return out;
  let named = false;
  for (const m of text.matchAll(PAGE_PANEL)) {
    add(pageByN(Number(m[1])), Number(m[2]));
    named = true;
  }
  for (const m of text.matchAll(PANEL_PAGE)) {
    add(pageByN(Number(m[2])), Number(m[1]));
    named = true;
  }
  // "panel 2" alone names a panel of the one page the same words name, else of the page in focus (or a one-page book).
  // Words that name two pages, or a page the book does not have, name no panel this way.
  if (!named) {
    const saidPages = new Set([...text.matchAll(PAGE_ALONE)].map((m) => Number(m[1])));
    const page = saidPages.size
      ? saidPages.size === 1
        ? pageByN([...saidPages][0])
        : undefined
      : (focusPage ?? (doc.pages.length === 1 ? doc.pages[0] : undefined));
    if (page) for (const m of text.matchAll(PANEL_ALONE)) add(page, Number(m[1]));
  }
  return out;
}

const KEYS_OF: Record<keyof PanelUserSet, readonly (keyof Panel)[]> = {
  camera: ['shot', 'angle'],
  mood: ['mood'],
  people: ['castIds']
};
const DIRECTION_KEYS_OF: Record<keyof PanelUserSet, readonly (keyof PanelDirection)[]> = {
  camera: ['lens'],
  mood: ['light'],
  people: ['cast', 'offPanel']
};
const SET_KEYS = Object.keys(KEYS_OF) as (keyof PanelUserSet)[];

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** `next`'s direction with the person's parts put back from `current` (undefined: no direction left). */
const keepDirection = (current: PanelDirection | undefined, next: PanelDirection | null | undefined, set: PanelUserSet): PanelDirection | undefined => {
  const out: Record<string, unknown> = { ...(next ?? {}) };
  for (const k of SET_KEYS) {
    if (!set[k]) continue;
    for (const key of DIRECTION_KEYS_OF[k]) {
      const v = current?.[key];
      if (v === undefined) delete out[key];
      else out[key] = v;
    }
  }
  return Object.keys(out).some((k) => k !== 'by') ? (out as PanelDirection) : undefined;
};

/**
 * A new panel with the person's parts of `old` carried over (`old.userSet` says which), and its userSet. Used for a
 * re-planned panel in the same place and for a Director op on a panel the turn did not name.
 */
export function carryUserSet(old: Panel, next: Panel): Panel {
  const set = old.userSet;
  if (!set) return next;
  const out: Panel = { ...next, userSet: { ...set } };
  for (const k of SET_KEYS) {
    if (!set[k]) continue;
    for (const key of KEYS_OF[k]) {
      const v = old[key];
      if (v === undefined) delete (out as unknown as Record<string, unknown>)[key];
      else (out as unknown as Record<string, unknown>)[key] = Array.isArray(v) ? [...v] : v;
    }
  }
  const direction = keepDirection(old.direction, next.direction, set);
  if (direction) out.direction = direction;
  else delete out.direction;
  return out;
}

/**
 * Director ops with the person's fields kept on every panel the turn did not name: a `panel` op loses those keys (and
 * is dropped when nothing else is left), a `page_panels` op gets them back on each listed panel. `kept` counts the ops
 * changed. Other ops pass untouched.
 */
export function respectUserSet(ops: DocOp[], doc: Pick<ComicDoc, 'pages'>, turn: UserSetTurn | null | undefined): { ops: DocOp[]; kept: number } {
  const marked = doc.pages.some((p) => p.panels.some((panel) => panel.userSet));
  if (!marked) return { ops, kept: 0 };
  const targeted = targetedPanelIds(doc, turn);
  const panelOf = (pageId: string, id: string): Panel | undefined => doc.pages.find((p) => p.id === pageId)?.panels.find((p) => p.id === id);
  let kept = 0;
  const out: DocOp[] = [];
  for (const op of ops) {
    if (op.op === 'panel') {
      const panel = panelOf(op.pageId, op.id);
      const set = panel?.userSet;
      if (!panel || !set || targeted.has(panel.id) || !op.patch || typeof op.patch !== 'object') {
        out.push(op);
        continue;
      }
      const patch: Record<string, unknown> = { ...op.patch };
      let changed = false;
      for (const k of SET_KEYS) {
        if (!set[k]) continue;
        for (const key of KEYS_OF[k]) {
          if (key in patch && !same(patch[key], panel[key])) {
            delete patch[key];
            changed = true;
          }
        }
      }
      if ('direction' in patch) {
        const direction = keepDirection(panel.direction, patch.direction as PanelDirection | null, set);
        if (!same(direction, patch.direction)) changed = true;
        if (same(direction, panel.direction)) delete patch.direction;
        else patch.direction = direction ?? null;
      }
      // The person's flags are theirs: only a turn that names the panel may touch them.
      if ('userSet' in patch) {
        delete patch.userSet;
        changed = true;
      }
      if (changed) kept += 1;
      if (Object.keys(patch).length) out.push({ ...op, patch: patch as typeof op.patch });
      continue;
    }
    if (op.op === 'page_panels') {
      let touched = false;
      const panels = op.panels.map((next) => {
        const old = panelOf(op.id, next.id);
        if (!old?.userSet || targeted.has(old.id)) return next;
        const carried = carryUserSet(old, next);
        if (!same(carried, next)) touched = true;
        return carried;
      });
      if (touched) kept += 1;
      out.push(touched ? { ...op, panels } : op);
      continue;
    }
    out.push(op);
  }
  return { ops: out, kept };
}

/** "USER-SET (the person chose these in the Panel sheet; …): p3 panel 2 camera, mood; p4 panel 1 people"; empty when none. */
export function userSetLine(doc: Pick<ComicDoc, 'pages'>, max = 12): string {
  const items: string[] = [];
  for (const page of [...doc.pages].sort((a, b) => a.n - b.n)) {
    for (const panel of page.panels) {
      const set = panel.userSet;
      if (!set) continue;
      const parts = SET_KEYS.filter((k) => set[k]);
      if (parts.length) items.push(`p${page.n} panel ${panel.n} ${parts.join(', ')}`);
    }
  }
  if (!items.length) return '';
  const shown = items.slice(0, max);
  const more = items.length > max ? `; +${items.length - max} more` : '';
  return `USER-SET (the person chose these in the Panel sheet; keep them unless they name that panel): ${shown.join('; ')}${more}`;
}
