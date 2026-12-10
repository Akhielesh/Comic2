// The Director's notes card and its model (dr-eye): Set aside moves a note into the fold and focus to the next note,
// the free fix, Show me and Look closer call their hosts, and nothing on the card names a price. Synthetic notes only.
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { DirectorNote } from '../../../shared/comic/directorNotes';
import { makeQaDoc } from '../testing/qaFixtures';
import { DirectorNotesCard } from './DirectorNotesCard';
import { DEMO_NOTES } from './reviewDemo';
import { dismissOps, fixRunOf, lookCloserText, notesSummary } from './reviewModel';
import { isLookTurn } from '../../../shared/comic/lookGate';

afterEach(cleanup);

const Host: React.FC<{ onFix?: (n: DirectorNote) => void; onLook?: (p: number) => void; onShow?: (n: DirectorNote) => void }> = (props) => {
  const [notes, setNotes] = useState(DEMO_NOTES);
  return <DirectorNotesCard notes={notes} onDismiss={(n, d) => setNotes((all) => all.map((x) => (x.key === n.key ? { ...x, dismissed: d } : x)))} {...props} />;
};

describe('DirectorNotesCard', () => {
  it('lists live notes with Fix first on majors, and the set-aside fold', () => {
    render(<Host />);
    const card = screen.getByTestId('director-notes');
    expect(within(card).getByRole('status')).toHaveTextContent('4 notes · 1 set aside');
    expect(within(card).getAllByText('Fix first')).toHaveLength(3);
    expect(within(card).getByText('Set aside (1)')).toBeInTheDocument();
    expect(card.textContent).not.toMatch(/\$\s?\d|¢/);
  });

  it('Set aside moves the note into the fold and focus to the next note', async () => {
    render(<Host />);
    const first = screen.getAllByRole('button', { name: 'Set aside' })[0];
    first.focus();
    fireEvent.click(first);
    await waitFor(() => expect(screen.getByText('Set aside (2)')).toBeInTheDocument());
    await waitFor(() => expect(document.activeElement?.getAttribute('data-note-first')).toBe('proof:overflow:pg_4'));
  });

  it('the fix, Show me and Look closer call their hosts', () => {
    const onFix = vi.fn();
    const onLook = vi.fn();
    const onShow = vi.fn();
    render(<Host onFix={onFix} onLook={onLook} onShow={onShow} />);
    fireEvent.click(screen.getAllByRole('button', { name: /Re-place the balloons/ })[0]);
    expect(onFix).toHaveBeenCalledWith(expect.objectContaining({ key: 'proof:overflow:pg_4' }));
    fireEvent.click(screen.getByRole('button', { name: 'Look closer at page 2' }));
    expect(onLook).toHaveBeenCalledWith(2);
    fireEvent.click(screen.getAllByRole('button', { name: 'Show me' })[0]);
    expect(onShow).toHaveBeenCalledWith(expect.objectContaining({ key: 'qc:pg_2:f1' }));
  });
});

describe('reviewModel', () => {
  const doc = makeQaDoc('lake-1p');
  it('a page check dismisses through the #311 finding op; anything else through settings.notes', () => {
    const qc: DirectorNote = { ...DEMO_NOTES[0], finding: { pageId: 'pg_2', id: 'f1', check: { path: 'p.webp', checkedAt: 1 }, dismissed: false } };
    expect(dismissOps(doc, qc, true)).toEqual([{ op: 'finding', pageId: 'pg_2', id: 'f1', check: { path: 'p.webp', checkedAt: 1 }, patch: { dismissed: true } }]);
    const [op] = dismissOps(doc, DEMO_NOTES[1], true);
    expect(op).toEqual({ op: 'settings', patch: { notes: { dismissed: { 'proof:overflow:pg_4': 'h2' } } } });
    expect(dismissOps(doc, { ...DEMO_NOTES[1], readOnly: true }, true)).toEqual([]);
  });
  it('fixes are a free studio action or a tab', () => {
    expect(fixRunOf(DEMO_NOTES[1])).toEqual({ kind: 'act', action: { type: 'relayout_balloons', pageId: 'pg_4' } });
    expect(fixRunOf(DEMO_NOTES[2])).toEqual({ kind: 'client', action: { type: 'open_tab', tab: 'languages', review: { lang: 'es', lineId: 'ln_4' } } });
    expect(fixRunOf(DEMO_NOTES[0])).toBeNull();
  });
  it('"Look closer" passes the Director\'s look gate', () => {
    expect(isLookTurn(lookCloserText(3))).toBe(true);
  });
  it('the summary line', () => {
    expect(notesSummary([])).toBe('Nothing to look at: every check passed.');
    expect(notesSummary([{ ...DEMO_NOTES[4] }])).toBe('Nothing left to look at · 1 set aside');
  });
});
