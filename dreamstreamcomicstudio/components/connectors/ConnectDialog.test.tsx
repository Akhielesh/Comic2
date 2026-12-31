import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CatalogEntry } from '../../services/connectorsApi';
import { ConnectDialog } from './ConnectDialog';

const entry = { id: 'github', displayName: 'GitHub', description: 'Build in your own repositories.', icon: 'Github', authType: 'user_oauth', requiredScopes: ['repo'], configured: true, oauthReady: true } as unknown as CatalogEntry;

afterEach(cleanup);

describe('the GitHub connect dialog', () => {
  it('says what linking means before its buttons, in the words the chat card and the account page use', () => {
    render(<ConnectDialog entry={entry} submitting={false} onSubmit={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'The agent can then read every repository this account can see. It asks before it changes or runs anything in one.',
      'It asks every time before it creates a repository, merges, opens an issue or changes a workflow file.',
      'It never deletes a repository.'
    ]);
    const last = screen.getByText('It never deletes a repository.');
    expect(last.compareDocumentPosition(screen.getByRole('button', { name: 'Connect GitHub' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('scrolls inside itself when the screen is shorter than it is, so its buttons can always be reached', () => {
    render(<ConnectDialog entry={entry} submitting={false} onSubmit={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByRole('dialog').firstElementChild?.className.split(' ')).toEqual(expect.arrayContaining(['max-h-full', 'overflow-y-auto']));
  });
});
