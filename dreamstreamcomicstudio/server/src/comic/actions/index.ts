// Feature action registry (contract §12.1; created in wave 0 by P0-B, FROZEN in wave 1).
//
// jobs.ts startAction() dispatches every non-core StudioAction type through here. Core
// actions (the five image spends, the page re-check, gates, styles, plan, patch, restore, relayout, cancel)
// stay in jobs.ts and can never be registered by a feature.

import { NON_SPEND_ACTION_TYPES, SPEND_ACTION_TYPES } from '../../../../shared/comic/ops.js';
import { createKeyedRegistry, type ActionHandler } from '../extensions.js';
import { BREAKDOWN_ACTIONS } from './breakdown.js';
import { I18N_ACTIONS } from './i18n.js';
import { LIBRARY_ACTIONS } from './library.js';
import { MODELS_ACTIONS } from './models.js';
import { PUBLISH_ACTIONS } from './publish.js';
import { REFS_ACTIONS } from './refs.js';
import { SAFETY_ACTIONS } from './safety.js';
import { TIMELINE_ACTIONS } from './timeline.js';
// --- history (versions plan §3.3; H0 stubs, H3 and H7 replace them) ---
import { HISTORY_ACTIONS } from './history.js';
import { HISTORY_ALTERNATIVE_ACTIONS } from './historyAlternatives.js';
// --- Ship 2 (pro plan §5.3; K2b stubs: B2 panels, B7 consistency, B8 panelFix + editor replace them in place) ---
import { CONSISTENCY_ACTIONS } from './consistency.js';
import { EDITOR_ACTIONS } from './editor.js';
import { PANEL_FIX_ACTIONS } from './panelFix.js';
import { PANELS_ACTIONS } from './panels.js';
// --- live agent (agent-editor plan §3 A3; K3 stub, A3 CONFLICT replaces it in place) ---
import { CONFLICT_ACTIONS } from './conflict.js';
// --- Director drafts (comic-studio-v4.md, Draft it for me): "Not now" on the chat's draft offer ---
import { DRAFT_OFFER_ACTIONS } from './draftOffer.js';
import { FINISHING_ACTIONS } from './finishing.js';
import { QUESTION_ACTIONS } from './questions.js';
import { PICK_OPTION_ACTIONS } from './pickOption.js';
// --- Handmade Books: free cleanup, the child's cover adopted as is, composer photos into the book ---
import { HANDMADE_ACTIONS } from './handmade.js';
// --- Plan of work (live-agent.md § Plan of work): approve, "Not now" and Resume on the work_plan card ---
import { WORK_PLAN_ACTIONS } from './workPlan.js';
// --- Your drawings lead (style-from-drawings.md): the paid style read, a direct ask or a plan row ---
import { STYLE_ACTIONS } from './style.js';
// --- Releases (PUB-1): a cover cut from a picture in the book, and its Undo (software only, free) ---
import { RELEASE_ACTIONS } from './release.js';
// --- dr-eye: the NOTICED line's Not now / Don't mention again ---
import { NOTE_QUIET_ACTIONS } from './noteQuiet.js';
// --- Table read (table-read.md): the cast records the script after Approve; lines again; a voice picked ---
import { TABLE_READ_ACTIONS } from './tableRead.js';
// --- Outages (dr-resume): "Wait and retry" / "Don't retry" on an outage card (free; stamps the card's wait) ---
import { OUTAGE_WAIT_ACTIONS } from './outageWait.js';

/**
 * Ship 2 (pro plan §5.3): a Ship 2 action joins the registries once shared/comic/doc.ts names it among the StudioAction
 * types (SPEND_ACTION_TYPES / NON_SPEND_ACTION_TYPES; K2b wave note) — the moment a client may send it. Until then
 * jobs.ts dispatches the same handlers itself for server-started actions (startAction), and the registries are exactly
 * what they were.
 */
const knownActionType = (type: string): boolean => SPEND_ACTION_TYPES.has(type) || NON_SPEND_ACTION_TYPES.has(type);

/** Built-in actions reserved from feature registration. jobs.ts handles the ordinary jobs.
 *  The authenticated stream route owns the draft reservation, takeover and cancellation. */
export const CORE_ACTION_TYPES: ReadonlySet<string> = new Set([
  'render_style_options', 'render_sheets', 'render_pages', 'edit_page', 'render_cover',
  'approve_gate', 'decline_gate', 'pick_style', 'plan_pages', 'restore_plan', 'approve_plan', 'patch', 'restore_render',
  'relayout_balloons', 'recheck_page', 'cancel',
  'start_director_draft', 'take_over_director_draft',
  ...['fix_panel'].filter(knownActionType)
]);

/** The Ship 2 feature handlers (stubs until B2, B7, B8 replace them), listed once their types are known. */
const SHIP2_ACTIONS = (): ActionHandler[] => [...PANELS_ACTIONS, ...CONSISTENCY_ACTIONS, ...EDITOR_ACTIONS, ...PANEL_FIX_ACTIONS].filter((h) => knownActionType(h.type));

const registry = createKeyedRegistry<ActionHandler>({
  what: 'action',
  keyOf: (h) => h.type,
  reserved: CORE_ACTION_TYPES,
  lists: () => [
    TIMELINE_ACTIONS,
    BREAKDOWN_ACTIONS,
    SAFETY_ACTIONS,
    PUBLISH_ACTIONS,
    I18N_ACTIONS,
    REFS_ACTIONS,
    LIBRARY_ACTIONS,
    MODELS_ACTIONS,
    HISTORY_ACTIONS,
    HISTORY_ALTERNATIVE_ACTIONS,
    SHIP2_ACTIONS(),
    CONFLICT_ACTIONS,
    DRAFT_OFFER_ACTIONS,
    FINISHING_ACTIONS,
    QUESTION_ACTIONS,
    PICK_OPTION_ACTIONS,
    HANDMADE_ACTIONS,
    WORK_PLAN_ACTIONS,
    STYLE_ACTIONS,
    RELEASE_ACTIONS,
    NOTE_QUIET_ACTIONS,
    TABLE_READ_ACTIONS,
    OUTAGE_WAIT_ACTIONS
  ]
});

/** type → handler for every feature action (null-prototype object). */
export const ACTION_HANDLERS: Record<string, ActionHandler> = registry.table;

/** The handler for a feature action type, or undefined (core and unknown types). Prototype-safe. */
export const actionHandlerFor = (type: string): ActionHandler | undefined => registry.get(type);
