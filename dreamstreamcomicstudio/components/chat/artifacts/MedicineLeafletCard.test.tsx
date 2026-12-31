// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MedicineLeafletArtifact } from '../../../apiTypes';
import { createDataset, listDatasets, loadDatasets, resetDatasetsForTests } from '../../../services/board/datasets';
import type { MedicinesData, OwnMedicine } from '../../../shared/board/data/types';
import { dayWords } from '../../../shared/recalls/words';
import { ToastHost } from '../../ds';
import { MEDICINE_SAMPLES as S } from '../gallery/medicineDemos';
import { DensityProvider, LiveDataContext, type LiveDataApi } from './kit';
import { MedicineLeafletCard } from './MedicineLeafletCard';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));

const show = (data: MedicineLeafletArtifact, { compact = false, live }: { compact?: boolean; live?: Partial<LiveDataApi> } = {}) =>
  render(
    <LiveDataContext.Provider value={{ canRefresh: !!live, refreshing: false, refresh: async () => undefined, ...live }}>
      <DensityProvider value={compact ? 'compact' : 'detailed'}><MedicineLeafletCard data={data} /></DensityProvider>
      <ToastHost />
    </LiveDataContext.Provider>
  );
const say = () => document.body.textContent ?? '';
const list = () => (listDatasets('medicines')[0]?.data as MedicinesData | undefined)?.medicines;
const own = (rows: Partial<OwnMedicine>[]) => createDataset('medicines', { data: { medicines: rows.map((r, i) => ({ id: `m${i + 1}`, name: 'Zolprin', added: '2026-01-01', ...r })) } });
/** Words this card must never use, whatever the label says. */
const JUDGES = /\b(?:safe to (?:take|use)|safe together|no interactions?|is safe|are safe\b(?!\.)|you should take|risk score)\b/i;

