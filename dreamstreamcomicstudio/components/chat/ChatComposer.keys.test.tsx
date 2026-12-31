// Chat composer on every screen: Enter respects IME and touch, what a chat may use sits behind "+" and shows only while
// it is on, Send is the row's one filled control, the words get the full width, a message written while an answer is
// coming waits for it, and every control is 44 px under a coarse pointer.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../services/chatApi', () => ({ enhancePrompt: vi.fn() }));
vi.mock('./DictationButton', () => ({ DictationButton: () => null }));

import { ChatComposer } from './ChatComposer';
import { FormFactorProvider, formFactorFor } from '../comicstudio/mobile/useFormFactor';
import type { ChatModelFeatures } from '../../services/chatFeatures';

const FEATURES: ChatModelFeatures = { reasoning: true, webSearch: true, vision: true, structured: false, longContext: false, contextLength: 8000 };

const setup = (opts: { coarse?: boolean; features?: Partial<ChatModelFeatures> } = {}) => {
  const onSend = vi.fn();
  const ui = (
    <ChatComposer
      busy={false}
      features={{ ...FEATURES, ...opts.features }}
      reasoningLevel={'medium'}
      dreamstreamAccess={false}
      enabledTools={[]}
      toolsSupported
      mcpServers={[{ id: 'm1', name: 'Notes server', url: 'https://mcp.example.test', enabled: true } as never]}
      enabledMcpServers={[]}
      onReasoningChange={() => undefined}
      onDreamstreamToggle={() => undefined}
      onToggleConnector={() => undefined}
      onToggleMcpServer={() => undefined}
      onSend={onSend}
      onStop={() => undefined}
    />
  );
  render(opts.coarse === undefined ? ui : <FormFactorProvider value={formFactorFor({ w: opts.coarse ? 390 : 1280, h: 844, coarse: opts.coarse })}>{ui}</FormFactorProvider>);
  const box = screen.getByRole('textbox', { name: 'Message the model' }) as HTMLTextAreaElement;
  fireEvent.change(box, { target: { value: 'にほん' } });
  return { box, onSend };
};

describe('Enter in the chat composer', () => {
  it('an IME commit never sends: isComposing, and Safari’s keyCode 229', () => {
    const { box, onSend } = setup({ coarse: false });
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(box, { key: 'Enter', keyCode: 229 });
    fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true, isComposing: true });
    expect(onSend).not.toHaveBeenCalled();
    expect(box.value).toBe('にほん');
    // Once the composition ends, a plain Enter sends.
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onSend).toHaveBeenCalledWith('にほん', [], { turnId: expect.any(String) });
  });

  it('an IME commit with the slash menu open neither picks a command nor clears the draft', () => {
    const { box, onSend } = setup({ coarse: false });
    fireEvent.change(box, { target: { value: '/' } });
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(box, { key: 'Escape', keyCode: 229 });
    expect(box.value).toBe('/');
    expect(onSend).not.toHaveBeenCalled();
  });

  it('the arrow keys keep the marked command in view, and the box says which one it is', () => {
    const seen = vi.fn();
    Element.prototype.scrollIntoView = function (this: Element) { seen(this.id); };
    const { box } = setup({ coarse: false });
    fireEvent.change(box, { target: { value: '/' } });
    for (let i = 0; i < 11; i++) fireEvent.keyDown(box, { key: 'ArrowDown' });
    const marked = screen.getByRole('option', { selected: true });
    expect(seen).toHaveBeenLastCalledWith(marked.id);
    expect(box).toHaveAttribute('aria-activedescendant', marked.id);
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(box).not.toHaveAttribute('aria-activedescendant');
  });

  it('fine pointer: Enter sends, Shift+Enter is the textarea’s own newline', () => {
    const { box, onSend } = setup({ coarse: false });
    expect(fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })).toBe(true); // default not prevented
    expect(onSend).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(box, { key: 'Enter' })).toBe(false); // prevented: we send
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(box.getAttribute('enterkeyhint')).toBe('send');
    expect(screen.getByRole('button', { name: 'Send' }).getAttribute('title')).toBe('Send (Enter)');
  });

  it('touch: return adds a line, Send sends, ⌘/Ctrl+Enter still sends', () => {
    const { box, onSend } = setup({ coarse: true });
    expect(fireEvent.keyDown(box, { key: 'Enter' })).toBe(true); // a newline: the default is left alone
    expect(onSend).not.toHaveBeenCalled();
    expect(box.getAttribute('enterkeyhint')).toBe('enter');
    expect(screen.getByRole('button', { name: 'Send' }).getAttribute('title')).toBe('Send');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onSend).toHaveBeenCalledWith('にほん', [], { turnId: expect.any(String) });
    fireEvent.change(box, { target: { value: 'second' } });
    fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true });
    expect(onSend).toHaveBeenLastCalledWith('second', [], { turnId: expect.any(String) });
  });
});

