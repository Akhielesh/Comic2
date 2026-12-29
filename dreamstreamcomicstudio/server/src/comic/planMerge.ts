// Edits made while a plan is being written are kept (docs/features/comic-studio-v4.md § Watch the plan).
//
// The writer works for a minute or more from the story as it was when it started. Whatever the person changes meanwhile
// stays theirs: the finished plan is fitted to the comic as it is now, never the other way round, and a change the
// writer did not read is named so the person can ask for a fresh plan.

import type { Character, ComicDoc, Page } from '../../../shared/comic/doc.js';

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
