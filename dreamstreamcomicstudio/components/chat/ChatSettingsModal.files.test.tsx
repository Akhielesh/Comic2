// @vitest-environment jsdom
// A file opened from an example in Settings > Gallery is read, and not opened behind the Settings window.
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/chatApi', () => ({ importChatMemory: vi.fn() }));
vi.mock('./SystemDashboard', () => ({ SystemDashboard: () => null }));
vi.mock('./RecipeStudio', () => ({ RecipeStudio: () => null }));
vi.mock('./ToolsDashboard', () => ({ ToolsDashboard: () => null }));
vi.mock('../connectors/ConnectorsPage', () => ({ ConnectorsPage: () => null }));
vi.mock('../../hooks/useIsAdmin', () => ({ useIsAdmin: () => false }));
// The wall as Settings shows it, with one example that opens a file.
vi.mock('./ComponentGallery', async () => {
  const { WidgetWall } = await import('./gallery/WidgetWall');
  const { openInReader } = await import('../../services/reader/openFile');
  const open = () => void openInReader({ name: 'tides.txt', source: { from: 'bytes' }, blob: new Blob(['High water at noon.'], { type: 'text/plain' }) });
  const demos = [{ title: 'quiz', type: 'quiz', node: <button type="button" onClick={open}>Open the file</button> }];
  return { ComponentGallery: ({ onLeave }: { onLeave?: () => void }) => <WidgetWall demos={demos} onLeave={onLeave} /> };
});

import { readerStore } from '../reader/readerStore';
import { ChatSettingsModal } from './ChatSettingsModal';
// Settings loads the wall when its tab opens; here it is at hand, so the test does not wait for it.
import './ComponentGallery';

const Page: React.FC = () => {
  const [settings, setSettings] = useState(true);
  return settings
    ? <ChatSettingsModal userId="u" initialTab="gallery" onMemoryChange={() => {}} onAgentsChange={() => {}} onClose={() => setSettings(false)} />
    : <button type="button" onClick={() => setSettings(true)}>Settings again</button>;
};

let gone = () => {};
beforeEach(() => { gone = readerStore.listen(); });
afterEach(() => {
  cleanup();
  act(() => gone());
});

const settings = () => screen.queryAllByRole('button', { name: 'Close settings', hidden: true });

describe('a file opened from Settings', () => {
  it('is on the screen without Settings before it, and Settings opens again while it is read', async () => {
    render(<Page />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Quiz' }));
    await act(async () => { fireEvent.click(within(screen.getByRole('dialog', { name: 'Quiz' })).getByRole('button', { name: 'Open the file' })); });
    expect(readerStore.now().trail.map((o) => o.request.name)).toEqual(['tides.txt']);
    expect(settings()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Settings again' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open Quiz' }));
    expect(screen.getByRole('dialog', { name: 'Quiz' })).toBeInTheDocument();
    expect(readerStore.now().trail).toHaveLength(1);
  });
});
