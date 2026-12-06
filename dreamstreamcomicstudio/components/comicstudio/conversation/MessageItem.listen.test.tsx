// Listen on Director replies (fn-readaloud; code-chat-director-no-listen): a finished reply with words can be read aloud
// by the device's own voice, in the reply's language (an Arabic reply gets an Arabic voice), More included; never while
// it streams; nothing where the browser cannot speak. The young and simple voices get it first (KID-5).
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComicDoc, Msg, NextStep } from '../../../shared/comic/doc';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import { READ_TO_ME } from '../../../shared/comic/chipPolicy';
import { resetSpeechForTests } from '../../../services/speech';
import { AssistantMessage } from './MessageItem';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus } from './testing/fixtures';

type Utterance = { text: string; lang?: string; voice?: { name: string }; onend?: () => void };
const spoken: Utterance[] = [];
const VOICES = [
  { name: 'Ava', lang: 'en-US', localService: true, default: true },
  { name: 'Lina', lang: 'ar-SA', localService: true }
];
const synth = {
  getVoices: () => VOICES,
  speak: vi.fn((u: Utterance) => spoken.push(u)),
  cancel: vi.fn(),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn()
};

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  spoken.length = 0;
  synth.cancel.mockClear();
  resetSpeechForTests();
});
afterEach(() => {
  cleanup();
  resetUsageStatus();
  vi.unstubAllGlobals();
});

const reply = (text: string, extra: Partial<Msg> = {}): Msg => ({ id: 'a1', role: 'assistant', text, at: 1, ...extra });

