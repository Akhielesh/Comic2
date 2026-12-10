// The Director's notes on the whole comic (dr-eye; docs/features/comic-studio-v4.md § Review my comic), ranked from
// what the studio already stored: the page checks (QC), the cast cards' look lint, the continuity ledger, each
// edition's translation problems and the phone proof. $0: no model call, nothing leaves the device. The Review screen
// lists them and the Director's NOTICED line (noticed.ts) picks at most one of them to mention.
//
// Every note has a stable `key` and a `hash` of what it is about. Setting one aside (Dismiss) keeps it out of the list
// until its hash changes: a page check through the #311 `finding` op (tied to the drawing it checked), anything else
// through settings.notes.dismissed (noteQuiet.ts).

import type { ComicDoc, Page } from './doc.js';
import type { DocOp } from './ops.js';
import { hashString } from './hash.js';
import { canServeToOwner } from './safety.js';
import { panelEditBounds } from './panelEdit.js';
import { savedReviewNotes, currentDrawingCheck, type DrawingCheck } from './reviewNotes.js';
import { lintLook } from './world/lookLint.js';
import { lintContinuity } from './continuity.js';
import { translationProblems } from './translationProblems.js';
import { languageSpec } from './languages.js';
import { bookShapeProof, deviceProof, type DeviceId, type DeviceProofNote, type DeviceProofOptions } from './deviceProof.js';

export type DirectorNoteSource = 'page_check' | 'look' | 'continuity' | 'language' | 'device';

/** A one-tap free fix: the studio runs it with no Director turn and no spend. */
export type DirectorNoteFix =
  /** Re-place the page's balloons from what is stored (the core relayout_balloons action; free, with Undo). */
  | { kind: 'relayout'; pageId: string; label: string }
  /** Open the Languages tab's review of that edition, at its first line. */
  | { kind: 'languages'; lang: string; lineId?: string; label: string }
  /** Open the Cast tab, where the cast member's card shows the look lint with its own fixes. */
  | { kind: 'cast'; castId: string; label: string }
  /** Free ops (Layout mode's "Renumber the panels" for a page whose panels read out of order), with Undo. */
  | { kind: 'ops'; pageId: string; label: string; ops: DocOp[] };

/**
 * A page check about one panel of a drawn page whose edges are checked: that panel's quick fixes (fix_panel, the
 * Pages board's "Fix a panel"). Each fix shows its price and starts on the person's tap; nothing spends before it.
 */
export interface DirectorNotePanelFix {
  pageId: string;
  panelId: string;
  /** panel.n */
  panel: number;
}

export interface DirectorNote {
  key: string;
  /** What the note is about, hashed: a dismissal or a snooze holds until it changes. */
  hash: string;
  source: DirectorNoteSource;
  severity: 'major' | 'minor';
  text: string;
  /** Where "Go there" lands. */
  target: { pageId?: string; page?: number; panel?: number; lineIds?: string[]; castId?: string; lang?: string };
  /** The frames it shows on (phone proof only). */
  devices?: DeviceId[];
  fix?: DirectorNoteFix;
  /** "Fix panel N" (paid, quoted on its chips): a page check about one panel that can be redrawn on its own. */
  panelFix?: DirectorNotePanelFix;
  /** "Look closer at page N": a direct ask to the Director to look at the drawn page (a small cost it states). */
  lookPage?: number;
  /** A page check's own dismissal (the #311 `finding` op); absent for the other sources. */
  finding?: { pageId: string; id: string; issueIndex?: number; check: DrawingCheck; dismissed: boolean };
  /** Set aside on this comic (a finding dismissed for this drawing, or settings.notes.dismissed at this hash). */
  dismissed: boolean;
  /** Notes that never get a Dismiss (a safety note on a page check). */
  readOnly?: boolean;
}

/** A stored note key: only the characters noteQuiet keeps (ids are already safe; anything else becomes _). */
const keyOf = (...parts: (string | number | undefined)[]): string => parts.map((p) => String(p ?? '')).join(':').replace(/[^A-Za-z0-9:_.-]/g, '_').slice(0, 80);

