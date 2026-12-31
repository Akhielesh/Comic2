// The Director's notes card and its model (dr-eye): the chat's own list and number, one row for many pages that opens to
// them, the plan's small things in a closed group; Set aside moves a note into the fold and focus to the next row, the
// free fix, Show me and Look closer call their hosts, and nothing on the card names a price. Synthetic comics only.
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { DirectorNote } from '../../../shared/comic/directorNotes';
import { makeQaDoc } from '../testing/qaFixtures';
import { DirectorNotesCard } from './DirectorNotesCard';
import { DEMO_CHANGED, DEMO_NOTES, DEMO_PLAN, listOfNotes } from './reviewDemo';
import { dismissAllOps, dismissOps, fixRunOf, lookCloserText, notesSummary, reviewList, rowOfNote, type ReviewRow } from './reviewModel';
import { bookReview, nothingNoted } from '../../../shared/comic/bookReview';
import { directorNotes } from '../../../shared/comic/directorNotes';
import { applyOps } from '../../../shared/comic/ops';
import { pageSpecHash, type ComicDoc, type Page } from '../../../shared/comic/doc';
import { partsOf } from '../../../shared/comic/parts';
import { reviewDemoDoc, reviewDemoLongDoc } from './reviewCardDemo';
import { reviewSceneDoc } from '../../../qa/app/scenes/review';
import { isLookTurn } from '../../../shared/comic/lookGate';

afterEach(cleanup);

const Host: React.FC<{ onFix?: (n: DirectorNote) => void; onLook?: (p: number) => void; onShow?: (r: ReviewRow) => void }> = (props) => {
  const [notes, setNotes] = useState(DEMO_NOTES);
  return <DirectorNotesCard list={listOfNotes(notes)} onDismiss={(gone, d) => setNotes((all) => all.map((x) => (gone.some((n) => n.key === x.key) ? { ...x, dismissed: d } : x)))} {...props} />;
};

