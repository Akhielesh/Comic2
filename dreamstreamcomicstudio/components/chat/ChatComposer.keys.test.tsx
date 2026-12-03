// Chat composer on every screen (fx-chatcompose): Enter respects IME and touch, the toggles are real toggles with a
// stable name, Send is the row's one filled control, the message box gets its own row on narrow composers, and every
// control is 44 px under a coarse pointer.
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../services/chatApi', () => ({ enhancePrompt: vi.fn() }));
vi.mock('./DictationButton', () => ({ DictationButton: () => null }));

import { ChatComposer } from './ChatComposer';
import { FormFactorProvider, formFactorFor } from '../comicstudio/mobile/useFormFactor';
import type { ChatModelFeatures } from '../../services/chatFeatures';

const FEATURES: ChatModelFeatures = { reasoning: true, webSearch: true, vision: true, structured: false, longContext: false, contextLength: 8000 };

const setup = (opts: { coarse?: boolean; features?: Partial<ChatModelFeatures>; webSearch?: boolean } = {}) => {
  const onSend = vi.fn();
  const onWebToggle = vi.fn();
  const ui = (
    <ChatComposer
      busy={false}
      features={{ ...FEATURES, ...opts.features }}
      reasoningLevel={'medium'}
      webSearch={opts.webSearch ?? false}
      dreamstreamAccess={false}
      enabledTools={[]}
      toolsSupported
      mcpServers={[{ id: 'm1', name: 'Notes server', url: 'https://mcp.example.test', enabled: true } as never]}
      enabledMcpServers={[]}
      onReasoningChange={() => undefined}
      onWebToggle={onWebToggle}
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
  return { box, onSend, onWebToggle };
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

  it('fine pointer: Enter sends, Shift+Enter is the textarea’s own newline', () => {
    const { box, onSend } = setup({ coarse: false });
    expect(fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })).toBe(true); // default not prevented
    expect(onSend).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(box, { key: 'Enter' })).toBe(false); // prevented: we send
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(box.getAttribute('enterkeyhint')).toBe('send');
    expect(box.placeholder).toContain('Enter to send');
    expect(screen.getByRole('button', { name: 'Send' }).getAttribute('title')).toBe('Send (Enter)');
  });

  it('touch: return adds a line, Send sends, ⌘/Ctrl+Enter still sends', () => {
    const { box, onSend } = setup({ coarse: true });
    expect(fireEvent.keyDown(box, { key: 'Enter' })).toBe(true); // a newline: the default is left alone
    expect(onSend).not.toHaveBeenCalled();
    expect(box.getAttribute('enterkeyhint')).toBe('enter');
    expect(box.placeholder).not.toContain('Enter');
    expect(screen.getByRole('button', { name: 'Send' }).getAttribute('title')).toBe('Send');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onSend).toHaveBeenCalledWith('にほん', [], { turnId: expect.any(String) });
    fireEvent.change(box, { target: { value: 'second' } });
    fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true });
    expect(onSend).toHaveBeenLastCalledWith('second', [], { turnId: expect.any(String) });
  });
});

