// Made-up medicines for the gallery: no real name, maker or label. Every link goes to the front page of DailyMed, because
// a made-up label has none. Looking things up works on the samples, and the list stays in this page.
import React, { useMemo, useRef, useState } from 'react';
import type { MedicineAnswer, MedicineLabel, MedicineLeafletArtifact, MedicinePart, MedicineText } from '../../../apiTypes';
import { addDays, dayOf } from '../../../shared/board/data/dates';
import type { Dataset, DatasetKind, MedicinesData } from '../../../shared/board/data/types';
import { pairsOf, type ScanText } from '../../../shared/medicines/mentions';
import { limitsIn } from '../../../shared/medicines/limits';
import { PART_IDS } from '../../../shared/medicines/parts';
import type { Crisis } from '../../../shared/medicines/crisis';
import { HelpCard } from '../HelpNow';
import { MedicineLeafletCard } from '../artifacts/MedicineLeafletCard';
import { LiveDataContext, type LiveDataApi } from '../artifacts/kit';
import { DatasetPreviewContext, type DatasetPreview } from '../board/data/parts';

const now = new Date();
const checkedAt = new Date(now.getTime() - 3 * 60_000).toISOString();
const ago = (days: number): string => addDays(dayOf(now), -days);
const url = 'https://dailymed.nlm.nih.gov/dailymed/';

const people = (from: string, lines: string[], more: Partial<MedicineText> = {}): MedicineText => ({ from, reader: 'people', lines, ...more });
const doctors = (from: string, lines: string[], more: Partial<MedicineText> = {}): MedicineText => ({ from, reader: 'professionals', lines, ...more });
type Parts = Partial<Record<MedicinePart['id'], MedicineText[]>>;
const label = (l: Omit<MedicineLabel, 'url' | 'parts' | 'limits'>, parts: Parts): MedicineLabel => {
  const how = parts.how?.[0];
  const rows = how ? limitsIn(how.lines.map((x) => x.replace(/^\u2022 /, '\u25a0 ')).join(' ')) : [];
  return { ...l, url, parts: PART_IDS.flatMap((id) => (parts[id] ? [{ id, texts: parts[id]! }] : [])), ...(how && rows.length ? { limits: { from: how.from, rows } } : {}) };
};

