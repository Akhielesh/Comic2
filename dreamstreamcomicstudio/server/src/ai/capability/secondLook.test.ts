// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CapabilityState } from './abilities.js';
import { correctionLine, lookAgainNote, secondLookMode, toolsToLookWith } from './secondLook.js';

const state = (over: Partial<CapabilityState> = {}): CapabilityState => ({
  signedIn: true, withheld: false, linked: [], connectable: ['gmail'], picture: 'offer', readsAccounts: true, boards: true, drafts: false, design3d: true, ...over
});
afterEach(() => vi.unstubAllEnvs());

describe('what is done about a wrong "I can\'t"', () => {
  it('asks again unless it is set to the card alone or to nothing', () => {
    vi.stubEnv('CHAT_SECOND_LOOK', '');
    expect(secondLookMode()).toBe('on');
    for (const [set, mode] of [['on', 'on'], ['CARD', 'card'], [' off ', 'off'], ['maybe', 'on']]) {
      vi.stubEnv('CHAT_SECOND_LOOK', set);
      expect(secondLookMode()).toBe(mode);
    }
  });

  it('asks with the tool that does it; a GitHub page needs no second answer', () => {
    expect(toolsToLookWith('markets', state())).toContain('get_stock');
    // The button is the model's to offer: it may have refused for a reason.
    expect(toolsToLookWith('picture', state())).toEqual(['offer_picture']);
    expect(toolsToLookWith('picture', state({ picture: 'none' }))).toEqual([]);
    expect(toolsToLookWith('picture', state({ picture: 'draw' }))).toEqual(['generate_image']);
    expect(toolsToLookWith('official', state())).toEqual([]);
    expect(toolsToLookWith('gmail', state())).toEqual([]);
    expect(toolsToLookWith('web', state()).length).toBeLessThanOrEqual(2);
  });

  it('tells the model the note is the app’s, and names the tools', () => {
    expect(lookAgainNote(['get_stock'])).toMatch(/not from the person.*get_stock is on the table now/);
    expect(lookAgainNote(['get_stock'])).toMatch(/another reason not to do it.*keep to that/);
    expect(lookAgainNote(['image_search', 'web_search'])).toContain('image_search and web_search are on the table now');
    expect(lookAgainNote(['get_stock'], [{ name: 'get_stock', description: 'A price.', parameters: { type: 'object', properties: {} }, execute: async () => ({ content: '' }) }])).toContain('- get_stock: A price.');
  });

  it('points to the card in plain words', () => {
    expect(correctionLine('gmail', true)).toMatch(/once that account is connected/);
    expect(correctionLine('official', false)).toMatch(/on GitHub/);
    for (const line of [correctionLine('gmail', true), correctionLine('official', false), correctionLine('web', false)]) expect(line).not.toMatch(/[!—]/);
  });
});
