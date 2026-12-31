// The cheat sheet: which numbers it stands behind, whether a plug from home fits, and phrases to show and to hear.
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LocalCheatsheetArtifact } from '../../../../apiTypes';
import { oldSheet, tokyoSheet } from '../../gallery/roadDemo';
import { DensityProvider } from '../kit';
import { LocalCheatsheet } from '../LocalCheatsheet';
import { byTopic, dialable, firstPart, numbersOf, plugWords, plugsText } from './model';

const show = (data: LocalCheatsheetArtifact, density: 'compact' | 'detailed') => render(<DensityProvider value={density}><LocalCheatsheet data={data} /></DensityProvider>).container;
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, 'speechSynthesis');
});

describe('the facts', () => {
  it('takes the numbers of the checked list first, then of the source, once each, the one for everything first', () => {
    const d: LocalCheatsheetArtifact = { destination: 'X', sourced: { country: 'X', plugs: [], volts: [], source: { name: 'S', url: 'https://example.com' }, emergency: [{ number: '110', for: 'police' }, { number: '119', for: 'ambulance' }, { number: '119', for: 'fire' }, { number: '112' }] } };
    expect(numbersOf(d)).toEqual({ from: 'source', list: [{ number: '112', who: 'Any emergency' }, { number: '119', who: 'Ambulance, fire' }, { number: '110', who: 'Police' }] });
    expect(numbersOf({ ...d, countryCode: 'CH' })).toEqual({ from: 'checked', list: [{ number: '144', who: 'Ambulance' }, { number: '117', who: 'Police' }, { number: '118', who: 'Fire' }] });
    expect(numbersOf({ destination: 'X', countryCode: 'NG' }).note).toMatch(/Not every state/);
    expect([dialable('+44 20 7946 0000'), dialable('ask at the desk')]).toEqual(['+442079460000', null]);
  });
  it('has none for a card that only holds numbers as told', () => {
    const told = { destination: 'X', countryCode: 'MA', emergency: '112', police: '19' } as LocalCheatsheetArtifact;
    expect(numbersOf(told)).toEqual({ from: null, list: [] });
  });
  it('compares plugs and mains only from what both lists say', () => {
    const japan = { country: 'Japan', plugs: ['NEMA 1-15', 'NEMA 5-15'], volts: ['100 V'] };
    expect(plugWords(japan, { country: 'Germany', plugs: ['Europlug', 'Schuko'], volts: ['230 V'] })).toBe('No plug type from Germany is on this list: bring an adapter. The mains is 100 V, at home it is 230 V: look for both on the label of whatever you plug in.');
    expect(plugWords(japan, { country: 'the United States', plugs: ['NEMA 1-15', 'NEMA 5-15'], volts: ['120 V'] })).toBe('Plugs from the United States are on this list.');
    expect(plugWords({ country: 'Italy', plugs: ['Europlug'], volts: [] }, { country: 'Germany', plugs: ['Europlug', 'Schuko'], volts: ['230 V'] })).toBe('Of the plugs in Germany only C is on this list: bring an adapter for the others.');
    expect(plugWords(japan, undefined)).toBeNull();
    expect(plugsText(['NEMA 1-15', 'Odd plug'])).toBe('A (NEMA 1-15), Odd plug');
    expect([plugsText(['Schuko', 'Europlug'], true), plugsText(['Schuko', 'Odd plug'], true)]).toEqual(['C, F', 'F (Schuko), Odd plug']);
  });
  it('shortens to a first part, or leaves it out', () => {
    expect([firstPart('Not customary; it can cause confusion'), firstPart('Safe to drink'), firstPart(undefined), firstPart('A very long sentence that never comes to a stop at all')]).toEqual(['Not customary', 'Safe to drink', null, null]);
    expect(byTopic([{ local: 'a', meaning: 'A', topic: 'Eating' }, { local: 'b', meaning: 'B' }, { local: 'c', meaning: 'C', topic: 'eating' }]).map((g) => [g.topic, g.list.map((x) => x.index)])).toEqual([['Eating', [0, 2]], ['', [1]]]);
  });
});

