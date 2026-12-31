// @vitest-environment jsdom
// The gallery's look at the reader: a sample opens in its own box, a file inside a zip opens there too with a way back, and
// nothing is sent to a chat.
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { zipSync } from 'fflate';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { openDesk } from '../../services/reader/askAbout';
import { OPENING_FILE_EVENT } from '../../services/reader/openFile';
import { ToastHost } from '../ds/Toast';
import { SampleWindow } from './SampleWindow';

const blobOf = (bytes: Uint8Array): Blob => new Blob([bytes as BlobPart]);
const words = (s: string): Uint8Array => new TextEncoder().encode(s);

/** The browser of the tests knows no `arrayBuffer`. */
beforeAll(() => {
  Blob.prototype.arrayBuffer ??= function arrayBuffer(this: Blob) {
    return new Promise<ArrayBuffer>((done, fail) => {
      const reader = new FileReader();
      reader.onload = () => done(reader.result as ArrayBuffer);
      reader.onerror = () => fail(reader.error);
      reader.readAsArrayBuffer(this);
    });
  };
});
afterEach(cleanup);

it('opens a sample, a file inside of it, and goes back', async () => {
  const ask = vi.fn();
  const close = openDesk({ ask, showTurn: () => false });
  const outside = vi.fn();
  window.addEventListener(OPENING_FILE_EVENT, outside);
  const onClose = vi.fn();
  render(<><SampleWindow name="trip.zip" make={async () => blobOf(zipSync({ 'note.txt': words('Low water at noon.\n'), 'more/plan.txt': words('Leave early.\n') }))} onClose={onClose} /><ToastHost /></>);
  const tree = await screen.findByRole('tree', { name: 'Files in trip.zip' }, { timeout: 20_000 });
  expect(tree.textContent).toContain('plan.txt');
  fireEvent.click(screen.getByText('note.txt'));
  await screen.findByText(/Low water at noon/, {}, { timeout: 20_000 });
  fireEvent.click(screen.getByRole('button', { name: /^Back/ }));
  await screen.findByRole('tree', { name: 'Files in trip.zip' }, { timeout: 20_000 });
  expect(outside).not.toHaveBeenCalled();
  expect(ask).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Close the reader' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  window.removeEventListener(OPENING_FILE_EVENT, outside);
  close();
});

it('says in the box when a file cannot be opened', async () => {
  render(<SampleWindow name="broken.zip" make={async () => blobOf(words('PK\u0003\u0004 and then nothing at all'))} onClose={() => undefined} />);
  expect(await screen.findByRole('button', { name: 'Close the reader' }, { timeout: 20_000 })).toBeTruthy();
  await waitFor(() => expect(document.body.textContent).toMatch(/damaged|could not|cannot/i), { timeout: 20_000 });
});
