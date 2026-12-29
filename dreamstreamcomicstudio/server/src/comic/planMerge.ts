// Edits made while a plan is being written are kept (docs/features/comic-studio-v4.md § Watch the plan).
//
// The writer works for a minute or more from the story as it was when it started. Whatever the person changes meanwhile
// stays theirs: the finished plan is fitted to the comic as it is now, never the other way round, and a change the
// writer did not read is named so the person can ask for a fresh plan.

import { isPageStale, type Character, type ComicDoc, type Page, type Panel } from '../../../shared/comic/doc.js';
import { synthesizeLayout } from '../../../shared/comic/pageGeometry.js';
import { PANEL_LIMITS } from '../../../shared/comic/panelRules.js';
import { mergeRevisedPages } from './writer.js';

const flat = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const nameKey = (name: string): string => flat(name).toLowerCase().replace(/^the\s+/, '');
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The parts of the story the person changed while the writer worked, in words ("the premise", "the page count"). */
export function storyChanges(read: ComicDoc, now: ComicDoc): string[] {
  const out: string[] = [];
  const a = read.brief;
  const b = now.brief;
  if (flat(a.premise) !== flat(b.premise) || flat(a.logline) !== flat(b.logline)) out.push('the premise');
  if (flat(read.source.script) !== flat(now.source.script)) out.push('the script');
  const rest = (brief: ComicDoc['brief']) => [flat(brief.genre), flat(brief.tone), flat(brief.audience), flat(brief.setting), brief.themes ?? [], brief.notes ?? []];
  if (!same(rest(a), rest(b))) out.push('the brief');
  if (Math.round(read.format.pageCount || 0) !== Math.round(now.format.pageCount || 0)) out.push('the page count');
  if (read.format.kind !== now.format.kind) out.push('the format');
  // Who is in the story; a changed look needs no new plan (pages point at the person, who is drawn as they look now).
  const people = (doc: ComicDoc) => doc.cast.map((c) => `${c.id}:${nameKey(c.name)}`).sort();
  if (!same(people(read), people(now))) out.push('the cast');
  return out;
}

/** "the premise and the page count" */
export const wordsList = (items: readonly string[]): string =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/** The one line a plan says when the story moved on while it was written. */
export const storyChangedLine = (changes: readonly string[]): string =>
  `You changed ${wordsList(changes)} while I was writing. Your changes are saved, and this plan doesn't use them yet. Update the plan?`;

/**
 * Fit a finished plan to the comic as it is now: a character the writer introduced whom the person has added by name
 * meanwhile is that character, and nobody (and no place) the person removed comes back through a page. Pure.
 */
export function fitPlanToNow(now: ComicDoc, plan: { pages: Page[]; newCast: Character[] }): { pages: Page[]; newCast: Character[] } {
  const byName = new Map(now.cast.map((c) => [nameKey(c.name), c.id]));
  const known = new Set(now.cast.map((c) => c.id));
  const renamed = new Map<string, string>();
  const newCast = plan.newCast.filter((c) => {
    if (known.has(c.id)) return true;
    const mine = byName.get(nameKey(c.name));
    if (mine) renamed.set(c.id, mine);
    return !mine;
  });
  const here = new Set([...known, ...newCast.map((c) => c.id)]);
  const places = new Set(now.places.map((p) => p.id));
  const personOf = (id: string): string | undefined => {
    const to = renamed.get(id) ?? id;
    return here.has(to) ? to : undefined;
  };
  const untouched = !renamed.size && plan.pages.every((p) => p.panels.every((panel) => (!panel.placeId || places.has(panel.placeId)) && panel.castIds.every((id) => here.has(id)) && panel.lines.every((l) => !l.speakerId || here.has(l.speakerId))));
  if (untouched) return { pages: plan.pages, newCast };
  const pages = plan.pages.map((page) => ({
    ...page,
    panels: page.panels.map(({ placeId, ...panel }) => ({
      ...panel,
      ...(placeId && places.has(placeId) ? { placeId } : {}),
      castIds: [...new Set(panel.castIds.flatMap((id) => personOf(id) ?? []))],
      lines: panel.lines.map(({ speakerId, ...line }) => {
        const speaker = speakerId ? personOf(speakerId) : undefined;
        return speaker ? { ...line, speakerId: speaker } : line;
      })
    }))
  }));
  return { pages, newCast };
}

const idsOf = (page: Page | undefined): string[] => (page?.panels ?? []).map((p) => p.id);

/**
 * Rewritten pages put into the comic as it is now. A rewrite gives the panels it was sent back under the same ids. When
 * the person moved, added or took out panels of such a page meanwhile, their arrangement stands and every panel takes
 * its new words where it is now: no panel is on two pages, and none they placed is lost. A panel they reworded, merged or
 * split keeps what they made of it, and so does a page being drawn, or drawn since with the words it had. `ids` are
 * the pages with new words, `note` what to tell the person when they changed the panels meanwhile, and `nothing` why no
 * page has new words. Pure.
 */
