/**
 * Chat Studio "calm studio" design language — inspired by Claude.ai + macOS glass.
 *
 * Chat Studio deliberately does NOT use the comic kit (`border-2 border-black`,
 * `shadow-comic`, brand-yellow, `font-display`). Inside the chat shell, always
 * compose from these constants instead. Tailwind scans this file (it's under
 * components/**), so arbitrary values here are safe to use.
 *
 * Every constant is token-driven (`--ds-*` in index.css). The defaults of those tokens
 * reproduce the classes these constants used to spell out (rounded-2xl, duration-200,
 * backdrop-blur-md, …) except where a text pairing fell below 4.5:1
 * (tests/config/tokenContrast.test.ts): ACCENT_TEXT reads the deeper readable accent, the
 * label on an accent fill (ON_ACCENT_TEXT, so PRIMARY_BTN) is ink instead of white, and the
 * muted ink and the status text move a shade toward more contrast. A skin
 * (`[data-ds-skin="atlas"]`, see docs/design/atlas-skin.md) restyles everything built from
 * them by overriding the tokens — Comic Studio imports this file too, so its look follows the
 * skin while chat, settings and home keep the default tokens.
 */

// ---------------------------------------------------------------------------
// Surfaces
// ---------------------------------------------------------------------------

/** Warm paper canvas behind the whole chat shell. */
export const CANVAS_BG = 'bg-[var(--ds-canvas)]';

/** Slightly deeper paper for the sidebar column. */
export const SIDEBAR_BG = 'bg-[var(--ds-sidebar)]';

/**
 * Floating glass surface (panels, toolbars, menus). The blur is the glass token (bridge D3): 12 px
 * (blur-md) by default, 0 under the Atlas skin, whose surfaces are opaque — the sticky header's own blur
 * (--ds-header-blur, HEADER_GLASS) is the only frosted glass there.
 */
export const GLASS = 'bg-[var(--ds-surface-soft)] backdrop-blur-[var(--ds-glass-blur)]';

/** Stronger glass for the composer bar and modals that sit over content (the same glass blur). */
export const GLASS_STRONG = 'bg-[var(--ds-surface)] backdrop-blur-[var(--ds-glass-blur)]';

// ---------------------------------------------------------------------------
// Lines, depth, shape
// ---------------------------------------------------------------------------

/** Hairline border — the ONLY border weight used inside Chat Studio. */
export const HAIRLINE = 'border border-[var(--ds-hairline)]';

/** Soft ambient shadow — never the comic offset shadow. */
export const SHADOW_SOFT = 'shadow-[shadow:var(--ds-shadow-soft)]';

/** Panel radius (1rem = rounded-2xl by default). */
export const RADIUS_PANEL = 'rounded-[var(--ds-radius-panel)]';

/** Control radius (buttons, inputs; 0.75rem = rounded-xl by default). */
export const RADIUS_CONTROL = 'rounded-[var(--ds-radius-control)]';

/** Pill radius (chips, toggles; rounded-full by default). */
export const RADIUS_PILL = 'rounded-[var(--ds-radius-chip)]';

// ---------------------------------------------------------------------------
// Long words (docs/design/design-system.md "Long words")
// ---------------------------------------------------------------------------

/** The one long-word rule: a URL, an id or a long compound word may break inside its box instead of leaving it. */
export const WRAP_TEXT = 'min-w-0 [overflow-wrap:anywhere]';
/** A one-line label that may be cut: an ellipsis inside the edge. Only for labels that carry no unique information. */
export const CLIP_TEXT = 'min-w-0 truncate';
/** A label that carries information (a file, a style, a link): up to two lines, then an ellipsis. */
export const TWO_LINE_TEXT = 'min-w-0 [overflow-wrap:anywhere] line-clamp-2';

// ---------------------------------------------------------------------------
// Color & type
// ---------------------------------------------------------------------------

/** Primary ink text. */
export const INK = 'text-[var(--ds-ink)]';

/** Muted/secondary text. */
export const MUTED = 'text-[var(--ds-muted)]';

/**
 * Terracotta accent hex values for the rare inline-style need. LIGHT THEME ONLY, and they never
 * follow the dark theme or a skin — prefer the var() utilities below (ACCENT_TEXT, ACCENT_FILL, …)
 * whenever a class can do it. The brand accent measures ~3:1 on the paper: it is never text.
 * ACCENT_TEXT_HEX is the light --ds-accent-text (readable accent text; 2.5:1 on the DARK canvas, so
 * not for dark surfaces); ACCENT_FILL_HEX is the light --ds-accent-fill (= the brand), which carries
 * an ink label (--ds-on-accent), never white.
 */
export const ACCENT_HEX = '#D97757';
export const ACCENT_HOVER_HEX = '#c2643f';
export const ACCENT_TEXT_HEX = '#A0472A';
export const ACCENT_FILL_HEX = '#D97757';

/**
 * Accent utilities (terracotta by default; ink under the Atlas skin). ACCENT_BG is the brand fill
 * for marks that carry no text (dots, bars, toggle tracks); a fill that carries a label or a glyph
 * uses ACCENT_FILL (+ ACCENT_FILL_HOVER) with ON_ACCENT_TEXT — by default the same brand terracotta
 * under an ink label, ≥ 4.5:1 in both themes (index.css routes the older
 * `bg-[var(--ds-accent)] text-white` pairing there too).
 */
export const ACCENT_BG = 'bg-[var(--ds-accent)]';
export const ACCENT_BG_HOVER = 'hover:bg-[var(--ds-accent-hover)]';
/** Accent-coloured text and the icons beside it: the readable accent (≥ 4.5:1 on every studio surface). */
export const ACCENT_TEXT = 'text-[var(--ds-accent-text)]';
/** Solid accent fill that carries text (primary buttons, badges, chips). */
export const ACCENT_FILL = 'bg-[var(--ds-accent-fill)]';
export const ACCENT_FILL_HOVER = 'hover:bg-[var(--ds-accent-fill-hover)]';
/** Text on a solid accent fill (ink on the terracotta by default; white on ink in Atlas light, ink on paper in Atlas dark). */
export const ON_ACCENT_TEXT = 'text-[var(--ds-on-accent)]';
/** Soft accent tint for active/selected rows (= the old bg-[#D97757]/10 by default). */
export const ACCENT_SOFT_BG = 'bg-[var(--ds-accent-soft)]';

/** Display face for headings (index.css: inherits the body face by default, Space Grotesk under Atlas). */
export const FONT_DISPLAY = 'ds-font-display';

/** Headings inside chat: quiet semibold, never comic display lettering. */
export const HEADING = `font-semibold tracking-tight text-[var(--ds-ink)] ${FONT_DISPLAY}`;

/** Quiet small-caps label (section/group headers). */
export const LABEL = 'text-[10px] font-semibold uppercase tracking-wider text-[var(--ds-muted)]';

// ---------------------------------------------------------------------------
// Status tones (mirrors Atlas's tone.ts). Hue only ever carries meaning and is always
// paired with a word or an icon — never colour alone.
// ---------------------------------------------------------------------------

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

/** Readable status text (and the icon next to it): the `-text` tokens stay ≥ 4.5:1 on the page. */
export const TONE_TEXT: Record<StatusTone, string> = {
  success: 'text-[var(--ds-success-text)]',
  warning: 'text-[var(--ds-warning-text)]',
  danger: 'text-[var(--ds-danger-text)]',
  info: 'text-[var(--ds-info-text)]',
  neutral: 'text-[var(--ds-muted)]'
};

/** A tinted panel, chip or banner background with a matching border (danger tints read the danger mark, as TONE_FILL). */
export const TONE_SURFACE: Record<StatusTone, string> = {
  success: 'border-[color:color-mix(in_srgb,var(--ds-success)_30%,transparent)] bg-[color:color-mix(in_srgb,var(--ds-success)_10%,transparent)]',
  warning: 'border-[color:color-mix(in_srgb,var(--ds-warning)_40%,transparent)] bg-[color:color-mix(in_srgb,var(--ds-warning)_10%,transparent)]',
  danger: 'border-[color:color-mix(in_srgb,var(--ds-danger-mark)_30%,transparent)] bg-[color:color-mix(in_srgb,var(--ds-danger-mark)_10%,transparent)]',
  info: 'border-[color:color-mix(in_srgb,var(--ds-info)_30%,transparent)] bg-[color:color-mix(in_srgb,var(--ds-info)_10%,transparent)]',
  neutral: 'border-[var(--ds-hairline)] bg-[var(--ds-well-strong)]'
};

