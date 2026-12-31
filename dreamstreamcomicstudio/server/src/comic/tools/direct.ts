// Director tool group "direct" (VIS-5; docs/features/direct.md § The Director in pictures). Saying "make panel 2 a
// low-angle close-up at night" does what the Panel sheet's tiles do: the same vocabulary, the same `directEdit` ops, the
// same picks and the same one-panel redraw the Redraw tray sends. Offered on a turn about a panel's camera, light, pose
// or face, or "redraw what I changed" (shared/comic/direct/hint.ts DIRECT_HINT_RE), or with a panel in focus; every
// other turn's toolset and prompt are exactly what they were.
//
//   direct_panel {page, panel, shot?, angle?, lens?, mood?, scope?, people?, redraw?}
//                       FREE plan edit (origin director, through the conflict guard; the receipt row has its Undo).
//                       On a drawn page the change is staged for the Redraw tray, unless redraw 'now' AND the person's
//                       own words asked for it now (asksRedrawNow, read by the server from the turn: never a price
//                       question, a "should I…?" or a "don't spend") on a panel their turn names (targetedPanelIds,
//                       the session guard's own reading): then ONE panel redraw starts at once as their direct ask,
//                       with its quote in the reply; past the big-spend line, under "always ask", over the budget or
//                       as the turn's second paid step it waits for Approve; the balance check still stops it. A
//                       panel the person set in the Panel sheet (USER-SET) keeps what they chose unless the turn names
//                       that panel. The reply says only what the commit really changed.
//   redraw_changes {pages?}
//                       The Redraw tray's quote. One job the person asked for directly starts at once; asked about
//                       ("how much would it cost…", "should I…?") it is only quoted; otherwise it waits for Approve;
//                       two or more go to the tray, whose Redraw all asks for one Approve (a next step opens it).
//                       Nothing here prices on its own: the tray's list is the one the server re-quotes.
// Never on a handmade book: its pages are the child's own, and their drawing always waits for Approve (jobs.ts).

import { resolveCharacter, type ComicDoc, type DirectionLens, type Page, type Panel, type PanelCastDirection, type ShotType } from '../../../../shared/comic/doc.js';
import { applyOps, type DocOp, type SpendAction } from '../../../../shared/comic/ops.js';
import { directEdit, type DirectChange } from '../../../../shared/comic/direct/ops.js';
import { DIRECT_HINT_RE, asksAbout, asksRedrawNow, asksToStage } from '../../../../shared/comic/direct/hint.js';
import { SEE_WHAT_CHANGED } from '../../../../shared/comic/chipPolicy.js';
import { changedPagesLabel, changedPagesOffer, redrawTray, trayLine, type TrayItem } from '../../../../shared/comic/direct/tray.js';
import { ANGLES, FACES, GAZES, LENS_ENTRIES, MOODS, POSES, SHOTS, STAGE_COLS, STAGE_ROWS, type AngleId, type FaceId, type GazeId, type MoodId, type PoseId } from '../../../../shared/comic/direct/vocab.js';
import { defineTool, toolArgError, type DirectorTool, type ToolGroup } from '../extensions.js';
import { directorSpend, pushNextSteps, type DirectorTurn } from '../tools.js';
import { directAskWaits, neverAskOffFor, priceBookFor, spendActionIsByok, type FixPanelAction } from '../jobs.js';
import { costFormatterFor } from '../costText.js';
import { targetedPanelIds } from '../direct/userSet.js';
import { commitGuarded } from './lettering.js';
import type { StudioContext } from '../types.js';

/** The group's prompt rule (only while it is offered): one short hint, not a new VOICE rule. */
export const DIRECT_RULE =
  "DIRECT A PANEL: camera, light, pose and face changes to one panel go through direct_panel (the Panel sheet's own tiles, free). On a drawn page pass redraw 'now' only when they asked to see it now; 'try' or 'what if' stages it (it waits in the Redraw tray; say so). Say the cost of a redraw in one clause. 'Redraw what I changed' is redraw_changes. To ask closer-or-wider, ask_user with shot/mood/pose/face pictures.";

const int = (v: unknown): number | undefined => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) ? n : undefined;
};
const vocabId = (v: unknown): string => (typeof v === 'string' ? v.trim().toLowerCase().replace(/[\s-]+/g, '_') : '');
const list = (words: readonly string[]): string => (words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);

