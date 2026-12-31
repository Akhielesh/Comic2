// "Listen" on a reply (fx-chatmodels: code-chat-read-aloud-streaming, code-chat-read-aloud-language,
// code-recent-read-aloud-markdown): it reads plain spoken text in sentence-sized pieces, in the reply's language with a
// local voice, keeps reading through re-renders (a longer text) and stops only when the person stops it, the reply
// leaves the screen, or another version of the reply is shown. Its name is its visible word.
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { ReadReplyAloud, stopReadingAloud } from './ReadReplyAloud';

type Utterance = { text: string; voice?: unknown; lang?: string; onend?: () => void; onerror?: () => void };
const spoken: Utterance[] = [];
const synth = {
  getVoices: vi.fn(),
  speak: vi.fn((u: Utterance) => spoken.push(u)),
  cancel: vi.fn(),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn()
};
const languages = vi.fn(() => ['en-US']);
beforeEach(() => {
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  vi.clearAllMocks();
  spoken.length = 0;
  languages.mockReturnValue(['en-US']);
  Object.defineProperty(navigator, 'languages', { configurable: true, get: () => languages() });
  document.documentElement.lang = 'en';
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete (navigator as unknown as Record<string, unknown>).languages;
});

const EN = { name: 'Local English', localService: true, lang: 'en-US' };
const ES = { name: 'Local Spanish', localService: true, lang: 'es-ES' };

it('reads only on an explicit action using a local voice, then stops on leaving the reply', () => {
  synth.getVoices.mockReturnValue([{ name: 'Online', localService: false, lang: 'en-US' }, EN]);
  const view = render(<ReadReplyAloud text="A private answer." />);
  expect(synth.speak).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
  expect(synth.speak).toHaveBeenCalledWith(expect.objectContaining({ text: 'A private answer.', voice: EN }));
  expect(screen.getByRole('button', { name: 'Stop' })).toHaveAttribute('data-reading', 'true');
  view.unmount();
  expect(synth.cancel).toHaveBeenCalledOnce();
});

it('gives local-voice setup guidance without sending the reply to an online voice', () => {
  synth.getVoices.mockReturnValue([{ name: 'Online', lang: 'en-US', localService: false }]);
  render(<ReadReplyAloud text="Another answer." />);
  fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
  expect(screen.getByRole('status')).toHaveTextContent('Install a voice on this device');
  expect(synth.speak).not.toHaveBeenCalled();
});

it('keeps reading when the reply re-renders with more text; stops when another version is shown', () => {
  synth.getVoices.mockReturnValue([EN]);
  const view = render(<ReadReplyAloud text="The first part." resetKey={0} />);
  fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
  view.rerender(<ReadReplyAloud text="The first part. And a second part." resetKey={0} />);
  expect(synth.cancel).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
  view.rerender(<ReadReplyAloud text="A different version." resetKey={1} />);
  expect(synth.cancel).toHaveBeenCalledOnce();
  expect(screen.getByRole('button', { name: 'Listen' })).toBeInTheDocument();
});

it('speaks plain words, not Markdown, one piece after another', () => {
  synth.getVoices.mockReturnValue([EN]);
  const long = `## Plan\n\nRead **the** [guide](https://example.com/guide) first.\n\n\`\`\`ts\nconst x = 1;\n\`\`\`\n\n${'This sentence is here to make the reply long enough to need a second piece. '.repeat(4)}`;
  render(<ReadReplyAloud text={long} />);
  fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
  expect(spoken).toHaveLength(1);
  expect(spoken[0].text).toMatch(/^Plan\. Read the guide first\. Code block\./);
  expect(spoken[0].text).not.toMatch(/[#*`[\]]|https?:/);
  // Each piece starts when the one before it ends; after the last, the button reads Listen again.
  for (let i = 0; i < 10 && screen.queryByRole('button', { name: 'Stop' }); i++) act(() => spoken[spoken.length - 1].onend?.());
  expect(spoken.length).toBeGreaterThan(1);
  for (const piece of spoken) expect(piece.text.length).toBeLessThanOrEqual(220);
  expect(screen.getByRole('button', { name: 'Listen' })).toBeInTheDocument();
});

it('reads a Spanish reply with a Spanish voice even when the page says English', () => {
  languages.mockReturnValue(['es-ES', 'en']);
  synth.getVoices.mockReturnValue([EN, ES]);
  render(<ReadReplyAloud text="Hola, esta es la respuesta que buscabas para el viaje." />);
  fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
  expect(spoken[0]).toMatchObject({ voice: ES, lang: 'es-ES' });
});

it('reads an English reply in English for a Spanish browser', () => {
  languages.mockReturnValue(['es-ES']);
  synth.getVoices.mockReturnValue([ES, EN]);
  render(<ReadReplyAloud text="Here is the plan for the trip, and what you can pack." />);
  fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
  expect(spoken[0]).toMatchObject({ voice: EN });
});

it('says which voice to install when the reply is clearly in a language the device cannot speak', () => {
  synth.getVoices.mockReturnValue([EN]);
  render(<ReadReplyAloud text="Bonjour, voici la réponse que vous cherchiez pour le voyage et les billets." />);
  fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
  expect(screen.getByRole('status')).toHaveTextContent('Install a voice for French on this device to listen to this reply.');
  expect(synth.speak).not.toHaveBeenCalled();
});

it('autoPlay reads once, and a take starting elsewhere stops it', () => {
  synth.getVoices.mockReturnValue([EN]);
  const view = render(<ReadReplyAloud text="Your answer." autoPlay />);
  expect(synth.speak).toHaveBeenCalledOnce();
  view.rerender(<ReadReplyAloud text="Your answer, longer now." autoPlay />);
  expect(synth.speak).toHaveBeenCalledOnce();
  act(() => stopReadingAloud());
  expect(synth.cancel).toHaveBeenCalledOnce();
  expect(screen.getByRole('button', { name: 'Listen' })).toBeInTheDocument();
});

it('autoPlay before the device lists its voices waits for the list once', () => {
  synth.getVoices.mockReturnValue([]);
  render(<ReadReplyAloud text="Your answer." autoPlay />);
  expect(synth.speak).not.toHaveBeenCalled();
  expect(synth.addEventListener).toHaveBeenCalledWith('voiceschanged', expect.any(Function));
  const onVoices = synth.addEventListener.mock.calls[0][1] as () => void;
  synth.getVoices.mockReturnValue([EN]);
  act(() => onVoices());
  expect(synth.speak).toHaveBeenCalledWith(expect.objectContaining({ voice: EN }));
});
