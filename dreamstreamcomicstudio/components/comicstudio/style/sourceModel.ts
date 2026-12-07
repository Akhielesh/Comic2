// "Use a look from…" (STY-4; docs/features/style-from-drawings.md § Reuse and refusals): the pure half of the sheet that
// finds a picture the person already has (another of their comics, their Image workspace, this comic) and adopts it for
// free with one tap. No React and no requests here: the sheet (SourceSheet.tsx), the comics grid (MyComicsGrid.tsx), the
// note (BlockedImageNote.tsx) and the chat's picture options read these. Which pictures may be adopted, and why one is
// refused, is the shared rule (shared/comic/style/sourceRules.ts); the server decides again on every adoption.

import type { Card, ComicDoc, Msg, RefAsset, RefOwner, SourceNoteCard } from '../../../shared/comic/doc';
import type { DocOp } from '../../../shared/comic/ops';
import { refsOf } from '../../../shared/comic/refs';
import { itemIdOf, kitKeyOfLook, kitLookId, labelMidSentence, parseItemId, sourceItemsOf, type SourceItemKind } from '../../../shared/comic/style/sourceRules';
import { kitLookWords, kitOf } from '../../../shared/comic/originalStyles';
import { styleSamplesOf } from '../../../shared/comic/style/sampleSet';
import { lookRestoreOf, type LookRestore } from '../../../shared/comic/style/lookRestore';
import { libraryLookOf } from './drawingsModel';

// ── Tabs ───────────────────────────────────────────────────────────────────────────────────────────────────────

export type SourceTabId = 'files' | 'comics' | 'images' | 'this';

export const SOURCE_TABS: readonly { id: SourceTabId; label: string }[] = [
  { id: 'files', label: 'Camera and Files' },
  { id: 'comics', label: 'My comics' },
  { id: 'images', label: 'My images' },
  { id: 'this', label: 'This comic' }
];

/** Every word the sheet says, in one place (the medium, never the maker). */
export const SOURCE_COPY = {
  title: 'Use a look from…',
  open: 'Use a look from…',
  composerRow: 'From my comics and images',
  composerDetail: 'A picture you already have · free',
  filesLead: 'Take a photo of a drawing, or choose pictures from this device.',
  filesButton: 'Take a photo or choose files',
  filesNone: 'Add pictures with + in the chat.',
  noComics: 'No other comics yet',
  noComicsDetail: 'Pictures from the other comics you make show here.',
  noImages: 'No saved images yet',
  noImagesDetail: 'Pictures you make in Images show here.',
  noThis: 'No pictures in this comic yet',
  noPictures: 'No pictures to use in this comic yet',
  loadingComics: 'Loading your comics…',
  loadingImages: 'Loading your images…',
  loadingComic: (title: string) => `Opening “${title}”…`,
  loadedComic: (n: number, title: string) => (n === 1 ? `1 picture from “${title}”.` : `${n} pictures from “${title}”.`),
  loadedImages: (n: number) => (n === 1 ? '1 saved image.' : `${n} saved images.`),
  comicFailed: "Couldn't open that comic. Try again.",
  imagesFailed: "Couldn't load your images. Try again.",
  tryAgain: 'Try again',
  allComics: 'All comics',
  useAsLook: 'Use as the look',
  useForCharacter: 'Use for a character',
  useForPlace: 'Use for a place',
  noCharacters: 'No characters yet',
  noPlaces: 'No places yet',
  adding: 'Adding…',
  free: 'free',
  fromLine: (where: string) => `From: ${where}`,
  /** A preset's preview adopted as a sample (COMIC_LIBRARY_PRESET_BOARD). */
  presetFrom: 'Studio look',
  pictureList: 'Pictures',
  comicList: 'Your other comics'
} as const;

// ── Your other comics ──────────────────────────────────────────────────────────────────────────────────────────

export { comicsForSheet, type SheetComic } from './sheetComics';

// ── Tiles ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** One picture the sheet offers. */
export interface SourceTile {
  /** The id the server adopts (library_use): `comic:<id>:<path>` or `image:<file>`. */
  itemId: string;
  /** A comic picture's storage path (signed through its own comic). */
  path?: string;
  /** A ready URL (an Images picture: the workspace signs its own). */
  url?: string;
  /** Short words on the tile ("Page 2", "Pip's sheet"). */
  label: string;
  /** What a screen reader hears: the upload check's caption, else the words on the tile. */
  alt: string;
  kind: SourceItemKind | 'image';
}