const h = (v: unknown): string => hashString(typeof v === 'string' ? v : JSON.stringify(v ?? null)).slice(0, 16);

const drawnPage = (page: Page): boolean => !!page.render?.asset?.path && (page.render.status === 'ready' || page.render.status === 'stale') && !page.render.withheld;

/** Rank: major first, then by source (what the reader sees first), then page order. */
const SOURCE_RANK: Record<DirectorNoteSource, number> = { page_check: 0, device: 1, continuity: 2, look: 3, language: 4 };

const DEVICE_RANK: Record<DeviceProofNote['kind'], number> = { overflow: 0, reading_order: 1, small_type: 2, sfx_contrast: 3, wide_page: 4 };

/** How a QC finding reads as major: a stored severity, or a structured check of a character not matching. */
const QC_MAJOR = /\b(?:does(?:n'?t| not) match|missing|wrong|extra (?:arm|hand|finger|leg)|deformed|unreadable|cut off)\b/i;

export interface DirectorNotesOptions extends DeviceProofOptions {
  /** Leave out the phone proof (the Director's summary reads the cheaper sources only when it is told to). */
  device?: boolean;
}

/**
 * The comic's notes, ranked (major first). Dismissed notes stay in the list with `dismissed: true` so the Review
 * screen can show them under "Set aside"; callers that want the live ones filter them.
 */
export function directorNotes(doc: ComicDoc, opts: DirectorNotesOptions = {}): DirectorNote[] {
  if (!doc || !Array.isArray(doc.pages)) return [];
  const dismissedAt = doc.settings?.notes?.dismissed ?? {};
  const out: DirectorNote[] = [];
  const seen = new Set<string>();
  const push = (note: Omit<DirectorNote, 'dismissed'> & { dismissed?: boolean }) => {
    // One note per key (the list's React keys, a dismissal and a snooze each name exactly one note).
    if (seen.has(note.key)) return;
    seen.add(note.key);
    out.push({ ...note, dismissed: note.dismissed ?? dismissedAt[note.key] === note.hash });
  };
  const pages = [...doc.pages].sort((a, b) => a.n - b.n);

  // Page checks (QC): the saved notes of each drawn page, with the drawing check they belong to.
  for (const page of pages) {
    if (!drawnPage(page)) continue;
    const check = currentDrawingCheck(page);
    const findings = Array.isArray(page.render.qc?.findings) ? page.render.qc!.findings! : [];
    for (const note of savedReviewNotes(doc, page)) {
      const stored = note.issueIndex === undefined ? findings.find((f) => f.id === note.id) : undefined;
      const major = stored ? stored.severity === 'major' : QC_MAJOR.test(note.text);
      const panel = stored && stored.panel > 0 ? page.panels.find((p) => p.n === stored.panel) : undefined;
      const panelFix = panel && canServeToOwner(page.render.asset) && panelEditBounds(page, panel.n).ok ? { pageId: page.id, panelId: panel.id, panel: panel.n } : undefined;
      push({
        key: keyOf('qc', page.id, note.issueIndex === undefined ? note.id : `i${note.issueIndex}`),
        hash: h([check?.path, check?.checkedAt, note.text]),
        source: 'page_check',
        severity: major ? 'major' : 'minor',
        text: `Page ${page.n}: ${note.text}`,
        target: { pageId: page.id, page: page.n, ...(stored && stored.panel > 0 ? { panel: stored.panel } : {}) },
        lookPage: page.n,
        ...(panelFix && !note.readOnly ? { panelFix } : {}),
        ...(check ? { finding: { pageId: page.id, id: note.id, ...(note.issueIndex !== undefined ? { issueIndex: note.issueIndex } : {}), check, dismissed: note.dismissed } } : {}),
        dismissed: note.dismissed,
        ...(note.readOnly ? { readOnly: true } : {})
      });
    }
  }

  // The phone proof.
  if (opts.device !== false) {
    const proof = deviceProof(doc, opts).sort((a, b) => a.page - b.page || DEVICE_RANK[a.kind] - DEVICE_RANK[b.kind]);
    for (const p of proof) {
      push({
        key: keyOf('proof', p.kind, p.pageId),
        hash: h([p.kind, p.lineIds, p.panel, p.px]),
        source: 'device',
        severity: p.severity,
        text: p.text,
        target: { pageId: p.pageId, page: p.page, ...(p.panel ? { panel: p.panel } : {}), ...(p.lineIds.length ? { lineIds: p.lineIds } : {}) },
        devices: p.devices,
        ...(p.kind === 'overflow' || p.kind === 'small_type'
          ? { fix: { kind: 'relayout' as const, pageId: p.pageId, label: 'Re-place the balloons' } }
          : p.fix
            ? { fix: { kind: 'ops' as const, pageId: p.pageId, label: p.fix.label, ops: p.fix.ops } }
            : {}),
        lookPage: p.page
      });
    }
    // A landscape book: one note for the book, never one per page.
    const book = bookShapeProof(doc);
    if (book) push({ key: keyOf('proof', book.kind), hash: h([book.kind, doc.format?.pageAspect]), source: 'device', severity: book.severity, text: book.text, target: {}, devices: book.devices });
  }

  // The continuity ledger.
  let continuity: ReturnType<typeof lintContinuity> = [];
  try {
    continuity = lintContinuity(doc);
  } catch {
    continuity = [];
  }
  for (const issue of continuity) {
    const page = pages.find((p) => p.id === issue.pageId);
    push({
      // The words name who and what (two fields of one character, two holders of one item, two props gone): they make
      // each issue its own note.
      key: keyOf('cont', issue.pageId, issue.kind, h(issue.text).slice(0, 8), issue.castId ?? issue.prop),
      hash: h(issue.text),
      source: 'continuity',
      severity: issue.severity,
      text: issue.text,
      target: { pageId: issue.pageId, page: issue.n, ...(issue.castId ? { castId: issue.castId } : {}) },
      ...(page && drawnPage(page) ? { lookPage: issue.n } : {})
    });
  }

  // The cast cards.
  for (const c of doc.cast || []) {
    let findings: ReturnType<typeof lintLook> = [];
    try {
      findings = lintLook(c);
    } catch {
      findings = [];
    }
    for (const f of findings) {
      push({
        key: keyOf('look', c.id, f.rule, String(f.field)),
        hash: h(f.text),
        source: 'look',
        severity: f.rule === 'contradiction' ? 'major' : 'minor',
        text: `${(c.name || 'A character').trim()}: ${f.text}`,
        target: { castId: c.id },
        fix: { kind: 'cast', castId: c.id, label: 'Open the Cast tab' }
      });
    }
  }

  // Each edition's lines that stop it from publishing (one note per edition).
  for (const lang of Object.keys(doc.i18n?.editions ?? {}).sort()) {
    let problems: ReturnType<typeof translationProblems> = [];
    try {
      problems = translationProblems(doc, lang).filter((p) => p.blocking);
    } catch {
      problems = [];
    }
    if (!problems.length) continue;
    const name = languageSpec(lang)?.english || lang;
    const first = problems[0].ref;
    push({
      key: keyOf('lang', lang),
      hash: h(problems.map((p) => `${p.kind}:${p.ref.lineId}`)),
      source: 'language',
      severity: 'major',
      text: `${name} edition: ${problems.length === 1 ? '1 line needs' : `${problems.length} lines need`} a look before it can be published.`,
      target: { lang, ...(first.pageId ? { pageId: first.pageId, page: first.page } : {}) },
      fix: { kind: 'languages', lang, ...(first.lineId ? { lineId: first.lineId } : {}), label: `Review the ${name} edition` }
    });
  }

  return out
    .map((n, i) => ({ n, i }))
    .sort((a, b) => {
      const sev = Number(a.n.severity !== 'major') - Number(b.n.severity !== 'major');
      if (sev) return sev;
      const src = SOURCE_RANK[a.n.source] - SOURCE_RANK[b.n.source];
      if (src) return src;
      return (a.n.target.page ?? 1e6) - (b.n.target.page ?? 1e6) || a.i - b.i;
    })
    .map(({ n }) => n);
}

/** The notes still showing (not set aside). */
export const liveNotes = (notes: readonly DirectorNote[]): DirectorNote[] => notes.filter((n) => !n.dismissed);
