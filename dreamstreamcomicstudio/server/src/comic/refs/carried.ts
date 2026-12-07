// Carried images (refs.md §6.3, §6.6). Owner: P1-REFS.
//
// When the director asks "Is this Maya?" and the user taps "Maya", the NEXT turn has no
// attachments — the photos are still in the previous message. Carried images are the
// attachments of the most recent earlier user message (within the last 3) whose paths are
// on no owner yet, so "yes, that's Maya" / "Images 1–5 are MAYA" can still file them.
// Assignment is derived by path lookup: no new state, nothing to keep in sync.

import { CAST_KINDS, newId, type Card, type CastKind, type ComicDoc, type OptionChoice, type RefAsset, type RefOwner } from '../../../../shared/comic/doc.js';
import { REF_LIMITS, findRefOwners } from '../../../../shared/comic/refs.js';
import { canServeToOwner } from '../../../../shared/comic/safety.js';
import { applyOps, type DocOp } from '../../../../shared/comic/ops.js';
import { DOC_LIMITS } from '../../../../shared/comic/limits.js';
import { withLeadDrafted } from '../../../../shared/comic/style/ops.js';
import type { Voice } from '../../../../shared/comic/voice.js';
import { numberRanges, planRefAdds, upperName } from './addRefs.js';

/** How many earlier user messages we look back through for unassigned images. */
export const CARRY_WINDOW = 3;

/** On no owner (a cast member, a place or the style). The inbox is not an owner here. */
const isUnassigned = (doc: ComicDoc, path: string): boolean => !findRefOwners(doc, path).some((o) => o.kind !== 'inbox');

/** Images from `images` that are still on no owner (and still servable to the owner). */
export function unassignedImages(doc: ComicDoc, images: RefAsset[]): RefAsset[] {
  const seen = new Set<string>();
  return (images || []).filter((r) => {
    if (!r?.path || seen.has(r.path)) return false;
    seen.add(r.path);
    return canServeToOwner(r) && isUnassigned(doc, r.path);
  });
}

/**
 * Unassigned images from the previous user turns (numbering continues after `current`).
 * The newest user message is skipped when it IS the current turn (its attachments are
 * `current`, or it has none); then the first earlier message, within CARRY_WINDOW, that still
 * has unassigned images supplies them (≤ REF_LIMITS.perMessageImages).
 */
export function carriedImages(doc: ComicDoc, current: RefAsset[]): RefAsset[] {
  const currentPaths = new Set((current || []).map((r) => r?.path).filter(Boolean));
  const users = (doc?.conversation || []).filter((m) => m && m.role === 'user');
  let looked = 0;
  for (let i = users.length - 1; i >= 0 && looked <= CARRY_WINDOW; i -= 1) {
    const msg = users[i];
    const atts = (msg.attachments || []).filter((a): a is RefAsset => !!a?.path);
    const isCurrent = i === users.length - 1 && (!atts.length || atts.every((a) => currentPaths.has(a.path)));
    if (isCurrent) continue;
    looked += 1;
    if (looked > CARRY_WINDOW) break;
    const carried = unassignedImages(doc, atts).filter((a) => !currentPaths.has(a.path));
    if (carried.length) return carried.slice(0, REF_LIMITS.perMessageImages);
  }
  return [];
}

/** "Images 1–5" / "Image 3" for the 1-based positions [from, from+count). */
export const imageSpan = (from: number, count: number): string =>
  count <= 1 ? `Image ${from}` : `Images ${numberRanges(Array.from({ length: count }, (_, i) => from + i))}`;

/**
 * The software fallback when a turn ends with images still unassigned and the director did
 * not ask (refs.md §6.6): ONE tappable question whose replies resolve next turn through the
 * carried images. `images` are the turn's images in number order (current, then carried).
 * Returns null when every image found an owner.
 */
export function whoIsInTheseCard(doc: ComicDoc, images: RefAsset[]): Card | null {
  const list = (images || []).filter((r) => !!r?.path);
  // A drawing is never asked "Who is in this photo?" (drawingsPicked decides it instead).
  const open = new Set(unassignedImages(doc, list).filter((r) => !isDrawing(r)).map((r) => r.path));
  const numbers = list.map((r, i) => (open.has(r.path) ? i + 1 : 0)).filter((n) => n > 0);
  if (!numbers.length) return null;
  const span = numbers.length === 1 ? `Image ${numbers[0]}` : `Images ${numberRanges(numbers)}`;
  const isAre = numbers.length === 1 ? 'is' : 'are';
  const rank = (tier: string) => (tier === 'lead' ? 0 : tier === 'support' ? 1 : 2);
  const cast = doc.cast
    .filter((c) => c.tier !== 'extra')
    .sort((a, b) => rank(a.tier) - rank(b.tier))
    .slice(0, 4);
  const choices: OptionChoice[] = cast.map((c) => ({
    id: `who_${c.id}`,
    label: upperName(c.name),
    reply: `${span} ${isAre} ${upperName(c.name)}`,
    visual: { kind: 'cast', characterId: c.id }
  }));
  choices.push(
    { id: 'who_new', label: 'Someone new', reply: `${span} ${isAre} a new character` },
    { id: 'who_style', label: 'A style to follow', reply: `Use ${span.toLowerCase()} as a style reference` },
    { id: 'who_place', label: 'A place', reply: `${span} ${isAre} a place in the story` }
  );
  // A must-ask when a person may be in it (the check said a person, or said nothing): the Director never guesses who a
  // real person is, so that card offers no "You decide". A place or a thing is the Director's to decide when asked to.
  const person = list.some((r) => open.has(r.path) && (r.subject === 'person' || !r.subject));
  return {
    type: 'options',
    id: newId('card'),
    question: numbers.length === 1 ? 'Who or what is in this photo?' : "Who's in these photos?",
    choices,
    allowCustom: true,
    about: person ? 'photo_person' : 'photo_use'
  };
}