/**
 * Small solid marks: status dots, bar fills, progress segments. Danger reads the danger MARK: the
 * same red outside the skin and in Atlas light, the brighter Atlas red in Atlas dark, where the deep
 * red (kept for fills under white text) is under 3:1 as a dot on the page.
 */
export const TONE_FILL: Record<StatusTone, string> = {
  success: 'bg-[var(--ds-success)]',
  warning: 'bg-[var(--ds-warning)]',
  danger: 'bg-[var(--ds-danger-mark)]',
  info: 'bg-[var(--ds-info)]',
  neutral: 'bg-[var(--ds-muted)]'
};

/** Text + surface together, for chips and inline banners. */
export const TONE_CHIP: Record<StatusTone, string> = {
  success: `${TONE_SURFACE.success} ${TONE_TEXT.success}`,
  warning: `${TONE_SURFACE.warning} ${TONE_TEXT.warning}`,
  danger: `${TONE_SURFACE.danger} ${TONE_TEXT.danger}`,
  info: `${TONE_SURFACE.info} ${TONE_TEXT.info}`,
  neutral: `${TONE_SURFACE.neutral} ${TONE_TEXT.neutral}`
};

/**
 * TONE_CHIP for a pill drawn OVER ART (a status badge on a thumbnail or a library tile): the same
 * 10 % tint mixed into the opaque raised surface instead of into transparency, so whatever the image
 * underneath, the pill is the measured "tone surface on raised" pairing (tokenContrast.test.ts,
 * ≥ 4.5:1 in every context). The translucent TONE_CHIP is tuned for page surfaces; over a dark panel
 * its light-theme ink vanished (1.4–2.3:1). Neutral is the raised surface and the muted ink.
 */
export const TONE_CHIP_ON_ART: Record<StatusTone, string> = {
  success: `border-[color:color-mix(in_srgb,var(--ds-success)_30%,transparent)] bg-[color:color-mix(in_srgb,var(--ds-success)_10%,var(--ds-raised))] ${TONE_TEXT.success}`,
  warning: `border-[color:color-mix(in_srgb,var(--ds-warning)_40%,transparent)] bg-[color:color-mix(in_srgb,var(--ds-warning)_10%,var(--ds-raised))] ${TONE_TEXT.warning}`,
  danger: `border-[color:color-mix(in_srgb,var(--ds-danger-mark)_30%,transparent)] bg-[color:color-mix(in_srgb,var(--ds-danger-mark)_10%,var(--ds-raised))] ${TONE_TEXT.danger}`,
  info: `border-[color:color-mix(in_srgb,var(--ds-info)_30%,transparent)] bg-[color:color-mix(in_srgb,var(--ds-info)_10%,var(--ds-raised))] ${TONE_TEXT.info}`,
  neutral: `border-[var(--ds-hairline)] bg-[var(--ds-raised)] ${TONE_TEXT.neutral}`
};

// ---------------------------------------------------------------------------
// Motion
// ---------------------------------------------------------------------------

/**
 * Standard motion — slight tint or lift on hover, no comic translate-jump (200 ms by default).
 * Deliberately `transition-all`, as before the tokens: consumers outside the skin animate
 * positional properties with it (the provider switch knob in components/ApiConfiguration.tsx
 * slides `left-*`), and the skin must not change motion outside its scope. Narrowing the
 * property list to colour/shadow/opacity/transform is Phase D2 work, with the restyle.
 */
export const TRANSITION = 'transition-all duration-[var(--ds-motion-medium)] ease-[var(--ds-ease)]';

/** Subtle hover lift for floating elements. */
export const HOVER_LIFT = 'hover:-translate-y-px';

/**
 * The card lift (M1a; Atlas .atlas-lift): on a pointer that really hovers, the card rises 2 px and takes
 * the lift shadow (--ds-shadow-lift: Atlas shadow-xl in light, the deep dark drop in dark). The rise is
 * motion-safe only; under reduced motion the shadow still answers the hover, without travelling. A touch
 * tap never leaves a card raised (no sticky :hover).
 */
export const LIFT =
  'transition-[transform,box-shadow] duration-[var(--ds-motion-panel)] ease-[var(--ds-ease)] motion-reduce:transition-none can-hover:hover:shadow-[shadow:var(--ds-shadow-lift)] can-hover:motion-safe:hover:-translate-y-0.5';

/**
 * The entrance (M1a; Atlas .atlas-rise-in): fade and rise 10 px over --ds-motion-enter-slow on the enter
 * curve, ending on `transform: none`; nothing moves under reduced motion (styles/ds-motion.css). For a list,
 * put `ds-stagger` on the parent instead: its children rise --ds-motion-stagger apart.
 */
export const RISE_IN = 'ds-rise-in';
/** The overlay entrance: fade and grow from 96 % over --ds-motion-enter-quick (200 ms under the skin, 280 outside); still under reduced motion. */
export const SCALE_IN = 'ds-scale-in';
/** A plain fade over --ds-motion-enter-quick (DS-2: the tab hint); still under reduced motion. */
export const FADE_IN = 'ds-fade-in';

// Studio feel (fn-feel; components/comicstudio/mobile/feedback.ts names the moments that use these).
/** Held while something is picked up (a balloon, a timeline clip): 4 % larger on the lift shadow; the shadow alone under reduced motion. */
export const LIFTED = 'ds-lifted';
/** Something landed (a snap, a saved edit, an undo): a quick settle from 3 % large, by `scale`, so inline transforms compose. */
export const SETTLE = 'ds-settle';
/** A fresh drawing's one glow pass (ART_GLOW's mix of --ds-art, an inset ring on its own layer): on a positioned art box only. */
export const DEVELOP = 'ds-develop';
/** A gesture that can't go further (past the last character): a 3 px nudge and back, by `translate`. */
export const REFUSE = 'ds-refuse';

/** Press feedback: dips while pressed and springs back (index.css; motion-safe, skin only). */
export const PRESS = 'ds-press';

// ---------------------------------------------------------------------------
// Wave 5 recipes (Atlas acd9fdfc; docs/design/atlas-skin.md "Wave 5 port"). New constants, read by
// nothing outside the skin yet: Phase D2 moves components onto them. Every one is token-driven, so
// under the skin it is the Atlas primitive and outside it reads the default tokens.
// ---------------------------------------------------------------------------

/**
 * Keyboard focus (Atlas `.atlas-focus-ring`, and every primitive since wave 5): a solid 2 px outline
 * in the focus colour set 2 px off the element — the ink under the skin, so it clears 3:1 in both
 * themes (a 50 %-alpha ring did not); 3 px under the OS "increase contrast" setting. Pair with
 * PRIMARY_BTN, CONTROL_BTN, PILL, chips, switches and checkboxes.
 */
export const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--ds-focus)] contrast-more:focus-visible:outline-[3px]';
/** The same, flush with the element (tab and segment triggers inside a track). */
export const FOCUS_RING_FLUSH = FOCUS_RING.replace('outline-offset-2', 'outline-offset-0');
/**
 * Rows inside a menu, list or listbox (Atlas dropdown / select / menu items): the row highlights in
 * the overlay-row colour (--ds-overlay-hover: the hover tint by default; white 8 % in the dark skin,
 * where the #1f1f1f hover was a hair above the #1a1a1a overlay) and carries an inset ring in the ring
 * colour.
 */
export const FOCUS_ITEM =
  'focus-visible:outline-none focus-visible:bg-[var(--ds-overlay-hover)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ds-ring)]';

/**
 * A text field or select trigger (Atlas Input / Textarea / SelectTrigger): an edge that clears 3:1
 * against the page (--ds-control-border, darker on hover) and keyboard focus drawn as a RING — 2 px
 * of the focus colour set 2 px off the field — so a field set borderless inside a group that shows
 * focus itself can drop it with FIELD_EMBEDDED.
 */
