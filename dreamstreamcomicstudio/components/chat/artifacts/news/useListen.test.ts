// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ArticleBlock } from '../../../../shared/article';
import { useListen } from './useListen';

const EN = { name: 'Local English', localService: true, lang: 'en-US' };
const synth = { getVoices: vi.fn(() => [EN]), speak: vi.fn(), cancel: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() };
const blocks: ArticleBlock[] = [{ type: 'p', text: 'The ferry sails at night and it is the last one of the year, so the harbour was full of people.' }];
const listenTo = (lang: string) => {
  const { result } = renderHook(() => useListen(blocks, 'The night ferry', lang));
  act(() => result.current.play());
  return result.current.notice;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('speechSynthesis', synth);
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
});
afterEach(() => vi.unstubAllGlobals());

it('reads a page that says it does not know its language by what its words look like', () => {
  expect(listenTo('und')).toBe('');
  expect(synth.speak).toHaveBeenCalled();
});

it('says which voice is missing when the page names a language the device cannot speak', () => {
  expect(listenTo('fr-CA')).toBe('Install a voice for French on this device to listen to this article.');
  expect(synth.speak).not.toHaveBeenCalled();
});