export function landRewrite(now: ComicDoc, revised: Page[], read: Pick<ComicDoc, 'pages'>): { pages: Page[]; ids: string[]; note?: string; nothing?: string } {
  const wasOn = new Map(read.pages.map((p) => [p.id, idsOf(p)]));
  const asRead = new Map(read.pages.flatMap((p) => p.panels.map((x) => [x.id, x] as const)));
  // Somebody (or somewhere) taken out of the comic is gone from every panel: that is no change to the panel itself.
  const here = new Set([...now.cast, ...now.places].map((x) => x.id));
  const said = (p: Panel) => [p.action, p.castIds.filter((id) => here.has(id)), p.placeId && here.has(p.placeId) ? p.placeId : '', p.lines.map((l) => [l.id, l.kind, l.text])];
  const untouched = (p: Panel) => { const was = asRead.get(p.id); return !!was && same(said(was), said(p)); };
  const held = (p: Page) => {
    const page = now.pages.find((n) => n.id === p.id);
    return same(idsOf(page), wasOn.get(p.id) ?? []) && !!page?.panels.every(untouched);
  };
  const rearranged = revised.filter((p) => !held(p));
  const pages = mergeRevisedPages(now.pages, revised.filter(held));
  if (!rearranged.length) return { pages, ids: revised.map((p) => p.id) };

  const words = new Map<string, Panel>();
  for (const page of rearranged) for (const panel of page.panels) if (wasOn.get(page.id)?.includes(panel.id)) words.set(panel.id, panel);
  let kept = false;
  const told = new Set<string>();
  const out = pages.map((page): Page => {
    const target = rearranged.find((p) => p.id === page.id);
    const mine = page.panels.filter((p) => words.has(p.id) && untouched(p));
    if (page.panels.some((p) => words.has(p.id) && !untouched(p))) kept = true;
    const more = (target?.panels ?? []).filter((p) => !words.has(p.id)).slice(0, Math.max(0, PANEL_LIMITS.codeMax - page.panels.length));
    if (!mine.length && !more.length) return page;
    const status = page.render.status;
    if (status === 'queued' || status === 'rendering' || (!target && status === 'ready' && !isPageStale(now, page))) return page;
    told.add(page.id);
    const placed = page.panels.map((old): Panel => {
      const next = mine.includes(old) ? words.get(old.id) : undefined;
      if (!next) return old;
      const { frame: _frame, ...rest } = next;
      return { ...rest, n: old.n, size: old.size, ...(old.frame ? { frame: old.frame } : {}) };
    });
    const panels = [...placed, ...more.map(({ frame: _frame, ...p }, i) => ({ ...p, n: placed.length + i + 1 }))];
    const lines = new Set(panels.flatMap((p) => p.lines.map((l) => l.id)));
    const { composition, ...rest } = page;
    return {
      ...rest,
      // The page's own words follow while most of what was rewritten for it is still on it.
      ...(target && mine.length * 2 > target.panels.length ? { summary: target.summary, ...(target.turnHook ? { turnHook: target.turnHook } : {}) } : {}),
      ...(more.length ? { layout: synthesizeLayout(panels, now.format) } : composition ? { composition } : {}),
      panels,
      balloons: page.balloons.filter((b) => lines.has(b.lineId))
    };
  });
  const ids = out.filter((p) => told.has(p.id) || revised.some((r) => r.id === p.id && held(r))).map((p) => p.id);
  if (!ids.length) return { pages: out, ids, nothing: kept ? PANELS_KEPT_LINE : out.some((p) => rearranged.some((r) => r.id === p.id)) ? PAGES_BUSY_LINE : PAGES_GONE_LINE };
  return { pages: out, ids, ...(told.size || kept ? { note: kept ? PANELS_CHANGED_LINE : PANELS_MOVED_LINE } : {}) };
}

/** What a rewrite says when the person arranged its panels another way meanwhile. */
const PANELS_MOVED_LINE = 'You moved panels while I was writing, so each one has its new words where you put it.';
const PANELS_CHANGED_LINE = 'You changed panels while I was writing. Those stay as you made them, and the others have their new words.';
/** What a rewrite says when no page took it: they reworded every panel of it, it is being drawn, or it is gone. */
const PANELS_KEPT_LINE = 'You changed those panels while I was writing, so they stay as you made them and nothing was rewritten.';
const PAGES_BUSY_LINE = 'You changed those pages while I was writing, so they stay as they are and nothing was rewritten.';
const PAGES_GONE_LINE = 'The pages I was rewriting were taken out while I was writing, so nothing was changed.';
