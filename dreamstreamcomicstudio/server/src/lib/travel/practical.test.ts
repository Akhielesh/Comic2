import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetProviderUsage } from '../providerUsage.js';
import { __resetPractical, countryPractical } from './practical.js';
import { __resetWikimedia } from './wikimedia.js';

// Answers of the Wikidata Action API: list=search, then wbgetentities, in the shape of the Wikibase JSON data model
// (statements with rank, mainsnak and qualifiers). The figures are written for the test.

const item = (id: string) => ({ snaktype: 'value', datavalue: { type: 'wikibase-entityid', value: { 'entity-type': 'item', id } } });
const claim = (mainsnak: unknown, over: Record<string, unknown> = {}) => ({ type: 'statement', rank: 'normal', mainsnak, ...over });
const volts = (amount: string, unit = 'http://www.wikidata.org/entity/Q25250') => ({ snaktype: 'value', datavalue: { type: 'quantity', value: { amount, unit } } });
const PERU = {
  id: 'Q419', labels: { en: { language: 'en', value: 'Peru' } },
  claims: {
    P2853: [claim(item('Q1')), claim(item('Q2')), claim(item('Q3'), { rank: 'deprecated' }), claim(item('Q4'), { qualifiers: { P582: [{}] } })],
    P2884: [claim(volts('+220')), claim(volts('+5', 'http://www.wikidata.org/entity/Q99'))],
    P2852: [claim(item('Q105'), { qualifiers: { P366: [item('Q10')] } }), claim(item('Q11'))]
  }
};
const LABELS: Record<string, string> = { Q1: 'Europlug', Q2: 'NEMA 1-15', Q3: 'Wrong', Q4: 'Old', Q105: '105', Q10: 'police', Q11: 'a phone box' };

let calls: URL[];
let found: string | undefined;
beforeEach(() => {
  __resetPractical();
  __resetWikimedia();
  __resetProviderUsage();
  calls = [];
  found = 'Q419';
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = new URL(String(input));
    calls.push(url);
    const p = url.searchParams;
    if (p.get('list') === 'search') return Response.json({ query: { search: found ? [{ ns: 0, title: found }] : [] } });
    const ids = p.get('ids')!.split('|');
    if (p.get('props') === 'labels') return Response.json({ entities: Object.fromEntries(ids.map((id) => [id, { id, labels: { en: { value: LABELS[id] } } }])) });
    return Response.json({ entities: { Q419: PERU } });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('countryPractical', () => {
  it('has what stands today, in the words of Wikidata', async () => {
    expect(await countryPractical('pe')).toEqual({ url: 'https://www.wikidata.org/wiki/Q419', country: 'Peru', plugs: ['Europlug', 'NEMA 1-15'], volts: ['220 V'], emergency: [{ number: '105', for: 'police' }] });
    expect(calls[0].searchParams.get('srsearch')).toContain('haswbstatement:P297=PE');
    await countryPractical('PE');
    expect(calls).toHaveLength(3);
  });

  it('gives nothing for a code nobody has, or when the site is down', async () => {
    found = undefined;
    expect(await countryPractical('ZZ')).toBeNull();
    expect(await countryPractical('peru')).toBeNull();
    vi.stubGlobal('fetch', async () => new Response('', { status: 503 }));
    expect(await countryPractical('BO')).toBeNull();
  });
});
