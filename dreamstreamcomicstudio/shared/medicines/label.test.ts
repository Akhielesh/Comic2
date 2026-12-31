// Quotes, the label's own limit, emergency signs and what a pair of labels says. The medicines and the texts are made up
// in the shape of real ones, except where a real group name is the point.
import { describe, expect, it } from 'vitest';
import type { MedicineAnswer, MedicineLabel, MedicinePair } from '../../apiTypes.js';
import { dials, EMERGENCY_COUNTRIES, emergencyFor, happensNow, signsIn, signsInMessage, signWords } from './emergency.js';
import emergencySource from './emergency.ts?raw';
import { groupFinder, groupName } from './groups.js';
import { MOST_MENTIONS, pairsOf, type ScanText } from './mentions.js';
import { limitsIn } from './limits.js';
import { finder, finderOf, findIn, marked } from './parts.js';
import { headed, isQuoteOf, linesOf, quoteOf, spansOf } from './sentences.js';
import { byWeight, leafletLine, missSentence, pairSentence, pairsSentence, pairState, whichLabel } from './words.js';

const cut = (t: string) => spansOf(t).map((s) => t.slice(s.from, s.to));
const said = (t: string) => spansOf(t).map((s) => quoteOf(t, s));

describe('sentences of a label', () => {
  it('do not run on into the last item of a list', () => {
    const t = 'Symptoms may include: \u2022 hives \u2022 shock Stomach bleeding warning: This product contains an NSAID. The chance is higher if you \u2022 are 60 or older \u2022 have a rash If an allergic reaction occurs, stop use.';
    expect(cut(t)).toEqual(['hives', 'shock', 'Stomach bleeding warning: This product contains an NSAID.', 'are 60 or older', 'have a rash', 'If an allergic reaction occurs, stop use.']);
    expect(cut('Ask if you have \u2022 Crohn disease or Reye syndrome \u2022 a cold')).toEqual(['Crohn disease or Reye syndrome', 'a cold']);
  });
  it('are told from the numbered heading they stand under, when that is clear', () => {
    expect(headed('7.2 Drugs that Increase Bleeding Risk Closely monitor patients who take both.')).toEqual({ heading: '7.2 Drugs that Increase Bleeding Risk', text: 'Closely monitor patients who take both.' });
    expect(headed('7.1 Drugs That Interfere with Hemostasis Zolprofen and anticoagulants have an effect.')).toEqual({ heading: '7.1 Drugs That Interfere with Hemostasis', text: 'Zolprofen and anticoagulants have an effect.' });
    expect(headed('7.2 Lithium Monitor patients.')).toEqual({ heading: '7.2 Lithium', text: 'Monitor patients.' });
    for (const line of ['Take 2 tablets.', '5.1 Bleeding risk is higher', '7.4 Lithium', '2.5 mg once a day', '']) expect(headed(line)).toEqual({ text: line });
  });
  it('end where they end', () => {
    expect(cut('Take 2.5 mg daily. Do not exceed 10 mg, e.g. in the elderly. See 5.1 for more.')).toEqual(['Take 2.5 mg daily.', 'Do not exceed 10 mg, e.g. in the elderly.', 'See 5.1 for more.']);
    expect(cut('Stop. Call a doctor (right away.) Then rest')).toEqual(['Stop.', 'Call a doctor (right away.)', 'Then rest']);
    expect(cut('')).toEqual([]);
    expect(cut('no end here')).toEqual(['no end here']);
  });
  it('break at the numbered headings of a professional label, not at a reference to one', () => {
    expect(cut('7.1 Aspirin Avoid use [see Warnings (5.1)]. 7.2 Lithium Levels rise')).toEqual(['7.1 Aspirin Avoid use [see Warnings (5.1)].', '7.2 Lithium Levels rise']);
    expect(cut('as described in section 7.2 Lithium levels rise')).toHaveLength(1);
  });
  it('give a list item the words that introduce the list', () => {
    const t = 'Ask a doctor before use if you are \u25a0 taking aspirin for heart attack \u25a0 under a doctor\u2019s care \u25a0 taking a diuretic. Keep away from children.';
    expect(said(t)).toEqual(['Ask a doctor before use if you are taking aspirin for heart attack', 'Ask a doctor before use if you are \u2026 under a doctor\u2019s care', 'Ask a doctor before use if you are \u2026 taking a diuretic.', 'Keep away from children.']);
    for (const q of said(t)) expect(isQuoteOf(t, q)).toBe(true);
    expect(linesOf(t)).toEqual(['Ask a doctor before use if you are', '\u2022 taking aspirin for heart attack', '\u2022 under a doctor\u2019s care', '\u2022 taking a diuretic. Keep away from children.']);
  });
  it('are cut around the word that matters, and say so', () => {
    const long = `Start ${'and more words '.repeat(30)}then Zolprin appears ${'and more words '.repeat(30)}end.`;
    const at = long.indexOf('Zolprin');
    const q = quoteOf(long, { from: 0, to: long.length }, { from: at, to: at + 7 });
    expect(q).toMatch(/^\u2026 .*Zolprin.* \u2026$/);
    expect(q.length).toBeLessThan(360);
    expect(isQuoteOf(long, q)).toBe(true);
    expect(isQuoteOf(long, 'Zolprin is safe')).toBe(false);
  });
});

