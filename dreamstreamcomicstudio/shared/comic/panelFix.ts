// Fix one panel (fix_panel; docs/features/pro-edit.md § Fix one panel). Pure.
//
// - panelFixJobs: what a panel fix prices. The server's quote (jobs.ts estimateSpendAction → actions/panelFix.ts
//   fixPanelJobs) and the client's chips (estimateDocJobs) price this same list, so a chip's price is the gate's.
// - QUICK_FIXES / quickFixesFor / quickFixInstruction: the chips a drawn panel offers and the words each one sends
//   (the server screens them like any typed edit).
// - scopePanelCheck: the page check after one panel was redrawn, kept to that panel (the frames and every other
//   panel's marks and findings stay the parent's). pendingPanelCheck: the report the new version is saved with until
//   that check lands (the parent's frames, so the panel's checked edges hold the whole time).
// - PANEL_FIX_SAYS: the refusal sentences the server (actions/panelFix.ts) and the chips (panelFixModel) both use.

import { castKindOf, type Character, type ComicDoc, type Panel, type QcReport } from './doc.js';
import type { FixPanelMode } from './ops.js';
import type { ImageJobKind } from './models.js';

/**
 * A turn that talks about one panel ("fix panel 2 on page 3", "the last panel", "panel #4"): the layout tool group's
 * `when` and its GROUP_HINTS entry (tools.ts), so the fix_panel tool is offered — and ordered first — only then.
 */