describe('Listen on a Director reply', () => {
  it('reads an Arabic reply in an Arabic voice, and Stop stops it', () => {
    render(<AssistantMessage msg={reply('تم تلوين الصفحة الأولى. هل نرسم الصفحة الثانية؟')} studio={makeFakeStudio()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
    expect(spoken.map((u) => u.text).join(' ')).toContain('تم تلوين الصفحة الأولى');
    expect(spoken[0].lang).toMatch(/^ar/);
    expect(spoken[0].voice?.name).toBe('Lina');
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(synth.cancel).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Listen' })).toBeInTheDocument();
  });

  it('reads the words under More too, as plain speech', () => {
    render(<AssistantMessage msg={reply('Page 1 is **drawn**.', { more: 'The cat gets its own panel.' })} studio={makeFakeStudio()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
    const said = spoken.map((u) => u.text).join(' ');
    expect(said).toContain('Page 1 is drawn.');
    expect(said).toContain('The cat gets its own panel.');
    expect(said).not.toContain('**');
  });

  it('not while the reply is still streaming', () => {
    render(<AssistantMessage msg={reply('')} draft="Drawing page 1 now" streaming studio={makeFakeStudio()} />);
    expect(screen.queryByRole('button', { name: 'Listen' })).toBeNull();
  });

  it('sits beside the thumbs on a rated reply', () => {
    render(<AssistantMessage msg={reply('Page 1 is ready.')} rating="latest" studio={makeFakeStudio()} />);
    expect(screen.getByRole('button', { name: 'Listen' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Rate this reply' })).toBeInTheDocument();
  });

  it('nothing where the browser cannot speak', () => {
    vi.unstubAllGlobals();
    render(<AssistantMessage msg={reply('Page 1 is ready.')} studio={makeFakeStudio()} />);
    expect(screen.queryByRole('button', { name: 'Listen' })).toBeNull();
  });
});

describe('Read to me on a finished comic (young and simple)', () => {
  const doneDoc = (settings: Partial<ComicDoc['settings']> = {}): ComicDoc => {
    const base = makeSampleDoc();
    const drawn = base.pages.find((p) => p.render.status === 'ready')!.render;
    return { ...base, settings: { ...base.settings, ...settings }, cover: { ...base.cover, render: drawn }, pages: base.pages.map((p) => ({ ...p, render: drawn })) };
  };
  const doneSteps: NextStep[] = [{ label: 'Read it', client: { type: 'open_reader' } }, { label: 'Share it', client: { type: 'open_share' } }];
  const chipNames = () => within(screen.getByRole('group', { name: 'Next steps' })).getAllByRole('button').map((b) => b.textContent);

  it('young: Read to me · Read it · Make another; Read to me opens the reader reading aloud', () => {
    const studio = makeFakeStudio({ doc: doneDoc(), caps: { ...DEFAULT_CAPS, simple: true, youngCreator: true } });
    render(<AssistantMessage msg={reply('All done!', { nextSteps: doneSteps })} showSuggestions studio={studio} />);
    expect(chipNames()).toEqual([expect.stringContaining('Read to me'), expect.stringContaining('Read it'), expect.stringContaining('Make another')]);
    fireEvent.click(within(screen.getByRole('group', { name: 'Next steps' })).getAllByRole('button')[0]);
    expect(studio.runNextStep).toHaveBeenCalledWith(expect.objectContaining({ client: READ_TO_ME.client }));
  });

  it('simple: Read it · Read to me · Make another', () => {
    const studio = makeFakeStudio({ doc: doneDoc({ voice: 'simple' }), caps: { ...DEFAULT_CAPS, simple: true } });
    render(<AssistantMessage msg={reply('All done!', { nextSteps: doneSteps })} showSuggestions studio={studio} />);
    expect(chipNames()).toEqual([expect.stringContaining('Read it'), expect.stringContaining('Read to me'), expect.stringContaining('Make another')]);
  });

  it('hidden where this device has no voice for the comic', () => {
    synth.getVoices = () => [{ name: 'Cloud', lang: 'en-US', localService: false }] as never;
    try {
      const studio = makeFakeStudio({ doc: doneDoc(), caps: { ...DEFAULT_CAPS, simple: true, youngCreator: true } });
      render(<AssistantMessage msg={reply('All done!', { nextSteps: doneSteps })} showSuggestions studio={studio} />);
      expect(chipNames()).toEqual([expect.stringContaining('Read it'), expect.stringContaining('Make another')]);
    } finally {
      synth.getVoices = () => VOICES;
    }
  });
});

describe('Listen first for the young and simple voices (KID-5)', () => {
  const calmStudio = (young: boolean) =>
    makeFakeStudio({ doc: young ? makeSampleDoc() : { ...makeSampleDoc(), settings: { ...makeSampleDoc().settings, voice: 'simple' } }, caps: { ...DEFAULT_CAPS, simple: true, ...(young ? { youngCreator: true as const } : {}) } });
  const steps: NextStep[] = [{ label: 'Draw page 2', say: 'Draw page 2' }];
  const order = (a: Element, b: Element) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;

  for (const young of [true, false]) {
    it(`${young ? 'young' : 'simple'}: Listen sits right under the reply’s words, before More, the chips and the thumbs`, () => {
      render(<AssistantMessage msg={reply('Page 1 is ready.', { more: 'The cat gets its own panel.', nextSteps: steps })} rating="latest" showSuggestions studio={calmStudio(young)} />);
      const listen = screen.getByRole('button', { name: 'Listen' });
      expect(listen.closest('[data-listen-first]')).not.toBeNull();
      // Its row is a block of its own, never an inline box: an inline row's line box reaches up over a card's last
      // button and takes its taps.
      const row = listen.closest('[data-listen-first]') as HTMLElement;
      expect(row.tagName).toBe('DIV');
      expect(row.className).toMatch(/(^| )flex( |$)/);
      expect(row.className).not.toContain('inline-flex');
      // A 48 px target on every pointer (not only on touch), ink with a hairline edge.
      expect(listen.className).toMatch(/(^| )min-h-12( |$)/);
      expect(listen.className).toMatch(/(^| )min-w-12( |$)/);
      expect(listen.className).not.toContain('min-h-6');
      expect(listen.className).toContain('border-[var(--ds-hairline)]');
      expect(order(listen, screen.getByRole('button', { name: /More/ }))).toBeTruthy();
      expect(order(listen, screen.getByRole('group', { name: 'Next steps' }))).toBeTruthy();
      expect(order(listen, screen.getByRole('group', { name: 'Rate this reply' }))).toBeTruthy();
      // Tab reaches it first too (it is first in the DOM, never moved by CSS).
      fireEvent.click(listen);
      expect(spoken.map((u) => u.text).join(' ')).toContain('The cat gets its own panel.');
    });
  }

  it('hidden where this device has no voice for the reply (no "install a voice" for them)', () => {
    synth.getVoices = () => [{ name: 'Cloud', lang: 'en-US', localService: false }] as never;
    try {
      render(<AssistantMessage msg={reply('Page 1 is ready.')} studio={calmStudio(true)} />);
      expect(screen.queryByRole('button', { name: 'Listen' })).toBeNull();
    } finally {
      synth.getVoices = () => VOICES;
    }
  });

  it('asks for a voice in the reply’s own language, not the comic’s', () => {
    // A comic in Japanese on a device with English and Arabic voices only: the English reply can be heard.
    const ja = (young: boolean) => {
      const studio = calmStudio(young);
      return { ...studio, doc: { ...studio.doc!, format: { ...studio.doc!.format, language: 'ja' } } };
    };
    render(<AssistantMessage msg={reply('The first page is ready and the cat is in it. Shall we draw the next one?')} studio={ja(true)} />);
    const listen = screen.getByRole('button', { name: 'Listen' });
    expect(listen.closest('[data-listen-first]')).not.toBeNull();
    fireEvent.click(listen);
    expect(spoken[0].voice?.name).toBe('Ava');
    cleanup();
    // A Japanese reply on that device: no Japanese voice, so no Listen (and no "install a voice" for them).
    render(<AssistantMessage msg={reply('最初のページができました。次のページを描きましょうか？')} studio={ja(false)} />);
    expect(screen.queryByRole('button', { name: 'Listen' })).toBeNull();
    cleanup();
    // The reverse: an English comic, an Arabic reply, an Arabic voice on the device: Listen is there.
    render(<AssistantMessage msg={reply('تم تلوين الصفحة الأولى. هل نرسم الصفحة الثانية؟')} studio={calmStudio(true)} />);
    expect(screen.getByRole('button', { name: 'Listen' }).closest('[data-listen-first]')).not.toBeNull();
  });

  it('every other voice keeps Listen beside the thumbs, after the reply (the quiet link size)', () => {
    render(<AssistantMessage msg={reply('Page 1 is ready.')} rating="latest" studio={makeFakeStudio()} />);
    const listen = screen.getByRole('button', { name: 'Listen' });
    expect(listen.closest('[data-listen-first]')).toBeNull();
    expect(listen.className).toContain('min-h-6');
    expect(listen.className).not.toMatch(/(^| )min-h-12( |$)/);
  });
});