export const FIELD = `${RADIUS_CONTROL} border border-[var(--ds-control-border)] bg-[var(--ds-canvas)] text-[var(--ds-ink)] placeholder:text-[var(--ds-muted)] hover:border-[var(--ds-control-border-hover)] focus-visible:border-[var(--ds-focus)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--ds-canvas)] transition-[border-color,box-shadow,background-color] duration-[var(--ds-motion-medium)] ease-[var(--ds-ease)] motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50`;
/**
 * A borderless field inside FIELD_GROUP. Drops the ring AND its offset: ring-0 on its own leaves the
 * page-coloured offset painted over a 0 px ring, so the field would show no focus at all. Only ever
 * inside a wrapper that shows focus itself.
 */
export const FIELD_EMBEDDED = 'min-w-0 flex-1 border-0 bg-transparent focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0';
/**
 * The pill around an embedded field (a search box with an icon; Atlas's document / PDF / sheet search
 * pills): it rests on the hairline as Atlas's do — the icon and the placeholder name it, and a field
 * that stands alone takes FIELD's 3:1 edge — darkens on hover, and shows focus exactly as a field
 * does: the edge in the focus colour plus a 2 px focus ring set 2 px off. (Atlas draws the group's
 * focus as ink at 70 % and a 20 % ring; on a 3:1 resting edge, and under "increase contrast", that
 * was no visible change, tokenContrast.test.ts.)
 */
export const FIELD_GROUP = `flex items-center gap-2 ${RADIUS_CONTROL} border border-[var(--ds-hairline)] bg-[var(--ds-canvas)] hover:border-[color:color-mix(in_srgb,var(--ds-ink)_25%,transparent)] focus-within:border-[var(--ds-focus)] focus-within:ring-2 focus-within:ring-[var(--ds-focus)] focus-within:ring-offset-2 focus-within:ring-offset-[color:var(--ds-canvas)] transition-[border-color,box-shadow] duration-[var(--ds-motion-medium)] ease-[var(--ds-ease)] motion-reduce:transition-none`;

/**
 * Menus, popovers, dialogs and sheets (Atlas overlays): a step above the cards they cover (#1a1a1a
 * over #111111 in dark), a lighter edge, and in dark a 1 px light catch along the top with a deeper
 * shadow. Opaque: no frosted glass.
 */
export const OVERLAY = `bg-[var(--ds-raised)] text-[var(--ds-ink)] border border-[var(--ds-overlay-edge)] shadow-[shadow:var(--ds-shadow-overlay)] ${RADIUS_PANEL}`;
/** The dim behind a modal: 40 % black, 60 % in dark, and no backdrop blur (Atlas wave 5 dropped it). */
export const SCRIM = 'bg-[var(--ds-scrim)]';

/** The small uppercase label above a heading or a group of controls (Atlas `.atlas-overline`). */
export const OVERLINE = 'text-[11px] font-semibold leading-4 tracking-[0.12em] uppercase text-[var(--ds-muted)]';

/**
 * The title of a CENTRED modal dialog (Atlas wave 8: DialogTitle / AlertDialogTitle default to 20 px
 * semibold, `text-xl`). The leading is the alert-dialog title's 1.75rem (text-xl's own, what Atlas's
 * titles rendered before the type-scale change): Atlas's DialogTitle restates leading-none, which here
 * would clip descenders in the one-line truncating dialog headers and crowd a title that wraps on a
 * phone. No colour: it inherits the dialog's ink (the immersive reader's shortcuts dialog is white on
 * its dark glass). The body face, as Atlas's DialogTitle and SheetTitle (bridge D2: the display face is
 * for page and public titles only). Sheet and popover headers keep their 15 px; use DIALOG_TITLE_FROM_SM
 * for a dialog that docks to the bottom as a sheet on phones.
 */
export const DIALOG_TITLE = 'text-xl font-semibold leading-7 tracking-normal';
/**
 * DIALOG_TITLE from `sm` up, for a dialog that is a bottom sheet below `sm` and a centred dialog above
 * (the timeline dialog, the model-change and lab-run confirmations): the element keeps its sheet-header
 * size on phones and becomes the dialog title once it is centred. Pair it with that phone size.
 */
export const DIALOG_TITLE_FROM_SM = 'sm:text-xl sm:font-semibold sm:leading-7 sm:tracking-normal';

/** A neutral chip (Atlas MetaChip) — status meaning uses STATUS_CHIP. Add one CHIP_VARIANT. */
export const CHIP = `inline-flex max-w-full items-center gap-1 whitespace-nowrap ${RADIUS_PILL} border px-2 py-0.5 text-[11px] font-medium leading-4`;
export const CHIP_VARIANT = {
  /** The default: a quiet outline on the page. */
  outline: 'border-[var(--ds-hairline)] bg-[var(--ds-canvas)] text-[var(--ds-muted)]',
  /** A soft ink fill, for a label that names something (a comic, a series, a style). */
  filled: 'border-transparent bg-[color:color-mix(in_srgb,var(--ds-ink)_6%,transparent)] text-[var(--ds-ink)]',
  /** A dashed outline, for something provisional or not set. */
  dashed: 'border-dashed border-[var(--ds-hairline)] bg-transparent text-[var(--ds-muted)]'
} as const;

/**
 * One status vocabulary (Atlas wave 5, connectors/status): the page is monochrome and hue appears
 * only where a state means something, always next to its words. healthy = done / connected;
 * active = working right now (ink); waiting = queued / paused (muted); attention = the person may
 * want to look (amber); error = the person has to act (red).
 */
export type StatusState = 'healthy' | 'active' | 'waiting' | 'attention' | 'error';
/** Readable status text and the icon beside it (≥ 4.5:1 on its own surface, tokenContrast.test.ts). */
export const STATUS_INK: Record<StatusState, string> = {
  healthy: TONE_TEXT.success,
  active: 'text-[var(--ds-ink)]',
  waiting: 'text-[var(--ds-muted)]',
  attention: TONE_TEXT.warning,
  error: TONE_TEXT.danger
};
/**
 * A status's edge colour alone (Atlas wave 8): for a neutral surface that only borders in the state's
 * colour (a toast or a hint bubble beside a status chip). STATUS_SURFACE is this edge plus the tint.
 */
export const STATUS_EDGE: Record<StatusState, string> = {
  healthy: 'border-[color:color-mix(in_srgb,var(--ds-success)_30%,transparent)]',
  active: 'border-[color:color-mix(in_srgb,var(--ds-ink)_15%,transparent)]',
  waiting: 'border-[var(--ds-hairline)]',
  attention: 'border-[color:color-mix(in_srgb,var(--ds-warning)_40%,transparent)]',
  error: 'border-[var(--ds-status-error-edge)]'
};
/** Border and tint for a status chip, callout or row. */
export const STATUS_SURFACE: Record<StatusState, string> = {
  healthy: `${STATUS_EDGE.healthy} bg-[color:color-mix(in_srgb,var(--ds-success)_6%,transparent)]`,
  active: `${STATUS_EDGE.active} bg-[var(--ds-well)]`,
  waiting: `${STATUS_EDGE.waiting} bg-[var(--ds-canvas)]`,
  attention: `${STATUS_EDGE.attention} bg-[color:color-mix(in_srgb,var(--ds-warning)_8%,transparent)]`,
  /** Atlas: destructive at 35 % / 6 % in light, the brighter mark at 40 % / 8 % in dark (the tokens carry both). */
  error: `${STATUS_EDGE.error} bg-[var(--ds-status-error-tint)]`
};
/** The solid dot of a status (always beside its words), a toast's edge and time-left bar. */
export const STATUS_DOT: Record<StatusState, string> = {
  healthy: 'bg-[var(--ds-success)]',
  active: 'bg-[var(--ds-ink)]',
  waiting: 'bg-[var(--ds-muted)]',
  attention: 'bg-[var(--ds-warning)]',
  error: 'bg-[var(--ds-danger-mark)]'
};
/** The status chip's shape (dot or icon, then the words); add STATUS_CHIP_TONE[state]. */
export const STATUS_CHIP = `inline-flex max-w-full items-center gap-1.5 whitespace-nowrap ${RADIUS_PILL} border px-2.5 py-0.5 text-[11px] font-medium leading-4 transition-colors duration-[var(--ds-motion-slow)]`;
export const STATUS_CHIP_TONE: Record<StatusState, string> = {
  healthy: `${STATUS_SURFACE.healthy} ${STATUS_INK.healthy}`,
  active: `${STATUS_SURFACE.active} ${STATUS_INK.active}`,
  waiting: `${STATUS_SURFACE.waiting} ${STATUS_INK.waiting}`,
  attention: `${STATUS_SURFACE.attention} ${STATUS_INK.attention}`,
  error: `${STATUS_SURFACE.error} ${STATUS_INK.error}`
};

