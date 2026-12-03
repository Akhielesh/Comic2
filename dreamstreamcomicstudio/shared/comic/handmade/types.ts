// Handmade Books: the data a photographed handmade book keeps in the private comic doc (doc.handmade).
//
// The family photographs a child's book (the cover and its pages); each photo is cleaned by software only (geometry
// and global tone, never a model) into a straight page called its "flat". The cover's flat becomes the comic's cover
// as it is. Everything here is private: doc.handmade never enters a public snapshot (snapshot.ts is an allow-list)
// and History never rewinds it (history/sections.ts: excluded, forward-only like the composer inbox).
//
// Shapes follow the product spec §5.2. Points are normalized to the upright original photo (0..1, origin top-left);
// quads run top-left, top-right, bottom-right, bottom-left.

import type { AssetRef, CastKind, CharacterLook, RefAsset } from '../doc.js';

export type Pt = [number, number];
export type Quad = [Pt, Pt, Pt, Pt];
/** A box in per-mille integers of the flat: [x, y, w, h]. */
export type Box1000 = [x: number, y: number, w: number, h: number];

export type HandmadeStatus = 'collecting' | 'reading' | 'review' | 'confirmed' | 'planned' | 'interrupted';
export type HandmadeRole = 'cover' | 'page' | 'drawing' | 'blank' | 'other';
export type CleanupFlag = 'corners' | 'cut_edge' | 'two_pages' | 'dark' | 'blurry' | 'finger_on_art';
export type CleanupMode = 'art' | 'text';
export type Rotation = 0 | 90 | 180 | 270;

export const HANDMADE_ROLES: readonly HandmadeRole[] = ['cover', 'page', 'drawing', 'blank', 'other'];
export const HANDMADE_STATUSES: readonly HandmadeStatus[] = ['collecting', 'reading', 'review', 'confirmed', 'planned', 'interrupted'];
export const CLEANUP_FLAGS: readonly CleanupFlag[] = ['corners', 'cut_edge', 'two_pages', 'dark', 'blurry', 'finger_on_art'];
export const ROTATIONS: readonly Rotation[] = [0, 90, 180, 270];

/** How one photo is turned into its flat. The same recipe gives the same flat on the phone and on the server. */
export interface CleanupRecipe {
  v: 1;
  quad: Quad;
  quadSource: 'auto' | 'manual';
  rotate: Rotation;
  /** Which page of a two-page spread this photo keeps. */
  half?: 'left' | 'right';
  /** art (the cover): never binarized, chroma and paper texture kept. text (pages): contrast raised for reading. */
  mode: CleanupMode;
  /** radius: the light-field radius as a fraction of the page's long edge; gainCap: the most a pixel is brightened. */
  light: { radius: number; gainCap: number };
  showThrough: boolean;
  straighten: boolean;
  /** "Just crop it": the geometry, no tone changes. */
  geometryOnly?: boolean;
  /** "Use the photo as it is": no geometry, no tone changes. */
  asIs?: boolean;
}

export type LineKind = 'text' | 'break' | 'title' | 'the_end';
export const LINE_KINDS: readonly LineKind[] = ['text', 'break', 'title', 'the_end'];
export type UnclearWhy = 'cut_off' | 'faint' | 'smudged';
export const UNCLEAR_WHYS: readonly UnclearWhy[] = ['cut_off', 'faint', 'smudged'];

/** A word the reader was unsure of: [start, end) in the line's text, its best guess and other readings. */
export interface UnclearWord {
  start: number;
  end: number;
  guess: string;
  alts?: string[];
  why: UnclearWhy;
}

/** A quote in a line: [start, end) of its words inside the marks, who says it (a name id or "narrator"). */
export interface LineQuote {
  start: number;
  end: number;
  speakerId?: string;
  unsure?: boolean;
}