const SHOT_IDS = SHOTS.map((s) => s.id);
const ANGLE_IDS = ANGLES.map((a) => a.id);
const LENS_IDS = LENS_ENTRIES.map((l) => l.id);
const MOOD_IDS = MOODS.map((m) => m.id);
const FACE_IDS = FACES.map((f) => f.id);
const POSE_IDS = POSES.map((p) => p.id);
const GAZE_IDS = GAZES.map((g) => g.id);
const SPOT_IDS = STAGE_COLS.flatMap((c) => STAGE_ROWS.map((r) => `${c.pos}-${r.depth}`));

/** Drawn: the page has art (a redraw that is running keeps the art it replaces). */
const drawn = (page: Page): boolean => !!page.render.asset?.path;
const busy = (page: Page): boolean => page.render.status === 'queued' || page.render.status === 'rendering';
const hasPanels = (doc: ComicDoc): boolean => doc.pages.some((p) => p.panels.length > 0);
const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** A panel redraw on a page drawn before the page-wide record: what it leaves out of date (said with its price). */
const pageStaysNote = (pageN: number): string => `Page ${pageN} stays out of date until it’s redrawn whole: it was drawn before changes were recorded panel by panel.`;
const lowerFirst = (s: string): string => (s ? s[0].toLowerCase() + s.slice(1) : s);

/** The words a handmade book answers with (its pages are the child's; the Panel sheet's tiles are not for them). */
export const HANDMADE_REFUSAL = "Refused: this is a handmade book. Its pages are the child's own drawing, so their camera, light and faces stay as drawn, and a new drawing of a page always waits for Approve. Nothing was changed or spent.";

/** The panel the person's turn names: exactly the session guard's reading (targetedPanelIds), so the two never differ. */
export function turnTargets(doc: ComicDoc, turn: Pick<DirectorTurn, 'userText' | 'focus'>, panel: Panel): boolean {
  return targetedPanelIds(doc, { text: turn.userText, ...(turn.focus ? { focus: turn.focus } : {}) }).has(panel.id);
}

/** Whether a change's panel edits really landed: each key it set reads, on the committed doc, what the plan meant. */
const landedOn = (live: Page | undefined, expected: Page | undefined, ops: readonly DocOp[]): boolean =>
  ops.every((op) => {
    if (op.op !== 'panel' || !op.patch || typeof op.patch !== 'object') return true;
    const now = live?.panels.find((p) => p.id === op.id) as unknown as Record<string, unknown> | undefined;
    const meant = expected?.panels.find((p) => p.id === op.id) as unknown as Record<string, unknown> | undefined;
    // The person's flags may stay theirs (the session guard keeps them on a panel the turn did not name).
    return !!now && Object.keys(op.patch).every((k) => k === 'userSet' || sameJson(now[k], meant?.[k]));
  });