/** The most tiles a comic shows at once. */
export const MAX_COMIC_TILES = 48;

/** The pictures of a comic the person may adopt (its own shared rule; the server checks again). */
export const comicTiles = (doc: ComicDoc, projectId: string): SourceTile[] =>
  sourceItemsOf(doc)
    .slice(0, MAX_COMIC_TILES)
    .flatMap((item) => {
      const itemId = itemIdOf({ kind: 'comic', projectId, path: item.path });
      if (!parseItemId(itemId)) return [];
      return [{ itemId, path: item.path, label: item.label, alt: item.caption?.trim() || item.label, kind: item.kind }];
    });

/** A saved Image workspace picture as the sheet needs it (services/standaloneImages.ts SavedStandaloneImage). */
export interface SheetImage {
  imageId: string;
  imageUrl: string;
  createdAt?: string;
}

/** The person's saved Images pictures (newest first, as the workspace lists them). */
export const imageTiles = (images: readonly SheetImage[] | null | undefined): SourceTile[] => {
  const out: SourceTile[] = [];
  for (const img of images ?? []) {
    const file = typeof img?.imageId === 'string' ? img.imageId.split('/').pop() ?? '' : '';
    const itemId = `image:${file}`;
    if (!parseItemId(itemId) || typeof img.imageUrl !== 'string' || !img.imageUrl) continue;
    const n = out.length + 1;
    out.push({ itemId, url: img.imageUrl, label: `Image ${n}`, alt: `Your saved image ${n}`, kind: 'image' });
  }
  return out;
};

// ── Adopting and its Undo ──────────────────────────────────────────────────────────────────────────────────────

/** Where a picture is going. */
export type CharacterTarget = { kind: 'character'; id: string; name: string };
export type PlaceTarget = { kind: 'place'; id: string; name: string };
export type AdoptTarget = { kind: 'style' } | CharacterTarget | PlaceTarget;

export const ownerOf = (to: AdoptTarget): RefOwner => (to.kind === 'style' ? { kind: 'style' } : { kind: to.kind, id: to.id });

/** The characters and places a picture may go to (named; at most 24 of each). */
export const targetsOf = (doc: ComicDoc | null | undefined): { characters: CharacterTarget[]; places: PlaceTarget[] } => ({
  characters: (doc?.cast ?? []).filter((c) => c.name?.trim()).slice(0, 24).map((c) => ({ kind: 'character' as const, id: c.id, name: c.name.trim() })),
  places: (doc?.places ?? []).filter((p) => p.name?.trim()).slice(0, 24).map((p) => ({ kind: 'place' as const, id: p.id, name: p.name.trim() }))
});

/**
 * The Undo toast's words: "Added Page 2 from “Sky Lanterns” · free". `where` is the source comic's title, "Images", or
 * absent for this comic.
 */
export const adoptToastWords = (label: string, where: { kind: 'comic'; title: string } | { kind: 'image' } | { kind: 'this' }): string => {
  // Mid-sentence, a generic first word reads small ("Added page 2", "Added a red lantern"); a name keeps its capital.
  const what = labelMidSentence(label) || 'your picture';
  const from = where.kind === 'comic' ? ` from “${where.title}”` : where.kind === 'image' ? ' from Images' : '';
  return `Added ${what}${from} · ${SOURCE_COPY.free}`;
};

/**
 * A Studio Original's look as the sheet, the note and the studio adopt it (STY-5): its item id (`original:<key>`) and
 * the toast's words ("Added the look of West of the Glass Hills · free"). Null for a key that is not one of the nine.
 */
export const kitAdoptItem = (keyOrLookId: string): { itemId: string; label: string; key: string; title: string } | null => {
  const key = kitKeyOfLook(keyOrLookId) ?? keyOrLookId;
  const kit = kitOf(key);
  return kit ? { itemId: kitLookId(kit.key), label: kitLookWords(kit.title), key: kit.key, title: kit.title } : null;
};

