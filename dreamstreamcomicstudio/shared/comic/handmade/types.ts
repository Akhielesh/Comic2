// Handmade Books: the data a photographed handmade book keeps in the private comic doc (doc.handmade).
//
// The family photographs a child's book (the cover and its pages); each photo is cleaned by software only (geometry
// and global tone, never a model) into a straight page called its "flat". The cover's flat becomes the comic's cover
// as it is. Everything here is private: doc.handmade never enters a public snapshot (snapshot.ts is an allow-list)
// and History never rewinds it (history/sections.ts: excluded, forward-only like the composer inbox).
//
// Shapes follow the product spec §5.2. Points are normalized to the upright original photo (0..1, origin top-left);
// quads run top-left, top-right, bottom-right, bottom-left.

import type { AssetRef, RefAsset } from '../doc.js';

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

export interface ReadLine {
  id: string;
  text: string;
  tidy?: string;
  box: Box1000;
  conf: number;
  agree?: boolean;
  kind: 'text' | 'break' | 'title' | 'the_end';
  unclear?: { start: number; end: number; guess: string; alts?: string[]; why: 'cut_off' | 'faint' | 'smudged' }[];
  cut?: 'start' | 'end';
  edited?: boolean;
  checked?: boolean;
  quotes?: { start: number; end: number; speakerId?: string; unsure?: boolean }[];
}

/** A page's reading (the Read step; written by the server only). */
export interface PageRead {
  key: string;
  status: 'ready' | 'failed' | 'unreadable';
  model: string;
  kind: 'story' | 'cover' | 'drawing' | 'blank' | 'other';
  startsMid: boolean;
  endsMid: boolean;
  pageNumberSeen?: string;
  lines: ReadLine[];
}

export interface HandmadePhoto {
  /** The stored original's file name (a UUID): photoIdOf(ref.path). */
  id: string;
  /** The original: private ref lane, ≤ 3072 px, metadata stripped on the phone and again on the server. */
  ref: RefAsset;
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
  /** SERVER-ONLY. The cover with the by-line hidden (shared copies). */
  publicFlat?: AssetRef;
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

/** The artist's hand, measured on the cover. The palette is measured from the first flatten of the cover; the four
 *  style measures arrive with the style baseline and are absent until then. */
export interface HandFingerprint {
  strokeW?: number;
  crayonHf?: number;
  shadingLf?: number;
  detail?: number;
  palette: string[];
}

export type HandmadeOrderItem = { photoId: string } | { gapId: string; state: 'suspected' | 'dismissed' | 'continue' };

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
  /** Shared and public copies hide the artist's name by default. */
  share: { hideByline: boolean };
}