describe('a seeded draft', () => {
  it('renders filled from the first frame: the box holds the seed and Send is on (nothing flips after paint)', () => {
    const onSeedConsumed = vi.fn();
    render(
      <ChatComposer
        busy={false}
        features={FEATURES}
        reasoningLevel={'medium'}
        webSearch={false}
        dreamstreamAccess={false}
        enabledTools={[]}
        toolsSupported
        mcpServers={[]}
        enabledMcpServers={[]}
        onReasoningChange={() => undefined}
        onWebToggle={() => undefined}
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

describe('toggles and Send', () => {
  it('no Web switch: the server grounds a real question on the web by itself, so a pill would change nothing', () => {
    setup({ webSearch: true });
    expect(screen.queryByRole('button', { name: /^Web\b/ })).toBeNull();
    expect(document.querySelector('[title^="Web search"]')).toBeNull();
  });

  it('each toggle keeps one name and says its state with aria-pressed (the on/off word is not read twice)', () => {
    const onDreamstreamToggle = vi.fn();
    const onToggleMcpServer = vi.fn();
    const props = {
      busy: false,
      features: FEATURES,
      reasoningLevel: 'medium' as const,
      webSearch: false,
      enabledTools: [],
      toolsSupported: true,
      mcpServers: [{ id: 'm1', name: 'Notes server', url: 'https://mcp.example.test', enabled: true } as never],
      onReasoningChange: () => undefined,
      onWebToggle: () => undefined,
      onDreamstreamToggle,
      onToggleConnector: () => undefined,
      onToggleMcpServer,
      onSend: () => undefined,
      onStop: () => undefined
    };
    const { rerender } = render(<ChatComposer {...props} dreamstreamAccess={false} enabledMcpServers={[]} />);
    const ds = screen.getByRole('button', { name: 'DreamStream' });
    const mcp = screen.getByRole('button', { name: 'Notes server' });
    expect(ds.getAttribute('aria-pressed')).toBe('false');
    expect(mcp.getAttribute('aria-pressed')).toBe('false');
    // The word is still on screen for sighted people.
    expect(ds.textContent).toContain('off');
    fireEvent.click(ds);
    fireEvent.click(mcp);
    expect(onDreamstreamToggle).toHaveBeenCalledWith(true);
    expect(onToggleMcpServer).toHaveBeenCalledWith('m1', true);
    rerender(<ChatComposer {...props} dreamstreamAccess enabledMcpServers={['m1']} />);
    expect(screen.getByRole('button', { name: 'DreamStream' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Notes server' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'DreamStream' }).textContent).toContain('on');
  });

  it('Send is the filled primary (ink under the skin), and sinks into the well while there is nothing to send', () => {
    const { box } = setup();
    const send = screen.getByRole('button', { name: 'Send' });
    expect(send.getAttribute('data-variant')).toBe('default');
    expect(send.className).toContain('bg-[var(--ds-accent-fill)]');
    expect(send.className).toContain('rounded-full');
    expect(send.className).toContain('disabled:bg-[var(--ds-well-strong)]');
    expect(screen.getByRole('button', { name: 'Attach files' }).getAttribute('data-variant')).toBe('outline');
    fireEvent.change(box, { target: { value: '' } });
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('layout and touch targets', () => {
  it('the message box is its own full-width row on a narrow composer and keeps ≥ 60 % of one row from 40rem', () => {
    const { box } = setup();
    const composer = box.closest('[data-chat-composer]') as HTMLElement;
    expect(composer.className).toContain('[container-type:inline-size]');
    expect(box.className).toMatch(/(^|\s)basis-full(\s|$)/);
    expect(box.className).toContain('[@container(min-width:40rem)]:basis-0');
    expect(box.className).toContain('[@container(min-width:40rem)]:flex-1');
    expect(box.className).toContain('[@container(min-width:40rem)]:min-w-[60%]');
    // DOM order is the visual order: the box, then its tools, then Send.
    const row = box.parentElement as HTMLElement;
    expect(row.firstElementChild).toBe(box);
    const order = Array.from(row.querySelectorAll('textarea, button')).map((el) => el.getAttribute('aria-label'));
    expect(order.indexOf('Message the model')).toBeLessThan(order.indexOf('Attach files'));
    expect(order.indexOf('Attach files')).toBeLessThan(order.indexOf('Send'));
  });

  it('on a phone the toggles are one sideways-scrolling row of 44 px pills; with a mouse or from 40rem they wrap', () => {
    setup();
    const row = document.querySelector('[data-composer-toggles]') as HTMLElement;
    expect(row.className).toMatch(/(^|\s)flex-wrap(\s|$)/);
    expect(row.className).toContain('coarse:[@container(max-width:39.99rem)]:flex-nowrap');
    expect(row.className).toContain('coarse:[@container(max-width:39.99rem)]:overflow-x-auto');
    // In that row nothing shrinks (a squeezed pill would cut its own words).
    for (const pill of Array.from(row.children)) expect((pill as HTMLElement).className, pill.textContent ?? '').toContain('shrink-0');
    // The Reasoning select is a 24 px target with a mouse (axe target-size), 44 on touch.
    expect(screen.getByRole('combobox', { name: 'Reasoning' }).className).toContain('min-h-6');
  });

  it('shares the 1440 px reading column with the message list', () => {
    const { box } = setup();
    const composer = box.closest('[data-chat-composer]') as HTMLElement;
    expect(composer.className).toContain('mx-auto');
    expect(composer.className).toContain('[@media(min-width:1440px)]:max-w-3xl');
  });

  it('every control is 44 px under a coarse pointer', () => {
    const { box } = setup();
    const touch = 'coarse:min-h-[var(--ds-density-touch)]';
    const square = 'coarse:min-w-[var(--ds-density-touch)]';
    for (const name of ['Send', 'Attach files', 'Improve my prompt']) {
      const b = screen.getByRole('button', { name });
      expect(b.className, name).toContain(touch);
      expect(b.className, name).toContain(square);
    }
    for (const name of ['DreamStream', 'Notes server']) {
      expect(screen.getByRole('button', { name }).className, name).toContain(touch);
    }
    expect(screen.getByRole('combobox', { name: 'Reasoning' }).className).toContain(touch);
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