/** The line for a picture or a look adopted there before ("The look of Harbor… is already there."). */
export const alreadyThereWords = (item: { itemId: string; label: string }): string => {
  if (!item.itemId.startsWith('original:')) return 'That picture is already there.';
  const words = item.label.trim();
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} is already there.`;
};

/** What the Undo takes back, read when it is tapped: every copy of this item the adoption added, and the lead it set. */
export interface AdoptUndo {
  itemId: string;
  owner: RefOwner;
  /** The owner's ref paths before the adoption (a copy already there is never removed). */
  before: readonly string[];
  /** The drawings led the look before (the look's adoption makes them lead). */
  ledBefore: boolean;
  /** The look's state before: an empty look the adoption drafted goes back to empty. */
  statusBefore?: ComicDoc['style']['status'];
  /** Exactly or Inspired before (absent: none set); the adoption's lead sets one. */
  strengthBefore?: ComicDoc['style']['strength'];
  /** The Library look in Style before (`original:<key>` or `preset:<id>`) that this look replaced: the server keeps one
   *  Library look at a time, so adopting a Studio Original's or a preset's look takes the other one's pictures away. The
   *  Undo adopts it again (library_use): where its pictures came from is the server's to write, never a client's. */
  replaced?: string;
  /** Its name, for the line when it can't be put back. */
  replacedTitle?: string;
  /** How it sat in Style (where its pictures were, starred or hidden, a Studio Original's Look card corrections): the
   *  server puts it back exactly so (library_use `restore`), so the pages drawn in it read current again. */
  restore?: LookRestore;
}

/** A Studio Original's or a preset's look (the ones that make way for each other), by its item id. */
const isLibraryLookItem = (itemId: string): boolean => itemId.startsWith('original:') || itemId.startsWith('preset:');

/**
 * The Library look adopting `itemId` replaces: the first other Studio Original's or preset's look with a picture in
 * Style (the server's makeWay and runUsePreset take every such picture away), or undefined. Only a Library look makes
 * way; a picture of the person's own never does.
 */
export const replacedLookOf = (doc: Pick<ComicDoc, 'style'>, itemId: string): { itemId: string; title: string } | undefined => {
  if (!isLibraryLookItem(itemId)) return undefined;
  for (const r of styleSamplesOf(doc)) {
    const look = libraryLookOf(r);
    if (look && look.itemId !== itemId) return look;
  }
  return undefined;
};

export const adoptUndoOf = (doc: ComicDoc, itemId: string, owner: RefOwner): AdoptUndo => {
  const replaced = owner.kind === 'style' ? replacedLookOf(doc, itemId) : undefined;
  const restore = replaced ? lookRestoreOf(doc, replaced.itemId) : undefined;
  return {
    itemId,
    owner,
    before: (refsOf(doc, owner) ?? []).map((r) => r.path),
    ledBefore: doc.style.lead === 'samples',
    statusBefore: doc.style.status,
    ...(doc.style.strength ? { strengthBefore: doc.style.strength } : {}),
    ...(replaced ? { replaced: replaced.itemId, replacedTitle: replaced.title } : {}),
    ...(restore ? { restore } : {})
  };
};

/** Every copy of this item the adoption added that is still there. */
const addedBy = (doc: ComicDoc, undo: AdoptUndo): RefAsset[] => {
  const before = new Set(undo.before);
  return (refsOf(doc, undo.owner) ?? []).filter((r) => !before.has(r.path) && r.provenance && 'item' in r.provenance && r.provenance.item === undo.itemId);
};

/**
 * The ops that take an adoption back on the doc as it is now (empty when nothing of it is left): its copies, and when it
 * made the drawings lead the look, the lead with the Exactly / Inspired it set, and the drafted state of a look that was
 * empty before. A look the person changed since (locked it, picked a preset) keeps that.
 */
export const adoptUndoOps = (doc: ComicDoc | null | undefined, undo: AdoptUndo): DocOp[] => {
  if (!doc) return [];
  const added = addedBy(doc, undo);
  const ops: DocOp[] = added.map((r) => ({ op: 'ref_remove', owner: undo.owner, path: r.path }));
  if (undo.owner.kind === 'style' && !undo.ledBefore && doc.style.lead === 'samples' && added.length) {
    ops.push({ op: 'style_lead', lead: null, strength: undo.strengthBefore ?? null });
    if (undo.statusBefore === 'empty' && doc.style.status === 'drafted') ops.push({ op: 'style', patch: { status: 'empty' } });
  }
  return ops;
};

/**
 * The Library look the Undo adopts again after its ops (library_use), read on the doc as it is when Undo is tapped: the
 * look this adoption replaced, while the adoption's own pictures are still there to take back (a person who has moved
 * on since gets nothing back they did not ask for) and that look has not come back some other way.
 */
export const adoptUndoReadopt = (doc: ComicDoc | null | undefined, undo: AdoptUndo): string | undefined => {
  if (!doc || !undo.replaced || !addedBy(doc, undo).length) return undefined;
  return styleSamplesOf(doc).some((r) => libraryLookOf(r)?.itemId === undo.replaced) ? undefined : undo.replaced;
};

/**
 * After the replaced look is back, the lead as it was (`atTap`: the doc when Undo was tapped). A look that was in Style
 * without leading has the lead put back off with the strength it had; a lead turned off after the adoption (in Style, or
 * by the Director) stays off; a look that led at Exactly leads at Exactly again. Nothing when it led at Inspired. The
 * strength is the one chosen since when there is one (Exactly), else the one from before (an adoption only ever sets
 * Inspired, and that is its to give back). A put-back (library_use `restore`) leaves the lead as it is, so these only
 * say it again; a plain adoption would make it lead at Inspired.
 */
export const adoptUndoLeadAfter = (undo: AdoptUndo, atTap?: Pick<ComicDoc, 'style'> | null): DocOp[] => {
  if (undo.owner.kind !== 'style') return [];
  if (!undo.ledBefore) return [{ op: 'style_lead', lead: null, strength: undo.strengthBefore ?? null }];
  const since = atTap?.style.strength;
  const strength = since && since !== 'inspired' ? since : undo.strengthBefore;
  if (atTap && atTap.style.lead !== 'samples') return [{ op: 'style_lead', lead: null, strength: strength ?? null }];
  return strength && strength !== 'inspired' ? [{ op: 'style_lead', lead: 'samples', strength }] : [];
};

// ── Where a sample came from (the Look card's strip) ──────────────────────────────────────────────────────────

/**
 * "From: Sky Lanterns" / "From: Images" / "From: West of the Glass Hills" (a Studio Original's crop) / "From: Studio look"
 * (a preset's preview) under a sample adopted from elsewhere; null for the person's own upload.
 */
export const fromLineOf = (ref: Pick<RefAsset, 'provenance'>): string | null => {
  const p = ref.provenance;
  if (!p) return null;
  if (p.kind === 'comic' && p.title?.trim()) return SOURCE_COPY.fromLine(p.title.trim());
  if (p.kind === 'image') return SOURCE_COPY.fromLine('Images');
  if (p.kind === 'original') {
    const title = kitOf(p.key)?.title ?? p.title?.trim();
    return title ? SOURCE_COPY.fromLine(title) : null;
  }
  if (p.kind === 'preset') return SOURCE_COPY.fromLine(SOURCE_COPY.presetFrom);
  return null;
};

// ── The note a refusal posts ───────────────────────────────────────────────────────────────────────────────────

/** The newest "can't use that one" note about this picture among the messages from index `from` on (the sheet shows it
 *  inline; `from` is how many messages there were when the tap went out). */
export const latestSourceNote = (doc: ComicDoc | null | undefined, itemId: string, from = 0): SourceNoteCard | null => {
  const messages: Msg[] = doc?.conversation ?? [];
  for (let i = messages.length - 1; i >= Math.max(0, from); i -= 1) {
    const m = messages[i];
    const card = (m.cards ?? []).find((c: Card): c is SourceNoteCard => c.type === 'source_note' && c.itemId === itemId);
    if (card) return card;
  }
  return null;
};

// ── Layout ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** Columns of the picture grid: 2 on a phone, 3 on a phone held sideways, 3 in a tablet pane, 4 on a desktop. */
export const sheetColumnsFor = (ff: { widthClass: string; heightClass: string }): 2 | 3 | 4 => {
  if (ff.heightClass === 'compact') return 3;
  if (ff.widthClass === 'compact') return 2;
  if (ff.widthClass === 'medium') return 3;
  return 4;
};

export { gridStep } from './sheetComics';
