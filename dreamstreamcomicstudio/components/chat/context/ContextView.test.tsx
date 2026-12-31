// The context view in the real chat: the ring beside the model, the divider, the kept messages, the line before a
// question goes to a smaller model, and the sheet with the summary.
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../FollowUpChips', () => ({ FollowUpChips: () => null }));

import { ChatConversation } from '../ChatConversation';
import { createEmptySession, type ChatSession, type ChatTurn } from '../../../services/chatStorage';
import { deriveModelFeatures } from '../../../services/chatFeatures';
import type { CatalogModel } from '../../../services/modelCatalog';
import { createCompactor, type ChatContextControls } from './compactor';
import { roomOf } from './contextPlan';

const noop = () => {};
const turnsOf = (n: number, chars = 60): ChatTurn[] =>
  Array.from({ length: n }, (_, i) => ({ id: `t${i}`, role: i % 2 ? 'assistant' as const : 'user' as const, content: `Line ${i}. ${'stone '.repeat(chars / 6)}`, createdAt: i }));

let session: ChatSession;
let controls: ChatContextControls;
const call = vi.fn();
const model = (contextLength: number, name = 'Vendor: Tiny 1'): CatalogModel =>
  ({ id: 'vendor/tiny', name, contextLength, source: 'openrouter', inputModalities: ['text'], outputModalities: ['text'], supportedParameters: ['tools'] }) as unknown as CatalogModel;

const App: React.FC<{ contextLength: number; busy?: boolean }> = ({ contextLength, busy = false }) => {
  const [, redraw] = React.useReducer((n: number) => n + 1, 0);
  React.useState(() => {
    controls = createCompactor(
      { session: () => session, change: (_id, updater) => { session = updater(session); redraw(); }, room: (s) => roomOf(contextLength, s.context), source: () => 'openrouter' },
      call
    );
  });
  const picked = contextLength ? model(contextLength) : null;
  return (
    <ChatConversation
      session={session} features={deriveModelFeatures(picked)} busy={busy} sidebarOpen={false} mcpServers={[]} contextControls={controls}
      onToggleSidebar={noop} onOpenModelPicker={noop} onSend={noop} onStop={noop} onBranch={noop} onRegenerate={noop} onEditUserMessage={noop} onSelectVariant={noop}
      onReasoningChange={noop} onDreamstreamToggle={noop} onToggleConnector={noop} onToggleMcpServer={noop} onRenameTitle={noop}
    />
  );
};
const show = (turns: ChatTurn[], contextLength = 0, extra: Partial<ChatSession> = {}) => {
  session = { ...createEmptySession({ id: 's', title: 'Wall' }), ...(contextLength ? { modelId: 'vendor/tiny', modelName: 'Vendor: Tiny 1', autoMode: false } : {}), turns, ...extra };
  return render(<App contextLength={contextLength} />);
};
/** The one beside the model. The other sits in the header for the narrowest phones; the view opens once for both. */
const ring = () => document.querySelector<HTMLElement>('[data-context-ring]:not([class*="min-width:360px"])')!;
const sheet = () => screen.findByRole('dialog', { name: 'Chat context' }, { timeout: 10_000 });

// The view is its own chunk; here it is loaded before the first press.
beforeAll(() => import('./ContextSheet'));
vi.setConfig({ testTimeout: 30_000 });
beforeEach(() => {
  Element.prototype.scrollTo = (() => {}) as typeof Element.prototype.scrollTo;
  call.mockReset().mockResolvedValue({ text: '## Decided\n- The wall is 3.2 m long, see https://example.com/wall.', madeBy: 'model', model: 'small' });
});

describe('the ring beside the model', () => {
  it('a new chat has none; a short one shows how full it is, without words', () => {
    const { unmount } = show([]);
    expect(screen.queryByRole('button', { name: /This chat fills/ })).toBeNull();
    unmount();
    show(turnsOf(4));
    expect(ring().getAttribute('aria-label')).toMatch(/fills about \d+% of what the model can read/);
    expect(ring()).toHaveTextContent('');
  });

  it('says the figure once it is worth knowing, for the model picked', () => {
    show(turnsOf(16, 3_000), 32_000);
    expect(ring()).toHaveAccessibleName(/% of what Tiny 1 can read/);
    expect(ring().textContent).toMatch(/^\d+% full$/);
  });

  it('on the narrowest phones it sits in the header, and opens the same view', async () => {
    show(turnsOf(4));
    fireEvent.click(screen.getAllByRole('button', { name: /This chat fills/ }).find((b) => b !== ring())!);
    await sheet();
    expect(screen.getAllByRole('dialog', { name: 'Chat context' })).toHaveLength(1);
  });

  it('is not there where a chat has no context to manage', () => {
    session = { ...createEmptySession({ id: 's', title: 'Wall' }), turns: turnsOf(4) };
    const { container } = render(
      <ChatConversation
        session={session} features={deriveModelFeatures(null)} busy={false} sidebarOpen={false} mcpServers={[]}
        onToggleSidebar={noop} onOpenModelPicker={noop} onSend={noop} onStop={noop} onBranch={noop} onRegenerate={noop} onEditUserMessage={noop} onSelectVariant={noop}
        onReasoningChange={noop} onDreamstreamToggle={noop} onToggleConnector={noop} onToggleMcpServer={noop} onRenameTitle={noop}
      />
    );
    expect(container.querySelector('[data-context-ring]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Keep word for word' })).toBeNull();
  });
});

