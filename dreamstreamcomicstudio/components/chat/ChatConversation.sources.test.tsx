// The chat view's own chrome: one menu in the header, and in the message box, beside the model, what is left on the
// source that answers (components/usage/sources). Governed people see a share there, never money.
import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AllowanceStatus } from '../../services/usageAllowance';

// The follow-up chips fetch nothing in these tests.
vi.mock('./FollowUpChips', () => ({ FollowUpChips: () => null }));

import { ChatConversation } from './ChatConversation';
import { clearChatSource, publishChatSource } from '../usage/sources/chatSources';
import { createEmptySession } from '../../services/chatStorage';
import { deriveModelFeatures } from '../../services/chatFeatures';
import { __resetAllowanceStore, publishAllowanceStatus } from '../../services/usageAllowance';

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

const noop = () => {};
const renderConversation = (over: Partial<React.ComponentProps<typeof ChatConversation>> = {}) =>
  render(
    <ChatConversation
      session={createEmptySession({ id: 'sess-123', title: 'Lisbon Trip Planning' })}
      features={deriveModelFeatures(null)}
      busy={false}
      sidebarOpen={false}
      onToggleSidebar={noop}
      onOpenModelPicker={noop}
      onSend={noop}
      onStop={noop}
      onBranch={noop}
      onRegenerate={noop}
      onEditUserMessage={noop}
      onSelectVariant={noop}
      onReasoningChange={noop}
      onDreamstreamToggle={noop}
      onToggleConnector={noop}
      mcpServers={[]}
      onToggleMcpServer={noop}
      onRenameTitle={noop}
      {...over}
    />
  );
// Two places, one of them shown at any width: by the model where the message box has the room, else in the header.
const chips = () => [...document.querySelectorAll<HTMLElement>('[data-source-chip]')];
const byModel = () => chips().find((el) => el.className.includes('md:flex'));
const inHeader = () => chips().find((el) => el.className.includes('md:[@container'));

beforeEach(() => {
  // jsdom has no scrolling; the thread restores its reading position on mount.
  Element.prototype.scrollTo = (() => {}) as typeof Element.prototype.scrollTo;
  __resetAllowanceStore();
});
afterEach(() => act(() => clearChatSource()));

describe('what is left, beside the model', () => {
  it('sits with the model in the message box, and follows usage as it is spent, in percent', () => {
    renderConversation();
    expect(chips()).toEqual([]);
    act(() => {
      publishChatSource({ provider: 'openrouter', ownerId: 'owner-1', admin: false });
      publishAllowanceStatus(status());
    });
    expect(byModel()?.textContent).toContain('62%');
    expect(within(byModel()!.parentElement!).getByRole('button', { name: /Auto/ })).toBeTruthy();
    expect(within(inHeader()!.parentElement!).getByRole('button', { name: 'More for this chat' })).toBeTruthy();
    expect(chips()).toHaveLength(2);
    act(() => publishAllowanceStatus(status({ pctUsed: 41, pctLeft: 59 })));
    expect(chips().map((el) => el.textContent)).toEqual([expect.stringContaining('59%'), expect.stringContaining('59%')]);
    expect(document.body.textContent).not.toMatch(/\$\d/);
  });

  it('goes by the room the conversation has, not the window: beside an open file it moves up into the header', () => {
    renderConversation();
    act(() => {
      publishChatSource({ provider: 'openrouter', ownerId: 'owner-1', admin: false });
      publishAllowanceStatus(status());
    });
    // Each place is measured on its own row, and gives way where that row is narrow.
    expect(byModel()!.closest('[class*="container-type:inline-size"]')!.closest('[data-composer-tools]')).toBeTruthy();
    expect(byModel()!.className).toMatch(/\[@container\(max-width:[\d.]+rem\)\]:hidden/);
    expect(inHeader()!.closest('[class*="container-type:inline-size"]')!.contains(screen.getByRole('button', { name: 'More for this chat' }))).toBe(true);
    expect(inHeader()!.className).toMatch(/^.*md:\[@container\(min-width:[\d.]+rem\)\]:hidden/);
  });

  it('stays when the model choice is not offered here', () => {
    publishChatSource({ provider: 'openrouter', ownerId: 'owner-1', admin: false });
    publishAllowanceStatus(status({ exhausted: true, pctLeft: 0, pctUsed: 100 }));
    renderConversation({ showModelSelector: false });
    expect(byModel()?.textContent).toContain('0%');
  });
});

describe('the header’s menu', () => {
  it('the chat id, the details for support, a file to keep and Rename are in one menu, and the title is not hidden on phones', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    renderConversation();
    expect(screen.getByTitle('Rename this chat').closest('.hidden')).toBeNull();
    fireEvent.keyDown(screen.getByRole('button', { name: 'More for this chat' }), { key: 'Enter' });
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent?.trim())).toEqual(['Rename', 'Save as a file', 'Copy chat ID', 'Copy details for support']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Copy chat ID' }));
    expect(writeText).toHaveBeenCalledWith('sess-123');
  });
});

describe('AIChatPlatform wiring', () => {
  const source = readFileSync(join(__dirname, 'AIChatPlatform.tsx'), 'utf8');
  it('usage is read again when an answer ends, not on a clock', () => {
    expect(source).toMatch(/<ChatSourcesHost[\s\S]{0,500}refreshKey=\{usageRefreshKey\}/);
    expect(source).toMatch(/if \(!on\) setUsageRefreshKey\(\(k\) => k \+ 1\)/);
  });
  it('every answer is counted once it is here, and a stopped one is looked into', () => {
    expect(source).toMatch(/spend = followChatSpend\(reqSource, isAdmin\);[\s\S]*else spend\.answered\(res\);[\s\S]*finally \{[\s\S]*spend\?\.ended\(/);
  });
  it('an answer picked up later is looked up, with its receipt, so that the key it ran on is the one that is asked', () => {
    // What the receipt decides (the key, usage DreamStream paid, a free answer): services/sourceBalances.test.ts.
    expect(source).toMatch(/if \(pickUp\) spend\.ended\(true, res\);\s*else spend\.answered\(res\);/);
  });
});
