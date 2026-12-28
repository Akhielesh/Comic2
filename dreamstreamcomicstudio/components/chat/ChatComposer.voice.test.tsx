// @vitest-environment jsdom
// Chat's composer and its handoffs (fx-chatmodels):
//  - "Talk by voice" opens a real voice entry: a big "Tap to talk" that starts the take inside its own tap, "Type
//    instead", and the chat's "Speak replies" switch (ux-app-voice-entry-noop, code-chat-voice-param-sticky);
//  - a picture handed over by the Library is attached in Auto when Auto can see pictures (code-chat-auto-no-images);
//  - a handoff while the chat is open goes after the draft, never over it (code-chat-ask-in-chat-race).
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatModelFeatures } from '../../services/chatFeatures';
import type { DictationControl } from './DictationButton';

vi.mock('../../services/chatApi', () => ({ enhancePrompt: vi.fn() }));
const mic = vi.hoisted(() => ({
  supported: true,
  start: vi.fn(),
  onStart: undefined as undefined | (() => void),
  onFinal: undefined as undefined | ((text: string) => void)
}));
vi.mock('../../hooks/useDictation', () => ({ voiceInputSupported: () => mic.supported }));
vi.mock('./DictationButton', () => ({
  DictationButton: (props: { controlRef?: React.MutableRefObject<DictationControl | null>; onStart?: () => void; onFinal: (t: string) => void }) => {
    if (props.controlRef) props.controlRef.current = { start: mic.start, openSettings: () => undefined };
    mic.onStart = props.onStart;
    mic.onFinal = props.onFinal;
    return <button type="button">Start voice dictation</button>;
  }
}));
const reading = vi.hoisted(() => ({ stop: vi.fn() }));
vi.mock('./ReadReplyAloud', () => ({ stopReadingAloud: reading.stop }));

import { ChatComposer, type IncomingAttachment } from './ChatComposer';

const FEATURES: ChatModelFeatures = { reasoning: false, webSearch: true, vision: false, structured: false, longContext: false, contextLength: 0 };
const PICTURE: IncomingAttachment = { name: 'harbour.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AAAA', kind: 'image' };

type Props = Partial<React.ComponentProps<typeof ChatComposer>>;
const ui = (props: Props = {}) => (
  <ChatComposer
    busy={false}
    features={FEATURES}
    reasoningLevel="none"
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
    {...props}
  />
);