const NSAID = 'Nonsteroidal Anti-inflammatory Drug';
const zolprin = label(
  { id: 'sample-zolprin', version: '7', kind: 'otc', brand: 'Zolprin', ingredients: ['zolprofen'], strength: 'Zolprofen 200 mg', form: 'caplets', maker: 'Orchard Consumer Health', groups: [NSAID], date: ago(212) },
  {
    avoid: [people('Do not use', ['\u2022 if you have ever had an allergic reaction to zolprofen or any other pain reliever/fever reducer', '\u2022 right before or after heart surgery'])],
    warnings: [
      people('Warnings', ['Allergy alert: Zolprofen may cause a severe allergic reaction, especially in people allergic to aspirin. Symptoms may include:', '\u2022 hives', '\u2022 facial swelling', '\u2022 asthma (wheezing)', '\u2022 shock', 'Stomach bleeding warning: This product contains an NSAID, which may cause severe stomach bleeding. The chance is higher if you:', '\u2022 are age 60 or older', '\u2022 have had stomach ulcers or bleeding problems', '\u2022 have 3 or more alcoholic drinks every day while using this product']),
      people('Ask a doctor before use if', ['\u2022 you have high blood pressure, heart disease, liver cirrhosis or kidney disease', '\u2022 you are taking a diuretic'])
    ],
    mixing: [people('Ask a doctor or pharmacist before use if you are', ['\u2022 under a doctor\u2019s care for any serious condition', '\u2022 taking corvarin or any other blood thinning (anticoagulant) drug', '\u2022 taking any other drug that contains an NSAID, prescription or nonprescription'])],
    side_effects: [people('Stop use and ask a doctor if', ['\u2022 you feel faint, vomit blood, or have bloody or black stools', '\u2022 pain gets worse or lasts more than 10 days', '\u2022 fever gets worse or lasts more than 3 days', '\u2022 any new symptoms appear'])],
    pregnancy: [people('If pregnant or breast-feeding', ['Ask a health professional before use. It is especially important not to use zolprofen at 20 weeks or later in pregnancy unless directed to do so by a doctor.'])],
    overdose: [people('Keep out of reach of children', ['In case of overdose, get medical help or contact a Poison Control Center right away.'])],
    uses: [people('Uses', ['\u2022 temporarily relieves minor aches and pains due to headache, toothache, backache and the common cold', '\u2022 temporarily reduces fever'])],
    how: [people('Directions', ['\u2022 do not take more than directed', '\u2022 adults and children 12 years and over: take 1 caplet every 4 to 6 hours while symptoms persist', '\u2022 do not exceed 6 caplets in 24 hours, unless directed by a doctor', '\u2022 take with food or milk if stomach upset occurs', '\u2022 children 6 to 11 years: take 1 caplet every 8 hours', '\u2022 do not exceed 3 caplets in 24 hours', '\u2022 children under 6 years: ask a doctor'], { rows: [['Adults and children 12 years and over', '1 caplet every 4 to 6 hours'], ['Children 6 to 11 years', '1 caplet every 8 hours'], ['Children under 6 years', 'Ask a doctor']] })],
    storing: [people('Other information', ['\u2022 store between 20-25\u00b0C (68-77\u00b0F)', '\u2022 do not use if the seal under the cap is broken'])],
    contents: [people('Active ingredient', ['Zolprofen 200 mg in each caplet']), people('Inactive ingredients', ['corn starch, silicon dioxide, stearic acid, titanium dioxide'])]
  }
);
const zolprinRx = label(
  { id: 'sample-zolprin-rx', version: '12', kind: 'rx', brand: 'Zolprofen', ingredients: ['zolprofen'], strength: 'Zolprofen 600 mg', form: 'tablets', maker: 'Briarwood Laboratories', groups: [NSAID], date: ago(96) },
  {
    boxed: [doctors('Boxed warning', ['Nonsteroidal anti-inflammatory drugs (NSAIDs) cause an increased risk of serious cardiovascular thrombotic events, including heart attack and stroke, which can be fatal. This risk may occur early in treatment and may increase with duration of use.', 'NSAIDs cause an increased risk of serious gastrointestinal adverse events including bleeding, ulceration, and perforation of the stomach or intestines, which can be fatal.'])],
    avoid: [people('Medication Guide: Who should not take zolprofen?', ['Do not take zolprofen:', '\u2022 if you have had an asthma attack, hives, or other allergic reaction with aspirin or any other NSAID', '\u2022 right before or after heart bypass surgery']), doctors('Contraindications', ['Zolprofen is contraindicated in patients with known hypersensitivity to zolprofen, and in the setting of coronary artery bypass graft (CABG) surgery.'])],
    mixing: [people('Medication Guide: What should I tell my doctor?', ['Tell your healthcare provider about all of the medicines you take. NSAIDs and some other medicines can interact with each other and cause serious side effects. Do not start taking any new medicine without talking to your healthcare provider first.']), doctors('Drug interactions', ['7.1 Drugs That Interfere with Hemostasis Zolprofen and anticoagulants such as corvarin have a synergistic effect on bleeding.', '7.2 Lithium Zolprofen has produced elevations in plasma lithium levels.'], { cut: true })],
    side_effects: [people('Medication Guide: What are the possible side effects?', ['Zolprofen can cause serious side effects, including trouble breathing, kidney problems including kidney failure, and bleeding in the stomach.'])],
    overdose: [doctors('Overdosage', ['Symptoms following acute overdosage have included lethargy, drowsiness, nausea and vomiting. Respiratory depression has occurred, but was rare.'])],
    uses: [doctors('Indications and usage', ['Zolprofen tablets are indicated for relief of the signs and symptoms of rheumatoid arthritis and osteoarthritis.'])],
    how: [doctors('Dosage and administration', ['Use the lowest effective dosage for the shortest duration. Do not exceed 3200 mg total daily dose.'], { cut: true })]
  }
);
const corvanta = label(
  { id: 'sample-corvanta', version: '3', kind: 'rx', brand: 'Corvanta', ingredients: ['corvarin'], strength: 'Corvarin sodium 5 mg', form: 'tablets', maker: 'Fernhill Pharma', groups: ['Vitamin K Antagonist'], date: ago(349) },
  {
    boxed: [doctors('Boxed warning', ['Corvanta can cause major or fatal bleeding. Perform regular monitoring of INR in all treated patients. Drugs, dietary changes, and other factors affect INR levels. Tell patients about prevention measures to lower the risk of bleeding and to report signs of bleeding.'])],
    avoid: [people('Medication Guide: Who should not take Corvanta?', ['Do not take Corvanta if:', '\u2022 your risk of having bleeding problems is higher than the possible benefit of treatment', '\u2022 you are pregnant, unless you have a mechanical heart valve'])],
    mixing: [doctors('Drug interactions', ['7.2 Drugs that Increase Bleeding Risk Closely monitor patients receiving nonsteroidal anti-inflammatory drugs (NSAIDs), including zolprofen, together with Corvanta.', '7.3 Antibiotics There have been reports of changes in INR in patients taking antibiotics and corvarin.']), people('Medication Guide: What should I avoid?', ['Do not change what you eat. Some foods and drinks can interact with Corvanta, among them leafy green vegetables and alcohol.'])],
    pregnancy: [doctors('Pregnancy', ['Corvanta is contraindicated in women who are pregnant except in pregnant women with mechanical heart valves.'])],
    overdose: [doctors('Overdosage', ['Bleeding may be the first sign of an overdose: blood in the stool or urine, bruising, or bleeding from small cuts.'])],
    uses: [doctors('Indications and usage', ['Corvanta is indicated for the prevention and treatment of venous thrombosis.'])],
    how: [people('Medication Guide: How should I take Corvanta?', ['Take Corvanta exactly as prescribed. Your healthcare provider may change your dose from time to time.'])]
  }
);
const night = label(
  { id: 'sample-night', version: '2', kind: 'otc', brand: 'Zolprin PM', ingredients: ['zolprofen', 'doxamine'], strength: 'Zolprofen 200 mg, Doxamine citrate 38 mg', form: 'caplets', maker: 'Orchard Consumer Health', groups: [NSAID], date: ago(150) },
  {
    avoid: [people('Do not use', ['\u2022 with any other product containing doxamine, even one used on the skin', '\u2022 in children under 12 years of age'])],
    warnings: [people('When using this product', ['\u2022 drowsiness will occur', '\u2022 avoid alcoholic drinks', '\u2022 do not drive a motor vehicle or operate machinery'])],
    mixing: [people('Ask a doctor or pharmacist before use if you are', ['\u2022 taking sedatives or tranquilizers, or any other sleep-aid', '\u2022 taking any other drug that contains zolprofen'])],
    uses: [people('Uses', ['For relief of occasional sleeplessness when associated with minor aches and pains'])],
    how: [people('Directions', ['\u2022 adults and children 12 years and over: take 2 caplets at bedtime', '\u2022 do not take more than 2 caplets in 24 hours'])]
  }
);
const mirelle = label(
  { id: 'sample-mirelle', version: '1', kind: 'otc', brand: 'Mirelle', ingredients: ['mirelline'], strength: 'Mirelline 10 mg', form: 'tablets', maker: 'Tidewell Health', groups: ['Histamine-1 Receptor Antagonist'], date: ago(520) },
  {
    avoid: [people('Do not use', ['if you have ever had an allergic reaction to this product or any of its ingredients'])],
    side_effects: [people('Stop use and ask a doctor if', ['an allergic reaction to this product occurs. Seek medical help right away.'])],
    pregnancy: [people('If pregnant or breast-feeding', ['ask a health professional before use.'])],
    overdose: [people('Keep out of reach of children', ['In case of overdose, get medical help or contact a Poison Control Center right away.'])],
    uses: [people('Uses', ['temporarily relieves runny nose, sneezing, and itchy, watery eyes due to hay fever'])],
    how: [people('Directions', ['adults and children 6 years and over: 1 tablet daily; not more than 1 tablet in 24 hours'])]
  }
);

