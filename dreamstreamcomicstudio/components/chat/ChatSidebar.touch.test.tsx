// Chat's sidebar and home on touch (fx-chatcompose, ux-app-chat-touch-targets, ux-app-chathome-recent-flush): every
// row and icon control is a 44 px target under a coarse pointer, the rename field ignores an IME commit, and Chat home's
// recent-chats row snaps to the 16 px gutter.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ChatSidebar } from './ChatSidebar';
import { ChatHome } from './ChatHome';
import { createChatProject, createEmptySession, type ChatSession } from '../../services/chatStorage';

const TOUCH = 'coarse:min-h-[var(--ds-density-touch)]';
const SQUARE = 'coarse:min-w-[var(--ds-density-touch)]';

const chat = (title: string, extra: Partial<ChatSession> = {}): ChatSession => ({
  ...createEmptySession(),
  title,
  turns: [{ id: `t-${title}`, role: 'user', content: title, createdAt: 1 } as never],
  ...extra
});

const sidebar = (onRename = vi.fn()) => {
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

describe('ChatHome on phones', () => {
  it('the recent-chats row snaps to the 16 px gutter and the starter pills are 44 px on touch', () => {
    const now = Date.now();
    const sessions = [0, 1, 2].map((i) => ({ ...chat(`Chat ${i}`), updatedAt: now - i * 60_000 }));
    render(<ChatHome userName="Rowan" sessions={sessions} onResume={() => undefined} onStartChat={() => undefined} onOpenLibrary={() => undefined} onOpenDashboards={() => undefined} />);
    const card = screen.getByRole('button', { name: /Chat 0/ });
    const row = card.parentElement as HTMLElement;
    expect(row.className).toContain('snap-x');
    expect(row.className).toContain('scroll-px-4');
    expect(card.className).toContain('snap-start');
    const starter = screen.getByRole('button', { name: /Plan my week/ });
    expect(starter.className).toContain(TOUCH);
  });
});
