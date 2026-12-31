// Director tool-group registry (contract §12.1; created in wave 0 by P0-B, FROZEN in wave 1).
//
// Every feature group is listed here exactly once. Core tools stay in ../tools.ts
// (buildDirectorTools); director.ts merges core + the active groups per turn with
// buildTurnToolset(), sorted by priority and trimmed to MAX_TOOLS_PER_TURN.

import { createKeyedRegistry, type ToolGroup } from '../extensions.js';
import { breakdownToolGroup } from './breakdown.js';
import { i18nToolGroup } from './i18n.js';
import { letteringToolGroup } from './lettering.js';
import { libraryToolGroup } from './library.js';
import { modelsToolGroup } from './models.js';
import { publishToolGroup } from './publish.js';
import { readerToolGroup } from './reader.js';
import { refsToolGroup } from './refs.js';
import { researchToolGroup } from './research.js';
import { safetyToolGroup } from './safety.js';
import { styleToolGroup } from './style.js';
import { timelineToolGroup } from './timeline.js';
// --- history (versions plan §9): undo_last, whenever there is work of the Director's to undo. ---
import { historyToolGroup } from './history.js';
import { layoutToolGroup } from './layout.js';
// --- Release 5 (direct): fn-effects' free effects and sound words. ---
import { effectsToolGroup } from './effects.js';
import { directToolGroup } from './direct.js';
// --- Release 5 (direct, dr-eye): look_at_pages and set_continuity. ---
import { lookToolGroup } from './look.js';
// --- Structure by conversation: edit_structure, on every book with pages. ---
import { structureToolGroup } from './structure.js';
// --- Reshape the book: reshape_book (another format or length). ---
import { reshapeToolGroup } from './reshape.js';
// --- A book with all its parts: set_book and set_cover_words, and the BOOK PARTS line on every turn. ---
import { bookToolGroup } from './bookWords.js';
// --- Ship 2 (pro plan §4.7; K2b stub, B10 replaces it). Listed only once its package enables it. ---
import { consistencyToolGroup, consistencyToolGroupEnabled } from './consistency.js';

const registry = createKeyedRegistry<ToolGroup>({
  what: 'tool group',
  keyOf: (g) => g.id,
  reserved: new Set(['core']),
  lists: () => [
    [
      structureToolGroup,
      safetyToolGroup,
      breakdownToolGroup,
      refsToolGroup,
      letteringToolGroup,
      timelineToolGroup,
      publishToolGroup,
      i18nToolGroup,
      libraryToolGroup,
      readerToolGroup,
      modelsToolGroup,
      researchToolGroup,
      styleToolGroup,
      // Release 4 (layouts): fix_panel now; later layout tools join the same group behind its one `when` regex.
      layoutToolGroup,
      // Release 5 (direct): add_effect, remove_effects, add_sound_word, behind the group's one `when` (EFFECT_HINT_RE).
      effectsToolGroup,
      directToolGroup, // Release 5 (direct, VIS-5): direct_panel, redraw_changes
      lookToolGroup, // Release 5 (direct, dr-eye): look_at_pages, set_continuity
      reshapeToolGroup, // Reshape the book: reshape_book, behind the group's one `when` (RESHAPE_HINT_RE)
      bookToolGroup, // A book with all its parts: set_book, set_cover_words
      historyToolGroup,
      ...(consistencyToolGroupEnabled() ? [consistencyToolGroup] : [])
    ]
  ]
});

/** Feature tool groups in registration order (filled at load, or lazily on first use). */
export const TOOL_GROUPS: ToolGroup[] = [];

/** The registered feature groups (use this rather than reading TOOL_GROUPS during module init). */
export function toolGroups(): ToolGroup[] {
  registry.ensure();
  if (TOOL_GROUPS.length !== Object.keys(registry.table).length) TOOL_GROUPS.splice(0, TOOL_GROUPS.length, ...Object.values(registry.table));
  return TOOL_GROUPS;
}

/** One group by id (undefined for 'core' and unknown ids). */
export const toolGroupById = (id: string): ToolGroup | undefined => registry.get(id);

try {
  toolGroups();
} catch (err) {
  if (!(err instanceof ReferenceError)) throw err;
}