export interface ReadLine {
  id: string;
  /** The words exactly as written (the child's spelling). */
  text: string;
  /** The same line with only its spelling tidied (offered when the family turns "Keep the spelling" off). */
  tidy?: string;
  box: Box1000;
  /** How sure the reading is (0..1): from the two reads agreeing, not the model's own estimate. */
  conf: number;
  /** The strip re-read agreed with the page read. */
  agree?: boolean;
  kind: LineKind;
  unclear?: UnclearWord[];
  cut?: 'start' | 'end';
  /** The family typed this line. */
  edited?: boolean;
  /** The family checked this line's words. */
  checked?: boolean;
  quotes?: LineQuote[];
  /** A page turn the family added after this line. */
  breakAfter?: boolean;
  /** The family said this line is part of the story (never the title page's, even when it reads as the title). */
  story?: boolean;
}

export type PageReadStatus = 'ready' | 'failed' | 'unreadable';
export type PageKind = 'story' | 'cover' | 'drawing' | 'blank' | 'other';
/** Why a page could not be read (the tile says it in words). */
export type ReadFailure = 'blurry' | 'dark' | 'no_text' | 'error';

/** A page's reading (the Read step; written by the server only). */
export interface PageRead {
  /** readKeyOf(photo, model): a resume reads again only pages whose key changed. */
  key: string;
  status: PageReadStatus;
  model: string;
  kind: PageKind;
  startsMid: boolean;
  endsMid: boolean;
  pageNumberSeen?: string;
  lines: ReadLine[];
  /** A failed page: why, in a word the tile turns into a sentence. */
  why?: ReadFailure;
}

/** A figure the child drew on the cover. */
export interface CoverFigure {
  id: string;
  box: Box1000;
  kind: CastKind;
  look: Partial<CharacterLook>;
  palette: string[];
  characterId?: string;
  cropPath?: string;
}

/** The cover's reading (server only). The by-line keeps its box and salted token hashes; its words are never stored. */
export interface CoverRead {
  /** readKeyOf(cover photo, model). */
  key: string;
  model: string;
  photoId: string;
  title?: { box: Box1000; text: string };
  byline?: { box: Box1000; tokenHashes: string[] };
  figures: CoverFigure[];
  objects: { id: string; box: Box1000; name: string; cropPath?: string }[];
  /** The last try to read this cover failed (nothing new was found; the cover tile says so and offers to read it again). */
  failed?: true;
}

/** Why a page follows the one before it in the story order (the order strip words it). */
export type JoinWhy = 'page_number' | 'title' | 'sentence' | 'story' | 'capture' | 'family' | 'blank_last';
export const JOIN_WHYS: readonly JoinWhy[] = ['page_number', 'title', 'sentence', 'story', 'capture', 'family', 'blank_last'];

/** A name found in the story's words (a speaker the family can pick). */
export interface BookName {
  id: string;
  name: string;
}

/** The read's lease: a reading whose lease ran out was interrupted (session.ts recoveryOps). */
export interface ReadLease {
  startedAt: number;
  leaseUntil: number;
  model: string;
  /** The photos this read reads (the cover among them when it is read too): only their tiles show the scan line. */
  photoIds?: string[];
}

/** The family's choices about the words, and what they confirmed. */
export interface BookText {
  /** When the family said "These are the words" (server only). */
  confirmedAt?: number;
  spelling: 'as_written' | 'tidy';
  tags: 'keep' | 'drop';
  /** Who the story's "I" is (a name id). */
  narratorId?: string;
  /** Words confirmed (server only). */
  words: number;
  /** The confirmed source's hash (server only): an edit since shows "Changed since you confirmed". */
  hash?: string;
}

/** The platform text check on the words (server only): which pages it stopped, never the words. */
export interface BookCheck {
  /** Story pages from 1; 0 is the book's title. */
  blockedPages: number[];
  /** Stopped pages no second look can clear (a word-list stop, or a category only people decide). */
  finalPages?: number[];
  at: number;
  /** The source hash it checked. */
  hash: string;
  /** The second look ran and agreed. */
  second?: true;
}