/**
 * Segmented tabs (Atlas PanelTabs): a soft track (the muted well at 60 %, 50 % in dark, with a 70 %
 * hairline); the selected segment is a raised pill — paper ringed in a 6 % hairline in light, the
 * accent step ringed in white 8 % in dark, so it stands off the track in every context
 * (tokenContrast.test.ts). Either paint SEGMENTED_ACTIVE on the selected item (every live segmented
 * control in Comic Studio does, on a `bg-[var(--ds-segment-track)]` well), or place one
 * SEGMENTED_PILL under the items and move it with an inline translateX / width measured from the
 * selected item — it glides on the panel time and the spring, and jumps under reduced motion. Items
 * take the flush focus outline. Outside the skin the pill and the track are the board Segmented's
 * (raised on the well, a 1 px 8 % drop shadow).
 */
export const SEGMENTED_TRACK = `relative inline-flex min-w-0 max-w-full gap-0.5 ${RADIUS_CONTROL} border border-[color:color-mix(in_srgb,var(--ds-hairline)_70%,transparent)] bg-[var(--ds-segment-track)] p-0.5`;
export const SEGMENTED_ITEM = `relative inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[calc(var(--ds-radius-control)-2px)] px-3 text-[13px] font-medium text-[var(--ds-muted)] hover:text-[var(--ds-ink)] aria-checked:text-[var(--ds-ink)] aria-selected:text-[var(--ds-ink)] transition-colors duration-[var(--ds-motion-medium)] ease-[var(--ds-ease)] ${FOCUS_RING_FLUSH}`;
export const SEGMENTED_ACTIVE = 'bg-[var(--ds-segment-pill)] text-[var(--ds-ink)] shadow-[shadow:var(--ds-shadow-segment)]';
/**
 * The selected pill's paint WITHOUT an ink, for an item built on SEGMENTED_ITEM: that recipe already inks the
 * selected item through aria-checked / aria-selected, so adding SEGMENTED_ACTIVE would stack its ink on the
 * item's muted base (the status-ink guard's stacked-inks rule).
 */
export const SEGMENTED_ACTIVE_FILL = 'bg-[var(--ds-segment-pill)] shadow-[shadow:var(--ds-shadow-segment)]';
export const SEGMENTED_PILL = 'pointer-events-none absolute inset-y-0.5 left-0 rounded-[calc(var(--ds-radius-control)-2px)] bg-[var(--ds-segment-pill)] shadow-[shadow:var(--ds-shadow-segment)] transition-[transform,width] duration-[var(--ds-motion-panel)] ease-[var(--ds-ease-spring)] motion-reduce:transition-none';

/**
 * A section card (Atlas SectionCard with an icon): a labelled <section> whose header carries a 36 px
 * icon tile, a 16 px title and a muted description over a divider; an aside (a count, a status chip,
 * a field) sits beside the title while there is room and wraps under it when there is not.
 */
export const SECTION_CARD = `overflow-hidden ${RADIUS_PANEL} border border-[var(--ds-hairline)] bg-[var(--ds-surface)] text-[var(--ds-ink)] ${SHADOW_SOFT}`;
export const SECTION_HEADER = 'flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b border-[var(--ds-hairline)] px-5 py-5 sm:px-6';
export const SECTION_ICON_TILE = `flex h-9 w-9 shrink-0 items-center justify-center ${RADIUS_CONTROL} border border-[var(--ds-hairline)] bg-[var(--ds-well)] text-[var(--ds-ink)]`;
/** The card title is the body face, semibold (bridge D2: Atlas sets no display face on card titles). */
export const SECTION_TITLE = 'm-0 text-[length:var(--ds-text-lg)] font-semibold leading-6 tracking-[-0.01em] text-[var(--ds-ink)]';
export const SECTION_DESCRIPTION = `m-0 mt-0.5 text-pretty text-[length:var(--ds-text-base)] leading-6 text-[var(--ds-muted)] ${WRAP_TEXT}`;
export const SECTION_BODY = 'px-5 py-5 sm:px-6';

/**
 * Toasts (Atlas GlobalNotificationBar): a monochrome card — the status hue appears only on the 4 px
 * edge (TOAST_EDGE + STATUS_DOT[state]), the time-left bar (TOAST_COUNTDOWN + STATUS_DOT[state], with
 * `--ds-toast-duration` set inline and `data-paused` on the toast while its dismiss clock is held) and
 * the icon (STATUS_INK[state]), next to a title that already says what happened (two lines at most,
 * the message three). The card is Atlas's: paper with a 70 % hairline in light, the raised step with a
 * white 12 % edge in dark, 16 px corners. TOAST_ENTER / TOAST_EXIT arrive on the enter curve in 300 ms
 * and leave in 200 ms; remove the toast after TOAST_EXIT_FALLBACK_MS even without an animationend
 * (none fires under reduced motion). Each toast sits in a TOAST_SLOT that closes
 * (TOAST_SLOT_CLOSED) as it leaves, so the stack glides up instead of jumping.
 */
export const TOAST = `ds-toast pointer-events-auto relative flex items-start gap-3 overflow-hidden rounded-2xl border border-[var(--ds-toast-edge)] bg-[var(--ds-raised)] py-3 pl-4 pr-3 text-[var(--ds-ink)] shadow-[shadow:var(--ds-shadow-panel)]`;
export const TOAST_EDGE = 'pointer-events-none absolute inset-y-0 left-0 w-1';
export const TOAST_COUNTDOWN = 'ds-toast-countdown pointer-events-none absolute bottom-0 left-0 h-0.5 w-full';
export const TOAST_ENTER = 'ds-toast-enter';
export const TOAST_EXIT = 'ds-toast-exit';
/** How long TOAST_EXIT runs (index.css; Atlas's duration-200). */
export const TOAST_EXIT_MS = 200;
/** Remove a leaving toast after this long even when no animationend fires (reduced motion): the exit plus a frame of slack, as Atlas. */
export const TOAST_EXIT_FALLBACK_MS = 240;
export const TOAST_TITLE = 'line-clamp-2 text-[length:var(--ds-text-base)] font-medium leading-5 text-[var(--ds-ink)] [overflow-wrap:anywhere]';
export const TOAST_MESSAGE = 'mt-0.5 line-clamp-3 text-[13px] leading-5 text-[var(--ds-muted)] [overflow-wrap:anywhere]';
export const TOAST_SLOT = 'grid transition-[grid-template-rows] duration-[var(--ds-motion-slow)] ease-[var(--ds-ease)] motion-reduce:transition-none';
export const TOAST_SLOT_OPEN = 'grid-rows-[1fr]';
export const TOAST_SLOT_CLOSED = 'grid-rows-[0fr]';

/**
 * The inverted ink panel (a black call-to-action or brand panel on white). Under the skin in dark it
 * stays a raised dark panel with a light rim instead of a white slab (index.css swaps the ink and page
 * tokens back inside it, as Atlas does — never the accent, so PRIMARY_BTN inside keeps its label on
 * its fill), and focus inside it draws in the page colour.
 */
export const INVERSE_SURFACE = 'ds-inverse-surface bg-[var(--ds-ink)] text-[var(--ds-canvas)]';

// ---------------------------------------------------------------------------
// DS-1a recipes (docs/design/design-system.md): the stacking ladder, control densities and the
// heading steps. Token-driven like the rest; the primitives in components/ds read them through
// components/ds/recipes.ts.
// ---------------------------------------------------------------------------

