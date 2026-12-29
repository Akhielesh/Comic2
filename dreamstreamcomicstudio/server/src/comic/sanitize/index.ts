// Client-patch sanitizer registry (contract §5.4 / §12.1; created in wave 0 by P0-B, FROZEN in wave 1).
//
// jobs.ts sanitizePatchOps() keeps the sanitizers for the 17 original patchable ops and
// dispatches every other CLIENT_PATCHABLE_OPS member through OP_SANITIZERS; then the
// PATCH_SCREENS run over the whole batch. An op that is patchable but has no sanitizer is
// rejected (400), so nothing reaches the doc unvalidated.

import { PRO_EDIT_OPS_PATCHABLE } from '../../../../shared/comic/ops.js';
import { createKeyedRegistry, type OpSanitizer, type PatchScreen } from '../extensions.js';
import { I18N_SANITIZERS } from './i18n.js';
import { LETTERING_SANITIZERS } from './lettering.js';
import { MODELS_SANITIZERS } from './models.js';
import { READER_SANITIZERS } from './reader.js';
import { REFS_SANITIZERS } from './refs.js';
import { SAFETY_SANITIZERS, safetyPatchScreen } from './safety.js';
import { TIMELINE_SANITIZERS } from './timeline.js';
// --- Handmade Books: the Book bench's free edits (order, role, cleanup recipe) ---
import { HANDMADE_SANITIZERS } from './handmade.js';
// --- Your drawings lead: the drawings lead the look, a drawing starred or hidden ---
import { STYLE_SANITIZERS } from './style.js';
// --- Releases (PUB-1): the link card's design ---
import { RELEASE_SANITIZERS } from './release.js';
// --- Collections (PUB-3): a collection's own design ---
import { COLLECTION_SANITIZERS } from './collection.js';
// --- Ship 2 (K2b; pro plan §5.3): panels as objects and consistency data (PRO_PAGE_OPS_PATCHABLE is on with them) ---
import { CONSISTENCY_SANITIZERS } from './consistency.js';
import { PANELS_SANITIZERS } from './panels.js';
// --- Pro Edit (master plan §2.3; PE-SERVER): page motion, registered only while PRO_EDIT_OPS_PATCHABLE is on ---
import { MOTION_SANITIZERS, motionPatchScreen } from './motion.js';

/** Ops whose client patches jobs.ts sanitizes itself (P1-JOBS extends their new fields there). */
export const CORE_PATCH_OPS: ReadonlySet<string> = new Set([
  'brief', 'note_add', 'format', 'settings', 'source', 'style', 'character', 'character_remove', 'place',
  'place_remove', 'page', 'panel', 'line', 'line_move', 'balloons', 'balloon', 'cover', 'plan_status',
  // Reshape the book: checked through the smaller ops it stands for (sanitize/flow.ts).
  'pages_flow'
]);

const registry = createKeyedRegistry<OpSanitizer>({
  what: 'op sanitizer',
  keyOf: (s) => s.op,
  reserved: CORE_PATCH_OPS,
  // MODELS_SANITIZERS is empty on purpose (image_model is never client-patchable; models.md §3.4) and listed for symmetry.
  lists: () => [
    LETTERING_SANITIZERS,
    TIMELINE_SANITIZERS,
    SAFETY_SANITIZERS,
    I18N_SANITIZERS,
    REFS_SANITIZERS,
    READER_SANITIZERS,
    MODELS_SANITIZERS,
    PANELS_SANITIZERS,
    CONSISTENCY_SANITIZERS,
    HANDMADE_SANITIZERS,
    STYLE_SANITIZERS,
    RELEASE_SANITIZERS,
    COLLECTION_SANITIZERS,
    // Every registered op must be client-patchable (extensions.test.ts), so the motion ops join with the switch: the S2
    // integration's flip of PRO_EDIT_OPS_PATCHABLE (shared/comic/ops.ts) registers them and their batch screen at once.
    ...(PRO_EDIT_OPS_PATCHABLE ? [MOTION_SANITIZERS] : [])
  ]
});

/** op → sanitizer for every feature op (null-prototype object). */
export const OP_SANITIZERS: Record<string, OpSanitizer> = registry.table;

/** The sanitizer for a feature op, or undefined (core and unknown ops). Prototype-safe. */
export const opSanitizerFor = (op: string): OpSanitizer | undefined => registry.get(op);

/** Whole-batch screens, in order, after the per-op sanitizers. The motion budgets screen (sanitize/motion.ts) runs only
 *  while the motion ops are client-patchable: no batch can carry one otherwise. */
export function patchScreens(): PatchScreen[] {
  return PRO_EDIT_OPS_PATCHABLE ? [safetyPatchScreen, motionPatchScreen] : [safetyPatchScreen];
}
