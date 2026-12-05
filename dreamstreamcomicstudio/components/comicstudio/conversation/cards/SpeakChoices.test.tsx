// The speaker on a set of choices (fn-readaloud): it reads the question, then each choice, in this device's voice; a
// second press stops; it is not there without a voice. On cards: every Picked-for-you card has it; a question has it
// only for a young or simple creator (a 48 px target), until it is answered.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Card } from '../../../../shared/comic/doc';
import type { StudioCaps } from '../../../../shared/comic/capabilities';
import { resetSpeechForTests } from '../../../../services/speech';
import { makeFakeStudio, makeSampleDoc } from '../testing/fixtures';
import { OptionsCard } from './OptionsCard';
import { SpeakChoices, choicesScript } from './SpeakChoices';

type OptionsCardData = Extract<Card, { type: 'options' }>;
type Utterance = { text: string; lang?: string; voice?: { name: string }; onend?: () => void };
const spoken: Utterance[] = [];
let voices: unknown[] = [];
const synth = {
  getVoices: () => voices,
  speak: vi.fn((u: Utterance) => spoken.push(u)),
  cancel: vi.fn(),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn()
};

beforeEach(() => {
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  voices = [{ name: 'Ava', lang: 'en-US', localService: true, default: true }];
  spoken.length = 0;
  synth.cancel.mockClear();
  resetSpeechForTests();
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const speaker = () => screen.queryByRole('button', { name: /^Read the (question and )?choices aloud$|^Stop reading$/ });
const finish = () => act(() => spoken[spoken.length - 1].onend?.());

describe('SpeakChoices', () => {
  it('reads the question, then each choice, as plain words, one after another', () => {
    render(<SpeakChoices question="Which **look**?" labels={['Crayon', 'Comic book']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Read the question and choices aloud' }));
    expect(spoken.map((u) => u.text)).toEqual(['Which look?']);
    expect(spoken[0].voice?.name).toBe('Ava');
    finish();
    finish();
    expect(spoken.map((u) => u.text)).toEqual(['Which look?', 'Crayon', 'Comic book']);
    finish();
    expect(screen.getByRole('button', { name: 'Read the question and choices aloud' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('a second press stops it', () => {
    render(<SpeakChoices labels={['4 pages', '6 pages']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Read the choices aloud' }));
    expect(screen.getByRole('button', { name: 'Stop reading' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Stop reading' }));
    expect(synth.cancel).toHaveBeenCalled();
    finish();
    expect(spoken).toHaveLength(1);
  });

  it('a device that refuses the words leaves the speaker ready again (no error, not stuck on Stop)', () => {
    synth.speak.mockImplementationOnce(() => {
      throw new Error('not allowed');
    });
    render(<SpeakChoices labels={['4 pages', '6 pages']} />);
    expect(() => fireEvent.click(screen.getByRole('button', { name: 'Read the choices aloud' }))).not.toThrow();
    expect(screen.getByRole('button', { name: 'Read the choices aloud' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Read the choices aloud' }));
    expect(spoken.map((u) => u.text)).toEqual(['4 pages']);
  });

  it('is not there without a local voice for the words, or where the browser cannot speak', () => {
    voices = [{ name: 'Cloud', lang: 'en-US', localService: false }];
    const { unmount } = render(<SpeakChoices question="Which look?" labels={['Crayon']} />);
    expect(speaker()).toBeNull();
    unmount();
    voices = [{ name: 'Ava', lang: 'en-US', localService: true }];
    render(<SpeakChoices question="¿Qué aspecto prefieres para tu cómic?" labels={['Cera', 'Cómic']} />);
    // The words are Spanish and this device has only an English voice.
    expect(speaker()).toBeNull();
    vi.unstubAllGlobals();
    expect(choicesScript(' ', ['', '  '])).toEqual([]);
  });

  it('a 48 px target for a young or simple creator, 44 px otherwise', () => {
    const { unmount } = render(<SpeakChoices labels={['A']} size="kid" />);
    expect(speaker()!.className).toMatch(/\bsize-12\b/);
    unmount();
    render(<SpeakChoices labels={['A']} />);
    expect(speaker()!.className).toMatch(/\bsize-11\b/);
  });
});

const pages = (n: number) => ({ id: `p${n}`, label: `${n} pages`, visual: { kind: 'pages' as const, count: n }, action: { type: 'patch' as const, ops: [{ op: 'format' as const, patch: { pageCount: n } }] } });
const SIMPLE_ON = { simple: true } as Partial<StudioCaps> as StudioCaps;
const simpleDoc = () => makeSampleDoc({ settings: { ...makeSampleDoc().settings, voice: 'simple' } });

describe('SpeakChoices on the Director’s cards', () => {
  it('every Picked-for-you card can be heard', () => {
    const card: OptionsCardData = { type: 'options', id: 'pk1', question: 'I made it 6 pages.', about: 'pages', blocking: false, picked: 'p6', choices: [pages(4), pages(6)] };
    render(<OptionsCard card={card} studio={makeFakeStudio()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Read the question and choices aloud' }));
    finish();
    finish();
    expect(spoken.map((u) => u.text)).toEqual(['I made it 6 pages.', '4 pages', '6 pages']);
  });

  it('a question has it for a simple creator (48 px), not for everyone else, and not once answered', () => {
    const card: OptionsCardData = { type: 'options', id: 'q1', question: 'How many pages?', choices: [pages(4), pages(6)] };
    const { unmount } = render(<OptionsCard card={card} studio={makeFakeStudio()} />);
    expect(speaker()).toBeNull();
    unmount();
    const simple = render(<OptionsCard card={card} studio={makeFakeStudio({ doc: simpleDoc(), caps: SIMPLE_ON })} />);
    expect(speaker()!.className).toMatch(/\bsize-12\b/);
    simple.unmount();
    render(<OptionsCard card={{ ...card, answered: ['p4'] }} studio={makeFakeStudio({ doc: simpleDoc(), caps: SIMPLE_ON })} />);
    expect(speaker()).toBeNull();
  });
});