// ── Drawings: decide, then offer (simple-creation.md § Drawings) ─────────────

/** The upload check said this is a drawing or other artwork, not a photograph (RefAsset.photo, server-only). */
export const isDrawing = (r: RefAsset | null | undefined): boolean => !!r && r.photo === false;

/** Words a child's drawing is usually of, read from the check's caption: "the girl in it is the hero". */
const HERO_WORDS = [
  'girl', 'boy', 'kid', 'baby', 'princess', 'prince', 'knight', 'superhero', 'hero', 'pirate', 'wizard', 'witch', 'fairy',
  'mermaid', 'dragon', 'monster', 'unicorn', 'dinosaur', 'robot', 'alien', 'ghost', 'cat', 'kitten', 'dog', 'puppy', 'bunny',
  'rabbit', 'bear', 'fox', 'horse', 'pony', 'bird', 'owl', 'fish', 'shark', 'lion', 'tiger', 'frog'
];
const SUBJECT_WORD: Partial<Record<string, string>> = { person: 'person', animal: 'animal', creature: 'creature', robot: 'robot', toy: 'toy', vehicle: 'car' };

/** "girl" from "a crayon drawing of a girl with a red kite"; else a word for the subject; else ''. */
export const heroWordOf = (refs: readonly RefAsset[]): string => {
  for (const r of refs) {
    const caption = typeof r?.caption === 'string' ? r.caption.toLowerCase() : '';
    const word = HERO_WORDS.find((w) => new RegExp(`\\b${w}s?\\b`).test(caption));
    if (word) return word;
  }
  for (const r of refs) if (r?.subject && SUBJECT_WORD[r.subject]) return SUBJECT_WORD[r.subject]!;
  return '';
};

/** The Picked card's line: young and simple hear it plainly; everyone else reads what the Director did. */
export const drawingsLine = (voice: Voice, hero: string, many: boolean): string => {
  const it = many ? 'them' : 'it';
  if (voice === 'young' || voice === 'simple') {
    const lead = many ? 'Your drawings are the look' : 'Your drawing is the look';
    return hero ? `${lead}, and the ${hero} in ${it} is the hero.` : `${lead} and the hero.`;
  }
  const used = many ? 'I used your drawings for the look' : 'I used your drawing for the look';
  return hero ? `${used}, and the ${hero} in ${it} as the hero.` : `${used} and the hero.`;
};

/**
 * Drawings nobody filed yet (verdict photo === false): the Director decides instead of asking. The default files them as
 * the look (style) and on the lead — created as "Hero" when the comic has none — and the Picked card offers Draw like
 * this · Just the hero · Just the look, each a free patch a tap applies at once (pick_option). Returns the default's ops
 * (the caller commits them) and the card, or null when no drawing is waiting.
 *
 * `samples` (COMIC_STYLE_SAMPLES on, style-from-drawings.md): the drawings in Style also LEAD the look, the same as
 * set_style {drawings:true} — the default and "Draw like this" / "Just the look" make them lead (Exactly like mine);
 * "Just the hero" hands the look back to what led it before. Off: today's card, op for op.
 */
