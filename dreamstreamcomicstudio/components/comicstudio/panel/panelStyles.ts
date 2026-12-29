// The side panel's row recipes (SH-C1): one hover tint and one "current" tint for every row in the panel and its rail
// (the board tabs, the comics, the destinations), ink only, token radii, the FOCUS_RING, 44 px targets. The frame's
// own controls (comicCreationWorkspace.css) read the same hover tint (tests/config/creationWorkspaceTokens.test.ts).

import { ACCENT_FILL, ACCENT_FILL_HOVER, FOCUS_RING, FOCUS_RING_FLUSH, ON_ACCENT_TEXT } from '../../chat/studioDesign';

/** The tint under a row the pointer is on. Not --ds-hover: that is the panel's own fill, so nothing would show. */
export const PANEL_HOVER_TINT = 'var(--ds-active)';
/** The tint of the current row (the open tab, the comic you are in): the hover tint, in heavier ink. */
export const PANEL_CURRENT_TINT = 'var(--ds-active)';

/** A full-width row: icon, words, an optional count. */
export const PANEL_ROW = `flex min-h-11 w-full min-w-0 shrink-0 items-center gap-3 rounded-[var(--ds-radius-control)] px-3 text-sm ${FOCUS_RING} disabled:cursor-default disabled:opacity-50`;
/** A single-line row: 36 px under a mouse, 44 px for touch, so a comic's sections fit a laptop's height without scrolling. */
export const PANEL_ROW_SHORT = 'min-h-9 coarse:min-h-11';
/** One place in the foot's row: its icon over its word, 44 px tall, every one the same width. */
export const PANEL_FOOT_ITEM = `flex min-h-11 w-full min-w-0 flex-col items-center justify-center gap-0.5 rounded-[var(--ds-radius-control)] text-[length:var(--ds-text-xs)] leading-4 text-[var(--ds-muted)] hover:bg-[var(--ds-active)] hover:text-[var(--ds-ink)] [&_svg]:h-4 [&_svg]:w-4 ${FOCUS_RING_FLUSH} disabled:cursor-default disabled:opacity-50`;
/** A slim-rail item: a 40 px icon target, 44 px for touch. */
export const RAIL_ITEM = `flex h-10 w-11 shrink-0 items-center justify-center rounded-[var(--ds-radius-control)] text-sm ${FOCUS_RING} disabled:cursor-default disabled:opacity-50 coarse:h-11`;
export const PANEL_ROW_IDLE = 'text-[var(--ds-muted)] hover:bg-[var(--ds-active)] hover:text-[var(--ds-ink)]';
export const PANEL_ROW_INK = 'text-[var(--ds-ink)] hover:bg-[var(--ds-active)]';
export const PANEL_ROW_CURRENT = 'bg-[var(--ds-active)] font-semibold text-[var(--ds-ink)]';

/**
 * New comic on My comics: the view's one fill (ink under the skin, never the public chrome's cobalt). On its own view
 * it is an outline (the idea form's Start is that view's fill); anywhere else a plain row.
 */
export const PANEL_FILL = `${ACCENT_FILL} ${ON_ACCENT_TEXT} ${ACCENT_FILL_HOVER} font-semibold`;
export const PANEL_OUTLINE = 'bg-[var(--ds-raised)] font-semibold text-[var(--ds-ink)] shadow-[inset_0_0_0_1px_var(--ds-hairline)] hover:bg-[var(--ds-hover)]';
