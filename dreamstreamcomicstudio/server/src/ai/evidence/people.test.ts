// @vitest-environment node
// Who counts as a public person. Every name here is made up.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { personCheck } from './guards.js';

const wiki = vi.hoisted(() => vi.fn());
vi.mock('../tools/wikipedia.js', async (orig) => ({ ...(await orig<object>()), wikiSearch: wiki }));
beforeEach(() => {
  wiki.mockReset();
});
const check = (hits: { title: string; description?: string; matched?: string }[], name = 'Jordan Example') => {
  wiki.mockResolvedValue(hits.map((h) => ({ key: h.title, ...h })));
  return personCheck(name, {});
};

describe('is this a public person', () => {
  it('yes, when an article about a person stands under that very name', async () => {
    expect(await check([{ title: 'Jordan Example', description: 'American politician (born 1970)' }])).toBe('public');
    expect(await check([{ title: 'Jordan Example (politician)', description: 'Politician' }])).toBe('public');
    expect(await check([{ title: 'J. T. Example', matched: 'Jordan Example', description: 'British author (1901\u20131980)' }])).toBe('public');
  });
  it('no, when nothing stands under it', async () => {
    expect(await check([{ title: 'Jordan River', description: 'River' }])).toBe('private');
    expect(await check([])).toBe('private');
  });
  it('not known which, when the page only lists people of that name', async () => {
    expect(await check([{ title: 'Jordan Example', description: 'Topics referred to by the same term' }])).toBe('shared');
    expect(await check([{ title: 'Jordan Example', description: 'Topics referred to by the same term' }, { title: 'Jordan Example (explorer)', description: 'English explorer (1580\u20131631)' }])).toBe('shared');
    expect(await check([{ title: 'Jordan Example (explorer)', description: 'Explorer' }, { title: 'Jordan Example (singer)', description: 'Singer' }])).toBe('shared');
    // Named in full, it is clear who is meant.
    expect(await check([{ title: 'Jordan Example', description: 'Topics referred to by the same term' }, { title: 'Jordan Example (explorer)', description: 'English explorer (1580\u20131631)' }], 'Jordan Example (explorer)')).toBe('public');
  });
  it('a town, a drink or a film is nobody', async () => {
    expect(await check([{ title: 'Harbor Town', description: 'City in Maine, United States' }], 'Harbor Town')).toBe('thing');
    expect(await check([{ title: 'Jordan Example', description: '2012 film about a singer' }])).toBe('thing');
  });
  it('not known, when the encyclopedia did not answer', async () => {
    wiki.mockRejectedValue(new Error('down'));
    expect(await personCheck('Jordan Example', {})).toBe('unknown');
  });
});
