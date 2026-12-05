// The `work-receipts` QA scene (ag-receipts): one <main>, the reply's receipt row beside its rating, Details with an
// Undo per change that really patches the scene's comic (recorded in window.__qaOps), and the drawing and changed-since
// states.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { clearQaOps, qaOps } from '../../../components/comicstudio/testing/qaController';
import { receiptCount } from '../../../shared/comic/receipt';
import scene, { workReceiptsSceneDoc } from './work-receipts';

const at = (search: string) => window.history.replaceState(null, '', `/qa/comic-qa.html?surface=app&scene=work-receipts${search}`);

afterEach(() => {
  cleanup();
  clearQaOps();
  localStorage.clear();
  at('');
});

const details = () => screen.getByRole('button', { name: /^Changed \d+ things/ });

describe('work-receipts QA scene', () => {
  it('one main; the row counts the changes and shares its line with the rating', () => {
    at('');
    render(<scene.Scene />);
    expect(scene.id).toBe('work-receipts');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    const reply = workReceiptsSceneDoc('balanced', 'landed').conversation.at(-1)!;
    expect(receiptCount(reply.receipt)).toBe(4);
    expect(details()).toHaveTextContent('Changed 4 things · Details');
    const row = document.querySelector('[data-receipt-row]') as HTMLElement;
    expect(within(row).getByRole('group', { name: 'Rate this reply' })).toBeInTheDocument();
  });

  it('Undo patches the comic for that one change; it then reads Undone', () => {
    at('');
    render(<scene.Scene />);
    fireEvent.click(details());
    fireEvent.click(screen.getByRole('button', { name: /^Undo: Story/ }));
    expect(qaOps().filter((op) => op.kind === 'patch')).toHaveLength(1);
    const story = document.querySelector('[data-receipt-item="brief"]') as HTMLElement;
    expect(story).toHaveAttribute('data-state', 'undone');
    expect(within(story).getByRole('button', { name: /^Redo: Story/ })).toBeInTheDocument();
    // The cast change is still in place, with its own Undo.
    expect(screen.getByRole('button', { name: /^Undo: Cast/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Keep the previous version/ })).toBeInTheDocument();
  });

  it('still drawing: page 1 has no button; changed since: the title says so and one step could not finish', () => {
    at('&state=drawing');
    render(<scene.Scene />);
    fireEvent.click(details());
    expect(screen.getByText('Drawing…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Keep the previous version/ })).toBeNull();
    cleanup();
    at('&state=changed');
    render(<scene.Scene />);
    expect(details()).toHaveTextContent('1 step couldn’t finish');
    fireEvent.click(details());
    expect(screen.getByText('Changed since, so it can’t be undone here.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Undo: Story/ })).toBeNull();
  });
});