/** The changes a call asks for, in the Panel sheet's own terms (unknown ids are refused with the list). */
function changesOf(doc: ComicDoc, panel: Panel, args: Record<string, unknown>): { change: DirectChange; part: 'camera' | 'mood' | 'people' }[] {
  const out: { change: DirectChange; part: 'camera' | 'mood' | 'people' }[] = [];
  const pick = <T extends string>(v: unknown, ids: readonly string[], what: string): T | 'auto' | undefined => {
    if (v === undefined || v === null || v === '') return undefined;
    const id = vocabId(v);
    if (id === 'auto') return 'auto';
    if (!ids.includes(id)) throw toolArgError(`${what} is one of: auto, ${ids.join(', ')}.`);
    return id as T;
  };
  const shot = pick<ShotType>(args.shot, SHOT_IDS, 'shot');
  if (shot) out.push({ change: { kind: 'shot', shot }, part: 'camera' });
  const angle = pick<AngleId>(args.angle, ANGLE_IDS, 'angle');
  if (angle) out.push({ change: { kind: 'angle', angle }, part: 'camera' });
  const lens = pick<DirectionLens>(args.lens, LENS_IDS, 'lens');
  if (lens) out.push({ change: { kind: 'lens', lens }, part: 'camera' });
  const mood = pick<MoodId>(args.mood, MOOD_IDS, 'mood');
  if (mood) out.push({ change: { kind: 'mood', mood, scope: args.scope === 'page' ? 'page' : 'panel' }, part: 'mood' });
  const people = Array.isArray(args.people) ? args.people.slice(0, 6) : [];
  for (const raw of people) {
    if (!raw || typeof raw !== 'object') continue;
    const p = raw as Record<string, unknown>;
    const who = typeof p.cast === 'string' ? p.cast : typeof p.name === 'string' ? p.name : '';
    const c = doc.cast.find((x) => x.id === who) ?? (who ? resolveCharacter(doc, who) : undefined);
    if (!c) throw toolArgError(`"${who}" isn't in the cast. The cast: ${doc.cast.map((x) => x.name).join(', ') || 'nobody yet'}.`);
    if (!panel.castIds.includes(c.id)) out.push({ change: { kind: 'cast', castId: c.id, present: true }, part: 'people' });
    const face = pick<FaceId>(p.face, FACE_IDS, 'face');
    if (face) out.push({ change: { kind: 'face', castId: c.id, face: face === 'auto' ? null : face }, part: 'people' });
    const pose = pick<PoseId>(p.pose, POSE_IDS, 'pose');
    if (pose) out.push({ change: { kind: 'pose', castId: c.id, pose: pose === 'auto' ? null : pose }, part: 'people' });
    if (p.gaze !== undefined && p.gaze !== null && p.gaze !== '') {
      const other = typeof p.gaze === 'string' ? (doc.cast.find((x) => x.id === p.gaze) ?? resolveCharacter(doc, p.gaze)) : undefined;
      if (other && other.id !== c.id) out.push({ change: { kind: 'gaze', castId: c.id, gaze: 'cast', at: other.id }, part: 'people' });
      else {
        const gaze = pick<GazeId>(p.gaze, GAZE_IDS, 'gaze');
        if (gaze) out.push({ change: { kind: 'gaze', castId: c.id, gaze: gaze === 'auto' ? null : gaze }, part: 'people' });
      }
    }
    if (p.where !== undefined && p.where !== null && p.where !== '') {
      const spot = vocabId(p.where).replace(/_/g, '-');
      if (spot === 'auto') out.push({ change: { kind: 'where', castId: c.id, spot: null }, part: 'people' });
      else if (SPOT_IDS.includes(spot)) {
        const [pos, depth] = spot.split('-') as [NonNullable<PanelCastDirection['pos']>, NonNullable<PanelCastDirection['depth']>];
        out.push({ change: { kind: 'where', castId: c.id, spot: { pos, depth } }, part: 'people' });
      } else throw toolArgError(`where is one of: auto, ${SPOT_IDS.join(', ')}.`);
    }
    if (Array.isArray(p.holding)) out.push({ change: { kind: 'holding', castId: c.id, items: p.holding.filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 60)) }, part: 'people' });
  }
  return out;
}

/** What the tray would send for this panel now (its own list; the server re-quotes it), with the payer's prices. */
async function trayItemFor(ctx: StudioContext, doc: ComicDoc, page: Page, panelId?: string): Promise<{ item: TrayItem | undefined; items: TrayItem[] }> {
  const prices = await priceBookFor(ctx);
  const probe: FixPanelAction = { type: 'fix_panel', pageId: page.id, panelId: panelId ?? page.panels[0]?.id ?? '', mode: 'redraw' };
  const byok = spendActionIsByok(doc, probe, ctx.keys);
  const tray = redrawTray(doc, { byok, prices, pageIds: [page.id] });
  return { item: panelId ? tray.items.find((i) => i.panelIds.includes(panelId)) : tray.items[0], items: tray.items };
}

/**
 * One tray job the person asked for in words: at once within the big-spend line, else through Approve. Only the turn's
 * first paid step can be its direct ask ("one panel redraw starts at once"): a second one, or one after this turn already
 * started a spend, waits for Approve like the tray's Redraw all of two.
 */
async function startAsked(ctx: StudioContext, turn: DirectorTurn, action: SpendAction, usd: number): Promise<string> {
  const again = (turn.directAsks ?? 0) > 0 || turn.spentUsd > 0;
  const waits = again || directAskWaits(ctx.session.doc, { usd } as Parameters<typeof directAskWaits>[1], turn.spentUsd, neverAskOffFor(ctx));
  if (!waits) turn.directAsks = (turn.directAsks ?? 0) + 1;
  return directorSpend(ctx, turn, action, waits ? 'policy' : undefined, !waits);
}