describe('the view', () => {
  it('says how full, what fills it and how much room is left, in words', async () => {
    show(turnsOf(16, 3_000), 64_000);
    fireEvent.click(ring());
    const view = await sheet();
    expect(view).toHaveTextContent(/\d+% full/);
    expect(view).toHaveTextContent(/Room left for about [\d,]+ pages of text\. Tiny 1 reads about [\d,]+ pages of text at once\./);
    for (const part of ['Messages, word for word', 'How to answer', 'Tools it can use']) expect(within(view).getByText(part)).toBeInTheDocument();
    expect(view).toHaveTextContent('Your messages stay in the chat as they are.');
    // It opens at the top, on the figure, not on the first switch that is on.
    await waitFor(() => expect(document.activeElement).toHaveTextContent(/% full$/));
    // Nothing was asked of anyone for looking.
    expect(call).not.toHaveBeenCalled();
  });

  it('"Compact now" sums up the older messages, shows the summary, and divides the thread where it ends', async () => {
    show(turnsOf(16), 64_000);
    fireEvent.click(ring());
    const view = await sheet();
    expect(view).toHaveTextContent('Sums up 12 older messages and keeps the newest whole. It counts about as much as a short message.');
    await act(async () => { fireEvent.click(within(view).getByRole('button', { name: 'Compact now' })); });
    expect(await within(view).findByText('Summary of the first 12 messages')).toBeInTheDocument();
    expect(within(view).getByRole('link', { name: 'https://example.com/wall' })).toHaveAttribute('href', 'https://example.com/wall');
    expect(view).toHaveTextContent('Written by a small model and checked against your messages.');
    expect(session.turns).toHaveLength(16);
    fireEvent.click(within(view).getByRole('button', { name: /Close/ }));
    const divider = screen.getByRole('button', { name: 'Earlier messages were summed up to make room', hidden: true });
    // It stands between the last message summed up and the first one read whole.
    const text = document.body.textContent!;
    expect(text.indexOf('Line 11.')).toBeLessThan(text.indexOf('Earlier messages were summed up'));
    expect(text.indexOf('Earlier messages were summed up')).toBeLessThan(text.indexOf('Line 12.'));
    fireEvent.click(divider);
    expect(await sheet()).toBeInTheDocument();
  });

  it('the summary can be changed, and is only written again over the person\'s words when they say so', async () => {
    show(turnsOf(16), 64_000);
    await act(() => controls.compact('s'));
    fireEvent.click(ring());
    const view = await sheet();
    fireEvent.click(within(view).getByRole('button', { name: 'Edit' }));
    fireEvent.change(within(view).getByRole('textbox', { name: 'Summary of earlier messages' }), { target: { value: 'The wall is 4 m long.' } });
    fireEvent.click(within(view).getByRole('button', { name: 'Save' }));
    expect(session.context?.summary).toMatchObject({ text: 'The wall is 4 m long.', madeBy: 'person' });
    expect(view).toHaveTextContent('In your own words.');
    fireEvent.click(within(view).getByRole('button', { name: 'Write it again' }));
    const ask = await screen.findByRole('alertdialog');
    expect(call).toHaveBeenCalledTimes(1);
    await act(async () => { fireEvent.click(within(ask).getByRole('button', { name: 'Write it again' })); });
    await waitFor(() => expect(session.context?.summary?.madeBy).toBe('model'));
  });

  it('says when no model wrote it, and when asking for one failed', async () => {
    show(turnsOf(16), 64_000);
    call.mockRejectedValueOnce(new Error('offline'));
    await act(() => controls.compact('s'));
    fireEvent.click(ring());
    const view = await sheet();
    expect(view).toHaveTextContent('That did not go through. Nothing changed. Try again in a moment.');
    call.mockResolvedValueOnce({ text: '- You: The wall is 3 m long.', madeBy: 'extract', because: 'usage' });
    await act(() => controls.compact('s'));
    expect(view).toHaveTextContent('Picked out of your messages word for word, without a model.');
  });

  it('automatic is on until the person turns it off for this chat', async () => {
    show(turnsOf(4));
    fireEvent.click(ring());
    const auto = within(await sheet()).getByRole('switch', { name: /Compact automatically/ });
    expect(auto).toBeChecked();
    fireEvent.click(auto);
    expect(session.context).toEqual({ auto: false });
  });
});

describe('messages kept word for word', () => {
  it('are kept from the message itself, marked, listed, and let go again', async () => {
    show(turnsOf(4));
    const keep = screen.getAllByRole('button', { name: 'Keep word for word' })[0];
    expect(keep).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(keep);
    expect(session.context?.pinned).toEqual(['t0']);
    expect(screen.getByText('Kept word for word')).toBeInTheDocument();
    fireEvent.click(ring());
    const view = await sheet();
    expect(view).toHaveTextContent('You: Line 0.');
    fireEvent.click(within(view).getByRole('button', { name: 'Stop keeping this message' }));
    expect(session.context?.pinned).toBeUndefined();
  });
});

describe('before a question goes to a model with less room', () => {
  it('says what it will read, with one press to make room', async () => {
    show(turnsOf(20, 6_000), 16_000);
    const note = document.querySelector('[data-context-note]')!;
    expect(note).toHaveTextContent('Tiny 1 has room for about');
    expect(note).toHaveTextContent('It will read the older messages as a short summary and the newest ones whole.');
    await act(async () => { fireEvent.click(within(note as HTMLElement).getByRole('button', { name: 'Compact now' })); });
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('says nothing when the chat fits, or while automatic will see to it', () => {
    show(turnsOf(8), 64_000);
    expect(document.querySelector('[data-context-note]')).toBeNull();
  });
});
