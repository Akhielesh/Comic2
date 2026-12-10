// Pro Edit client part "assets" (master plan §2.12 PE-ASSETS; fn-effects, docs/features/pro-edit.md § Effects for
// everyone): effects and sound words. Ready: the Pro workspace mounts its panel (AssetsPanel, the Effects picker) lazily
// through loadPanel, and the easy editor opens the same picker in the Effects drawer through loadEffectsDrawer
// (board/EffectsEntry.tsx). Stickers stay behind COMIC_PRO_STICKERS and the licence gate (no catalogue yet); looks,
// recipes and samples are later packages' (no `samples` here, so "Start from a sample" stays hidden).
//
// This index is on the Easy path (useProEditor imports it statically): it holds the part flag and two lazy doors only.
// Every Pro edit is free software: this folder never imports editActionFor and never calls studio.act
// (proEdit.contract.test.ts scans it).

import type { ProEditPart } from '../../../../shared/comic/pro/types';

export const part: ProEditPart = { id: 'assets', ready: true };

/** The Pro workspace's Assets panel (the Effects picker), loaded when the part mounts. */
export const loadPanel = () => import('./AssetsPanel');

/** The Effects drawer (easy editor, VIS-1's "Add weather"), loaded when it first opens. */
export const loadEffectsDrawer = () => import('./EffectsDrawer');
