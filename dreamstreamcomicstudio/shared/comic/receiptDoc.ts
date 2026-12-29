// Work receipts: the stored shape (docs/features/work-receipts.md). Pure, no runtime import of ops or undo, so doc.ts
// can normalize a message's receipt without an import cycle. The builder and the item states live in receipt.ts.
//
// A receipt sits on a Director reply (`Msg.receipt`): what the turn changed, one item per thing it changed, each with
// its own Undo; the drawings it started; and the steps it took ("Updating the cast", Done / Couldn't finish). It is
// built on the server from the turn's own commits, never by a model, and holds no amounts.

import type { DocOp } from './ops.js';
import type { RenderTarget } from './doc.js';

/** What an item changed (picks the row's word and nothing else). */
export type ReceiptKind =
  | 'story'
  | 'notes'
  | 'format'
  | 'settings'
  | 'script'
  | 'look'
  | 'cast'
  | 'place'
  | 'page'
  | 'pages'
  | 'cover'
  | 'lettering'
  | 'photos'
  | 'languages'
  | 'book'
  | 'plan'
  | 'drawing'
  | 'other';

export const RECEIPT_KINDS: readonly ReceiptKind[] = [
  'story', 'notes', 'format', 'settings', 'script', 'look', 'cast', 'place', 'page', 'pages', 'cover', 'lettering',
  'photos', 'languages', 'book', 'plan', 'drawing', 'other'
];

export interface ReceiptDraw {
  /** What the turn started drawing (pages, the cover, sheets). */
  targets: RenderTarget[];
  /** A redraw of ONE target that already had a picture: the picture it had, which "Keep the previous version" puts back
   *  (a free `restore_render`). Absent for a first drawing or a group. */
  prev?: string;
}

export interface ReceiptItem {
  /** Stable within its receipt ("character:c_1", "page:pg_2", "draw:page:pg_3"). */
  id: string;
  kind: ReceiptKind;
  /** The row's lead word: "Cast", "Page 3", "Drawing". */
  target: string;
  /** "Maya’s outfit is now “red jacket”" (already in the reader's voice). */
  label: string;
  /** True when `undo` and `check` are present: the item can be undone on its own, exactly. */
  undoable: boolean;
  /** Client-patchable ops that put back what this item changed (a free patch). */
  undo?: DocOp[];
  /** The "still in effect" proof: ops that would put back what the Director left at exactly the keys `undo` writes. While
   *  they would change nothing, the change is live; once `undo` would change nothing instead, it is undone; when
   *  neither holds, something changed it since and the item is never partly undone. `check` is also its Redo. */
  check?: DocOp[];
  /** Drawing items (no Undo: a drawing is never refunded; a redraw offers its previous version instead). */
  draw?: ReceiptDraw;
}

export interface ReceiptStep {
  /** "Updating the cast". */
  label: string;
  ok: boolean;
}

export interface Receipt {
  items: ReceiptItem[];
  /** The turn's tool steps, in order (what the live line showed while it worked). */
  steps?: ReceiptStep[];
  /** Changes past the item cap (counted in the row, not listed). */
  more?: number;
}

export const RECEIPT_LIMITS = {
  items: 12,
  steps: 12,
  label: 140,
  target: 40,
  id: 80,
  /** Ops in one item's undo (and in its check). */
  opsPerItem: 60,
  /** One item's undo + check, serialized. Larger changes stay listed without their Undo. */
  itemBytes: 4000,
  /** Every item's undo + check in one receipt (receipt.ts drops the Undo of the last items past it). */
  receiptBytes: 12000,
  drawTargets: 60,
  /** A structure change is one item with one Undo (its pages only make sense together), so it may hold more. */
  structureOps: 260,
  structureBytes: 48000,
  /** The whole comic in another format (pages_flow): room for forty regrouped pages, with what each says about itself
   *  before and after. */
  flowBytes: 200000
} as const;

/** The item a turn's structure change is on (structure/card.ts STRUCTURE_ITEM). */
const STRUCTURE_ID = 'structure';
/** The caps of one item's undo and check, by what its undo does. */
export const itemCaps = (id: string, undo: readonly { op?: unknown }[] = []): { ops: number; bytes: number } =>
  id === STRUCTURE_ID ? { ops: RECEIPT_LIMITS.structureOps, bytes: undo.some((o) => o.op === 'pages_flow') ? RECEIPT_LIMITS.flowBytes : RECEIPT_LIMITS.structureBytes } : { ops: RECEIPT_LIMITS.opsPerItem, bytes: RECEIPT_LIMITS.itemBytes };

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);
const clipText = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

