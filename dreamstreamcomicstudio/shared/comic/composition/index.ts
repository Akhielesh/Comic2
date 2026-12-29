// Page compositions (LAY-1; docs/features/page-compositions.md): one catalog of page layouts in families, one solver,
// one `differs` rule, one chooser and one op. shared/comic/ops.ts imports ops.ts directly (never this barrel), so the
// doc's op path stays free of the chooser.

export * from './catalog.js';
export * from './solve.js';
export * from './signature.js';
export * from './flow.js';
export * from './audience.js';
export * from './family.js';
export * from './why.js';
export * from './fit.js';
export * from './pacing.js';
export * from './ops.js';
export * from './choose.js';
export * from './draftLines.js';
export * from './hint.js';
export * from './change.js';
export * from './cells.js';
export * from './designs.js';
export * from './designOps.js';
export * from './plate.js';