/**
 * The stacking ladder (index.css `--ds-z-*`). A screen takes a LAYER, never a number: stage 0 (the
 * canvas / page content; its own layers stack 1–30 inside it), chrome and the sticky header 40, the
 * full-screen page editor 70 and reader 80, a sheet's scrim 85 and the sheet 86 (the ladder
 * mobile/sheets documents), a modal dialog 88 (above every sheet, below the menus and popovers it opens), popovers and
 * menus 90, toasts 95, tooltips 100. This is the one place a
 * z-index class is spelled; anywhere else a raw z class is off the ladder (DS-0's z-ladder guard).
 */
export const Z = {
  stage: 'z-[var(--ds-z-stage)]',
  chrome: 'z-[var(--ds-z-chrome)]',
  header: 'z-[var(--ds-z-header)]',
  editor: 'z-[var(--ds-z-editor)]',
  reader: 'z-[var(--ds-z-reader)]',
  scrim: 'z-[var(--ds-z-scrim)]',
  sheet: 'z-[var(--ds-z-sheet)]',
  dialog: 'z-[var(--ds-z-dialog)]',
  popover: 'z-[var(--ds-z-popover)]',
  toast: 'z-[var(--ds-z-toast)]',
  tooltip: 'z-[var(--ds-z-tooltip)]'
} as const;
export type ZLayer = keyof typeof Z;

/**
 * The sticky app header (Atlas AuthenticatedAppHeader, bridge D3): sticky on the header layer, and a named
 * group so its glass layer can follow `data-scrolled`. Put HEADER_GLASS on an aria-hidden first child: the
 * blur lives on that layer, never on the header itself, so the header is never the containing block of a
 * position: fixed descendant. At rest the layer is the plain page surface (nothing under it to blur);
 * with data-scrolled="true" on the header it frosts with --ds-header-blur, the one blur the Atlas language
 * keeps, over a 90 % page tint, and its edge firms up.
 */
export const STICKY_HEADER = `group/header sticky top-0 ${Z.header}`;
export const HEADER_GLASS =
  'pointer-events-none absolute inset-0 -z-10 border-b border-[color:color-mix(in_srgb,var(--ds-hairline)_50%,transparent)] bg-[var(--ds-canvas)] transition-[border-color,background-color] duration-[var(--ds-motion-slow)] ease-[var(--ds-ease)] motion-reduce:transition-none group-data-[scrolled=true]/header:border-[var(--ds-hairline)] group-data-[scrolled=true]/header:bg-[color:color-mix(in_srgb,var(--ds-canvas)_90%,transparent)] group-data-[scrolled=true]/header:backdrop-blur-[var(--ds-header-blur)] group-data-[scrolled=true]/header:backdrop-saturate-150';

/**
 * Control row heights (index.css `--ds-density-*`): compact 28 px (dense tables, toolbars on a fine
 * pointer), comfortable 36 px (Atlas's default control) and touch 44 px. `coarse` is the floor every
 * interactive control carries under a coarse pointer (a 44 px tall target; `coarseSquare` also 44 px
 * wide, for icon-only controls), so no screen spells the touch size itself.
 */
export const DENSITY = {
  compact: 'min-h-[var(--ds-density-compact)]',
  comfortable: 'min-h-[var(--ds-density-comfortable)]',
  touch: 'min-h-[var(--ds-density-touch)]',
  coarse: 'coarse:min-h-[var(--ds-density-touch)]',
  coarseSquare: 'coarse:min-h-[var(--ds-density-touch)] coarse:min-w-[var(--ds-density-touch)]'
} as const;
export type Density = 'compact' | 'comfortable' | 'touch';

/**
 * The heading steps above the chrome scale (`--ds-text-xs…lg`): Atlas's text-xl / 2xl / 3xl (20 / 24 /
 * 30 px, rem so they follow the reader's text size) with Tailwind's line heights. Size and leading only:
 * pair with a weight and, for a heading, the display face.
 */
export const TEXT_XL = 'text-[length:var(--ds-text-xl)] leading-7';
export const TEXT_2XL = 'text-[length:var(--ds-text-2xl)] leading-8';
export const TEXT_3XL = 'text-[length:var(--ds-text-3xl)] leading-9';

/**
 * A solid danger fill that carries a label (Atlas's destructive button and badge, `bg-destructive
 * text-white`): the danger hue under `--ds-on-danger` — white on the red, and the light ink on the
 * default dark theme's light red, where white measured 2.8:1. The hover mixes 12 % of the ink in (darker
 * in light, lighter in dark), so the label only gains contrast. tokenContrast.test.ts measures both.
 */
export const DANGER_FILL = 'bg-[var(--ds-danger)] text-[var(--ds-on-danger)]';
export const DANGER_FILL_HOVER = 'hover:bg-[color:color-mix(in_srgb,var(--ds-danger)_88%,var(--ds-ink))]';

// ---------------------------------------------------------------------------
// Colour layer "Ink & Spark" (docs/design/design-system.md § Colour layer; a DreamStream extension, not
// from Atlas). The studio is black ink on white paper; colour is a spot with one meaning each:
//   - the SPARK (--ds-spark*, ultramarine) marks creation: the one "start making" fill in a view, what the
//     studio is drawing right now, and what is selected on the art. Never on a price, never on a control that
//     spends (Approve, Draw · price, Redraw, Translate, Get more stay the ink primary), never a focus ring,
//     never in the reader. tests/config/sparkGuard.test.ts holds every spark fill to its allowlist;
//   - HUES 1–5 tell series and tags apart (fixed order, a legend or a word always; never as status);
//   - the ART tint is a comic's own colour around it (set inline as --ds-art; never under text).
// tokenContrast.test.ts measures every pairing in all six contexts; huePalette.test.ts validates the hues.
// ---------------------------------------------------------------------------

/** The one "start making" fill in a view (New comic, Start a comic, composer Send, Share when ready): label 6.58:1+. */
export const SPARK_FILL = 'bg-[var(--ds-spark)] text-[var(--ds-on-spark)] hover:bg-[var(--ds-spark-hover)]';
/** Spark as text, or an icon beside its words ("Drawing page 3 of 6"): ≥ 4.5:1 on every surface and on SPARK_SOFT_BG. */
export const SPARK_TEXT = 'text-[var(--ds-spark-text)]';
/** The selected / making tint behind a tile or row (spark at 8 %, 16 % in dark, mixed into the page). */
export const SPARK_SOFT_BG = 'bg-[var(--ds-spark-soft)]';
/** Selection ON ART only (a page, panel, version or tile): a 2 px spark outline with a 2 px gap, so it reads on any edge. */
export const SPARK_RING_ON_ART = 'outline outline-2 outline-offset-2 outline-[color:var(--ds-spark)]';
/** "Being drawn now": put on a LiveDot (it paints currentColor), always beside its words. */
export const MAKING_DOT = 'text-[var(--ds-spark)]';
/** The sweep over a tile being drawn: a spark glint ≤ 30 %, paused off screen, still under reduced motion (styles/ds-motion.css). */
export const MAKING_SWEEP = 'ds-making-sweep';
/** A "Drawing page 3 of 6…" label: the shimmer-text loop with a spark glint (plain muted text under reduced motion). */
export const MAKING_TEXT = 'ds-shimmer-text [--ds-shimmer-glint:var(--ds-spark-text)]';
/**
 * Comic Ben-Day dots in the spark behind hero art and empty states only (static; styles/ds-motion.css). Put it on the
 * hero or empty-state container itself: the dots and their edge fade sit on its ::before layer, behind its content,
 * so the art and the call to action stay fully opaque and a nested grid backdrop keeps its own dots.
 */
