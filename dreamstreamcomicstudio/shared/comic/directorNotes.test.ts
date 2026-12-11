// The Director's notes (dr-eye): ranked from stored data, with stable keys and hashes; dismissals hold until the
// thing changes. Synthetic comics only.
import { describe, expect, it } from 'vitest';
import { makeQaDoc } from '../../components/comicstudio/testing/qaFixtures';
import type { ComicDoc, Page } from './doc';
import { directorNotes, liveNotes } from './directorNotes';
import { normalizeNoteQuiet, withDismissed, withMuted, withSnoozed, NOTE_QUIET_LIMITS } from './noteQuiet';
import { hasNoticedMark, NOTICED_MARK, noticedBlocked, noticedMarkTail, noticedOf, recentlyNoticed, stripNoticedMark } from './noticed';
import { lintContinuity } from './continuity';
import { normalizeDoc } from './doc';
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

  it('a cast card that contradicts itself is a major note; its fix says what it opens (the Cast tab)', () => {
    const doc = base();
    doc.cast = doc.cast.map((c, i) => (i === 0 ? { ...c, look: { ...c.look, summary: 'a green-skinned girl', skin: 'blue' } } : c));
    const look = directorNotes(doc, noDevice).find((n) => n.source === 'look')!;
    expect(look).toMatchObject({ severity: 'major', fix: { kind: 'cast', castId: doc.cast[0].id, label: 'Open the Cast tab' } });
  });

  it('a page check about one panel whose edges the drawing check measured offers that panel\'s quick fixes', () => {
    const doc = base();
    const page = doc.pages.find(proofablePage)!;
    // Without measured edges: no panel fix (the board's "Fix a panel" offers no target there either).
    expect(directorNotes(doc, noDevice)[0].panelFix).toBeUndefined();
    const measured = {
      ...doc,
      pages: doc.pages.map((p) =>
        p.id === page.id
          ? ({
              ...p,
              render: {
                ...p.render,
                qc: {
                  ...p.render.qc!,
                  boxesFrom: 'vision',
                  panelBoxes: [
                    { x: 0, y: 0, w: 0.5, h: 0.5 },
                    { x: 0.5, y: 0, w: 0.5, h: 0.5 },
                    { x: 0, y: 0.5, w: 0.5, h: 0.5 },
                    { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }
                  ],
                  beats: [1, 2, 3, 4],
                  crosses: [],
                  panelShapes: ['rect', 'rect', 'rect', 'rect']
                }
              }
            } as Page)
          : p
      )
    } as ComicDoc;
    const note = directorNotes(measured, noDevice)[0];
    expect(note.panelFix).toEqual({ pageId: page.id, panelId: page.panels[1].id, panel: 2 });
    // Held-back art never gets one.
    const held = { ...measured, pages: measured.pages.map((p) => (p.id === page.id ? ({ ...p, render: { ...p.render, withheld: true } } as unknown as Page) : p)) } as ComicDoc;
    expect(directorNotes(held, noDevice).some((n) => n.panelFix)).toBe(false);
  });

  it('continuity notes that share a page, a kind and a person are still one note each, with their own keys', () => {
    const doc = makeQaDoc('deep-40p');
    const who = doc.pages[1].panels.flatMap((p) => p.castIds)[0] ?? doc.cast[0].id;
    const twice = { cast: { [who]: { outfit: 'red coat', marks: ['a scar'] } } };
    const ledger = { ...doc, pages: doc.pages.map((p, i) => (i < 2 ? ({ ...p, continuity: twice } as unknown as Page) : p)) } as ComicDoc;
    const repeats = lintContinuity(ledger).filter((i) => i.kind === 'repeats' && i.n === 2);
    expect(repeats).toHaveLength(2);
    expect(repeats.every((i) => i.castId === who)).toBe(true);
    const notes = directorNotes(ledger, noDevice).filter((n) => n.source === 'continuity' && n.target.page === 2);
    const keys = notes.map((n) => n.key);
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(2);
    for (const k of keys) expect(k).toMatch(/^[A-Za-z0-9:_.-]{1,80}$/);
    // Setting one aside leaves the other live.
    const aside = { ...ledger, settings: { ...ledger.settings, notes: withDismissed(undefined, notes[0].key, notes[0].hash) } };
    const after = directorNotes(aside, noDevice).filter((n) => n.source === 'continuity' && n.target.page === 2);
    expect(after.map((n) => n.dismissed)).toEqual([true, false]);
  });

  it('a landscape book has one book note among the phone proof, never one per page', () => {
    const doc = makeQaDoc('lake-1p');
    const landscape = { ...doc, format: { ...doc.format, pageAspect: '16:9' } } as ComicDoc;
    const notes = directorNotes(landscape, { plansFor: () => [] });
    const book = notes.filter((n) => n.key === 'proof:landscape_book');
    expect(book).toHaveLength(1);
    expect(book[0]).toMatchObject({ source: 'device', severity: 'minor', target: {} });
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

  it('asks for the mark, and the mark (not a page number or a name) is the mention', () => {
    const n = noticedOf(base())!;
    expect(n.line).toContain(NOTICED_MARK);
    expect(hasNoticedMark(`One more thing: Bea's dress drifts from her sheet on page 1. ${NOTICED_MARK}`)).toBe(true);
    expect(hasNoticedMark('One more thing: [noticed]')).toBe(true);
    // A short cast name inside other words, or the same page named for another reason, is never a mention.
    expect(hasNoticedMark('Page 1 is now at night. I also added a frog.')).toBe(false);
    expect(stripNoticedMark(`Done. One more thing: page 1 looks cramped. ${NOTICED_MARK}`)).toBe('Done. One more thing: page 1 looks cramped.');
    expect(stripNoticedMark(`It drifts [[ noticed ]]. Then more.`)).toBe('It drifts. Then more.');
    expect(stripNoticedMark('No mark here.')).toBe('No mark here.');
  });

  it('a stream holds back a tail that may still grow into the mark, and nothing else', () => {
    expect(noticedMarkTail('cramped. [[not')).toBe('cramped. '.length);
    expect(noticedMarkTail('cramped. [')).toBe('cramped. '.length);
    expect(noticedMarkTail('cramped. [[noticed]')).toBe('cramped. '.length);
    expect(noticedMarkTail('plain words')).toBe('plain words'.length);
    expect(noticedMarkTail('a [link] then')).toBe('a [link] then'.length);
  });

  it('a reply that brought it up keeps it quiet for a few messages, chips or not (msg.noticed survives a reload)', () => {
    const doc = base();
    const first = noticedOf(doc)!;
    const said = normalizeDoc({ ...doc, conversation: [...doc.conversation, { id: 'm9', role: 'assistant' as const, text: 'Which page next?', at: 9, noticed: first.key }] });
    expect(said.conversation[said.conversation.length - 1].noticed).toBe(first.key);
    expect(recentlyNoticed(said.conversation).has(first.key)).toBe(true);
    expect(noticedOf(said)?.key).not.toBe(first.key);
    // A bad key is dropped on load.
    const bad = normalizeDoc({ ...doc, conversation: [{ id: 'm1', role: 'assistant' as const, text: 'x', at: 1, noticed: 'bad key!' }] });
    expect(bad.conversation[0].noticed).toBeUndefined();
  });

  it('a comic with nothing major says nothing', () => {
    expect(noticedOf(withQc(makeQaDoc('lake-1p'), [{ id: 'f2', panel: 3, severity: 'minor', note: 'A little flat' }]), { notes: [] })).toBeNull();
  });
});