export function directPanelTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return defineTool(
    'direct_panel',
    'free',
    "Direct ONE panel with the Panel sheet's tiles: camera (shot, angle, lens), light (mood) and each person's face, pose, gaze, spot and what they hold. A free plan edit; on a drawn page it stages for the Redraw tray unless redraw 'now'.",
    {
      type: 'object',
      properties: {
        page: { type: 'integer' },
        panel: { type: 'integer' },
        shot: { type: 'string', enum: ['auto', ...SHOT_IDS] },
        angle: { type: 'string', enum: ['auto', ...ANGLE_IDS] },
        lens: { type: 'string', enum: ['auto', ...LENS_IDS] },
        mood: { type: 'string', enum: ['auto', ...MOOD_IDS] },
        scope: { type: 'string', enum: ['panel', 'page'], description: 'The light for this panel (default) or the whole page.' },
        people: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              cast: { type: 'string', description: 'Name or id.' },
              face: { type: 'string', enum: ['auto', ...FACE_IDS] },
              pose: { type: 'string', enum: ['auto', ...POSE_IDS] },
              gaze: { type: 'string', description: `auto, ${GAZE_IDS.join(', ')}, or another person's name.` },
              where: { type: 'string', enum: ['auto', ...SPOT_IDS] },
              holding: { type: 'array', items: { type: 'string' } }
            },
            required: ['cast']
          }
        },
        redraw: { type: 'string', enum: ['now', 'stage'], description: "Drawn page: 'now' only when they asked to see it now." }
      },
      required: ['page', 'panel']
    },
    async (args) => {
      const doc = ctx.session.doc;
      if (doc.handmade) return HANDMADE_REFUSAL;
      const pageN = int(args.page);
      const page = pageN === undefined ? undefined : doc.pages.find((p) => p.n === pageN);
      if (!page) throw toolArgError(doc.pages.length ? `Pass a page number from 1 to ${doc.pages.length}.` : 'This comic has no pages yet.');
      const panelN = int(args.panel);
      const panel = panelN === undefined ? undefined : page.panels.find((p) => p.n === panelN);
      if (!panel) throw toolArgError(`Page ${page.n} has panels 1–${page.panels.length}.`);
      const changes = changesOf(doc, panel, args);
      if (!changes.length) throw toolArgError('Pass at least one of shot, angle, lens, mood or people.');
      // USER-SET: what the person chose in the Panel sheet stays theirs unless this turn names the panel.
      const targeted = turnTargets(doc, turn, panel);
      const kept = new Set<string>();
      let working = doc;
      const ops: DocOp[] = [];
      const edits: { ops: DocOp[]; label: string }[] = [];
      const refused: string[] = [];
      for (const { change, part } of changes) {
        if (!targeted && panel.userSet?.[part]) {
          kept.add(part === 'camera' ? 'the camera' : part === 'mood' ? 'the light' : 'the people');
          continue;
        }
        const edit = directEdit(working, { pageId: page.id, panelId: panel.id }, change);
        if (edit.ok === false) {
          refused.push(edit.reason);
          continue;
        }
        ops.push(...edit.ops);
        edits.push({ ops: edit.ops, label: edit.label });
        working = applyOps(working, edit.ops);
      }
      const keptNote = kept.size
        ? `Panel ${panel.n} keeps ${list([...kept])} the person chose in the Panel sheet; they can name the panel ("page ${page.n} panel ${panel.n}") to change it.`
        : '';
      if (!ops.length) return [keptNote, ...new Set(refused)].filter(Boolean).join(' ') || 'Nothing to change.';
      const label = edits.length === 1 ? edits[0].label : `${edits[0].label} and ${edits.length - 1} more`;
      const g = commitGuarded(ctx, turn, ops, label);
      const after = ctx.session.doc;
      const livePage = after.pages.find((p) => p.id === page.id);
      // Say only what the commit really changed: the conflict guard may hold an edit back, and the session's own
      // USER-SET guard has the last word on every Director commit.
      const allowed = new Set(g.allowed);
      const expected = working.pages.find((p) => p.id === page.id);
      const landed = edits.filter((e) => e.ops.every((op) => allowed.has(op)) && landedOn(livePage, expected, e.ops));
      const notes = [keptNote, [...new Set(refused)].join(' '), g.note].filter(Boolean).join(' ');
      if (!landed.length || !livePage || sameJson(livePage, page)) return [`Nothing changed on panel ${panel.n}.`, notes].filter(Boolean).join(' ');
      const missed = edits.length - landed.length;
      const said = `${landed.map((e) => e.label).join('; ')}.${missed ? ` ${missed === 1 ? 'One other change' : `${missed} other changes`} didn't land.` : ''}`;
      // A page drawing now keeps its art until the new take lands: the change waits in the tray (and not as "not drawn").
      // A first drawing under way may or may not have read the plan yet: the tray offers the change if it missed it.
      if (busy(livePage))
        return drawn(livePage)
          ? `${said} Saved to the plan (free). Page ${page.n} is drawing now, so the change waits in the Redraw tray. ${notes}`.trim()
          : `${said} Saved to the plan (free). Page ${page.n} is being drawn for the first time; if that drawing started before this change, the Redraw tray offers it once it lands. ${notes}`.trim();
      if (!drawn(livePage)) return `${said} Free: page ${page.n} isn't drawn yet, so the plan is all there is to change. Undo is on the receipt. ${notes}`.trim();
      const { item } = await trayItemFor(ctx, after, livePage, panel.id);
      const cost = costFormatterFor(ctx);
      if (!item) return `${said} Saved to the plan (free); the drawing already matches it. ${notes}`.trim();
      const price = cost.approx(item.usd);
      // A drawing made before the page-wide record: the panel's redraw draws its change, and the page keeps reading out
      // of date until it is redrawn whole (the tray says the same before its spend).
      const stays = item.kind === 'panel' && item.pageStays ? ` ${pageStaysNote(page.n)}` : '';
      const wantsNow = args.redraw === 'now' && targeted && asksRedrawNow(turn.userText);
      if (!wantsNow) {
        const why = args.redraw === 'now' && !asksToStage(turn.userText) ? ' (a redraw starts only when they ask for it on that panel)' : '';
        const what = item.kind === 'page' ? `Redraw page ${page.n} · ${price}` : `Redraw panel ${panel.n} · ${price}`;
        return `${said} Staged, free${why}: it waits in the Redraw tray (${what}).${stays} Undo is on the receipt. ${notes}`.trim();
      }
      if (item.kind === 'page') {
        return `${said} Saved to the plan (free). Page ${page.n} needs a whole-page redraw to show it (${price}): the Redraw tray offers it, or they can ask for page ${page.n} to be redrawn. ${notes}`.trim();
      }
      const started = await startAsked(ctx, turn, item.action, item.usd);
      return `${started}${stays} Plan saved first: ${said} ${notes}`.trim();
    }
  );
}