export const BENDAY = 'ds-benday';
/** A cover or tile before its image decodes: the comic's own tint (--ds-art), the neutral well by default. */
export const ART_PLACEHOLDER = 'bg-[var(--ds-art)]';
/** A cover card's glow in its own colour, on pointers that really hover (always-on for a hero cover: add it yourself). */
export const ART_GLOW = 'can-hover:hover:shadow-[0_10px_28px_-10px_color-mix(in_srgb,var(--ds-art)_55%,transparent)]';
/** Categorical identity, slots 1–5 in fixed order (a 6 px tag dot before its word, a legend swatch). "Other" folds past five. */
export const HUE_DOT = ['bg-[var(--ds-hue-1)]', 'bg-[var(--ds-hue-2)]', 'bg-[var(--ds-hue-3)]', 'bg-[var(--ds-hue-4)]', 'bg-[var(--ds-hue-5)]'] as const;
/** The same slots for SVG chart marks (inline-SVG kit charts): fills and strokes. */
export const HUE_FILL = ['fill-[var(--ds-hue-1)]', 'fill-[var(--ds-hue-2)]', 'fill-[var(--ds-hue-3)]', 'fill-[var(--ds-hue-4)]', 'fill-[var(--ds-hue-5)]'] as const;
export const HUE_STROKE = ['stroke-[var(--ds-hue-1)]', 'stroke-[var(--ds-hue-2)]', 'stroke-[var(--ds-hue-3)]', 'stroke-[var(--ds-hue-4)]', 'stroke-[var(--ds-hue-5)]'] as const;
/**
 * The index into HUE_DOT / HUE_FILL / HUE_STROKE for the n-th series (0-based, the same as the arrays), or null past
 * the fifth: fold the rest into "Other" (a chart step). `HUE_DOT[hueIndex(i)]` reads slot i + 1.
 */
export const hueIndex = (i: number): 0 | 1 | 2 | 3 | 4 | null => (Number.isInteger(i) && i >= 0 && i < 5 ? (i as 0 | 1 | 2 | 3 | 4) : null);
/** The n-th series' (0-based) hue class for a tag dot or legend swatch, an SVG fill or a stroke, or null past five ("Other"). */
export const hueClass = (kind: 'dot' | 'fill' | 'stroke', i: number): string | null => {
  const at = hueIndex(i);
  if (at === null) return null;
  return (kind === 'dot' ? HUE_DOT : kind === 'fill' ? HUE_FILL : HUE_STROKE)[at];
};

// ---------------------------------------------------------------------------
// Colour layer "Ink, Paper & Colour" (CL-6; docs/design/design-system.md § Colour layer). Text stays ink on paper,
// buttons that spend stay ink, and colour never replaces a word. Colour does five jobs: tell things apart (the seven
// hues), show data (the hues in CHART_HUE_ORDER, the sequential and diverging ramps), warm a page (the two washes,
// never a working view), carry a comic's own colour (ART_*), and name the studio you are in (STUDIO_*; Comic Studio
// has none). Never on or beside a price or a spend control (tests/config/colourUseGuard.test.ts). Every recipe below
// reads a token, so VITE_DS_COLOUR=off (one CSS block in index.css) turns them all neutral with no component change.
// The arrays are indexed by slot - 1 (index 0 is slot 1, ultramarine), like HUE_DOT above.
// ---------------------------------------------------------------------------

/** The seven hue slots (1-based, as in the token names --ds-hue-1…7) and their names. There is no eighth hue. */
export const HUE_SLOTS = [1, 2, 3, 4, 5, 6, 7] as const;
export type HueSlot = (typeof HUE_SLOTS)[number];
export const HUE_NAMES = ['ultramarine', 'magenta', 'orange', 'teal', 'violet', 'leaf', 'sky'] as const;
/**
 * The order chart series take the hues: ultramarine, magenta, leaf, sky, then orange, teal, violet. Under
 * deuteranopia magenta and teal are 1.1 ΔE apart, so the plain slot order fails; the first four here are the safest
 * four-set (worst all-pairs 8.9 ΔE light, 9.1 dark, over normal, protan, deutan and tritan vision). Five or more
 * series are always labelled. A chart mark may use slot 1: a chart mark is not a spark fill.
 */
export const CHART_HUE_ORDER = [1, 2, 6, 7, 3, 4, 5] as const;
/** The seven marks for dots and legend swatches, SVG fills and SVG strokes (≥ 3:1 on the page and a card). */
export const HUE_MARK = {
  dot: ['bg-[var(--ds-hue-1)]', 'bg-[var(--ds-hue-2)]', 'bg-[var(--ds-hue-3)]', 'bg-[var(--ds-hue-4)]', 'bg-[var(--ds-hue-5)]', 'bg-[var(--ds-hue-6)]', 'bg-[var(--ds-hue-7)]'],
  fill: ['fill-[var(--ds-hue-1)]', 'fill-[var(--ds-hue-2)]', 'fill-[var(--ds-hue-3)]', 'fill-[var(--ds-hue-4)]', 'fill-[var(--ds-hue-5)]', 'fill-[var(--ds-hue-6)]', 'fill-[var(--ds-hue-7)]'],
  stroke: ['stroke-[var(--ds-hue-1)]', 'stroke-[var(--ds-hue-2)]', 'stroke-[var(--ds-hue-3)]', 'stroke-[var(--ds-hue-4)]', 'stroke-[var(--ds-hue-5)]', 'stroke-[var(--ds-hue-6)]', 'stroke-[var(--ds-hue-7)]']
} as const;
/**
 * The n-th chart series' (0-based) mark class in CHART_HUE_ORDER, or null past the seventh (fold the rest into "Other",
 * an ink chart step). Charts draw on CHART_PLOT_BG, never on a raised fill.
 */
export const chartHue = (kind: 'dot' | 'fill' | 'stroke', i: number): string | null =>
  Number.isInteger(i) && i >= 0 && i < CHART_HUE_ORDER.length ? HUE_MARK[kind][CHART_HUE_ORDER[i] - 1] : null;
/** A plot area's own surface: the card, never the raised step (hues 1, 2 and 5 fall under 3:1 on the default dark raised fill). */
export const CHART_PLOT_BG = 'bg-[var(--ds-surface)]';
/**
 * Each hue's readable text step (≥ 4.5:1 on every surface and on its own soft tint). For icons beside words, and as
 * coloured TEXT only on slots 1, 5 and 7 (HUE_TEXT_SLOTS: the others sit near a status colour). Body text stays ink.
 */
export const HUE_TEXT = ['text-[var(--ds-hue-1-text)]', 'text-[var(--ds-hue-2-text)]', 'text-[var(--ds-hue-3-text)]', 'text-[var(--ds-hue-4-text)]', 'text-[var(--ds-hue-5-text)]', 'text-[var(--ds-hue-6-text)]', 'text-[var(--ds-hue-7-text)]'] as const;
export const HUE_TEXT_SLOTS: readonly HueSlot[] = [1, 5, 7];
/** Each hue's opaque soft tint (12 % light, 16 % dark, over the raised step): a tag chip's ground, a current-item tint. */
export const HUE_SOFT_BG = ['bg-[var(--ds-hue-1-soft)]', 'bg-[var(--ds-hue-2-soft)]', 'bg-[var(--ds-hue-3-soft)]', 'bg-[var(--ds-hue-4-soft)]', 'bg-[var(--ds-hue-5-soft)]', 'bg-[var(--ds-hue-6-soft)]', 'bg-[var(--ds-hue-7-soft)]'] as const;
/**
 * A solid hue tile (a 56 px feature tile, a counter) with the one label colour on it (white in light, ink in dark).
 * Never a button. In light the label is an ICON on slots 2, 3, 4 and 7 (white on them is 3.4 to 4.4:1); words are
 * allowed on slots 1, 5 and 6 in light (HUE_SOLID_TEXT_SLOTS) and on all seven in dark.
 */
export const HUE_SOLID = [
  'bg-[var(--ds-hue-1-solid)] text-[var(--ds-on-hue)]',
  'bg-[var(--ds-hue-2-solid)] text-[var(--ds-on-hue)]',
  'bg-[var(--ds-hue-3-solid)] text-[var(--ds-on-hue)]',
  'bg-[var(--ds-hue-4-solid)] text-[var(--ds-on-hue)]',
  'bg-[var(--ds-hue-5-solid)] text-[var(--ds-on-hue)]',
  'bg-[var(--ds-hue-6-solid)] text-[var(--ds-on-hue)]',
  'bg-[var(--ds-hue-7-solid)] text-[var(--ds-on-hue)]'
] as const;
export const HUE_SOLID_TEXT_SLOTS: readonly HueSlot[] = [1, 5, 6];
/** The ink tile beside the hue tiles (the landing's first feature tile): the ink fill with the page colour on it. */
export const INK_TILE = 'bg-[var(--ds-ink)] text-[var(--ds-canvas)]';
/**
 * A tag chip: INK text on a hue's soft tint, no dot (coloured text and dots belong to status). `i` is 0-based like the
 * arrays (0 = slot 1); past the seventh, the neutral well.
 */
