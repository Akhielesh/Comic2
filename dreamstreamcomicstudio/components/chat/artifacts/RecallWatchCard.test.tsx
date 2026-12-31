// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecallAnswer, RecallNotice, RecallThing, RecallWatchArtifact } from '../../../apiTypes';
import { createDataset, listDatasets, loadDatasets, resetDatasetsForTests } from '../../../services/board/datasets';
import type { BelongingsData, OwnedThing } from '../../../shared/board/data/types';
import { countByStrength, kindOf, rejudge } from '../../../shared/recalls/match';
import { ToastHost } from '../../ds';
import { DensityProvider, LiveDataContext, type LiveDataApi } from './kit';
import { RecallWatchCard } from './RecallWatchCard';

const refreshArtifact = vi.hoisted(() => vi.fn());
vi.mock('../../../services/chatApi', () => ({ refreshArtifact }));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));

const checkedAt = new Date(Date.now() - 60_000).toISOString();
type Words = Omit<RecallNotice, 'strength' | 'why' | 'url'>;
const FOLDING: Words = { id: 'cpsc:1', source: 'cpsc', date: '2026-03-14', title: 'Northbay Recalls Folding Cribs Due to Fall Hazard', companies: ['Northbay'], products: ['Folding cribs'], codes: 'Models NB-2040 and NB-2041.', hazard: 'The side can come away.', remedy: 'Stop using the crib.', offer: 'Refund' };
const DROP: Words = { id: 'cpsc:2', source: 'cpsc', date: '2024-02-01', title: 'Northbay Recalls Drop-Side Cribs Due to Entrapment', companies: ['Northbay'], products: ['Drop-side cribs'], codes: 'Model NB-7.' };
const OTHER: Words = { id: 'cpsc:3', source: 'cpsc', date: '2022-05-05', title: 'Tidewell Recalls Cribs Due to Lead Paint', companies: ['Tidewell'], products: ['Painted cribs'] };
const answer = (thing: RecallThing, words: Words[], checks: RecallAnswer['checks'] = [{ source: 'cpsc', state: 'ok' }], more: Partial<RecallAnswer> = {}): RecallAnswer => {
  const kind = thing.kind ?? kindOf(thing);
  const notices = rejudge({ ...thing, kind }, words.map((n) => ({ ...n, url: `https://www.cpsc.gov/Recalls/${n.id.slice(-1)}`, strength: 'similar' as const, why: '' })));
  return { thing: { ...thing, kind }, kind, notices, found: countByStrength(notices), checks, checkedAt, ...more };
};
const crib = (more: Partial<RecallThing> = {}, words = [FOLDING, DROP, OTHER]) => answer({ brand: 'Northbay', product: 'crib', ...more }, words);
const card = (answers: RecallAnswer[], o: Partial<RecallWatchArtifact> = {}): RecallWatchArtifact => ({ answers, areas: ['US'], checkedAt, ...o });

const show = (data: RecallWatchArtifact, { compact = false, live }: { compact?: boolean; live?: Partial<LiveDataApi> } = {}) =>
  render(
    <LiveDataContext.Provider value={{ canRefresh: !!live, refreshing: false, refresh: async () => undefined, ...live }}>
      <DensityProvider value={compact ? 'compact' : 'detailed'}><RecallWatchCard data={data} /></DensityProvider>
      <ToastHost />
    </LiveDataContext.Provider>
  );
const say = () => document.body.textContent ?? '';
const mine = () => listDatasets('belongings')[0]?.data as BelongingsData | undefined;
const own = (rows: Partial<OwnedThing>[]) =>
  createDataset('belongings', { data: { things: rows.map((r, i) => ({ id: `t${i + 1}`, product: 'crib', added: '2026-01-01', ...r })), checks: [], marks: [] } });
/** What the server gives back for a list of things, by brand. */
const reply = (byBrand: Record<string, Words[]>) =>
  refreshArtifact.mockImplementation(async (_tool: string, args: { things: RecallThing[] }) => ({ artifacts: [{ type: 'recall_watch', data: card(args.things.map((t) => answer(t, byBrand[t.brand ?? ''] ?? []))) }] }));

