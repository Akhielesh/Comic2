// Made-up things and notices for the gallery: no real brand, model or recall. Every link goes to an agency's own front
// page, because a made-up notice has none. The list of things stays in this page.
import React, { useMemo, useRef, useState } from 'react';
import type { RecallAnswer, RecallNotice, RecallWatchArtifact } from '../../../apiTypes';
import { addDays, dayOf } from '../../../shared/board/data/dates';
import type { BelongingsData, Dataset, DatasetKind } from '../../../shared/board/data/types';
import { countByStrength, rejudge } from '../../../shared/recalls/match';
import { RECALL_SOURCES } from '../../../shared/recalls/sources';
import { addThing, keepCheck, markNotice } from '../../../shared/recalls/things';
import { RecallWatchCard } from '../artifacts/RecallWatchCard';
import { DatasetPreviewContext, type DatasetPreview } from '../board/data/parts';

const checkedAt = new Date(Date.now() - 4 * 60_000).toISOString();
const today = dayOf(new Date());
const ago = (days: number): string => addDays(today, -days);

type Words = Omit<RecallNotice, 'strength' | 'why' | 'url'>;
const answer = (thing: RecallAnswer['thing'], kind: RecallAnswer['kind'], words: Words[], checks: RecallAnswer['checks'], more: Partial<RecallAnswer> = {}): RecallAnswer => {
  const notices = rejudge({ ...thing, kind }, words.map((n) => ({ ...n, url: RECALL_SOURCES[n.source].page, strength: 'similar', why: '' })));
  return { thing: { ...thing, kind }, kind, notices, found: countByStrength(notices), checks, checkedAt, ...more };
};

const CRIBS: Words[] = [
  {
    id: 'cpsc:sample-1', source: 'cpsc', number: '00-001', date: ago(41), title: 'Northbay Recalls Folding Cribs Due to Fall and Entrapment Hazards',
    products: ['Northbay Harbor folding wooden cribs'], companies: ['Northbay Nursery'],
    codes: 'Models NB-2040, NB-2041 and NB-2044, made from March 2022 to August 2024. The model number is on a white label under the mattress board. The recall covers white, oak and grey cribs with a side that folds in half and a brass hinge at each end. Cribs with a silver hinge are not included.',
    hazard: 'The folding side can come away from its hinge and leave a gap. A child can fall out or be trapped.',
    remedy: 'Stop using the crib at once and move the child to another safe place to sleep. Contact Northbay Nursery for a free repair kit, or send a photo of the cut hinge for a full refund.',
    offer: 'Repair or refund', contact: 'The maker\u2019s phone line, weekdays from 9 to 5, or the form on its website.',
    injuries: 'Eleven reports of the side coming loose. Two children had bruises.', units: 'About 18,400', sold: 'Furniture shops and online, from April 2022 to October 2024.'
  },
  { id: 'cpsc:sample-2', source: 'cpsc', number: '00-002', date: ago(690), title: 'Northbay Recalls Crib Mattresses Due to Fire Hazard', products: ['Northbay Cloud crib mattresses'], companies: ['Northbay Nursery'], codes: 'Model NM-110, all colors.', hazard: 'The mattress does not meet the federal rule for how fast it may burn.', remedy: 'Stop using the mattress and contact the maker for a free replacement.', offer: 'Replace' },
  { id: 'cpsc:sample-3', source: 'cpsc', number: '00-003', date: ago(1060), title: 'Tidewell Recalls Portable Cribs Due to Suffocation Hazard', products: ['Tidewell Go portable cribs'], companies: ['Tidewell Home'], codes: 'Model TG-7.', hazard: 'The floor can tip and leave a gap at the edge.', remedy: 'Stop using the crib and ask for a refund.', offer: 'Refund' },
  { id: 'cpsc:sample-4', source: 'cpsc', number: '00-004', date: ago(1410), title: 'Larkhill Recalls Cribs Due to Lead Paint', products: ['Larkhill painted cribs'], companies: ['Larkhill Toys'], hazard: 'The red paint holds more lead than is allowed.', remedy: 'Take the crib away from children and contact Larkhill for a refund.', offer: 'Refund' },
  { id: 'cpsc:sample-5', source: 'cpsc', number: '00-005', date: ago(1450), title: 'Osterly Recalls Convertible Cribs Due to Fall Hazard', products: ['Osterly Grow convertible cribs'], companies: ['Osterly'], hazard: 'The base can drop when a bolt works loose.', remedy: 'Check the four bolts and ask for the free set of new ones.', offer: 'Repair' }
];
const crib = answer({ brand: 'Northbay', product: 'crib', model: 'NB-2041' }, 'product', CRIBS, [{ source: 'cpsc', state: 'ok' }]);
const heater = answer({ brand: 'Emberline', product: 'space heater' }, 'product', [
  { id: 'cpsc:sample-6', source: 'cpsc', number: '00-006', date: ago(120), title: 'Emberline Recalls Ceramic Space Heaters Due to Fire Hazard', products: ['Emberline Hearth ceramic space heaters'], companies: ['Emberline'], codes: 'Models EH-15 and EH-15R.', hazard: 'The plug can overheat and catch fire.', remedy: 'Unplug the heater and ask for a refund.', offer: 'Refund' }
], [{ source: 'cpsc', state: 'ok' }]);
const spread = answer({ brand: 'Acorn Lane', product: 'peanut butter' }, 'food', [
  { id: 'fda_food:sample-7', source: 'fda_food', number: 'F-0000-00', date: ago(260), title: 'Creamy peanut butter, 16 oz jars', products: ['Harvest Row creamy peanut butter, 16 oz'], companies: ['Harvest Row Foods'], codes: 'Lots 24A through 24F.', hazard: 'May contain pieces of plastic.', grade: { label: 'Class II', means: 'may cause a health problem that passes, or a serious one in rare cases' } }
], [{ source: 'fda_food', state: 'ok', asOf: ago(6) }]);
const kettle = answer({ brand: 'Millbrook', product: 'kettle' }, 'product', [], [{ source: 'cpsc', state: 'ok' }]);
const car = answer({ brand: 'Aurelo', product: 'Pilgrim', year: 2021 }, 'vehicle', [], [{ source: 'nhtsa', state: 'missed', why: 'no answer in time' }]);