export const hueChip = (i: number): string =>
  Number.isInteger(i) && i >= 0 && i < HUE_SOFT_BG.length ? `${HUE_SOFT_BG[i]} text-[var(--ds-ink)]` : 'bg-[var(--ds-well-strong)] text-[var(--ds-ink)]';
/** Sequential ramp (one hue, light to strong): magnitude. Steps under 3:1 on the plot always carry a value label or the table. */
export const CHART_SEQ_FILL = ['fill-[var(--ds-chart-seq-1)]', 'fill-[var(--ds-chart-seq-2)]', 'fill-[var(--ds-chart-seq-3)]', 'fill-[var(--ds-chart-seq-4)]', 'fill-[var(--ds-chart-seq-5)]', 'fill-[var(--ds-chart-seq-6)]'] as const;
export const CHART_SEQ_BG = ['bg-[var(--ds-chart-seq-1)]', 'bg-[var(--ds-chart-seq-2)]', 'bg-[var(--ds-chart-seq-3)]', 'bg-[var(--ds-chart-seq-4)]', 'bg-[var(--ds-chart-seq-5)]', 'bg-[var(--ds-chart-seq-6)]'] as const;
/** Diverging ramp (orange arm, grey midpoint, ultramarine arm): polarity around a middle value. */
export const CHART_DIV_FILL = ['fill-[var(--ds-chart-div-1)]', 'fill-[var(--ds-chart-div-2)]', 'fill-[var(--ds-chart-div-3)]', 'fill-[var(--ds-chart-div-4)]', 'fill-[var(--ds-chart-div-5)]', 'fill-[var(--ds-chart-div-6)]', 'fill-[var(--ds-chart-div-7)]'] as const;
export const CHART_DIV_BG = ['bg-[var(--ds-chart-div-1)]', 'bg-[var(--ds-chart-div-2)]', 'bg-[var(--ds-chart-div-3)]', 'bg-[var(--ds-chart-div-4)]', 'bg-[var(--ds-chart-div-5)]', 'bg-[var(--ds-chart-div-6)]', 'bg-[var(--ds-chart-div-7)]'] as const;
/** The hero wash (landing): magenta, ultramarine and orange behind the headline, once per page; text on it stays ink. */
export const WASH_HERO = 'bg-[image:var(--ds-wash-hero)] bg-no-repeat';
/** The empty-state wash (magenta and leaf): only where the action is not a spend control. Never a working view. */
export const WASH_EMPTY = 'bg-[image:var(--ds-wash-empty)] bg-no-repeat';
/** The comic's own tint: put ART_SCOPE on the element that sets --ds-art inline, then read the derived tints inside it. */
export const ART_SCOPE = 'ds-art-scope';
export const ART_SOFT_BG = 'bg-[var(--ds-art-soft)]';
export const ART_EDGE = 'border-[color:var(--ds-art-edge)]';
/** The studio accent ([data-ds-studio]): a current-item tint or an empty-state tile with ink on it, and the 2 px marker. */
export const STUDIO_SOFT_BG = 'bg-[var(--ds-studio-soft)]';
export const STUDIO_MARK = 'bg-[var(--ds-studio)]';

// ---------------------------------------------------------------------------
// Public pages (the comics landing; Atlas app/page.tsx and PublicSiteChrome, design values only): the pill
// shape, the feature and hero radii, the product-proof shadow, the display type steps and the inverse panel's
// buttons. Token-driven like the rest (--ds-radius-pill, --ds-shadow-hero, --ds-text-md / 4xl / 5xl / 7xl).
// ---------------------------------------------------------------------------

/** Public pills and calls to action (Atlas rounded-full): the same in every skin, unlike RADIUS_PILL (8 px under Atlas). */
export const RADIUS_ROUND = 'rounded-[var(--ds-radius-pill)]';
/** A public feature card (Atlas rounded-2xl, 16 px). */
export const RADIUS_FEATURE = 'rounded-[var(--ds-radius-feature)]';
/** A public hero panel or frame (Atlas rounded-[28px]). */
export const RADIUS_HERO = 'rounded-[var(--ds-radius-hero)]';
/** The product-proof frame's drop (Atlas's hero demo); a light rim and a deeper drop in dark. */
export const SHADOW_HERO = 'shadow-[shadow:var(--ds-shadow-hero)]';
/** The larger eyebrow over a public page section (Atlas atlas-overline-display: 12 px, 500, 0.18em; styles/ds-motion.css). */
export const OVERLINE_DISPLAY = 'ds-overline-display';
/**
 * The public h1 (Atlas hero): 36 → 48 (medium) → 72 (lg) px, 600, 1.02, -0.035em, balanced. The leading comes after
 * the sizes: cn (tailwind-merge) drops a line height that precedes a font-size class, as Tailwind's sizes carry one.
 */
export const DISPLAY_HERO = `${FONT_DISPLAY} font-semibold tracking-[-0.035em] text-balance text-[length:var(--ds-text-4xl)] medium:text-[length:var(--ds-text-5xl)] lg:text-[length:var(--ds-text-7xl)] leading-[1.02]`;
/** A public section h2: 30 → 36 (medium) → 48 (lg) px, 600, 1.1, -0.03em. */
export const DISPLAY_SECTION = `${FONT_DISPLAY} font-semibold tracking-[-0.03em] text-balance text-[length:var(--ds-text-3xl)] medium:text-[length:var(--ds-text-4xl)] lg:text-[length:var(--ds-text-5xl)] leading-[1.1]`;
/** Step and feature-card titles on a public page (Atlas text-2xl/7 in the display face). */
export const DISPLAY_CARD_TITLE = `${FONT_DISPLAY} text-[length:var(--ds-text-2xl)] leading-7 font-semibold tracking-tight`;
/** The lead under a public h1: 16/28 on phones, 20/32 from medium. */
export const PUBLIC_LEAD = 'text-pretty text-[length:var(--ds-text-lg)] leading-7 text-[var(--ds-muted)] medium:text-[length:var(--ds-text-xl)] medium:leading-8';
/** Public body copy (Atlas text-[15px] leading-7, muted). */
export const PUBLIC_BODY = 'text-[length:var(--ds-text-md)] leading-7 text-[var(--ds-muted)]';
/**
 * Running legal text (Privacy, Terms): Atlas LegalDocumentPage's reading values on the tokens — the 15/28 muted body,
 * ink semibold section titles with room above, ink <strong>, muted list markers, long words that wrap instead of
 * scrolling a phone sideways. The app ships no typography plugin, so the recipe styles the pages' plain tags.
 */
export const LEGAL_PROSE =
  'text-[length:var(--ds-text-md)] leading-7 text-[var(--ds-muted)] [overflow-wrap:break-word] marker:text-[var(--ds-muted)] [&>:first-child]:mt-0 [&_h3]:mt-10 [&_h3]:text-[length:var(--ds-text-lg)] [&_h3]:font-semibold [&_h3]:leading-6 [&_h3]:tracking-[-0.01em] [&_h3]:text-[var(--ds-ink)] [&_p]:mt-3 [&_ul]:mt-3 [&_strong]:font-semibold [&_strong]:text-[var(--ds-ink)]';
