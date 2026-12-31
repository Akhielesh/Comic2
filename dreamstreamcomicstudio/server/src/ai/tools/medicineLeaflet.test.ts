// @vitest-environment node
// The medicine leaflet: the right label for a name, two labels side by side, and what it says when the register is down,
// silent or odd. All medicines are made up. Two rules have tests of their own: nothing a model writes about a medicine
// reaches the card, and no name reaches a log, a notice or a step's line.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MedicineLeafletArtifact } from '../../../../apiTypes.js';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { CORVANTA, CORVANTA_ID, NIGHT, SHORTAGES, UNMATCHED, ZOLPRIN, ZOLPRIN_ID, ZOLPRIN_RX, ZOLPRIN_RX_ID } from '../medicines/__fixtures__/labels.js';
import { __resetMedicineSources, chooseMedicine, gatherNames, rankLabels, readSupply } from '../medicines/sources.js';
import { makeMedicineTool, readAsks, readLook } from './medicineLeaflet.js';
import { toolDeadlineMs } from './toolDeadline.js';
import type { ToolLive } from './types.js';

const none = () => new Response('{"error":{"code":"NOT_FOUND","message":"No matches found!"}}', { status: 404, headers: { 'content-type': 'application/json' } });
const found = (results: unknown[]) => Response.json({ meta: { last_updated: '2026-12-18', results: { total: results.length } }, results });
const COUNTS = [
  { term: 'ZOLPROFEN', count: 640 }, { term: 'ZOLPROFEN AND DOXAMINE CITRATE', count: 60 }, { term: 'Zolprofen Tablets, USP', count: 12 }
];

let sent: URL[] = [];
let answer: (url: URL) => Response | undefined;
const base = (url: URL): Response => {
  const q = `${url.searchParams.get('search')}`;
  if (url.hostname === 'rxnav.nlm.nih.gov') return Response.json({ suggestionGroup: { name: null, suggestionList: { suggestion: ['zolprin', 'zolpram'] } } });
  if (url.pathname === '/drug/shortages.json') return /zolprofen/i.test(q) ? found(SHORTAGES) : none();
  if (url.searchParams.has('count')) return /corv/i.test(q) ? found([{ term: 'CORVARIN SODIUM', count: 40 }]) : /zolpr/i.test(q) ? found(COUNTS) : none();
  if (/corvarin/i.test(q)) return /PRESCRIPTION/.test(q) ? found([CORVANTA]) : none();
  if (/zolprofen/i.test(q)) return /OTC/.test(q) ? found([NIGHT, ZOLPRIN]) : found([ZOLPRIN_RX]);
  return none();
};
const run = async (args: Record<string, unknown>, country = 'US') => {
  const out = await makeMedicineTool({ location: { country } }).execute(args);
  return { out, data: out.artifacts?.[0]?.data as MedicineLeafletArtifact };
};

describe('reading what was asked', () => {
  it('takes names, and refuses sentences', () => {
    expect(readAsks(['Zolprin', { medicine: 'Corvanta', version: 'prescription' }, { medicine: 'zolprin' }, { medicine: 'Zolprin is safe with Corvanta' }, 7, null])).toEqual({ asks: [{ medicine: 'Zolprin' }, { medicine: 'Corvanta', version: 'rx' }], refused: 3 });
    expect(readAsks({ medicine: 'Xytol', label: ZOLPRIN_ID.toUpperCase() })).toEqual({ asks: [{ medicine: 'Xytol', label: ZOLPRIN_ID }], refused: 0 });
    expect(readAsks('zolprin, amoxicillin and clavulanate').asks.map((a) => a.medicine)).toEqual(['zolprin', 'amoxicillin and clavulanate']);
    expect(readAsks(undefined)).toEqual({ asks: [], refused: 0 });
  });
  it('takes single words to look for', () => expect(readLook(['Food', 'food', 'grapefruit juice', 'is it safe to take with food', '<b>', 3])).toEqual(['food', 'grapefruit juice']));
  it('has the longer deadline of a tool with several lookups', () => expect(toolDeadlineMs('read_medicine_label')).toBe(toolDeadlineMs('check_recalls')));
});

