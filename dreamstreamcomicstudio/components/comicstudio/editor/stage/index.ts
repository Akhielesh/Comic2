// Pro Edit client part "stage" (master plan §2.12). PE-0 stub with fixed export names; PE-STAGE completes it in place.
//
// Builds: The stage for overlays: hit layer, handles, smart guides, drag (one op on release), carry and the clipboard.
//
// fn-effects ships the first piece for everyone, Pro or not: OverlayHandles (the selected overlay's box, move and corner
// handles, one op on release), which the page editor loads lazily through loadOverlayHandles the first time an overlay is
// selected. The part itself stays not ready (no smart guides, carry or clipboard yet), so the Pro shell mounts nothing
// for it. Every Pro edit is free software: this folder never imports editActionFor and never calls studio.act
// (proEdit.contract.test.ts scans it).

import type { ProEditPart } from '../../../../shared/comic/pro/types';

export const part: ProEditPart = { id: 'stage', ready: false };

/** The selected overlay's handles (lazy: the transform engine stays out of the page editor's first load). */
export const loadOverlayHandles = () => import('./OverlayHandles');
