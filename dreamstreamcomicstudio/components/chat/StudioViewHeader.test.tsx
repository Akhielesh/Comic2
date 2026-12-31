// Chat's views outside a conversation (Home) show what is left on the source that answers in their header, the same
// chip a chat has beside its model: percent only for a governed person, nothing while it is not known.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetAllowanceStore, publishAllowanceStatus, type AllowanceStatus } from '../../services/usageAllowance';
import { clearChatSource, publishChatSource } from '../usage/sources/chatSources';
import { StudioViewHeader } from './AIChatPlatform';

const status = (over: Partial<AllowanceStatus> = {}): AllowanceStatus => ({
  enabled: true,
  governed: true,
  pctUsed: 38,
  pctLeft: 62,
  exhausted: false,
  crossed: [30],
  resetsAt: null,
  friendlyUnits: { standardPages: 40, draftPages: 80, pctPerStandardPage: 1.46, label: 'about 40 standard comic pages left' },
  usePlatformAllowance: true,
  byokFallbackMode: 'ask',
  byokAvailable: false,
  ...over
});

describe('StudioViewHeader', () => {
  beforeEach(() => {
    act(() => clearChatSource());
    __resetAllowanceStore();
  });

  it('shows what is left at the end of the row, and the title gives way first', () => {
    publishChatSource({ provider: 'openrouter', ownerId: 'owner-1', admin: false });
    publishAllowanceStatus(status());
    render(<StudioViewHeader title="Home" sidebarOpen={false} onToggleSidebar={() => {}} />);
    const chip = screen.getByRole('button', { name: 'DreamStream usage, 62% left. See all sources' });
    expect(chip.className).toContain('ml-auto');
    expect(chip.className).toContain('shrink-0');
    expect(screen.getByText('Home').className).toContain('truncate');
    expect(screen.getByText('Home').className).toContain('min-w-0');
    expect(document.body.textContent).not.toMatch(/\$\d/);
  });

  it('while usage cannot be read there is no chip', () => {
    publishChatSource({ provider: 'openrouter', ownerId: 'owner-1', admin: false });
    render(<StudioViewHeader title="Home" sidebarOpen={false} onToggleSidebar={() => {}} />);
    expect(screen.queryByRole('button', { name: /See all sources/ })).toBeNull();
  });

  it('the sidebar toggle stays reachable and labelled', () => {
    const onToggle = vi.fn();
    render(<StudioViewHeader title="Home" sidebarOpen={false} onToggleSidebar={onToggle} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show sidebar' }));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('beside an open sidebar, which folds itself, there is no second button for it', () => {
    render(<StudioViewHeader title="Home" sidebarOpen sidebarFoldsItself onToggleSidebar={() => {}} />);
    expect(screen.queryByRole('button', { name: /sidebar/i })).toBeNull();
  });
});