export function redrawChangesTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return defineTool(
    'redraw_changes',
    'paid',
    'Redraw what the person changed on drawn pages (the Redraw tray): one job asked for directly starts; more go to the tray for one Approve.',
    {
      type: 'object',
      properties: { pages: { type: 'array', items: { type: 'integer' }, description: 'Only these pages (default: every page with changes).' } },
      required: []
    },
    async (args) => {
      const doc = ctx.session.doc;
      if (doc.handmade) return HANDMADE_REFUSAL;
      const ns = Array.isArray(args.pages) ? args.pages.map(int).filter((n): n is number => n !== undefined) : [];
      const missing = ns.filter((n) => !doc.pages.some((p) => p.n === n));
      if (missing.length) throw toolArgError(doc.pages.length ? `This comic has pages 1–${doc.pages.length}.` : 'This comic has no pages yet.');
      const first = doc.pages.find((p) => drawn(p));
      if (!first) return 'Nothing is drawn yet, so nothing waits for a redraw.';
      const prices = await priceBookFor(ctx);
      const byok = spendActionIsByok(doc, { type: 'fix_panel', pageId: first.id, panelId: first.panels[0]?.id ?? '', mode: 'redraw' }, ctx.keys);
      const tray = redrawTray(doc, { byok, prices, ...(ns.length ? { pageIds: doc.pages.filter((p) => ns.includes(p.n)).map((p) => p.id) } : {}) });
      const cost = costFormatterFor(ctx);
      const busyNote = tray.busy.length ? ` ${tray.busy.length === 1 ? `Page ${tray.busy[0].n} is` : `Pages ${list(tray.busy.map((b) => String(b.n)))} are`} drawing now; ${tray.busy.length === 1 ? 'its' : 'their'} changes wait until it finishes.` : '';
      if (!tray.items.length) return `Nothing is waiting: every drawn page matches its plan.${busyNote}`;
      const what = (i: TrayItem) =>
        `${i.kind === 'page' ? `page ${i.pageN}` : `panel ${i.panelNs[0]} on page ${i.pageN}`} (${i.reasons.join('; ')}) · ${cost.approx(i.usd)}${i.kind === 'panel' && i.pageStays ? `; ${lowerFirst(pageStaysNote(i.pageN))}` : ''}`;
      if (tray.items.length === 1) {
        const item = tray.items[0];
        if (asksRedrawNow(turn.userText)) return `${await startAsked(ctx, turn, item.action, item.usd)} (${what(item)})${busyNote}`;
        // Asked about it ("how much would it cost to redraw my changes?", "should I redraw them?") or ruled a spend out:
        // the quote only. Nothing starts and no approval card opens; the tray redraws it with one tap.
        if (asksAbout(turn.userText) || asksToStage(turn.userText)) {
          pushNextSteps(turn, [SEE_WHAT_CHANGED]);
          return `1 change waiting: ${what(item)}. Nothing started: they asked about it. The Redraw tray (above the pages) redraws it with one tap, or they can say "redraw it".${busyNote}`;
        }
        return `${await directorSpend(ctx, turn, item.action, 'policy')} (${what(item)})${busyNote}`;
      }
      // Whole pages only: the board sells them as one job, and this names that job's price.
      const together = ns.length ? null : changedPagesOffer(doc, { byok, prices });
      if (together) {
        pushNextSteps(turn, [SEE_WHAT_CHANGED]);
        return `${trayLine(tray, doc.pages.length)}: ${tray.items.map(what).join('; ')}. Together ${cost.approx(together.usd)}. Nothing started: "${changedPagesLabel(together)}" above the pages draws them all, or they can tap one page there.${busyNote}`;
      }
      // Two or more: the tray's Redraw all asks for ONE Approve and runs them one after another (never two gates here).
      pushNextSteps(turn, [SEE_WHAT_CHANGED]);
      return `${trayLine(tray, doc.pages.length)}: ${tray.items.map(what).join('; ')}. Together ${cost.approx(tray.usd)}. Nothing started: Redraw all in the Redraw tray (above the pages) asks for one Approve, or they can tap one item to redraw just that.${busyNote}`;
    }
  );
}

