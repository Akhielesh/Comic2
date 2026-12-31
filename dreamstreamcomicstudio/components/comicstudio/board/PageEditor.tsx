// Page editor — a focused, full-screen workspace for one page, on every form factor (mobile.md §5.6).
//
// The stage: the page, large, inside a TouchCanvas (pinch / double-tap / ctrl+wheel zoom, one-finger pan
// when zoomed; a second finger cancels a balloon drag or a Mark-up box with nothing committed), with
// editable overlay balloons (drag / arrow keys / tail and width handles / long-press menu) and a Mark-up
// mode: drag a box on the art to show the AI exactly what to change.
//
// The tools: "Edit with AI" (instruction + marked area → a scoped image edit, with its price), "Try
// another take ≈ cost" beside "Pick from n versions (free)", re-letter, the aspect fix (free), the
// vision QC report, every saved version (VersionStack), the mini filmstrip, the comic's lettering style
// and the script itself. Prices follow the usage rule: governed users see a share of their usage,
// never dollars.
//
// Layouts (editorLayoutFor): phones get a thumb-zone bottom toolbar ([Move | Mark up] · Undo · Redo ·
// Lettering · Tools) and the tools in a non-modal bottom sheet (peek / half / full); landscape phones a
// left rail and a collapsible side sheet; tablets in portrait the mode row on top (one scrolling line) and the
// bottom sheet, which collapses to its handle; tablets in landscape and desktops today's aside; foldables put the
// page on one screen and the tools on the other. The stage always shrinks to what is left, so no sheet ever rests
// over the page.
//
// The lettering inspector never covers the page (fx-editor; EditorLayout.inspector): with the aside it docks there,
// first, in place of the comic's lettering styles; on phones and tablets in portrait it is a bottom sheet (a tablet's
// stands on the collapsed tools handle) and the page slides up only when the selection would sit under it; elsewhere
// it floats beside the page's bounds. Esc or its close button closes it and puts focus back on the balloon; F6 moves
// between the balloon and the inspector.
//
// Lettering edits are free, undoable and labelled. Editing a translated edition (LanguageSwitch): the art
// is shared; typing writes `translation`, dragging writes `edition_balloon`; the original is never
// overwritten from another language. Safety: the art sits in a SafetyVeil at the comic's rating.

import React, { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { trayMayShow } from '../../../shared/comic/direct/trayGate';
import { addPinOps, newPin, PIN_FULL, PIN_LIMITS, panelIdAt, pinOnDrawing, pinsOf, removePinOps, updatePinOps } from '../../../shared/comic/direct/pins';
import { kidsControlsOf } from '../../../shared/comic/direct/profile';
import { drawGuidesOn } from '../../../shared/comic/capabilities';
import type { DirectTab } from '../../../shared/comic/direct/profile';
import { loadProExtras } from '../lettering/pro/proExtras';
import { useViewHidden } from '../editor/layers/viewHidden';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Languages,
  Layers,
  LayoutGrid,
  LayoutPanelLeft,
  Lock,
  MapPin,
  MessageSquare,
  Palette,
  PencilLine,
  Plus,
  Redo2,
  RotateCcw,
  Scaling,
  Sparkles,
  SquareDashed,
  Trash2,
  TriangleAlert,
  Type,
  Undo2,
  Unlock,
  WandSparkles,
  Wrench,
  X
} from 'lucide-react';
import { artModeOf, findPage, knownLayersOf, newId, type Balloon, type Box, type ComicDoc, type Line, type LineKind, type Page, type Panel, type RenderTarget } from '../../../shared/comic/doc';
import { composedLayoutsOn } from '../../../shared/comic/composition/family';
import { cellsNoticeView, MAKE_EDITABLE, makeEditableView } from './cellsModel';
import { layoutModeOf } from '../../../shared/comic/editor/handLayout';
import { layerWord } from '../../../shared/comic/editor/scene';
import { dockMaxHeight, layoutWords, presentationFor, RAIL_PX } from './layoutPresentation';
import { applyOps, type DocOp, type StudioAction } from '../../../shared/comic/ops';
import { announce } from '../../ds/announce';
import { aspectMismatch } from '../../../shared/comic/book';
import { canServeToOwner, effectiveRating } from '../../../shared/comic/safety';
import { i18nOf } from '../../../shared/comic/i18n';
import { DOC_LIMITS } from '../../../shared/comic/limits';
import { ACCENT_SOFT_BG, OVERLAY, RADIUS_CONTROL, RADIUS_PANEL, RADIUS_PILL, SCRIM, STATUS_SURFACE, TONE_CHIP, TONE_FILL, TONE_TEXT, TRANSITION, Z } from '../../chat/studioDesign';
import { IN_ART_LETTERING_NOTE, MADE_IN_PRO_CHIP, PRO_FREE_FOOTER } from '../../../shared/comic/pro/types';
import { LETTERING_PRESETS, PRO_BUBBLE_SHAPES, PRO_SFX_EFFECTS, PRO_STYLE_KEYS, type LetteringPresetId } from '../../../shared/comic/lettering/style';
import { BalloonEditorExtrasContext, NO_BALLOON_EXTRAS, type BalloonEditorExtras } from './BalloonLayer';
import { useProEditor, type ProEditorState, type ProPanelProps } from '../editor/useProEditor';
// The Easy path loads the switch, the key table, the shell's state and the lazy doors only; the Pro view's modules
// (workspace, rail, top bar, handles, the B9 drop and transform engines) load through proLazy (master plan §2.8).
import { ProModeSwitch } from '../editor/ProModeSwitch';
import {
  ProCoachLazy,
  ProDockedWorkspaceLazy,
  ProLayersSheetLazy,
  ProTabletPanelsLazy,
  ProToolRowLazy,
  ProTopBarLazy,
  ShapePlaceLayerLazy,
  ShortcutSheetLazy,
  loadOverlayNudge,
  overlayNudgeNow,
  preloadProShell,
  useBalloonTransformKit
} from '../editor/proLazy';
import type { DockTabId, ProDrawerId } from '../editor/ProWorkspace';
import { TOOL_LINE_KIND, fromOtherDialog, isEditableTarget, isLetteringTool, selectionHoldsArrows, shellShortcut, type ProTool } from '../editor/keys';
import type { StudioSelection } from '../types';
import { dirOf } from '../../../shared/comic/languages';
import { languageName } from '../../../shared/appLanguage';
import type { StudioController } from '../types';
import { ModalPortal } from '../../modals/ModalPortal';
import { useDialogA11y } from '../../studio/kit/useDialogA11y';
import { PageObjects } from './PageObjects';
import { ComicPageView } from './ComicPageView';
import type { BalloonChangeOptions } from './BalloonLayer';
import { isSpokenKind, pageAspectOf } from './balloonGeometry';
import {
  CLEAR,
  LINE_KINDS,
  LINE_KIND_LABEL,
  SHOT_LABEL,
  SIZE_LABEL,
  byokFromDoc,
  castName,
  estimateDraw,
  estimateOne,
  hasImage,
  isBusy,
  jobModel,
  pageVisualStatus,
  pagesForIds,
  renderModelNickname
} from './boardModel';
import { panelAtPoint, panelBoxesFor, panelForRegion, regionFromPoints, toPagePoint, type Point } from './pageLayout';
import { panelEditBounds, panelShownBox } from '../../../shared/comic/panelEdit';
import { styleQcExtraUsd } from '../../../shared/comic/plan';
import { GhostButton, IconButton, InlineField, PrimaryButton, RenderOverlay, SectionTitle, Segmented, StatusChip, cx, edgeFadeMask, useClickGuard, useEdgeClip, useElementSize, useFocusTrap } from './ui';
import type { PatchOptions } from '../types';
import type { StudioMode } from '../../../shared/comic/capabilities';
import { LetteringInspector, PlacementFixChip, TooMuchTextChip, densePanels, recheckQuoteUsd, roomBesidePage, type Rect } from '../lettering/LetteringInspector';
import { BUSY_GRID_SIDE, hasFaceData, loadBusyGrid, reletterAroundArtOps } from '../lettering/busyGrid';
import { FixEdgesButton, LetteringToolbar } from '../lettering/LetteringToolbar';
import { LINE_TEXT_MAX } from '../lettering/BalloonTextEditor';
import { EDITION_LETTERING_NOTE, LETTERING_STYLE_UNDO, PresetGallery, pageSampleOf } from '../lettering/PresetGallery';
import { useLetterPlans } from '../lettering/useLetterPlans';
import { holdsOverlaysOn, useLetteringSelection } from '../lettering/useLetteringSelection';
import { addLineAtOps, deleteLinesOps, duplicateLineOps, fixSafeAreaOps, lockOps, outlineFractions, pinKeepingSizeOps, presetOps, resetPositionOps, tidyOps, zOrderOps } from '../lettering/styleOps';
import { duplicateCopyOptions } from '../editor/inspector/proSwitch';
import { useFormFactor } from '../mobile/useFormFactor';
import { useEditorCoachTip } from '../guide/editorTip';
import { TouchCanvas, useZoom } from '../mobile/touch/TouchCanvas';
import { useGestureArbiter } from '../mobile/touch/GestureArbiter';
import { useFingerUndoOn } from '../mobile/touch/useFingerUndoOn';
import { ContextMenuSheet, type ContextMenuItem } from '../mobile/touch/ContextMenuSheet';
import { LanguageSwitch, languageSwitchOptions } from '../i18n/LanguageSwitch';
import { cssFontFamily } from '../i18n/scriptFonts';
import { VersionStack } from '../timeline/VersionStack';
import { BookTimeline } from '../timeline/BookTimeline';
import { versionCount } from '../timeline/bookModel';
import { EditorToolbar, type EditorMode } from '../mobile/editor/EditorToolbar';
import { EditorToolsSheet } from '../mobile/editor/EditorToolsSheet';
import { useEditorCost } from '../mobile/editor/useEditorCost';
import { useStudioPrices } from '../usage/useStudioPrices';
import { keepRefusedInComposer } from '../conversation/composerBus';
import { useAuth } from '../../../contexts/AuthContext';
import {
  TOOLS_HANDLE_CSS,
  TOOLS_HANDLE_PX,
  TOOLS_SHEET_KEY,
  coachDismissed,
  coachKeyFor,
  coveredByBottomSheet,
  editionOps,
  editionViewDoc,
  editorImageWidth,
  editorLayoutFor,
  isEditionLang,
  proWorkspaceFor,
  readFlag,
  selectionOutOfView,
  swipeTurn,
  toolsSheetHeights,
  translationEditOp,
  turnTarget,
  writeFlag,
  type EditorLayout,
  type ToolsDetent
} from '../mobile/editor/editorModel';
import { PageDesignButton } from './PageDesignEntry';
import { EffectsButton } from './EffectsEntry';
import { EDITOR_AREAS, openingArea, type EditorArea } from './EditorAreas';

/** Fix one panel (docs/features/pro-edit.md § Fix one panel): the chosen panel's quick fixes, loaded on first use. */
// VIS-2: the Redraw tray for this page (lazy, in the layout folder).
const RedrawTray = React.lazy(() => import('../layout/direct/RedrawTray'));
// VIS-1: the Panel sheet (camera, mood, people and the quick fixes as pictures), loaded on first use.
const PanelSheet = React.lazy(() => import('../layout/direct/PanelSheet'));
// VIS-3 (Point and say): the pins on the art, a pin's words and its sketch pad, loaded for a drawn page.
const PinLayerLazy = React.lazy(() => import('../layout/direct/PinLayer'));
const PinComposerLazy = React.lazy(() => import('../layout/direct/PinComposer'));
const SketchPadLazy = React.lazy(() => import('../layout/direct/SketchPad'));
/** Page layouts (docs/features/page-compositions.md): the page's Layout sheet, loaded on first use. */
const LayoutPanel = React.lazy(() => import('../layout/LayoutPanel'));
/** Drawn to the layout (LAY-2): the page's notice after a drawing into cells, loaded when the page has one. */
const CellsNotice = React.lazy(() => import('../layout/CellsNotice'));
/** Layout mode (LAY-3; docs/features/pro-edit.md § Layout mode): the page's frames by hand, loaded when the mode opens. */
const LayoutModeLazy = React.lazy(() => import('../layout/LayoutMode'));
// fn-effects: the selected overlay's handles (the transform engine loads with them, never in the first load).
const OverlayHandlesLazy = React.lazy(() => import('../editor/stage/OverlayHandles'));

type Mode = EditorMode;

/**
 * The page's on-screen width inside a stage (both dimensions fit; never wider than the stage).
 * `pad` is the stage padding per side (0 when measuring the content box directly).
 */
export const fitPageToStage = (stage: { w: number; h: number }, aspect: number, pad = 24): number | undefined => {
  const w = Math.max(0, stage.w - pad * 2);
  const h = Math.max(0, stage.h - pad * 2);
  if (!w || !h || !(aspect > 0)) return undefined;
  return Math.floor(Math.min(w, h * aspect));
};

/** Phones shorter than this open the editor with the page tools sheet closed (the Tools button opens it). */
export const PHONE_SHEET_OPEN_MIN_H = 780;

/**
 * Is the page tools sheet open when the editor opens? The user's last choice on this device wins. With
 * none, a phone shorter than PHONE_SHEET_OPEN_MIN_H starts with it closed: under the sheet's peek detent a
 * 660 px phone kept an ~85 px page whose balloons were too small to read or tap. A touch tablet in portrait starts
 * with it collapsed to its handle (fx-editor: the page gets the height; one tap brings the tools). Taller phones and
 * a tablet-portrait window with a mouse start with it open, as before.
 */
export const toolsSheetOpenAtStart = (flag: string | null, kind: EditorLayout['kind'], viewportHeight: number, coarse = false): boolean => {
  if (flag === 'open') return true;
  if (flag === 'closed') return false;
  if (kind === 'tablet-portrait') return !coarse;
  return kind !== 'phone' || !(viewportHeight > 0) || viewportHeight >= PHONE_SHEET_OPEN_MIN_H;
};

/**
 * Phones: how far (px) the page slides up so a selection (viewport px, measured without any slide) ends
 * 12 px above the lettering sheet's top — 0 when it already does (the page holds still), and never so far
 * that the selection's own top would leave the stage (8 px margin). Pure; tested.
 */
export const selectionSlide = (sel: { top: number; bottom: number }, stageTop: number, sheetTop: number): number => {
  if (![sel.top, sel.bottom, stageTop, sheetTop].every(Number.isFinite)) return 0;
  const need = sel.bottom + 12 - sheetTop;
  if (need <= 0) return 0;
  const room = Math.max(0, sel.top - stageTop - 8);
  return Math.round(Math.min(need, room));
};

/** The least stage height (px) the phone lettering sheet leaves above itself (a 2:3 page ≈ 145 px wide). */
export const MIN_STAGE_PX = 240;
/** …and at least this share of the viewport's height: the page and its balloons stay big enough to tap. */
export const MIN_STAGE_SHARE = 0.45;
/** The sheet never gets shorter than its header plus a row of controls (its content scrolls). */
export const MIN_SHEET_PX = 168;

/** The canvas's zoom controls (TouchCanvas, bottom-right, 8 px in): at most 50 px tall on touch, plus an 8 px gap. */
export const ZOOM_CONTROLS_CLEAR_PX = 58;

/**
 * Where the in-canvas hint stands (its CSS `bottom`, fx-editor): 8 px above the stage's foot (`footPx`; on a tablet's
 * collapsed tools handle, `onSafeArea`, that foot stands on the home-indicator inset too), and, while the zoom controls
 * show at that foot, lifted clear of them so they keep their taps. Pure.
 */
export const canvasHintBottom = (footPx: number, onSafeArea: boolean, zoomControls: boolean): number | string => {
  const px = footPx + 8 + (zoomControls ? ZOOM_CONTROLS_CLEAR_PX : 0);
  return onSafeArea ? `calc(${px}px + var(--sa-bottom-eff, 0px))` : px;
};

/**
 * Height cap (px) for the lettering sheet: the room between the stage's top and the sheet's foot (`sheetBottom`: the
 * screen's bottom on a phone, the collapsed tools handle's top on a tablet) minus the page's minimum height
 * (MIN_STAGE_PX, or MIN_STAGE_SHARE of the WHOLE viewport when that is more), never under MIN_SHEET_PX (the sheet
 * scrolls its own content). So a tablet's sheet standing on the handle still leaves the page 45 % of the screen.
 */
export const inspectorSheetMaxHeight = (stageTop: number, viewportHeight: number, minStage = MIN_STAGE_PX, sheetBottom = viewportHeight): number => {
  const vh = Number.isFinite(viewportHeight) ? viewportHeight : 0;
  const foot = Number.isFinite(sheetBottom) && sheetBottom > 0 ? Math.min(sheetBottom, vh) : vh;
  const keep = Math.max(minStage, Math.round(vh * MIN_STAGE_SHARE));
  return Math.max(MIN_SHEET_PX, Math.round(foot - (Number.isFinite(stageTop) ? stageTop : 0) - keep));
};

/** The header's status dot (flag on, phones: the chip folds to it; its words stay for a screen reader). */
const HEADER_STATUS_DOT: Record<ReturnType<typeof pageVisualStatus>, string> = {
  ready: TONE_FILL.success,
  stale: TONE_FILL.warning,
  failed: TONE_FILL.danger,
  rendering: 'bg-[var(--ds-accent)]',
  queued: 'bg-[var(--ds-accent)]',
  planned: TONE_FILL.neutral,
  empty: TONE_FILL.neutral
};

/** The share of the editor's body a Pro bottom sheet takes: the phone Layers sheet, and the 768 tablet's inspector (≤ 40 %). */
export const PHONE_LAYERS_SHARE = 0.42;
export const TABLET_INSPECTOR_SHARE = 0.4;

/**
 * A Pro bottom sheet's height (px) for an editor body `bodyH` px tall: its share, never under MIN_SHEET_PX, always
 * leaving the page MIN_STAGE_PX (the stage shrinks by this much, so the sheet never covers the page). 0 before the body
 * is measured. Pure.
 */
export const proBottomSheetHeight = (bodyH: number, share: number): number => {
  const h = Number.isFinite(bodyH) && bodyH > 0 ? bodyH : 0;
  if (!h) return 0;
  const want = Math.max(MIN_SHEET_PX, Math.round(h * share));
  const cap = Math.max(MIN_SHEET_PX, Math.round(h - MIN_STAGE_PX));
  return Math.min(want, cap, Math.round(h));
};

/** Default text for a balloon added from the toolbar (selected in the inline editor, so typing replaces it). */
const NEW_LINE_TEXT: Record<LineKind, string> = {
  speech: 'Hello!',
  thought: 'Hmm…',
  whisper: 'Psst…',
  shout: 'Hey!',
  caption: 'Meanwhile…',
  sfx: 'POW!'
};

/**
 * The edit_page action for an instruction (+ optional marked region / panel), carrying the edit price the button showed
 * as its quote (a fresh price past it opens Approve instead of spending).
 */
export const editActionFor = (pageId: string, instruction: string, quotedUsd: number, region?: Box | null, panelN?: number, regionShape?: 'ellipse'): StudioAction => ({
  type: 'edit_page',
  pageId,
  instruction: instruction.trim(),
  ...(region ? { region } : {}),
  ...(region && regionShape ? { regionShape } : {}),
  ...(panelN ? { panelN } : {}),
  quotedUsd
});

/** Line kind change: drop the speaker for captions/SFX, give spoken lines one. */
export const lineKindOps = (page: Page, panel: Panel, line: Line, kind: LineKind): DocOp[] => {
  const patch: Partial<Line> = { kind };
  if (!isSpokenKind(kind) && line.speakerId) patch.speakerId = CLEAR;
  if (isSpokenKind(kind) && !line.speakerId && panel.castIds[0]) patch.speakerId = panel.castIds[0];
  return [{ op: 'line', pageId: page.id, panelId: panel.id, id: line.id, patch }];
};

/**
 * A line or balloon carries something only the Pro view edits (rotation, a set height, a named style, a Pro text
 * effect or a Pro shape): Easy shows it as one "Made in Pro · Open in Pro" chip (zero-confusion rule 2). Pure.
 */
export const madeInPro = (page: Page, lineIds: readonly string[]): boolean =>
  lineIds.some((id) => {
    const b = page.balloons.find((x) => x.lineId === id);
    if (b && ((typeof b.rot === 'number' && b.rot !== 0) || (typeof b.minH === 'number' && b.minH > 0))) return true;
    const line = page.panels.flatMap((p) => p.lines).find((l) => l.id === id);
    if (!line) return false;
    if (line.styleId) return true;
    const st = (line.style || {}) as Record<string, unknown>;
    return (
      PRO_STYLE_KEYS.some((k) => st[k] !== undefined) ||
      (typeof st.shape === 'string' && (PRO_BUBBLE_SHAPES as readonly string[]).includes(st.shape)) ||
      (typeof st.sfxEffect === 'string' && (PRO_SFX_EFFECTS as readonly string[]).includes(st.sfxEffect))
    );
  });

const SELECT_CLS =
  'h-7 min-w-0 rounded-lg border border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] px-1.5 text-[12px] text-[var(--ds-ink)] focus:border-[var(--ds-accent)] focus:outline-none disabled:opacity-50 coarse:h-11';

/** Any per-line, per-kind, per-speaker or base lettering overrides in the comic? */
const hasLetteringOverrides = (doc: ComicDoc): boolean =>
  !!(doc.letterStyle?.base || doc.letterStyle?.kinds || doc.letterStyle?.speakers) || doc.pages.some((p) => p.panels.some((pn) => pn.lines.some((l) => l.style)));

/** "Reset all balloon styles": back to the chosen preset everywhere (one undoable batch). */
const resetAllLetteringOps = (doc: ComicDoc): DocOp[] => {
  const ops: DocOp[] = [];
  const ls = doc.letterStyle;
  if (ls?.base || ls?.kinds || ls?.speakers) {
    const kinds = ls.kinds ? Object.fromEntries(Object.keys(ls.kinds).map((k) => [k, null])) : undefined;
    const speakers = ls.speakers ? Object.fromEntries(Object.keys(ls.speakers).map((k) => [k, null])) : undefined;
    ops.push({ op: 'letter_style', patch: { ...(ls.base ? { base: null } : {}), ...(kinds ? { kinds } : {}), ...(speakers ? { speakers } : {}) } });
  }
  for (const page of doc.pages) {
    const ids = page.panels.flatMap((p) => p.lines.filter((l) => l.style).map((l) => l.id));
    for (let i = 0; i < ids.length; i += 80) ops.push({ op: 'line_style', pageId: page.id, lineIds: ids.slice(i, i + 80), patch: null });
  }
  return ops;
};

const languageLabel = (code: string): string => languageName(code);
const devicePixelRatioNow = (): number => (typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio || 1 : 1);

// ── Mark-up layer ────────────────────────────────────────────────────────────

type Corner = 'nw' | 'ne' | 'sw' | 'se';
const CORNERS: { id: Corner; label: string; x: 0 | 1; y: 0 | 1 }[] = [
  { id: 'nw', label: 'top-left', x: 0, y: 0 },
  { id: 'ne', label: 'top-right', x: 1, y: 0 },
  { id: 'sw', label: 'bottom-left', x: 0, y: 1 },
  { id: 'se', label: 'bottom-right', x: 1, y: 1 }
];
const MARK_NUDGE = 0.01;
type MarkShape = 'box' | 'circle';

/**
 * Mark-up: drag a box on the art (one finger on touch; a second finger cancels it and pinches instead).
 * Once drawn, four corner handles (44 px hit areas; arrow keys too) adjust the box — no redrawing.
 */