describe('the card', () => {
  it('a glance has the numbers to tap, two phrases and the plug', () => {
    const text = show(tokyoSheet(), 'compact').textContent!;
    expect(screen.getByRole('link', { name: 'Call 119, ambulance, fire' }).getAttribute('href')).toBe('tel:119');
    expect(text).toMatch(/すみませんExcuse me, sorry.*ありがとうございますThank you/);
    expect(text).toMatch(/Plug A, B, 100 V.*Tap water: safe to drink.*Tips: not customary/);
    expect(text).not.toContain('英語');
  });
  it('says when its numbers were checked, and which facts are from the source', () => {
    const text = show(tokyoSheet(), 'detailed').textContent!;
    expect(text).toMatch(/Emergency numbers checked against official pages on \d+ \w{3} \d{4}\. Plugs and mains for Japan from Sample country facts\. The rest was written by the assistant/);
  });
  it('without a number we can stand behind it says "your local emergency number" and links the official page', () => {
    const text = show(oldSheet(), 'detailed').textContent!;
    expect(text).toContain('In an emergency, call your local emergency number. We have no checked one for Marrakesh: look it up before you go, for example in the sample travel advice.');
    expect(screen.getByRole('link', { name: 'sample travel advice' }).getAttribute('href')).toBe('https://example.com/');
    expect(document.querySelector('a[href^="tel:"]')).toBeNull();
    cleanup();
    expect(show(oldSheet(), 'compact').textContent).toContain('Look up the emergency number before you go');
    cleanup();
    const bare = show({ destination: 'Nowhere' }, 'detailed').textContent!;
    expect(bare).toContain('We have no checked one for Nowhere: look it up before you go.');
    expect(bare).not.toContain('Phrases');
  });
  it('a phrase opens over the whole screen, turns around, and the arrow keys go on', () => {
    show(tokyoSheet(), 'detailed');
    fireEvent.click(screen.getByRole('button', { name: 'The bill, please: お会計お願いします. Show it large' }));
    const dialog = screen.getByRole('dialog', { name: 'お会計お願いします' });
    fireEvent.click(screen.getByRole('button', { name: 'Turn it around' }));
    expect(dialog.querySelector('[data-turned]')).toBeTruthy();
    fireEvent.keyDown(dialog, { key: 'ArrowRight' });
    expect(screen.getByRole('dialog', { name: 'これをください' })).toBeTruthy();
  });
  it('a phrase is said in its own language, or not at all', () => {
    const spoken: { text: string; lang: string; voice?: unknown }[] = [];
    const voices: { lang: string; localService: boolean; name: string }[] = [{ lang: 'en-US', localService: true, name: 'English' }];
    vi.stubGlobal('SpeechSynthesisUtterance', class { lang = ''; voice = null; rate = 1; constructor(public text: string) {} });
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { getVoices: () => voices, speak: (u: { text: string; lang: string }) => spoken.push(u), cancel: () => undefined } });
    show(tokyoSheet(), 'detailed');
    fireEvent.click(screen.getByRole('button', { name: 'Say Thank you' }));
    expect(spoken).toHaveLength(0);
    expect(screen.getByText('This device has no Japanese voice. Open the phrase large and show it instead.')).toBeTruthy();
    voices.push({ lang: 'ja-JP', localService: true, name: 'Japanese' });
    fireEvent.click(screen.getByRole('button', { name: 'Say Thank you' }));
    expect(spoken[0]).toMatchObject({ text: 'ありがとうございます', lang: 'ja-JP' });
    expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy();
  });
  it('asking for another phrase goes to the chat', () => {
    const asked = vi.fn();
    window.addEventListener('dreamstream:send', asked);
    show(tokyoSheet(), 'detailed');
    fireEvent.change(screen.getByRole('textbox', { name: 'Something else to say' }), { target: { value: 'I am allergic to nuts' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask for it' }));
    expect((asked.mock.calls[0][0] as CustomEvent).detail.text).toBe('How do I say "I am allergic to nuts" in Japanese? Show it with the phrases for Tokyo.');
    window.removeEventListener('dreamstream:send', asked);
  });
});
