// Gate L7: "Improve my message" is never silent. When the server skips the polish because the included usage
// is used up (`skipped: 'usage'`, nothing spent, draft echoed back) the composer says so in one calm line,
// and a failed request says the draft is unchanged — never a raw error. A real polish still offers undo.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const chat = vi.hoisted(() => ({ enhancePrompt: vi.fn() }));
vi.mock('../../services/chatApi', () => ({ enhancePrompt: chat.enhancePrompt }));
vi.mock('./DictationButton', () => ({ DictationButton: () => null }));

import { ChatComposer, ENHANCE_FAILED_NOTE, ENHANCE_PAUSED_NOTE } from './ChatComposer';

const features = { reasoning: false, webSearch: false, vision: false, structured: false, longContext: false, contextLength: 8000 };

const setup = (vision = false) => {
  const onSend = vi.fn();
  render(
    <ChatComposer
      busy={false}
      features={{ ...features, vision }}
      reasoningLevel={'medium' as never}
      dreamstreamAccess={false}
      enabledTools={[]}
      toolsSupported={false}
      mcpServers={[]}
      enabledMcpServers={[]}
      onReasoningChange={() => undefined}
      onDreamstreamToggle={() => undefined}
      onToggleConnector={() => undefined}
      onToggleMcpServer={() => undefined}
      onSend={onSend}
      onStop={() => undefined}
    />
  );
  const box = screen.getByRole('textbox', { name: 'Message the model' }) as HTMLTextAreaElement;
  // "Improve my message" sits behind the "+".
  const improve = async () => {
    fireEvent.keyDown(screen.getByRole('button', { name: 'Add files, sources and more' }), { key: 'Enter' });
    await act(async () => { fireEvent.click(screen.getByRole('menuitem', { name: /^Improve my message/ })); });
  };
  return { box, improve, onSend };
};

const type = (box: HTMLTextAreaElement, value: string) => fireEvent.change(box, { target: { value } });

beforeEach(() => {
  chat.enhancePrompt.mockReset();
});

describe('ChatComposer prompt polish', () => {
  it('usage used up: a calm note, the draft untouched, nothing to undo', async () => {
    chat.enhancePrompt.mockResolvedValue({ enhanced: 'draw a fox comic', skipped: 'usage' });
    const { box, improve } = setup();
    type(box, 'draw a fox comic');
    await improve();
    expect(chat.enhancePrompt).toHaveBeenCalledWith('draw a fox comic');
    expect(screen.getByRole('status')).toHaveTextContent(ENHANCE_PAUSED_NOTE);
    expect(box.value).toBe('draw a fox comic');
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    // The note goes away as soon as they keep typing.
    type(box, 'draw a fox comic, please');
    expect(screen.queryByText(ENHANCE_PAUSED_NOTE)).toBeNull();
  });

  it('a failed request says the draft is unchanged (never a raw error)', async () => {
    chat.enhancePrompt.mockRejectedValue(new Error('ECONNRESET socket hang up'));
    const { box, improve } = setup();
    type(box, 'a robot in the rain');
    await improve();
    expect(screen.getByRole('status')).toHaveTextContent(ENHANCE_FAILED_NOTE);
    expect(screen.queryByText(/ECONNRESET/)).toBeNull();
    expect(box.value).toBe('a robot in the rain');
  });

  it('a real polish replaces the draft and offers undo (no note)', async () => {
    chat.enhancePrompt.mockResolvedValue({ enhanced: 'A moody four-panel comic: a small robot waits in the rain.' });
    const { box, improve } = setup();
    type(box, 'a robot in the rain');
    await improve();
    expect(box.value).toBe('A moody four-panel comic: a small robot waits in the rain.');
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
  });
});

it('sends ten selected pictures and explains the eleventh without losing earlier selections', async () => {
  const { box, onSend } = setup(true);
  const pick = (ids: number[]) => fireEvent.change(document.querySelector('input[type=file]')!, { target: { files: ids.map(i => new File(['pixel'], `picture-${i}.png`, {type:'image/png'})) } });
  pick([0]);
  await screen.findByRole('img', {name: 'picture-0.png'});
  pick(Array.from({ length: 10 }, (_, i) => i + 1));
  await screen.findByRole('img', {name: 'picture-9.png'});
  expect(screen.getByRole('status')).toHaveTextContent('10 attachments');
  expect(screen.queryByRole('img', {name: 'picture-10.png'})).toBeNull();
  fireEvent.keyDown(box, {key:'Enter'});
  expect(onSend.mock.calls[0][1]).toHaveLength(10);
});