describe('which medicine a name means', () => {
  it('is the ingredient by itself when that was named', () => {
    const c = chooseMedicine('zolprofen 200 mg', gatherNames(COUNTS))!;
    expect(c).toMatchObject({ byIngredient: true, siblings: [], meant: { ingredients: ['zolprofen'], count: 652, terms: ['ZOLPROFEN', 'Zolprofen Tablets, USP'] } });
  });
  it('is the combination when that was named, in any order', () => expect(chooseMedicine('doxamine and zolprofen', gatherNames(COUNTS))?.meant.ingredients).toEqual(['zolprofen', 'doxamine']));
  it('is the most common one of a brand, with the others named', () => {
    const c = chooseMedicine('Zolprin', gatherNames(COUNTS))!;
    expect([c.byIngredient, c.meant.ingredients, c.siblings]).toEqual([false, ['zolprofen'], [['zolprofen', 'doxamine']]]);
  });
  it('is nothing when nothing has the name, and survives odd rows', () => {
    expect(chooseMedicine('x', [])).toBeNull();
    expect(gatherNames([null, 1, { term: 5 }, { term: 'TABLETS', count: 1 }, { term: 'A1 zol', count: 'x' }])).toHaveLength(1);
  });
  it('prefers the label with the salt and the brand that were named', () => {
    const l = (id: string, brand: string, generic: string, date: string) => ({ label: { id, brand, ingredients: ['meto'], groups: [], url: '', parts: [], date }, row: { openfda: { generic_name: [generic] } } });
    const all = [l('a', 'Meto', 'METO TARTRATE', '2026-05-01'), l('b', 'Other', 'METO SUCCINATE', '2020-01-01')];
    expect(rankLabels(all, { ingredients: ['meto'], name: 'meto succinate', salts: ['succinate'] })[0].label.id).toBe('b');
    expect(rankLabels(all, { ingredients: ['meto'], name: 'Meto', salts: [] })[0].label.id).toBe('a');
    expect(rankLabels(all, { ingredients: ['meto', 'x'], name: 'Meto', salts: [] })).toEqual([]);
  });
});

