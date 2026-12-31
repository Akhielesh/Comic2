// Chat's sidebar on touch (fx-chatcompose, ux-app-chat-touch-targets): every row and icon control is a 44 px target
// under a coarse pointer, and the rename field ignores an IME commit.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ChatSidebar } from './ChatSidebar';
import { createChatProject, createEmptySession, type ChatSession } from '../../services/chatStorage';

const TOUCH = 'coarse:min-h-[var(--ds-density-touch)]';
const SQUARE = 'coarse:min-w-[var(--ds-density-touch)]';

const chat = (title: string, extra: Partial<ChatSession> = {}): ChatSession => ({
  ...createEmptySession(),
  title,
  turns: [{ id: `t-${title}`, role: 'user', content: title, createdAt: 1 } as never],
  ...extra
});

const sidebar = (onRename = vi.fn(), onPutAway?: () => void) => {
  const project = createChatProject('Work', 'folder', 'blue');
  const noop = () => {};
  render(
    <ChatSidebar
      sessions={[chat('Trip plan'), chat('Quarterly notes', { projectId: project.id })]}
      projects={[project]}
      activeId={null}
      hasMemory={false}
      userName="Rowan"
      onSelect={noop}
      onNew={noop}
      onDelete={noop}
      onRename={onRename}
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
      onPutAway={onPutAway}
    />
  );
  return { project, onRename };
};

afterEach(() => {
  cleanup();
  window.localStorage.removeItem('ds_chat_sidebar_slim');
});

describe('ChatSidebar on touch', () => {
  it('nav rows, the project header, the account row and Collapse are 44 px targets', () => {
    const { project } = sidebar();
    for (const name of [/New chat/, /^Search/, /^Library$/, /^Dashboards$/, /^More$/]) {
      expect(screen.getByRole('button', { name }).className, String(name)).toContain(TOUCH);
    }
    expect(screen.getByTitle('Account, theme & exit').className).toContain(TOUCH);
    const collapse = screen.getByRole('button', { name: 'Collapse sidebar' });
    expect(collapse.className).toContain(TOUCH);
    expect(collapse.className).toContain(SQUARE);
    expect(screen.getByRole('button', { name: new RegExp(`^${project.name}`) }).parentElement!.className).toContain(TOUCH);
    // The ⌘K hint is for keyboards.
    expect(screen.getByText('⌘K').className).toContain('coarse:hidden');
  });

  it('the folded rail’s buttons are named 44 px squares', () => {
    sidebar();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    for (const name of ['Expand sidebar', 'New chat', 'Search', 'Library', 'Dashboards', 'Settings', 'Back to app']) {
      const b = screen.getByRole('button', { name });
      expect(b.className, name).toContain(TOUCH);
      expect(b.className, name).toContain(SQUARE);
    }
  });

  it('is the full list when it comes over the page on a phone, also after it was folded beside the page, and its fold button puts it away', () => {
    window.localStorage.setItem('ds_chat_sidebar_slim', '1');
    const putAway = vi.fn();
    sidebar(undefined, putAway);
    expect(screen.getByText('Trip plan')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hide chats' }));
    expect(putAway).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem('ds_chat_sidebar_slim')).toBe('1');
  });

  it('scrolls as a whole when the screen is lower than its rows, so the chats and the account stay in reach', () => {
    sidebar();
    const panel = screen.getByRole('navigation', { name: 'Chats and places' });
    expect(panel.className).toContain('overflow-y-auto');
    // The list keeps some height of its own, and gives up its own scrolling on a phone held sideways.
    const list = [...panel.children].find((el) => el.textContent?.includes('Trip plan'))!;
    expect(list.className).toContain('min-h-40');
    expect(list.className).toContain('compact-h:overflow-visible');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(screen.getByRole('navigation', { name: 'Chats and places' }).className).toContain('overflow-y-auto');
  });

  it('brings the whole menu of a low row into view, once when it opens', () => {
    const into = vi.fn();
    const had = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = into;
    try {
      sidebar();
      fireEvent.click(screen.getByRole('button', { name: 'Options for Trip plan' }));
      expect(into).toHaveBeenCalledTimes(1);
      expect(into.mock.contexts[0]).toBe(screen.getByRole('button', { name: /rename/i }).parentElement);
      expect(into).toHaveBeenCalledWith({ block: 'nearest' });
    } finally {
      Element.prototype.scrollIntoView = had;
    }
  });

  it('rename: an IME commit never renames, and its keys go no further (the phone drawer closes on an Escape at the window); a plain Enter renames', () => {
    const { onRename } = sidebar();
    fireEvent.click(screen.getByRole('button', { name: 'Options for Trip plan' }));
    fireEvent.click(screen.getByRole('button', { name: /rename/i }));
    const input = screen.getByDisplayValue('Trip plan');
    fireEvent.change(input, { target: { value: 'たび' } });
    const atWindow: string[] = [];
    const listen = (e: KeyboardEvent) => atWindow.push(e.key);
    window.addEventListener('keydown', listen);
    try {
      fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
      fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
      fireEvent.keyDown(input, { key: 'Escape', keyCode: 229 });
      fireEvent.keyDown(input, { key: 'Escape', isComposing: true });
    } finally {
      window.removeEventListener('keydown', listen);
    }
    expect(atWindow).toEqual([]);
    expect(onRename).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('たび')).toBeTruthy();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onRename).toHaveBeenCalledWith(expect.any(String), 'たび');
  });
});
