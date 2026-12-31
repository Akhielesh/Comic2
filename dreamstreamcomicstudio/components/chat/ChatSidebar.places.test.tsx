// @vitest-environment jsdom
// What Chat's sidebar offers besides chats: on the web the studio menu, notifications and the account's settings;
// inside the iPhone and iPad app, which has its own places and notices, exactly what it always had.
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ inApp: false }));
vi.mock('../../services/appHost', async (orig) => ({ ...(await orig<object>()), inAppWebView: () => h.inApp }));
vi.mock('../account/AccountContext', async (orig) => ({ ...(await orig<object>()), useAccount: () => ({ person: { id: 'u1', name: 'Ada Example' } }) }));
vi.mock('../NotificationBell', () => ({ NotificationBell: ({ onNavigate }: { onNavigate: (view: string) => void }) => <button onClick={() => onNavigate('dashboard')}>Notifications</button> }));

import { StudioNavProvider, type StudioNavValue } from '../nav/StudioNav';
import { ChatSidebar } from './ChatSidebar';

const noop = () => {};
const navigate = vi.fn();
const nav: StudioNavValue = { current: 'chat', signedIn: true, staff: false, open: noop, goHome: () => goHome(), signIn: noop, navigate };
const newChat = vi.fn();
const goHome = vi.fn();
const show = () =>
  render(
    <StudioNavProvider value={nav}>
      <ChatSidebar
        sessions={[]} projects={[]} activeId={null} hasMemory={false} userName="Ada Example"
        onSelect={noop} onNew={newChat} onDelete={noop} onRename={noop} onMoveToProject={noop} onNewProject={noop} onEditProject={noop}
        onDeleteProject={noop} onEditMemory={noop} onBack={noop} onOpenSearch={noop} onOpenLibrary={noop} onOpenDashboards={noop}
        onOpenGallery={noop} onOpenTools={noop}
      />
    </StudioNavProvider>
  );
/** The rows under the Theme choices in the account menu. */
const rows = (title: string) => {
  fireEvent.click(screen.getByTitle(title));
  const all = screen.getAllByRole('button').map((b) => b.textContent?.trim());
  return all.slice(all.indexOf('System') + 1, all.findIndex((t) => t?.startsWith('AAda')));
};

beforeEach(() => {
  h.inApp = false;
  navigate.mockReset();
  localStorage.clear();
});
afterEach(cleanup);

describe('Chat’s sidebar: the places around the chats', () => {
  it('on the web: the studio menu and the bell at the top, Chat’s own settings and the account’s at the foot', () => {
    show();
    expect(screen.getByRole('button', { name: 'DreamStream Chat Studio, switch studio' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(navigate).toHaveBeenCalledWith('dashboard');
    expect(rows('Account, theme and settings')).toEqual(['Chat settings', 'Account and settings']);
  });

  it('the mark is Chat Studio’s and opens Chat’s own first page, an empty chat, not DreamStream’s', () => {
    show();
    const mark = screen.getByRole('button', { name: 'DreamStream Chat Studio, home' });
    expect(mark.querySelector('svg')).toHaveAttribute('data-mark', 'chat');
    fireEvent.click(mark);
    expect(newChat).toHaveBeenCalledTimes(1);
    expect(goHome).not.toHaveBeenCalled();
  });

  it('folded to the rail, both are still there', () => {
    localStorage.setItem('ds_chat_sidebar_slim', '1');
    show();
    expect(screen.getByRole('button', { name: 'DreamStream Chat Studio, switch studio' })).toBeInTheDocument();
    const bell = screen.getByRole('button', { name: 'Notifications' });
    // On a phone held sideways the rail is taller than the screen: Settings scrolls into reach; the bell's panel is not cut.
    const scroller = screen.getByRole('button', { name: 'Settings' }).closest('.overflow-y-auto');
    expect(scroller).not.toBeNull();
    expect(scroller).not.toContainElement(bell);
  });

  it('inside the iPhone and iPad app nothing is new: no studio menu, no bell, the same rows under the same names', () => {
    h.inApp = true;
    show();
    expect(screen.queryByRole('button', { name: /switch studio/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Notifications' })).toBeNull();
    expect(rows('Account, theme & exit')).toEqual(['Settings', 'Back to app']);
  });
});