const MarkupLayer: React.FC<{
  active: boolean;
  region: Box | null;
  panelN?: number;
  shape: MarkShape;
  onRegion: (region: Box) => void;
}> = ({ active, region, panelN, shape, onRegion }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Box | null>(null);
  const cleanup = useRef<(() => void) | null>(null);
  const arbiter = useGestureArbiter();
  const zoom = useZoom();
  const touches = useRef(new Set<number>());
  useEffect(() => () => cleanup.current?.(), []);

  const markedBox = (fixed: Point, end: Point, rect: Pick<DOMRect, 'width' | 'height'>) => {
    if (shape === 'box' || !rect.width || !rect.height) return regionFromPoints(fixed, end);
    const diameter = Math.min(Math.abs(end.x - fixed.x) * rect.width, Math.abs(end.y - fixed.y) * rect.height);
    return regionFromPoints(fixed, {
      x: fixed.x + Math.sign(end.x - fixed.x) * diameter / rect.width,
      y: fixed.y + Math.sign(end.y - fixed.y) * diameter / rect.height
    });
  };

  /** Track one pointer from `fixed` (a new box's start, or the corner opposite the one being dragged). */
  const track = (e: React.PointerEvent, fixed: Point, keepIfTiny: boolean) => {
    if (!ref.current) return;
    if (e.pointerType === 'touch') {
      if (e.isPrimary) touches.current.clear();
      touches.current.add(e.pointerId);
      // A second finger is a pinch: the box in progress is cancelled (TouchCanvas preempts it too).
      if (touches.current.size > 1) {
        cleanup.current?.();
        setDraft(null);
        return;
      }
    }
    e.preventDefault();
    e.stopPropagation();
    cleanup.current?.();
    const rect = ref.current.getBoundingClientRect();
    let end: Point = toPagePoint(e.clientX, e.clientY, rect);
    let claimed = true;
    const token = arbiter.claim('markup', () => {
      claimed = false;
      cleanup.current?.();
      setDraft(null);
    });
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      end = toPagePoint(ev.clientX, ev.clientY, rect);
      const box = markedBox(fixed, end, rect);
      if (box || !keepIfTiny) setDraft(box);
    };
    const up = (ev: PointerEvent) => {
      touches.current.delete(ev.pointerId);
      if (ev.pointerId !== e.pointerId) return;
      cleanup.current?.();
      end = toPagePoint(ev.clientX, ev.clientY, rect);
      setDraft(null);
      const box = markedBox(fixed, end, rect);
      if (box) onRegion(box); // a click (or a corner squeezed to nothing) changes nothing
    };
    const cancel = (ev: PointerEvent) => {
      touches.current.delete(ev.pointerId);
      if (ev.pointerId !== e.pointerId) return;
      cleanup.current?.();
      setDraft(null); // pointercancel never commits a box
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    cleanup.current = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      if (claimed) arbiter.release(token);
      claimed = false;
      cleanup.current = null;
    };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!active || !ref.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    track(e, toPagePoint(e.clientX, e.clientY, ref.current.getBoundingClientRect()), false);
  };
  const opposite = (box: Box, c: (typeof CORNERS)[number]): Point => ({ x: c.x ? box.x : box.x + box.w, y: c.y ? box.y : box.y + box.h });
  const onCornerDown = (e: React.PointerEvent, c: (typeof CORNERS)[number]) => {
    if (!active || !region || (e.pointerType === 'mouse' && e.button !== 0)) return;
    track(e, opposite(region, c), true);
  };
  const onCornerKey = (e: React.KeyboardEvent, c: (typeof CORNERS)[number]) => {
    const d: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const step = d[e.key];
    if (!step || !region) return;
    e.preventDefault();
    e.stopPropagation();
    const k = e.shiftKey ? MARK_NUDGE * 5 : MARK_NUDGE;
    const moving = { x: (c.x ? region.x + region.w : region.x) + step[0] * k, y: (c.y ? region.y + region.h : region.y) + step[1] * k };
    const fixed = opposite(region, c);
    const rect = ref.current?.getBoundingClientRect();
    if (shape === 'circle' && rect?.width && rect.height) {
      if (step[0]) moving.y = fixed.y + (c.y ? 1 : -1) * Math.abs(moving.x - fixed.x) * rect.width / rect.height;
      else moving.x = fixed.x + (c.x ? 1 : -1) * Math.abs(moving.y - fixed.y) * rect.height / rect.width;
      if (moving.x < 0 || moving.x > 1 || moving.y < 0 || moving.y > 1) return;
    }
    const box = rect ? markedBox(fixed, moving, rect) : regionFromPoints(fixed, moving);
    if (box) onRegion(box);
  };

  const shown = draft || region;
  const scale = zoom.scale > 0 ? zoom.scale : 1;
  return (
    <div
      ref={ref}
      data-testid="markup-layer"
      data-no-canvas-gesture={active || undefined}
      onPointerDown={onPointerDown}
      className={cx('absolute inset-0 z-[4]', active ? 'cursor-crosshair touch-none' : 'pointer-events-none')}
      aria-hidden={!active}
    >
      {active && !shown && (
        <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center px-2">
          <span className="max-w-full truncate rounded-full bg-black/70 px-3 py-1 text-[12px] font-medium text-white shadow">{shape === 'circle' ? 'Drag a circle around the object' : 'Drag a box around the area to change'}</span>
        </div>
      )}
      {shown && (
        <div
          data-testid="markup-region"
          className={cx('pointer-events-none absolute border-2 border-red-500 bg-red-500/10 shadow-[0_0_0_1px_rgba(255,255,255,0.7)]', shape === 'circle' && 'rounded-full')}
          style={{ left: `${shown.x * 100}%`, top: `${shown.y * 100}%`, width: `${shown.w * 100}%`, height: `${shown.h * 100}%` }}
        >
          {!draft && (
            // Keep the label on the page: flip it to the right edge / inside the box near the borders.
            <span
              className={cx(
                'absolute whitespace-nowrap rounded-md bg-red-600 px-1.5 py-0.5 text-[10.5px] font-semibold text-white shadow',
                shown.y < 0.06 ? 'top-1' : '-top-6',
                shown.x + shown.w > 0.62 ? (shown.y < 0.06 ? 'right-1' : 'right-0') : shown.y < 0.06 ? 'left-1' : 'left-0'
              )}
            >
              Area to change{panelN ? ` · panel ${panelN}` : ''}
            </span>
          )}
        </div>
      )}
      {active &&
        region &&
        !draft &&
        CORNERS.map((c) => (
          <span
            key={c.id}
            role="button"
            tabIndex={0}
            aria-label={`Resize the marked area from its ${c.label} corner (arrow keys move it)`}
            data-testid={`markup-corner-${c.id}`}
            onPointerDown={(e) => onCornerDown(e, c)}
            onKeyDown={(e) => onCornerKey(e, c)}
            className="absolute z-[5] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-red-500 shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-ring)]"
            style={{ left: `${(region.x + c.x * region.w) * 100}%`, top: `${(region.y + c.y * region.h) * 100}%`, width: 14 / scale, height: 14 / scale, cursor: c.id === 'nw' || c.id === 'se' ? 'nwse-resize' : 'nesw-resize' }}
          >
            <span aria-hidden className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ width: 44 / scale, height: 44 / scale }} />
          </span>
        ))}
    </div>
  );
};

// ── Lines ────────────────────────────────────────────────────────────────────

interface EditionLineProps {
  lang: string;
  text?: string;
  onCommit(text: string): void;
}

/** Show the count when this close to the cap (and always once at it). */
const COUNT_FROM = 40;

/**
 * A text field with a live "n / max" count once the text is within COUNT_FROM characters of `max` (the
 * field itself carries maxLength). Reads the length from the field's own input events, so it counts the
 * draft as it is typed, not just the committed value.
 */
export const CountedField: React.FC<{ max: number; value: string; testId?: string; children: React.ReactNode }> = ({ max, value, testId, children }) => {
  const [len, setLen] = useState(value.length);
  useEffect(() => setLen(value.length), [value]);
  const near = len >= max - COUNT_FROM;
  return (
    <div
      onInput={(e) => {
        const t = e.target as HTMLInputElement | HTMLTextAreaElement;
        if (typeof t.value === 'string') setLen(t.value.length);
      }}
      onBlur={(e) => {
        const t = e.target as HTMLInputElement | HTMLTextAreaElement;
        if (typeof t.value === 'string') setLen(t.value.length);
      }}
    >
      {children}
      {near && (
        <p data-testid={testId} className={cx('px-2 text-right text-[11px] tabular-nums', len >= max ? 'font-medium text-[var(--ds-ink)]' : 'text-[var(--ds-muted)]')}>
          {len >= max ? `${max} / ${max} — the limit` : `${len} / ${max}`}
        </p>
      )}
    </div>
  );
};