export const PANEL_FIX_HINT_RE = /\bpanels?\s*(?:#\s*)?\d+\b|\b(?:this|that|the|first|second|third|fourth|fifth|sixth|last|top|bottom|left|right|middle)\s+panel\b/i;

/** One panel on the comic's locked model, one resolution step down, plus one check run (estimateJobs adds the QC). */
export const panelFixJobs = (): { kind: ImageJobKind; count: number; label: string }[] => [{ kind: 'panel', count: 1, label: 'panel fix' }];

/** Why a panel of page `n` can't be fixed now, in the words the server refuses with and the chips show beforehand. */
export const PANEL_FIX_SAYS = {
  notDrawn: (n: number): string => `Page ${n} isn't drawn yet. Draw it first, then fix a panel.`,
  notServable: (n: number): string => `Page ${n}'s current take didn't pass the content check, so a panel can't be fixed. Redraw the page safer instead.`
} as const;

export type QuickFixId = 'hands' | 'match' | 'closer' | 'brighter' | 'expression' | 'say';
export const QUICK_FIX_IDS: readonly QuickFixId[] = ['hands', 'match', 'closer', 'brighter', 'expression', 'say'];

/** The words the Director uses for this person (voice profile `words`): kid words are shorter and plainer. */
export type QuickFixWords = 'kid' | 'plain' | 'craft';

export interface QuickFix {
  id: QuickFixId;
  /** The chip's words. */
  label: string;
  mode: Extract<FixPanelMode, 'fix' | 'redraw'>;
  /** The cast member the fix is about (match, expression). */
  castId?: string;
  /** The chip opens a short field first (expression: which one; say: what's wrong). */
  ask?: { label: string; placeholder: string };
}

/** Longest typed detail a chip sends (an expression, "what's wrong"); the server bounds the whole instruction again. */
export const QUICK_FIX_DETAIL_MAX = 240;

const flat = (s: string | undefined, max = QUICK_FIX_DETAIL_MAX): string => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** A cast member whose sheet is drawn (the identity a "match" fix draws against). */
const sheetReady = (c: Character | undefined): c is Character => !!c && c.sheet?.status === 'ready' && !!c.sheet.asset?.path;

/** The panel's named cast in panel order (objects never: they have no hands, face or expression to fix). */
const panelCast = (doc: Pick<ComicDoc, 'cast'>, panel: Pick<Panel, 'castIds'>): Character[] =>
  panel.castIds
    .map((id) => doc.cast.find((c) => c.id === id))
    .filter((c): c is Character => !!c && !!flat(c.name, 80) && castKindOf(c) !== 'object');

/**
 * The quick fixes a drawn panel offers, in chip order: hands, match (the panel's first cast member with a drawn sheet),
 * closer, brighter, expression (its first named cast member), say what's wrong. Names, never pronouns. Pure.
 */
export function quickFixesFor(doc: Pick<ComicDoc, 'cast'>, panel: Pick<Panel, 'castIds'>, words: QuickFixWords = 'plain'): QuickFix[] {
  const kid = words === 'kid';
  const cast = panelCast(doc, panel);
  const sheet = cast.find(sheetReady);
  const face = cast[0];
  const out: QuickFix[] = [{ id: 'hands', label: 'Fix the hands', mode: 'fix' }];
  if (sheet) {
    const name = flat(sheet.name, 80);
    out.push({ id: 'match', label: kid ? `Make ${name} look right` : `Match ${name} to the sheet`, mode: 'fix', castId: sheet.id });
  }
  out.push({ id: 'closer', label: kid ? 'Move in closer' : 'Closer shot', mode: 'redraw' });
  out.push({ id: 'brighter', label: kid ? 'Make it brighter' : 'Brighter', mode: 'fix' });
  if (face) {
    const name = flat(face.name, 80);
    out.push({
      id: 'expression',
      label: kid ? `Change ${name}'s face…` : `Change ${name}'s expression…`,
      mode: 'fix',
      castId: face.id,
      ask: { label: kid ? `How should ${name} look?` : `${name}'s new expression`, placeholder: kid ? 'Happy, surprised, sleepy…' : 'Relieved, wary, laughing…' }
    });
  }
  out.push({
    id: 'say',
    label: kid ? 'Tell me what to fix' : "Say what's wrong",
    mode: 'fix',
    ask: { label: kid ? 'What should change?' : 'What is wrong in this panel?', placeholder: kid ? 'The dog has no tail…' : 'The cup is floating; the door is on the wrong side…' }
  });
  return out;
}

/**
 * The instruction a quick fix sends with fix_panel (screened on the server like any typed edit), or null when it needs
 * words it does not have (expression and say without a detail, match without a name). Pure.
 */
export function quickFixInstruction(id: QuickFixId, opts: { name?: string; detail?: string } = {}): string | null {
  const name = flat(opts.name, 80);
  const detail = flat(opts.detail);
  switch (id) {
    case 'hands':
      return 'Fix the hands in this panel: natural, readable poses with the right number of fingers. Change nothing else.';
    case 'match':
      return name ? `Match ${name} to the character sheet: face, hair, outfit and colours exactly as on the sheet. Keep the pose and everything else.` : null;
    case 'closer':
      // A redraw: the server's line already says "again as a new take of the same moment: …", so this is the steer only.
      return 'A closer shot of the same moment: the same characters, place and action, framed tighter on the main subject.';
    case 'brighter':
      return 'Make this panel brighter and clearer: lift the lighting and colours so the moment reads at a glance. Keep the drawing as it is.';
    case 'expression':
      return name && detail ? `Change ${name}'s expression in this panel to: ${detail}. Keep the pose, outfit and everything else.` : null;
    case 'say':
      return detail || null;
    default:
      return null;
  }
}

// ── The page check after a one-panel fix ────────────────────────────────────────────────────────────────────────────

/** The panel number an issue line names first ("Panel 3: …", "Panel 3's picture …"), or null for a page-wide line. */
export const issuePanel = (issue: string): number | null => {
  const m = /\bpanel\s+(\d{1,3})\b/i.exec(issue);
  return m ? Number(m[1]) : null;
};

/** The line a scoped report carries when the redrawn panel's check could not run. */
export const panelCheckMissedLine = (n: number): string => `Panel ${n} was redrawn; its check could not run. Run a page check to review it.`;

/** Issues a report keeps (the check's own cap is small; this only stops a merge from growing without bound). */
const MAX_SCOPED_ISSUES = 16;

/**
 * A page check scoped to one redrawn panel (`n`, the script panel number). Only that panel's pixels changed, so:
 * the frame geometry (panelBoxes, panelShapes, drawnBoxes, boxesFrom, beats, crosses) stays the parent's; the marks,
 * missing speakers and findings are the parent's for every other panel and the fresh check's for panel `n` (and the
 * fresh page-wide findings); issues are the fresh ones about panel `n` or the whole page plus the parent's about other
 * panels; score, text, style and the rest come from the fresh check. Without a fresh check, the parent's report with an
 * honest line (and a score no higher than 0.5) — never "fine". Without a parent, the fresh report as it is. Pure.
 */
export function scopePanelCheck(parent: QcReport | undefined, fresh: QcReport | undefined, n: number, now: number = Date.now()): QcReport | undefined {
  if (!parent) return fresh;
  const mine = <T extends { panel: number }>(x: T) => x.panel === n;
  const others = <T extends { panel: number }>(x: T) => x.panel !== n;
  const geometry: Partial<QcReport> = {
    ...(parent.panelBoxes ? { panelBoxes: parent.panelBoxes } : {}),
    ...(parent.panelShapes ? { panelShapes: parent.panelShapes } : {}),
    ...(parent.drawnBoxes ? { drawnBoxes: parent.drawnBoxes } : {}),
    ...(parent.boxesFrom ? { boxesFrom: parent.boxesFrom } : {}),
    ...(parent.beats ? { beats: parent.beats } : {}),
    ...(parent.crosses ? { crosses: parent.crosses } : {})
  };
  const parentOther = {
    keepOut: (parent.keepOut ?? []).filter(others),
    heads: (parent.heads ?? []).filter(others),
    missingSpeakers: (parent.missingSpeakers ?? []).filter(others),
    // A page-wide finding (panel 0) belonged to the old picture as a whole: the fresh check speaks for the page now.
    findings: (parent.findings ?? []).filter((f) => f.panel !== n && f.panel !== 0)
  };
  const parentIssues = parent.issues.filter((i) => {
    const at = issuePanel(i);
    return at !== null && at !== n;
  });
  if (!fresh) {
    const issues = [panelCheckMissedLine(n), ...parent.issues.filter((i) => issuePanel(i) !== n)].slice(0, MAX_SCOPED_ISSUES);
    const { legacyReview: _old, ...rest } = parent;
    return {
      ...rest,
      ...geometry,
      score: Math.min(parent.score, 0.5),
      issues,
      checkedAt: now,
      keepOut: parentOther.keepOut,
      heads: parentOther.heads,
      ...(parent.missingSpeakers ? { missingSpeakers: parentOther.missingSpeakers } : {}),
      ...(parent.findings ? { findings: parentOther.findings } : {})
    };
  }
  const freshIssues = fresh.issues.filter((i) => {
    const at = issuePanel(i);
    return at === null || at === n;
  });
  const issues = [...new Set([...freshIssues, ...parentIssues])].slice(0, MAX_SCOPED_ISSUES);
  const { legacyReview: _old, ...kept } = fresh;
  const keepOut = [...parentOther.keepOut, ...(fresh.keepOut ?? []).filter(mine)];
  const heads = [...parentOther.heads, ...(fresh.heads ?? []).filter(mine)];
  const missingSpeakers = [...parentOther.missingSpeakers, ...(fresh.missingSpeakers ?? []).filter(mine)];
  const findings = [...parentOther.findings, ...(fresh.findings ?? []).filter((f) => f.panel === n || f.panel === 0)];
  return {
    ...kept,
    ...geometry,
    issues,
    ...(keepOut.length || fresh.keepOut || parent.keepOut ? { keepOut } : {}),
    ...(heads.length || fresh.heads || parent.heads ? { heads } : {}),
    ...(missingSpeakers.length || fresh.missingSpeakers || parent.missingSpeakers ? { missingSpeakers } : {}),
    ...(findings.length || fresh.findings || parent.findings ? { findings } : {})
  };
}

/** The line a fixed panel's new version carries until its check lands (and keeps, should the check never run). */
export const panelCheckPendingLine = (n: number): string => `Panel ${n} was redrawn and hasn't been checked yet. Run a page check to review it.`;

/**
 * The report a one-panel fix's new version is saved with (its version meta): the parent's report scoped to panel `n`
 * with nothing fresh, so the frame geometry (and with it the panel's checked edges: panelEditBounds) holds from the
 * moment the fix lands, every other panel keeps its marks and findings, panel `n` gets an honest pending line and the
 * score is no higher than 0.5. The page check that runs next replaces it (scopePanelCheck with the fresh reading).
 * Undefined without a parent report (a page whose edges the person confirmed and never checked). Pure.
 */
export function pendingPanelCheck(parent: QcReport | undefined, n: number, now: number = Date.now()): QcReport | undefined {
  const scoped = scopePanelCheck(parent, undefined, n, now);
  if (!scoped || !parent) return undefined;
  return { ...scoped, issues: [panelCheckPendingLine(n), ...scoped.issues.filter((i) => i !== panelCheckMissedLine(n))] };
}
