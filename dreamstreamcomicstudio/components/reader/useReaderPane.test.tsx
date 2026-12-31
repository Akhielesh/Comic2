// @vitest-environment jsdom
// The reader is code of its own that comes with the first file. When it does not come, the next try is a real one, and the
// words say what helps.
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpenFile, OpenRequest } from '../../services/reader/types';
import { readerStore } from './readerStore';
import { useReaderPane } from './useReaderPane';

const net = vi.hoisted(() => ({ down: false, asked: 0, reload: vi.fn() }));
vi.mock('../../services/lazyImportWithRetry', async (original) => {
  const { lazy } = await import('react');
  return {
    ...(await original<object>()),
    lazyImportWithRetry: (load: () => Promise<{ default: React.ComponentType }>) =>
      lazy(async () => {
        net.asked += 1;
        if (net.down) throw new TypeError('Failed to fetch dynamically imported module: /assets/ReaderWindow.js');
        return load();
      })
  };
});
vi.mock('../../services/newVersion', () => ({ loadPageAgain: net.reload }));
vi.mock('./ReaderWindow', () => ({ ReaderWindow: () => <p>The file</p> }));
vi.mock('../../services/reader/source', () => ({
  readyFile: async (request: OpenRequest): Promise<OpenFile> => ({ key: request.name, name: request.name, mime: '', size: 1, blob: new Blob(['x']), kind: 'text', source: request.source, request })
}));
const { openInReader } = await import('../../services/reader/openFile');

const Page: React.FC = () => <>{useReaderPane({ wide: true, inChat: true, elsewhere: false, touch: false, taken: false, onOpened: () => undefined, onShowChat: () => undefined }).node}</>;
const open = (name: string) => act(async () => void (await openInReader({ name, source: { from: 'link', url: `https://example.org/${name}` } })));

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  render(<Page />);
});
afterEach(() => {
  cleanup();
  readerStore.close();
  net.down = false;
  vi.restoreAllMocks();
});

describe('the reader that did not load', () => {
  // One walk: once the code is there it stays there for the page.
  it('is really asked for again, says to load the page again when that does not help, and comes with the network', async () => {
    net.down = true;
    await open('one.txt');
    expect(await screen.findByText('The reader did not load. Check your connection, then try again.')).toBeInTheDocument();
    const before = net.asked;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Load the page again' }));
    expect(net.asked).toBe(before + 1);
    expect(net.reload).toHaveBeenCalledTimes(1);

    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await open('two.txt');
    const again = await screen.findByRole('button', { name: 'Try again' });
    online.mockRestore();
    net.down = false;
    fireEvent.click(again);
    expect(await screen.findByText('The file')).toBeInTheDocument();
  });
});