beforeEach(async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  localStorage.clear();
  resetDatasetsForTests();
  refreshArtifact.mockReset();
  await loadDatasets();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('one thing, at a glance', () => {
  it('says whether it is named, what is wrong, what to do first, and links the notice', () => {
    show(card([crib({ model: 'NB-2041' })]), { compact: true });
    expect(screen.getByText('1 recall names your Northbay crib.')).toBeTruthy();
    expect(say()).toContain('The side can come away.');
    expect(say()).toContain('What to do now: Stop using the crib.');
    expect(say()).toContain('14 Mar 2026');
    expect(screen.getByRole('link', { name: /Official CPSC notice/ }).getAttribute('href')).toBe('https://www.cpsc.gov/Recalls/1');
  });
  it('without a match it says what was covered, and never "safe"', () => {
    show(card([answer({ brand: 'Millbrook', product: 'kettle' }, [])]), { compact: true });
    expect(screen.getByText('No recall found for Millbrook kettle.')).toBeTruthy();
    expect(say()).toContain('No match does not prove a thing is safe.');
  });
  it('names a list that did not answer, and never says "no recall"', () => {
    const refresh = vi.fn(async () => undefined);
    show(card([answer({ brand: 'Millbrook', product: 'kettle' }, [], [{ source: 'cpsc', state: 'missed', why: 'no answer in time' }])]), { compact: true, live: { refresh } });
    expect(say()).toContain('Could not check Millbrook kettle just now: US household goods did not answer.');
    expect(say()).not.toMatch(/no recall|no match/i);
    fireEvent.click(screen.getByRole('button', { name: 'Ask again' }));
    expect(refresh).toHaveBeenCalledWith();
  });
  it('without a brand it shows the newest and asks for the brand', () => {
    show(card([answer({ product: 'crib' }, [OTHER, FOLDING, DROP])]), { compact: true });
    expect(say()).toContain('Add the brand to see if yours is one.');
    expect(screen.getAllByRole('listitem').map((li) => li.textContent?.slice(0, 11))).toEqual(['14 Mar 2026', '1 Feb 2024N', '5 May 2022T']);
  });
  it('says so when a notice has no date, no hazard and no advice', () => {
    show(card([crib({ model: 'NB-9' }, [{ id: 'cpsc:9', source: 'cpsc', title: 'Northbay Recalls Cribs', companies: ['Northbay'], products: ['Cribs'], codes: 'Model NB-9' }])]), { compact: true });
    expect(say()).toContain('No date listed');
    expect(say()).toContain('What to do now: the notice does not say.');
  });
});

describe('one thing, in full', () => {
  it('groups the notices by how well they fit, with the closest open', () => {
    show(card([crib({ model: 'NB-2041' })]));
    expect(screen.getByText('Matches yours, 1')).toBeTruthy();
    expect(screen.getByText('Same brand and kind, 1')).toBeTruthy();
    expect(screen.getByText('Only similar, 1')).toBeTruthy();
    expect(screen.getByText('It names NB-2041, the model you gave.')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Read the official notice/ }).getAttribute('href')).toBe('https://www.cpsc.gov/Recalls/1');
    // The loose one is there to look at, and says why it is loose.
    expect(screen.queryByText(OTHER.title)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Look at it' }));
    fireEvent.click(screen.getByRole('button', { name: new RegExp(OTHER.title) }));
    expect(say()).toContain('What to do nowThe notice does not say.');
    expect(say()).toContain('Not listed in the part of the notice we get.');
  });
  it('sorts them again as the model is typed, and nobody is asked', () => {
    show(card([crib()]), { live: {} });
    expect(screen.queryByText('Matches yours, 1')).toBeNull();
    expect(say()).toContain('2 recalls for the same brand and kind as your Northbay crib.');
    fireEvent.change(screen.getByLabelText('Your model'), { target: { value: 'nb 7' } });
    expect(screen.getByText('Matches yours, 1')).toBeTruthy();
    expect(say()).toContain('1 recall names your Northbay crib.');
    expect(refreshArtifact).not.toHaveBeenCalled();
  });
  it('shows the rest of a notice when only that names the model', () => {
    show(card([crib({ model: 'NB-55' }, [{ ...FOLDING, text: 'Sold with a mattress. Model number NB-55 is on the box.' }])]));
    expect(document.querySelector('mark')?.textContent).toBe('NB-55');
  });
  it('takes a brand from the makers named in the notices', () => {
    show(card([answer({ product: 'crib' }, [OTHER, FOLDING, DROP])]));
    fireEvent.click(within(screen.getByRole('group', { name: 'Brands named most' })).getByRole('button', { name: 'Northbay' }));
    expect(say()).toContain('2 recalls for the same brand and kind as your Northbay crib.');
    fireEvent.click(screen.getByRole('button', { name: 'Northbay' }));
    expect(say()).toContain('3 crib recalls. Add the brand to see if yours is one.');
  });
  it('"Not mine" puts one away and can be taken back', () => {
    show(card([crib({ model: 'NB-2041' }, [FOLDING])]));
    fireEvent.click(screen.getByRole('button', { name: 'Not mine' }));
    expect(screen.getByText('You have answered the one recall found for Northbay crib.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Take that back' }));
    expect(screen.getByText('1 recall names your Northbay crib.')).toBeTruthy();
  });
  it('says for each list whether it answered, and where nobody here looks', () => {
    show(card([answer({ brand: 'Millbrook', product: 'kettle' }, [], [{ source: 'cpsc', state: 'missed', why: 'no answer in time' }, { source: 'safety_gate', state: 'part', why: 'only part of its list came', from: '2026-11-04' }])], { areas: ['US', 'EU'] }));
    const looked = within(screen.getByRole('region', { name: 'Where we looked' }));
    expect(looked.getByText(/Did not answer: no answer in time/)).toBeTruthy();
    expect(looked.getByText(/Answered in part: only part of its list came, back to 4 Nov 2026/)).toBeTruthy();
    expect(say()).toContain('Only part of the check worked for Millbrook kettle');
    expect(say()).not.toContain('Read from the agencies');
  });
  it('gives a photo its credit, and only a web address is a photo', () => {
    show(card([crib({ model: 'NB-2041' }, [{ ...FOLDING, image: 'https://www.cpsc.gov/a.jpg' }, { ...DROP, image: 'javascript:alert(1)' }])]));
    expect(screen.getByRole('img', { name: /Shown in the notice/ }).getAttribute('src')).toBe('https://www.cpsc.gov/a.jpg');
    expect(screen.getByText('Photo: US Consumer Product Safety Commission')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: new RegExp(DROP.title) }));
    expect(screen.queryByRole('img', { name: /Shown in the notice/ })).toBeNull();
  });
});

