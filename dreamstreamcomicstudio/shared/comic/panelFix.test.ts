// Fix one panel (docs/features/pro-edit.md § Fix one panel): the quick-fix chips a drawn panel offers, the words each
// one sends, the Director's hint, and the page check scoped to the one redrawn panel. Pure; synthetic data only.
import { describe, expect, it } from 'vitest';
import type { Character, QcReport } from './doc.js';
import {
  PANEL_FIX_HINT_RE,
  QUICK_FIX_DETAIL_MAX,
  QUICK_FIX_IDS,
  issuePanel,
  panelCheckMissedLine,
  panelCheckPendingLine,
  panelFixJobs,
  pendingPanelCheck,
  quickFixInstruction,
  quickFixesFor,
  scopePanelCheck
} from './panelFix.js';

const sheet = { status: 'ready' as const, asset: { path: 'u/x/p/y/img/sheet.webp', source: 'generated' as const, at: 1 }, history: [] };
const person = (id: string, name: string, extra: Partial<Character> = {}): Character => ({ id, name, look: 'a look', tier: 'lead', sheet: { status: 'idle', history: [] }, ...extra }) as unknown as Character;
const cast = [
  person('c_ana', 'Ana'),
  person('c_rex', 'Rex', { kind: 'animal', sheet } as Partial<Character>),
  person('c_lamp', 'Lamp', { kind: 'object', sheet } as Partial<Character>)
];

describe('quickFixesFor: the chips a drawn panel offers', () => {
  it('hands, match (the first cast member with a drawn sheet), closer, brighter, expression (the first named member), say', () => {
    const fixes = quickFixesFor({ cast }, { castIds: ['c_ana', 'c_rex'] });
    expect(fixes.map((f) => f.id)).toEqual(['hands', 'match', 'closer', 'brighter', 'expression', 'say']);
    expect(fixes.map((f) => f.label)).toEqual(['Fix the hands', 'Match Rex to the sheet', 'Closer shot', 'Brighter', "Change Ana's expression…", "Say what's wrong"]);
    expect(fixes.find((f) => f.id === 'match')).toMatchObject({ castId: 'c_rex', mode: 'fix' });
    expect(fixes.find((f) => f.id === 'closer')!.mode).toBe('redraw');
    expect(fixes.filter((f) => f.ask).map((f) => f.id)).toEqual(['expression', 'say']);
    for (const f of fixes) expect(QUICK_FIX_IDS).toContain(f.id);
  });

  it('no sheet drawn: no match chip; no named cast (or only objects): no expression chip; never a pronoun', () => {
    expect(quickFixesFor({ cast }, { castIds: ['c_ana'] }).map((f) => f.id)).toEqual(['hands', 'closer', 'brighter', 'expression', 'say']);
    expect(quickFixesFor({ cast }, { castIds: ['c_lamp'] }).map((f) => f.id)).toEqual(['hands', 'closer', 'brighter', 'say']);
    expect(quickFixesFor({ cast }, { castIds: [] }).map((f) => f.id)).toEqual(['hands', 'closer', 'brighter', 'say']);
    for (const f of quickFixesFor({ cast }, { castIds: ['c_ana', 'c_rex'] })) expect(f.label).not.toMatch(/\b(he|she|they|him|her|them)\b/i);
  });

  it('kid words are short and plain, with no jargon ("sheet", "expression") and no age or name of the reader', () => {
    const fixes = quickFixesFor({ cast }, { castIds: ['c_ana', 'c_rex'] }, 'kid');
    expect(fixes.map((f) => f.label)).toEqual(['Fix the hands', 'Make Rex look right', 'Move in closer', 'Make it brighter', "Change Ana's face…", 'Tell me what to fix']);
    for (const f of fixes) {
      expect(f.label).not.toMatch(/sheet|expression|child|kid|years? old/i);
      if (f.ask) expect(`${f.ask.label} ${f.ask.placeholder}`).not.toMatch(/sheet|child|kid|years? old/i);
    }
  });
});