const listed = answer({ brand: 'Aurelo', product: 'Pilgrim', year: 2021 }, 'vehicle', [
  { id: 'nhtsa:sample-8', source: 'nhtsa', number: '00V-001', date: ago(236), title: 'Fuel system, gasoline: delivery, fuel pump', products: ['2021 AURELO PILGRIM'], companies: ['Aurelo Motors'], text: 'Aurelo Motors is recalling certain 2020 to 2022 Pilgrim and Pilgrim Hybrid vehicles. The fuel pump inside the fuel tank may fail.', hazard: 'A fuel pump that fails can stop the engine while driving, which raises the risk of a crash.', remedy: 'Dealers replace the fuel pump free of charge. Letters to owners were mailed in July.', contact: 'Owners can call Aurelo customer service, or look up their own car by its VIN on the agency\u2019s site.', urgent: 'Do not drive it until it is fixed.' },
  { id: 'nhtsa:sample-9', source: 'nhtsa', number: '00V-002', date: ago(770), title: 'Air bags: frontal', products: ['2021 AURELO PILGRIM'], companies: ['Aurelo Motors'], text: 'Aurelo Motors is recalling certain 2021 Pilgrim vehicles. A sensor in the front seat may not see that somebody sits there.', hazard: 'The air bag may not open in a crash.', remedy: 'Dealers check the sensor and replace it free of charge.' }
], [{ source: 'nhtsa', state: 'ok' }]);

const one: RecallWatchArtifact = { answers: [crib], areas: ['US'], checkedAt };
const several: RecallWatchArtifact = { answers: [crib, heater, spread, kettle, car], areas: ['US'], checkedAt };
const vehicle: RecallWatchArtifact = { answers: [listed], areas: ['US'], checkedAt };
const nothing: RecallWatchArtifact = { answers: [kettle], areas: ['US'], checkedAt };
const half: RecallWatchArtifact = {
  answers: [answer({ brand: 'Millbrook', product: 'kettle' }, 'product', [], [{ source: 'cpsc', state: 'missed', why: 'no answer in time' }, { source: 'safety_gate', state: 'part', why: 'only part of its list came', from: ago(56) }])],
  areas: ['US', 'EU'], checkedAt
};

const listRows = (): BelongingsData => {
  const from = checkedAt;
  let d: BelongingsData = { things: [], checks: [], marks: [] };
  [crib, heater, spread, kettle].forEach((a, i) => { d = addThing(d, a.thing, `s${i + 1}`, ago(80 - i)); });
  d = addThing(d, { brand: 'Aurelo', product: 'Pilgrim', year: 2021, kind: 'vehicle' }, 's5', ago(12));
  [crib, heater, spread, kettle].forEach((a, i) => { d = keepCheck(d, `s${i + 1}`, { ...a, checkedAt: from }, ['US']); });
  return markNotice(d, 's2', 'cpsc:sample-6', 'done', ago(30));
};

/** The card with a sample list of its own around it. */
export const RecallSample: React.FC<{ data: RecallWatchArtifact; empty?: boolean }> = ({ data, empty }) => {
  const [rows, setRows] = useState<unknown>(() => (empty ? null : listRows()));
  const latest = useRef(rows);
  latest.current = rows;
  const preview = useMemo<DatasetPreview>(
    () => ({
      read: (kind: DatasetKind) => (kind === 'belongings' && latest.current ? ({ id: 'sample', kind, title: 'My things', rev: 1, updatedAt: checkedAt, data: latest.current } as Dataset) : null),
      write: (_kind, next) => { latest.current = next; setRows(next); }
    }),
    // A new object for new rows, so every reader of the context sees them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows]
  );
  return <DatasetPreviewContext.Provider value={preview}><RecallWatchCard data={data} /></DatasetPreviewContext.Provider>;
};

export const RECALL_SAMPLES = { one, several, vehicle, nothing, half, mine: { answers: [], areas: ['US'], mine: true, checkedAt } as RecallWatchArtifact };

export const RECALL_DEMOS: { title: string; type: string; category: 'Travel & life'; state?: true; node: React.ReactNode }[] = [
  { title: 'Recall check (how well it fits · what to do · type your model to sort it again)', type: 'recall_watch', category: 'Travel & life', node: <RecallSample data={one} empty /> },
  { title: 'Recall check · several things at once', type: 'recall_watch', category: 'Travel & life', state: true, node: <RecallSample data={several} empty /> },
  { title: 'Recall check · a car, by make, model and year', type: 'recall_watch', category: 'Travel & life', state: true, node: <RecallSample data={vehicle} empty /> },
  { title: 'Recall check · nothing found', type: 'recall_watch', category: 'Travel & life', state: true, node: <RecallSample data={nothing} empty /> },
  { title: 'Recall check · one agency did not answer', type: 'recall_watch', category: 'Travel & life', state: true, node: <RecallSample data={half} empty /> },
  { title: 'My things (what is new first · one press checks it all)', type: 'recall_watch', category: 'Travel & life', state: true, node: <RecallSample data={RECALL_SAMPLES.mine} /> },
  { title: 'My things · nothing on the list yet', type: 'recall_watch', category: 'Travel & life', state: true, node: <RecallSample data={RECALL_SAMPLES.mine} empty /> }
];
