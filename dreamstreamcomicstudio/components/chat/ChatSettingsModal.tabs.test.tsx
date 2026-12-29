// @vitest-environment jsdom
// Settings shows the Gallery to everyone, as the sidebar does; Tools and System stay with admins.
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/chatApi', () => ({ importChatMemory: vi.fn() }));
vi.mock('./SystemDashboard', () => ({ SystemDashboard: () => <p>system page</p> }));
vi.mock('./ComponentGallery', () => ({ ComponentGallery: () => <p>gallery page</p> }));
vi.mock('./RecipeStudio', () => ({ RecipeStudio: () => null }));
vi.mock('./ToolsDashboard', () => ({ ToolsDashboard: () => <p>tools page</p> }));
vi.mock('../connectors/ConnectorsPage', () => ({ ConnectorsPage: () => null }));

import { ChatSettingsModal } from './ChatSettingsModal';

afterEach(() => cleanup());
const open = (props: Partial<React.ComponentProps<typeof ChatSettingsModal>> = {}) =>
  render(<ChatSettingsModal userId="u" onMemoryChange={() => {}} onAgentsChange={() => {}} onClose={() => {}} {...props} />);
const tabs = () => [...new Set(screen.getAllByRole('button').map((b) => b.textContent?.trim()).filter(Boolean))];

describe('the tabs of Settings', () => {
  it('a person who is no admin opens the Gallery, and is not offered Tools or System', async () => {
    open();
    expect(tabs()).toEqual(expect.arrayContaining(['General', 'Memory', 'Connectors', 'Gallery']));
    expect(tabs()).not.toContain('Tools');
    expect(tabs()).not.toContain('System');
    fireEvent.click(screen.getAllByRole('button', { name: 'Gallery' })[0]);
    expect(await screen.findByText('gallery page')).toBeInTheDocument();
  });

  it('a link to an admin tab opens Memory for anyone else', () => {
    open({ initialTab: 'tools' });
    expect(screen.queryByText('tools page')).toBeNull();
    cleanup();
    open({ initialTab: 'tools', isAdmin: true });
    expect(screen.getByText('tools page')).toBeInTheDocument();
  });
});