describe('quickFixInstruction: the words a chip sends (screened like any edit)', () => {
  it('each chip names what to change and to keep; match and expression use the name; say sends the words as typed', () => {
    expect(quickFixInstruction('hands')).toMatch(/^Fix the hands in this panel/);
    expect(quickFixInstruction('match', { name: 'Rex' })).toMatch(/^Match Rex to the character sheet/);
    expect(quickFixInstruction('closer')).toMatch(/closer shot of the same moment/);
    expect(quickFixInstruction('brighter')).toMatch(/brighter/);
    expect(quickFixInstruction('expression', { name: 'Ana', detail: '  relieved \n and tired ' })).toBe("Change Ana's expression in this panel to: relieved and tired. Keep the pose, outfit and everything else.");
    expect(quickFixInstruction('say', { detail: '  The cup is floating  ' })).toBe('The cup is floating');
  });

  it('a chip that needs words it does not have sends nothing (null), and a typed detail is bounded', () => {
    expect(quickFixInstruction('match')).toBeNull();
    expect(quickFixInstruction('expression', { name: 'Ana' })).toBeNull();
    expect(quickFixInstruction('expression', { detail: 'happy' })).toBeNull();
    expect(quickFixInstruction('say', { detail: '   ' })).toBeNull();
    expect(quickFixInstruction('say', { detail: 'x'.repeat(QUICK_FIX_DETAIL_MAX + 50) })).toHaveLength(QUICK_FIX_DETAIL_MAX);
  });
});

describe('PANEL_FIX_HINT_RE: a turn about one panel', () => {
  it.each(['fix panel 2 on page 3', 'the hands in panel #4 look wrong', 'Panels 1 and 2 are too dark', 'redraw the last panel', 'make the top panel brighter', 'fix that panel'])('matches %j', (say) => {
    expect(PANEL_FIX_HINT_RE.test(say)).toBe(true);
  });
  it.each(['draw page 3', 'make the comic longer', 'add a panel', 'panelize the page', 'a new chapter about a dog'])('ignores %j', (say) => {
    expect(PANEL_FIX_HINT_RE.test(say)).toBe(false);
  });
});

describe('panelFixJobs: what a panel fix prices', () => {
  it('one panel job (the comic\'s model one resolution step down; the check run is added by the estimate)', () => {
    expect(panelFixJobs()).toEqual([{ kind: 'panel', count: 1, label: 'panel fix' }]);
  });
});