export interface HandmadePhoto {
  /** The stored original's file name (a UUID): photoIdOf(ref.path). */
  id: string;
  /**
   * The original: private ref lane, ≤ 3072 px, metadata stripped on the phone and again on the server. Absent once the
   * family removed the photos of the book ("Remove the photos of the book"): the photo then keeps its reading, its role
   * and its place in the story, and (the cover only) its flat and public flat; nothing about it can change again.
   */
  ref?: RefAsset;
  role: HandmadeRole;
  /** The photo's place in capture order (a rank only, never a timestamp). */
  captureRank?: number;
  recipe: CleanupRecipe;
  recipeHash: string;
  /**
   * SERVER-ONLY. The cleaned page (derived, ref lane, 2048 px + 480/1080 variants), made from the recipe `flatHash`
   * names. It is the photo's page only while `flatHash === recipeHash` (book.ts currentFlat); after Fix corners it
   * waits, stale, for the new one, so an Undo brings the straightened page straight back.
   */
  flat?: AssetRef;
  /** SERVER-ONLY. The recipe hash `flat` was made from. */
  flatHash?: string;
  /** SERVER-ONLY. The cover with the by-line hidden (shared copies): its flat with the by-line box filled with paper. */
  publicFlat?: AssetRef;
  /** SERVER-ONLY. What `publicFlat` was made from (publicCover.ts maskKeyOf: the flat, the box, the paper). */
  publicFlatKey?: string;
  /** What the cleanup found (server-written; the client shows it in words). */
  cleanup: { confidence: number; flags: CleanupFlag[] };
  /** SERVER-ONLY. The page's reading. */
  read?: PageRead;
}

/** The child's notebook paper, measured on the cover (fractions of the page: rule pitch/first/width of its height,
 *  margin x of its width). */
export interface PaperSpec {
  base: string;
  rule?: { color: string; pitch: number; first: number; width: number };
  margin?: { color: string; x: number };
  aspect: number;
}

/** The artist's hand, measured on the cover (fingerprint.ts measureHand). The palette is measured from the first flatten
 *  of the cover; the four style measures arrive with the cast and look build and are absent until then: strokeW is the
 *  marker's width as a fraction of the page width, crayonHf the crayon's stroke texture, shadingLf the slow tone change
 *  across a fill, detail the edge density (each 0..1). */
export interface HandFingerprint {
  strokeW?: number;
  crayonHf?: number;
  shadingLf?: number;
  detail?: number;
  palette: string[];
}

/**
 * A figure or a thing the family boxed on a photo ("Pick from another page", "Add a box" on the cover), or a drawing
 * they snapped for someone who appears only in the words ("Draw them yourself and snap it": its whole page). The build
 * crops it like a cover figure and adopts it as that character's sheet. Kind 'look' (no character): a drawing snapped
 * for a book whose cover has no drawings, which the look is taken from (the board, the style references, the hand).
 */
export interface HandmadePick {
  id: string;
  photoId: string;
  box: Box1000;
  kind: 'figure' | 'prop' | 'look';
  /** The cast member it is (a doc.cast id, castIdOfName for a name in the words). */
  characterId?: string;
  /** SERVER-ONLY. The crop the build made of it. */
  cropPath?: string;
}

/** SERVER-ONLY. What the last build made (handmade_build): skipped when nothing it reads changed. */
export interface BookBuild {
  at: number;
  /** The inputs it was made from (the cover's flat, the figures, the picks, the names, the words). */
  hash: string;
  /** The drawing-only board it set as the style board. */
  board?: string;
  /** What the board, the two style references and the measured hand were made from (the drawing's flat, the paper,
   *  the writing and the drawn boxes): unchanged, the next build keeps them, so naming a figure never makes a new
   *  board (and never marks a drawn page out of date). */
  boardKey?: string;
}

export type HandmadeOrderItem = { photoId: string } | { gapId: string; state: 'suspected' | 'dismissed' | 'continue' };

/** What the style meter found on a drawn page (fingerprint.ts styleMeter): 0..1, and what drifted from the cover. */
export type HandmadeFitFlag = 'too_polished' | 'thin_lines' | 'shading' | 'off_palette' | 'too_detailed';
export const HANDMADE_FIT_FLAGS: readonly HandmadeFitFlag[] = ['too_polished', 'thin_lines', 'shading', 'off_palette', 'too_detailed'];
export interface HandmadeFit {
  score: number;
  flags: HandmadeFitFlag[];
}