/** What waits in the tray, one line (only while the group is offered and something waits). */
export const directSummaryLines = (doc: ComicDoc): string[] => {
  if (!doc.pages.some(drawn)) return [];
  const tray = redrawTray(doc, { byok: false });
  return tray.items.length ? [`Redraw tray: ${trayLine(tray, doc.pages.length)}`] : [];
};

/** A turn about directing a panel (or redrawing what changed), or one with a panel in focus; never a handmade book. */
const directTurn = (doc: ComicDoc, turn: DirectorTurn): boolean =>
  !doc.handmade && hasPanels(doc) && (DIRECT_HINT_RE.test(turn.userText || '') || typeof turn.focus?.panelN === 'number' || !!turn.focus?.panelIds?.length);

export const directToolGroup: ToolGroup = {
  id: 'direct',
  priority: 43,
  // direct_panel follows the book (a panel to direct); redraw_changes waits for a turn about directing or redrawing.
  when: (ctx) => !ctx.session.doc.handmade && hasPanels(ctx.session.doc),
  tools: (ctx, turn) => [directPanelTool(ctx, turn), ...(directTurn(ctx.session.doc, turn) || turn.loadedGroups?.includes('direct') ? [redrawChangesTool(ctx, turn)] : [])],
  promptRules: () => DIRECT_RULE,
  summaryLines: (doc) => directSummaryLines(doc),
  activity: {
    direct_panel: 'Directing a panel',
    redraw_changes: 'Redrawing your changes'
  }
};