describe('scopePanelCheck: the page check after one panel was redrawn', () => {
  const box = (x: number) => ({ x, y: 0, w: 0.1, h: 0.1 });
  const parent: QcReport = {
    score: 0.8,
    issues: ['Panel 1: the door is on the wrong side.', 'Panel 2: Ana has six fingers.', 'Panel 3: the cup floats.'],
    checkedAt: 1,
    legacyReview: { path: 'old', checkedAt: 1, notes: [] },
    panelBoxes: [box(0), box(0.2), box(0.4)],
    panelShapes: ['rect', 'rect', 'rect'],
    beats: [1, 2, 3],
    crosses: [],
    boxesFrom: 'vision',
    keepOut: [{ panel: 1, box: box(0), kind: 'face' }, { panel: 2, box: box(0.2), kind: 'hands' }],
    heads: [{ panel: 2, characterId: 'c_ana', head: { x: 0.25, y: 0.05 } }, { panel: 3, head: { x: 0.45, y: 0.05 } }],
    missingSpeakers: [{ panel: 2, castId: 'c_rex' }, { panel: 3, castId: 'c_ana' }],
    findings: [
      { id: 'f1', kind: 'identity', panel: 2, severity: 'major', note: 'Ana off-model' },
      { id: 'f2', kind: 'continuity', panel: 3, severity: 'minor', note: 'cup' },
      { id: 'f0', kind: 'style', panel: 0, severity: 'minor', note: 'old page-wide' }
    ]
  };
  const fresh: QcReport = {
    score: 0.95,
    issues: ['Panel 2: looks right now.', 'Panel 3: a new reading about the cup.', 'The page reads well.'],
    checkedAt: 9,
    panelBoxes: [box(0.9), box(0.9), box(0.9)],
    panelShapes: ['other', 'other', 'other'],
    beats: [3, 2, 1],
    keepOut: [{ panel: 2, box: box(0.21), kind: 'hands' }, { panel: 3, box: box(0.5), kind: 'face' }],
    heads: [{ panel: 2, characterId: 'c_ana', head: { x: 0.26, y: 0.06 } }],
    missingSpeakers: [],
    findings: [
      { id: 'n2', kind: 'identity', panel: 2, severity: 'minor', note: 'new panel 2' },
      { id: 'n3', kind: 'beat', panel: 3, severity: 'major', note: 'should be ignored' },
      { id: 'n0', kind: 'style', panel: 0, severity: 'minor', note: 'new page-wide' }
    ]
  };

  it('keeps the frames and every other panel\'s marks and findings; the fresh check speaks for panel 2 and the page', () => {
    const out = scopePanelCheck(parent, fresh, 2)!;
    // Geometry: the frames did not move.
    expect(out).toMatchObject({ panelBoxes: parent.panelBoxes, panelShapes: parent.panelShapes, beats: parent.beats, crosses: [], boxesFrom: 'vision' });
    // Score and time from the fresh check; the old issue-list review is gone.
    expect(out).toMatchObject({ score: 0.95, checkedAt: 9 });
    expect(out.legacyReview).toBeUndefined();
    // Issues: fresh about panel 2 or the page, then the parent's about the others.
    expect(out.issues).toEqual(['Panel 2: looks right now.', 'The page reads well.', 'Panel 1: the door is on the wrong side.', 'Panel 3: the cup floats.']);
    expect(out.keepOut).toEqual([parent.keepOut![0], fresh.keepOut![0]]);
    expect(out.heads).toEqual([parent.heads![1], fresh.heads![0]]);
    expect(out.missingSpeakers).toEqual([{ panel: 3, castId: 'c_ana' }]);
    expect(out.findings!.map((f) => f.id)).toEqual(['f2', 'n2', 'n0']);
  });

  it('no fresh check: the parent\'s report with an honest first line and a score no higher than 0.5 — never "fine"', () => {
    const out = scopePanelCheck(parent, undefined, 2, 77)!;
    expect(out.issues[0]).toBe(panelCheckMissedLine(2));
    expect(out.issues).not.toContain('Panel 2: Ana has six fingers.');
    expect(out.score).toBe(0.5);
    expect(out.checkedAt).toBe(77);
    expect(out.legacyReview).toBeUndefined();
    expect(out.keepOut!.every((k) => k.panel !== 2)).toBe(true);
    expect(out.findings!.map((f) => f.id)).toEqual(['f2']);
    expect(scopePanelCheck({ ...parent, score: 0.3 }, undefined, 2)!.score).toBe(0.3);
  });

  it('no parent: the fresh report as it is; issuePanel reads the panel a line names', () => {
    expect(scopePanelCheck(undefined, fresh, 2)).toBe(fresh);
    expect(scopePanelCheck(undefined, undefined, 2)).toBeUndefined();
    expect(issuePanel("Panel 12's picture is dark")).toBe(12);
    expect(issuePanel('The page is too busy')).toBeNull();
  });

  it('pendingPanelCheck: the report a fixed version carries until its check returns — the frames kept, "not checked yet" first', () => {
    const out = pendingPanelCheck(parent, 2, 55)!;
    // The frames (and so checked panel edges) carry over from the parent at once.
    expect(out).toMatchObject({ panelBoxes: parent.panelBoxes, panelShapes: parent.panelShapes, beats: parent.beats, crosses: [], boxesFrom: 'vision', checkedAt: 55 });
    expect(out.issues[0]).toBe(panelCheckPendingLine(2));
    expect(out.issues).not.toContain(panelCheckMissedLine(2));
    expect(out.issues).not.toContain('Panel 2: Ana has six fingers.');
    expect(out.issues).toContain('Panel 3: the cup floats.');
    expect(out.score).toBeLessThanOrEqual(0.5);
    expect(out.findings!.map((f) => f.id)).toEqual(['f2']);
    // The check then replaces it: the parent it scopes onto stays the version it started from.
    expect(scopePanelCheck(parent, fresh, 2)!.issues).not.toContain(panelCheckPendingLine(2));
    expect(pendingPanelCheck(undefined, 2)).toBeUndefined();
  });
});
