import { describe, expect, it } from 'vitest';
import { ALL_TOOL_NAMES } from '../../../../toolCatalog.js';
import { ABILITIES, toolsForAbility, abilityById, type CapabilityState } from './abilities.js';
import { TOOLBOX_NAME, capabilityMapBlock } from './capabilityMap.js';

const state = (over: Partial<CapabilityState> = {}): CapabilityState => ({
  signedIn: true, withheld: false, linked: ['gmail'], connectable: ['google_drive'], picture: 'offer', readsAccounts: true, boards: true, drafts: false, design3d: true, ...over
});

describe('capabilityMapBlock', () => {
  it('is short: it rides on every call', () => {
    for (const picture of ['draw', 'offer', 'none'] as const) {
      expect(capabilityMapBlock(state({ picture, linked: [], connectable: ['gmail', 'google_calendar', 'google_drive', 'google_sheets'] })).length).toBeLessThan(1_450);
    }
  });

  it('names only tools that exist', () => {
    for (const picture of ['draw', 'offer', 'none'] as const) {
      const names = capabilityMapBlock(state({ picture })).match(/\b[a-z]+(?:_[a-z]+)+\b/g) || [];
      for (const n of names) if (n !== TOOLBOX_NAME) expect(ALL_TOOL_NAMES, n).toContain(n);
    }
  });

  it('says which accounts are linked and which take one tap', () => {
    const block = capabilityMapBlock(state());
    expect(block).toContain('Linked accounts: Gmail.');
    expect(block).toMatch(/Not linked yet: Google Drive\..*Connect card/);
  });

  it('never describes accounts a withheld turn cannot read', () => {
    const block = capabilityMapBlock(state({ withheld: true, connectable: [] }));
    expect(block).not.toContain('Linked accounts');
    expect(block).not.toContain('Not linked');
  });
});

describe('toolsForAbility', () => {
  it('every ability names real tools', () => {
    for (const a of ABILITIES) for (const t of a.tools) expect(ALL_TOOL_NAMES, `${a.id}: ${t}`).toContain(t);
  });

  it('follows the turn: linked accounts, withheld turns, pictures', () => {
    expect(toolsForAbility(abilityById('gmail'), state())).toContain('gmail_search');
    expect(toolsForAbility(abilityById('gmail'), state({ withheld: true }))).toEqual([]);
    expect(toolsForAbility(abilityById('google_drive'), state())).toEqual([]);
    expect(toolsForAbility(abilityById('picture'), state())).toEqual(['offer_picture']);
    expect(toolsForAbility(abilityById('picture'), state({ picture: 'draw' }))).toEqual(['generate_image']);
  });
});