const LIBRARY: Record<string, Omit<MedicineAnswer, 'asked'>> = {
  zolprin: { name: 'Zolprin', state: 'found', labels: [zolprin, zolprinRx], siblings: [['zolprofen', 'doxamine']] },
  corvanta: { name: 'Corvanta', state: 'found', labels: [corvanta] },
  'zolprin pm': { name: 'Zolprin PM', state: 'found', labels: [night] },
  mirelle: { name: 'Mirelle', state: 'found', labels: [mirelle] },
  'osterly forte': { name: 'Osterly Forte', state: 'missed', why: 'no answer in time', labels: [] }
};
const answerFor = (asked: string): MedicineAnswer => ({ asked, ...(LIBRARY[asked.toLowerCase()] ?? { name: asked, state: 'none', labels: [], near: ['zolprin', 'mirelle'] }) });
const compose = (names: readonly string[], more: Partial<MedicineLeafletArtifact> = {}): MedicineLeafletArtifact => {
  const medicines = names.map(answerFor);
  const scans = new Map<string, ScanText[]>(medicines.flatMap((m) => m.labels.map((l) => [l.id, l.parts.flatMap((p) => p.texts.map((t) => ({ part: p.id, from: t.from, text: t.lines.join(' ') })))] as const)));
  return { medicines, pairs: medicines.length > 1 ? pairsOf(medicines, scans) : [], country: 'US', asOf: ago(6), checkedAt, ...more };
};

