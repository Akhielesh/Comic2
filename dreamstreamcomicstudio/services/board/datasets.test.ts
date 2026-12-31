import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearLocalOwner, setLocalOwner } from '../localOwner';
import { memoryStorage } from './datasetStorage';
import { claimDatasets, createDataset, datasetSpace, datasetsUnsaved, defaultDataset, getDataset, listDatasets, loadDatasets, patchDataset, removeDataset, resetDatasetsForTests, settleDatasets, signedOutDatasets, undoDatasetChange } from './datasets';
import type { LedgerData, PadData, StudyData } from '../../shared/board/data/types';

const ANA = '11111111-1111-4111-8111-111111111111';
const BEN = '22222222-2222-4222-8222-222222222222';
const tx = (id: string, amount = -5) => ({ id, date: '2026-12-01', amount, payee: 'Cafe', category: 'Eating out' });
const ledger = (id: string) => getDataset(id)!.data as LedgerData;
const add = (id: string, row: ReturnType<typeof tx>) => patchDataset<'ledger'>(id, (d) => ({ ...d, tx: [...d.tx, row] }), 'Added')!;

describe('datasets', () => {
  beforeEach(() => {
    vi.useRealTimers();
    clearLocalOwner();
    resetDatasetsForTests();
  });

  it('keeps each account to its own data, on the same device', () => {
    setLocalOwner(ANA);
    const a = createDataset('ledger').dataset;
    add(a.id, tx('t1'));
    setLocalOwner(BEN);
    expect(getDataset(a.id)).toBeNull();
    expect(listDatasets()).toEqual([]);
    expect(patchDataset<'ledger'>(a.id, (d) => ({ ...d, tx: [] }), 'x')).toBeNull();
    expect(removeDataset(a.id)).toBeNull();
    clearLocalOwner();
    expect(listDatasets()).toEqual([]);
    setLocalOwner(ANA);
    expect(ledger(a.id).tx).toHaveLength(1);
  });

  it('never uploads what was made signed out until it is brought in', async () => {
    const d = createDataset('pad').dataset;
    setLocalOwner(ANA);
    expect(listDatasets('pad')).toEqual([]);
    expect(await datasetSpace.list(ANA)).toEqual([]);
    expect(signedOutDatasets('pad').map((x) => x.id)).toEqual([d.id]);
    claimDatasets([d.id]);
    expect((await datasetSpace.list(ANA)).map((x) => x.id)).toEqual([d.id]);
    expect(JSON.stringify(await datasetSpace.list(ANA))).not.toContain(ANA);
  });

  it('keeps money and holdings on this device, and hands everything else to the account', async () => {
    setLocalOwner(ANA);
    const told: string[] = [];
    const stop = datasetSpace.subscribe((id) => told.push(id));
    const money = createDataset('ledger').dataset;
    add(money.id, tx('t1'));
    removeDataset(createDataset('holdings').dataset.id);
    const notes = createDataset('pad').dataset;
    stop();
    expect((await datasetSpace.list(ANA)).map((d) => d.id)).toEqual([notes.id]);
    expect(new Set(told)).toEqual(new Set([notes.id]));
    expect((['ledger', 'holdings', 'pad', 'trip'] as const).map((k) => datasetSpace.owns(k))).toEqual([false, false, true, true]);
    // What a person owns can be a medicine or a medical device, so that list stays as well.
    expect((['medicines', 'belongings'] as const).map((k) => datasetSpace.owns(k))).toEqual([false, false]);
    expect(ledger(money.id).tx).toHaveLength(1);
  });

  it('takes one change back and keeps what came after', () => {
    const { id } = createDataset('ledger').dataset;
    const first = add(id, tx('t1'));
    add(id, tx('t2'));
    const edit = patchDataset<'ledger'>(id, (d) => ({ ...d, tx: d.tx.map((t) => (t.id === 't2' ? { ...t, category: 'Fun' } : t)) }), 'Changed')!;
    expect(undoDatasetChange(first.id)).toBe(true);
    expect(ledger(id).tx.map((t) => [t.id, t.category])).toEqual([['t2', 'Fun']]);
    undoDatasetChange(edit.id);
    expect(ledger(id).tx[0].category).toBe('Eating out');
    expect(undoDatasetChange(edit.id)).toBe(false);
  });

  it('brings back a removed row and a removed dataset', () => {
    const { id } = createDataset('ledger').dataset;
    add(id, tx('t1'));
    const gone = patchDataset<'ledger'>(id, (d) => ({ ...d, tx: [] }), 'Removed')!;
    expect(getDataset(id)!.removed).toHaveProperty('t1');
    undoDatasetChange(gone.id);
    expect(ledger(id).tx).toHaveLength(1);
    expect(getDataset(id)!.removed).toBeUndefined();
    const whole = removeDataset(id)!;
    expect(getDataset(id)).toBeNull();
    undoDatasetChange(whole.id);
    expect(ledger(id).tx).toHaveLength(1);
  });

  it('is still there after a reload, and says so when the browser will not save', async () => {
    const disk = memoryStorage();
    resetDatasetsForTests(disk);
    const { id } = createDataset('ledger').dataset;
    add(id, tx('t1'));
    await settleDatasets();
    resetDatasetsForTests(disk);
    await loadDatasets();
    expect(ledger(id).tx).toHaveLength(1);
    resetDatasetsForTests({ ...memoryStorage(), put: () => Promise.reject(new DOMException('full', 'QuotaExceededError')) });
    const second = createDataset('pad').dataset;
    await settleDatasets();
    expect(datasetsUnsaved()).toBe(true);
    expect(getDataset(second.id)).not.toBeNull();
  });

  it('joins two devices row by row: newer edit wins, a removed row stays removed, both additions stay', () => {
    const base = { id: 'd1', kind: 'ledger' as const, title: 'Money', rev: 3, updatedAt: '2026-12-01T00:00:00Z' };
    const data = (rows: unknown[]) => ({ currency: 'USD', accounts: [], budgets: [], rules: [], bills: [], notBills: [], tx: rows });
    const at = (r: object, updatedAt: string) => ({ ...r, updatedAt });
    const local = { ...base, updatedAt: '2026-12-03T00:00:00Z', data: data([at(tx('both', -9), '2026-12-03T00:00:00Z'), at(tx('mine'), '2026-12-03T00:00:00Z')]), removed: { old: '2026-12-02T00:00:00Z' } };
    const remote = { ...base, updatedAt: '2026-12-04T00:00:00Z', data: data([at(tx('both', -1), '2026-12-01T00:00:00Z'), at(tx('old'), '2026-12-01T00:00:00Z'), at(tx('theirs'), '2026-12-04T00:00:00Z')]) };
    const doc = (d: typeof local | typeof remote) => ({ id: 'd1', kind: 'ledger', rev: d.rev, updatedAt: d.updatedAt, data: d });
    const rows = ((datasetSpace.merge(doc(local), doc(remote)).keep.data as { data: LedgerData }).data.tx);
    expect(Object.fromEntries(rows.map((t) => [t.id, t.amount]))).toEqual({ both: -9, mine: -5, theirs: -5 });
  });

  it('merges flashcards reviewed on two devices inside one deck', () => {
    const card = (id: string, reps: number, updatedAt: string) => ({ id, front: id, back: 'x', ease: 2.5, intervalDays: reps, due: '2026-12-01', reps, updatedAt });
    const study = (cards: unknown[], updatedAt: string) => ({ id: 'd', kind: 'study', rev: 1, updatedAt, data: { id: 'd', kind: 'study', title: 'S', rev: 1, updatedAt, data: { courses: [], deadlines: [], sessions: [], decks: [{ id: 'k', title: 'Bio', cards, updatedAt }] } } });
    const keep = datasetSpace.merge(study([card('a', 2, '2026-12-05'), card('b', 0, '2026-12-01')], '2026-12-05'), study([card('a', 0, '2026-12-01'), card('b', 1, '2026-12-06')], '2026-12-06')).keep;
    expect((keep.data as { data: StudyData }).data.decks[0].cards.map((c) => [c.id, c.reps])).toEqual([['a', 2], ['b', 1]]);
  });

  it('applies another device\'s copy only to its own account, and drops rows it cannot read', async () => {
    setLocalOwner(ANA);
    await datasetSpace.apply(ANA, { id: 'p', kind: 'pad', rev: 2, updatedAt: '2026-12-01', data: { id: 'p', kind: 'pad', title: 'Notes', rev: 2, updatedAt: '2026-12-01', data: { notes: [{ id: 'n', text: 'hi' }, { id: 'bad' }, null], checklist: 'no' } } });
    expect((getDataset('p')!.data as PadData)).toMatchObject({ notes: [{ id: 'n', text: 'hi' }], checklist: [], countdowns: [] });
    await datasetSpace.apply(BEN, { id: 'p', kind: 'pad', rev: 9, updatedAt: '2027-01-01', deleted: true, data: null });
    expect(getDataset('p')).not.toBeNull();
  });

  it('shows the trip that is on or next when a tile names none', () => {
    vi.useFakeTimers({ now: new Date('2026-12-28T12:00:00') });
    const make = (title: string, start: string, end: string) => { const { id } = createDataset('trip', { title }).dataset; patchDataset<'trip'>(id, (d) => ({ ...d, destination: title, start, end }), 'x'); };
    make('Rome', '2026-05-01', '2026-05-05');
    make('Lisbon', '2027-03-01', '2027-03-05');
    make('Tokyo', '2027-01-10', '2027-01-20');
    expect(defaultDataset('trip')?.title).toBe('Tokyo');
  });
});