describe('DirectorNotesCard', () => {
  it('lists live notes with Fix first on majors, and the set-aside fold', () => {
    render(<Host />);
    const card = screen.getByTestId('director-notes');
    expect(within(card).getByRole('status')).toHaveTextContent('4 things to look at · 1 set aside');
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

  it('a Set aside that did not save leaves focus on the button (nothing moved)', async () => {
    const onDismiss = vi.fn(async () => false);
    render(<DirectorNotesCard list={listOfNotes(DEMO_NOTES)} onDismiss={onDismiss} onShow={() => undefined} />);
    const button = screen.getAllByRole('button', { name: 'Set aside' })[1];
    button.focus();
    fireEvent.click(button);
    await waitFor(() => expect(onDismiss).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(document.activeElement).toBe(button);
  });

  it('"Fix panel N" opens and closes that note\'s panel fixes; nothing shows until it is tapped', () => {
    const note = { ...DEMO_NOTES[0], panelFix: { pageId: 'pg_2', panelId: 'pn_3', panel: 3 } };
    const renderPanelFix = vi.fn(() => <p>Quick fixes here</p>);
    render(<DirectorNotesCard list={listOfNotes([note])} renderPanelFix={renderPanelFix} />);
    expect(renderPanelFix).not.toHaveBeenCalled();
    const toggle = screen.getByRole('button', { name: 'Fix panel 3' });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(toggle.getAttribute('aria-controls')!)).toHaveTextContent('Quick fixes here');
    fireEvent.click(toggle);
    expect(screen.queryByText('Quick fixes here')).toBeNull();
    // A note set aside, or a host without panel fixes, shows no toggle.
    cleanup();
    render(<DirectorNotesCard list={listOfNotes([{ ...note, dismissed: true }])} renderPanelFix={renderPanelFix} />);
    expect(screen.queryByRole('button', { name: 'Fix panel 3' })).toBeNull();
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

describe('one row for many pages, and the plan’s small things', () => {
  it('a row for many pages opens to its pages, each with its own buttons', () => {
    const onOpen = vi.fn();
    const onShow = vi.fn();
    render(<DirectorNotesCard list={listOfNotes([], { rows: [DEMO_CHANGED] })} onOpen={onOpen} onShow={onShow} />);
    expect(screen.getByRole('status')).toHaveTextContent('1 thing to look at');
    const row = document.querySelector('[data-note="changed:book"]') as HTMLElement;
    expect(row).toHaveTextContent('Pages 1 to 5');
    fireEvent.click(within(row).getByRole('button', { name: 'Open the pages' }));
    expect(onOpen).toHaveBeenLastCalledWith({ type: 'open_tab', tab: 'pages' });
    const toggle = within(row).getByRole('button', { name: 'Show the 5 pages' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('note-pages')).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const pages = screen.getByTestId('note-pages');
    expect(document.getElementById(toggle.getAttribute('aria-controls')!)).toBe(pages);
    expect(pages.querySelectorAll('[data-note]')).toHaveLength(5);
    const fourth = pages.querySelector('[data-note="changed:pg_4"]') as HTMLElement;
    fireEvent.click(within(fourth).getByRole('button', { name: 'Open page 4' }));
    expect(onOpen).toHaveBeenLastCalledWith({ type: 'open_page', pageId: 'pg_4' });
    fireEvent.click(within(fourth).getByRole('button', { name: 'Show me' }));
    expect(onShow).toHaveBeenLastCalledWith(expect.objectContaining({ page: 4 }));
    // Still one thing to look at, open or not.
    expect(screen.getByRole('status')).toHaveTextContent('1 thing to look at');
  });

  it('notes that are only about the plan wait in a closed group under the list', () => {
    render(<DirectorNotesCard list={listOfNotes([DEMO_NOTES[0]], { plan: [rowOfNote(DEMO_PLAN)] })} onDismiss={() => undefined} />);
    expect(screen.getByRole('status')).toHaveTextContent('1 thing to look at');
    const group = document.querySelector('[data-note-group="plan"]') as HTMLDetailsElement;
    expect(group.open).toBe(false);
    expect(group.querySelector('summary')).toHaveTextContent('Small things in the plan (1)');
    expect(within(group).getByText(/the lantern is given to NILA again/i)).toBeInTheDocument();
  });
});

describe('the review list is the chat’s list', () => {
  /** Eight drawn pages with their checks; the look changed since, page 2 and the cover have a note of their own. */
  const newLook = (): ComicDoc => {
    const doc = reviewDemoDoc(8, { 2: [{ panel: 2, severity: 'major', note: 'the lantern is in the wrong hand' }] });
    return { ...doc, style: { ...doc.style, spec: 'soft chalk on dark paper' } } as ComicDoc;
  };
  /** The same thing written about somebody on two pages in a row: a note about the plan alone. */
  const repeated = (): ComicDoc => {
    const doc = makeQaDoc('deep-40p');
    const who = doc.pages[1].panels.flatMap((p) => p.castIds)[0] ?? doc.cast[0].id;
    doc.pages = doc.pages.map((p, i) => (i < 2 ? ({ ...p, continuity: { cast: { [who]: { outfit: 'red coat', marks: ['a scar'] } } } } as unknown as Page) : p));
    for (const p of doc.pages) if (p.render.asset) p.render = { ...p.render, specHash: pageSpecHash(doc, p), parts: partsOf(doc, p) };
    return doc;
  };

  it.each([
    ['a few faults', () => reviewDemoDoc()],
    ['a long book', reviewDemoLongDoc],
    ['a new look for every page', newLook],
    ['small letters on many pages', () => makeQaDoc('deep-40p')],
    ['the plan repeats itself', repeated],
    ['the scene', reviewSceneDoc]
  ])('%s: the same rows in the same order with the same words, and the same number', (_, make) => {
    const doc = make();
    const chat = bookReview(doc).lines;
    const list = reviewList(doc);
    expect(chat.length).toBeGreaterThan(0);
    expect(list.rows.map((r) => [r.key, r.text])).toEqual(chat.map((l) => [l.key, l.text]));
    expect(notesSummary(list)).toBe(`${chat.length} ${chat.length === 1 ? 'thing' : 'things'} to look at${list.aside.length ? ` · ${list.aside.length} set aside` : ''}`);
    render(<DirectorNotesCard list={list} />);
    expect(screen.getByRole('status')).toHaveTextContent(notesSummary(list));
  });

  it('every row has its place, as the chat’s card heads it, and at least one way on', () => {
    const list = reviewList(newLook());
    expect(list.rows.map((r) => r.where)).toEqual(['Page 2', 'Pages 1 to 8']);
    expect(list.rows[0]).toMatchObject({ page: 2, panel: { panel: 2 }, note: { source: 'page_check' } });
    expect(list.rows[1].open).toEqual({ label: 'Open the pages', client: { type: 'open_tab', tab: 'pages' } });
    expect(list.rows[1].pages!.map((p) => p.open!.label)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => `Open page ${n}`));
  });

  it('small letters on many pages: one row, and its pages keep their free fix, Look closer and Set aside', () => {
    const doc = makeQaDoc('deep-40p');
    const row = reviewList(doc).rows.find((r) => r.key === 'proof:small_type:book')!;
    expect(row.text).toBe('On a phone, the words are small to read.');
    expect(row.pages!.length).toBeGreaterThan(3);
    expect(row.pages!.every((p) => p.note?.key === p.key && /^\d+ balloons?$/.test(p.text))).toBe(true);
    // No pixel sizes and no floor for a person to read.
    expect(JSON.stringify([row.text, row.pages!.map((p) => p.text)])).not.toMatch(/px|floor/);
    // Set aside on the row sets all of them aside in one step, and the line is gone from both lists.
    const [op, ...rest] = dismissAllOps(doc, row.pages!.map((p) => p.note!));
    expect(rest).toEqual([]);
    const after = applyOps(doc, [op]);
    expect(reviewList(after).rows.some((r) => r.key.startsWith('proof:small_type:'))).toBe(false);
    expect(bookReview(after).lines.length).toBe(reviewList(after).rows.length);
    expect(reviewList(after).aside.length).toBeGreaterThanOrEqual(row.pages!.length);
  });

  it('what only the plan says is out of the number and never lost: the group has the rest of the notes', () => {
    const doc = repeated();
    const list = reviewList(doc);
    expect(list.plan.length).toBeGreaterThan(0);
    expect(list.plan.every((r) => r.key.startsWith('cont:'))).toBe(true);
    const shown = new Set([...list.rows, ...list.plan, ...list.aside].flatMap((r) => [r.key, ...(r.pages ?? []).map((p) => p.key)]));
    expect(directorNotes(doc).filter((n) => !shown.has(n.key))).toEqual([]);
  });

  it('a young creator reads the chat’s everyday words here too', () => {
    const doc = reviewDemoDoc();
    const list = reviewList(doc, (t) => t.toUpperCase());
    expect(list.rows.every((r) => r.text === r.text.toUpperCase())).toBe(true);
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
    // The cast note's fix opens the Cast tab (its label says so).
    expect(fixRunOf({ ...DEMO_NOTES[0], fix: { kind: 'cast', castId: 'c1', label: 'Open the Cast tab' } })).toEqual({ kind: 'client', action: { type: 'open_tab', tab: 'cast' } });
    // Free ops (Renumber the panels) are a patch with their label.
    const ops = [{ op: 'panels_order' as const, pageId: 'pg_2', order: ['b', 'a'] }];
    expect(fixRunOf({ ...DEMO_NOTES[0], fix: { kind: 'ops', pageId: 'pg_2', label: 'Renumber the panels', ops } })).toEqual({ kind: 'patch', ops, label: 'Renumber the panels' });
  });
  it('"Look closer" passes the Director\'s look gate', () => {
    expect(isLookTurn(lookCloserText(3))).toBe(true);
  });
  it('the summary line', () => {
    expect(notesSummary(listOfNotes([DEMO_NOTES[4]]))).toBe('Nothing left to look at · 1 set aside');
    expect(notesSummary(listOfNotes([DEMO_NOTES[0]]))).toBe('1 thing to look at');
    // The plan's small things are never in the number.
    expect(notesSummary(listOfNotes([], { plan: [rowOfNote(DEMO_PLAN)] }))).toBe('Nothing noted.');
  });
  it('with nothing noted it says what the chat says, and never that a page without a check is fine', () => {
    // Drawn pages with nothing on them: checked, partly checked, not checked.
    const quiet = (checked: number): ComicDoc => {
      const book = reviewDemoDoc(4, {});
      return { ...book, pages: book.pages.map((p, i) => (i < checked ? p : { ...p, render: { ...p.render, qc: undefined } })) };
    };
    for (const [checked, words] of [
      [4, 'Nothing noted. These are the checks made when each page was drawn, not a new look at the pictures.'],
      [1, 'Nothing noted. These are the checks made when each page was drawn, not a new look at the pictures.'],
      [0, 'None of the drawn pages has a check of its own, so nothing is noted.']
    ] as const) {
      const made = quiet(checked);
      const list = reviewList(made);
      expect(list.rows).toEqual([]);
      expect(notesSummary(list)).toBe(words);
      expect(notesSummary(list)).toBe(nothingNoted(made, bookReview(made)));
    }
  });
});