describe('a car', () => {
  it('says what is wrong in the notice\u2019s own words, and which warning comes first', () => {
    const words: Words = { id: 'nhtsa:1', source: 'nhtsa', title: 'Fuel system: pump', products: ['2021 AURELO PILGRIM'], text: 'Aurelo is recalling certain 2021 cars. The pump may fail.', hazard: 'The engine can stop.', remedy: 'Dealers replace it.', urgent: 'Do not drive it until it is fixed.' };
    const data = card([answer({ brand: 'Aurelo', product: 'Pilgrim', year: 2021, kind: 'vehicle' }, [words], [{ source: 'nhtsa', state: 'ok' }])]);
    show(data);
    expect(say()).toContain('What is wrongAurelo is recalling certain 2021 cars. The pump may fail.The engine can stop.');
    expect(screen.queryByText('Which ones')).toBeNull();
    cleanup();
    show(data, { compact: true });
    expect(screen.getByText('Do not drive it until it is fixed.')).toBeTruthy();
    expect(screen.getByText('1 recall listed for the 2021 Aurelo Pilgrim.')).toBeTruthy();
  });
  const car = (thing: Partial<RecallThing>, more: Partial<RecallAnswer> = {}) => answer({ brand: 'Aurelo', product: 'Pilgrim', kind: 'vehicle', ...thing }, [], [{ source: 'nhtsa', state: 'ask' }], more);
  it('without a year asks for it, and asks again for all that was in the question', () => {
    const refresh = vi.fn(async () => undefined);
    show(card([crib(), car({})]), { live: { refresh } });
    fireEvent.click(screen.getByRole('button', { name: /Aurelo Pilgrim/ }));
    fireEvent.change(screen.getByLabelText('Model year'), { target: { value: '2021' } });
    const [{ things }] = refresh.mock.calls[0] as unknown as [{ things: RecallThing[] }];
    expect(things.map((t) => [t.brand, t.product, t.year])).toEqual([['Northbay', 'crib', undefined], ['Aurelo', 'Pilgrim', 2021]]);
  });
  it('under another name offers the official ones', () => {
    const refresh = vi.fn(async () => undefined);
    show(card([car({ year: 2021, product: 'Pilgrm' }, { names: ['PILGRIM', 'ROVER'] })]), { compact: true, live: { refresh } });
    fireEvent.click(screen.getByRole('button', { name: 'PILGRIM' }));
    expect(refresh).toHaveBeenCalledWith({ things: [expect.objectContaining({ product: 'PILGRIM', year: 2021 })] });
  });
});