beforeEach(() => {
  vi.stubGlobal('speechSynthesis', { getVoices: () => [], speak: vi.fn(), cancel: vi.fn() });
  vi.stubGlobal('SpeechSynthesisUtterance', class {});
  mic.supported = true;
  mic.start.mockClear();
  reading.stop.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Talk by voice', () => {
  it('opens on a focused "Tap to talk" that starts the take in the same tap and closes the sheet', () => {
    const done = vi.fn();
    render(ui({ voiceEntry: true, onVoiceEntryDone: done, spokenReplies: true, onSpokenRepliesChange: () => undefined }));
    const talk = screen.getByRole('button', { name: 'Tap to talk' });
    expect(talk).toHaveFocus();
    expect(screen.getByRole('region', { name: 'Talk by voice' })).toHaveTextContent('Answers in this chat are read aloud.');
    fireEvent.click(talk);
    expect(mic.start).toHaveBeenCalledOnce();
    expect(done).toHaveBeenCalledOnce();
  });

  it('Type instead (or Escape) closes it and goes to the box, without listening', () => {
    const done = vi.fn();
    const view = render(ui({ voiceEntry: true, onVoiceEntryDone: done }));
    fireEvent.click(screen.getByRole('button', { name: 'Type instead' }));
    expect(done).toHaveBeenCalledOnce();
    view.rerender(ui({ voiceEntry: true, onVoiceEntryDone: done }));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Tap to talk' }), { key: 'Escape' });
    expect(done).toHaveBeenCalledTimes(2);
    expect(mic.start).not.toHaveBeenCalled();
  });

  it('on a short screen the sheet is one row of a 44 px mic and Type instead, its help kept as the description', () => {
    // jsdom has no layout: this pins the rule. Stacked, the 96 px mic, its help and Type instead take about 270 px,
    // more than a phone on its side has under the chat's header (568×320, 852×393), which pushed the box and Send off
    // the bottom of the screen with no way to scroll to them.
    render(ui({ voiceEntry: true, onVoiceEntryDone: () => undefined, spokenReplies: true, onSpokenRepliesChange: () => undefined }));
    const short = '[@media(max-height:599px)]:';
    const sheet = screen.getByRole('region', { name: 'Talk by voice' });
    const talk = screen.getByRole('button', { name: 'Tap to talk' });
    const classes = (el: Element) => el.className.split(/\s+/);
    expect(classes(sheet)).toEqual(expect.arrayContaining([`${short}flex-row`, `${short}p-0`]));
    expect(classes(talk)).toEqual(expect.arrayContaining([`${short}flex-row`, `${short}p-0`]));
    expect(classes(talk.firstElementChild!)).toEqual(expect.arrayContaining(['size-24', `${short}size-11`]));
    const help = document.getElementById(talk.getAttribute('aria-describedby')!)!;
    expect(help).toHaveTextContent('Say your message, then tap Done.');
    expect(classes(help)).toContain(`${short}hidden`);
    expect(talk).toHaveAccessibleDescription(/Say your message, then tap Done\./);
  });

  it('shows no sheet where the browser cannot listen', () => {
    mic.supported = false;
    render(ui({ voiceEntry: true }));
    expect(screen.queryByRole('button', { name: 'Tap to talk' })).toBeNull();
  });

  it('a chat with spoken replies has a Speak replies switch; other chats have none', () => {
    const change = vi.fn();
    const view = render(ui({ spokenReplies: true, onSpokenRepliesChange: change }));
    const pill = screen.getByRole('button', { name: /^Speak replies/ });
    expect(pill).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(pill);
    expect(change).toHaveBeenCalledWith(false);
    expect(reading.stop).toHaveBeenCalledOnce();
    view.rerender(ui({ onSpokenRepliesChange: change }));
    expect(screen.queryByRole('button', { name: /^Speak replies/ })).toBeNull();
  });

  it('a take stops a reply being read; in a voice chat its words lead to Send, not the keyboard', async () => {
    render(ui({ spokenReplies: true, onSpokenRepliesChange: () => undefined }));
    act(() => mic.onStart?.());
    expect(reading.stop).toHaveBeenCalledOnce();
    act(() => mic.onFinal?.('book a table for two'));
    await act(async () => {
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    });
    expect(screen.getByRole('textbox', { name: 'Message the model' })).toHaveValue('book a table for two');
    expect(screen.getByRole('button', { name: 'Send' })).toHaveFocus();
  });
});

describe('handoffs into the composer', () => {
  it('a picture from the Library is attached when Auto can see pictures, then consumed', () => {
    const consumed = vi.fn();
    render(ui({ features: { ...FEATURES, vision: true }, seedAttachment: PICTURE, onSeedAttachmentConsumed: consumed }));
    expect(screen.getByRole('img', { name: 'harbour.png' })).toBeInTheDocument();
    expect(consumed).toHaveBeenCalledOnce();
    expect(screen.queryByText(/Choose an image-capable model/)).toBeNull();
  });

  it('without a model that can see it, the picture is refused with the reason', () => {
    render(ui({ seedAttachment: PICTURE, onSeedAttachmentConsumed: () => undefined }));
    expect(screen.queryByRole('img', { name: 'harbour.png' })).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Choose an image-capable model before attaching pictures.');
  });

  it('a handoff while this chat is open goes after the draft, and a later prefill goes after both (G20)', () => {
    render(ui());
    const box = screen.getByRole('textbox', { name: 'Message the model' });
    fireEvent.change(box, { target: { value: 'My own draft' } });
    act(() => {
      window.dispatchEvent(new CustomEvent('dreamstream:compose', { detail: { text: 'About this: the tide', append: true } }));
    });
    expect(box).toHaveValue('My own draft\n\nAbout this: the tide');
    act(() => {
      window.dispatchEvent(new CustomEvent('dreamstream:compose', { detail: { text: 'A fresh draft' } }));
    });
    // Never over a draft (services/composerDrafts.ts withPrefill): a handoff stays, the next prefill goes after it.
    expect(box).toHaveValue('My own draft\n\nAbout this: the tide\n\nA fresh draft');
  });
});