beforeEach(async () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  localStorage.clear();
  resetDatasetsForTests();
  await loadDatasets();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('every sample, in both layouts', () => {
  it.each(Object.keys(S) as (keyof typeof S)[])('%s draws, and judges nothing', (name) => {
    for (const compact of [true, false]) {
      show(S[name], { compact });
      expect(say().length).toBeGreaterThan(20);
      expect(say().replace(/does not mean (?:it is|they are) safe/g, '')).not.toMatch(JUDGES);
      expect(say()).not.toMatch(/undefined|NaN|\[object/);
      cleanup();
    }
  });
  it.each([true, false])('a boxed warning is there without a press (compact: %s)', (compact) => {
    show(S.plain, { compact });
    expect(screen.getByRole('region', { name: 'Boxed warning' }).textContent).toContain('can cause major or fatal bleeding');
    cleanup();
    show(S.several, { compact });
    const boxed = screen.getByRole('region', { name: 'Boxed warnings' }).textContent;
    expect(boxed).toContain('Boxed warning, Corvanta.');
    expect(boxed).toContain('Boxed warning, Zolprin on prescription.');
  });
});

describe('one medicine at a glance', () => {
  it('has the number to call at the top, and each part one press away', () => {
    show(S.plain, { compact: true });
    expect(screen.getByRole('link', { name: '911' }).getAttribute('href')).toBe('tel:911');
    const parts = within(screen.getByRole('group', { name: 'Parts of the label' }));
    expect(parts.getByRole('button', { name: 'Do not take if' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(parts.getByRole('button', { name: 'Mixing' }));
    expect(parts.getByRole('button', { name: 'Mixing' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('link', { name: /US label/ }).getAttribute('href')).toMatch(/^https:\/\/dailymed\.nlm\.nih\.gov\//);
  });
  it('answers the word that was asked about with the label\u2019s own sentence', () => {
    show(S.one, { compact: true });
    expect(document.querySelector('blockquote')?.textContent).toContain('take with food or milk if stomach upset occurs');
    expect(document.querySelector('mark')?.textContent).toBe('food');
  });
  it('puts help before everything when somebody may be in danger', () => {
    show(S.urgent, { compact: true });
    expect(say().indexOf('get help now')).toBeLessThan(say().indexOf('Zolprin'));
    expect(screen.getByRole('link', { name: /Call 911/ }).getAttribute('href')).toBe('tel:911');
  });
});

describe('the most a label allows', () => {
  it.each([true, false])('has the people and the strength beside every limit (compact: %s)', (compact) => {
    show({ ...S.one, look: undefined, about: 'how' }, { compact });
    const rows = [...document.querySelectorAll('dl > div')].map((r) => r.textContent);
    expect(rows).toEqual([
      expect.stringMatching(/^Adults and children 12 years and over\u201c.*6 caplets in 24 hours/), expect.stringMatching(/^Children 6 to 11 years\u201c.*3 caplets in 24 hours/), expect.stringMatching(/^Children under 6 years\u201cask a doctor/)
    ]);
    expect(say()).toContain('for Zolprofen 200 mg caplets');
    expect(say()).not.toMatch(/for everyone/);
  });
  it.each([true, false])('is left out of a label for another strength than was asked about, and that is said first (compact: %s)', (compact) => {
    show(S.strength, { compact });
    expect(say()).toContain('This label is for Zolprofen 200 mg caplets. You asked about 400 mg.');
    expect(say()).not.toMatch(/caplets in 24 hours|1 caplet/);
    expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('Zolprin');
    if (!compact) expect(within(screen.getByRole('region', { name: 'How to take it' })).getByText(/Left out here/)).toBeTruthy();
  });
  it('offers a label for another form, and does not show it as the answer', () => {
    const refresh = vi.fn(async () => undefined);
    show(S.form, { compact: true, live: { canRefresh: true, refresh } });
    expect(say()).toContain('No US label was found for Mirelline as nasal spray. The labels found are for tablets, which is not the same.');
    fireEvent.click(screen.getByRole('button', { name: 'Mirelle, tablets' }));
    expect(refresh).toHaveBeenLastCalledWith(expect.objectContaining({ medicines: [expect.objectContaining({ medicine: 'mirelline nasal spray', label: 'sample-mirelle' })] }));
  });
});

describe('help before anything else', () => {
  it.each([true, false])('is the whole card when no medicine is known (compact: %s)', (compact) => {
    show(S.help, { compact });
    expect(screen.getByRole('link', { name: 'Call 911' }).getAttribute('href')).toBe('tel:911');
    expect(screen.getByRole('link', { name: /Poison Help/ }).getAttribute('href')).toBe('tel:18002221222');
    expect(say()).toContain('what was taken, how much and when');
    expect(say()).not.toMatch(/on your list|Keep what you take/);
  });
  it('survives a card that was saved without its lists', () => {
    for (const compact of [true, false]) {
      show({ checkedAt: S.plain.checkedAt, country: 'US' } as MedicineLeafletArtifact, { compact });
      show({ checkedAt: S.plain.checkedAt, country: 'US', medicines: [{ asked: 'x', name: 'Xyl', state: 'missed' }] } as unknown as MedicineLeafletArtifact, { compact });
      expect(say()).toContain('did not answer for Xyl');
      cleanup();
    }
  });
  it('says that a very long boxed warning goes on', () => {
    const label = S.plain.medicines[0].labels[0];
    show({ ...S.plain, medicines: [{ ...S.plain.medicines[0], labels: [{ ...label, parts: label.parts.map((p) => (p.id === 'boxed' ? { ...p, texts: p.texts.map((t) => ({ ...t, cut: true })) } : p)) }] }] });
    expect(within(screen.getByRole('region', { name: 'Boxed warning' })).getByText(/The warning goes on in/)).toBeTruthy();
  });
});

describe('several medicines', () => {
  it('quotes both labels word for word, each with its label and date', () => {
    show(S.pair, { compact: true });
    const quotes = [...document.querySelectorAll('blockquote')].map((q) => q.textContent);
    expect(quotes).toHaveLength(2);
    expect(quotes[0]).toContain('taking corvarin or any other blood thinning (anticoagulant) drug');
    expect(quotes[0]).toContain(dayWords(S.pair.medicines[0].labels[0].date!));
  });
  it('says that silence is not safety', () => {
    show(S.silent, { compact: true });
    expect(say()).toContain('Neither label mentions the other in the parts read here. That does not mean it is safe. Ask a pharmacist.');
  });
  it('does not call an unread label a silent one', () => {
    show(S.half, { compact: true });
    expect(say()).toContain('No label was read for Osterly Forte, so this pair is not checked.');
    expect(say()).not.toContain('Neither label mentions');
  });
  it('opens a pair, and says so when labels are silent about it', () => {
    show(S.several);
    fireEvent.click(screen.getByRole('button', { name: /^Corvanta and Mirelle/ }));
    expect(within(screen.getByRole('region', { name: 'What the labels say about each other' })).getByText(/Neither label mentions the other/)).toBeTruthy();
  });
  it('adds one, refuses a sentence, and takes one out', () => {
    const refresh = vi.fn(async () => undefined);
    show(S.pair, { live: { canRefresh: true, refresh } });
    const field = screen.getByLabelText('Add another to compare');
    fireEvent.change(field, { target: { value: 'is it safe with wine and cheese' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add it' }));
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toContain('Type a name only');
    fireEvent.change(field, { target: { value: 'Mirelle' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add it' }));
    expect(refresh).toHaveBeenLastCalledWith(expect.objectContaining({ medicines: [expect.objectContaining({ medicine: 'Zolprin' }), expect.objectContaining({ medicine: 'Corvanta' }), { medicine: 'Mirelle' }], mine: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Take Zolprin out' }));
    expect(refresh).toHaveBeenLastCalledWith(expect.objectContaining({ medicines: [expect.objectContaining({ medicine: 'Corvanta' })] }));
  });
});

describe('one label in full', () => {
  it('turns to a part, and says what the label leaves out', () => {
    show(S.plain);
    fireEvent.click(screen.getByRole('button', { name: /^What it is for/ }));
    expect(screen.getByRole('region', { name: 'What it is for' })).toBeTruthy();
  });
  it('finds a word in both versions, and does not read silence as a no', () => {
    show(S.one);
    const field = screen.getByRole('searchbox');
    fireEvent.change(field, { target: { value: 'kidney' } });
    expect(within(screen.getByRole('region', { name: 'Find a word' })).getAllByText('kidney', { selector: 'mark' }).length).toBeGreaterThan(1);
    fireEvent.change(field, { target: { value: 'grapefruit' } });
    expect(screen.getAllByText(/Not in the parts of the label we get\. .*does not mean it is safe/).length).toBe(2);
  });
  it('changes to the prescription label', () => {
    show(S.one);
    fireEvent.click(screen.getByRole('radio', { name: 'Prescription' }));
    expect(say()).toContain('Zolprofen 600 mg tablets, prescription');
    expect(say()).toContain(`Label from ${dayWords(S.one.medicines[0].labels[1].date!)}`);
  });
  it('shows the number for another country', () => {
    show(S.plain);
    fireEvent.change(screen.getByLabelText('Emergency number for'), { target: { value: 'GB' } });
    expect(screen.getAllByRole('link', { name: '999' }).length).toBeGreaterThan(0);
    expect(screen.queryByRole('link', { name: '911' })).toBeNull();
  });
  it('asks for the shortage list only when it is pressed', () => {
    const refresh = vi.fn(async () => undefined);
    show(S.plain, { live: { canRefresh: true, refresh } });
    expect(refresh).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Is it in short supply?' }));
    expect(refresh).toHaveBeenCalledWith(expect.objectContaining({ shortage: true }));
  });
});

describe('no label', () => {
  it('offers the names that are spelled like it', () => {
    const refresh = vi.fn(async () => undefined);
    show(S.none, { live: { canRefresh: true, refresh } });
    expect(say()).toContain('No US label has the name');
    expect(say()).toContain('National Library of Medicine, which does not endorse this app');
    fireEvent.click(screen.getByRole('button', { name: 'Zolprin' }));
    expect(refresh).toHaveBeenLastCalledWith(expect.objectContaining({ medicines: [{ medicine: 'zolprin' }] }));
    fireEvent.change(screen.getByLabelText('Look up another name'), { target: { value: 'Mirelle' } });
    fireEvent.click(screen.getByRole('button', { name: 'Look it up' }));
    expect(refresh).toHaveBeenLastCalledWith(expect.objectContaining({ medicines: [{ medicine: 'Mirelle' }] }));
  });
  it('says that the source did not answer, and asks again on a press', () => {
    const refresh = vi.fn(async () => undefined);
    show(S.missed, { compact: true, live: { canRefresh: true, refresh } });
    expect(say()).toContain('did not answer');
    fireEvent.click(screen.getByRole('button', { name: 'Ask again' }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it('keeps what it has when asking again fails', () => {
    show(S.plain, { live: { canRefresh: true, error: 'x', retry: async () => undefined } });
    expect(say()).toContain('What is here is from before.');
    expect(say()).toContain('Corvanta');
  });
});

describe('the person\u2019s own list', () => {
  it('keeps a medicine on this device, once, with an Undo', async () => {
    show(S.plain, { compact: true });
    fireEvent.click(await screen.findByRole('button', { name: 'Keep on my list' }));
    await waitFor(() => expect(list()).toHaveLength(1));
    expect(list()![0]).toMatchObject({ name: 'Corvanta', kind: 'rx', ingredients: ['corvarin'] });
    expect(screen.queryByRole('button', { name: 'Keep on my list' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(list() ?? []).toHaveLength(0));
  });
  it('sends names and versions when labels are compared, and never the notes', async () => {
    const refresh = vi.fn(async (_patch?: Record<string, unknown>) => undefined);
    await act(async () => { own([{ name: 'Zolprin', kind: 'otc', note: 'after the operation' }, { name: 'Corvanta', kind: 'rx', ingredients: ['corvarin'] }, { name: 'Mirelle' }]); });
    show(S.mine, { live: { canRefresh: true, refresh } });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Mirelle' }));
    fireEvent.click(screen.getByRole('button', { name: 'Compare 2 labels' }));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh.mock.calls[0][0]).toMatchObject({ medicines: [{ medicine: 'Zolprin', version: 'otc' }, { medicine: 'Corvanta', version: 'rx' }] });
    expect(JSON.stringify(refresh.mock.calls[0][0])).not.toMatch(/operation|corvarin/);
  });
  it('writes a note, takes one off, and says when two hold the same thing', async () => {
    await act(async () => { own([{ name: 'Zolprin', ingredients: ['zolprofen'] }, { name: 'Zolprin PM', ingredients: ['zolprofen', 'doxamine'] }]); });
    show(S.mine);
    expect(await screen.findByText('Zolprin and Zolprin PM both have zolprofen in them. Ask a pharmacist.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add a note to Zolprin' }));
    fireEvent.change(screen.getByLabelText('Your own note'), { target: { value: 'mornings' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(list()![0].note).toBe('mornings'));
    fireEvent.click(screen.getByRole('button', { name: 'Take Zolprin PM off your list' }));
    await waitFor(() => expect(list()).toHaveLength(1));
  });
});