const DRAW_KINDS = new Set(['page', 'cover', 'sheet', 'place', 'style_option']);
const normalizeTarget = (v: unknown): RenderTarget | null => {
  if (!isRec(v) || typeof v.kind !== 'string' || !DRAW_KINDS.has(v.kind)) return null;
  if (v.kind === 'cover') return { kind: 'cover' };
  return typeof v.id === 'string' && v.id && v.id.length <= 80 ? ({ kind: v.kind, id: v.id } as RenderTarget) : null;
};

/** A stored op list: plain op objects, within the caps. null when absent, malformed or too big. */
const normalizeOps = (v: unknown, max: number = RECEIPT_LIMITS.opsPerItem): DocOp[] | null => {
  if (!Array.isArray(v) || !v.length || v.length > max) return null;
  if (!v.every((op) => isRec(op) && typeof op.op === 'string' && op.op.length <= 40)) return null;
  return v as DocOp[];
};

const normalizeItem = (v: unknown): ReceiptItem | null => {
  if (!isRec(v)) return null;
  const id = clipText(v.id, RECEIPT_LIMITS.id);
  const label = clipText(v.label, RECEIPT_LIMITS.label);
  if (!id || !label) return null;
  const kind = RECEIPT_KINDS.includes(v.kind as ReceiptKind) ? (v.kind as ReceiptKind) : 'other';
  const item: ReceiptItem = { id, kind, target: clipText(v.target, RECEIPT_LIMITS.target), label, undoable: false };
  if (v.undoable === true) {
    const caps = itemCaps(id);
    const undo = normalizeOps(v.undo, caps.ops);
    const check = normalizeOps(v.check, caps.ops);
    if (undo && check && JSON.stringify(undo).length + JSON.stringify(check).length <= itemCaps(id, undo).bytes) {
      item.undoable = true;
      item.undo = undo;
      item.check = check;
    }
  }
  if (isRec(v.draw)) {
    const targets = (Array.isArray(v.draw.targets) ? v.draw.targets : [])
      .slice(0, RECEIPT_LIMITS.drawTargets)
      .map(normalizeTarget)
      .filter((t): t is RenderTarget => !!t);
    if (targets.length) {
      item.draw = { targets };
      const prev = typeof v.draw.prev === 'string' && v.draw.prev.length <= 400 ? v.draw.prev : '';
      if (prev && targets.length === 1) item.draw.prev = prev;
      // A drawing is never undone with ops.
      item.undoable = false;
      delete item.undo;
      delete item.check;
    }
  }
  return item;
};

/** Validate a stored receipt (older messages have none). Junk is dropped; caps hold; undefined when nothing is left. */
export function normalizeReceipt(raw: unknown): Receipt | undefined {
  if (!isRec(raw)) return undefined;
  const items: ReceiptItem[] = [];
  const seen = new Set<string>();
  for (const v of Array.isArray(raw.items) ? raw.items.slice(0, RECEIPT_LIMITS.items) : []) {
    const item = normalizeItem(v);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  // The receipt-wide cap: past it, the last items keep their words and lose their Undo.
  let bytes = 0;
  for (const item of items) {
    if (!item.undoable || item.id === STRUCTURE_ID) continue;
    bytes += JSON.stringify(item.undo).length + JSON.stringify(item.check).length;
    if (bytes > RECEIPT_LIMITS.receiptBytes) {
      item.undoable = false;
      delete item.undo;
      delete item.check;
    }
  }
  const steps: ReceiptStep[] = [];
  for (const v of Array.isArray(raw.steps) ? raw.steps.slice(0, RECEIPT_LIMITS.steps) : []) {
    const label = isRec(v) ? clipText(v.label, RECEIPT_LIMITS.label) : '';
    if (label) steps.push({ label, ok: (v as Rec).ok !== false });
  }
  const more = typeof raw.more === 'number' && Number.isFinite(raw.more) && raw.more >= 1 ? Math.min(999, Math.floor(raw.more)) : 0;
  if (!items.length && !steps.length && !more) return undefined;
  return { items, ...(steps.length ? { steps } : {}), ...(more ? { more } : {}) };
}

/** Changes the receipt counts: its items plus the ones past the cap. */
export const receiptCount = (r: Receipt | undefined): number => (r ? r.items.length + (r.more ?? 0) : 0);
/** Steps of the turn that did not finish. */
export const failedSteps = (r: Receipt | undefined): ReceiptStep[] => (r?.steps || []).filter((s) => !s.ok);
/** Whether a reply shows its receipt row: something changed, or a step could not finish. */
export const receiptShows = (r: Receipt | undefined): r is Receipt => !!r && (receiptCount(r) > 0 || failedSteps(r).length > 0);
