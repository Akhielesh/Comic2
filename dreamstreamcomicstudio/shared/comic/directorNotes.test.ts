// The Director's notes (dr-eye): ranked from stored data, with stable keys and hashes; dismissals hold until the
// thing changes. Synthetic comics only.
import { describe, expect, it } from 'vitest';
import { makeQaDoc } from '../../components/comicstudio/testing/qaFixtures';
import type { ComicDoc, Page } from './doc';
import { directorNotes, liveNotes } from './directorNotes';
import { normalizeNoteQuiet, withDismissed, withMuted, withSnoozed, NOTE_QUIET_LIMITS } from './noteQuiet';
import { noticedBlocked, noticedOf, recentlyNoticed } from './noticed';
import { proofablePage } from './deviceProof';

const withQc = (doc: ComicDoc, findings: { id: string; panel: number; severity: 'minor' | 'major'; note: string }[]): ComicDoc => {
  const page = doc.pages.find(proofablePage)!;
  const qc = { score: 0.8, issues: [], checkedAt: 1_700_000_000_000, findings: findings.map((f) => ({ ...f, kind: 'identity' as const })) };
  return { ...doc, pages: doc.pages.map((p) => (p.id === page.id ? ({ ...p, render: { ...p.render, qc } } as Page) : p)) };
};

const base = () => withQc(makeQaDoc('lake-1p'), [
  { id: 'f1', panel: 2, severity: 'major', note: "Bea's dress doesn't match her sheet" },
  { id: 'f2', panel: 3, severity: 'minor', note: 'The pond reads a little flat' }
]);

const noDevice = { device: false } as const;

describe('directorNotes', () => {
  it('ranks majors first and carries the page, panel and the #311 finding with its drawing check', () => {
    const notes = directorNotes(base(), noDevice);
    expect(notes[0]).toMatchObject({ source: 'page_check', severity: 'major', target: { panel: 2 }, lookPage: 1 });
    expect(notes[0].text).toMatch(/^Page 1: Panel 2 · Bea's dress/);
    expect(notes[0].finding).toMatchObject({ id: 'f1', dismissed: false, check: { checkedAt: 1_700_000_000_000 } });
    const minor = notes.find((n) => n.key.endsWith(':f2'))!;
    expect(minor.severity).toBe('minor');
  });

  it('a cast card that contradicts itself is a major note with its card as the fix', () => {
    const doc = base();
    doc.cast = doc.cast.map((c, i) => (i === 0 ? { ...c, look: { ...c.look, summary: 'a green-skinned girl', skin: 'blue' } } : c));
    const look = directorNotes(doc, noDevice).find((n) => n.source === 'look')!;
    expect(look).toMatchObject({ severity: 'major', fix: { kind: 'cast', castId: doc.cast[0].id } });
  });

  it('keys are stable and storable; the hash follows what the note is about', () => {
    const a = directorNotes(base(), noDevice);
    const b = directorNotes(base(), noDevice);
    expect(a.map((n) => [n.key, n.hash])).toEqual(b.map((n) => [n.key, n.hash]));
    for (const n of a) expect(n.key).toMatch(/^[A-Za-z0-9:_.-]{1,80}$/);
    const changed = withQc(makeQaDoc('lake-1p'), [{ id: 'f1', panel: 2, severity: 'major', note: 'Something else now' }]);
    expect(directorNotes(changed, noDevice)[0].hash).not.toBe(a[0].hash);
  });

  it('a dismissal holds at its hash only (non-QC notes through settings.notes.dismissed)', () => {
    const doc = base();
    doc.cast = doc.cast.map((c, i) => (i === 0 ? { ...c, look: { ...c.look, summary: 'a green-skinned girl', skin: 'blue' } } : c));
    const look = directorNotes(doc, noDevice).find((n) => n.source === 'look')!;
    const quiet = { ...doc, settings: { ...doc.settings, notes: withDismissed(undefined, look.key, look.hash) } };
    expect(directorNotes(quiet, noDevice).find((n) => n.key === look.key)!.dismissed).toBe(true);
    expect(liveNotes(directorNotes(quiet, noDevice)).some((n) => n.key === look.key)).toBe(false);
    const stale = { ...quiet, settings: { ...quiet.settings, notes: withDismissed(undefined, look.key, 'other') } };
    expect(directorNotes(stale, noDevice).find((n) => n.key === look.key)!.dismissed).toBe(false);
  });

  it('a comic with nothing stored has no notes', () => {
    const doc = makeQaDoc('lake-1p');
    const clean = { ...doc, pages: doc.pages.map((p) => ({ ...p, render: { ...p.render, qc: undefined } }) as Page) };
    expect(directorNotes(clean, noDevice).filter((n) => n.source === 'page_check')).toEqual([]);
  });
});

describe('noteQuiet', () => {
  it('normalizes: bad keys and hashes go, empty parts go, each part is bounded', () => {
    expect(normalizeNoteQuiet({ dismissed: { 'ok:1': 'abc', 'bad key': 'x', 'k:2': 5 }, muted: ['a:b', 'a:b', '<x>'], junk: 1 })).toEqual({ dismissed: { 'ok:1': 'abc' }, muted: ['a:b'] });
    expect(normalizeNoteQuiet({})).toBeUndefined();
    expect(normalizeNoteQuiet('nope')).toBeUndefined();
    const many = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`k:${i}`, 'h']));
    expect(Object.keys(normalizeNoteQuiet({ snoozed: many })!.snoozed!)).toHaveLength(NOTE_QUIET_LIMITS.entries);
  });
  it('withDismissed restores with null; withSnoozed and withMuted replace their entry', () => {
    const q = withDismissed(withDismissed(undefined, 'k:1', 'h1'), 'k:1', null);
    expect(q.dismissed).toEqual({});
    expect(withSnoozed({ snoozed: { 'k:1': 'old' } }, 'k:1', 'new').snoozed).toEqual({ 'k:1': 'new' });
    expect(withMuted({ muted: ['k:1'] }, 'k:1').muted).toEqual(['k:1']);
  });
});