/** The family's verdict on page 1 beside the cover (the Style check). */
export type PilotVerdict = 'looks_right' | 'not_quite';
export const PILOT_VERDICTS: readonly PilotVerdict[] = ['looks_right', 'not_quite'];

/** Page 1 first: the page drawn before the rest (the server's), and what the family said of it. */
export interface HandmadePilot {
  pageId: string;
  verdict?: PilotVerdict;
}

export interface HandmadeBook {
  v: 1;
  status: HandmadeStatus;
  /** ≤ DOC_LIMITS.handmadePhotos, in upload order. */
  photos: HandmadePhoto[];
  /** Story order (photos and suspected gaps). Every photo is listed once. */
  order: HandmadeOrderItem[];
  coverPhotoId?: string;
  paper?: PaperSpec;
  hand?: HandFingerprint;
  /**
   * Shared and public copies hide the artist's name by default. `box` is the family's own box over the name (drawn when
   * none was found, or adjusted): it wins over the cover read's by-line box.
   */
  share: BookShare;
  /** SERVER-ONLY. The read in progress (its lease). */
  read?: ReadLease;
  /** SERVER-ONLY. The cover's reading. */
  cover?: CoverRead;
  /** The family's choices about the words (confirmedAt, words and hash are the server's). */
  text?: BookText;
  /** SERVER-ONLY. Names found in the words. */
  names?: BookName[];
  /** SERVER-ONLY. Why each page follows the one before it (photo id → reason). */
  joins?: Record<string, JoinWhy>;
  /**
   * SERVER-ONLY. The story pages in the order the writing gave them (the order `joins` were found for). Pages the family
   * moved since then are in their order, not the writing's: a later read keeps it (familyOrdered).
   */
  solvedOrder?: string[];
  /** SERVER-ONLY. The last text check that stopped the words. */
  check?: BookCheck;
  /** Figures and things boxed on other photos, and drawings snapped for a character. */
  picks?: HandmadePick[];
  /** SERVER-ONLY. The last cast and look build. */
  build?: BookBuild;
  /**
   * Storyboard lines whose words were fixed in Check since the last confirm (line id → the text they letter now): they
   * take the fixed words when the words are confirmed again (verbatim.ts remapBoundLines, refillConfirmed). Written by
   * the appliers on both sides, never by a patch.
   */
  refill?: Record<string, string>;
  /** Page 1 first (the server sets the page when it offers it; the family's verdict on the Style check). */
  pilot?: HandmadePilot;
  /** SERVER-ONLY. When the family removed the photos of the book (the originals and the page flats are gone). */
  photosRemovedAt?: number;
  /** SERVER-ONLY. Files of the removed photos storage couldn't delete yet ("Remove the photos" again finishes it). */
  removePending?: string[];
}

/** How shared copies show the cover (publicCover.ts). */
export interface BookShare {
  hideByline: boolean;
  /** The family's box over the name (per-mille of the cover's flat). */
  box?: Box1000;
  /**
   * The cover photo that box was drawn on (a box never moves onto another photo made the cover later). Absent for a box
   * drawn on a child's cover whose photo had left the book (removed from the bench): it is kept with that image alone.
   */
  boxFor?: string;
  /** The cover image that box was drawn on (a turned or re-cropped cover, or another version of it, needs a new box). */
  boxOn?: string;
  /** The family said this cover photo has no name on it ("There's no name"): a different cover photo is hidden again. */
  noNameFor?: string;
  /**
   * SERVER-ONLY. The masked copy of a child's cover whose photo is no longer in the book (the cover photo removed from the
   * bench while its straight page stays the comic's cover): kept here, as a cover photo keeps its own `publicFlat`.
   */
  publicFlat?: AssetRef;
  /** SERVER-ONLY. What that copy was made from (publicCover.ts maskKeyOf). */
  publicFlatKey?: string;
}
