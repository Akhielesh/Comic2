// "Redraw panel N" without typing (VIS-1; docs/features/direct.md). Pure.
//
// compileChangeInstruction turns what changed in a drawn panel since it was drawn (staleReasons, shared/comic/anchors.ts)
// into the words a one-panel redraw sends (fix_panel mode 'redraw'; the server's line reads "Draw panel N in Image 1 …
// again as a new take of the same moment: <these words>"): the camera, the light, who is in it and how they act, using
// the vocabulary's checkable words where the person picked a tile. redrawPicks names the same changes as pick ids, which
// the redraw carries so the server knows it drew the panel's plan (and the panel counts as up to date afterwards).

import { findPlace, type ComicDoc, type Page, type Panel } from '../doc.js';
import { directionPhrases, drawnCastIds } from '../directions.js';
import { staleReasons, type StaleReason } from '../anchors.js';
import { angleIdOfValue, angleOf, faceIdOfWords, gazeIdOfWords, moodIdOfValue, moodOf, poseIdOfWords, PICKS_MAX, shotOf } from './vocab.js';

/** The longest instruction a redraw sends (the server bounds it again). */
export const CHANGE_INSTRUCTION_MAX = 1200;

const clean = (s: string | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();
const nameOf = (doc: Pick<ComicDoc, 'cast'>, id: string): string => clean(doc.cast.find((c) => c.id === id)?.name) || 'someone';
const list = (items: string[]): string => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** What changed in this panel since the page was drawn (the page's reasons for this panel only). */
export const panelReasons = (doc: ComicDoc, page: Page, panel: Panel): StaleReason[] => staleReasons(doc, page).filter((r) => r.panelId === panel.id);

/** The camera in checkable words: "CLOSE-UP: head and shoulders fill the panel. FROM BELOW: …". */
export const cameraWords = (panel: Pick<Panel, 'shot' | 'angle' | 'direction'>): string => {
  const shot = shotOf(panel.shot);
  const angleId = angleIdOfValue(panel.angle);
  const angle = angleId ? angleOf(angleId)?.check : clean(panel.angle) ? `Camera angle: ${clean(panel.angle)}` : '';
  const lens = panel.direction?.lens ? `${panel.direction.lens} lens` : '';
  return [shot?.check ?? '', angle ?? '', lens].filter(Boolean).join('. ');
};

/** The light in checkable words, or the mood as written. */
export const lightWords = (panel: Pick<Panel, 'mood'>): string => {
  const id = moodIdOfValue(panel.mood);
  if (id) return moodOf(id)!.check;
  return clean(panel.mood) ? `Light and mood: ${clean(panel.mood)}` : '';
};

/** Who is in the panel and how they act ("MAYA (left, foreground): laughing, running"), from the panel's direction. */
const peopleWords = (doc: ComicDoc, panel: Panel): string => {
  const drawn = drawnCastIds(doc, panel);
  const phrases = directionPhrases(panel, doc);
  const acted = new Map(phrases.who.map((w) => [w.castId, w.text]));
  const people = drawn.map((id) => acted.get(id) ?? nameOf(doc, id).toUpperCase());
  return people.length ? `In the panel: ${people.join('; ')}` : 'Nobody is in the panel';
};

/**
 * The words a redraw of this drawn panel sends: only what changed (its staleReasons), else (a page drawn before
 * reasons were recorded) the whole of the panel's camera, light and people. Ends with the keep line. Pure; bounded.
 */
export function compileChangeInstruction(doc: ComicDoc, page: Page, panel: Panel, reasons: StaleReason[] = panelReasons(doc, page, panel)): string {
  const parts = new Set(reasons.map((r) => r.part));
  const all = !reasons.length || parts.has('panel_added');
  const out: string[] = [];
  if (all || parts.has('shot')) out.push(cameraWords(panel));
  if (all || parts.has('mood')) out.push(lightWords(panel) || 'Light: the scene’s own light');
  if (all || parts.has('cast') || parts.has('direction') || parts.has('pose')) out.push(peopleWords(doc, panel));
  if (!all && parts.has('direction') && !parts.has('shot') && panel.direction?.lens) out.push(`${panel.direction.lens} lens`);
  if (all || parts.has('action')) out.push(`Showing: ${clean(panel.action) || 'the same moment'}`);
  if (all || parts.has('place')) {
    const place = findPlace(doc, panel.placeId);
    if (place) out.push(`Place: ${clean(place.name)}`);
  }
  const body = out.filter(Boolean).join('. ');
  const keep = 'Same moment and the same people; keep the line style, the colours and everything outside the panel.';
  const text = `${body}${body ? '. ' : ''}${keep}`;
  return text.length > CHANGE_INSTRUCTION_MAX ? `${text.slice(0, CHANGE_INSTRUCTION_MAX - 1).trimEnd()}…` : text;
}

/** The pick ids that name this panel's changes (what the redraw carries; vocabulary ids only, at most PICKS_MAX). */
export function redrawPicks(doc: ComicDoc, page: Page, panel: Panel, reasons: StaleReason[] = panelReasons(doc, page, panel)): string[] {
  const parts = new Set(reasons.map((r) => r.part));
  const all = !reasons.length || parts.has('panel_added');
  const out: string[] = [];
  if (all || parts.has('shot')) {
    if (shotOf(panel.shot)) out.push(`shot:${panel.shot}`);
    const angle = angleIdOfValue(panel.angle);
    if (angle) out.push(`angle:${angle}`);
  }
  if (all || parts.has('mood')) {
    const mood = moodIdOfValue(panel.mood);
    if (mood) out.push(`mood:${mood}`);
  }
  if (all || parts.has('direction')) {
    if (panel.direction?.lens) out.push(`lens:${panel.direction.lens}`);
    for (const one of Object.values(panel.direction?.cast ?? {})) {
      const face = faceIdOfWords(one.expression);
      if (face) out.push(`face:${face}`);
      const pose = poseIdOfWords(one.pose);
      if (one.poseGuide) out.push(one.poseGuide.guide ? 'pose:drawing' : 'pose:figure');
      else if (pose) out.push(`pose:${pose}`);
      const gaze = gazeIdOfWords(one.gaze);
      if (gaze) out.push(`gaze:${gaze}`);
      else if (clean(one.gaze)) out.push('gaze:cast');
      if (one.pos && one.depth) out.push(`where:${one.pos}-${one.depth}`);
      if (one.holding?.length) out.push('holding');
    }
  }
  // VIS-4: a stance that changed names its figure or drawing (the page check reads its facing).
  if (!all && !parts.has('direction') && parts.has('pose')) {
    for (const r of reasons) {
      const g = r.part === 'pose' && r.castId ? panel.direction?.cast?.[r.castId]?.poseGuide : undefined;
      if (g) out.push(g.guide ? 'pose:drawing' : 'pose:figure');
    }
  }
  if (parts.has('cast')) out.push('cast:add');
  // Something always names the redraw as the plan's: a panel whose changes no tile names still carries its shot.
  if (!out.length && shotOf(panel.shot)) out.push(`shot:${panel.shot}`);
  return [...new Set(out)].slice(0, PICKS_MAX);
}