describe('noticedOf', () => {
  it('picks the top live major note with its two free chips', () => {
    const n = noticedOf(base())!;
    expect(n.note.source).toBe('page_check');
    expect(n.line).toMatch(/^NOTICED/);
    expect(n.steps.map((s) => s.label)).toEqual(['Not now', "Don't mention again"]);
    expect(n.steps[0].action).toEqual({ type: 'note_quiet', key: n.key, hash: n.hash, how: 'snooze' });
    expect(n.steps.every((s) => s.usd === 0)).toBe(true);
  });

  it('is quiet when snoozed at the same hash, muted, or mentioned in the last messages', () => {
    const doc = base();
    const first = noticedOf(doc)!;
    const snoozed = { ...doc, settings: { ...doc.settings, notes: withSnoozed(undefined, first.key, first.hash) } };
    expect(noticedOf(snoozed)?.key).not.toBe(first.key);
    const muted = { ...doc, settings: { ...doc.settings, notes: withMuted(undefined, first.key) } };
    expect(noticedOf(muted)?.key).not.toBe(first.key);
    const said = { ...doc, conversation: [...doc.conversation, { id: 'm1', role: 'assistant' as const, text: 'Done.', at: 1, nextSteps: first.steps }] };
    expect(recentlyNoticed(said.conversation).has(first.key)).toBe(true);
    expect(noticedOf(said)?.key).not.toBe(first.key);
  });

  it('a snooze lifts when the note changes', () => {
    const doc = base();
    const first = noticedOf(doc)!;
    const changed = withQc(makeQaDoc('lake-1p'), [{ id: 'f1', panel: 2, severity: 'major', note: 'A different problem' }]);
    const snoozed = { ...changed, settings: { ...changed.settings, notes: withSnoozed(undefined, first.key, first.hash) } };
    expect(noticedOf(snoozed)?.key).toBe(first.key);
  });

  it('never while an Approve is open or a plan of work waits', () => {
    const doc = base();
    const gated = { ...doc, gate: { id: 'g1', status: 'open', title: 'Draw', estimateUsd: 0.1, reason: 'redraw' } } as unknown as ComicDoc;
    expect(noticedBlocked(gated)).toBe(true);
    expect(noticedOf(gated)).toBeNull();
    const planned = { ...doc, workPlan: { id: 'w1', status: 'proposed' } } as unknown as ComicDoc;
    expect(noticedOf(planned)).toBeNull();
  });

  it('never while the last reply holds an open question', () => {
    const doc = base();
    const asked = {
      ...doc,
      conversation: [...doc.conversation, { id: 'm2', role: 'assistant' as const, text: 'Which?', at: 2, cards: [{ type: 'options' as const, id: 'c1', question: 'Which?', choices: [{ id: 'a', label: 'A' }] }] }]
    } as ComicDoc;
    expect(noticedOf(asked)).toBeNull();
  });

  it('a comic with nothing major says nothing', () => {
    expect(noticedOf(withQc(makeQaDoc('lake-1p'), [{ id: 'f2', panel: 3, severity: 'minor', note: 'A little flat' }]), { notes: [] })).toBeNull();
  });
});
