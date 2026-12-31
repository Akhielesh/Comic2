// @vitest-environment node
// Recalls: every register read in the shape it documents, a loose match never called a close one, and a register that
// did not answer never read as "no recalls". All names and numbers here are made up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecallWatchArtifact } from '../../../../apiTypes.js';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetRecallSources, adviceIn, clean, EU_WEEKS_A_TIME, isoDay, modelNames, nhtsaDays, readCpsc, readEuReport, readEuWeeks, readFda, readFsa, readFsis, readList, readNhtsa } from './recallSources.js';
import { findRecalls, makeRecallTool, readAreas, readSince, readThing } from './recalls.js';

const CPSC_ROW = {
  RecallID: 9001, RecallNumber: '25101', RecallDate: '2025-03-14T00:00:00', Title: 'Northbay Recalls Drop-Side Cribs Due to Entrapment Hazard',
  Description: 'This recall involves Northbay drop-side cribs with model number NB-2040. The model number is on the headboard.', URL: 'https://www.cpsc.gov/Recalls/2025/example',
  ConsumerContact: 'Northbay toll-free at 800-555-0100 or online.', Products: [{ Name: 'Drop-Side Cribs', Type: 'Cribs', Model: 'NB-2040', NumberOfUnits: 'About 1,200' }],
  Hazards: [{ Name: 'The side can detach, posing an entrapment hazard.' }], Remedies: [{ Name: 'Stop using the crib and contact Northbay for a refund.' }], RemedyOptions: [{ Option: 'Refund' }],
  Manufacturers: [{ Name: 'Northbay Nursery Inc., of Columbus, Ohio' }], Images: [{ URL: 'https://www.cpsc.gov/s3fs-public/example.jpg' }], Injuries: [{ Name: 'None reported' }]
};
const FDA_ROW = {
  recall_number: 'F-0001-2026', event_id: '90001', report_date: '20261209', recall_initiation_date: '20261120', classification: 'Class I', product_description: 'Orchard Creamy Peanut Butter, 16 oz jar',
  code_info: 'Lot L24118, best by 06/2027', reason_for_recall: 'Potential contamination with Salmonella', recalling_firm: 'Orchard Foods LLC', distribution_pattern: 'OH, PA', status: 'Ongoing'
};
const EU_LIST = `<?xml version="1.0"?><weeklyReports>${Array.from({ length: 12 }, (_, i) => {
  const day = new Date(Date.UTC(2026, 11, 18) - i * 7 * 86_400_000).toISOString().slice(0, 10).split('-').reverse().join('/');
  return `<weeklyReport><reference>Report-${51 - i}</reference><publicationDate>${day}</publicationDate><year>2026</year><week>${51 - i}</week><URL><![CDATA[https://ec.europa.eu/safety-gate-alerts/api/download/weeklyReport/detail/xml/${1000 - i}?language=en]]></URL></weeklyReport>`;
}).join('')}</weeklyReports>`;
const euReport = (n: string) => `<report><notifications><caseNumber>SR/0${n}/26</caseNumber><reference><![CDATA[https://ec.europa.eu/safety-gate-alerts/screen/webReport/alertDetail/${n}]]></reference><category>Childcare articles</category><product>Baby cot</product><brand>Northbay</brand><name>Drop side cot</name><type_numberOfModel>NB-2040</type_numberOfModel><riskType>Suffocation</riskType><level>Serious risk</level><danger>The side can fall &amp; trap a child.</danger><measures>Recall of the product from end users</measures><countryOfOrigin>Unknown</countryOfOrigin><description>Wooden cot</description><pictures>https://ec.europa.eu/x.jpg</pictures></notifications><notifications><caseNumber>SR/1${n}/26</caseNumber><category>Toys</category><product>Toy kettle</product><brand>Unknown</brand></notifications></report>`;

describe('reading a list', () => {
  it('keeps the whole records of a list that was cut off', () => {
    expect(readList('[{"a":"x]}\\""},{"a":[1,2]},{"a":3', true)).toEqual({ rows: [{ a: 'x]}"' }, { a: [1, 2] }], cut: true });
    expect(readList('[{"a":1', true)).toEqual({ rows: [], cut: true });
    expect(readList('{"items":[1,2]}', false)).toEqual({ rows: [1, 2], cut: false });
    expect(readList('<html>', false)).toBeNull();
    expect(readList('nothing', true)).toBeNull();
  });
  it('makes plain text of what comes, and days of its dates', () => {
    expect(clean('<p>Stop&nbsp;using &lt;b&gt;it&lt;/b&gt;\u202e</p> .')).toBe('Stop using it.');
    expect([isoDay('2024-03-14T00:00:00'), isoDay('20240314'), isoDay('March 14, 2024'), isoDay('14 March 2024'), isoDay('03/04/2024'), isoDay('20249999')]).toEqual(['2024-03-14', '2024-03-14', '2024-03-14', '2024-03-14', undefined, undefined]);
  });
  it('takes the advice out of a text, in its own words', () => {
    expect(adviceIn('The firm found glass. Consumers are urged not to eat it. Call the U.S. office.')).toBe('Consumers are urged not to eat it.');
    expect(adviceIn('Nothing to see.')).toBeUndefined();
  });
});

describe('each register', () => {
  it('US household goods', () => {
    expect(readCpsc(CPSC_ROW)).toMatchObject({
      id: 'cpsc:25101', number: '25101', date: '2025-03-14', url: 'https://www.cpsc.gov/Recalls/2025/example', products: ['Drop-Side Cribs'], companies: ['Northbay Nursery'],
      codes: 'NB-2040', remedy: 'Stop using the crib and contact Northbay for a refund.', offer: 'Refund', units: 'About 1,200', image: 'https://www.cpsc.gov/s3fs-public/example.jpg'
    });
    // Only what is there: no picture from elsewhere, no invented remedy, a page of the agency when the link is another's.
    const bare = readCpsc({ RecallID: 7, Title: 'A thing', URL: 'https://elsewhere.example/x', Images: [{ URL: 'https://elsewhere.example/x.jpg' }], Products: null });
    expect(bare).toMatchObject({ id: 'cpsc:7', url: 'https://www.cpsc.gov/Recalls' });
    expect([bare?.image, bare?.remedy, bare?.hazard, bare?.number]).toEqual([undefined, undefined, undefined, undefined]);
    expect(readCpsc({ Title: 'No number' })).toBeNull();
    expect(readCpsc('x')).toBeNull();
  });
  it('US vehicles, with a date only as sure as it is', () => {
    const [one] = readNhtsa({ results: [{ NHTSACampaignNumber: '21V000000', Component: 'AIR BAGS:FRONTAL', ReportReceivedDate: '27/04/2021', Summary: 'S', Consequence: 'C', Remedy: 'R', parkIt: true, parkOutSide: 'Yes', ModelYear: '2021', Make: 'HONDA', Model: 'CR-V' }] });
    expect(one).toMatchObject({ title: 'Air bags: frontal', date: '2021-04-27', urgent: expect.stringContaining('Do not drive it'), url: 'https://www.nhtsa.gov/recalls?nhtsaId=21V000000', products: ['2021 HONDA CR-V'] });
    expect(one.urgent).toContain('Park it outside');
    expect(nhtsaDays(['03/04/2021', '27/04/2021'])).toEqual(['2021-04-03', '2021-04-27']);
    expect(nhtsaDays(['03/04/2021', '04/27/2021'])).toEqual(['2021-03-04', '2021-04-27']);
    expect(nhtsaDays(['03/04/2021', '05/05/2021'])).toEqual(['2021', '2021-05-05']);
    expect(() => readNhtsa({ message: 'x' })).toThrow();
  });
  it('picks the register\'s own name for a model', () => {
    const known = ['ACCORD', 'CIVIC', 'CR-V', 'CR-V HYBRID', 'F-150', 'F-150 SUPERCREW'];
    // The hybrid is looked up as well, and its recalls are told as the hybrid's: the person did not say which one is theirs.
    expect(modelNames('crv', known)).toEqual(['CR-V', 'CR-V HYBRID']);
    expect(modelNames('CR-V hybrid', known)).toEqual(['CR-V HYBRID']);
    expect(modelNames('F-150 supercrew', known)).toEqual(['F-150 SUPERCREW']);
    expect(modelNames('Civic EX sedan', known)).toEqual(['CIVIC']);
    expect(modelNames('Zebra', known)).toEqual([]);
    expect(modelNames('Accord', ['ACCORD HYBRID', 'ACCORD SEDAN'])).toHaveLength(2);
    // Every cab is the same pickup, however many there are.
    const cabs = ['REGULAR CAB', 'SUPER CAB', 'SUPERCREW', 'SUPER CREW', 'CREW CAB 4WD', 'EXTENDED CAB'].map((c) => `F-150 ${c}`);
    expect(modelNames('F-150', [...cabs, 'F-150 LIGHTNING', 'F-250']).sort()).toEqual([...cabs].sort());
  });
  it('never takes one model for another with the same first word', () => {
    expect(modelNames('Ioniq', ['IONIQ 5', 'IONIQ 6'], 'Hyundai')).toEqual([]);
    expect(modelNames('Ioniq 5', ['IONIQ 5', 'IONIQ 6'], 'Hyundai')).toEqual(['IONIQ 5']);
    expect(modelNames('Transit', ['TRANSIT CONNECT'], 'Ford')).toEqual([]);
    expect(modelNames('CX-5', ['CX-50', 'CX-9'], 'Mazda')).toEqual([]);
    expect(modelNames('Silverado', ['SILVERADO 1500', 'SILVERADO 2500', 'SILVERADO 3500'], 'Chevrolet')).toEqual([]);
    expect(modelNames('Silverado 2500', ['SILVERADO 1500', 'SILVERADO 2500', 'SILVERADO 3500'], 'Chevrolet')).toEqual(['SILVERADO 2500']);
  });
  it('US food: lines of one recall are one notice, and nothing says it is over', () => {
    const [one, ...more] = readFda('fda_food', [FDA_ROW, { ...FDA_ROW, recall_number: 'F-0002-2026', product_description: 'Orchard Crunchy Peanut Butter', code_info: 'Lot L24119' }, { classification: 'Class I' }]);
    expect(more).toEqual([]);
    expect(one).toMatchObject({ id: 'fda:90001', date: '2026-12-09', products: expect.arrayContaining(['Orchard Crunchy Peanut Butter']), codes: 'Lot L24118, best by 06/2027 ; Lot L24119', grade: { label: 'Class I' }, companies: ['Orchard Foods'] });
    expect(JSON.stringify(one)).not.toMatch(/ongoing|terminated/i);
    expect(one.remedy).toBeUndefined();
  });
  it('US meat', () => {
    const row = { field_title: 'Hill Farms Recalls Ground Beef', field_recall_number: '030-2026', field_recall_date: '2026-11-02', field_recall_reason: 'Product Contamination', field_recall_classification: 'High - Class I', field_recall_url: 'http://www.fsis.usda.gov/recalls-alerts/x', field_summary: '<p>Consumers are urged not to consume it.</p>', field_establishment: 'Hill Farms Co.', langcode: 'English' };
    expect(readFsis(row)).toMatchObject({ id: 'fsis:030-2026', url: 'https://www.fsis.usda.gov/recalls-alerts/x', remedy: 'Consumers are urged not to consume it.', grade: { label: 'Class I' }, companies: ['Hill Farms'] });
    expect(readFsis({ ...row, langcode: 'Spanish' })).toBeNull();
  });
  it('EU goods, without copying pictures', () => {
    const weeks = readEuWeeks(EU_LIST);
    expect(weeks).toHaveLength(12);
    expect(weeks[0]).toEqual({ url: 'https://ec.europa.eu/safety-gate-alerts/api/download/weeklyReport/detail/xml/1000?language=en', date: '2026-12-18' });
    expect(readEuWeeks('<weeklyReport><URL>https://evil.example/x</URL></weeklyReport>')).toEqual([]);
    const [cot, toy] = readEuReport(euReport('1000'), '2026-12-18');
    expect(cot).toMatchObject({ title: 'Baby cot: Northbay Drop side cot', date: '2026-12-18', companies: ['Northbay'], codes: 'NB-2040', hazard: 'Suffocation. The side can fall & trap a child.', grade: { label: 'Serious risk' }, url: 'https://ec.europa.eu/safety-gate-alerts/screen/webReport/alertDetail/1000' });
    expect([cot.image, cot.sold, toy.companies]).toEqual([undefined, undefined, undefined]);
  });
  it('UK food', () => {
    const row = { '@id': 'http://data.food.gov.uk/food-alerts/id/FSA-PRIN-01-2026', title: 'Mill Shop recalls Tahini because of Salmonella', created: '2026-10-05', notation: 'FSA-PRIN-01-2026', alertURL: 'https://www.food.gov.uk/news-alerts/alert/fsa-prin-01-2026', description: 'Mill Shop is recalling Tahini.', problem: [{ riskStatement: 'Salmonella was found.' }], productDetails: [{ productName: 'Tahini', batchDescription: [{ batchCode: 'T-77' }] }], consumerAdvice: 'Do not eat it.', reportingBusiness: { commonName: 'Mill Shop' } };
    expect(readFsa(row)).toMatchObject({ id: 'fsa:FSA-PRIN-01-2026', products: ['Tahini'], codes: 'T-77', hazard: 'Salmonella was found.', remedy: 'Do not eat it.', grade: { label: 'Recall' }, companies: ['Mill Shop'] });
    expect(readFsa({ title: 'x' })).toBeNull();
  });
});

describe('what was asked', () => {
  it('is checked before anything is sent', () => {
    expect(readThing({ product: '2021 Honda CR-V' })).toEqual({ brand: 'Honda', product: 'CR-V', year: 2021, kind: 'vehicle' });
    expect(readThing({ brand: 'Northbay', product: '<b>crib</b>', kind: 'nonsense', year: 'soon' })).toEqual({ brand: 'Northbay', product: 'b crib /b', kind: 'product' });
    // A VIN goes to no register, in no field, and is no name of a thing.
    expect(readThing({ product: '2021 Honda CR-V', lot: '1M8GDM9AXKP042788' })).toEqual({ brand: 'Honda', product: 'CR-V', year: 2021, kind: 'vehicle' });
    expect(readThing({ product: '1M8GDM9AXKP042788' })).toBeNull();
    expect([readThing({}), readThing(null), readThing({ product: '!' }), readThing(4)]).toEqual([null, null, null, null]);
    const now = Date.parse('2026-12-30T12:00:00Z');
    expect([readSince('2026-12-01', now), readSince(30, now), readSince('2026-12', now), readSince('2027-05-01', now), readSince('last week', now), readSince('2026-13-45', now)]).toEqual(['2026-12-01', '2026-11-30', '2026-12-01', undefined, undefined, undefined]);
    expect([readAreas(['US', 'x']), readAreas(undefined, 'DE'), readAreas(undefined, 'CA'), readAreas('UK', 'US')]).toEqual([['US'], ['EU'], ['US', 'EU', 'UK'], ['UK']]);
  });
});

describe('check_recalls', () => {
  let sent: URL[] = [];
  let down: RegExp | null = null;
  let answers: Record<string, unknown> = {};
  const tool = makeRecallTool({ location: { country: 'US' } });
  const run = async (args: Record<string, unknown>) => {
    const out = await tool.execute(args);
    return { out, data: out.artifacts?.[0].data as RecallWatchArtifact };
  };
  beforeEach(() => {
    sent = [];
    down = null;
    answers = {};
    vi.stubEnv('DATA_EGRESS_SECRET', '');
    vi.stubEnv('OPENFDA_API_KEY', '');
    vi.stubGlobal('fetch', async (input: string | URL) => {
      const url = new URL(String(input));
      sent.push(url);
      if (down?.test(url.href)) throw new TypeError('fetch failed');
      const own = Object.entries(answers).find(([part]) => url.href.includes(part))?.[1];
      if (typeof own === 'function') return (own as () => Response)();
      if (own !== undefined) return Response.json(own);
      if (url.hostname === 'www.saferproducts.gov') return Response.json([CPSC_ROW]);
      if (url.pathname === '/products/vehicle/models') return Response.json({ results: [{ model: 'CR-V' }, { model: 'CIVIC' }] });
      if (url.pathname === '/recalls/recallsByVehicle') return Response.json({ Count: 1, results: [{ NHTSACampaignNumber: '21V000000', Component: 'STEERING', Summary: 'S', Consequence: 'C', Remedy: 'R', ReportReceivedDate: '27/04/2021' }] });
      if (url.hostname === 'api.fda.gov') return Response.json({ meta: { last_updated: '2026-12-23', results: { total: 1 } }, results: [FDA_ROW] });
      if (url.pathname.endsWith('/list/xml/en')) return new Response(EU_LIST, { headers: { 'content-type': 'application/xml' } });
      if (url.pathname.includes('/detail/xml/')) return new Response(euReport(url.pathname.split('/').pop()!), { headers: { 'content-type': 'application/xml' } });
      throw new Error(`unexpected ${url.href}`);
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    __resetProviderUsage();
    __resetRecallSources();
  });

  it('finds the very model, and never sends the model or the lot to the register', async () => {
    const { out, data } = await run({ things: [{ brand: 'Northbay', product: 'crib', model: 'NB-2040', lot: 'SECRET-9' }] });
    expect(data.answers[0]).toMatchObject({ kind: 'product', found: { exact: 1, brand: 0, similar: 0 }, checks: [{ source: 'cpsc', state: 'ok' }], notices: [{ strength: 'exact', image: expect.any(String) }] });
    expect(sent.map((u) => u.search).join()).not.toMatch(/2040|SECRET/);
    expect(out.content).toContain('1 recall names your Northbay crib.');
    expect(out.content).toContain('Stop using the crib and contact Northbay');
    expect(out.citations).toHaveLength(1);
    expect(out.failure ?? out.failed).toBeUndefined();
    // Asked again, everything is still here.
    const calls = sent.length;
    await run({ things: [{ brand: 'Northbay', product: 'crib' }] });
    expect(sent).toHaveLength(calls);
  });

  it('looks for the kind of thing when a brand is not known there, and calls that similar', async () => {
    answers = { 'RecallTitle=Nrthbay': [], 'ProductName=Nrthbay': [] };
    const { data } = await run({ things: [{ brand: 'Nrthbay', product: 'baby cot' }] });
    expect(sent.some((u) => u.searchParams.get('ProductName') === 'crib')).toBe(true);
    expect(data.answers[0]).toMatchObject({ found: { exact: 0, brand: 0, similar: 1 } });
  });

  it('asks for a car by its make, model and year, and asks back for the year', async () => {
    const { data } = await run({ things: [{ product: '2021 Honda CRV' }] });
    expect(sent.at(-1)?.searchParams.get('model')).toBe('CR-V');
    expect(data.answers[0]).toMatchObject({ kind: 'vehicle', found: { exact: 1 }, checks: [{ source: 'nhtsa', state: 'ok' }] });
    const calls = sent.length;
    const { out, data: open } = await run({ things: [{ brand: 'Honda', product: 'CR-V', kind: 'vehicle' }] });
    expect(sent).toHaveLength(calls);
    expect(open.answers[0].checks).toEqual([{ source: 'nhtsa', state: 'ask' }]);
    expect(out.content).toContain('Which year');
  });

  const recall = (number: string, model: string) => ({ NHTSACampaignNumber: number, Component: 'STEERING', Summary: 'S', ReportReceivedDate: '27/04/2021', ModelYear: '2021', Make: 'FORD', Model: model });
  it('asks under every name a pickup has there, and tells one recall for two cabs once', async () => {
    const cabs = ['REGULAR CAB', 'SUPER CAB', 'SUPERCREW', 'CREW CAB', 'EXTENDED CAB'];
    answers = {
      'vehicle/models': { results: cabs.map((c) => ({ model: `F-150 ${c}` })) },
      recallsByVehicle: { Count: 0, results: [] }
    };
    answers = { ...answers, 'EXTENDED%20CAB': { Count: 1, results: [recall('21V000009', 'F-150 EXTENDED CAB')] }, 'SUPERCREW&': { Count: 1, results: [recall('21V000009', 'F-150 SUPERCREW')] } };
    // The more special answers are looked at first.
    answers = Object.fromEntries(Object.entries(answers).reverse());
    const { data } = await run({ things: [{ product: '2021 Ford F-150' }] });
    expect(sent.filter((u) => u.pathname === '/recalls/recallsByVehicle')).toHaveLength(5);
    expect(data.answers[0]).toMatchObject({ found: { exact: 1 }, checks: [{ state: 'ok' }] });
    expect(data.answers[0].notices[0].products).toEqual(['2021 FORD F-150 SUPERCREW', '2021 FORD F-150 EXTENDED CAB']);
    expect(data.answers[0].notices[0].why).toContain('F-150 SUPERCREW');
  });
  it('says how many names it could not read, and never "none" then', async () => {
    answers = { 'vehicle/models': { results: Array.from({ length: 11 }, (_, i) => ({ model: `F-150 ${['4WD', '2WD', 'AWD', 'RWD', 'CREW CAB', 'SUPER CAB', 'REGULAR CAB', 'QUAD CAB', 'KING CAB', 'MEGA CAB', 'SUPERCREW'][i]}` })) }, recallsByVehicle: { Count: 0, results: [] } };
    const { data, out } = await run({ things: [{ product: '2021 Ford F-150' }] });
    expect(data.answers[0].checks[0]).toMatchObject({ state: 'part', why: expect.stringContaining('11 names, and 8 of them') });
    expect(out.content).not.toMatch(/no recall found/i);
  });
  it('asks which one when a name stands for several cars', async () => {
    answers = { 'vehicle/models': { results: [{ model: 'IONIQ 5' }, { model: 'IONIQ 6' }, { model: 'KONA' }] }, recallsByVehicle: { Count: 0, results: [] } };
    const { data } = await run({ things: [{ product: '2023 Hyundai Ioniq' }] });
    expect(data.answers[0]).toMatchObject({ checks: [{ state: 'ask' }], names: ['IONIQ 5', 'IONIQ 6'], notices: [] });
  });
  it('shows a recall of the hybrid as that, to someone who did not say hybrid', async () => {
    answers = { 'vehicle/models': { results: [{ model: 'ESCAPE' }, { model: 'ESCAPE HYBRID' }] }, 'ESCAPE%20HYBRID': { Count: 1, results: [recall('21V000010', 'ESCAPE HYBRID')] }, recallsByVehicle: { Count: 0, results: [] } };
    const { data } = await run({ things: [{ product: '2021 Ford Escape' }] });
    expect(data.answers[0]).toMatchObject({ found: { exact: 0, brand: 1 }, notices: [{ strength: 'brand', why: expect.stringContaining('ESCAPE HYBRID') }] });
    const { data: said } = await run({ things: [{ product: '2021 Ford Escape hybrid' }] });
    expect(said.answers[0]).toMatchObject({ found: { exact: 1, brand: 0 } });
  });
  it('never says there is no recall of pet food from a list of food for people', async () => {
    answers = { 'api.fda.gov': () => new Response('{"error":{"code":"NOT_FOUND","message":"No matches found!"}}', { status: 404 }) };
    const { out, data } = await run({ things: [{ product: 'dog food' }] });
    expect(data.answers[0].checks).toMatchObject([{ source: 'fda_food', state: 'part' }]);
    expect(out.content).toContain('fda.gov/animal-veterinary');
    expect(out.content).not.toMatch(/no recall found/i);
  });
  it('looks for a brand with and without its apostrophe', async () => {
    await run({ things: [{ brand: 'Trader Joes', product: 'peanut butter' }] });
    expect(sent[0].searchParams.get('search')).toContain('recalling_firm:"trader joe\'s"');
    expect(sent[0].searchParams.get('search')).toContain('recalling_firm:"trader joes"');
  });

  it('gives the official model names instead of "none" for a model it does not know', async () => {
    answers = { recallsByVehicle: { Count: 0, results: [] } };
    const { data } = await run({ things: [{ product: 'Crvv', brand: 'Honda', year: 2021 }] });
    expect(data.answers[0]).toMatchObject({ checks: [{ state: 'ask' }], names: ['CIVIC', 'CR-V'] });
    // Without the list to check the name against, an empty answer is only half of one.
    __resetRecallSources();
    down = /vehicle\/models/;
    const { data: blind } = await run({ things: [{ product: 'CR-V', brand: 'Honda', year: 2021 }] });
    expect(blind.answers[0].checks[0].state).toBe('part');
  });

  it('reads "no matches" at the FDA as an answer, and any other 404 as none', async () => {
    answers = { 'api.fda.gov': () => new Response('{"error":{"code":"NOT_FOUND","message":"No matches found!"}}', { status: 404 }) };
    const { data } = await run({ things: [{ product: 'peanut butter' }], since: '2026-12-01' });
    expect(data.answers[0]).toMatchObject({ kind: 'food', checks: [{ source: 'fda_food', state: 'ok' }], notices: [] });
    expect(sent[0].searchParams.get('search')).toBe('product_description:"peanut butter" AND report_date:[20261201 TO 20991231]');
    __resetRecallSources();
    answers = { 'api.fda.gov': () => new Response('gone', { status: 404 }) };
    expect((await run({ things: [{ product: 'peanut butter' }] })).data.answers[0].checks[0].state).toBe('missed');
  });

  it('keeps to the period that was asked for', async () => {
    const { data } = await run({ things: [{ product: 'peanut butter' }], since: '2026-12-01' });
    expect(data.answers[0].notices).toHaveLength(1);
    const { data: later } = await run({ things: [{ product: 'peanut butter' }], since: '2026-12-15' });
    expect(later.answers[0].notices).toHaveLength(0);
  });

  it('reads the latest EU weeks a few at a time, says how far back it goes, and goes further next time', async () => {
    const { data } = await run({ things: [{ brand: 'Northbay', product: 'crib', model: 'NB-2040' }], countries: ['EU'] });
    expect(sent.filter((u) => u.pathname.includes('/detail/'))).toHaveLength(EU_WEEKS_A_TIME);
    expect(data.answers[0].checks).toEqual([{ source: 'safety_gate', state: 'ok', from: '2026-10-30', asOf: '2026-12-18' }]);
    expect(data.answers[0].found.exact).toBe(EU_WEEKS_A_TIME);
    const { data: more } = await run({ things: [{ brand: 'Northbay', product: 'crib' }], countries: ['EU'] });
    expect(more.answers[0].checks[0].from).toBe('2026-10-02');
    expect(sent.every((u) => u.hostname === 'ec.europa.eu')).toBe(true);
  });

  it('counts only unbroken weeks as covered', async () => {
    down = /detail\/xml\/997/;
    const { data } = await run({ things: [{ product: 'crib' }], countries: ['EU'] });
    expect(data.answers[0].checks[0]).toMatchObject({ state: 'part', from: '2026-12-04' });
  });

  it('names a register that did not answer and keeps what the others said', async () => {
    down = /saferproducts/;
    const { out, data } = await run({ things: [{ brand: 'Northbay', product: 'crib' }], countries: ['US', 'EU'] });
    expect(data.answers[0].checks[0]).toMatchObject({ source: 'cpsc', state: 'missed', why: 'no connection' });
    expect(data.answers[0].found.brand).toBeGreaterThan(0);
    expect(out.content).toContain('NOT ANSWERED: US household goods');
    expect(out.notice?.message).toBe('No answer for US household goods.');
    expect(out.failed).toBeUndefined();
  });

  it('counts as failed when nobody answered, and never says "no recall"', async () => {
    down = /./;
    const { out, data } = await run({ things: [{ brand: 'Northbay', product: 'crib' }] });
    expect(out.failed).toBe(true);
    expect(data.answers[0].notices).toEqual([]);
    expect(out.content).toContain('Could not check Northbay crib just now');
    expect(out.content).not.toMatch(/No recall found|fetch failed/);
  });

  it.each([['an error page', () => new Response('<html>busy</html>', { headers: { 'content-type': 'text/html' } })], ['another shape', { message: 'maintenance' }]])('does not take %s for an empty list', async (_what, body) => {
    answers = { 'api.fda.gov': body };
    expect((await run({ things: [{ product: 'peanut butter' }] })).data.answers[0].checks[0].state).toBe('missed');
  });

  it('says when a list was too large to read whole', async () => {
    const row = JSON.stringify({ ...CPSC_ROW, Description: 'x'.repeat(100_000) });
    const huge = `[${Array.from({ length: 60 }, (_, i) => row.replace('25101', String(30_000 + i)).replace('9001', String(i))).join(',')}]`;
    answers = { 'ProductName=crib': () => new Response(huge, { headers: { 'content-type': 'application/json' } }), 'RecallTitle=crib': [] };
    const { data } = await run({ things: [{ product: 'crib' }] });
    expect(data.answers[0].checks[0]).toMatchObject({ state: 'part', from: expect.stringMatching(/^\d{4}-/) });
    expect(data.answers[0].found.similar).toBeGreaterThan(20);
    expect(data.answers[0].notices.length).toBeLessThanOrEqual(12);
    expect(JSON.stringify(data).length).toBeLessThan(40_000);
  });

  it('opens the person\'s own list without asking or claiming anything', async () => {
    const { out, data } = await run({ mine: true });
    expect(sent).toEqual([]);
    expect(data).toMatchObject({ answers: [], mine: true });
    expect(out.content).toContain('nothing on it has been checked');
    expect((await run({})).out.failure).toBe('input');
  });

  it('checks several, at most six', async () => {
    const { out, data } = await run({ things: Array.from({ length: 8 }, () => ({ product: 'crib' })) });
    expect(data.answers).toHaveLength(6);
    expect(out.content).toContain('Only the first 6');
  });

  it('stops when the person does', async () => {
    const stop = new AbortController();
    stop.abort();
    await expect(tool.execute({ things: [{ product: 'crib' }] }, stop.signal)).rejects.toThrow();
  });

  it('answers other tools with the same care', async () => {
    const found = await findRecalls({ brand: 'Northbay', product: 'crib', model: 'NB-2040', country: 'US' });
    expect(found.found.exact).toBe(1);
    const nowhere = await findRecalls({ product: 'crib', country: 'CA' });
    expect(nowhere).toMatchObject({ checks: [], notices: [] });
    expect((await findRecalls({ product: '' })).notices).toEqual([]);
  });
});