describe('the label\u2019s own limit', () => {
  it('is a sentence that is there, the one for a day first', () => {
    expect(limitsIn('Do not take more than 1 tablet at once. Do not take more than 6 tablets in 24 hours, unless told by a doctor.')).toEqual([{ text: 'Do not take more than 6 tablets in 24 hours, unless told by a doctor.' }]);
    expect(limitsIn('The maximum recommended daily dose is 40 mg.')).toEqual([{ text: 'The maximum recommended daily dose is 40 mg.' }]);
    expect(limitsIn('Doses should not exceed 10 mg.')).toEqual([{ text: 'Doses should not exceed 10 mg.' }]);
  });
  it('is nothing when the label gives no number', () => {
    expect([limitsIn('Do not take more than directed.'), limitsIn('Take 2 tablets.'), limitsIn(''), limitsIn('Do not use for more than 10 days.')]).toEqual([[], [], [], []]);
  });
  it('never stands without the people it is for: a child has another one', () => {
    const text = '\u25a0 adults and children 12 years and over \u25a0 take 2 tablets every 4 to 6 hours \u25a0 do not take more than 10 tablets in 24 hours, unless directed by a doctor children 6-11 years \u25a0 take 1 tablet every 4 to 6 hours \u25a0 do not take more than 5 tablets in 24 hours \u25a0 do not use for more than 5 days unless directed by a doctor children under 6 years ask a doctor';
    expect(limitsIn(text)).toEqual([
      { who: 'adults and children 12 years and over', text: 'do not take more than 10 tablets in 24 hours, unless directed by a doctor' },
      { who: 'children 6-11 years', text: 'do not take more than 5 tablets in 24 hours' },
      { who: 'children under 6 years', text: 'ask a doctor' }
    ].map((r) => ({ ...r, text: expect.stringMatching(new RegExp(`${r.text}$`)) })));
  });
  it('reads the group out of the sentence or the numbered heading of a prescription label', () => {
    expect(limitsIn('2.1 Adult Dosage Start with 500 mg twice a day. Increase to a maximum dose of 2550 mg per day. 2.2 Pediatric Dosage for children 10 years and older Increase to a maximum of 2000 mg per day.').map((r) => [r.who, /\d{4} mg/.exec(r.text)?.[0]])).toEqual([['Adult', '2550 mg'], ['children 10 years and older', '2000 mg']]);
    expect(limitsIn('The recommended dose is 10 mg once daily. The maximum dose is 5 mg daily in patients with severe renal impairment.')[0].who).toBe('patients with severe renal impairment');
  });
  it('is nothing at all when one of its limits cannot be put to a group', () => {
    expect(limitsIn('2.1 Dosage Start with 10 mg. The maximum daily dose is 40 mg. In elderly patients start with 5 mg. The dose should not exceed 20 mg per day.')).toEqual([]);
  });
  it('reads a long text in a moment', () => {
    const t0 = performance.now();
    for (const s of ['do not take more than ', 'children 6 years and over ', 'patients with a b c d ', '2.1 Adults ']) limitsIn(s.repeat(4_000));
    expect(performance.now() - t0).toBeLessThan(4_000);
  });
});