const LineRow: React.FC<{
  doc: ComicDoc;
  page: Page;
  panel: Panel;
  line: Line;
  selected: boolean;
  autoFocus: boolean;
  onSelect: () => void;
  patch: (ops: DocOp[]) => void;
  edition?: EditionLineProps;
}> = ({ doc, page, panel, line, selected, autoFocus, onSelect, patch, edition }) => {
  const spoken = isSpokenKind(line.kind);
  const inPanel = doc.cast.filter((c) => panel.castIds.includes(c.id));
  const others = doc.cast.filter((c) => !panel.castIds.includes(c.id));
  const lineOp = (p: Partial<Line> | null): DocOp => ({ op: 'line', pageId: page.id, panelId: panel.id, id: line.id, patch: p });
  return (
    <div
      data-testid="line-row"
      data-line-id={line.id}
      onClick={onSelect}
      className={cx(
        'space-y-1 rounded-xl border p-1.5 transition-colors duration-200 motion-reduce:transition-none',
        selected ? 'border-[var(--ds-accent)] bg-[var(--ds-accent-soft)]' : 'border-transparent bg-[var(--ds-well)]'
      )}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <select
          aria-label="Line type"
          value={line.kind}
          onChange={(e) => patch(lineKindOps(page, panel, line, e.target.value as LineKind))}
          className={cx(SELECT_CLS, 'w-[7.5rem] shrink-0')}
        >
          {LINE_KINDS.map((k) => (
            <option key={k} value={k}>
              {LINE_KIND_LABEL[k]}
            </option>
          ))}
        </select>
        <select
          aria-label="Speaker"
          value={spoken ? line.speakerId || '' : ''}
          disabled={!spoken}
          onChange={(e) => patch([lineOp({ speakerId: e.target.value || CLEAR })])}
          className={cx(SELECT_CLS, 'flex-1')}
        >
          <option value="">{spoken ? 'Choose speaker…' : line.kind === 'caption' ? 'Narration' : 'No speaker'}</option>
          {inPanel.length > 0 && (
            <optgroup label="In this panel">
              {inPanel.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </optgroup>
          )}
          {others.length > 0 && (
            <optgroup label="Others (adds nobody to the panel)">
              {others.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <IconButton size="sm" label="Remove line" onClick={() => patch([lineOp(null)])}>
          <Trash2 className="h-3.5 w-3.5" />
        </IconButton>
      </div>
      {spoken && line.speakerId && !panel.castIds.includes(line.speakerId) && (
        <p className={cx('px-1 text-[11px]', TONE_TEXT.warning)}>
          {castName(doc, line.speakerId)} isn’t in this panel — the line reads as off-panel.
        </p>
      )}
      {/* The server stores at most LINE_TEXT_MAX characters (LE-6): the field stops there and counts down
          near the cap, so what the editor shows is what is saved. */}
      <CountedField max={LINE_TEXT_MAX} value={line.text} testId="line-text-count">
        <InlineField
          label={`Line text (${LINE_KIND_LABEL[line.kind]})`}
          multiline
          rows={1}
          autoFocus={autoFocus}
          value={line.text}
          maxLength={LINE_TEXT_MAX}
          placeholder="Type the line…"
          onCommit={(text) => patch([lineOp({ text: text.slice(0, LINE_TEXT_MAX) })])}
          inputClassName="text-[13px]"
        />
      </CountedField>
      {edition && (
        <div lang={edition.lang} dir={dirOf(edition.lang)} style={{ fontFamily: cssFontFamily(edition.lang, line.kind === 'sfx' ? 'sfx' : 'dialogue') }}>
          <CountedField max={DOC_LIMITS.translationChars} value={edition.text ?? ''} testId="translation-text-count">
            <InlineField
              label={`${languageLabel(edition.lang)} translation`}
              multiline
              rows={1}
              value={edition.text ?? ''}
              maxLength={DOC_LIMITS.translationChars}
              placeholder={`Not translated yet — type the ${languageLabel(edition.lang)} line`}
              onCommit={(text) => text.trim() && text !== edition.text && edition.onCommit(text.slice(0, DOC_LIMITS.translationChars))}
              inputClassName="text-[13px]"
            />
          </CountedField>
        </div>
      )}
    </div>
  );
};

const PanelEditor: React.FC<{
  doc: ComicDoc;
  page: Page;
  panel: Panel;
  selectedLine: string | null;
  onSelectLine: (id: string | null) => void;
  patch: (ops: DocOp[]) => void;
  edition?: { lang: string; texts: Record<string, string | undefined>; onCommit(lineId: string, text: string): void };
  /** Open the Panel sheet on this panel (VIS-1), beside the button that asked. */
  onDirect?: (panelId: string, anchor: HTMLElement) => void;
}> = ({ doc, page, panel, selectedLine, onSelectLine, patch, edition, onDirect }) => {
  const [added, setAdded] = useState<string | null>(null);
  const addLine = () => {
    const id = newId('ln');
    const speaker = panel.castIds[0];
    patch([
      {
        op: 'line',
        pageId: page.id,
        panelId: panel.id,
        id,
        patch: speaker ? { kind: 'speech', speakerId: speaker, text: '' } : { kind: 'caption', text: '' }
      }
    ]);
    setAdded(id);
    onSelectLine(id);
  };
  return (
    <section aria-label={`Panel ${panel.n}`} className="rounded-2xl border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] p-2.5">
      <header className="mb-1 flex min-w-0 items-center gap-2">
        <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[var(--ds-well-strong)] text-[10.5px] font-semibold tabular-nums text-[var(--ds-muted)]">
          {panel.n}
        </span>
        <p className="min-w-0 truncate text-[11.5px] text-[var(--ds-muted)]">
          {SIZE_LABEL[panel.size] || panel.size} · {SHOT_LABEL[panel.shot] || panel.shot}
          {panel.castIds.length ? ` · ${panel.castIds.map((id) => castName(doc, id)).join(', ')}` : ' · no one'}
        </p>
      </header>
      {!edition && onDirect && (
        // VIS-1: the panel's camera, light and people as pictures (the Panel sheet), one free edit per tap.
        <div className="mb-1.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12px]">
          <GhostButton
            size="xs"
            aria-haspopup="dialog"
            data-testid={`direct-open-${panel.n}`}
            onClick={(e) => onDirect(panel.id, e.currentTarget)}
          >
            <Camera className="h-3 w-3 shrink-0" aria-hidden /> Camera, mood and people
          </GhostButton>
          <span className="min-w-0 truncate text-[var(--ds-muted)]">
            {SHOT_LABEL[panel.shot] || panel.shot}
            {panel.angle ? ` · ${panel.angle}` : ''}
            {panel.mood ? ` · ${panel.mood}` : ''}
          </span>
        </div>
      )}
      <InlineField
        label={`Panel ${panel.n} action`}
        multiline
        value={panel.action}
        placeholder="What we see in this panel"
        onCommit={(action) => patch([{ op: 'panel', pageId: page.id, id: panel.id, patch: { action } }])}
        inputClassName="text-[12.5px]"
      />
      <div className="mt-1.5 space-y-1.5">
        {panel.lines.map((line) => (
          <LineRow
            key={line.id}
            doc={doc}
            page={page}
            panel={panel}
            line={line}
            selected={selectedLine === line.id}
            autoFocus={added === line.id}
            onSelect={() => onSelectLine(line.id)}
            patch={patch}
            edition={edition && !line.noTranslate ? { lang: edition.lang, text: edition.texts[line.id], onCommit: (t) => edition.onCommit(line.id, t) } : undefined}
          />
        ))}
      </div>
      <button
        type="button"
        onClick={addLine}
        className="tap-target mt-1.5 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-medium text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-ring)]"
      >
        <Plus className="h-3.5 w-3.5" aria-hidden /> Add line
      </button>
    </section>
  );
};

// ── Editor body ──────────────────────────────────────────────────────────────

/** What the stage leaves at its foot for the tools: px, and whether it is the collapsed handle (+ the home-indicator inset). */
interface StageInset {
  px: number;
  handle: boolean;
}

interface ToolsState {
  open: boolean;
  detent: ToolsDetent;
  side: boolean;
}

interface EditorBodyProps {
  studio: StudioController;
  doc: ComicDoc;
  page: Page;
  layout: EditorLayout;
  /** Edition being edited (a translated language), or null for the original. */
  edition: string | null;
  onEdition(lang: string | null): void;
  tools: ToolsState;
  onTools(patch: Partial<ToolsState>): void;
  /** The editor's mode (board/EditorAreas.tsx): held above, so it stays through page turns. */
  area: EditorArea;
  onArea(area: EditorArea): void;
  /** The Pro shell (useProEditor in the page editor): the view, the tool and the mounted parts. */
  pro: ProEditorState;
  /** The stage's zoom, for the Pro top bar. */
  onZoom?(zoom: number): void;
  /** The signed-in account (lower-case id), for the per-account memory of the editor hint; null when signed out. */
  account?: string | null;
}

const EditorBody: React.FC<EditorBodyProps> = ({ studio, doc, page: sourcePage, layout, edition, onEdition, tools, onTools, area, onArea, pro, onZoom, account }) => {
  const [mode, setMode] = useState<Mode>('move');
  const [region, setRegion] = useState<Box | null>(null);
  const [markShape, setMarkShape] = useState<MarkShape>('box');
  // VIS-3: Point & say (the 'markup' mode) drops pins; "Mark an area" in Edit with AI marks a box or a circle instead.
  const [markKind, setMarkKind] = useState<'pin' | 'area'>('pin');
  /** What the Pro rail's Mark up tool opens next (the tool is the area marker; P asks for pins). */
  const nextMarkKind = useRef<'pin' | 'area' | null>(null);
  const [pinSel, setPinSel] = useState<string | null>(null);
  const [pinOpen, setPinOpen] = useState<string | null>(null);
  const [sketchFor, setSketchFor] = useState<string | null>(null);
  /** The open pin card's "save the words typed so far" (before another pin opens, or Point & say closes). */
  const pinSave = useRef<(() => Promise<void>) | null>(null);
  const registerPinSave = useCallback((save: (() => Promise<void>) | null) => {
    pinSave.current = save;
  }, []);
  /** Open a pin's card (the open one's words are kept first). */
  const openPin = (id: string | null) => {
    if (pinOpen && pinOpen !== id) void pinSave.current?.();
    setPinOpen(id);
  };
  const [instruction, setInstruction] = useState('');
  const [editIntent, setEditIntent] = useState<'describe' | 'add' | 'replace' | 'remove'>('describe');
  // The panel picked to change ("Where", Layout, the marked area's): by its id, since its number is only its place.
  const [panelId, setPanelId] = useState<string | undefined>(undefined);
  const pickedPanel = panelId ? sourcePage.panels.find((p) => p.id === panelId) : undefined;
  const panelN = pickedPanel?.n;
  const [lettering, setLettering] = useState(true);
  // VIS-1: the Panel sheet, opened from a panel's "Camera, mood and people" (focus goes back to that button on close).
  const [directPanelId, setDirectPanelId] = useState<string | null>(null);
  // The tab the Panel sheet opens on: the one used last, or Fix from the "Where" pick's "Fix panel N".
  const [directTab, setDirectTab] = useState<DirectTab | undefined>(undefined);
  const directAnchor = useRef<HTMLElement | null>(null);
  const openDirect = useCallback((panelId: string, anchor: HTMLElement, tab?: DirectTab) => {
    directAnchor.current = anchor;
    setDirectTab(tab);
    setDirectPanelId(panelId);
  }, []);
  const closeDirect = useCallback(() => {
    setDirectPanelId(null);
    directAnchor.current?.focus({ preventScroll: true });
  }, []);
  const [stageRef, stage] = useElementSize<HTMLDivElement>();
  /** The stage's fit box with no sheet over it (the image variant is chosen from this, never the shrunk stage). */
  const [restingStageRef, restingStage] = useElementSize<HTMLDivElement>();
  const [bodyRef, body] = useElementSize<HTMLDivElement>();
  const pageBoxRef = useRef<HTMLDivElement>(null);
  const stageBoxRef = useRef<HTMLDivElement>(null);
  const canvasAreaRef = useRef<HTMLDivElement>(null);
  const inspectorHostRef = useRef<HTMLDivElement>(null);
  const versionsRef = useRef<HTMLElement>(null);
  const [addKind, setAddKind] = useState<LineKind | null>(null);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [inspectorClosed, setInspectorClosed] = useState(false);
  const [trayOpen, setTrayOpen] = useState(false);
  const [menu, setMenu] = useState<{ lineId: string; at: { x: number; y: number } } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [zoomReset, setZoomReset] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [coverInset, setCoverInset] = useState(0);
  /** Phones: how far (px) the page slides up so the selection clears the lettering sheet (0 = holds still). */
  const [slide, setSlide] = useState(0);
  const slideRef = useRef(0);
  slideRef.current = slide;
  /** Phones: the lettering sheet's height cap, so the page above it keeps at least MIN_STAGE_PX. */
  const [inspectorMaxH, setInspectorMaxH] = useState<number | undefined>(undefined);
  /** Dual-screen: the floating inspector stays on the tools segment (never across the hinge, never clipped by the grid). */
  const foldGridRef = useRef<HTMLDivElement>(null);
  /** Every other layout: its root (it clips — overflow-hidden — so the floating inspector stays inside it). */
  const layoutRootRef = useRef<HTMLDivElement>(null);
  const [inspectorBounds, setInspectorBounds] = useState<Rect | null>(null);
  const ff = useFormFactor();
  // The one-time hint (touch): remembered per account once dismissed (fx-editor; storage access in try/catch).
  const [touchHint, setTouchHint] = useState(() => ff.coarse && !coachDismissed(account));
  useEffect(() => setTouchHint(ff.coarse && !coachDismissed(account)), [account, ff.coarse]);
  // The first-comic coach's tips about balloons and about one panel (fn-coach, guide/editorTip.ts): this editor covers the
  // studio's coach row, so they show here, in the same one-time hint slot, at the editor's layer. Where the touch hint is
  // still up it already says how balloons move, so that one shows and its Got it settles the balloon tip too.
  const coachTip = useEditorCoachTip();
  const coach = touchHint || !!coachTip;
  const { busyKey, fire } = useClickGuard(2500);
  const byok = studio.caps ? !!studio.caps.byok : byokFromDoc(doc);
  const cost = useEditorCost(byok);
  const prices = useStudioPrices(studio);
  // VIS-2: the Redraw tray's chunk loads only once this page's drawing is out of date or a directed take landed this visit.
  const takeLanded = studio.takeLanded;
  const trayWork = useMemo(() => trayMayShow(doc, sourcePage, takeLanded), [doc, sourcePage, takeLanded]);
  const trayPageIds = useMemo(() => [sourcePage.id], [sourcePage.id]);
  // VIS-5: the Lettering gallery letters this page's own lines over its art (memoized: each tile plans once per change).
  const letterSample = useMemo(() => pageSampleOf(studio, doc, sourcePage), [studio.urlFor, studio.caps, doc, sourcePage]);
  // VIS-2: a two-finger tap on the page undoes, three redo (Preferences › Touch, on by default).
  const fingerUndo = useFingerUndoOn();
  const studioUndoRef = useRef(studio);
  studioUndoRef.current = studio;
  // Undo and redo from this editor (the pill, the toolbars, two or three fingers) settle the page they change, or nudge it
  // when nothing can be taken back (fn-feel's undo / commit / refuse moments, so an iPhone shows what a tick says).
  const undoHere = useCallback(() => studioUndoRef.current.undo?.(pageBoxRef.current), []);
  const redoHere = useCallback(() => studioUndoRef.current.redo?.(pageBoxRef.current), []);
  const onFingerTap = useCallback(
    (fingers: 2 | 3) => {
      const s = studioUndoRef.current;
      if (fingers === 2) {
        if (s.canUndo) undoHere();
      } else if (s.canRedo) redoHere();
    },
    [undoHere, redoHere]
  );
  const status = pageVisualStatus(doc, sourcePage);
  const busy = isBusy(sourcePage.render);
  const drawn = hasImage(sourcePage.render);
  // The page's layouts as pictures, and the picked panel's tools, in the Layout panel: for any page with panels of its own,
  // whether or not the Director lays the book out (an older comic keeps its other pages as they are). Not for a handmade
  // book, nor for frames placed by hand on no drawing, which stay as set.
  const canLayout = !doc.handmade && composedLayoutsOn(studio.caps) && sourcePage.panels.length > 0 && (artModeOf(sourcePage) !== 'panels' || drawn) && !busy;
  // Layout mode (LAY-3): the page's frames by hand, where its panels are its own (a drawn page in panels, or a page not
  // drawn yet while it draws into cells). Elsewhere there is no Layout button at all: the Layout sheet stays the way in.
  const layoutView = useMemo(() => layoutModeOf(doc, sourcePage, studio.caps), [doc, sourcePage, studio.caps]);
  /** The doc as a Layout gesture leaves it (the page re-crops under the finger); null between gestures. */
  const [layoutPreview, setLayoutPreview] = useState<ComicDoc | null>(null);
  /** The doc as an overlay drag leaves it (fn-effects: the effect follows the finger); null between gestures. */
  const [overlayPreview, setOverlayPreview] = useState<ComicDoc | null>(null);
  /** VIS-5: the lettering style being tried on the page (hold, rest 300 ms or Space on a Lettering tile); no op is sent,
   *  letting go reverts. null between gestures. */
  const [letterTry, setLetterTry] = useState<LetteringPresetId | null>(null);
  /** Where Layout mode's panel bar goes (a dock, a rail or the popover's layer, in the stage, outside the zoom). */
  const [layoutBarHost, setLayoutBarHost] = useState<HTMLDivElement | null>(null);
  const [layoutDockRef, layoutDock] = useElementSize<HTMLDivElement>();
  /** Layout mode's popover docked at the stage's foot (no room beside, above or below the panel): its height, px. */
  const [layoutPopDockH, setLayoutPopDockH] = useState(0);
  const layoutBarHostRef = useCallback(
    (el: HTMLDivElement | null) => {
      setLayoutBarHost(el);
      layoutDockRef(el);
    },
    [layoutDockRef]
  );
  // "Make panels editable" (free, everyone) and the page's word after a drawing into cells (LAY-2).
  const editable = makeEditableView(doc, sourcePage);
  const cellsNotice = !!cellsNoticeView(sourcePage, studio.caps);
  // A take that failed the content check is never shown or sent anywhere: it can be redrawn safer,
  // re-checked or swapped for an earlier version — not marked up, AI-edited, fitted or lettered.
  const artBlocked = drawn && !canServeToOwner(sourcePage.render.asset);
  const artOk = drawn && !artBlocked;
  const target: RenderTarget = useMemo(() => ({ kind: 'page', id: sourcePage.id }), [sourcePage.id]);
  const overlayLettering = doc.format.lettering === 'overlay';
  const boxes = useMemo(() => panelBoxesFor(doc, sourcePage), [doc, sourcePage]);
  const [loadedAspect, setLoadedAspect] = useState(0);
  const aspect = loadedAspect || pageAspectOf(doc, sourcePage);
  const editPrice = estimateOne(doc, 'edit', byok, 1, prices).usd;
  const renderPrice = estimateDraw(doc, pagesForIds(doc, [sourcePage.id]), byok, prices).estimate.usd;
  const spec = jobModel(doc, 'page');
  const versions = useMemo(() => versionCount(doc, target), [doc, target]);
  const mismatch = aspectMismatch(doc, sourcePage.render.asset);
  const rating = effectiveRating(doc, studio.caps?.ratingCeiling).rating;
  const phone = layout.toolbar !== 'top';

  // ── Edition (translated language) view ──
  const lang = isEditionLang(doc, edition) ? edition : undefined;
  const vDoc = useMemo(() => (lang ? editionViewDoc(doc, lang) : doc), [doc, lang]);
  const page = useMemo(() => vDoc.pages.find((p) => p.id === sourcePage.id) ?? sourcePage, [vDoc, sourcePage]);
  // Layout mode's live preview (LAY-3): the page as the gesture leaves it, in the language shown.
  const layoutLive = useMemo(
    () => (mode === 'layout' && layoutPreview ? (lang ? editionViewDoc(layoutPreview, lang) : layoutPreview) : null),
    [mode, layoutPreview, lang]
  );
  const overlayLive = useMemo(
    () => (!layoutLive && overlayPreview ? (lang ? editionViewDoc(overlayPreview, lang) : overlayPreview) : null),
    [layoutLive, overlayPreview, lang]
  );
  // The Lettering gallery's try-on: the page lettered in the style being tried, exactly as a tap would set it (presetOps).
  // Never in an edition (the gallery is disabled there: the style belongs to the original language).
  const letterLive = useMemo(
    () => (!layoutLive && !overlayLive && letterTry && !lang ? applyOps(doc, presetOps(letterTry)) : null),
    [layoutLive, overlayLive, letterTry, lang, doc]
  );
  const stageDoc = layoutLive ?? overlayLive ?? letterLive ?? vDoc;
  const stagePage = (layoutLive ?? overlayLive ?? letterLive)?.pages.find((p) => p.id === sourcePage.id) ?? page;
  const sourceName = languageLabel(doc.format.language);
  const switchOptions = useMemo(() => languageSwitchOptions(doc), [doc]);
  const editionTexts = useMemo(() => {
    if (!lang) return {};
    const lines = i18nOf(doc).editions[lang]?.lines || {};
    return Object.fromEntries(Object.entries(lines).map(([id, t]) => [id, t.text]));
  }, [doc, lang]);

  // Fit the page inside the stage's CONTENT box (measured directly — outside the zoom transform — so
  // pinch-zooming never feeds back into the fit; no padding arithmetic).
  const pageWidth = fitPageToStage({ w: stage.width, h: stage.height }, aspect, 0);
  /** The zoom that shows the drawing at its own size (one of its pixels to one on screen); unknown until it is drawn. */
  const ownWidth = sourcePage.render.asset?.w;
  const actualScale = ownWidth && pageWidth ? ownWidth / pageWidth : undefined;

  const patch = useCallback((ops: DocOp[]) => void studio.patch(ops), [studio]);
  /** Lettering edits: free, undoable, labelled ("Undo move balloon"). In an edition they land in it. */
  const apply = useCallback(
    (ops: DocOp[], opts?: PatchOptions) => {
      if (!ops.length) return;
      if (lang) {
        const r = editionOps(ops, lang, doc);
        if (r.dropped) setNotice(`That change belongs to the original (${sourceName}) — switch to ${sourceName} to make it.`);
        if (r.ops.length) void studio.patch(r.ops, { undo: true, ...opts });
        return;
      }
      void studio.patch(ops, { undo: true, ...opts });
      // A balloon whose text was cleared keeps its (empty) line: say so, and where it went (LE-11).
      if (ops.some((o) => o.op === 'line' && !!o.patch && typeof o.patch.text === 'string' && !o.patch.text.trim()))
        setNotice('The balloon’s text is empty, so it is hidden — its line stays in the script (Page tools). Type it again there, Delete it, or Undo.');
    },
    [studio, lang, doc, sourceName]
  );
  /**
   * One balloon's move / resize / tail aim: the undo entry is named for what it did (LE-8) and a resize
   * then a move within the coalesce window stay two entries (the gesture is part of the coalesce key).
   */
  const onBalloonChange = useCallback(
    (lineId: string, p: Partial<Balloon>, opts?: BalloonChangeOptions) => {
      const label = opts?.label || 'Move balloon';
      const gesture = opts?.gesture || 'move';
      if (opts?.lang) {
        const r = editionOps([{ op: 'balloon', pageId: sourcePage.id, lineId, patch: p }], opts.lang, doc);
        if (r.ops.length) void studio.patch(r.ops, { undo: true, label, coalesce: `edition_balloon:${gesture}:${opts.lang}:${sourcePage.id}:${lineId}` });
        return;
      }
      void studio.patch([{ op: 'balloon', pageId: sourcePage.id, lineId, patch: p }], { undo: true, label, coalesce: `balloon:${gesture}:${sourcePage.id}:${lineId}` });
    },
    [studio, sourcePage.id, doc]
  );
  /** A "don't translate" line reads in the original in every edition: a translation of it would never show. */
  const keepsSource = useCallback(
    (lineId: string) => !!lang && sourcePage.panels.some((p) => p.lines.some((l) => l.id === lineId && l.noTranslate === true)),
    [lang, sourcePage.panels]
  );
  const keepsSourceNotice = useCallback(
    () => setNotice(`This line stays in ${sourceName} in every language (it is marked “don’t translate”). Switch to ${sourceName} to change it.`),
    [sourceName]
  );
  const onEditionText = useCallback(
    (lineId: string, text: string) => {
      if (!lang) return;
      if (keepsSource(lineId)) {
        keepsSourceNotice();
        return;
      }
      const op = translationEditOp(doc, lang, sourcePage.id, lineId, text);
      if (op) void studio.patch([op], { undo: true, label: 'Edit translation' });
    },
    [studio, doc, lang, sourcePage.id, keepsSource, keepsSourceNotice]
  );
  /** Open the inline text editor on a balloon (in an edition, never on a line that stays in the original). */
  const startEditing = useCallback(
    (lineId: string | null) => {
      if (lineId && keepsSource(lineId)) {
        keepsSourceNotice();
        return;
      }
      setEditingLineId(lineId);
    },
    [keepsSource, keepsSourceNotice]
  );

  // ── Lettering: plans, selection, inspector ──────────────────────────────
  const canPro = studio.caps?.proEditor !== false;
  // Flag off: exactly today (studio.mode). Flag on: the shell's view (D7 on phones), switched through the shell.
  const viewMode: StudioMode = pro.on ? pro.view : canPro ? studio.mode ?? 'easy' : 'easy';
  const setViewMode = (m: StudioMode) => (pro.on ? pro.setView(m) : studio.setMode?.(m));
  // ── The Pro workspace (PE-SHELL): docked from 1024 px, a tool row on tablets, today's layout on phones ──
  const ws = proWorkspaceFor(layout, ff.width);
  const docked = pro.pro && ws.kind === 'docked';
  const toolRow = pro.pro && ws.kind === 'tool-row';
  const railed = docked || toolRow;
  // Tablets and phones show the floating or sheet inspector: warm its lazy Pro half once the flag is on (PE-INSPECT
  // wave note 12), so the first selection does not wait for the chunk.
  const touchInspector = layout.kind === 'phone' || layout.kind === 'phone-landscape' || layout.kind === 'tablet-portrait';
  // The Layers eye (PE-INSPECT wave note 3): what this view hides on the page, read from its store directly (never the
  // layers barrel). Only the editor's canvas skips it; readers and exports never see the set.
  const viewHiddenIds = useViewHidden(page.id);
  useEffect(() => {
    if (pro.on && touchInspector) void loadProExtras().catch(() => undefined);
  }, [pro.on, touchInspector]);
  const tool: ProTool = pro.pro ? pro.tool : 'select';
  const proRef = useRef(pro);
  proRef.current = pro;
  // The dock (in the lazily loaded workspace): state, not a ref, so the lettering panel's bounds follow it once it mounts.
  const [dockEl, setDockEl] = useState<HTMLElement | null>(null);
  /** Phones in Layout mode: the page tools were asked for (over the panel bar, or beside it on a landscape phone). */
  const [layoutTools, setLayoutTools] = useState(false);
  const [dockTab, setDockTab] = useState<DockTabId>('properties');
  const [leftTab, setLeftTab] = useState<'layers' | 'assets'>('layers');
  const [layersSheet, setLayersSheet] = useState(false);
  /** The 768 tablet's left drawer (Layers or Assets). */
  const [drawer, setDrawer] = useState<ProDrawerId | null>(null);
  // Phones: the Layers sheet (portrait: above the thumb bar, the stage making room; landscape: a 320 px side sheet).
  const phoneLayersOpen = pro.pro && !!pro.parts.layers && layersSheet && (layout.kind === 'phone' || layout.kind === 'phone-landscape');
  const { plans, placements, measure, H } = useLetterPlans(vDoc, page, aspect);
  // The balloon selection is mirrored to studio.selection (chat focus). An overlay or panel selection (the Layers part,
  // through selectLayers) lives there too, with no balloon: the mirror's "nothing selected" must not wipe it, except
  // when the editor closes. Declared before useLetteringSelection, so this cleanup runs before its closing clear.
  const studioSelRef = useRef(studio.selection);
  studioSelRef.current = studio.selection;
  const closingRef = useRef(false);
  useEffect(() => {
    closingRef.current = false;
    return () => {
      closingRef.current = true;
    };
  }, []);
  const mirrorSelection = useCallback(
    (sel: StudioSelection | null) => {
      if (sel === null && !closingRef.current && holdsOverlaysOn(studioSelRef.current, sourcePage.id)) return;
      studio.setSelection?.(sel);
    },
    [studio, sourcePage.id]
  );
  const validIds = useMemo(() => page.panels.flatMap((p) => p.lines.map((l) => l.id)), [page.panels]);
  const panelOf = useCallback((id: string) => page.panels.find((p) => p.lines.some((l) => l.id === id))?.n, [page.panels]);
  // "Show me" (the conflict card, agent-editor plan §3 A3) opens this page and sets studio.selection on its balloon. An
  // editor that opens then starts with that balloon selected instead of clearing it; one already open (desktop: the
  // chat beside the board) selects it when the request arrives. Our own mirror of the selection reads back the same ids
  // and changes nothing; ids not on this page are ignored.
  const shown = studio.selection;
  const requestedLineIds = shown && shown.pageId === page.id && shown.surface === 'page_editor' ? shown.lineIds : undefined;
  const selection = useLetteringSelection({ pageId: page.id, validIds, setStudioSelection: studio.setSelection ? mirrorSelection : undefined, panelOf, initial: requestedLineIds, studioSelection: studio.selection });
  /** Select overlays (the Layers part): no balloon first, then {pageId, lineIds: [], layerIds}; [] clears. */
  const selectLayers = (ids: readonly string[]) => {
    selection.clear();
    studio.setSelection?.(ids.length ? { pageId: sourcePage.id, lineIds: [], layerIds: [...new Set(ids)], surface: 'page_editor' } : null);
  };
  // fn-effects: the selected overlay whose handles show on the page (the first one this build draws), and its removal
  // (overlays are the same in every language, so it goes to the stored page even while an edition is shown).
  const handleLayerId =
    studio.selection?.pageId === sourcePage.id ? studio.selection.layerIds?.find((id) => knownLayersOf(sourcePage).some((l) => l.id === id)) : undefined;
  const removeOverlay = (id: string, name: string) => {
    void studio.patch([{ op: 'layer', pageId: sourcePage.id, id, patch: null }], { undo: true, label: `Remove ${name.toLowerCase()}` });
    selectLayers([]);
  };
  const requestedKey = requestedLineIds?.join('|') ?? '';
  const lastRequestedRef = useRef(requestedKey);
  useEffect(() => {
    if (requestedKey === lastRequestedRef.current) return;
    lastRequestedRef.current = requestedKey;
    const ids = requestedLineIds?.filter((id) => validIds.includes(id)) ?? [];
    if (ids.length && ids.join('|') !== selection.ids.join('|')) selection.set(ids);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedKey]);
  const selectedLine = selection.primary;
  const selectionKey = selection.ids.join('|');
  useEffect(() => setInspectorClosed(false), [selectionKey]);
  /**
   * The selection the person made in the Page tools' own script (a line row, a field in it, Add line): they are working
   * in the tools. A layered panel would hide them (a sheet takes the tools' place, the floating panel's room is the tools'
   * column on landscape phones and foldables: the field they tapped gone or covered, the keyboard down), so for this pick
   * the panel waits; a tap on the balloon on the page, or Lettering, opens it. Any other selection forgets the pick.
   */
  const [toolsPick, setToolsPick] = useState<string | null>(null);
  useEffect(() => setToolsPick((k) => (k === selectionKey ? k : null)), [selectionKey]);
  /** Docked in the aside: the script row picked, and where it sat, so the panel docking above it moves nothing on screen. */
  const asideHoldRef = useRef<{ key: string; el: Element; top: number } | null>(null);
  // The Hand tool pans and the Shapes tool places a shape: the balloons stay put under them.
  const letteringEditable = mode === 'move' && overlayLettering && !busy && artOk && !(pro.pro && (tool === 'hand' || tool === 'shapes'));
  const tidy = useMemo(() => (overlayLettering ? tidyOps(vDoc, page, aspect, measure) : []), [overlayLettering, vDoc, page, aspect, measure]);
  const outsideCount = plans.filter((p) => p.outOfSafeArea && !p.locked).length;
  // The drawn plans say which balloons are crowded (the editor's own placement may flag a line the drawn
  // page fits fine); a line with no plan (no text) keeps the placement's flag.
  const crowdedIds = useMemo(() => {
    const planned = new Set(plans.map((p) => p.lineId));
    return [...new Set([...plans.filter((p) => p.crowded).map((p) => p.lineId), ...[...placements.crowded].filter((id) => !planned.has(id))])];
  }, [plans, placements]);
  const overflowIds = plans.filter((p) => p.overflow).map((p) => p.lineId);
  // Dense page: the renderer lettered the software-placed balloons smaller so nothing overlaps.
  const dense = plans.filter((p) => typeof p.densityScale === 'number' && p.densityScale < 1);
  const densityPct = dense.length ? Math.round(Math.min(...dense.map((p) => p.densityScale as number)) * 100) : 100;
  // Letter fit (plan §10 A4): a panel with too much text for its picture, and a page whose check has no face data
  // (balloons may sit on heads): placement around the art (free) or by reading the page again (paid, quoted).
  const tooMuchText = densePanels(plans).length > 0;
  const placementFix = overlayLettering && artOk && !busy && plans.length > 0 && !hasFaceData(sourcePage);
  // Pro with the inspector part ready: docked, the Properties tab IS the inspector (nothing floats); on the 768 tablet
  // it is the bottom sheet (≤ 40 %). The lettering panel then never shows beside it.
  const partInspector = (docked || toolRow) && !!pro.parts.inspector;
  // Where the lettering panel goes (EditorLayout.inspector). The Pro dock's stand-in while its part loads floats inside
  // the dock column (never over the page).
  const inspectorAt = docked ? 'floating' : layout.inspector;
  // A balloon is selected and its panel is wanted (not put away, not waiting on a line picked in the tools under a layered
  // panel; docked in the aside it takes the styles' place above the script, over nothing).
  // The phone Layers sheet and the lettering sheet never stack: while Layers is open the lettering panel stays closed.
  const selectionHoldsPanel =
    letteringEditable && lettering && selection.ids.length > 0 && !inspectorClosed && !(toolsPick === selectionKey && inspectorAt !== 'aside') && !phoneLayersOpen;
  // The balloon menu and the inline text editor are the one surface while they are open: a LAYERED panel (a second sheet
  // on phones and tablets, which would also re-fit the page under them; the floating one) waits until they close
  // ("Style…" then shows it). The aside dock is in the page flow, under neither: it stays (selectionHoldsPanel), so the
  // comic-wide style tiles never come back under a balloon that is still selected, and a tablet's tools stay collapsed.
  const inspectorOpen = selectionHoldsPanel && !editingLineId && !menu;
  const compactInspectorOpen = inspectorOpen && inspectorAt === 'sheet';
  /** Tablets in portrait: the tools sheet collapses to its handle (never closes: no toolbar reopens it). */
  const toolsCollapsible = layout.kind === 'tablet-portrait' && layout.tools === 'sheet';
  const asideInspectorOpen = selectionHoldsPanel && !partInspector && inspectorAt === 'aside';
  /** The open lettering panel's root (focus moves: F6, a chip that opens it, back to the balloon on close). */
  const inspectorPanelRef = useRef<HTMLElement | null>(null);
  /** A chip or "Style…" asked for the panel: focus goes into it once it is open (the tick runs the move). */
  const focusInspectorRef = useRef(false);
  const [inspectTick, setInspectTick] = useState(0);
  /** The selected balloon's own control (the page's hit layer). */
  const balloonHitFor = (id: string | undefined): HTMLElement | undefined =>
    id ? Array.from(pageBoxRef.current?.querySelectorAll<HTMLElement>('[data-testid="balloon-hit"]') ?? []).find((el) => el.getAttribute('data-line-id') === id) : undefined;
  /** Select from outside the page (a chip): the inspector that opens for it takes the keyboard focus. */
  const selectAndInspect = (ids: string[]) => {
    focusInspectorRef.current = true;
    setInspectTick((n) => n + 1);
    setInspectorClosed(false);
    setToolsPick(null);
    selection.set(ids);
  };
  /**
   * A line picked in the Page tools' script (its row, a field in it, Add line): selected like any other, but the person
   * stays in the tools. A layered panel (sheet, floating) waits (toolsPick); docked in the aside, the row
   * they are in holds still on screen instead of the aside jumping up to the panel (asideHoldRef).
   */
  const selectFromTools = (id: string | null) => {
    if (id) {
      setToolsPick(id);
      // A new pick also takes back a panel put away for the last one (the [selectionKey] effect would, a render later):
      // the aside docks it in this same render, so the hold below lands on the render that moves the row.
      if (id !== selectionKey) setInspectorClosed(false);
      const tools = typeof document !== 'undefined' ? document.querySelector<HTMLElement>('[data-testid="page-tools"]') : null;
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      const row = tools ? Array.from(tools.querySelectorAll('[data-testid="line-row"]')).find((el) => el.getAttribute('data-line-id') === id) : undefined;
      // The row itself (a click on its background focuses nothing); a new line (Add line) has none yet: the button.
      const el = row ?? (tools && active && tools.contains(active) ? active : null);
      asideHoldRef.current = el ? { key: id, el, top: el.getBoundingClientRect().top } : null;
    }
    selection.select(id);
  };
  /** A balloon taken on the page itself (a tap, a click, keyboard focus): no longer a pick from the tools. */
  const takeOnPage = (target: EventTarget | null) => {
    if (toolsPick !== null && target instanceof Element && target.closest('[data-testid="balloon-hit"]')) setToolsPick(null);
  };
  /** The panel's own close (its button, Esc): the selection stays, and focus goes back to its balloon. */
  const closeInspector = () => {
    const id = selection.primary ?? selection.ids[0];
    setInspectorClosed(true);
    requestAnimationFrameSafe(() => balloonHitFor(id ?? undefined)?.focus({ preventScroll: true }));
  };

  const chooseAddKind = (kind: LineKind | null) => {
    if (kind && lang) {
      setNotice(`New lines start in the original (${sourceName}). Switch to ${sourceName} to add one, then translate it.`);
      return;
    }
    setAddKind(kind);
  };
  const onAddAt = (kind: LineKind, point: { x: number; y: number }) => {
    const { ops, id } = addLineAtOps(doc, sourcePage, kind, point, aspect);
    const withText = ops.map((op) => (op.op === 'line' && op.patch ? { ...op, patch: { ...op.patch, text: NEW_LINE_TEXT[kind] } } : op));
    apply(withText, { label: `Add ${LINE_KIND_LABEL[kind].toLowerCase()}` });
    setAddKind(null);
    setTrayOpen(false);
    if (pro.pro && isLetteringTool(pro.tool)) settleTool('select');
    selection.select(id);
    setEditingLineId(id);
  };

  // ── Pro: the tool drives today's mode and "add" state (one engine; the rail is another way in) ──
  /** The tool the editor last applied (a change from elsewhere, a key or the rail, is applied once). */
  const appliedTool = useRef<ProTool | null>(null);
  /** The editor finished with a tool (a balloon placed, Esc, a mark-up sent): back to Select, without re-applying. */
  const settleTool = (t: ProTool) => {
    appliedTool.current = t;
    proRef.current.setTool(t);
  };
  // Layout mode (LAY-3): no balloon is picked and nothing is being added while the frames are in hand.
  const enterLayout = () => {
    setMode('layout');
    setAddKind(null);
    setTrayOpen(false);
    selection.clear();
  };
  const leaveLayout = () => {
    setMode('move');
    setLayoutPreview(null);
    if (proRef.current.pro && railed) settleTool('select');
  };
  // "Move the panels" in the bar on the page: the layouts come into view, in the tools sheet on a phone.
  const layoutsRef = useRef<HTMLDivElement | null>(null);
  const showLayouts = () => {
    if (layout.tools === 'sheet') {
      onTools({ open: true, detent: 'half' });
      setLayoutTools(true);
    } else if (layout.tools === 'side') chooseSide(true);
    requestAnimationFrame(() => {
      const list = layoutsRef.current?.querySelector('[data-testid="layout-picker"]') ?? layoutsRef.current;
      list?.scrollIntoView?.({ block: 'start', behavior: ff.reducedMotion ? 'auto' : 'smooth' });
    });
  };
  const before = useRef({ area, handles: layoutView.on });
  // ── The editor's four modes: what a tap on the page does follows the mode, and the mode follows what is in hand ──
  // Layout puts the handles on the page where it has frames of its own; a page drawn as a whole (or one that stops
  // offering them: an undone Make panels editable, the flag off) stays in Layout with its tools and no handles.
  useLayoutEffect(() => {
    const picked = before.current.area === area && !before.current.handles && layoutView.on;
    before.current = { area, handles: layoutView.on };
    if (area === 'layout') {
      // The layout just picked in the tools gave the page its handles: the sheet it was picked in stays.
      if (picked && tools.open) setLayoutTools(true);
      if (layoutView.on && mode !== 'layout') changeMode('layout');
      else if (!layoutView.on && mode === 'layout') leaveLayout();
      else if (mode === 'markup') changeMode('move');
    } else if (mode === 'layout') leaveLayout();
    else if (mode === 'markup' && area !== 'pictures') changeMode('move');
    if (area !== 'words') {
      setAddKind(null);
      setTrayOpen(false);
      if (selection.ids.length) selection.clear();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area, layoutView.on]);
  // Point & say, Mark an area or the Frames tool, from a key, a button or the Pro rail.
  const shownMode = useRef(mode);
  useEffect(() => {
    if (shownMode.current === mode) return;
    shownMode.current = mode;
    if (mode === 'markup' && area !== 'pictures') onArea('pictures');
    else if (mode === 'layout' && area !== 'layout') onArea('layout');
    else if (mode === 'move' && area === 'layout' && layoutView.on) onArea('pictures'); // left by hand (Esc, Done)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);
  // A balloon picked (on the page, by the Director's "Show me") is Words; a line being added too; an overlay is Effects.
  const words = selectionKey || addKind || '';
  useEffect(() => {
    if (words) onArea('words');
  }, [words, onArea]);
  useEffect(() => {
    if (handleLayerId) onArea('effects');
  }, [handleLayerId, onArea]);
  // Pro's dock follows the mode: Pictures is its AI tab; the other modes stand under the exact numbers in Properties.
  useEffect(() => setDockTab(area === 'pictures' ? 'ai' : 'properties'), [area]);
  useEffect(() => {
    if (!pro.pro) {
      appliedTool.current = null;
      return;
    }
    if (appliedTool.current === pro.tool) return;
    const opening = appliedTool.current === null;
    appliedTool.current = pro.tool;
    const t = pro.tool;
    // Pro opens on the mode the editor is in: its resting Select tool never takes the handles off the page.
    if (opening && t === 'select' && mode !== 'move') return;
    if (t === 'markup') {
      if (!artOk || busy) return;
      setMarkKind(nextMarkKind.current ?? 'area');
      nextMarkKind.current = null;
      setMode('markup');
      setAddKind(null);
      setTrayOpen(false);
      return;
    }
    if (t === 'frames') {
      // Frames (F): Layout mode, where the page offers it (the rail only lists it there).
      if (layoutView.on) enterLayout();
      return;
    }
    setMode('move');
    if (isLetteringTool(t)) {
      if (lang || !overlayLettering) {
        chooseAddKind(TOOL_LINE_KIND[t]);
        settleTool('select');
        return;
      }
      setAddKind(TOOL_LINE_KIND[t]);
      return;
    }
    setAddKind(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pro.pro, pro.tool]);

  // ⌘A (Pro): every balloon on the page, from anywhere in the editor but a field (a focused balloon handles it itself).
  useEffect(() => {
    if (!pro.pro || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isEditableTarget(e.target) || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || (e.key !== 'a' && e.key !== 'A')) return;
      if (!letteringEditable) return;
      e.preventDefault();
      selection.set(plans.map((p) => p.lineId).filter((id) => validIds.includes(id)).sort((a, b) => validIds.indexOf(a) - validIds.indexOf(b)));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [pro.pro, letteringEditable, plans, validIds, selection]);

  // Presence (A4): the balloons on this page the director is editing right now.
  const presence = studio.presence;
  const presenceKey = presence ? presence.lineIds.join('|') : '';
  const presenceIds = useMemo(() => {
    if (!presence || (presence.pageId && presence.pageId !== sourcePage.id)) return undefined;
    const ids = presence.lineIds.filter((id) => validIds.includes(id));
    return ids.length ? new Set(ids) : undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presenceKey, presence?.pageId, sourcePage.id, validIds]);
  // The rotate / height handles come with the lazily loaded transform kit (no B9 engine on the Easy path).
  const balloonKit = useBalloonTransformKit(pro.pro);
  // Cmd+D in the balloon layer copies by Duplicate's rule (no Pro field while they are not writable, C-9).
  const balloonExtras: BalloonEditorExtras = useMemo(() => {
    const duplicate = duplicateCopyOptions();
    return pro.pro || presenceIds
      ? { transform: pro.pro && !!balloonKit, kit: balloonKit ?? undefined, keyboard: pro.pro, presenceLineIds: presenceIds, duplicate }
      : { ...NO_BALLOON_EXTRAS, duplicate };
  }, [pro.pro, presenceIds, balloonKit]);

  // Inspector anchor: the selection's outline bounds on screen (recomputed on resize/scroll/zoom).
  const [anchor, setAnchor] = useState<Rect | null>(null);
  const [viewportTick, setViewportTick] = useState(0);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const bump = () => setViewportTick((t) => t + 1);
    window.addEventListener('resize', bump);
    window.addEventListener('scroll', bump, true);
    return () => {
      window.removeEventListener('resize', bump);
      window.removeEventListener('scroll', bump, true);
    };
  }, []);
  /** The selection's outline bounds in viewport px (through the zoom transform), or null. */
  const selectionRect = (): Rect | null => {
    const el = pageBoxRef.current;
    const sel = plans.filter((p) => selection.ids.includes(p.lineId));
    if (!el || !sel.length) return null;
    const r = el.getBoundingClientRect();
    const outlines = sel.map((p) => outlineFractions(p, H));
    return {
      left: r.left + Math.min(...outlines.map((b) => b.x)) * r.width,
      top: r.top + Math.min(...outlines.map((b) => b.y)) * r.height,
      right: r.left + Math.max(...outlines.map((b) => b.x + b.w)) * r.width,
      bottom: r.top + Math.max(...outlines.map((b) => b.y + b.h)) * r.height
    };
  };
  /** The floating panel's no-go area: the page as it shows in the stage (zoomed in, the stage itself), viewport px. */
  const [pageRect, setPageRect] = useState<Rect | null>(null);
  useLayoutEffect(() => {
    const next = selectionRect();
    const same = (a: Rect | null, b: Rect) => !!a && Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.right - b.right) < 0.5 && Math.abs(a.bottom - b.bottom) < 0.5;
    if (!next) {
      setAnchor(null);
      setPageRect(null);
      return;
    }
    setAnchor((cur) => (same(cur, next) ? cur : next));
    if (inspectorAt !== 'floating') return;
    const pr = pageBoxRef.current?.getBoundingClientRect();
    const ar = canvasAreaRef.current?.getBoundingClientRect();
    if (!pr) return;
    const shown: Rect = ar && ar.width > 0
      ? { left: Math.max(pr.left, ar.left), top: Math.max(pr.top, ar.top), right: Math.min(pr.right, ar.right), bottom: Math.min(pr.bottom, ar.bottom) }
      : { left: pr.left, top: pr.top, right: pr.right, bottom: pr.bottom };
    setPageRect((cur) => (same(cur, shown) ? cur : shown));
  }, [plans, selectionKey, H, viewportTick, pageWidth, stage.width, stage.height, zoom, coverInset, slide, inspectorAt]); // eslint-disable-line react-hooks/exhaustive-deps

  // The floating inspector stays inside the editor's layout (which clips its overflow): on dual-screen
  // layouts on the tools segment (the far side of the hinge from the page) — never across the fold — and
  // in every other layout inside the layout root (phone landscape: below the header, not under it).
  const foldSplit = layout.kind === 'fold-book' || layout.kind === 'fold-tabletop' ? layout.split : undefined;
  useLayoutEffect(() => {
    // Pro, docked: the lettering panel (until the inspector part docks itself) stays in the dock column, never over the page.
    const root = foldSplit ? foldGridRef.current : docked ? dockEl : layoutRootRef.current;
    if (!root || !inspectorOpen || inspectorAt !== 'floating') {
      setInspectorBounds((cur) => (cur === null ? cur : null));
      return;
    }
    const r = root.getBoundingClientRect();
    const offset = foldSplit ? foldSplit.first + foldSplit.gap : 0;
    // A landscape phone's toolbar rail (Move / Mark up, Undo, Lettering, Tools) sits inside its layout root: the panel's
    // room starts at the stage column beside it, so it never covers the rail (the side sheet's column stays its room).
    const stageCol = !foldSplit && !docked && layout.toolbar === 'rail' ? Array.from(root.children).find((el) => el.getAttribute('data-testid') === 'editor-stage') : undefined;
    const stageLeft = stageCol?.getBoundingClientRect().left;
    const left = stageLeft !== undefined && stageLeft > r.left && stageLeft < r.right ? stageLeft : r.left;
    const next: Rect = !foldSplit
      ? { left, top: r.top, right: r.right, bottom: r.bottom }
      : foldSplit.axis === 'rows'
        ? { left: r.left, top: r.top + offset, right: r.right, bottom: r.bottom }
        : { left: r.left + offset, top: r.top, right: r.right, bottom: r.bottom };
    setInspectorBounds((cur) => (cur && cur.left === next.left && cur.top === next.top && cur.right === next.right && cur.bottom === next.bottom ? cur : next));
  }, [layout.kind, layout.toolbar, foldSplit?.axis, foldSplit?.first, foldSplit?.gap, inspectorOpen, inspectorAt, viewportTick, docked, dockEl]); // eslint-disable-line react-hooks/exhaustive-deps

  // Landscape phones: the floating panel's room is the side sheet's column. With the side collapsed to its tab and less
  // than MIN_BESIDE_W free on either side of the page (zoomed in, or a wide page), the side opens for the selection and
  // the panel sits over it, never over the page; it collapses back when the panel closes (the person's choice stands).
  // Latched while the panel is up: once the side is open the room is there, and the page must not swing back and forth.
  const [sideForInspector, setSideForInspector] = useState(false);
  const floatingInspectorOpen = inspectorOpen && !partInspector && inspectorAt === 'floating';
  // Shaping the page on a landscape phone has its own tools beside the page: the page tools wait at their tab until they
  // are asked for, so the page gets their room (as `layoutDocks` keeps the sheet away in portrait).
  const layoutRails = layout.kind === 'phone-landscape' && layout.tools === 'side' && mode === 'layout' && layoutView.on;
  const sideChosen = tools.side && (!layoutRails || layoutTools);
  const chooseSide = (side: boolean) => {
    if (layoutRails) setLayoutTools(side);
    // Folding them here is for shaping only: the other modes keep their tools open.
    if (side || !layoutRails) onTools({ side });
  };
  const sideCanMakeRoom = layout.kind === 'phone-landscape' && layout.tools === 'side' && !sideChosen;
  useLayoutEffect(() => {
    if (!sideCanMakeRoom || !floatingInspectorOpen) {
      setSideForInspector((cur) => (cur ? false : cur));
      return;
    }
    if (sideForInspector || !pageRect || !inspectorBounds) return;
    if (!roomBesidePage(pageRect, inspectorBounds)) setSideForInspector(true);
  }, [sideCanMakeRoom, floatingInspectorOpen, pageRect, inspectorBounds, sideForInspector]);
  /** The side sheet shows: the person's choice, or opened for the floating panel (above). */
  const sideOpen = sideChosen || sideForInspector;

  // Phones: the lettering inspector is a bottom sheet over the stage's foot. Shrink the stage by what it
  // covers, so the whole page — and the selected balloon — stays above it. The sheet itself is capped so
  // the page keeps MIN_STAGE_PX: a page squeezed to 100 px has no tappable balloons left (its own content
  // scrolls instead).
  useLayoutEffect(() => {
    if (!compactInspectorOpen) {
      setCoverInset(0);
      setSlide(0);
      setInspectorMaxH(undefined);
      return;
    }
    const host = inspectorHostRef.current;
    const stageBox = stageBoxRef.current;
    const sheet = host?.querySelector<HTMLElement>('[data-testid="lettering-inspector"]');
    if (!sheet || !stageBox) return;
    const measureCover = () => {
      const stageRect = stageBox.getBoundingClientRect();
      const sheetRect = sheet.getBoundingClientRect();
      const sheetTop = sheetRect.top;
      // A tablet's sheet stands on the tools handle (44 px + the home-indicator inset): its room ends at the handle's
      // top, measured where the sheet's foot really is; the page's share is of the whole screen.
      setInspectorMaxH(inspectorSheetMaxHeight(stageRect.top, window.innerHeight, MIN_STAGE_PX, sheetRect.bottom > 0 ? sheetRect.bottom : window.innerHeight - (toolsCollapsible ? TOOLS_HANDLE_PX : 0)));
      setCoverInset(coveredByBottomSheet(stageRect.bottom - restingInsetRef.current.px, sheetTop));
      // Measured where the page would be without the slide (the selection rect includes the current one).
      const sel = selectionRect();
      if (!sel) return;
      const top0 = sel.top + slideRef.current;
      const bottom0 = sel.bottom + slideRef.current;
      setSlide(selectionSlide({ top: top0, bottom: bottom0 }, stageRect.top, sheetTop));
    };
    measureCover();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measureCover);
    ro.observe(sheet);
    ro.observe(stageBox);
    return () => ro.disconnect();
  }, [compactInspectorOpen, selectionKey, viewportTick]);

  // Zoomed in, and a NEW selection (picked from the script, say) or a sheet that just opened leaves the
  // selected balloon off screen: ease back to fit, where the whole page — and the balloon — is visible.
  // Pinching or panning never triggers this (only a selection or sheet change does).
  useLayoutEffect(() => {
    if (zoom <= 1.01) return;
    const sel = selectionRect();
    const area = canvasAreaRef.current?.getBoundingClientRect();
    if (sel && area && area.width > 0 && selectionOutOfView(sel, area)) setZoomReset((n) => n + 1);
  }, [selectionKey, coverInset]); // eslint-disable-line react-hooks/exhaustive-deps

  // Esc steps back: cancel "add", close the menu or tray, then deselect, before the dialog's Esc closes the editor.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || editingLineId || menu) return;
      // The sketch pad takes its own Esc; so does a pin's card when the focus is in it. Elsewhere, Esc closes the card
      // first (its words kept), before it leaves Point & say or closes the editor.
      if (sketchFor) return;
      if (pinOpen) {
        if ((e.target as Element | null)?.closest?.('[data-testid="pin-composer"]')) return;
        e.preventDefault();
        e.stopPropagation();
        openPin(null);
        return;
      }
      if (mode === 'markup' && markKind === 'pin' && !isEditableTarget(e.target)) {
        e.preventDefault();
        e.stopPropagation();
        changeMode('move');
        return;
      }
      if (addKind) {
        e.preventDefault();
        e.stopPropagation();
        setAddKind(null);
        if (proRef.current.pro && isLetteringTool(proRef.current.tool)) settleTool('select');
      } else if (trayOpen && !isEditableTarget(e.target)) {
        e.preventDefault();
        e.stopPropagation();
        setTrayOpen(false);
      } else if (selection.ids.length && !isEditableTarget(e.target) && !inspectorPanelRef.current?.contains(e.target as Node | null)) {
        // (Esc inside the lettering panel is the panel's own: it closes, the selection stays, focus goes back.)
        e.preventDefault();
        e.stopPropagation();
        selection.clear();
      } else if (
        holdsOverlaysOn(studioSelRef.current, sourcePage.id) &&
        !isEditableTarget(e.target) &&
        !inspectorPanelRef.current?.contains(e.target as Node | null) &&
        !fromOtherDialog(e.target, canvasAreaRef.current)
      ) {
        // An overlay or panel picked (the Effects drawer, Layers, the handles): Esc lets go of it first. A sheet or
        // popover over the editor (the Effects drawer, Layers) takes its own Esc first.
        e.preventDefault();
        e.stopPropagation();
        selection.clear();
        studio.setSelection?.(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [addKind, editingLineId, selection, trayOpen, menu, mode, markKind, pinOpen, sketchFor, sourcePage.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // F6 moves between the selected balloon (or anywhere in the editor) and the open lettering panel, both ways.
  useEffect(() => {
    if (!inspectorOpen || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'F6' || e.altKey || e.metaKey || e.ctrlKey || e.defaultPrevented) return;
      const panel = inspectorPanelRef.current;
      if (!panel || !panel.isConnected) return;
      if (panel.contains(e.target as Node | null)) {
        const hit = balloonHitFor(selection.primary ?? undefined);
        if (!hit) return;
        e.preventDefault();
        hit.focus({ preventScroll: true });
        return;
      }
      e.preventDefault();
      panel.focus({ preventScroll: true });
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [inspectorOpen, selection.primary]); // eslint-disable-line react-hooks/exhaustive-deps

  // A chip (crowded, dense, overflow, too much text) or the menu's "Style…" opened the panel: focus goes into it.
  useEffect(() => {
    if (!focusInspectorRef.current) return;
    focusInspectorRef.current = false;
    // (A selection that opened no panel — a menu up, the text editor open — moves nothing.)
    if (inspectorOpen) inspectorPanelRef.current?.focus({ preventScroll: true });
  }, [inspectTick]); // eslint-disable-line react-hooks/exhaustive-deps

  // Docked in the aside: the panel leads it, so a selection made on the page while the tools were scrolled down brings it
  // into view (only the aside's own scroller moves). A line picked in the aside's own script is the exception: the person
  // is there, typing, so the row they picked holds still on screen while the panel takes the styles' place above it.
  useLayoutEffect(() => {
    const hold = asideHoldRef.current;
    asideHoldRef.current = null;
    const panel = inspectorPanelRef.current;
    if (!asideInspectorOpen || !panel) return;
    const scroller = panel.closest<HTMLElement>('[data-testid="page-tools"]');
    if (!scroller) return;
    if (hold && hold.key === selectionKey) {
      if (hold.el.isConnected && scroller.contains(hold.el)) {
        const moved = hold.el.getBoundingClientRect().top - hold.top;
        if (Math.abs(moved) >= 1) scroller.scrollTop = Math.max(0, scroller.scrollTop + moved);
      }
      return;
    }
    const off = panel.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    if (off < 0 || off > scroller.clientHeight - 48) scroller.scrollTop = Math.max(0, scroller.scrollTop + off - 16);
  }, [asideInspectorOpen, selectionKey]);

  // The top bar shows the stage's zoom (Pro).
  useEffect(() => {
    onZoom?.(zoom / (actualScale ?? 1));
  }, [zoom, actualScale, onZoom]);

  // A transient notice clears itself (no network; a local timer only).
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  const panelIdOf = (n: number | undefined) => (n ? sourcePage.panels.find((p) => p.n === n)?.id : undefined);
  const markRegion = (box: Box) => {
    setRegion(box);
    setPanelId(panelIdOf(panelForRegion(box, boxes)));
  };
  const pickPanel = (id: string | undefined) => {
    setRegion(null);
    setPanelId(id);
  };
  const clearRegion = () => pickPanel(undefined);
  // Removed or joined away, here or by the Director: nothing is picked any more. Words already typed for it would now
  // change the whole page, so that is said first.
  const pickGone = !!panelId && !pickedPanel;
  useEffect(() => {
    if (!pickGone) return;
    setPanelId(undefined);
    if (!region && instruction.trim()) setNotice(`The panel you picked is no longer on this page. ${editIntent === 'describe' ? 'Your edit is now for the whole page.' : 'Pick another one.'}`);
  }, [pickGone]); // eslint-disable-line react-hooks/exhaustive-deps
  // In Layout a tap on the page picks the panel under it. A balloon or a handle there keeps its own tap.
  const pickOnPage = (e: React.MouseEvent<HTMLDivElement>) => {
    if (area !== 'layout' || layoutOn || !canLayout || (e.target as HTMLElement).closest('button, input, textarea, [role="button"], [data-line-id]')) return;
    const at = e.currentTarget.getBoundingClientRect();
    if (!at.width || !at.height) return;
    const n = panelAtPoint({ x: (e.clientX - at.left) / at.width, y: (e.clientY - at.top) / at.height }, boxes);
    if (n) pickPanel(n === panelN ? undefined : panelIdOf(n));
  };
  const selectedPanelBounds = panelN && !region ? panelEditBounds(sourcePage, panelN) : undefined;
  // Where that panel shows (its frame on a page shown in its frames): the dashed boundary sits there.
  // Layout changes the page's plan, not its pixels: there the outline needs no checked edges.
  const layoutPick = area === 'layout' && canLayout && pickedPanel ? boxes[sourcePage.panels.indexOf(pickedPanel)] : undefined;
  const selectedPanelShown = layoutPick ?? (panelN && selectedPanelBounds?.ok ? panelShownBox(sourcePage, panelN, selectedPanelBounds.box) : undefined);
  // The chosen panel ("Where"), for its quick fixes on a drawn, servable page whose edges for it are checked (they say
  // themselves while it draws). Unchecked edges: the scope line above already says why, once.
  const fixPanel = !region && artOk && selectedPanelBounds?.ok === true ? pickedPanel : undefined;
  const changeMode = (m: Mode, kind: 'pin' | 'area' = 'pin') => {
    if (m === 'layout') {
      enterLayout();
      if (pro.pro && railed) settleTool('frames');
      return;
    }
    setMode(m);
    setAddKind(null);
    if (m === 'markup') {
      setTrayOpen(false);
      setMarkKind(kind);
      nextMarkKind.current = kind;
    }
    if (m !== 'markup') {
      openPin(null);
      setPinSel(null);
    }
    if (pro.pro && railed) settleTool(m === 'markup' ? 'markup' : 'select');
  };
  /** Mark an area (a box or a circle) for Edit with AI: the 'markup' mode's area marker. */
  const markArea = () => changeMode('markup', 'area');

  // ── Point and say (VIS-3; docs/features/direct.md § Point and say) ──
  const pinsHere = pinsOf(sourcePage);
  /** Pins left on an earlier drawing of this page (a fresh drawing or another version since): they wait to be kept or moved. */
  const pinsEarlier = pinsHere.filter((p) => !pinOnDrawing(sourcePage, p)).length;
  /** The comic as it is now, for a pin card that goes without closing itself (its unsent words are kept). */
  const docNow = useRef(doc);
  docNow.current = doc;
  const liveDoc = useCallback(() => docNow.current, []);
  const pinTarget = pinOpen ? pinsHere.find((p) => p.id === pinOpen) : undefined;
  const sketchPin = sketchFor ? pinsHere.find((p) => p.id === sketchFor) : undefined;
  const pinsActive = mode === 'markup' && markKind === 'pin' && artOk && !busy;
  const pinKid = kidsControlsOf(doc, studio.caps ?? undefined);
  /** The balloon drawn at a point of the page (page fractions; the one on top), while the lettering shows on the art. */
  const balloonAt = (x: number, y: number): string | null => {
    if (!overlayLettering || !lettering) return null;
    const hit = [...plans]
      .sort((a, b) => b.z - a.z)
      .find((p) => {
        const o = outlineFractions(p, H);
        return x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h;
      });
    return hit?.lineId ?? null;
  };
  /**
   * A pin dropped on a balloon opens that balloon instead (no pin): its words, size, place and style are changed there,
   * for free, never through a paid redraw of the art under it.
   */
  const openBalloonAt = (x: number, y: number): boolean => {
    const lineId = balloonAt(x, y);
    if (!lineId) return false;
    // Back on the lettering (and, in Pro, its Select tool), with that balloon picked and its editor open.
    changeMode('move');
    selectAndInspect([lineId]);
    setNotice(null);
    announce('That’s a balloon: its editor is open. Its words, size and place change for free.');
    return true;
  };
  /** A pin dropped by a tap, a drag, a hold, right-click or "Pin a spot": saved at once (Undo takes it back). */
  const dropPin = (x: number, y: number, r?: number, opts: { open?: boolean; balloons?: boolean } = {}) => {
    if (opts.balloons !== false && openBalloonAt(x, y)) return null;
    const pin = newPin(doc, sourcePage, x, y, r !== undefined ? { r } : {});
    const added = addPinOps(sourcePage, pin);
    if (!added.ok) {
      setNotice(added.reason === PIN_FULL ? PIN_FULL : added.reason);
      announce(added.reason);
      return null;
    }
    void studio.patch(added.ops, { undo: true, label: added.label });
    setPinSel(pin.id);
    if (opts.open !== false) openPin(pin.id);
    else openPin(null);
    announce(`${added.label} dropped.`);
    return pin.id;
  };
  const changePin = (id: string, patch: { x?: number; y?: number; r?: number }) => {
    const was = pinsHere.find((p) => p.id === id);
    // Moved into another panel (or a gutter): the pin names the panel it is over now.
    const at = was && (patch.x !== undefined || patch.y !== undefined) ? panelIdAt(doc, sourcePage, patch.x ?? was.x, patch.y ?? was.y) : was?.panelId;
    const moved = updatePinOps(sourcePage, id, { ...patch, panelId: at }, 'Move pin');
    if (moved.ok) void studio.patch(moved.ops, { undo: true, label: moved.label, coalesce: `pin-move-${id}` });
  };
  const removePin = (id: string) => {
    const gone = removePinOps(sourcePage, [id]);
    if (!gone.ok) return;
    void studio.patch(gone.ops, { undo: true, label: gone.label });
    if (pinOpen === id) setPinOpen(null);
    if (pinSel === id) setPinSel(null);
    announce('Pin removed.');
  };
  /** "Pin a spot": one in the middle of the page, focused, so the arrow keys move it (no gesture at all). */
  const pinASpot = () => {
    if (!artOk || busy) return;
    if (mode !== 'markup' || markKind !== 'pin') changeMode('markup', 'pin');
    const id = dropPin(0.5, 0.5, undefined, { open: false, balloons: false });
    if (id) requestAnimationFrameSafe(() => document.querySelector<HTMLElement>(`[data-pin="${id}"]`)?.focus({ preventScroll: true }));
  };
  // A pin that went (its redraw landed, an Undo) closes its words and its pad.
  useEffect(() => {
    if (pinOpen && !pinsHere.some((p) => p.id === pinOpen)) setPinOpen(null);
    if (sketchFor && !pinsHere.some((p) => p.id === sketchFor)) setSketchFor(null);
    if (pinSel && !pinsHere.some((p) => p.id === pinSel)) setPinSel(null);
  }, [pinsHere, pinOpen, sketchFor, pinSel]);
  // P (desktop): Point & say on and off. Never in a field, with a modifier, or while a balloon is being typed into.
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || (e.key !== 'p' && e.key !== 'P')) return;
      if (isEditableTarget(e.target) || editingLineId || !artOk || busy) return;
      e.preventDefault();
      changeMode(mode === 'markup' && markKind === 'pin' ? 'move' : 'markup', 'pin');
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const canEdit = artOk && !busy && selectedPanelBounds?.ok !== false && instruction.trim().length > 0 && (editIntent === 'describe' || !!region || !!panelN);
  const submitEdit = () => {
    if (!canEdit) return;
    const editInstruction = editIntent === 'describe'
      ? instruction
      : `${{ add: 'Add an object', replace: 'Replace or change an object', remove: 'Remove an object' }[editIntent]} within the selected area. ${instruction.trim()} Preserve the surrounding art and other objects.`;
    const action = editActionFor(sourcePage.id, editInstruction, editPrice, region, panelN, markShape === 'circle' ? 'ellipse' : undefined);
    fire('edit', () => studio.act(action));
    setInstruction('');
    setEditIntent('describe');
    clearRegion();
    setMode('move');
    if (pro.pro && tool === 'markup') settleTool('select');
  };
  /** Pro, the Shapes tool placed a rectangle (proShapes: B9 resolveDrop). Overlays belong to every language: never an edition edit. */
  const placeShape = (ops: DocOp[], label: string) => {
    void studio.patch(ops, { undo: true, label });
    settleTool('select');
  };
  const pickVersions = () => {
    onArea('pictures');
    if (docked) setDockTab('ai');
    if (layout.tools === 'sheet') onTools({ open: true, detent: 'full' });
    if (layout.tools === 'side') onTools({ side: true });
    requestAnimationFrameSafe(() => {
      versionsRef.current?.scrollIntoView?.({ block: 'start', behavior: ff.reducedMotion ? 'auto' : 'smooth' });
      versionsRef.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus({ preventScroll: true });
    });
  };
  const closeEditorTo = (tab: 'story' | 'languages') => {
    studio.setTab(tab);
    studio.openPage(null);
  };

  // ── Balloon menu (long-press / right-click / Menu key) ──
  const menuItems = (lineId: string): ContextMenuItem[] => {
    const locked = !!plans.find((p) => p.lineId === lineId)?.locked;
    const inOriginal = lang ? `In ${sourceName}` : undefined;
    return [
      {
        id: 'edit',
        label: lang ? 'Edit translation' : 'Edit text',
        icon: <PencilLine className="h-4 w-4" />,
        disabled: keepsSource(lineId),
        hint: keepsSource(lineId) ? `Stays in ${sourceName}` : undefined,
        onSelect: () => {
          selection.select(lineId);
          startEditing(lineId);
        }
      },
      {
        id: 'style',
        label: 'Style…',
        icon: <Palette className="h-4 w-4" />,
        hint: 'Free',
        onSelect: () => selectAndInspect([lineId])
      },
      { id: 'duplicate', label: 'Duplicate', icon: <Copy className="h-4 w-4" />, disabled: !!lang, hint: inOriginal, onSelect: () => apply(duplicateLineOps(sourcePage, lineId, placements.balloons, undefined, duplicateCopyOptions()), { label: 'Duplicate balloon' }) },
      { id: 'front', label: 'Bring to front', icon: <Layers className="h-4 w-4" />, onSelect: () => apply(zOrderOps(page, [lineId], 'front', plans, placements.balloons), { label: 'Bring to front' }) },
      { id: 'back', label: 'Send to back', icon: <Layers className="h-4 w-4 rotate-180" />, onSelect: () => apply(zOrderOps(page, [lineId], 'back', plans, placements.balloons), { label: 'Send to back' }) },
      {
        id: 'lock',
        label: locked ? 'Unlock' : 'Lock',
        icon: locked ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />,
        // Locking a dense page's balloon keeps the size it is drawn at (one patch with the lock).
        onSelect: () =>
          apply(locked ? lockOps(page, [lineId], false, placements.balloons) : pinKeepingSizeOps(lockOps(page, [lineId], true, placements.balloons), page, plans, [lineId], lang), {
            label: locked ? 'Unlock balloon' : 'Lock balloon'
          })
      },
      {
        id: 'reset',
        label: lang ? `Reset position (follow ${sourceName})` : 'Reset position (auto)',
        icon: <RotateCcw className="h-4 w-4" />,
        hint: 'Free',
        disabled: locked,
        onSelect: () =>
          lang
            ? void studio.patch([{ op: 'edition_balloon', lang, lineId, patch: null }], { undo: true, label: 'Reset balloon position' })
            : apply(resetPositionOps(doc, sourcePage, [lineId], aspect, measure), { label: 'Reset balloon position' })
      },
      {
        id: 'delete',
        label: 'Delete',
        icon: <Trash2 className="h-4 w-4" />,
        danger: true,
        disabled: !!lang,
        hint: inOriginal,
        onSelect: () => {
          apply(deleteLinesOps(sourcePage, [lineId]), { label: 'Delete balloon' });
          selection.clear();
        }
      }
    ];
  };

  const qc = sourcePage.render.qc;
  const issues = qc?.issues?.filter(Boolean) || [];
  const safety = drawn
    ? {
        rating,
        onRedrawSafer: () => fire('safer', () => studio.act({ type: 'render_pages', pageIds: [sourcePage.id], force: true, safe: true, quotedUsd: renderPrice })),
        // A safe redraw is this page's forced render: the same quote as Redraw, in this user's terms
        // (governed users read a share of their usage, never dollars).
        redrawPrice: cost(renderPrice),
        onCheckAgain: () => fire('recheck', () => studio.act({ type: 'safety_recheck', target })),
        onChangeRating: () => closeEditorTo('story')
      }
    : undefined;

  // ── Stage geometry ──
  const sheetHeights = toolsSheetHeights(body.height);
  // Pro sheets at the stage's foot that the stage makes room for (they never cover the page): the phone Layers sheet
  // (portrait; above the thumb bar, the page re-fitted above it) and the 768 tablet's inspector sheet (≤ 40 %).
  const tabletInspectorOpen = toolRow && !!pro.parts.inspector && inspectorOpen;
  // Tablets in portrait: while a balloon's inspector (the lettering sheet, or Pro's) is wanted, the tools collapse to their
  // handle, so the editor is never three layers deep; they come back as they were once it closes. The balloon menu and the
  // inline text editor hide the sheet for a moment but leave the tools down (no sheet springing up behind them).
  const selectionCollapsesTools = toolsCollapsible && selectionHoldsPanel && (inspectorAt === 'sheet' || (toolRow && !!pro.parts.inspector));
  // Phones may close the sheet (the toolbar reopens it) and it steps aside for the lettering sheet; tablets collapse
  // theirs to the handle instead (they have no toolbar to reopen it).
  // Layout mode's panel bar takes the foot of a phone, so the tools sheet waits there until it is asked for: the page
  // is never squeezed between two sets of tools.
  const layoutOn = mode === 'layout' && layoutView.on;
  const layoutDocks = phone && layout.tools === 'sheet' && layoutOn;
  const sheetOpen = layout.tools === 'sheet' && tools.open && (!layoutDocks || layoutTools) && !(toolsCollapsible ? selectionCollapsesTools : compactInspectorOpen);
  const handleShown = toolsCollapsible && !sheetOpen;
  const sheetInset: StageInset = { px: sheetOpen ? sheetHeights[tools.detent] : handleShown ? TOOLS_HANDLE_PX : 0, handle: handleShown };
  // Phones and tablets in portrait: the lettering sheet OVERLAYS the stage. The page holds still under the finger that
  // selected a balloon (no re-fit, no re-centre — the finger's next move is a drag of that balloon); it only slides
  // up (`slide`) when the selection would sit under the sheet. The stage keeps the inset it had before, also while a
  // tablet's tools stay collapsed for the selection under the menu or the text editor (the page never re-fits under them).
  const restingInsetRef = useRef<StageInset>({ px: 0, handle: false });
  const holdStage = compactInspectorOpen || selectionCollapsesTools;
  if (!holdStage) restingInsetRef.current = sheetInset;
  const stageInset = holdStage ? restingInsetRef.current : sheetInset;
  const phoneLayersH = phoneLayersOpen && layout.kind === 'phone' ? proBottomSheetHeight(body.height, PHONE_LAYERS_SHARE) : 0;
  const tabletInspectorH = tabletInspectorOpen ? proBottomSheetHeight(body.height, TABLET_INSPECTOR_SHARE) : 0;
  const canvasBottomPx = Math.max(stageInset.px, phoneLayersH, tabletInspectorH);
  // The collapsed handle stands on the home-indicator inset: the stage ends at its top.
  const canvasFoot: number | string = stageInset.handle && canvasBottomPx === stageInset.px ? TOOLS_HANDLE_CSS : canvasBottomPx;
  // Layout mode (LAY-3): its panel bar docks above the foot on phones (the page re-fits above it; the dock takes at most
  // 40 % of the stage and scrolls inside, so the page keeps the rest), takes a 300 px right rail on a landscape phone wide
  // enough to keep ≥ 60 % for the page, and floats beside the panel elsewhere.
  /** fn-effects: the selected overlay's handles show on the page (not while marking up, in Layout mode or placing a shape). */
  const overlayHandlesOn = !!handleLayerId && mode !== 'markup' && !layoutOn && !(pro.pro && tool === 'shapes');
  const layoutPresentation = presentationFor({ phone: layout.kind === 'phone' || layout.kind === 'phone-landscape', landscape: layout.kind === 'phone-landscape', width: body.width || undefined });
  const layoutDockH = !layoutOn ? 0 : layoutPresentation === 'dock' ? Math.round(layoutDock.height) : layoutPresentation === 'popover' ? layoutPopDockH : 0;
  const canvasBottom: number | string = !layoutDockH ? canvasFoot : typeof canvasFoot === 'number' ? canvasFoot + layoutDockH : `calc(${canvasFoot} + ${layoutDockH}px)`;
  // The image variant follows the page's size with NO sheet over the stage: opening the lettering
  // inspector or moving the tools sheet between detents never swaps in (and downloads) a smaller file.
  const restingPageWidth = fitPageToStage({ w: restingStage.width, h: restingStage.height }, aspect, 0);
  const imgWidth = editorImageWidth(ff, zoom, restingPageWidth, devicePixelRatioNow());
  const imageUrl = imgWidth ? studio.urlFor(sourcePage.render.asset, { width: imgWidth }) : studio.urlFor(sourcePage.render.asset);
  const trayAvailable = letteringEditable && phone;
  const attention = outsideCount + overflowIds.length + crowdedIds.length;

  // ── Pieces ──
  const undoPill = (
    <span className="inline-flex items-center gap-0.5" role="group" aria-label="Undo and redo">
      <IconButton size="sm" className="tap-target" label={studio.undoLabel ? `Undo ${studio.undoLabel}` : 'Undo'} disabled={!studio.canUndo} onClick={undoHere}>
        <Undo2 className="h-3.5 w-3.5" aria-hidden />
      </IconButton>
      <IconButton size="sm" className="tap-target" label="Redo" disabled={!studio.canRedo} onClick={redoHere}>
        <Redo2 className="h-3.5 w-3.5" aria-hidden />
      </IconButton>
    </span>
  );

  // A handmade book's check reads its cover too, and a comic the drawings lead its best drawing: the same figure the
  // server's gate names (plan.ts styleQcExtraUsd).
  const recheckUsd = recheckQuoteUsd(byok, prices, styleQcExtraUsd(doc));
  const placeAroundArt = () =>
    fire('placement', async () => {
      const cells = await loadBusyGrid(studio.urlFor(sourcePage.render.asset, { width: BUSY_GRID_SIDE * 2 }));
      const ops = reletterAroundArtOps(doc, sourcePage, aspect, measure, cells);
      if (ops.length) apply(ops, { label: 'Place balloons around the art' });
      setNotice(
        !cells.length
          ? 'This drawing couldn’t be read here, so the balloons were placed from the panels alone (free). To keep them off faces, use Fix balloon placement.'
          : ops.length
            ? 'Balloons placed around the busy parts of the art (free). Balloons you moved stay put — Undo puts the others back.'
            : 'The balloons already sit clear of the busy parts of the art.'
      );
    });
  // Easy, flag on: a balloon made in Pro folds its advanced settings into one chip (zero-confusion rule 2).
  const madeChip = pro.on && !pro.pro && letteringEditable && lettering && selection.ids.length > 0 && madeInPro(sourcePage, selection.ids);
  // What needs a look in the lettering is said where it is fixed: in Words.
  const wordsOn = area === 'words' && letteringEditable && lettering;
  // (A phone's line for it keeps its height in every mode, so a balloon taken in Pictures never moves under the finger.)
  const chipsOn = phone ? letteringEditable && lettering : wordsOn;
  // The free fix for balloons over faces: with the other lettering tools beside the page, else in the chips' line.
  const placementInTools = layout.tools === 'aside' && !docked;
  const placementButton = wordsOn && placementFix && (
    <PlacementFixChip
      price={cost(recheckUsd)}
      busy={busyKey === 'placement'}
      freeDisabled={lang ? `Switch to ${sourceName} to re-letter` : undefined}
      onFree={placeAroundArt}
      onPaid={() => fire('placement', () => studio.act({ type: 'recheck_page', pageId: sourcePage.id, quotedUsd: recheckUsd }))}
    />
  );
  const chips = (
    <>
      {chipsOn && crowdedIds.length > 0 && (
        <button
          type="button"
          data-testid="crowded-chip"
          onClick={() => selectAndInspect([crowdedIds[0]])}
          className={`tap-target inline-flex min-w-0 items-center gap-1 ${RADIUS_PILL} border ${TONE_CHIP.warning} px-2 py-0.5 text-[11.5px] font-medium hover:bg-[var(--ds-hover)]`}
          title="A balloon couldn’t find free space in its panel — free fixes in the lettering panel"
        >
          <TriangleAlert className="h-3 w-3 shrink-0" aria-hidden /> <span className="truncate">Crowded panel{crowdedIds.length > 1 ? ` (${crowdedIds.length})` : ''}</span>
        </button>
      )}
      {chipsOn && dense.length > 0 && (
        <button
          type="button"
          data-testid="density-chip"
          onClick={() => selectAndInspect(dense.map((p) => p.lineId))}
          className={`tap-target inline-flex min-w-0 items-center gap-1 ${RADIUS_PILL} border border-[var(--ds-hairline)] bg-[var(--ds-well)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]`}
          title="This page is dense: its auto-placed balloons are lettered smaller so none overlap — shorten lines or move some to another page to get the full size back (free)"
        >
          <Type className="h-3 w-3 shrink-0" aria-hidden /> <span className="truncate">Dense page · text at {densityPct}%</span>
        </button>
      )}
      {chipsOn && overflowIds.length > 0 && (
        <button
          type="button"
          data-testid="overflow-chip"
          onClick={() => selectAndInspect(overflowIds)}
          className={`tap-target inline-flex min-w-0 items-center gap-1 ${RADIUS_PILL} border ${TONE_CHIP.warning} px-2 py-0.5 text-[11.5px] font-medium hover:bg-[var(--ds-hover)]`}
          title="The text doesn’t fit its balloon even at the smallest size — select to widen it or shorten the line (free)"
        >
          <TriangleAlert className="h-3 w-3 shrink-0" aria-hidden />
          <span className="truncate">
            {overflowIds.length === 1 ? 'Text doesn’t fit' : `Text doesn’t fit (${overflowIds.length})`}
            {lang ? ` in ${languageLabel(lang)}` : ''}
          </span>
        </button>
      )}
      {chipsOn && tooMuchText && <TooMuchTextChip plans={plans} onSelect={selectAndInspect} />}
      {madeChip && (
        <button
          type="button"
          data-testid="made-in-pro-chip"
          onClick={() => pro.setView('pro')}
          className={`tap-target inline-flex min-w-0 items-center gap-1 ${RADIUS_PILL} border border-[var(--ds-hairline)] bg-[var(--ds-well)] px-2 py-0.5 text-[11.5px] font-medium text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]`}
          title="This balloon uses Pro settings (rotation, height or a named style). Easy keeps them as they are; open Pro to change them."
        >
          <span className="truncate">{MADE_IN_PRO_CHIP}</span>
        </button>
      )}
      {!placementInTools && placementButton}
    </>
  );

  // Desktop / tablet mode row: ONE line of one height in every mode, so taking a balloon in Pictures (which goes to
  // Words) never re-fits the page under the pointer. The tools scroll sideways where they do not fit (a fade shows there
  // is more), and the warnings, undo / redo and the language switch hold a fixed slot at its end.
  const languageRow =
    switchOptions.length > 1 ? (
      <LanguageSwitch
        options={switchOptions}
        value={lang ?? doc.format.language}
        onChange={(code) => {
          setEditingLineId(null);
          setAddKind(null);
          onEdition(isEditionLang(doc, code) ? code : null);
        }}
        label="Edit which language"
        // In the one line's status slot it may narrow (it scrolls inside itself).
        className={phone ? 'shrink-0' : 'min-w-0 shrink'}
      />
    ) : null;

  // The hint (fx-editor): one line inside the canvas, over its foot, never above the stage — so it costs the page no
  // height and showing or dismissing it never moves the page under a finger. Landscape phones with the side sheet open
  // keep it at the top of the sheet (their stage is short). Dismissed once per account (coachKeyFor).
  const coachInSide = layout.kind === 'phone-landscape' && sideChosen;
  const dismissCoach = () => {
    if (touchHint) {
      setTouchHint(false);
      writeFlag(coachKeyFor(account), '1');
    }
    // A tip the person has not read yet (one panel at a time) comes after the touch hint, not away with it.
    if (!touchHint || coachTip?.id === 'first_balloon') coachTip?.dismiss();
  };
  const COACH_TEXT = touchHint || !coachTip ? 'Tap a balloon to select, drag to move, pinch to zoom, long-press for more.' : coachTip.text;
  // The coach's tip is said as it comes (the studio row's live region is under this dialog, where a reader cannot reach).
  const coachRole = coachTip && !touchHint ? 'status' : undefined;
  const gotIt = (
    <button
      type="button"
      onClick={dismissCoach}
      // A real 44 px box on touch (fold5 measured 47x26): a ::after hit area here sat under the stage. In the canvas it is
      // the hint's only target (the rest of the pill lets taps through to the page).
      className={cx('pointer-events-auto shrink-0 px-2 py-1 text-[12px] font-semibold text-[var(--ds-ink)] underline decoration-[var(--ds-hairline)] underline-offset-2 hover:bg-[var(--ds-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-ring)] coarse:min-h-11 coarse:min-w-11 coarse:px-3', RADIUS_CONTROL, TRANSITION)}
    >
      Got it
    </button>
  );
  // Landscape phones: at the top of the open side sheet.
  const coachEl = (
    <div data-testid="editor-coach" data-coach-tip={coachTip?.id} className={cx('flex min-w-0 basis-full items-center gap-2 border border-[var(--ds-hairline)] px-2.5 py-1.5', RADIUS_PANEL, ACCENT_SOFT_BG)}>
      <p role={coachRole} className="min-w-0 flex-1 text-[12px] leading-snug text-[var(--ds-ink)]">{COACH_TEXT}</p>
      {gotIt}
    </div>
  );

  // Pro tips: in the dock when docked (nothing moves over the page), above the stage elsewhere.
  const proCoachEl = pro.coach.open ? (
    <Suspense fallback={null}>
      <ProCoachLazy
        cards={pro.coach.cards}
        onDismiss={pro.coach.dismiss}
        samples={pro.parts.samples}
        // Where the Assets part opens: the dock or the 1440 left rail, the tablet drawer; phones have no Assets panel in S2.
        onSamples={docked ? () => (ws.leftRailW > 0 && pro.parts.assets ? setLeftTab('assets') : setDockTab('assets')) : toolRow ? () => setDrawer('assets') : undefined}
        className={docked ? 'mx-3 mt-3' : 'basis-full'}
      />
    </Suspense>
  ) : null;
  const proCoachInBanners = !!proCoachEl && !docked;
  const banners = (
    <>
      {lang && (
        <p data-testid="edition-banner" role="status" className="min-w-0 basis-full text-[12px] leading-snug text-[var(--ds-muted)] [overflow-wrap:anywhere]">
          <Languages className="mr-1 inline h-3.5 w-3.5 align-[-2px]" aria-hidden />
          Editing the {languageLabel(lang)} edition. The art is shared by every language.
        </p>
      )}
      {notice && (
        <p role="status" className="min-w-0 basis-full rounded-lg bg-[var(--ds-well)] px-2 py-1 text-[12px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">
          {notice}
        </p>
      )}
      {pro.pro && !overlayLettering && (
        <p data-testid="in-art-note" role="note" className="min-w-0 basis-full text-[12px] leading-snug text-[var(--ds-muted)] [overflow-wrap:anywhere]">
          {IN_ART_LETTERING_NOTE}
        </p>
      )}
      {proCoachInBanners && proCoachEl}
    </>
  );

  /** The canvas's zoom controls show (zoomed in, or Pro's Zoom tool): the in-canvas hint stands clear of them. */
  const zoomControlsShown = !phone || zoom > 1.01 || (pro.pro && tool === 'zoom');
  const touchWords = phone || ff.coarse;
  const hint =
    mode === 'markup'
      ? markKind === 'pin'
        ? pinsHere.length >= PIN_LIMITS.perPage
          ? PIN_FULL
          : `${touchWords ? 'Tap' : 'Click'} where something should change${touchWords ? '' : ' · drag to widen · Esc to stop'}`
        : 'Drag on the page to mark what should change.'
      : layoutOn
        ? phone && !(layoutView.on && layoutView.kids)
          ? 'Drag a line or a corner. The art follows.' // One line on a phone; the sheet has the rest.
          : layoutWords(layoutView.on && layoutView.kids).hint
        : addKind
          ? `${touchWords ? 'Tap' : 'Click'} on the page to place the ${LINE_KIND_LABEL[addKind].toLowerCase()}${touchWords ? '' : ' · Esc cancels'}`
          : null;
  // Inside the canvas: what the current mode wants (phones say it in their row), else the one-time hint. Never under a
  // lettering sheet (it covers the canvas's foot; the hint would only show through it).
  // Beside the page, the Layout section says it already.
  const canvasModeHint = phone || compactInspectorOpen || (layoutOn && layout.tools === 'aside') ? null : hint;
  // In Words any of them; over the pictures only the tip about one panel, which is about what is touched there.
  const coachHere = area === 'words' || (area === 'pictures' && !touchHint && coachTip?.id === 'first_page');
  const canvasCoach = coach && coachHere && !coachInSide && !canvasModeHint && !compactInspectorOpen;
  // The pill never takes a tap meant for the page under it ("Tap on the page to place…" sits over the page's foot): it
  // lets every pointer through; only "Got it" is a target. Slim (no 44 px floor: nothing in it is tapped but Got it).
  const HINT_PILL = cx('pointer-events-none flex min-w-0 max-w-full items-center gap-1 border border-[var(--ds-overlay-edge)] bg-[var(--ds-raised)] py-0.5 pl-3 shadow-[shadow:var(--ds-shadow-soft)]', RADIUS_PILL);
  const canvasHint =
    canvasModeHint || canvasCoach ? (
      <div
        className="pointer-events-none absolute inset-x-0 flex justify-center px-2"
        // Just above the stage's foot (the tools sheet, its handle or the toolbar), wherever that is; above the zoom
        // controls while they show there (the hint paints over the canvas, so it would take their taps).
        style={{ bottom: typeof canvasBottom === 'number' ? canvasHintBottom(canvasBottom, false, zoomControlsShown) : canvasHintBottom(TOOLS_HANDLE_PX, true, zoomControlsShown) }}
        data-testid="editor-canvas-hint"
        data-lifted={zoomControlsShown || undefined}
      >
        {canvasModeHint ? (
          <p role="status" className={cx(HINT_PILL, 'pr-3 text-[12px] leading-snug text-[var(--ds-ink)]')}>
            <span className="min-w-0 truncate py-1">{canvasModeHint}</span>
          </p>
        ) : (
          <div data-testid="editor-coach" data-coach-tip={coachTip?.id} className={cx(HINT_PILL, 'pr-1')}>
            <p role={coachRole} className="line-clamp-2 min-w-0 flex-1 py-1 text-[12px] leading-snug text-[var(--ds-ink)] sm:line-clamp-1">{COACH_TEXT}</p>
            {gotIt}
          </div>
        )}
      </div>
    ) : null;

  const toolLineRef = useRef<HTMLDivElement>(null);
  const { clip: toolLineClip, measure: measureToolLine } = useEdgeClip(toolLineRef, [area, mode, lettering, letteringEditable, !!region, railed, viewMode, pro.on, overlayLettering, artOk]);
  const fixEdges = () => apply(fixSafeAreaOps(vDoc, page, plans, H, placements.balloons), { label: 'Move balloons inside the safe area' });
  const chipGroup =
    letteringEditable && lettering && (crowdedIds.length > 0 || dense.length > 0 || overflowIds.length > 0 || tooMuchText || placementFix || madeChip) ? (
      // The status chips move as one line (they shrink and truncate, never stack): a chip wrapped under
      // another put each one's 44 px area on its neighbour's (fold5 dense page).
      <span className="inline-flex min-w-0 max-w-full flex-nowrap items-center gap-1.5" data-testid="editor-chip-group">
        {chips}
      </span>
    ) : null;
  // The one line's tools (they scroll).
  const modeRowItems = (
    <>
      <Segmented<EditorArea>
        label="Editing mode"
        size="xs"
        value={area}
        onChange={onArea}
        options={EDITOR_AREAS.map((a) => ({ value: a.id, label: (<>{a.icon} {a.label}</>), title: a.hint }))}
      />
      {!railed && area === 'pictures' && (
        <GhostButton size="xs" aria-pressed={mode === 'markup' && markKind === 'pin'} disabled={!artOk || busy} onClick={() => changeMode(mode === 'markup' && markKind === 'pin' ? 'move' : 'markup', 'pin')}>
          <MapPin className="h-3 w-3" aria-hidden /> Point &amp; say
        </GhostButton>
      )}
      {region && (
        <GhostButton size="xs" onClick={clearRegion}>
          <X className="h-3 w-3" aria-hidden /> Clear mark
        </GhostButton>
      )}
      {area !== 'effects' && overlayLettering && artOk && (
        <GhostButton size="xs" onClick={() => setLettering((v) => !v)} aria-pressed={!lettering} title={lettering ? 'Hide lettering' : 'Show lettering'}>
          {lettering ? <EyeOff className="h-3 w-3" aria-hidden /> : <Eye className="h-3 w-3" aria-hidden />}
          {/* In Words the row carries the lettering tools too, so the eye stands alone. */}
          <span className={wordsOn ? 'sr-only' : undefined}>{lettering ? 'Hide lettering' : 'Show lettering'}</span>
        </GhostButton>
      )}
      {wordsOn && (
        <LetteringToolbar
          addKind={addKind}
          onAddKind={chooseAddKind}
          canUndo={!!studio.canUndo}
          canRedo={!!studio.canRedo}
          undoLabel={studio.undoLabel}
          onUndo={undoHere}
          onRedo={redoHere}
          onTidy={tidy.length ? () => apply(tidy, { label: 'Tidy balloons' }) : null}
          outsideCount={outsideCount}
          onFixEdges={fixEdges}
          mode={viewMode}
          onModeChange={setViewMode}
          canPro={canPro}
          // Flag on: the header's Easy | Pro switch is the one switch (the toolbar's duplicate goes). Pro with the rail:
          // adding lives on the rail and undo with its label in the top bar. The one line keeps undo and Fix edges in its
          // fixed status slot.
          showMode={!pro.on}
          showAdd={!railed}
          showUndo={false}
          showFixEdges={false}
          nowrap
        />
      )}
    </>
  );
  // The one line's fixed slot: what must never scroll out of sight — the warnings (a balloon whose text doesn't fit),
  // Fix edges, undo / redo and the language being edited. It narrows (the chips truncate) before the tools go under 40 %.
  const fixEdgesInSlot = letteringEditable && lettering && outsideCount > 0;
  const toolStatus =
    chipGroup || fixEdgesInSlot || !railed || languageRow ? (
      <div className="flex min-w-0 shrink items-center gap-1.5" data-testid="editor-tool-status">
        {chipGroup}
        {fixEdgesInSlot && <FixEdgesButton count={outsideCount} onFix={fixEdges} className="shrink-0" />}
        {!railed && undoPill}
        {languageRow}
      </div>
    ) : null;
  const modeRowBanners = (lang || notice || proCoachInBanners || (pro.pro && !overlayLettering)) && <div className="flex min-w-0 basis-full flex-wrap gap-1.5">{banners}</div>;
  const modeRow = (
    <div className={cx('flex min-w-0 shrink-0 flex-col gap-2 pt-2', layout.kind === 'fold-tabletop' && 'pb-2')} data-testid="editor-mode-row" data-one-row>
      <div className="flex min-h-10 min-w-0 items-center gap-2 pr-4">
        {/* The tools: one line scrolling sideways (its items keep their size), never under 40 % of the row; a fade on the
            clipped edge says there is more. Its own 16 px start keeps the first control clear of the screen's edge. */}
        <div
          ref={toolLineRef}
          onScroll={measureToolLine}
          className={cx(
            'flex min-w-[40%] flex-1 basis-0 flex-nowrap items-center gap-x-2 overflow-x-auto overscroll-x-contain pl-4 pr-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0',
            edgeFadeMask(toolLineClip)
          )}
          data-testid="editor-tool-line"
          data-clipped={toolLineClip.end ? 'end' : toolLineClip.start ? 'start' : undefined}
        >
          {modeRowItems}
        </div>
        {toolStatus}
      </div>
      {modeRowBanners && <div className="px-4">{modeRowBanners}</div>}
    </div>
  );

  // Phones: a slim row above the stage when there is something to say. While lettering is editable the
  // status chips (crowded / dense / overflow) get a line of their own with a FIXED height, kept even when
  // empty: they come and go with every edit, and a line that appeared (or wrapped) under a just-dropped
  // balloon re-fitted — shrank — the page, so the balloon no longer sat under the finger (iPhone 15: a
  // 60 px drag measured 52 px). The chips never wrap there; they shrink and truncate instead.
  const chipLine = letteringEditable && lettering;
  const phoneRowNeeded = !!(languageRow || region || hint || lang || notice || chipLine || proCoachInBanners || (pro.pro && !overlayLettering));
  const phoneRow = phoneRowNeeded ? (
    <div className={cx('flex min-w-0 shrink-0 flex-wrap items-center gap-x-1.5 px-3', chipLine ? 'pt-0.5' : 'gap-y-1.5 pt-2')} data-testid="editor-phone-row">
      {languageRow}
      {region && (
        <GhostButton size="xs" onClick={clearRegion} className="tap-target">
          <X className="h-3 w-3" aria-hidden /> Clear mark
        </GhostButton>
      )}
      {chipLine && (
        // 44 px tall: each chip's 44 px ::after area lies inside the line, clear of the header above and
        // of the stage (or a banner) below.
        <div className="flex h-11 min-w-0 flex-1 basis-full flex-nowrap items-center gap-1.5" data-testid="editor-chip-line">
          {chips}
        </div>
      )}
      {hint && <p className="min-w-0 basis-full truncate text-[12px] text-[var(--ds-muted)]">{hint}</p>}
      {banners}
    </div>
  ) : null;

  const stageEl = (
    <div ref={stageBoxRef} className="relative min-h-0 min-w-0 flex-1 overflow-hidden" data-testid="editor-canvas-box">
      {/* Touch: 24 px of stage around the page, so a balloon's or a handle's 44 px target at the page edge is never clipped. */}
      <div ref={restingStageRef} aria-hidden className="pointer-events-none absolute inset-3 coarse:inset-6 sm:inset-6" data-testid="editor-resting-stage" />
      <div
        ref={canvasAreaRef}
        // isolate: the page's own layers (balloons at 1–6) stack inside it, under the canvas hint.
        className={cx('absolute inset-x-0 top-0 isolate', TRANSITION, 'motion-reduce:transition-none')}
        style={{ bottom: canvasBottom, ...(layoutOn && layoutPresentation === 'rail' ? { right: RAIL_PX } : {}), ...(slide ? { transform: `translateY(${-slide}px)` } : {}) }}
        data-slide={slide || undefined}
        data-testid="editor-canvas-area"
      >
        {/* Measured, never transformed: the fit box for the page. */}
        <div ref={stageRef} aria-hidden className="pointer-events-none absolute inset-3 coarse:inset-6 sm:inset-6" data-testid="editor-stage-content" />
        <TouchCanvas
          maxScale={5}
          resetKey={String(zoomReset)}
          onZoomChange={setZoom}
          suspendOneFinger={mode === 'markup' || layoutOn}
          controls={zoomControlsShown}
          actualScale={actualScale}
          // Pro: the Hand tool pans with one finger or the mouse at any zoom; the Zoom tool zooms on any wheel.
          oneFingerPan={pro.pro && tool === 'hand' ? 'always' : undefined}
          wheel={pro.pro && tool === 'zoom' ? 'always' : undefined}
          label={`Page ${sourcePage.n} — pinch or use + and − to zoom`}
          {...(fingerUndo ? { onFingerTap } : {})}
        >
          <div className="absolute inset-3 flex min-w-0 items-center justify-center coarse:inset-6 sm:inset-6">
            <div
              ref={pageBoxRef}
              // Undo and redo settle (or nudge) this page: fn-feel's moments read on screen where there is no vibration.
              data-moment-stage
              data-trying={letterLive ? (letterTry ?? undefined) : undefined}
              style={{ width: pageWidth ? `${pageWidth}px` : '100%', maxWidth: '100%' }}
              className={pro.on ? 'shadow-[shadow:var(--ds-shadow-overlay)]' : 'shadow-[0_10px_40px_rgba(0,0,0,0.25)]'}
              // A balloon taken on the page (after picking its line in the tools) opens its panel as usual.
              onPointerDownCapture={(e) => takeOnPage(e.target)}
              onFocusCapture={(e) => takeOnPage(e.target)}
              onClick={pickOnPage}
            >
              <BalloonEditorExtrasContext.Provider value={balloonExtras}>
              <ComicPageView
                doc={stageDoc}
                page={stagePage}
                imageUrl={imageUrl}
                // The editor's hit layer reaches past the art (44 px halos and handles on edge balloons; Layout mode's
                // grab pills on the page's edge; a selected overlay's corner handles and bar, in_art comics too); the
                // stage (TouchCanvas) clips, the page box must not.
                className={letteringEditable || layoutOn || overlayHandlesOn ? 'overflow-visible' : undefined}
                editable={letteringEditable}
                onBalloonChange={onBalloonChange}
                onLetteringOps={apply}
                selectedLineIds={selection.ids}
                onSelectionChange={selection.set}
                editingLineId={editingLineId}
                onEditingChange={startEditing}
                addKind={letteringEditable && !lang ? addKind : null}
                onAddAt={onAddAt}
                onBalloonMenu={(lineId, at) => setMenu({ lineId, at })}
                editionLang={lang}
                markUntranslated={!!lang}
                onEditionTextChange={lang ? onEditionText : undefined}
                hideLettering={!lettering}
                loading="eager"
                develop={false}
                // PE-COMPOSE: the editor draws guide-only overlays, and signs a page's other pictures (another take in a
                // frame, an image overlay) at the overlay's drawn width. A page in panels mode has the book aspect, so
                // onAspectChange is not called for it.
                guides
                urlForPath={(path, widthPx) => studio.urlFor(path, widthPx ? { width: widthPx } : undefined)}
                viewHidden={viewHiddenIds.size ? viewHiddenIds : undefined}
                onAspectChange={setLoadedAspect}
                safety={safety}
                overlay={
                  <RenderOverlay
                    status={status}
                    since={sourcePage.render.updatedAt}
                    model={renderModelNickname(doc, busy ? undefined : sourcePage.render, 'page')}
                    typicalSec={spec.latencySec}
                    error={sourcePage.render.error}
                    overImage={drawn && !!imageUrl}
                    staleLabel="Out of date — re-render to apply"
                  />
                }
              >
                <MarkupLayer active={mode === 'markup' && markKind === 'area' && artOk && !busy} region={region} panelN={panelN} shape={markShape} onRegion={markRegion} />
                {artOk && (pinsHere.length > 0 || mode !== 'layout') && (
                  <Suspense fallback={null}>
                    <PinLayerLazy
                      page={sourcePage}
                      active={pinsActive}
                      // The Pro Hand tool pans and the Shapes tool places a shape: a still press there is theirs.
                      enabled={artOk && !busy && mode === 'move' && !addKind && !layoutOn && !(pro.pro && (tool === 'hand' || tool === 'shapes'))}
                      selectedId={pinSel}
                      onSelect={setPinSel}
                      onDrop={(x, y, r) => void dropPin(x, y, r)}
                      onBalloonAt={openBalloonAt}
                      onChange={changePin}
                      onRemove={removePin}
                      onOpen={(id) => {
                        setPinSel(id);
                        openPin(id);
                      }}
                    />
                  </Suspense>
                )}
                {selectedPanelShown && (
                  <div
                    data-testid="panel-edit-boundary"
                    aria-hidden="true"
                    className="pointer-events-none absolute border-2 border-dashed border-[var(--ds-accent)] ring-1 ring-white"
                    style={{ left: `${selectedPanelShown.x * 100}%`, top: `${selectedPanelShown.y * 100}%`, width: `${selectedPanelShown.w * 100}%`, height: `${selectedPanelShown.h * 100}%` }}
                  >
                    {/* A planned page's sketch already carries the panel's number in this corner. */}
                    {artOk && <span className="absolute left-1 top-1 rounded bg-[var(--ds-surface-strong)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--ds-ink)]">Panel {panelN}</span>}
                  </div>
                )}
                {pro.pro && tool === 'shapes' && pro.parts.compose && (
                  <Suspense fallback={null}>
                    <ShapePlaceLayerLazy doc={doc} page={sourcePage} onPlace={placeShape} onRefused={setNotice} />
                  </Suspense>
                )}
                {overlayHandlesOn && handleLayerId && (
                  <Suspense fallback={null}>
                    <OverlayHandlesLazy
                      doc={doc}
                      page={sourcePage}
                      layerId={handleLayerId}
                      onPreview={setOverlayPreview}
                      onCommit={(ops, label) => void studio.patch(ops, { undo: true, label })}
                      onRemove={removeOverlay}
                      onDone={() => selectLayers([])}
                      onNotice={setNotice}
                    />
                  </Suspense>
                )}
                {layoutOn && layoutView.on && (
                  <Suspense fallback={null}>
                    <LayoutModeLazy
                      studio={studio}
                      page={sourcePage}
                      view={layoutView}
                      rtl={doc.format.readingDirection === 'rtl'}
                      pro={pro.pro}
                      presentation={layoutPresentation}
                      barHost={layoutBarHost}
                      byok={byok}
                      prices={prices}
                      onPreviewDoc={setLayoutPreview}
                      onLeave={leaveLayout}
                      onDockHeight={setLayoutPopDockH}
                      {...(panelId ? { panelId } : {})}
                      onPanelId={pickPanel}
                      {...(canLayout ? { onOpenLayouts: showLayouts } : {})}
                    />
                  </Suspense>
                )}
              </ComicPageView>
              </BalloonEditorExtrasContext.Provider>
            </div>
          </div>
        </TouchCanvas>
      </div>
      {canvasHint}
      {layoutOn && (
        // Layout mode's panel bar (portalled in by the mode): outside the zoomed page, inside the stage.
        <div
          ref={layoutBarHostRef}
          // One set of tools at the foot of a phone: the bar waits under the sheet that was asked for.
          hidden={layoutDocks && sheetOpen}
          className={cx(
            'absolute min-w-0',
            layoutPresentation === 'dock' ? cx('inset-x-0 flex-col', !(layoutDocks && sheetOpen) && 'flex') : layoutPresentation === 'rail' ? 'right-0 top-0' : 'pointer-events-none inset-x-0 top-0'
          )}
          style={
            layoutPresentation === 'rail'
              ? { bottom: canvasFoot, width: RAIL_PX }
              : layoutPresentation === 'dock'
                ? { bottom: canvasFoot, maxHeight: dockMaxHeight(canvasFoot) }
                : { bottom: canvasFoot }
          }
          data-presentation={layoutPresentation}
          data-no-canvas-gesture
          data-testid="layout-bar-host"
        />
      )}
      {pinTarget && (
        <Suspense fallback={null}>
          <PinComposerLazy
            studio={studio}
            doc={doc}
            page={sourcePage}
            pin={pinTarget}
            byok={byok}
            {...(prices ? { prices } : {})}
            kid={pinKid}
            drawGuides={drawGuidesOn(studio.caps)}
            phone={phone}
            onClose={() => {
              const id = pinTarget.id;
              setPinOpen(null);
              requestAnimationFrameSafe(() => document.querySelector<HTMLElement>(`[data-pin="${id}"]`)?.focus({ preventScroll: true }));
            }}
            onDrawIt={() => {
              void pinSave.current?.();
              setSketchFor(pinTarget.id);
            }}
            registerSave={registerPinSave}
            liveDoc={liveDoc}
          />
        </Suspense>
      )}
      {sketchPin && (
        <Suspense fallback={null}>
          <SketchPadLazy studio={studio} page={sourcePage} pin={sketchPin} {...(imageUrl ? { imageUrl } : {})} phone={phone} onClose={() => setSketchFor(null)} />
        </Suspense>
      )}
      {phone && compactInspectorOpen && (
        // The inspector sheet covers the toolbar: keep undo / redo one tap away just above it.
        <div
          className="absolute left-2 z-[5] rounded-full border border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] p-0.5 shadow-[0_2px_10px_rgba(0,0,0,0.12)]"
          style={{ bottom: stageInset.px + coverInset + 8 }}
          data-no-canvas-gesture
          data-testid="editor-undo-float"
        >
          {undoPill}
        </div>
      )}
    </div>
  );

  const filmstrip = (
    <div className="min-w-0 shrink-0" data-testid="editor-filmstrip">
      <BookTimeline studio={studio} compact />
    </div>
  );

  // ── Tools ── (one section each, so the Pro dock can place them; today's tools sheet and aside keep this order)
  const aiSection = (
    <>
      {trayWork && (
        <Suspense fallback={null}>
          <RedrawTray studio={studio} doc={doc} byok={byok} {...(prices ? { prices } : {})} pageIds={trayPageIds} className="mb-3" />
        </Suspense>
      )}
      {/* Point and say (VIS-3): pins with words on the art; they wait in the Redraw tray above. */}
      <section aria-labelledby="pe-pins" className="mb-3" data-testid="pe-pins">
        <SectionTitle id="pe-pins" icon={<MapPin className="h-3.5 w-3.5" />}>
          Point &amp; say
        </SectionTitle>
        <p className="mb-2 text-[12px] leading-snug text-[var(--ds-muted)]">
          {artOk
            ? `${phone || ff.coarse ? 'Hold' : 'Right-click or hold'} on the art, or turn on Point & say${phone || ff.coarse ? '' : ' (P)'}, and say what should change there. Up to ${PIN_LIMITS.perPage} pins a page; they wait in the Redraw tray.`
            : 'Pins go on a drawing: draw this page first.'}
        </p>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <GhostButton size="xs" disabled={!artOk || busy || pinsHere.length >= PIN_LIMITS.perPage} onClick={pinASpot} data-testid="pe-pin-a-spot">
            <MapPin className="h-3 w-3" aria-hidden /> Pin a spot
          </GhostButton>
          {pinsHere.length > 0 && (
            <span className="text-[12px] text-[var(--ds-muted)]" data-testid="pe-pin-count">
              {pinsHere.length === 1 ? '1 pin on this page' : `${pinsHere.length} pins on this page`}
              {pinsEarlier > 0 ? ` · ${pinsEarlier} on an earlier drawing: open ${pinsEarlier === 1 ? 'it' : 'each'} to keep or move it` : ''}
            </span>
          )}
        </div>
        {artOk && pinsHere.length >= PIN_LIMITS.perPage && (
          <p className="mb-0 mt-2 text-[12px] leading-snug text-[var(--ds-muted)]" data-testid="pe-pins-full">
            {PIN_FULL}
          </p>
        )}
      </section>
      {/* Edit with AI (peek) */}
      <section aria-labelledby="pe-ai">
        <SectionTitle id="pe-ai" icon={<WandSparkles className="h-3.5 w-3.5" />}>
          Edit with AI
        </SectionTitle>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-[12px] text-[var(--ds-muted)]">
            Edit type
            <select
              className={SELECT_CLS}
              disabled={!artOk || busy}
              value={editIntent}
              onChange={(event) => {
                const intent = event.target.value as typeof editIntent;
                setEditIntent(intent);
                if (intent !== 'describe' && !region && !panelN) markArea();
              }}
            >
              <option value="describe">Describe a change</option>
              <option value="add">Add an object</option>
              <option value="replace">Replace or change an object</option>
              <option value="remove">Remove an object</option>
            </select>
          </label>
          {editIntent !== 'describe' && !region && !panelN && (
            <span className="text-[12px] text-[var(--ds-muted)]">Mark an area or choose a panel.</span>
          )}
        </div>
        <label htmlFor="pe-instruction" className="sr-only">
          What should change?
        </label>
        <textarea
          id="pe-instruction"
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              submitEdit();
            }
          }}
          rows={phone ? 2 : 3}
          disabled={!artOk}
          placeholder={
            artBlocked
              ? 'This take didn’t fit the content rules, so it can’t be edited — redraw it safer, or use an earlier version below (free).'
              : drawn
                ? 'e.g. “Make it night with lanterns lit” or “Give Maya a red scarf”'
                : 'Render this page first — edits change an existing drawing.'
          }
          className="w-full resize-none rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] px-3 py-2 text-[13px] leading-relaxed text-[var(--ds-ink)] placeholder:text-[var(--ds-faint)] focus:border-[var(--ds-accent)] focus:outline-none disabled:opacity-60 coarse:text-[16px]"
        />
        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
          {region ? (
            <span
              data-testid="region-chip"
              className="inline-flex min-w-0 items-center gap-1 rounded-full border border-red-500/30 bg-red-500/[0.08] py-0.5 pl-2.5 pr-1 text-[12px] text-[var(--ds-ink)]"
            >
              <SquareDashed className="h-3 w-3 shrink-0 text-red-500" aria-hidden />
              <span className="truncate">{panelN ? `Marked area in panel ${panelN}` : 'Marked area'}</span>
              <button type="button" aria-label="Clear the marked area" onClick={clearRegion} className="tap-target grid h-5 w-5 shrink-0 place-items-center rounded-full hover:bg-[var(--ds-hover)]">
                <X className="h-3 w-3" aria-hidden />
              </button>
            </span>
          ) : (
            <GhostButton size="xs" disabled={!artOk || busy} onClick={markArea}>
              <SquareDashed className="h-3 w-3" aria-hidden /> Mark an area
            </GhostButton>
          )}
          <GhostButton size="xs" disabled={!artOk || busy} onClick={() => {
            clearRegion();
            setMarkShape(markShape === 'circle' ? 'box' : 'circle');
            markArea();
          }}>
            {markShape === 'circle' ? 'Mark a box' : 'Circle an object'}
          </GhostButton>
          <label className="inline-flex items-center gap-1.5 text-[12px] text-[var(--ds-muted)]">
            Where
            <select
              aria-label="Panel to change"
              value={panelN ? String(panelN) : ''}
              onChange={(e) => {
                pickPanel(panelIdOf(Number(e.target.value)));
                setMode('move');
              }}
              className={SELECT_CLS}
              disabled={!artOk || busy}
              aria-describedby={selectedPanelBounds ? 'pe-panel-scope' : undefined}
            >
              <option value="">Whole page</option>
              {sourcePage.panels.map((p) => (
                <option key={p.id} value={p.n}>
                  Panel {p.n}
                </option>
              ))}
            </select>
          </label>
        </div>
        {selectedPanelBounds && (
          <p id="pe-panel-scope" role="status" className="mt-2 text-[12px] leading-relaxed text-[var(--ds-muted)]">
            {selectedPanelBounds.ok === true
              ? `Only panel ${panelN} will change. Art outside the outlined rectangle stays exactly as it is.`
              : selectedPanelBounds.reason}
          </p>
        )}
        <PrimaryButton className="mt-3 w-full min-w-0" busy={busyKey === 'edit'} disabled={!canEdit} onClick={submitEdit}>
          <WandSparkles className="h-3.5 w-3.5 shrink-0" aria-hidden /> <span className="shrink-0">Apply edit</span>
          <span className="min-w-0 truncate font-normal opacity-85">· {cost(editPrice)}</span>
        </PrimaryButton>
        <p className="mt-1.5 text-[11px] leading-snug text-[var(--ds-muted)]">
          Mark an area for a local edit. The previous version is kept below.
        </p>
        {fixPanel && (
          // The Panel sheet is the one way into a panel (VIS-1): its Fix tab holds the quick fixes, beside the panel's
          // "Changed since drawn" bar and its Redraw panel N, as on the board.
          <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2 border-t border-[var(--ds-hairline)] pt-3">
            <GhostButton size="xs" disabled={busy} aria-haspopup="dialog" onClick={(e) => openDirect(fixPanel.id, e.currentTarget, 'fix')} data-testid="pe-fix-panel">
              <Wrench className="h-3 w-3" aria-hidden /> Fix panel {fixPanel.n}
            </GhostButton>
            <span className="min-w-0 text-[11px] leading-snug text-[var(--ds-muted)]">Quick fixes in the Panel sheet, each with its price.</span>
          </div>
        )}
      </section>
      <PageObjects doc={doc} page={sourcePage} studio={studio} region={region} onMark={markArea} />
    </>
  );
  const actionsSection = (
    <>
      {/* Page actions (half): another take, or pick a version you already have (free) */}
      <section aria-label="Page actions" className="space-y-2">
        <div className="flex min-w-0 flex-wrap gap-2" role="group" aria-label={drawn ? 'Another take or a saved version' : 'Draw this page'}>
          <GhostButton
            size="sm"
            busy={busyKey === 'render'}
            disabled={busy || !sourcePage.panels.length}
            onClick={() => fire('render', () => studio.act({ type: 'render_pages', pageIds: [sourcePage.id], force: true, quotedUsd: renderPrice }))}
            className="min-w-0"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden /> <span className="shrink-0">{drawn ? 'Try another take' : 'Render page'}</span>
            <span className="min-w-0 truncate text-[var(--ds-muted)]">{cost(renderPrice)}</span>
          </GhostButton>
          {drawn && versions > 1 && (
            <GhostButton size="sm" onClick={pickVersions} className="min-w-0" data-testid="pick-versions">
              <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden /> <span className="truncate">Pick from {versions} versions</span>
              <span className={cx('shrink-0 font-semibold', TONE_TEXT.success)}>Free</span>
            </GhostButton>
          )}
        </div>
        {artOk && mismatch && (
          <div data-testid="aspect-notice" className={`rounded-xl border p-2.5 text-[12px] leading-snug text-[var(--ds-ink)] ${STATUS_SURFACE.attention}`}>
            <p>
              This page came back {mismatch.got}, but your book is {mismatch.want}. Fit it to {mismatch.want} for free (the art is padded or trimmed, never redrawn),
              or try another take at {mismatch.want}.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <PrimaryButton size="xs" busy={busyKey === 'fit'} disabled={busy} onClick={() => fire('fit', () => studio.act({ type: 'fit_render', target }))}>
                <Scaling className="h-3 w-3" aria-hidden /> Fit to {mismatch.want} · Free
              </PrimaryButton>
            </div>
          </div>
        )}
      </section>
    </>
  );
  // Layout: the page's panels. Their handles are on the page itself; here are the ways to a whole new layout, the free cut
  // of a page drawn as one picture into its panels, the page's design, and the rows in words.
  const layoutSection = (
    <section aria-labelledby="pe-layout" className="space-y-2" data-testid="pe-layout">
      {/* On a phone the bar right under this already says Layout; the row goes to the choices. */}
      <div className={phone ? 'sr-only' : undefined}>
        <SectionTitle id="pe-layout" icon={<LayoutPanelLeft className="h-3.5 w-3.5" />}>
          Layout
        </SectionTitle>
      </div>
      {/* What the layouts under this can't say themselves: the handles on the page, the free cut, a page that waits. */}
      {(layoutOn || editable || !canLayout) && (
        <p className="text-[12px] leading-snug text-[var(--ds-muted)]">
          {layoutOn
            ? `${layoutWords(layoutView.on && layoutView.kids).hint} The art follows, free.`
            : editable
              ? 'Make the panels editable to move and resize them on the page. The art stays as it is.'
              : busy
                ? 'The page is drawing. Its panels can be moved once it is done.'
                : sourcePage.panels.length
                  ? 'The panels of this page, and how they sit.'
                  : 'This page has no panels yet.'}
        </p>
      )}
      <div className="flex min-w-0 flex-wrap gap-2 empty:hidden">
        {editable && (
          <GhostButton
            size="sm"
            busy={busyKey === 'panels'}
            disabled={editable.disabled}
            title={editable.reason ?? editable.hint}
            aria-label={`${MAKE_EDITABLE}. Free, for page ${sourcePage.n}`}
            onClick={() => fire('panels', () => studio.act({ type: 'panelize_page', pageId: sourcePage.id }))}
            className="min-w-0"
            data-testid="editor-make-editable"
          >
            <LayoutGrid className="h-3.5 w-3.5 shrink-0" aria-hidden /> <span className="truncate">{MAKE_EDITABLE}</span>{' '}
            <span className="shrink-0 text-[var(--ds-muted)]">Free</span>
          </GhostButton>
        )}
        <PageDesignButton studio={studio} doc={doc} pageId={sourcePage.id} />
      </div>
      {cellsNotice && (
        <Suspense fallback={null}>
          <CellsNotice studio={studio} pageId={sourcePage.id} byok={byok} {...(prices ? { prices } : {})} compact={phone} />
        </Suspense>
      )}
      {canLayout && (
        <div ref={layoutsRef} className="scroll-mt-3">
          <Suspense fallback={null}>
            <LayoutPanel
              studio={studio}
              pageId={sourcePage.id}
              byok={byok}
              {...(prices ? { prices } : {})}
              {...(panelId ? { panelId } : {})}
              onPanelId={pickPanel}
              busy={busy}
              {...(lang ? {} : { onDirect: openDirect })}
            />
          </Suspense>
        </div>
      )}
      <InlineField
        label="Layout (rows of panels)"
        showLabel
        multiline
        value={sourcePage.layout}
        placeholder="Row 1: one wide panel. Row 2: two equal panels."
        onCommit={(layout) => patch([{ op: 'page', id: sourcePage.id, patch: { layout } }])}
      />
      {drawn && <p className="px-2 text-[11px] leading-snug text-[var(--ds-muted)]">Changing the rows in words marks the page out of date.</p>}
    </section>
  );
  const overlays = knownLayersOf(sourcePage);
  const effectsSection = (
    <section aria-labelledby="pe-effects" className="space-y-2" data-testid="pe-effects">
      <SectionTitle id="pe-effects" icon={<Sparkles className="h-3.5 w-3.5" />}>
        Effects
      </SectionTitle>
      <p className="text-[12px] leading-snug text-[var(--ds-muted)]">
        {artOk ? 'Rain, light, speed lines and sound words over the art. The drawing under them stays as it is.' : 'Effects go over a drawing: draw this page first.'}
      </p>
      <div className="flex min-w-0 flex-wrap gap-2">
        <EffectsButton
          studio={studio}
          page={sourcePage}
          disabled={busy || artBlocked}
          // It opens on the editor's "Where" panel.
          {...(pickedPanel ? { panelId: pickedPanel.id } : {})}
          {...(lang ? { editionLang: lang, sourceName } : {})}
          onSelectLayer={(id) => selectLayers([id])}
        />
      </div>
      {overlays.length > 0 && (
        <ul className="space-y-1" aria-label="Effects on this page">
          {overlays.map((l) => {
            const name = layerWord(l);
            const on = handleLayerId === l.id;
            return (
              <li key={l.id} className="flex min-w-0 items-center gap-1">
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => selectLayers(on ? [] : [l.id])}
                  className={cx('min-h-9 min-w-0 flex-1 truncate px-2.5 text-left text-[12.5px] text-[var(--ds-ink)] coarse:min-h-11', RADIUS_CONTROL, on ? ACCENT_SOFT_BG : 'bg-[var(--ds-well)] hover:bg-[var(--ds-hover)]')}
                >
                  {name}
                </button>
                <IconButton size="sm" label={`Remove ${name.toLowerCase()}`} onClick={() => removeOverlay(l.id, name)}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </IconButton>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
  const qcSection = (
    <>
      {/* QC */}
      {qc && (
        <section aria-labelledby="pe-qc">
          <SectionTitle id="pe-qc" icon={<TriangleAlert className="h-3.5 w-3.5" />} right={<span className="text-[11px] tabular-nums text-[var(--ds-muted)]">match {Math.round((qc.score || 0) * 100)}%</span>}>
            Quality check
          </SectionTitle>
          {issues.length ? (
            <ul className="space-y-1">
              {issues.map((issue, i) => (
                <li key={i} className={cx('flex gap-2 rounded-lg px-2.5 py-1.5 text-[12px] leading-snug text-[var(--ds-ink)]', STATUS_SURFACE.attention)}>
                  <TriangleAlert className={cx('mt-0.5 h-3.5 w-3.5 shrink-0', TONE_TEXT.warning)} aria-hidden />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{issue}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[12px] text-[var(--ds-muted)]">No issues found.</p>
          )}
          {issues.length > 0 && <p className="mt-1.5 text-[11px] text-[var(--ds-muted)]">Tip: describe a fix above, or mark the area and let the AI correct just that.</p>}
          {doc.format.lettering === 'in_art' && qc.textFound && qc.textFound.length > 0 && (
            <p className="mt-2 text-[11.5px] text-[var(--ds-muted)] [overflow-wrap:anywhere]">
              <span className="font-semibold">Text read on the page:</span> {qc.textFound.join(' · ')}
            </p>
          )}
        </section>
      )}

    </>
  );
  const versionsSection = (
    <>
      {/* Versions (VersionStack: use any saved version for free, star, compare) */}
      {drawn && (
        <section ref={versionsRef} aria-labelledby="pe-versions" className="scroll-mt-2">
          <SectionTitle id="pe-versions" icon={<Layers className="h-3.5 w-3.5" />} right={<span className="text-[11px] text-[var(--ds-muted)]">Switching is free</span>}>
            Versions
          </SectionTitle>
          <VersionStack studio={studio} target={target} compact />
        </section>
      )}

    </>
  );
  const filmstripToolsSection = (
    <>
      {layout.filmstrip === 'tools' && (
        <section aria-label="Pages">
          <SectionTitle>Pages</SectionTitle>
          {filmstrip}
        </section>
      )}

    </>
  );
  const reletterButton = overlayLettering && drawn && (
    <GhostButton
      size="sm"
      busy={busyKey === 'reletter'}
      disabled={busy}
      title="Place the balloons again automatically (balloons you moved stay put) — free"
      onClick={() => fire('reletter', () => studio.act({ type: 'relayout_balloons', pageId: sourcePage.id }))}
    >
      <Type className="h-3.5 w-3.5" aria-hidden /> Re-letter
    </GhostButton>
  );
  const letteringStyleSection = (
    <>
      {/* Lettering style (whole comic) */}
      {overlayLettering && (
        <section aria-labelledby="pe-lettering" className="space-y-2">
          <SectionTitle id="pe-lettering" icon={<Type className="h-3.5 w-3.5" />}>
            Lettering
          </SectionTitle>
          {/* A translated edition shows the styles but leaves them to the original language (one line says so). */}
          {/* VIS-5: the styles drawn on this page's own lines over its art; hold, rest on one (300 ms) or hold Space to try
              it on the page itself (no op; letting go reverts), tap to choose it. */}
          <PresetGallery
            value={doc.letterStyle?.presetId ?? 'classic'}
            onChange={(id) => apply(presetOps(id), LETTERING_STYLE_UNDO)}
            lang={lang ?? doc.format.language}
            disabled={!!lang}
            sample={letterSample}
            onPreview={(id) => {
              setLetterTry(id);
              if (id) announce(`Trying ${LETTERING_PRESETS[id as keyof typeof LETTERING_PRESETS]?.name ?? 'a style'} on page ${sourcePage.n}. Let go to go back.`);
            }}
          />
          {lang && <p className="px-1 text-[12px] leading-snug text-[var(--ds-muted)]">{EDITION_LETTERING_NOTE}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <GhostButton
              size="xs"
              disabled={!hasLetteringOverrides(doc)}
              onClick={() => apply(resetAllLetteringOps(doc), { label: 'Reset balloon styles' })}
              title="Remove every per-balloon and per-speaker style so the whole comic follows the chosen style"
            >
              <RotateCcw className="h-3 w-3" aria-hidden /> Reset all balloon styles
            </GhostButton>
            {placementInTools && placementButton}
            {reletterButton}
          </div>
        </section>
      )}

    </>
  );
  const scriptSection = (
    <>
      {/* Script (full) */}
      <section aria-labelledby="pe-script" className="space-y-2">
        <SectionTitle id="pe-script" icon={<MessageSquare className="h-3.5 w-3.5" />}>
          Script
        </SectionTitle>
        {/* Pro's Properties stand in place of the comic's lettering styles, where this button is in Easy. */}
        {docked && partInspector && reletterButton && <div className="flex">{reletterButton}</div>}
        <InlineField
          label="Page summary"
          showLabel
          multiline
          value={sourcePage.summary}
          onCommit={(summary) => patch([{ op: 'page', id: sourcePage.id, patch: { summary } }])}
        />
        {/* PUB-4: the creator's note for readers under this page ("Behind the pages"; published with the Extras' notes). */}
        <InlineField
          label="Note for readers"
          showLabel
          multiline
          value={sourcePage.readerNote ?? ''}
          placeholder="A line about how this page came to be (up to 280 letters)"
          onCommit={(note) => patch([{ op: 'page', id: sourcePage.id, patch: { readerNote: note.trim() ? note.slice(0, 280) : '' } }])}
        />
        <p className="px-2 text-[11px] leading-snug text-[var(--ds-muted)]">
          {overlayLettering
            ? 'Dialogue edits update the balloons instantly — no redraw needed. Layout and action edits mark the page out of date.'
            : 'Lettering is drawn into the art on this comic: any script change marks the page out of date until you re-render.'}
          {lang && ` The ${languageLabel(lang)} lines under each line are this edition’s translation (free to edit).`}
        </p>
        {lang && (
          <button
            type="button"
            onClick={() => closeEditorTo('languages')}
            className="tap-target inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-medium text-[var(--ds-accent)] hover:bg-[var(--ds-accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-ring)]"
          >
            <Languages className="h-3.5 w-3.5" aria-hidden /> Review every {languageLabel(lang)} line
          </button>
        )}
        <div className="space-y-2">
          {sourcePage.panels.map((panel) => (
            <PanelEditor
              key={panel.id}
              doc={doc}
              page={sourcePage}
              panel={panel}
              selectedLine={selectedLine}
              onSelectLine={selectFromTools}
              patch={patch}
              edition={lang ? { lang, texts: editionTexts, onCommit: onEditionText } : undefined}
              onDirect={openDirect}
            />
          ))}
        </div>
      </section>
    </>
  );
  // Docked in the aside the panel stays while the menu or the text editor is up (it is in the page flow, under neither);
  // every layered presentation waits for them (inspectorOpen).
  const inspectorEl = (inspectorAt === 'aside' ? selectionHoldsPanel : inspectorOpen) && !partInspector && (
    <div ref={inspectorHostRef} className="contents">
      <LetteringInspector
        doc={vDoc}
        page={page}
        lineIds={selection.ids}
        plans={plans}
        placements={placements}
        H={H}
        apply={apply}
        onEditText={(id) => {
          selection.select(id);
          startEditing(id);
        }}
        onAskAI={(text) => {
          const message = `(about the selected balloon${selection.ids.length > 1 ? 's' : ''}) ${text}`;
          void keepRefusedInComposer(studio.send(message, { focus: 'selection' }), message);
        }}
        onDeselect={selection.clear}
        editionLang={lang}
        mode={viewMode}
        onModeChange={setViewMode}
        canPro={canPro}
        anchor={inspectorAt === 'floating' ? anchor : null}
        avoid={inspectorAt === 'floating' ? pageRect : null}
        compact={inspectorAt === 'sheet'}
        docked={inspectorAt === 'aside' ? 'aside' : undefined}
        // A tablet's sheet stands on the collapsed tools handle (the handle stays in view under it).
        sheetBottom={inspectorAt === 'sheet' && toolsCollapsible ? TOOLS_HANDLE_CSS : undefined}
        maxHeight={inspectorMaxH}
        bounds={inspectorBounds}
        panelRef={inspectorPanelRef}
        onClose={closeInspector}
        // PE-INSPECT: with the Pro editor flag on, the floating and sheet inspector gets the kind row, keys 1-6, the
        // typed fields and Copy / Paste style; its Pro half loads lazily the first time (lettering/pro/proExtras).
        proEdit={pro.on}
      />
    </div>
  );
  // Docked in the aside, the panel leads the Page tools in place of the comic's lettering styles (they come back on
  // deselect); every other presentation is a layer of the layout.
  const inspector = inspectorAt === 'aside' ? null : inspectorEl;
  const asideInspector = inspectorAt === 'aside' && inspectorEl ? inspectorEl : null;

  const toolsContent = (
    <>
      {area === 'layout' && layoutSection}
      {area === 'pictures' && (
        <>
          {aiSection}
          {actionsSection}
          {qcSection}
          {versionsSection}
        </>
      )}
      {area === 'words' && (
        <>
          {asideInspector || letteringStyleSection}
          {scriptSection}
        </>
      )}
      {area === 'effects' && effectsSection}
      {/* A page not drawn yet is drawn from any mode, at the same price. */}
      {area !== 'pictures' && !drawn && actionsSection}
      {filmstripToolsSection}
      {pro.pro && phone && pro.coach.all.length > 0 && !pro.coach.open && (
        <button type="button" data-testid="pro-tips-again" onClick={pro.coach.reopen} className={cx('tap-target self-start px-2 py-1 text-[12px] font-semibold text-[var(--ds-ink)] underline decoration-[var(--ds-hairline)] underline-offset-2 hover:bg-[var(--ds-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ds-ring)] coarse:min-h-11', RADIUS_CONTROL)}>
          Show the Pro tips again
        </button>
      )}
    </>
  );


  const menuLine = menu ? page.panels.flatMap((p) => p.lines).find((l) => l.id === menu.lineId) : undefined;
  const contextMenu = (
    <>
      {menu && <ContextMenuSheet open onClose={() => setMenu(null)} label={menuLine ? `${LINE_KIND_LABEL[menuLine.kind]} balloon` : 'Balloon'} items={menuItems(menu.lineId)} at={menu.at} />}
      {/* One panel's own sheet: opened from Pictures ("Fix panel 2") and from the script in Words. */}
      {directPanelId && (
        <Suspense fallback={null}>
          <PanelSheet open onClose={closeDirect} studio={studio} pageId={sourcePage.id} panelId={directPanelId} anchorRef={directAnchor} edition={!!lang} {...(directTab ? { initialTab: directTab } : {})} />
        </Suspense>
      )}
    </>
  );

  const toolbar = phone ? (
    <EditorToolbar
      orientation={layout.toolbar === 'rail' ? 'vertical' : 'horizontal'}
      area={area}
      onArea={(next) => {
        onArea(next);
        // The mode's tools come up with it, unless a balloon's own panel holds the foot of the screen.
        // Layout opens at half, so its choices are seen beside the page; a second tap on the mode lifts a peek the same way.
        // (Where the page carries its own handles, `layoutDocks` keeps the sheet away until it is asked for.)
        if (layout.tools === 'sheet' && (next !== area || tools.detent === 'peek')) {
          onTools({ open: true, ...(next === 'layout' || next === area ? { detent: 'half' as const } : {}) });
        }
        setLayoutTools(false);
      }}
      pins={area === 'pictures' ? { on: mode === 'markup' && markKind === 'pin', disabled: !artOk || busy, onToggle: () => changeMode(mode === 'markup' && markKind === 'pin' ? 'move' : 'markup', 'pin') } : null}
      canUndo={!!studio.canUndo}
      canRedo={!!studio.canRedo}
      undoLabel={studio.undoLabel}
      onUndo={undoHere}
      onRedo={redoHere}
      lettering={
        area === 'words' && overlayLettering && artOk
          ? {
              open: trayOpen || inspectorOpen,
              disabled: busy,
              attention,
              onToggle: () => {
                if (mode !== 'move') changeMode('move');
                // Lettering takes the foot of the screen back from the Layers sheet (the selection's panel shows again).
                if (phoneLayersOpen) {
                  setLayersSheet(false);
                  if (selection.ids.length) return;
                }
                // The panel put away, or waiting on a line picked in the tools: Lettering opens it.
                if (selection.ids.length && (inspectorClosed || toolsPick === selectionKey)) {
                  setInspectorClosed(false);
                  setToolsPick(null);
                  return;
                }
                if (inspectorOpen) {
                  setInspectorClosed(true);
                  return;
                }
                setTrayOpen((v) => !v);
              }
            }
          : null
      }
      tools={{
        open: layout.tools === 'side' ? sideOpen : sheetOpen,
        onToggle: () => {
          if (phoneLayersOpen) setLayersSheet(false);
          // Open only for the panel: putting it away puts the panel away (the side collapses back with it).
          if (layout.tools === 'side') {
            if (sideForInspector && !sideChosen) closeInspector();
            else chooseSide(!sideChosen);
          } else if (compactInspectorOpen) {
            // The lettering sheet is up: put it away and bring the tools back.
            setInspectorClosed(true);
            onTools({ open: true });
          } else {
            if (layoutDocks) setLayoutTools(!sheetOpen);
            onTools({ open: !sheetOpen });
          }
        }
      }}
      layers={
        pro.pro && pro.parts.layers
          ? {
              open: phoneLayersOpen,
              onToggle: () => {
                // One sheet at a time: Layers puts the tools sheet (or side sheet) and the lettering sheet away.
                if (!phoneLayersOpen) {
                  if (layout.tools === 'side') onTools({ side: false });
                  else onTools({ open: false });
                  setTrayOpen(false);
                }
                setLayersSheet(!phoneLayersOpen);
              }
            }
          : undefined
      }
      tray={
        trayAvailable && trayOpen && !inspectorOpen
          ? {
              addKind,
              onAddKind: chooseAddKind,
              canAdd: !lang,
              onTidy: tidy.length ? () => apply(tidy, { label: 'Tidy balloons' }) : null,
              outsideCount,
              onFixEdges: () => apply(fixSafeAreaOps(vDoc, page, plans, H, placements.balloons), { label: 'Move balloons inside the safe area' }),
              hidden: !lettering,
              onToggleHidden: () => setLettering((v) => !v)
            }
          : null
      }
    />
  ) : null;

  // Tablets: opening the tools from the handle while a balloon's inspector is up puts the inspector away (the selection
  // stays), as the phone toolbar's Tools button does.
  const openTools = (patch: Partial<ToolsState>) => {
    if (selectionCollapsesTools) setInspectorClosed(true);
    onTools({ ...patch, open: true });
  };
  const toolsSheet = (
    <EditorToolsSheet
      presentation={layout.tools}
      open={layout.tools === 'side' ? sideOpen : layout.tools === 'sheet' ? sheetOpen : true}
      onOpenChange={(open) =>
        layout.tools === 'side'
          ? // Hiding a side opened only for the panel closes the panel (the selection stays); it then collapses back.
            !open && sideForInspector && !sideChosen
            ? closeInspector()
            : chooseSide(open)
          : open
            ? openTools({})
            : onTools({ open })
      }
      detent={tools.detent}
      onDetentChange={(detent) => openTools({ detent })}
      avail={body.height}
      dismissible={layout.kind === 'phone'}
      collapsible={toolsCollapsible}
      width={layout.toolsWidth}
      stacked={layout.kind === 'fold-tabletop'}
      padBottom={layout.kind === 'tablet-portrait'}
      header={layout.kind === 'fold-tabletop' ? modeRow : undefined}
    >
      {coach && coachInSide && coachEl}
      {toolsContent}
    </EditorToolsSheet>
  );

  // ── Pro: what the mounted parts get, the rail, the phone Layers sheet and the docked workspace ──
  const panelProps: ProPanelProps = {
    studio,
    doc: vDoc,
    sourceDoc: doc,
    page,
    sourcePage,
    aspect,
    H,
    plans,
    placements,
    selection: { ids: selection.ids, set: selection.set, clear: selection.clear },
    selectLayers,
    apply,
    onEditText: (id) => {
      selection.select(id);
      startEditing(id);
    },
    editionLang: lang,
    mode: viewMode,
    layout: layout.kind,
    presence: studio.presence ?? null,
    footer: PRO_FREE_FOOTER
  };
  const LayersPart = pro.parts.layers;
  const layersSheetEl =
    phoneLayersOpen && LayersPart ? (
      <Suspense fallback={null}>
        <ProLayersSheetLazy onClose={() => setLayersSheet(false)} variant={layout.kind === 'phone-landscape' ? 'side' : 'bottom'} height={phoneLayersH || undefined}>
          <Suspense fallback={null}>
            <LayersPart {...panelProps} />
          </Suspense>
        </ProLayersSheetLazy>
      </Suspense>
    ) : null;
  // The 768 tablet: the tools as a row, with a Layers / Assets toggle for each mounted part (its drawer), and the
  // inspector part in a bottom sheet while something is selected.
  const drawers: ProDrawerId[] = toolRow ? [...(pro.parts.layers ? (['layers'] as const) : []), ...(pro.parts.assets ? (['assets'] as const) : [])] : [];
  const openDrawer = drawer && drawers.includes(drawer) ? drawer : null;
  const toolRowEl = toolRow ? (
    <Suspense fallback={null}>
      <ProToolRowLazy tool={tool} onTool={pro.setTool} tools={pro.tools} disabled={pro.disabled} drawers={drawers} drawer={openDrawer} onDrawer={setDrawer} />
    </Suspense>
  ) : null;
  const tabletPanelsEl =
    toolRow && (openDrawer || tabletInspectorOpen) ? (
      <Suspense fallback={null}>
        <ProTabletPanelsLazy
          parts={pro.parts}
          panelProps={panelProps}
          drawer={openDrawer}
          onDrawer={setDrawer}
          inspector={tabletInspectorOpen}
          inspectorHeight={tabletInspectorH}
          onCloseInspector={() => setInspectorClosed(true)}
        />
      </Suspense>
    ) : null;

  // Desktop / tablet landscape: today's stage + aside (also the docked workspace's stand-in while its chunk loads).
  const desktopLayout = (
    <div ref={layoutRootRef} className="flex min-h-0 min-w-0 flex-1 flex-row overflow-hidden" data-layout={layout.kind}>
      <div ref={bodyRef} className="flex min-h-0 min-w-0 flex-1 flex-col" data-testid="editor-stage">
        {modeRow}
        {stageEl}
        {filmstrip}
      </div>
      {inspector}
      {toolsSheet}
      {contextMenu}
    </div>
  );

  if (docked) {
    return (
      <Suspense fallback={desktopLayout}>
        <ProDockedWorkspaceLazy
          layout={ws}
          rootRef={layoutRootRef}
          bodyRef={bodyRef}
          dockRef={setDockEl}
          tool={tool}
          onTool={pro.setTool}
          tools={pro.tools}
          disabled={pro.disabled}
          parts={pro.parts}
          panelProps={panelProps}
          lead={selectionKey || handleLayerId ? undefined : area === 'layout' ? layoutSection : area === 'effects' ? effectsSection : undefined}
          letteringStyle={letteringStyleSection}
          script={area === 'effects' ? effectsSection : scriptSection}
          ai={
            <>
              {aiSection}
              {actionsSection}
              {qcSection}
              {versionsSection}
            </>
          }
          modeRow={modeRow}
          stage={stageEl}
          filmstrip={filmstrip}
          coach={proCoachEl}
          dockTab={dockTab}
          onDockTab={setDockTab}
          leftTab={leftTab}
          onLeftTab={setLeftTab}
        >
          {inspector}
          {contextMenu}
        </ProDockedWorkspaceLazy>
      </Suspense>
    );
  }

  // ── Layouts ──
  if (layout.kind === 'fold-book' || layout.kind === 'fold-tabletop') {
    const split = layout.split!;
    const rows = split.axis === 'rows';
    return (
      <div
        ref={foldGridRef}
        className="grid min-h-0 min-w-0 flex-1 overflow-hidden"
        style={rows ? { gridTemplateRows: `minmax(0, ${split.first}px) ${split.gap}px minmax(0, 1fr)` } : { gridTemplateColumns: `minmax(0, ${split.first}px) ${split.gap}px minmax(0, 1fr)` }}
        data-layout={layout.kind}
      >
        <div ref={bodyRef} className="flex min-h-0 min-w-0 flex-col" data-testid="editor-stage">
          {!rows && modeRow}
          {stageEl}
          {layout.filmstrip === 'stage' && filmstrip}
        </div>
        <div aria-hidden data-hinge />
        {toolsSheet}
        {inspector}
        {contextMenu}
      </div>
    );
  }

  if (layout.kind === 'phone-landscape') {
    return (
      <div ref={layoutRootRef} className="flex min-h-0 min-w-0 flex-1 flex-row overflow-hidden" data-layout={layout.kind}>
        {toolbar}
        <div ref={bodyRef} className="flex min-h-0 min-w-0 flex-1 flex-col" data-testid="editor-stage">
          {phoneRow}
          {stageEl}
        </div>
        {/* Pro Layers: the rail plus a 320 px side sheet (§2.7), a column beside the stage, never over it. */}
        {layersSheetEl}
        {toolsSheet}
        {inspector}
        {contextMenu}
      </div>
    );
  }

  if (layout.tools === 'sheet') {
    // Phone portrait and tablet portrait: the stage above, the tools sheet resting at its foot.
    return (
      <div ref={layoutRootRef} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden" data-layout={layout.kind}>
        <div ref={bodyRef} className="relative flex min-h-0 min-w-0 flex-1 flex-col" data-testid="editor-stage">
          {toolRowEl}
          {phone ? phoneRow : modeRow}
          {stageEl}
          {toolsSheet}
          {/* Pro sheets at the stage's foot (above the thumb bar; the stage makes room) and the tablet drawer. */}
          {layersSheetEl}
          {tabletPanelsEl}
        </div>
        {toolbar}
        {inspector}
        {contextMenu}
      </div>
    );
  }

  return desktopLayout;
};

const requestAnimationFrameSafe = (fn: () => void) => {
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(() => fn());
  else fn();
};

// ── Shell ────────────────────────────────────────────────────────────────────

export interface PageEditorProps {
  studio: StudioController;
  doc: ComicDoc;
  pageId: string;
  /** The mode it opens in. Left out: the mode of what is already picked on the page, else Layout. */
  initialArea?: EditorArea;
}

export const PageEditor: React.FC<PageEditorProps> = ({ studio, doc, pageId, initialArea }) => {
  const page = findPage(doc, pageId);
  const pages = useMemo(() => [...doc.pages].sort((a, b) => a.n - b.n), [doc.pages]);
  const index = page ? pages.findIndex((p) => p.id === page.id) : -1;
  const prev = index > 0 ? pages[index - 1] : undefined;
  const next = index >= 0 && index < pages.length - 1 ? pages[index + 1] : undefined;
  // Manga / right-to-left books turn the other way: ← goes forward, and the header's arrows swap
  // sides with it (the header swipe already mirrors through swipeTurn).
  const rtl = doc.format.readingDirection === 'rtl';
  const rootRef = useRef<HTMLDivElement>(null);
  /** The page on the stage: where undo and redo from the keys and the Pro top bar play their moment (fn-feel). */
  const momentStage = () => rootRef.current?.querySelector('[data-moment-stage]') ?? null;
  const close = useCallback(() => studio.openPage(null), [studio]);
  const ff = useFormFactor();
  const layout = useMemo(() => editorLayoutFor(ff), [ff]);
  // Survive page turns: the language being edited and where the tools are.
  const [edition, setEdition] = useState<string | null>(null);
  const [tools, setTools] = useState<ToolsState>(() => ({ open: toolsSheetOpenAtStart(readFlag(TOOLS_SHEET_KEY), layout.kind, ff.height, ff.coarse), detent: 'peek', side: true }));
  // Read, never changed: the account keys the editor hint's memory (per account, on this device).
  const { user } = useAuth();
  const account = user?.id ? user.id.toLowerCase() : null;
  const [area, setArea] = useState<EditorArea>(() => initialArea ?? openingArea(studio.selection, pageId));
  const onTools = useCallback((patch: Partial<ToolsState>) => {
    setTools((cur) => {
      const nextState = { ...cur, ...patch };
      if (patch.open !== undefined) writeFlag(TOOLS_SHEET_KEY, patch.open ? 'open' : 'closed');
      return nextState;
    });
  }, []);
  useDialogA11y(true, close);
  useFocusTrap(rootRef, true);
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null);
  // The Pro shell (PE-SHELL): flag, view (D7), tool, coach, shortcut sheet and the mounted parts.
  const phoneLayout = layout.kind === 'phone' || layout.kind === 'phone-landscape';
  const pageArtOk = !!page && hasImage(page.render) && canServeToOwner(page.render.asset);
  const proWs = proWorkspaceFor(layout, ff.width);
  const pro = useProEditor(studio, {
    pageId,
    phone: phoneLayout,
    inArt: doc.format.lettering !== 'overlay',
    markupOff: pageArtOk ? undefined : 'Mark up needs a drawing: render this page first.',
    workspace: proWs.kind,
    // LAY-3: the Frames tool (F) only where the page offers Layout mode.
    frames: layoutModeOf(doc, page, studio.caps).on
  });
  const [stageZoom, setStageZoom] = useState(1);
  // Flag on: warm the Pro view's chunks in the background, so the first switch is instant. Flag off: never.
  useEffect(() => {
    if (pro.on) preloadProShell();
  }, [pro.on]);
  // An overlay selected (the arrow fix): load the nudge before the first arrow press.
  const layerSelected = (studio.selection?.layerIds?.length ?? 0) > 0;
  useEffect(() => {
    if (layerSelected) void loadOverlayNudge();
  }, [layerSelected]);
  // Tool keys work where the rail is (docked or the tablet tool row), never on phones.
  const keyTools = useMemo(() => new Set<ProTool>(pro.pro && proWs.kind !== 'phone' ? pro.tools : []), [pro.pro, proWs.kind, pro.tools]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isEditableTarget(e.target)) return;
      // Undo / redo (⌘Z, ⇧⌘Z, Ctrl+Y) — lettering, script and balloon edits.
      const mod = e.metaKey || e.ctrlKey;
      if (mod && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault();
        if (e.shiftKey) studio.redo?.(momentStage());
        else studio.undo?.(momentStage());
        return;
      }
      if (mod && !e.altKey && (e.key === 'y' || e.key === 'Y')) {
        e.preventDefault();
        studio.redo?.(momentStage());
        return;
      }
      // The Pro shell's keys (flag on): Shift+P, ?, and in Pro the tool keys.
      const shortcut = shellShortcut(e, { flag: pro.on, pro: pro.pro, tools: keyTools });
      if (shortcut?.kind === 'toggle-mode') {
        e.preventDefault();
        pro.toggleView();
        return;
      }
      if (shortcut?.kind === 'help') {
        e.preventDefault();
        pro.help.toggle();
        return;
      }
      if (shortcut?.kind === 'tool') {
        if (!pro.disabled[shortcut.tool]) {
          e.preventDefault();
          pro.setTool(shortcut.tool);
        }
        return;
      }
      if (e.altKey || mod) return;
      // An arrow pressed in a sheet or popover over the editor (the Panel sheet's radiogroups) is that dialog's: it never
      // nudges a selection or turns the page from under it.
      if (fromOtherDialog(e.target, rootRef.current)) return;
      // Never turn the page while anything on it is selected (graft 4): balloons, overlays or panels. A selected
      // overlay is nudged instead (one engine move per press; a run of presses is one undo entry).
      const sel = studio.selection;
      if (selectionHoldsArrows(sel)) {
        const dirs: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
        const d = dirs[e.key];
        const layerIds = sel?.layerIds ?? [];
        const on = page && sel && sel.pageId === page.id ? page : undefined;
        if (d && on && layerIds.length) {
          e.preventDefault();
          const big = e.shiftKey;
          const nudge = (m: NonNullable<ReturnType<typeof overlayNudgeNow>>) => {
            const { ops, label } = m.overlayNudgeOps(doc, on, layerIds, d[0], d[1], big);
            if (ops.length) void studio.patch(ops, { undo: true, label, coalesce: `layer:move:${on.id}:${layerIds.join(',')}` });
          };
          // The nudge module loads when an overlay is selected; a press before it is in waits for it.
          const now = overlayNudgeNow();
          if (now) nudge(now);
          else void loadOverlayNudge().then((m) => m && nudge(m));
        }
        return;
      }
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const forward = (e.key === 'ArrowRight') !== rtl;
      const to = forward ? next : prev;
      if (!to) return;
      e.preventDefault();
      studio.openPage(to.id);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [prev, next, studio, rtl, pro, keyTools, page, doc]);

  if (!page) return null;
  const status = pageVisualStatus(doc, page);

  // Phones: a horizontal swipe on the header turns the page (the stage pans and zooms instead).
  const headerSwipe = layout.fullBleed
    ? {
        onPointerDown: (e: React.PointerEvent) => {
          if (e.pointerType === 'mouse') return;
          swipe.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
        },
        onPointerUp: (e: React.PointerEvent) => {
          const s = swipe.current;
          swipe.current = null;
          if (!s || s.id !== e.pointerId) return;
          const to = turnTarget(pages, page.id, swipeTurn(e.clientX - s.x, e.clientY - s.y, rtl));
          if (to) studio.openPage(to.id);
        },
        onPointerCancel: () => {
          swipe.current = null;
        }
      }
    : {};

  // The arrow points the way the page turns: in a right-to-left book "Next" sits on the left.
  const prevButton = (
    <IconButton label="Previous page" disabled={!prev} onClick={() => prev && studio.openPage(prev.id)}>
      {rtl ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
    </IconButton>
  );
  const nextButton = (
    <IconButton label="Next page" disabled={!next} onClick={() => next && studio.openPage(next.id)}>
      {rtl ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
    </IconButton>
  );

  return (
    <ModalPortal>
      <div
        className={
          pro.on
            ? // Flag on: the editor's layer and its backdrop come from the ladder and the recipes (§2.7 chrome rules).
              cx('fixed inset-x-0 top-0 h-[var(--app-h,100dvh)]', Z.editor, layout.fullBleed ? 'bg-[var(--ds-canvas)]' : cx(SCRIM, 'p-4'))
            : cx('fixed inset-x-0 top-0 z-[70] h-[var(--app-h,100dvh)]', layout.fullBleed ? 'bg-[var(--ds-canvas)]' : 'bg-black/45 p-4 backdrop-blur-sm')
        }
        onPointerDown={layout.fullBleed ? undefined : (e) => e.target === e.currentTarget && close()}
        data-editor-layout={layout.kind}
      >
        <div
          ref={rootRef}
          role="dialog"
          aria-modal="true"
          aria-label={`Page ${page.n} editor`}
          tabIndex={-1}
          className={
            pro.on
              ? cx('flex h-full w-full flex-col overflow-hidden bg-[var(--ds-canvas)] focus:outline-none', !layout.fullBleed && OVERLAY)
              : cx('flex h-full w-full flex-col overflow-hidden bg-[var(--ds-canvas)] shadow-2xl focus:outline-none', !layout.fullBleed && 'rounded-2xl border border-[var(--ds-hairline)]')
          }
          style={
            layout.fullBleed
              ? {
                  paddingTop: 'var(--sa-top, 0px)',
                  paddingLeft: 'var(--sa-left, 0px)',
                  // The side sheet pads the right inset itself (its tab hugs the edge).
                  paddingRight: layout.tools === 'side' ? undefined : 'var(--sa-right, 0px)',
                  // The bottom toolbar (phones) and the tools sheet (tablet portrait) pad the home indicator themselves.
                  paddingBottom: layout.kind === 'phone' || layout.kind === 'tablet-portrait' ? undefined : 'var(--sa-bottom-eff, 0px)'
                }
              : undefined
          }
        >
          <header
            className={cx('flex shrink-0 select-none items-center gap-2 border-b border-[var(--ds-hairline)] bg-[var(--ds-surface-strong)] px-2 py-1.5 sm:px-3 sm:py-2', layout.fullBleed && 'touch-pan-y')}
            // Landscape phones: the dialog leaves the right inset to the side sheet (its tab hugs the edge),
            // so the header pads the notch itself — "Close editor" never sits under it.
            style={layout.fullBleed && layout.tools === 'side' ? { paddingRight: 'calc(var(--sa-right, 0px) + 0.75rem)' } : undefined}
            {...headerSwipe}
            data-testid="editor-header"
          >
            {rtl ? nextButton : prevButton}
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2 overflow-hidden">
                {/* Flag on, phones: the header also holds the Easy | Pro switch. "Page n" always reads in full (shrink-0);
                    "of n" is read, not shown, and the status chip folds to its dot with its words for a screen reader. */}
                <h2 className={pro.on && !phoneLayout ? 'min-w-0 truncate whitespace-nowrap text-[14px] font-semibold text-[var(--ds-ink)]' : 'shrink-0 whitespace-nowrap text-[14px] font-semibold text-[var(--ds-ink)]'}>
                  Page {page.n}{' '}
                  <span className={pro.on && phoneLayout ? 'sr-only' : 'font-normal text-[var(--ds-muted)]'}>of {pages.length}</span>
                </h2>
                {pro.on && phoneLayout ? (
                  <span className="inline-flex shrink-0 items-center" data-testid="editor-status-dot" data-status={status}>
                    {/* Still, not pulsing (declutter DC-0: the pulse guard admits no new raw pulse; the art's own overlay
                        already says it is drawing). */}
                    <span aria-hidden className={cx('h-2 w-2 rounded-full', HEADER_STATUS_DOT[status])} />
                    <span className="sr-only">
                      <StatusChip status={status} label={status === 'stale' ? 'Out of date' : undefined} />
                    </span>
                  </span>
                ) : (
                  <StatusChip status={status} label={status === 'stale' ? 'Out of date' : undefined} className="min-w-0" />
                )}
              </div>
              {page.summary && <p className="truncate text-[12px] text-[var(--ds-muted)]">{page.summary}</p>}
            </div>
            {rtl ? prevButton : nextButton}
            {pro.on &&
              (proWs.kind === 'phone' ? (
                // Phones: the switch only (the header has no room for more at 320 px), on the Easy path's own module.
                <ProModeSwitch value={pro.view} onChange={pro.setView} canPro={pro.canPro} />
              ) : (
                // Larger layouts: the Pro top bar (lazy); the switch stands in for it while it loads.
                <Suspense fallback={<ProModeSwitch value={pro.view} onChange={pro.setView} canPro={pro.canPro} />}>
                  <ProTopBarLazy
                    mode={pro.view}
                    onModeChange={pro.setView}
                    canPro={pro.canPro}
                    variant={proWs.kind === 'docked' ? 'full' : 'tablet'}
                    canUndo={!!studio.canUndo}
                    canRedo={!!studio.canRedo}
                    undoLabel={studio.undoLabel}
                    onUndo={() => studio.undo?.(momentStage())}
                    onRedo={() => studio.redo?.(momentStage())}
                    zoom={stageZoom}
                    helpOpen={pro.help.open}
                    onHelp={pro.help.toggle}
                  />
                </Suspense>
              ))}
            <IconButton label="Close editor" onClick={close}>
              <X className="h-4 w-4" />
            </IconButton>
          </header>
          <EditorBody
            key={page.id}
            studio={studio}
            doc={doc}
            page={page}
            layout={layout}
            edition={edition}
            onEdition={setEdition}
            tools={tools}
            onTools={onTools}
            area={area}
            onArea={setArea}
            pro={pro}
            onZoom={pro.on ? setStageZoom : undefined}
            account={account}
          />
          {pro.help.open && (
            <Suspense fallback={null}>
              <ShortcutSheetLazy
                onClose={pro.help.close}
                onTips={
                  pro.coach.all.length
                    ? () => {
                        pro.coach.reopen();
                        pro.help.close();
                      }
                    : undefined
                }
              />
            </Suspense>
          )}
        </div>
      </div>
    </ModalPortal>
  );
};
