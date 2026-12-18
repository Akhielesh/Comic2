// The Magic row (VIS-1; docs/features/direct.md): four deterministic one-tap changes for a panel in the big-picture
// Panel sheet. Every chip is an action (never a question) and each is one free edit through directEdit. Pure.

import type { ComicDoc, Page, Panel } from '../doc.js';
import { castKindOf } from '../doc.js';
import type { DirectChange } from './ops.js';
import { moodIdOfValue, shotStep } from './vocab.js';

export interface MagicChip {
  id: 'zoom_in' | 'zoom_out' | 'night' | 'day' | 'funny' | 'happy' | 'golden' | 'spooky' | 'foggy';
  /** At most two words. */
  label: string;
  change: DirectChange;
}

/**
 * Four chips for this panel, always the same for the same panel: a camera step (Zoom in, or Zoom out when it is already
 * as close as it goes), a light (Night time, or Sunny day when it is already night), a face for the first person in it
 * (Funny face, or Big smile once they laugh), and one more light it does not have yet (golden, then spooky, then
 * foggy). A panel with nobody in it gets the camera and two lights. No chip ever repeats what the panel already is.
 */
export function nextTweaksFor(doc: Pick<ComicDoc, 'cast'>, _page: Pick<Page, 'id'>, panel: Panel): MagicChip[] {
  const out: MagicChip[] = [];
  const closer = shotStep(panel.shot, 1);
  out.push(closer ? { id: 'zoom_in', label: 'Zoom in', change: { kind: 'shot', shot: closer } } : { id: 'zoom_out', label: 'Zoom out', change: { kind: 'shot', shot: shotStep(panel.shot, -1) ?? 'medium' } });
  const mood = moodIdOfValue(panel.mood);
  out.push(mood === 'night' ? { id: 'day', label: 'Sunny day', change: { kind: 'mood', mood: 'daylight' } } : { id: 'night', label: 'Night time', change: { kind: 'mood', mood: 'night' } });
  const first = panel.castIds.find((id) => {
    const c = doc.cast.find((x) => x.id === id);
    return !!c && castKindOf(c) !== 'object';
  });
  if (first) {
    const laughing = panel.direction?.cast?.[first]?.expression === 'laughing';
    out.push(laughing ? { id: 'happy', label: 'Big smile', change: { kind: 'face', castId: first, face: 'happy' } } : { id: 'funny', label: 'Funny face', change: { kind: 'face', castId: first, face: 'laughing' } });
  }
  const more: MagicChip[] = [
    { id: 'golden', label: 'Golden light', change: { kind: 'mood', mood: 'golden' } },
    { id: 'spooky', label: 'Spooky', change: { kind: 'mood', mood: 'spooky' } },
    { id: 'foggy', label: 'Foggy', change: { kind: 'mood', mood: 'fog' } }
  ];
  const extra = more.find((c) => c.change.kind === 'mood' && c.change.mood !== mood);
  if (extra) out.push(extra);
  return out.slice(0, 4);
}

// ── Point and say (VIS-3): what a pin offers before anything is typed ──────────

/** One suggestion under a pin: a label and the words it puts in the line (trailing space: the person finishes it). */
export interface PinChip {
  id: 'face' | 'clothes' | 'remove' | 'add' | 'colour' | 'bigger' | 'new_colour' | 'take_away' | 'add_a';
  label: string;
  text: string;
}

/** What is under a pin, from the page check's head marks: a person when a drawn head is inside (or at) its circle. */
export const pinOnPerson = (page: Pick<Page, 'render' | 'panels'>, pin: { x: number; y: number; r?: number; panelId?: string }): boolean => {
  const heads = page.render.qc?.heads ?? [];
  const r = (pin.r ?? 0.06) * 1.4;
  const panelN = pin.panelId ? page.panels.find((p) => p.id === pin.panelId)?.n : undefined;
  return heads.some((h) => (panelN === undefined || h.panel === panelN) && Math.hypot(h.head.x - pin.x, h.head.y - pin.y) <= r);
};

/**
 * Three or four suggestions at $0 from what is under the pin. On a person: New face, New clothes, Take away; on the
 * background: Add something, Change colour, Take away. Kids get four big ones: Bigger, New colour, Take away, Add a…
 */
export function pinSuggestions(page: Pick<Page, 'render' | 'panels'>, pin: { x: number; y: number; r?: number; panelId?: string }, opts: { kid?: boolean } = {}): PinChip[] {
  if (opts.kid) {
    return [
      { id: 'bigger', label: 'Bigger', text: 'Make it bigger' },
      { id: 'new_colour', label: 'New colour', text: 'Make it ' },
      { id: 'take_away', label: 'Take away', text: 'Take it away' },
      { id: 'add_a', label: 'Add a…', text: 'Add a ' }
    ];
  }
  if (pinOnPerson(page, pin)) {
    return [
      { id: 'face', label: 'New face', text: 'Change the face to look ' },
      { id: 'clothes', label: 'New clothes', text: 'Change the clothes to ' },
      { id: 'remove', label: 'Take away', text: 'Remove this person' }
    ];
  }
  return [
    { id: 'add', label: 'Add something', text: 'Add ' },
    { id: 'colour', label: 'Change colour', text: 'Make it ' },
    { id: 'remove', label: 'Take away', text: 'Remove this' }
  ];
}