describe('a seeded draft', () => {
  it('its row of tools breaks into two when the text is large, so Send never leaves the box', () => {
    setup({ coarse: true });
    const row = document.querySelector('[data-composer-tools]')!;
    expect(row.className.split(' ')).toContain('flex-wrap');
    expect(row.contains(screen.getByRole('button', { name: /^Send/ }))).toBe(true);
  });

  it('renders filled from the first frame: the box holds the seed and Send is on (nothing flips after paint)', () => {
    const onSeedConsumed = vi.fn();
    render(
      <ChatComposer
        busy={false}
        features={FEATURES}
        reasoningLevel={'medium'}
        dreamstreamAccess={false}
        enabledTools={[]}
        toolsSupported
        mcpServers={[]}
        enabledMcpServers={[]}
        onReasoningChange={() => undefined}
        onDreamstreamToggle={() => undefined}
        onToggleConnector={() => undefined}
        onToggleMcpServer={() => undefined}
        onSend={() => undefined}
        onStop={() => undefined}
        seedText="Write the lantern page"
        onSeedConsumed={onSeedConsumed}
      />
    );
    expect((screen.getByRole('textbox', { name: 'Message the model' }) as HTMLTextAreaElement).value).toBe('Write the lantern page');
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(false);
    expect(onSeedConsumed).toHaveBeenCalledTimes(1);
  });
});

const PROPS = {
  busy: false,
  features: FEATURES,
  reasoningLevel: 'medium' as const,
  dreamstreamAccess: false,
  enabledTools: [],
  toolsSupported: true,
  mcpServers: [{ id: 'm1', name: 'Notes server', url: 'https://mcp.example.test', enabled: true } as never],
  enabledMcpServers: [] as string[],
  onReasoningChange: () => undefined,
  onDreamstreamToggle: () => undefined,
  onToggleConnector: () => undefined,
  onToggleMcpServer: () => undefined,
  onSend: () => undefined,
  onStop: () => undefined
};
const openMenu = () => fireEvent.keyDown(screen.getByRole('button', { name: 'Add files, sources and more' }), { key: 'Enter' });

describe('what a chat may use', () => {
  it('sits behind "+", and only what is on shows, as a chip that turns it off', () => {
    const onDreamstreamToggle = vi.fn();
    const onToggleMcpServer = vi.fn();
    const props = { ...PROPS, onDreamstreamToggle, onToggleMcpServer };
    const { rerender } = render(<ChatComposer {...props} />);
    expect(screen.queryByText('DreamStream')).toBeNull();
    openMenu();
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /^DreamStream/ }));
    expect(onDreamstreamToggle).toHaveBeenLastCalledWith(true);
    openMenu();
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /^Notes server/ }));
    expect(onToggleMcpServer).toHaveBeenLastCalledWith('m1', true);
    rerender(<ChatComposer {...props} dreamstreamAccess enabledMcpServers={['m1']} />);
    fireEvent.click(screen.getByRole('button', { name: 'DreamStream. Turn off for this chat' }));
    expect(onDreamstreamToggle).toHaveBeenLastCalledWith(false);
    fireEvent.click(screen.getByRole('button', { name: 'Notes server. Turn off for this chat' }));
    expect(onToggleMcpServer).toHaveBeenLastCalledWith('m1', false);
  });

  it('offers thinking only for a model that has it, and no Web switch (the server grounds real questions by itself)', () => {
    const onReasoningChange = vi.fn();
    const { rerender } = render(<ChatComposer {...PROPS} onReasoningChange={onReasoningChange} />);
    openMenu();
    expect(screen.queryByText(/^Web\b/)).toBeNull();
    expect(screen.getByRole('menuitemradio', { name: 'Standard' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Extended' }));
    expect(onReasoningChange).toHaveBeenCalledWith('high');
    rerender(<ChatComposer {...PROPS} features={{ ...FEATURES, reasoning: false }} />);
    openMenu();
    expect(screen.queryByRole('menuitemradio', { name: 'Standard' })).toBeNull();
  });
});

describe('where the keyboard goes', () => {
  const on = (coarse: boolean, over: object) => (
    <FormFactorProvider value={formFactorFor({ w: coarse ? 390 : 1280, h: 844, coarse })}><ChatComposer {...PROPS} {...over} /></FormFactorProvider>
  );
  const box = () => screen.getByRole('textbox', { name: 'Message the model' });
  const frame = () => act(async () => { await new Promise((done) => requestAnimationFrame(() => done(null))); });

  it('into the box of a new chat, once; not on touch, where the keyboard would spring open', async () => {
    const done = vi.fn();
    const { rerender, unmount } = render(on(false, { typeHere: true, onTypeHereDone: done }));
    await frame();
    expect(box()).toHaveFocus();
    expect(done).toHaveBeenCalledTimes(1);
    // Pressed again on the same empty chat.
    rerender(on(false, {}));
    box().blur();
    rerender(on(false, { typeHere: true, onTypeHereDone: done }));
    await frame();
    expect(box()).toHaveFocus();
    unmount();
    render(on(true, { typeHere: true, onTypeHereDone: done }));
    await frame();
    expect(box()).not.toHaveFocus();
  });

  it('back to the box after Stop, whose button goes with the answer', () => {
    const onStop = vi.fn();
    const { rerender } = render(on(false, { busy: true, onStop }));
    const button = screen.getByRole('button', { name: 'Stop' });
    button.focus();
    fireEvent.click(button);
    rerender(on(false, { onStop }));
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(box()).toHaveFocus();
  });
});

describe('a message written while the answer is coming', () => {
  const write = (words: string) => {
    const box = screen.getByRole('textbox', { name: 'Message the model' }) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: words } });
    fireEvent.keyDown(box, { key: 'Enter' });
    return box;
  };

  it('waits, says so, and goes once when the answer lands', () => {
    const onSend = vi.fn();
    const { rerender } = render(<ChatComposer {...PROPS} busy onSend={onSend} answerLanded={() => true} />);
    const box = write('And in euros?');
    expect(onSend).not.toHaveBeenCalled();
    expect(box.value).toBe('');
    expect(screen.getByText('Sends when this finishes')).toBeTruthy();
    // Stop stays the action for the answer on its way.
    expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy();
    rerender(<ChatComposer {...PROPS} onSend={onSend} answerLanded={() => true} />);
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledWith('And in euros?', [], { turnId: expect.any(String) });
    expect(screen.queryByText('Sends when this finishes')).toBeNull();
  });

  it('comes back to the box, before anything typed since, when the answer fails or is stopped', () => {
    const onSend = vi.fn();
    const { rerender } = render(<ChatComposer {...PROPS} busy onSend={onSend} answerLanded={() => false} />);
    const box = write('And in euros?');
    fireEvent.change(box, { target: { value: 'Also pounds' } });
    rerender(<ChatComposer {...PROPS} onSend={onSend} answerLanded={() => false} />);
    expect(onSend).not.toHaveBeenCalled();
    expect(box.value).toBe('And in euros?\n\nAlso pounds');
  });

  it('can be taken back before it goes', () => {
    render(<ChatComposer {...PROPS} busy />);
    const box = write('And in euros?');
    fireEvent.click(screen.getByRole('button', { name: 'Put the waiting message back in the box' }));
    expect(box.value).toBe('And in euros?');
    expect(screen.queryByText('Sends when this finishes')).toBeNull();
  });
});