/** Asked about 400 mg, and the only label found is for 200 mg: its amounts are left out. */
const notTheOne = compose(['Zolprin'], { about: 'how' });
notTheOne.medicines[0] = {
  asked: 'Zolprin 400 mg', name: 'Zolprin', strength: '400 mg', state: 'found',
  labels: [{ ...zolprin, limits: undefined, parts: zolprin.parts.filter((p) => p.id !== 'how'), other: { strength: '400 mg', withheld: true } }]
};
/** Asked about tablets, and there are only labels for the eye drops. */
const otherForm = compose(['Zolprin']);
otherForm.medicines[0] = {
  asked: 'mirelline nasal spray', name: 'Mirelline', state: 'none', labels: [], otherForm: 'nasal spray',
  choices: [{ id: 'sample-mirelle', brand: 'Mirelle', maker: 'Tidewell Health', kind: 'otc', date: ago(520), form: 'tablets' }]
};

const kept: MedicinesData = {
  medicines: [
    { id: 'm1', name: 'Corvanta', ingredients: ['corvarin'], kind: 'rx', note: 'evenings', added: ago(200) },
    { id: 'm2', name: 'Zolprin', ingredients: ['zolprofen'], kind: 'otc', added: ago(40) },
    { id: 'm3', name: 'Zolprin PM', ingredients: ['zolprofen', 'doxamine'], kind: 'otc', note: 'only when I cannot sleep', added: ago(12) },
    { id: 'm4', name: 'Mirelle', ingredients: ['mirelline'], kind: 'otc', note: 'spring and summer', added: ago(8) }
  ]
};

/** The card with a sample list, and samples in place of a look-up. */
export const MedicineSample: React.FC<{ data: MedicineLeafletArtifact; empty?: boolean }> = ({ data: start, empty }) => {
  const [data, setData] = useState(start);
  const [rows, setRows] = useState<unknown>(() => (empty ? null : kept));
  const latest = useRef(rows);
  latest.current = rows;
  const live = useMemo<LiveDataApi>(
    () => ({
      canRefresh: true,
      refreshing: false,
      refresh: async (patch) => {
        const asked = (patch?.medicines as { medicine: string }[] | undefined)?.map((m) => m.medicine) ?? start.medicines.map((m) => m.asked);
        const next = compose(asked, { about: start.about, look: start.look, country: start.country });
        if (patch?.shortage) next.medicines = next.medicines.map((m) => (m.labels.length ? { ...m, supply: { state: 'not_listed', rows: [] } } : m));
        setData(next);
      }
    }),
    [start]
  );
  const preview = useMemo<DatasetPreview>(
    () => ({
      read: (kind: DatasetKind) => (kind === 'medicines' && latest.current ? ({ id: 'sample', kind, title: 'My medicines', rev: 1, updatedAt: checkedAt, data: latest.current } as Dataset) : null),
      write: (_kind, next) => { latest.current = next; setRows(next); }
    }),
    // A new object for new rows, so every reader of the context sees them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows]
  );
  return <DatasetPreviewContext.Provider value={preview}><LiveDataContext.Provider value={live}><MedicineLeafletCard data={data} /></LiveDataContext.Provider></DatasetPreviewContext.Provider>;
};

const short = compose(['Zolprin']);
short.medicines[0] = {
  ...short.medicines[0],
  supply: { state: 'listed', rows: [{ status: 'Current', what: 'Zolprofen tablet, 600 mg', company: 'Briarwood Laboratories', reason: 'Demand increase for the drug', since: ago(140), updated: ago(9) }] }
};