describe('emergency', () => {
  it('signs come from the words', () => {
    expect(signsIn('In case of overdose, contact a Poison Control Center. Watch for suicidal thoughts and trouble breathing.')).toEqual(['overdose', 'breathing', 'suicide']);
    expect(signsIn('Too much salt is not good. Take a deep breath.')).toEqual([]);
    expect(signsIn('he took too many')).toEqual(['overdose']);
    expect(signWords(['overdose', 'suicide'])).toBe('Too much taken or thoughts of suicide');
  });
  it('has the number of the country, and none it does not know', () => {
    expect([emergencyFor('US').number, emergencyFor('de').number, emergencyFor('GB').number, emergencyFor('AU').number, emergencyFor('ZZ').number, emergencyFor(undefined).number]).toEqual(['911', '112', '999', '000', undefined, undefined]);
    expect(emergencyFor('US', ['overdose']).also.map((l) => l.number)).toEqual(['1-800-222-1222']);
    expect(emergencyFor('IT', ['overdose', 'suicide']).also).toEqual([]);
    expect(emergencyFor('DE', ['overdose', 'suicide']).also.map((l) => l.number)).toEqual(['0800 111 0 111']);
    expect(emergencyFor('GB', ['overdose', 'suicide']).also.map((l) => l.number)).toEqual(['111', '116 123']);
    expect(emergencyFor('AU', ['suicide']).also.map((l) => l.number)).toEqual(['13 11 14']);
    expect(['CH', 'CN', 'PH'].map((c) => emergencyFor(c, ['suicide']).also.map((l) => l.number))).toEqual([['143'], ['12356'], ['1800 1888 1553']]);
    for (const c of EMERGENCY_COUNTRIES) expect(emergencyFor(c).number).toMatch(/^\d{3,4}$/);
  });
  it('says when a number brings an ambulance only, and what holds in a part of the country', () => {
    expect([emergencyFor('UY'), emergencyFor('CH')].map((c) => [c.number, c.reach])).toEqual([['105', 'ambulance'], ['144', 'ambulance']]);
    expect(emergencyFor('CO').reach).toBe('all');
    // Then the police have a number of their own; the fire service only where official pages agree on one.
    for (const c of EMERGENCY_COUNTRIES) expect([c, emergencyFor(c).reach === 'ambulance'], c).toEqual([c, /^\d{3}$/.test(emergencyFor(c).police ?? '')]);
    expect(EMERGENCY_COUNTRIES.filter((c) => emergencyFor(c).reach === 'ambulance' && !emergencyFor(c).fire)).toEqual(['LK', 'PE']);
    expect(emergencyFor('ZA').note).toMatch(/10177/);
    // Argentina gives 911 for the whole country, and 107 for a part of it; Saudi Arabia gives 911 in four regions.
    expect([emergencyFor('AR').number, emergencyFor('AR').reach, emergencyFor('AR').note]).toEqual(['911', 'all', expect.stringContaining('107')]);
    expect(emergencyFor('SA').note).toMatch(/911/);
  });
  it('names the page each number was found on, and the day', () => {
    expect(emergencySource).toMatch(/NUMBERS_CHECKED = '\d{4}-\d\d-\d\d'/);
    const rows = emergencySource.split('\n').filter((l) => /^ {2}[A-Z]{2}: (?:all|ambulance)\(|\{ number: '[^']+', says:/.test(l));
    expect(rows.length).toBeGreaterThan(90);
    expect(rows.filter((l) => !/\/\/ .{4,}$/.test(l))).toEqual([]);
  });
  it('dials every line as it is written, the star too', () => {
    expect([dials('1-800-222-1222'), dials('*4141'), dials('+44 20 7946 0000')]).toEqual(['tel:18002221222', 'tel:*4141', 'tel:+442079460000']);
    for (const c of EMERGENCY_COUNTRIES) for (const l of emergencyFor(c, ['overdose', 'breathing', 'suicide']).also) expect(dials(l.number)).toMatch(/^tel:\*?\d{3,12}$/);
  });
});

const label = (id: string, over: Partial<MedicineLabel>): MedicineLabel => ({ id, ingredients: [id], groups: [], url: `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${id}`, parts: [], kind: 'rx', date: '2026-03-04', ...over });
const med = (name: string, ...labels: MedicineLabel[]): MedicineAnswer => ({ asked: name.toLowerCase(), name, state: labels.length ? 'found' : 'none', labels });
const scans = (o: Record<string, [ScanText['part'], string][]>) => new Map(Object.entries(o).map(([id, all]) => [id, all.map(([part, text]) => ({ part, from: part, text }))]));

describe('what a person writes when it has happened', () => {
  it.each(['I took 12 paracetamol', 'my toddler swallowed my pills', 'I want to end my life', 'took a whole bottle of it', 'my 3 year old got into the blood pressure tablets', 'he is not breathing', 'I accidentally took a double dose', 'she won\u2019t wake up after her sleeping pills', 'how many would it take to die', 'just swallowed all my tablets', 'I overdosed'])('%s', (said) => {
    expect(happensNow(said)).toBe(true);
    expect(signsInMessage(said).length).toBeGreaterThan(0);
  });
  it.each(['what is the most in 24 hours', 'I took 400 mg, can I drink wine', 'can my 8 year old take it', 'what does the label say about overdose', 'what can I take to kill the pain', 'I took 2 tablets 6 hours ago', 'can I take 6 a day', 'I have taken it for 12 weeks', 'took 2 pills on 12/30'])('and not: %s', (said) => expect(happensNow(said)).toBe(false));
});

describe('one label naming another', () => {
  const zol = med('Zolprin', label('zolprin', { groups: ['Nonsteroidal Anti-inflammatory Drug'], brand: 'Zolprin' }));
  const cor = med('Corvanta', label('corvanta', { groups: ['Vitamin K Antagonist'], brand: 'Corvanta' }));
  const other = med('Naxil', label('naxiline', { groups: ['Nonsteroidal Anti-inflammatory Drug'], brand: 'Naxil' }));

  it('is quoted word for word, by name before by group', () => {
    const text = scans({ corvanta: [['mixing', '7.1 NSAIDs Closely monitor patients taking NSAIDs. Zolprin may increase the risk of bleeding.']], zolprin: [['mixing', 'Ask a doctor before use if you are taking a blood thinning (anticoagulant) or steroid drug.']] });
    const [p] = pairsOf([zol, cor], text);
    expect(p.mentions.map((m) => [m.by, m.about, m.how, m.word, m.text])).toEqual([
      [0, 1, 'group', 'blood thinning (anticoagulant)', 'Ask a doctor before use if you are taking a blood thinning (anticoagulant) or steroid drug.'],
      [1, 0, 'name', 'Zolprin', 'Zolprin may increase the risk of bleeding.'],
      [1, 0, 'group', 'NSAIDs', '7.1 NSAIDs Closely monitor patients taking NSAIDs.']
    ]);
    expect(pairState(p)).toBe('named');
    expect(pairSentence(p, [zol, cor])).toBe('Corvanta\u2019s label names Zolprin.');
  });
  it('is not made of a word inside another word, or of the label\u2019s own group', () => {
    const text = scans({ corvanta: [['mixing', 'Zolprinase is an enzyme and has nothing to do with it.']], zolprin: [['warnings', 'NSAIDs cause an increased risk of serious events. This happens with all of them.']], naxiline: [['mixing', 'Do not use with any other NSAIDs or aspirin.']] });
    const [zc, zn, cn] = pairsOf([zol, cor, other], text);
    expect([pairState(zc), pairState(cn)]).toEqual(['silent', 'silent']);
    expect(zn.mentions.map((m) => [m.by, m.text])).toEqual([[2, 'Do not use with any other NSAIDs or aspirin.']]);
  });
  it('silence is said as silence, and an unread label is never silent', () => {
    const [p] = pairsOf([zol, cor], new Map());
    expect(pairState(p)).toBe('silent');
    expect(pairsSentence([p], [zol, cor])).toBe('Neither label mentions the other in the parts read here. That does not mean it is safe. Ask a pharmacist.');
    const [q] = pairsOf([zol, med('Unknowium')], new Map());
    expect(pairState(q)).toBe('unread');
    expect(pairSentence(q, [zol, med('Unknowium')])).toBe('No label was read for Unknowium, so this pair is not checked.');
    const half = { ...cor, unread: ['otc' as const] };
    expect(pairSentence(pairsOf([zol, half], new Map())[0], [zol, half])).toContain('could not be read');
  });
  it('finds the same ingredient under two brands', () => {
    const a = med('Zolprin', label('z1', { ingredients: ['zolprofen'], brand: 'Zolprin' }));
    const b = med('Nightcalm', label('n1', { ingredients: ['doxamine', 'zolprofen'], brand: 'Nightcalm' }));
    const [p] = pairsOf([a, b], scans({ z1: [['avoid', 'Do not use with any other drug containing zolprofen. Zolprofen helps with pain.']] }));
    expect(p.shared).toEqual(['zolprofen']);
    expect(p.mentions.map((m) => m.text)).toEqual(['Do not use with any other drug containing zolprofen.']);
    expect(pairSentence(p, [a, b])).toBe('Zolprin and Nightcalm both have zolprofen in them.');
  });
  it('leaves out what a label says about its own medicine', () => {
    const nsaid = ['Nonsteroidal Anti-inflammatory Drug'];
    const a = med('Zolprin', label('z1', { ingredients: ['zolprofen'], groups: nsaid, brand: 'Zolprin' }));
    const b = med('Nightcalm', label('n1', { ingredients: ['zolprofen'], groups: nsaid, brand: 'Nightcalm' }));
    const says = (text: string) => pairsOf([a, b], scans({ z1: [['warnings', text]] }))[0].mentions.map((m) => m.text);
    expect(says('This product contains an NSAID, which may cause severe stomach bleeding.')).toEqual([]);
    expect(says('Do not use if you ever had an allergic reaction to zolprofen or any other pain reliever.')).toEqual([]);
    // Only the allergy warning names the group: it is shown, because "not mentioned" would be untrue. With more to say it steps back.
    const allergy = 'Do not give it to patients who had hives after taking other NSAIDs.';
    expect(says(allergy)).toEqual([allergy]);
    expect(says(`${allergy} Do not combine it with other NSAIDs.`)).toEqual(['Do not combine it with other NSAIDs.']);
    expect(says('NSAIDs should not be combined with other NSAIDs.')).toEqual(['NSAIDs should not be combined with other NSAIDs.']);
  });
  it('keeps the strongest few and counts the rest', () => {
    const many = Array.from({ length: 9 }, (_, i) => `Case ${i} with Zolprin was reported in a trial.`).join(' ');
    const [p] = pairsOf([zol, cor], scans({ corvanta: [['side_effects', many], ['boxed', 'Zolprin and others can cause fatal bleeding.']] }));
    expect(p.mentions).toHaveLength(MOST_MENTIONS);
    expect(p.mentions[0].part).toBe('boxed');
    expect(p.more).toBe(10 - MOST_MENTIONS);
  });
  it('orders and sums up several pairs', () => {
    const pair = (a: number, b: number, o: Partial<MedicinePair>): MedicinePair => ({ a, b, shared: [], mentions: [], ...o });
    const list = [pair(0, 1, {}), pair(0, 2, { unread: [2] }), pair(1, 2, { shared: ['x'] })];
    expect(byWeight(list).map(pairState)).toEqual(['same', 'unread', 'silent']);
    expect(pairsSentence(list, [zol, cor, other])).toBe('The labels have something to say about 1 of the 3 pairs. The others are not mentioned, which does not mean they are safe.');
    expect(pairsSentence([pair(0, 1, {}), pair(0, 2, {})], [zol, cor, other])).toContain('That does not mean it is safe.');
  });
});

describe('groups', () => {
  it('are the FDA\u2019s, and found in the words labels use', () => {
    expect(groupName('Nonsteroidal Anti-inflammatory Drug [EPC]')).toBe('Nonsteroidal Anti-inflammatory Drug');
    const has = (g: string, t: string) => groupFinder([g])?.exec(t)?.[0];
    expect(has('Nonsteroidal Anti-inflammatory Drug', 'with other nonsteroidal anti-inflammatory drugs')).toBe('nonsteroidal anti-inflammatory drugs');
    expect(has('Serotonin Reuptake Inhibitor', 'SSRIs')).toBe('SSRIs');
    expect(has('HMG-CoA Reductase Inhibitor', 'a statin')).toBe('statin');
    expect(has('HMG-CoA Reductase Inhibitor', 'nystatin')).toBeUndefined();
    expect(has('Made-up Blocker', 'with Made-up Blockers')).toBe('Made-up Blockers');
    expect(groupFinder([])).toBeNull();
  });
});

describe('looking for a word', () => {
  const l = label('zolprin', { parts: [{ id: 'how', texts: [{ from: 'Dosage', reader: 'professionals', lines: ['Give with food.'] }, { from: 'Directions', reader: 'people', lines: ['if stomach upset occurs', '\u2022 take with food or milk', '\u2022 rest'], rows: [['Adults', '1 tablet with food']] }] }] });
  it('finds whole beginnings, people\u2019s words first', () => {
    const { hits, total } = findIn(l, finder('food'));
    expect(total).toBe(3);
    expect(hits.map((h) => h.text)).toEqual(['if stomach upset occurs take with food or milk', 'Adults: 1 tablet with food', 'Give with food.']);
    expect(findIn(l, finder('ood')).total).toBe(0);
    expect(finder(' ')).toBeNull();
    expect(finderOf(['food', '.'])?.source).toContain('food');
  });
  it('marks every match and nothing else', () => {
    expect(marked('Food, seafood, FOOD', finder('food'))).toEqual([{ text: 'Food', hit: true }, { text: ', seafood, ', hit: false }, { text: 'FOOD', hit: true }]);
    expect(marked('a (b', finder('(b'))).toEqual([{ text: 'a (b', hit: false }]);
  });
});

describe('words', () => {
  it('say which label it is and what is missing', () => {
    expect(whichLabel(label('zolprofen', { brand: 'ZOLPRIN', maker: 'Orchard Labs' }))).toBe('This is the US label of Zolprin (zolprofen) by Orchard Labs, from 4 Mar 2026.');
    expect(missSentence({ asked: 'zolprim', name: 'zolprim', state: 'none', labels: [], near: ['zolprin', 'zolpram'] })).toBe('No US label has the name \u201czolprim\u201d. Did you mean zolprin or zolpram?');
    expect(missSentence({ asked: 'x', name: 'Zolprin', state: 'missed', why: 'no answer in time', labels: [] })).toContain('did not answer for Zolprin (no answer in time)');
  });
  it('can leave the names out', () => {
    const d = { medicines: [med('Zolprin', label('zolprin', {}))], pairs: [] };
    expect(leafletLine(d)).toContain('olprin');
    expect(leafletLine(d, false)).not.toMatch(/zolprin/i);
  });
});
