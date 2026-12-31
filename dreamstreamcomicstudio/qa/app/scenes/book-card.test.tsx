// The `book-card` QA scene (KID-4): one <main>; a Simple start's set-up reply ends on the Book card in the real reply
// rows. A young creator reads Make it! with shares of the usage (never dollars); a grown-up on an own key reads Approve in
// dollars; a young creator who is short gets the shorter book that fits and "Ask a grown-up for more". Make it! and a free
// pick are recorded ops. Nothing reaches the network.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { clearQaOps } from '../../../components/comicstudio/testing/qaController';
import { resetUsageStatus } from '../../../components/comicstudio/conversation/testing/fixtures';
import scene, { BOOK_CARD_STATES, bookCardSceneDoc } from './book-card';

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=book-card${search}`);
const ops = () => (window as unknown as { __qaOps?: { kind: string; payload: unknown }[] }).__qaOps ?? [];

afterEach(() => {
  cleanup();
  clearQaOps();
  resetUsageStatus();
  at('');
});

describe('book-card QA scene', () => {
  it('a young creator: one <main>, the Book card with its three free rows, what is in the book and one Make it!, never dollars', async () => {
    at('');
    render(<scene.Scene />);
    expect(scene.id).toBe('book-card');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    const card = await screen.findByRole('region', { name: 'Your book' });
    expect(within(card).getByText('Bo and the Moon Kite')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: /^Look: / })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: /^Length: / })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: /^Characters: Bo \+ 1\. Change$/ })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Change what is in your book' })).toBeInTheDocument();
    expect(within(card).getAllByRole('button', { name: /^Make it! · / })).toHaveLength(1);
    expect(document.body.textContent).not.toMatch(/\$\s?\d/);
    fireEvent.click(within(card).getByRole('button', { name: /^Make it! · / }));
    await waitFor(() => expect(JSON.stringify(ops())).toContain('wp_qa_book'));
  });

  it('a grown-up on an own key: Approve, in dollars', async () => {
    at('&state=key');
    render(<scene.Scene />);
    const card = await screen.findByRole('region', { name: 'Your book' });
    expect(within(card).getByRole('button', { name: /^Approve · .*, the whole book$/ })).toBeInTheDocument();
    expect(card.textContent).toMatch(/\$\d/);
  });

  it('a young creator who is short: the shorter book that fits, Ask a grown-up for more, never a top-up', async () => {
    at('&state=short');
    render(<scene.Scene />);
    await screen.findByRole('region', { name: 'Your book' });
    const short = document.querySelector('[data-book-short]') as HTMLElement;
    expect(short).toHaveTextContent('Ask a grown-up for more.');
    expect(screen.queryByRole('button', { name: /get more|top up|buy/i })).toBeNull();
    expect(document.body.textContent).not.toMatch(/\$\s?\d/);
  });

  it('every state builds its comic, a book plan on the card', () => {
    for (const s of BOOK_CARD_STATES) {
      const doc = bookCardSceneDoc(s);
      expect(doc.workPlan?.kind).toBe('book');
      expect(doc.conversation.at(-1)?.cards?.[0]).toMatchObject({ type: 'work_plan', kind: 'book' });
    }
  });
});