export const MEDICINE_SAMPLES = {
  one: compose(['Zolprin'], { look: ['food'] }),
  plain: compose(['Corvanta']),
  pair: compose(['Zolprin', 'Corvanta']),
  several: compose(['Corvanta', 'Zolprin', 'Zolprin PM', 'Mirelle']),
  silent: compose(['Mirelle', 'Corvanta']),
  half: compose(['Zolprin', 'Osterly Forte']),
  none: compose(['Zolpriin']),
  missed: compose(['Osterly Forte']),
  strength: notTheOne,
  form: otherForm,
  urgent: compose(['Zolprin'], { about: 'overdose', urgent: true }),
  help: compose([], { urgent: true }),
  short,
  mine: compose([], { mine: true })
} satisfies Record<string, MedicineLeafletArtifact>;

/** The numbers to call under a message, with a country that is chosen for this sample only. */
const HelpSample: React.FC<{ signs: Crisis[]; from: string }> = ({ signs, from }) => {
  const [country, setCountry] = useState(from);
  return <HelpCard signs={signs} country={country} onCountry={setCountry} />;
};

export const MEDICINE_DEMOS: { title: string; type?: string; category: 'Travel & life'; state?: true; node: React.ReactNode }[] = [
  { title: 'Medicine leaflet (the label\u2019s own words · turn to a part · find a word in it)', type: 'medicine_leaflet', category: 'Travel & life', node: <MedicineSample data={MEDICINE_SAMPLES.one} empty /> },
  { title: 'Medicine leaflet · two medicines, and where one label names the other', type: 'medicine_leaflet', category: 'Travel & life', state: true, node: <MedicineSample data={MEDICINE_SAMPLES.pair} empty /> },
  { title: 'Medicine leaflet · four medicines, pair by pair', type: 'medicine_leaflet', category: 'Travel & life', state: true, node: <MedicineSample data={MEDICINE_SAMPLES.several} empty /> },
  { title: 'Medicine leaflet · neither label mentions the other', type: 'medicine_leaflet', category: 'Travel & life', state: true, node: <MedicineSample data={MEDICINE_SAMPLES.silent} empty /> },
  { title: 'Medicine leaflet · one label could not be read', type: 'medicine_leaflet', category: 'Travel & life', state: true, node: <MedicineSample data={MEDICINE_SAMPLES.half} empty /> },
  { title: 'Medicine leaflet · no US label with that name', type: 'medicine_leaflet', category: 'Travel & life', state: true, node: <MedicineSample data={MEDICINE_SAMPLES.none} empty /> },
  { title: 'Medicine leaflet · too much was taken', type: 'medicine_leaflet', category: 'Travel & life', state: true, node: <MedicineSample data={MEDICINE_SAMPLES.urgent} empty /> },
  { title: 'Medicine leaflet · only the number to call, before any label', type: 'medicine_leaflet', category: 'Travel & life', state: true, node: <MedicineSample data={MEDICINE_SAMPLES.help} empty /> },
  { title: 'Medicine leaflet · a label for another strength', type: 'medicine_leaflet', category: 'Travel & life', state: true, node: <MedicineSample data={MEDICINE_SAMPLES.strength} empty /> },
  { title: 'Medicine leaflet · only another form has a label', type: 'medicine_leaflet', category: 'Travel & life', state: true, node: <MedicineSample data={MEDICINE_SAMPLES.form} empty /> },
  { title: 'My medicines (a list on this device · compare up to five labels)', type: 'medicine_leaflet', category: 'Travel & life', state: true, node: <MedicineSample data={MEDICINE_SAMPLES.mine} /> },
  { title: 'My medicines · nothing on the list yet', type: 'medicine_leaflet', category: 'Travel & life', state: true, node: <MedicineSample data={MEDICINE_SAMPLES.mine} empty /> },
  { title: 'Help now, under a message about too much taken (numbers for a country)', category: 'Travel & life', state: true, node: <HelpSample signs={['overdose']} from="US" /> },
  { title: 'Help now, when somebody may end their life', category: 'Travel & life', state: true, node: <HelpSample signs={['suicide']} from="GB" /> },
  { title: 'Help now, when the country is not known', category: 'Travel & life', state: true, node: <HelpSample signs={['danger']} from="" /> }
];
