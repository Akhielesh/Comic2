import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { resetDatasetsForTests, listDatasets, createDataset, loadDatasets } from '../../../../services/board/datasets';
import { ToastHost } from '../../../ds';
import { ImportSheet } from './ImportSheet';
import { decodeText, readFileText } from './readFile';

const BANK = 'Date,Description,Amount\n10/14/2026,SQ *BLUE BOTTLE OAKLAND CA,-4.75\n10/15/2026,NETFLIX.COM,-15.49\n10/16/2026,PAYROLL ACME,2900.00\nTotal,,2879.76\n';
const open = (props: Partial<React.ComponentProps<typeof ImportSheet>> = {}) => {
  const onDone = vi.fn();
  const onClose = vi.fn();
  render(<><ImportSheet open boardId={null} onClose={onClose} onDone={onDone} {...props} /><ToastHost /></>);
  return { onDone, onClose };
};
const paste = (text: string) => fireEvent.paste(screen.getByLabelText('Paste here'), { clipboardData: { getData: () => text, files: [] } });

describe('ImportSheet', () => {
  const calls = vi.fn();
  beforeEach(async () => {
    localStorage.clear();
    resetDatasetsForTests();
    await loadDatasets();
    calls.mockReset();
    vi.stubGlobal('fetch', calls);
    vi.stubGlobal('XMLHttpRequest', calls);
    Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: calls });
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('shows what a paste holds, adds it, and sends nothing', async () => {
    const { onDone, onClose } = open();
    paste(BANK);
    expect(await screen.findByText(/3 rows/)).toBeTruthy();
    expect(screen.getByText('Blue Bottle')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /1 line left out/ }));
    expect(screen.getByText(/Line 5: Total/)).toBeTruthy();
    expect(listDatasets('ledger')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Add 3' }));
    const [money] = listDatasets('ledger');
    expect(money.data.tx.map((t) => t.amount).sort((a, b) => a - b)).toEqual([-15.49, -4.75, 2900]);
    expect(onDone).toHaveBeenCalledWith(money.id, 'ledger');
    expect(onClose).toHaveBeenCalled();
    expect(calls).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(listDatasets('ledger')).toHaveLength(0));
  });

  it('sends the text only when the AI read is pressed, and marks what the text does not say', async () => {
    calls.mockResolvedValue(new Response(JSON.stringify({ read: { kind: 'trip', stops: [{ date: '2027-01-09', title: 'Boat to the island' }, { date: '2027-01-12', title: 'Opera tickets' }] } }), { status: 200, headers: { 'content-type': 'application/json' } }));
    open({ kind: 'trip' });
    paste('Mum says the boat to the island goes on the ninth\nsee you there, bring a coat and the good camera');
    const ask = await screen.findByRole('button', { name: 'Read it with AI' });
    expect(screen.getByText('Read on this device. The file itself is never sent.')).toBeTruthy();
    expect(calls).not.toHaveBeenCalled();
    fireEvent.click(ask);
    expect(await screen.findByText('This text was sent to be read with AI.')).toBeTruthy();
    expect((await screen.findAllByText('Check this')).length).toBe(2);
    expect(screen.getByRole('button', { name: 'Nothing picked' })).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: /Boat to the island/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add 1' }));
    expect(listDatasets('trip')[0].data.stops.map((s) => s.title)).toEqual(['Boat to the island']);
  });

  it('never offers the AI read for a bank file', async () => {
    open({ kind: 'trip' });
    paste(BANK);
    await screen.findByText(/3 rows/);
    fireEvent.change(screen.getByLabelText('What this is'), { target: { value: 'trip' } });
    expect(screen.queryByRole('button', { name: 'Read it with AI' })).toBeNull();
  });

  it('says a second time that the same file is already there', async () => {
    open();
    paste(BANK);
    fireEvent.click(await screen.findByRole('button', { name: 'Add 3' }));
    cleanup();
    open();
    paste(BANK);
    const done = await screen.findByRole('button', { name: 'All there already' });
    expect((done as HTMLButtonElement).disabled).toBe(true);
    expect(listDatasets('ledger')[0].data.tx).toHaveLength(3);
  });

  it('leaves out a row the person unticks', async () => {
    open();
    paste(BANK);
    fireEvent.click(await screen.findByRole('checkbox', { name: /Netflix/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add 2' }));
    expect(listDatasets('ledger')[0].data.tx).toHaveLength(2);
  });

  it('asks which day comes first when the file does not say', async () => {
    open();
    paste('Date,Description,Amount\n03/04/2026,Bakery,-4.00\n05/04/2026,Books,-9.00\n');
    fireEvent.click(await screen.findByRole('radio', { name: '3 April' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add 2' }));
    expect(listDatasets('ledger')[0].data.tx.map((t) => t.date).sort()).toEqual(['2026-04-03', '2026-04-05']);
  });

  it('starts a second trip instead of mixing it into one at another time', async () => {
    createDataset('trip', { title: 'Lisbon', data: { destination: 'Lisbon', start: '2026-05-01', end: '2026-05-05', homeCurrency: 'USD', stops: [{ id: 'a', date: '2026-05-01', title: 'Tram', kind: 'train' }], packing: [], expenses: [] } });
    open({ kind: 'trip', initialText: 'Oslo trip\nMon 5 Oct 2026 09:10 Flight SK 460 to Oslo, confirmation QW12ER\nTue 6 Oct 2026 10:00 Museum\n' });
    const into = (await screen.findByLabelText('Add to')) as HTMLSelectElement;
    expect(into.value).toBe('new');
    fireEvent.click(screen.getByRole('button', { name: /^Add \d/ }));
    expect(listDatasets('trip').map((t) => t.title).sort()).toEqual(expect.arrayContaining(['Lisbon']));
    expect(listDatasets('trip')).toHaveLength(2);
    expect(listDatasets('trip').find((t) => t.title === 'Lisbon')!.data.stops).toHaveLength(1);
  });

  it('says what to do with a PDF or a spreadsheet', async () => {
    open({ initialFile: new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], 'statement.pdf') });
    expect((await screen.findByRole('alert')).textContent).toMatch(/copy, and paste it here/);
    expect((await readFileText(new File([new Uint8Array([0x50, 0x4b, 3, 4, 5])], 'a.xlsx'))).ok).toBe(false);
  });

  it('reads older encodings', () => {
    expect(decodeText(new Uint8Array([0x43, 0x61, 0x66, 0xe9]))).toBe('Caf\u00e9');
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x41, 0, 0x42, 0]))).toBe('AB');
    expect(decodeText(new TextEncoder().encode('Caf\u00e9'))).toBe('Caf\u00e9');
  });
});