export function drawingsPicked(doc: ComicDoc, images: RefAsset[], voice: Voice, opts: { samples?: boolean } = {}): { ops: DocOp[]; card: Card } | null {
  const drawings = unassignedImages(doc, (images || []).filter((r) => !!r?.path)).filter(isDrawing);
  if (!drawings.length) return null;
  const createOps: DocOp[] = [];
  let lead = doc.cast.find((c) => c.tier === 'lead') ?? (doc.cast.length >= DOC_LIMITS.cast ? doc.cast[0] : undefined);
  if (!lead) {
    const id = newId('c');
    const kind = drawings.map((r) => r.subject).find((k): k is CastKind => CAST_KINDS.includes(k as CastKind));
    const summary = (drawings[0].caption || '').slice(0, 160);
    createOps.push({ op: 'character', id, patch: { name: 'Hero', tier: 'lead', look: { summary }, ...(kind && kind !== 'person' ? { kind } : {}) } });
  }
  const sim = createOps.length ? applyOps(doc, createOps) : doc;
  lead = lead ?? sim.cast.find((c) => c.id === (createOps[0] as { id: string }).id);
  if (!lead) return null;
  const style: RefOwner = { kind: 'style' };
  const hero: RefOwner = { kind: 'character', id: lead.id };
  const asDirector = drawings.map((r) => ({ ...r, addedBy: r.addedBy ?? 'user' }) as RefAsset);
  const toStyle = planRefAdds(sim, style, asDirector);
  const toHero = planRefAdds(applyOps(sim, toStyle.ops), hero, asDirector, {}, { projectUsed: toStyle.projectUsed });
  // The drawings lead the look (flag on): the same op set_style {drawings:true} commits.
  const leadOps: DocOp[] = opts.samples ? [{ op: 'style_lead', lead: 'samples', strength: doc.style.strength ?? 'exact' }] : [];
  const wasLed = doc.style.lead === 'samples';
  const ops = [...createOps, ...toStyle.ops, ...toHero.ops];
  if (!ops.length) return null;
  if (!wasLed) ops.push(...leadOps);
  // The default is committed as it is: a look nobody chose yet counts as chosen with the lead (withLeadDrafted).
  const committed = withLeadDrafted(doc, ops);
  const add = (owner: RefOwner): DocOp[] => drawings.map((r) => ({ op: 'ref_add', owner, ref: { path: r.path } as RefAsset }));
  const remove = (owner: RefOwner): DocOp[] => drawings.map((r) => ({ op: 'ref_remove', owner, path: r.path }));
  // A hero this card made ("Hero") lives only as long as a tile uses it: "Just the look" takes it away again (the cast is
  // as it was before the drawing), and the hero tiles bring it back (pick_option skips the create while it exists).
  const made = createOps.length > 0;
  const unmake: DocOp[] = made ? [{ op: 'character_remove', id: lead.id }] : [];
  const plain = voice === 'young' || voice === 'simple';
  const picture = { kind: 'drawing' as const, path: drawings[0].path };
  const both: OptionChoice = {
    id: newId('opt'),
    label: 'Draw like this',
    consequence: 'The look and the hero',
    visual: picture,
    action: { type: 'patch', ops: [...createOps, ...add(style), ...add(hero), ...leadOps] }
  };
  const choices: OptionChoice[] = [
    both,
    {
      id: newId('opt'),
      label: 'Just the hero',
      consequence: plain ? 'The hero only' : made ? 'The hero only; the look stays as it was' : `${lead.name.trim() || 'The hero'} only; the look stays as it was`,
      visual: { kind: 'cast', characterId: lead.id },
      // The look goes back to what led it before (the words, unless the drawings already led).
      action: { type: 'patch', ops: [...createOps, ...remove(style), ...add(hero), ...(leadOps.length && !wasLed ? [{ op: 'style_lead', lead: null } as DocOp] : [])] }
    },
    {
      id: newId('opt'),
      label: 'Just the look',
      consequence: 'Shows how to draw it',
      visual: picture,
      action: { type: 'patch', ops: [...remove(hero), ...unmake, ...add(style), ...leadOps] }
    }
  ];
  const card: Card = {
    type: 'options',
    id: newId('card'),
    question: drawingsLine(voice, heroWordOf(drawings), drawings.length > 1),
    choices,
    picked: both.id,
    blocking: false,
    about: 'drawing'
  };
  return { ops: committed, card };
}

/**
 * Drawings nobody filed yet, for a person who is not a young or simple voice, with "Your drawings lead" on
 * (style-from-drawings.md): one question, "What should I do with this drawing?", leading with "This is how I draw". Each
 * tile is a reply the Director handles next turn through the carried images ("Image 1 is how I draw" → set_style
 * {drawings:true}); nothing is filed until they answer. Null when no drawing is waiting.
 */
export function drawingsAsk(doc: ComicDoc, images: RefAsset[]): Card | null {
  const list = (images || []).filter((r) => !!r?.path);
  const open = new Set(unassignedImages(doc, list).filter(isDrawing).map((r) => r.path));
  const numbers = list.map((r, i) => (open.has(r.path) ? i + 1 : 0)).filter((n) => n > 0);
  if (!numbers.length) return null;
  const many = numbers.length > 1;
  const span = many ? `Images ${numberRanges(numbers)}` : `Image ${numbers[0]}`;
  const isAre = many ? 'are' : 'is';
  const it = many ? 'them' : 'it';
  const first = list.find((r) => open.has(r.path))!;
  const choices: OptionChoice[] = [
    {
      id: 'drawing_hand',
      label: 'This is how I draw',
      consequence: `Every page is drawn like ${it}`,
      visual: { kind: 'drawing', path: first.path },
      reply: `${span} ${isAre} how I draw: draw my comic like ${it}`
    },
    { id: 'drawing_character', label: 'Someone in the story', reply: `${span} ${isAre} a character in the story` },
    { id: 'drawing_place', label: 'A place', reply: `${span} ${isAre} a place in the story` },
    { id: 'drawing_ideas', label: 'Just for ideas', consequence: 'A look to borrow from', reply: `Use ${span.toLowerCase()} only as a style reference` }
  ];
  return {
    type: 'options',
    id: newId('card'),
    question: many ? 'What should I do with these drawings?' : 'What should I do with this drawing?',
    choices,
    allowCustom: true,
    about: 'drawing'
  };
}