describe('layout and touch targets', () => {
  it('Send is the filled primary, and sinks into the well while there is nothing to send', () => {
    const { box } = setup();
    const send = screen.getByRole('button', { name: 'Send' });
    expect(send.getAttribute('data-variant')).toBe('default');
    expect(send.className).toContain('rounded-full');
    expect(send.className).toContain('disabled:bg-[var(--ds-well-strong)]');
    fireEvent.change(box, { target: { value: '' } });
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('the words get the full width, with one row of controls under them', () => {
    const { box } = setup();
    expect(box.className).toMatch(/(^|\s)w-full(\s|$)/);
    const row = box.parentElement as HTMLElement;
    const order = Array.from(row.querySelectorAll('textarea, button')).map((el) => el.getAttribute('aria-label'));
    expect(order).toEqual(['Message the model', 'Add files, sources and more', 'Send']);
  });

  it('shares the reading column with the message list', () => {
    const { box } = setup();
    const composer = box.closest('[data-chat-composer]') as HTMLElement;
    expect(composer.className).toContain('mx-auto');
    expect(composer.className).toContain('max-w-3xl');
  });

  it('every control is 44 px under a coarse pointer', () => {
    const { box } = setup();
    const touch = 'coarse:min-h-[var(--ds-density-touch)]';
    const square = 'coarse:min-w-[var(--ds-density-touch)]';
    for (const name of ['Send', 'Add files, sources and more']) {
      const b = screen.getByRole('button', { name });
      expect(b.className, name).toContain(touch);
      expect(b.className, name).toContain(square);
    }
    expect(box.className).toContain(touch);
    // 16 px text on every touch device (no iOS focus zoom).
    expect(box.className).toContain('coarse:text-base');
  });

  it('an attachment’s ✕ is a named 44 px target', () => {
    const { box } = setup();
    fireEvent(
      window,
      new CustomEvent('dreamstream:attach', { detail: { name: 'notes.txt', mimeType: 'text/plain', kind: 'document', dataUrl: 'data:text/plain;base64,aGk=' } })
    );
    const remove = screen.getByRole('button', { name: 'Remove notes.txt' });
    expect(remove.className).toContain('coarse:min-h-[var(--ds-density-touch)]');
    expect(remove.className).toContain('coarse:min-w-[var(--ds-density-touch)]');
    fireEvent.click(remove);
    expect(screen.queryByRole('button', { name: 'Remove notes.txt' })).toBeNull();
    expect(box).toBeTruthy();
  });
});