/** The public hero / panel call-to-action shape (Atlas h-11 rounded-full px-7 text-[15px]); pass as className to Button size="lg". */
export const CTA_LG = `h-11 px-7 has-[>svg]:px-7 text-[length:var(--ds-text-md)] ${RADIUS_ROUND}`;
/** The trailing arrow that nudges 2 px on hover (put `group` on the button); still under reduced motion. */
export const ARROW_NUDGE = 'transition-transform duration-[var(--ds-motion-medium)] ease-[var(--ds-ease)] motion-safe:group-hover:translate-x-0.5';
/**
 * Buttons inside INVERSE_SURFACE (paper on ink). No Button variant reads there: in light `default` is ink on ink, and
 * in dark `outline` / `secondary` put the swapped ink on a near-identical fill. So inside the panel use
 * buttonClasses({ variant: 'secondary' | 'outline', size: 'lg', className: cn(CTA_LG, INVERSE_ACTION[_QUIET]) }).
 * Correct in dark too, where the panel swaps --ds-ink and --ds-canvas back (index.css .ds-inverse-surface).
 */
export const INVERSE_ACTION = 'border-transparent bg-[var(--ds-canvas)] text-[var(--ds-ink)] hover:bg-[color:color-mix(in_srgb,var(--ds-canvas)_90%,transparent)]';
export const INVERSE_ACTION_QUIET = 'border-[color:color-mix(in_srgb,var(--ds-canvas)_30%,transparent)] bg-transparent text-[var(--ds-canvas)] hover:bg-[color:color-mix(in_srgb,var(--ds-canvas)_10%,transparent)]';

// ---------------------------------------------------------------------------
// Widgets (the cards inside an answer; docs/design/widgets.md). One type scale for all of them, in the answer's own type
// system: a card's title is the size of the answer's words, and nothing is under 12 px. A card picks a recipe by what
// the words are, and never spells a text size of its own.
// ---------------------------------------------------------------------------

/** What the card is: 15/20 semibold, two lines at most. */
export const WIDGET_TITLE = `m-0 text-[length:var(--ds-text-md)] font-semibold leading-5 tracking-[-0.01em] text-[var(--ds-ink)] ${TWO_LINE_TEXT}`;
/** The one figure a card leads with: 24/28. One in a card, always beside words that say what it means. */
export const WIDGET_FIGURE = 'text-[length:var(--ds-text-2xl)] font-semibold leading-7 tracking-[-0.02em] tabular-nums text-[var(--ds-ink)]';
/** The same for a detailed card with room around it: 30/36. */
export const WIDGET_FIGURE_LG = 'text-[length:var(--ds-text-3xl)] font-semibold leading-9 tracking-[-0.02em] tabular-nums text-[var(--ds-ink)]';
/** The sentence that says the most useful thing: the answer's own size and leading, so a glance reads as part of it. */
export const WIDGET_LEAD = `m-0 text-pretty text-[length:var(--ds-text-md)] leading-[1.5] text-[var(--ds-ink)] ${WRAP_TEXT}`;
/** Running words and rows: 14/20. */
export const WIDGET_BODY = `text-[length:var(--ds-text-base)] leading-5 text-[var(--ds-ink)] ${WRAP_TEXT}`;
/** A fact's value: 14/20 semibold, figures that line up. */
export const WIDGET_VALUE = `text-[length:var(--ds-text-base)] font-semibold leading-5 tabular-nums text-[var(--ds-ink)] ${WRAP_TEXT}`;
/** What a value or a group is called: 13/18 muted, sentence case, never capitals. */
export const WIDGET_LABEL = `text-[length:var(--ds-text-sm)] leading-[1.125rem] text-[var(--ds-muted)] ${WRAP_TEXT}`;
/** The same size without its colour, for words that choose one (`on ? INK : MUTED`, a status). Never stack a colour on a recipe. */
export const WIDGET_LABEL_SIZE = `text-[length:var(--ds-text-sm)] leading-[1.125rem] ${WRAP_TEXT}`;
/** Time, source, units, axis marks: 12/16 muted. The smallest text a card may hold. */
export const WIDGET_CAPTION = 'text-xs leading-4 tabular-nums text-[var(--ds-muted)]';
export const WIDGET_CAPTION_SIZE = 'text-xs leading-4 tabular-nums';
/** Running words never get longer than the answer's own lines, however wide the card (the expanded view, a board). */
export const WIDGET_MEASURE = 'max-w-[44rem] text-pretty';
/** The edge of a card that needs one: a light hairline, no shadow. It is part of the answer, not a window over it. */
export const WIDGET_EDGE = `overflow-hidden ${RADIUS_PANEL} border border-[var(--ds-hairline-soft)] bg-[var(--ds-surface)] text-[var(--ds-ink)]`;
/** The room a card or a set of cards takes in an answer: 16 px under the words; each card brings the 24 px line below it. */
export const WIDGET_FLOW = 'mt-4 flex min-w-0 flex-col empty:hidden';
/** A tile or card that opens something: it answers a real pointer with a firmer edge and a 1 px rise. Never on a price. */
export const WIDGET_OPENS =
  'transition-[transform,border-color,background-color] duration-[var(--ds-motion-medium)] ease-[var(--ds-ease)] motion-reduce:transition-none can-hover:hover:border-[color:color-mix(in_srgb,var(--ds-ink)_22%,transparent)] can-hover:motion-safe:hover:-translate-y-px';

// ---------------------------------------------------------------------------
// Composites (the everyday building blocks)
// ---------------------------------------------------------------------------

/** Floating glass panel: glass + hairline + soft shadow + panel radius. */
export const PANEL = `${GLASS} ${HAIRLINE} ${SHADOW_SOFT} ${RADIUS_PANEL}`;

/** Primary action (send, new chat): the text-bearing accent fill with on-accent text (≥ 4.5:1). */
export const PRIMARY_BTN = `${ACCENT_FILL} ${ACCENT_FILL_HOVER} ${ON_ACCENT_TEXT} ${TRANSITION}`;

/** Quiet glass pill for toggles/chips. */
export const PILL = `${HAIRLINE} ${RADIUS_PILL} bg-[var(--ds-surface-soft)] backdrop-blur-sm ${TRANSITION}`;

/** Quiet icon/control button on glass. */
export const CONTROL_BTN = `${HAIRLINE} ${RADIUS_CONTROL} bg-[var(--ds-surface-soft)] hover:bg-[var(--ds-hover)] ${TRANSITION}`;

/** Soft hover row (sidebar sessions, menu items). */
export const HOVER_ROW = `${RADIUS_CONTROL} hover:bg-[var(--ds-hover)] ${TRANSITION}`;

/** Active sidebar row: soft accent tint with ink text. */
export const ACTIVE_ROW = `${RADIUS_CONTROL} ${ACCENT_SOFT_BG} text-[var(--ds-ink)]`;

/** Floating dropdown/context menu (the glass blur: frosted by default, opaque under the skin). */
export const MENU = `bg-[var(--ds-surface-strong)] backdrop-blur-[var(--ds-glass-blur)] ${HAIRLINE} ${SHADOW_SOFT} ${RADIUS_CONTROL}`;

/**
 * Row inside a floating menu (icon + label, quiet hover). The hover reads --ds-overlay-hover: the
 * hover tint by default (unchanged), Atlas's menu highlight under the skin (white 8 % in dark).
 */
export const MENU_ITEM = `w-full flex items-center gap-2 px-3 py-1.5 text-[13px] text-left hover:bg-[var(--ds-overlay-hover)] ${TRANSITION}`;

// ---------------------------------------------------------------------------
// Sidebar rail (Claude-style compact navigation)
// ---------------------------------------------------------------------------

/** Quiet top-level nav row in the sidebar rail (icon + label). */
export const NAV_ROW = `w-full flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] ${TRANSITION}`;

/** Active nav row — soft accent tint, same geometry as NAV_ROW. */
export const NAV_ROW_ACTIVE = `w-full flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-[var(--ds-ink)] ${ACCENT_SOFT_BG} ${TRANSITION}`;

/** Compact session row in the rail (single-line truncated title). */
export const RAIL_ROW = `rounded-lg px-2.5 py-1.5 text-[13px] hover:bg-[var(--ds-hover)] ${TRANSITION}`;

/** Active session row — soft accent tint. */
export const RAIL_ROW_ACTIVE = `rounded-lg px-2.5 py-1.5 text-[13px] ${ACCENT_SOFT_BG} text-[var(--ds-ink)] ${TRANSITION}`;
