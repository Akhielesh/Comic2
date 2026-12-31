// What an empty list of chats says: on a new device "No chats yet" is only true once the account has answered.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { ChatSidebar } from './ChatSidebar';

const noop = () => {};
const list = (accountChats?: 'asking' | 'here' | 'unreached') => (
  <ChatSidebar
    sessions={[]}
    projects={[]}
    activeId={null}
    hasMemory={false}
    userName="Rowan"
    accountChats={accountChats}
    onSelect={noop}
    onNew={noop}
    onDelete={noop}
    onRename={noop}
    onMoveToProject={noop}
    onNewProject={noop}
    onEditProject={noop}
    onDeleteProject={noop}
    onEditMemory={noop}
    onBack={noop}
    onOpenSearch={noop}
    onOpenLibrary={noop}
    onOpenDashboards={noop}
    onOpenGallery={noop}
    onOpenTools={noop}
  />
);

afterEach(cleanup);

describe('an empty list of chats', () => {
  it('says that the chats are on their way until the account has answered', () => {
    const { rerender } = render(list('asking'));
    expect(screen.getByRole('status')).toHaveTextContent('Getting your chats…');
    expect(screen.queryByText(/No chats yet/)).toBeNull();
    rerender(list('here'));
    expect(screen.getByRole('status')).toHaveTextContent('No chats yet. Start a new one.');
  });

  it('says that they could not be loaded, and what helps', () => {
    render(list('unreached'));
    expect(screen.getByRole('status')).toHaveTextContent('Your saved chats could not be loaded. Reload the page to try again.');
  });

  it('says "No chats yet" to somebody who is not signed in', () => {
    render(list());
    expect(screen.getByRole('status')).toHaveTextContent('No chats yet.');
  });
});