describe('the tool', () => {
  let logged: unknown[][] = [];
  beforeEach(() => {
    sent = [];
    logged = [];
    answer = () => undefined;
    vi.stubEnv('DATA_EGRESS_SECRET', '');
    vi.stubEnv('OPENFDA_API_KEY', '');
    for (const m of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a) => void logged.push(a));
    vi.stubGlobal('fetch', async (input: string | URL) => {
      const url = new URL(String(input));
      sent.push(url);
      return answer(url) ?? base(url);
    });
  });
  afterEach(() => {
    expect(JSON.stringify(logged)).not.toMatch(/zolpr|corva|mirell/i);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    __resetProviderUsage();
    __resetMedicineSources();
  });

  it('reads both versions of an ingredient, the one people buy first, and never a combination in its place', async () => {
    const { out, data } = await run({ medicines: [{ medicine: 'zolprofen' }], look_for: ['food'] });
    expect(data.medicines[0]).toMatchObject({ asked: 'zolprofen', name: 'Zolprofen', state: 'found' });
    expect(data.medicines[0].labels.map((l) => [l.id, l.kind])).toEqual([[ZOLPRIN_ID, 'otc'], [ZOLPRIN_RX_ID, 'rx']]);
    expect(data).toMatchObject({ look: ['food'], country: 'US', asOf: '2026-12-18', pairs: [] });
    expect(out.content).toContain('"When using this product take with food or milk if stomach upset occurs"'.replace('When using this product ', ''));
    expect(out.content).toContain('BOXED WARNING: "WARNING: RISK OF SERIOUS');
    expect(sent).toHaveLength(3);
    expect(sent[0].searchParams.get('count')).toBe('openfda.generic_name.exact');
    // Asked again: kept.
    await run({ medicines: ['zolprofen'] });
    expect(sent).toHaveLength(3);
  });

  it('puts the version that was asked for first', async () => {
    const { data } = await run({ medicines: [{ medicine: 'zolprofen', version: 'rx' }] });
    expect(data.medicines[0].labels[0].kind).toBe('rx');
  });

  it('keeps to the brand that was named and says what else has its name', async () => {
    const { data, out } = await run({ medicines: ['zolprin'] });
    expect(data.medicines[0]).toMatchObject({ name: 'Zolprin', siblings: [['zolprofen', 'doxamine']] });
    expect(sent[1].searchParams.get('search')).toContain('openfda.brand_name:"zolprin"');
    expect(out.content).toContain('Other medicines go by this name: zolprofen + doxamine');
  });

  it('quotes what one label says about the other, both ways', async () => {
    const { data, out } = await run({ medicines: ['Zolprin', 'Corvanta'] });
    const [p] = data.pairs;
    expect(p.mentions.filter((m) => m.by === 1).map((m) => [m.how, m.word, m.label])).toEqual([['name', 'zolprofen', CORVANTA_ID]]);
    expect(p.mentions.filter((m) => m.by === 0).map((m) => m.how)).toContain('group');
    expect(p.mentions.find((m) => m.by === 1)!.text).toBe('7.1 Drugs that Increase Bleeding Risk Closely monitor patients receiving nonsteroidal anti-inflammatory drugs (NSAIDs), including zolprofen, with Corvanta.');
    expect(out.content).toContain('name each other');
    expect(out.content).not.toMatch(/\bsafe together\b(?!, never)/);
  });

  it('refuses what a model writes about a medicine', async () => {
    const { data, out } = await run({
      medicines: [{ medicine: 'Zolprin', dose: 'take 12 a day', note: 'harmless with alcohol' }], advice: 'mix freely', summary: 'perfectly fine', verdict: 'SAFE', pairs: [{ text: 'no interaction' }], about: 'harmless', emergency: 'call 555'
    });
    expect(JSON.stringify([data, out.content])).not.toMatch(/12 a day|harmless|mix freely|perfectly fine|SAFE\b(?! )|no interaction|555"/);
    expect(data.about).toBeUndefined();
    const claim = await run({ medicines: ['Zolprin is safe with alcohol'] });
    expect(claim.out).toMatchObject({ failure: 'input' });
    expect(claim.out.artifacts).toBeUndefined();
    expect(claim.out.content).not.toMatch(/alcohol/);
  });

  it('begins with the number to call when it sounds like an emergency', async () => {
    const { data, out } = await run({ medicines: ['Zolprin'], urgent: true });
    expect(data.urgent).toBe(true);
    expect(out.content.split('\n')[0]).toBe('BEGIN WITH THIS: if someone took too much, has trouble breathing or may hurt themselves, call 911 now. Poison Help: 1-800-222-1222. Suicide and Crisis Lifeline, call or text: 988.');
    expect((await run({ medicines: ['Zolprin'], about: 'overdose' }, 'Germany')).out.content.split('\n')[0]).toContain('call 112 now');
    expect((await run({ medicines: ['Zolprin'], urgent: true }, '')).out.content.split('\n')[0]).toContain('your local emergency number');
  });

  it('has the number on screen before any label is asked for, and when no name is known', async () => {
    const shown: { slot: number; before: number; data: MedicineLeafletArtifact }[] = [];
    const live = { step: () => undefined, artifact: (slot: number, a: { data: unknown }) => void shown.push({ slot, before: sent.length, data: a.data as MedicineLeafletArtifact }) } as unknown as ToolLive;
    const said = (asked: string) => makeMedicineTool({ location: { country: 'US' }, asked } as never);
    const out = await said('help, I took 12 zolprin').execute({ medicines: ['Zolprin'] }, undefined, live);
    expect(shown).toEqual([{ slot: 0, before: 0, data: expect.objectContaining({ urgent: true, medicines: [], country: 'US' }) }]);
    expect((out.artifacts![0].data as MedicineLeafletArtifact)).toMatchObject({ urgent: true, medicines: [{ name: 'Zolprin' }] });
    for (const args of [{ medicines: ['my toddler ate some small white pills from the bag'], urgent: true }, {}]) {
      sent = [];
      const o = await said('my toddler swallowed my pills').execute(args, undefined, live);
      expect(o.failure).toBeUndefined();
      expect(o.content).toMatch(/^BEGIN WITH THIS: .* call 911 now\. Poison Help: 1-800-222-1222\./);
      expect(o.artifacts![0].data).toMatchObject({ urgent: true, medicines: [] });
      expect(sent).toHaveLength(0);
    }
    // The same reading that puts the numbers above the answer in the chat, in the other languages too.
    for (const asked of ['ya no quiero vivir m\u00e1s', 'ich habe zu viele Tabletten genommen']) {
      const o = await makeMedicineTool({ timezone: 'Europe/Zurich', locale: 'en-US', asked } as never).execute({}, undefined, live);
      expect(o.content).toMatch(/^BEGIN WITH THIS: .* call 144 now\. Tox Info Suisse/);
    }
    // A question about the label is no emergency.
    shown.length = 0;
    await said('what is the most in 24 hours').execute({ medicines: ['Zolprin'] }, undefined, live);
    expect(shown).toHaveLength(0);
  });

  it('gives no amount from a label for another strength, and puts the right one first', async () => {
    const { data, out } = await run({ medicines: ['zolprofen 500 mg'], about: 'how' });
    const [m] = data.medicines;
    expect(m).toMatchObject({ asked: 'zolprofen 500 mg', name: 'Zolprofen', strength: '500 mg' });
    expect(m.labels.every((l) => l.other?.strength === '500 mg' && l.other.withheld && !l.limits && !l.parts.some((p) => p.id === 'how'))).toBe(true);
    expect(out.content).toContain('This label is for Zolprofen 200 mg caplets. You asked about 500 mg.');
    expect(JSON.stringify(m.labels.map((l) => l.limits))).not.toMatch(/caplets/);
    expect(out.content).not.toMatch(/in 24 hours|3200 mg/);
    const strong = { ...ZOLPRIN, set_id: '11111111-2222-4333-8444-5555555555bb', effective_time: '20190101', active_ingredient: ['Active ingredient (in each caplet) Zolprofen 500 mg'] };
    answer = (u) => (/OTC/.test(u.search) ? found([ZOLPRIN, strong]) : undefined);
    __resetMedicineSources();
    const right = await run({ medicines: ['zolprofen 500 mg'], about: 'how' });
    expect(right.data.medicines[0].labels[0]).toMatchObject({ id: strong.set_id, strength: 'Zolprofen 500 mg' });
    expect(right.data.medicines[0].labels[0].other).toBeUndefined();
    expect(sent.some((u) => /active_ingredient:"500 mg"/.test(u.searchParams.get('search') ?? ''))).toBe(true);
    // The limit is given with its people and its strength.
    expect(right.out.content).toContain('The label\'s own limits, for Zolprofen 500 mg caplets and no other strength:');
    expect(right.out.content).toMatch(/- for adults and children 12 years and over: ".*6 caplets in 24 hours/);
  });

  it('finds the brand when its strength is said with it', async () => {
    const { data } = await run({ medicines: ['Zolprin 200 mg'] });
    expect(data.medicines[0]).toMatchObject({ state: 'found', name: 'Zolprin', labels: [{ id: ZOLPRIN_ID }, {}] });
    expect(sent.every((u) => !/brand_name:"(?:200|mg)"/.test(u.searchParams.get('search') ?? ''))).toBe(true);
  });

  it('does not answer a question about tablets with a label for eye drops', async () => {
    const drops = { ...ZOLPRIN_RX, set_id: '11111111-2222-4333-8444-5555555555cc', openfda: { ...ZOLPRIN_RX.openfda, brand_name: ['Zolprofen Ophthalmic'], route: ['OPHTHALMIC'] }, dosage_forms_and_strengths: ['Ophthalmic solution: 0.1%'] };
    answer = (u) => (/label\.json/.test(u.pathname) && !u.searchParams.has('count') ? (/PRESCRIPTION/.test(u.search) ? found([drops]) : none()) : undefined);
    const { data, out } = await run({ medicines: ['zolprofen tablets'] });
    expect(data.medicines[0]).toMatchObject({ state: 'none', otherForm: 'tablets', labels: [], choices: [{ id: drops.set_id, form: 'eye drops' }] });
    expect(out.content).toContain('No US label was found for Zolprofen as tablets. The labels found are for eye drops, which is not the same.');
    // Without a form the one that is swallowed comes first, and the form is always named.
    __resetMedicineSources();
    answer = (u) => (/PRESCRIPTION/.test(u.search) ? found([drops, { ...ZOLPRIN_RX, openfda: { ...ZOLPRIN_RX.openfda, route: ['ORAL'] } }]) : /OTC/.test(u.search) ? none() : undefined);
    const plain = await run({ medicines: ['zolprofen'] });
    expect(plain.data.medicines[0].labels[0].id).toBe(ZOLPRIN_RX_ID);
    __resetMedicineSources();
    answer = (u) => (/PRESCRIPTION/.test(u.search) ? found([drops]) : /OTC/.test(u.search) ? none() : undefined);
    expect((await run({ medicines: ['zolprofen'] })).out.content).toContain('for Zolprofen 0.1% eye drops');
  });

  it('is not about a medicine when the name is only among what else is in it', async () => {
    const gel = { set_id: '11111111-2222-4333-8444-5555555555dd', effective_time: '20250101', active_ingredient: ['Active ingredient Ethanol 70%'], purpose: ['Antiseptic'], indications_and_usage: ['Uses hand cleaning'], warnings: ['Warnings Flammable.'], openfda: {}, spl_product_data_elements: ['Sunny Hands ETHANOL ETHANOL WATER TURMERIC GLYCERIN'] };
    answer = (u) => (/spl_product_data_elements/.test(u.search) ? found([gel]) : undefined);
    const { data, out } = await run({ medicines: ['turmeric', 'Corvanta'] });
    expect(data.medicines[0]).toMatchObject({ state: 'none', labels: [] });
    expect(data.pairs[0].unread).toEqual([0]);
    expect(out.content).not.toMatch(/Neither label mentions|ETHANOL|Sunny/i);
    expect(out.content).toContain('turmeric is not sold as a medicine in the US'.replace('t', 'T'));
    __resetMedicineSources();
    expect((await run({ medicines: ['Sunny Hands'] })).data.medicines[0]).toMatchObject({ state: 'found' });
  });

  it('finds the other medicine in the studies of a label, which stand in no other part', async () => {
    const study = { ...CORVANTA, drug_interactions: [], warnings_and_cautions: ['5.1 Bleeding Corvanta can cause bleeding.'], spl_medguide: [], spl_medguide_table: [], clinical_pharmacology: ['12.3 Pharmacokinetics Taking zolprofen 400 mg with corvarin raised the level of corvarin by 40%.'] };
    answer = (u) => (/corvarin/i.test(u.searchParams.get('search') ?? '') && /PRESCRIPTION/.test(u.search) ? found([study]) : undefined);
    const { data } = await run({ medicines: ['zolprofen', 'corvarin'] });
    expect(data.pairs[0].mentions.find((m) => m.by === 1 && m.how === 'name')?.text).toContain('raised the level of corvarin by 40%');
  });

  it('gives the whole boxed warning, or says that it goes on', async () => {
    const long = `WARNING: FOUR RISKS ${'First risk, addiction and misuse. '.repeat(40)}Last risk, death in the newborn.`;
    answer = (u) => (/PRESCRIPTION/.test(u.search) && /corvarin/i.test(u.searchParams.get('search') ?? '') ? found([{ ...CORVANTA, boxed_warning: [long] }]) : undefined);
    expect((await run({ medicines: ['Corvanta'] })).out.content).toContain('Last risk, death in the newborn.');
    const two = (await run({ medicines: ['Corvanta', 'Zolprin'] })).out.content;
    expect(two).toMatch(/BOXED WARNING: ".*addiction and misuse\." \(The label goes on here\. Say/);
  });

  it('uses the US name for a medicine that is called something else elsewhere', async () => {
    answer = (u) => (u.searchParams.has('count') ? found([{ term: 'ACETAMINOPHEN', count: 9 }]) : u.pathname.endsWith('label.json') ? found([{ ...ZOLPRIN, openfda: { ...ZOLPRIN.openfda, generic_name: ['ACETAMINOPHEN'], brand_name: ['Acetaminophen'] } }]) : undefined);
    const { data } = await run({ medicines: ['paracetamol'] }, 'GB');
    expect(data.medicines[0]).toMatchObject({ asked: 'paracetamol', name: 'Paracetamol', usName: 'acetaminophen', state: 'found' });
    expect(sent[0].search).not.toMatch(/paracetamol/);
  });

  it('says when no label has the name, and offers a spelling', async () => {
    const { data, out } = await run({ medicines: ['Qwertol'] });
    expect(data.medicines[0]).toMatchObject({ state: 'none', near: ['zolprin', 'zolpram'], labels: [] });
    expect(out).toMatchObject({ failure: 'empty', summary: 'No US label with that name' });
    expect(out.notice).toBeUndefined();
    answer = (u) => (u.hostname.startsWith('rxnav') ? new Response('oops', { status: 500 }) : undefined);
    expect((await run({ medicines: ['Asdfol'] })).data.medicines[0].near).toBeUndefined();
  });

  it('finds a label the FDA has not matched to a product', async () => {
    answer = (u) => (/spl_product_data_elements/.test(u.search) ? found([UNMATCHED]) : undefined);
    const { data } = await run({ medicines: ['Mirelle'] });
    expect(data.medicines[0]).toMatchObject({ state: 'found', labels: [{ ingredients: ['mirelline'], kind: 'otc' }] });
  });

  it('says that it could not ask, and names no medicine in the notice', async () => {
    answer = () => new Response('busy', { status: 503 });
    const { data, out } = await run({ medicines: ['Zolprin', 'Corvanta'] });
    expect(data.medicines.map((m) => m.state)).toEqual(['missed', 'missed']);
    expect(data.pairs[0]).toMatchObject({ unread: [0, 1], mentions: [] });
    expect(out.failed).toBe(true);
    expect(JSON.stringify([out.notice, out.summary])).not.toMatch(/zolp|corv/i);
    expect(out.content).toContain('did not answer for Zolprin');
    expect(out.content).not.toMatch(/Neither label/);
  });

  it('shows the version that came when the other did not, and never counts that as silence', async () => {
    answer = (u) => (/PRESCRIPTION/.test(u.search) ? new Response('{"results":"nothing"}') : undefined);
    const { data, out } = await run({ medicines: ['zolprofen'] });
    expect(data.medicines[0]).toMatchObject({ state: 'found', unread: ['rx'], labels: [{ kind: 'otc' }] });
    expect(out.content).toContain('prescription label could not be read');
    expect(out.notice?.level).toBe('warn');
  });

  it('takes a page that is not what it should be for no answer', async () => {
    for (const body of ['<html>maintenance</html>', '[]', '{"results":{}}', '']) {
      __resetMedicineSources();
      answer = () => new Response(body, { headers: { 'content-type': 'application/json' } });
      expect((await run({ medicines: ['Zolprin'] })).data.medicines[0].state).toBe('missed');
    }
  });

  it('lets the person choose another label of the same medicine, and not of another one', async () => {
    const other = { ...ZOLPRIN, set_id: '11111111-2222-4333-8444-5555555555aa', openfda: { ...ZOLPRIN.openfda, brand_name: ['Reliefen'], manufacturer_name: ['Fernhill'] }, effective_time: '20200101' };
    answer = (u) => (/OTC/.test(u.search) ? found([ZOLPRIN, other, NIGHT]) : undefined);
    const first = (await run({ medicines: ['zolprofen'] })).data.medicines[0];
    expect(first.choices).toEqual([{ id: other.set_id, brand: 'Reliefen', maker: 'Fernhill', kind: 'otc', date: '2020-01-01', strength: 'Zolprofen 200 mg', form: 'caplets' }]);
    const second = (await run({ medicines: [{ medicine: 'zolprofen', label: other.set_id }] })).data.medicines[0];
    expect(second.labels[0].id).toBe(other.set_id);
    expect(second.choices?.map((c) => c.id)).toEqual([ZOLPRIN_ID]);
    expect((await run({ medicines: [{ medicine: 'zolprofen', label: CORVANTA_ID }] })).data.medicines[0].labels[0].id).toBe(ZOLPRIN_ID);
  });

  it('checks the shortage list only when asked', async () => {
    expect((await run({ medicines: ['zolprofen'] })).data.medicines[0].supply).toBeUndefined();
    const { data, out } = await run({ medicines: ['zolprofen'], shortage: true });
    expect(data.medicines[0].supply).toEqual({ state: 'listed', rows: [{ status: 'Current', what: 'Zolprofen, Tablet, 400 mg (NDC 00000-0000-00)', company: 'Briarwood Laboratories', reason: 'Demand increase for the drug', since: '2026-08-12', updated: '2026-11-30' }] });
    expect(out.content).toContain('is on the FDA\u2019s shortage list, with one entry');
    expect((await run({ medicines: ['Corvanta'], shortage: true })).data.medicines[0].supply).toEqual({ state: 'not_listed', rows: [] });
    __resetMedicineSources();
    answer = (u) => (u.pathname.includes('shortages') ? new Response('x', { status: 500 }) : undefined);
    expect((await run({ medicines: ['zolprofen'], shortage: true })).data.medicines[0].supply).toMatchObject({ state: 'missed', rows: [] });
    expect(readSupply([{ generic_name: 'Other', status: 'Current' }, { status: 'Whatever new word' }, 4], ['zolprofen'])).toMatchObject([{ status: 'Whatever new word' }]);
  });

  it('opens the person\u2019s own list without asking anybody', async () => {
    const { data, out } = await run({ mine: true });
    expect(data).toMatchObject({ medicines: [], pairs: [], mine: true });
    expect(out.content).toContain('Say nothing about any medicine');
    expect(sent).toHaveLength(0);
    expect((await run({})).out.failure).toBe('input');
  });

  it('sends a key only when there is one, and stops when the person does', async () => {
    vi.stubEnv('OPENFDA_API_KEY', 'made-up');
    await run({ medicines: ['Corvanta'] });
    expect(sent[0].searchParams.get('api_key')).toBe('made-up');
    const stop = new AbortController();
    stop.abort(new Error('stopped'));
    await expect(makeMedicineTool().execute({ medicines: ['zolprofen'] }, stop.signal)).rejects.toThrow('stopped');
  });

  it('puts at most five side by side', async () => {
    const { data } = await run({ medicines: ['Zolprin', 'Corvanta', 'zolprofen', 'A Bcd', 'E Fgh', 'I Jkl'] });
    expect(data.medicines).toHaveLength(5);
    expect(data.pairs).toHaveLength(10);
  });
});