describe('several things', () => {
  const some = [answer({ brand: 'Millbrook', product: 'kettle' }, []), crib({ model: 'NB-2041' }), answer({ brand: 'Emberline', product: 'heater' }, [], [{ source: 'cpsc', state: 'missed', why: 'busy' }])];
  it('lists each with its state, the recalled one first', () => {
    show(card(some), { compact: true });
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Northbay cribModel NB-2041Recalled', 'Emberline heaterNot checked', 'Millbrook kettleNo match found']);
    expect(screen.getByText('US household goods (CPSC) did not answer.')).toBeTruthy();
  });
  it('opens the one that needs the person most', () => {
    show(card(some));
    expect(screen.getByRole('button', { name: /Northbay crib/ }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: /Millbrook kettle/ }));
    expect(screen.getByText('No recall found for Millbrook kettle.')).toBeTruthy();
  });
});

describe('the list of things a person owns', () => {
  it('keeps what was just checked, with an Undo', async () => {
    show(card([crib({ model: 'NB-2041' })]));
    fireEvent.click(screen.getByRole('button', { name: 'Keep on my list' }));
    expect(mine()?.things).toMatchObject([{ brand: 'Northbay', product: 'crib', model: 'NB-2041' }]);
    expect(mine()?.checks[0].notices.length).toBe(2);
    expect(screen.getByText('On your list')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(mine()?.things ?? []).toEqual([]);
  });

  it('starts from nothing: added, checked, and only the words to look it up are sent', async () => {
    reply({ Northbay: [FOLDING] });
    show(card([], { mine: true }));
    fireEvent.change(screen.getByLabelText('Brand'), { target: { value: 'Northbay' } });
    fireEvent.change(screen.getByLabelText('What it is'), { target: { value: 'crib' } });
    fireEvent.change(screen.getByLabelText('Model, if you know it'), { target: { value: 'NB-2041' } });
    fireEvent.change(screen.getByLabelText('Lot or batch, if it has one'), { target: { value: 'L-77' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add and check it' }));
    await screen.findByText('New: recalled');
    expect(refreshArtifact).toHaveBeenCalledWith('check_recalls', { things: [{ brand: 'Northbay', product: 'crib', kind: 'product' }], countries: ['US'] });
    expect(JSON.stringify(refreshArtifact.mock.calls)).not.toMatch(/2041|L-77/);
    expect(screen.getByText(/New for Northbay crib/)).toBeTruthy();
  });

  it('asks for the car itself when a VIN was typed, and neither keeps nor sends it', () => {
    show(card([], { mine: true }));
    fireEvent.change(screen.getByLabelText('Brand'), { target: { value: 'Honda' } });
    fireEvent.change(screen.getByLabelText('Model'), { target: { value: 'CR-V 1M8GDM9AXKP042788' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add and check it' }));
    expect(screen.getByRole('alert').textContent).toContain('Leave the VIN out');
    expect(mine()).toBeUndefined();
    expect(refreshArtifact).not.toHaveBeenCalled();
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/1M8GDM9/i);
  });
  it('says what is missing instead of adding nothing', () => {
    show(card([], { mine: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Add and check it' }));
    expect(screen.getByRole('alert').textContent).toBe('Say what it is.');
    expect(mine()).toBeUndefined();
  });

  it('checks a long list a few at a time, and says how many could not be checked', async () => {
    own(Array.from({ length: 8 }, (_, i) => ({ brand: `Maker${i}` })));
    let call = 0;
    refreshArtifact.mockImplementation(async (_t: string, args: { things: RecallThing[] }) => {
      if (call++ === 1) throw new Error('offline');
      return { artifacts: [{ type: 'recall_watch', data: card(args.things.map((t) => answer(t, []))) }] };
    });
    show(card([], { mine: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Check all 8' }));
    await screen.findByText(/2 things could not be checked just now/);
    expect(refreshArtifact.mock.calls.map((c) => c[1].things.length)).toEqual([6, 2]);
    expect(mine()?.checks.length).toBe(6);
    expect(screen.getAllByText('Not checked yet').length).toBe(2);
  });

  it('what is new stops being new once it is opened, and "I dealt with it" is remembered', async () => {
    reply({ Northbay: [FOLDING] });
    own([{ brand: 'Northbay', model: 'NB-2041' }]);
    show(card([], { mine: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Check it now' }));
    fireEvent.click(await screen.findByRole('button', { name: /Northbay crib.*New: recalled/ }));
    expect(mine()?.marks).toMatchObject([{ as: 'seen' }]);
    expect(screen.getByText('Recalled')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'I dealt with it' }));
    expect(mine()?.marks).toMatchObject([{ as: 'done' }]);
    expect(screen.getByText('Nothing left to do')).toBeTruthy();
    // The same notice in the next check is no news.
    fireEvent.click(screen.getByRole('button', { name: 'Check it now' }));
    await waitFor(() => expect(refreshArtifact).toHaveBeenCalledTimes(2));
    await act(async () => undefined);
    expect(screen.getByText('Nothing left to do')).toBeTruthy();
  });

  it('changes and takes off a thing', async () => {
    reply({ Northbay: [FOLDING] });
    own([{ brand: 'Northbay' }]);
    show(card([], { mine: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Check it now' }));
    fireEvent.click(await screen.findByRole('button', { name: /Northbay crib.*New: may be recalled/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add its model or lot' }));
    fireEvent.change(screen.getByLabelText('Model, if you know it'), { target: { value: 'NB-2041' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(mine()?.things[0].model).toBe('NB-2041');
    // Sorted again from what is here: nobody was asked a second time.
    expect(refreshArtifact).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Recalled')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Take it off the list' }));
    expect(mine()).toMatchObject({ things: [], checks: [], marks: [] });
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(mine()?.things.length).toBe(1);
  });

  it('at a glance leads with what is new and checks from there', async () => {
    reply({ Northbay: [FOLDING] });
    own([{ brand: 'Millbrook', product: 'kettle' }, { brand: 'Northbay' }]);
    show(card([], { mine: true }), { compact: true });
    expect(screen.getByText('2 things on your list, not checked yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Check all 2' }));
    await screen.findByText('New for Northbay crib.');
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Northbay cribNew: may be recalled', 'Millbrook kettleNo match found']);
  });
});

it('holds with a card from an older or broken answer', () => {
  for (const compact of [true, false]) {
    show({ answers: [{ thing: { product: 'crib' } }, null], areas: undefined, checkedAt: undefined } as unknown as RecallWatchArtifact, { compact });
    expect(say()).not.toMatch(/undefined|NaN|null/);
    cleanup();
  }
});
