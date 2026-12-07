// Picked for you (docs/features/live-agent.md § Picked for you): what a Picked card's tile does to the comic, and
// whether the comic still holds it. One rule for the server (pick_option: "already picked" only while the tile still
// holds) and the card (the checked tile is the stamp only while the tile still holds), so an Undo from the reply's
// receipt, or any other edit that took the pick back, leaves no tile checked and a tap on it applies it again.

import { isChoiceAction, type ChoiceAction, type ComicDoc, type RefAsset, type RefOwner } from './doc.js';
import { isNoopOn } from './undo.js';

/**
 * A tile's action as it runs now. A drawings card's tiles carry the hero it made ("Hero"): the create runs only while that
 * character is gone (never re-patching one that is there, which may have been renamed since), and taking it away again
 * never drops a character whose sheet is drawn (paid work). Undefined when nothing is left to run.
 */
export const tileOps = (doc: ComicDoc, act: ChoiceAction): ChoiceAction | undefined => {
  if (act.type !== 'patch') return act;
  const cast = new Map(doc.cast.map((c) => [c.id, c]));
  const ops = act.ops.filter((op) => {
    if (op.op === 'character') return !cast.has(op.id);
    if (op.op === 'character_remove') return !cast.get(op.id)?.sheet?.asset;
    return true;
  });
  return ops.length ? { ...act, ops } : undefined;
};

/**
 * The comic still holds this tile: its look is the comic's look (a style tile), or running its change again would change
 * nothing (every other tile). A tile with no free change of its own (words for the Director) is never taken back, so
 * its stamp stands.
 */
export const tileHolds = (doc: ComicDoc, act: unknown): boolean => {
  if (!act || !isChoiceAction(act)) return true;
  if (act.type === 'use_preset') return doc.style?.presetId === act.presetId && doc.style.status !== 'empty';
  if (act.type === 'library_use') return adoptedIn(doc, act.to ?? { kind: 'style' }, act.itemId);
  const run = tileOps(doc, act);
  return !run || run.type !== 'patch' || isNoopOn(doc, run.ops);
};

/** The refs of an owner a picture may be adopted into (the look, a character, a place). */
const refsOf = (doc: ComicDoc, owner: RefOwner): readonly RefAsset[] => {
  if (owner.kind === 'style') return doc.style?.refs ?? [];
  if (owner.kind === 'character') return doc.cast?.find((c) => c.id === owner.id)?.refs ?? [];
  if (owner.kind === 'place') return doc.places?.find((p) => p.id === owner.id)?.refs ?? [];
  return [];
};

/**
 * The picture `itemId` (STY-4 library_use) is already in this owner: adopting it again changes nothing. A Studio
 * Original's look (STY-5, `original:<key>`) is there while any of its crops is (the look goes with its crops).
 */
export const adoptedIn = (doc: ComicDoc, owner: RefOwner, itemId: string): boolean =>
  refsOf(doc, owner).some((r) => (r.provenance?.kind === 'comic' || r.provenance?.kind === 'image' || r.provenance?.kind === 'original') && r.provenance.item === itemId);
