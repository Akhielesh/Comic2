// dr-chatlink: Remember for my next comics (Comic settings), New comic's saved-defaults line, and Chat Settings' list
// with its Comic Studio filter. Synthetic rows only; the API is faked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createEmptyDoc, type ComicDoc } from '../../shared/comic/doc';
import { DEFAULT_CAPS } from '../../shared/comic/capabilities';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), del: vi.fn() }));
vi.mock('../../services/apiClient', async (orig) => ({ ...(await orig<object>()), get: api.get, post: api.post, del: api.del }));

import { RememberDefaults, SavedDefaultsLine, defaultsWords } from './creatorDefaults';
import { SettingsPanel } from './ComicStudio';
import { ServerMemoryList, filterMemories } from '../chat/ServerMemoryList';

const doc = (): ComicDoc => ({
  ...createEmptyDoc('66666666-6666-4666-8666-666666666666', 'Moon Fox', 1),
  style: { status: 'locked', name: 'Ink wash', refs: [], options: [] } as unknown as ComicDoc['style']
});

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
  api.del.mockReset();
});
afterEach(cleanup);

describe('Remember for my next comics', () => {
  it('saves on the tap and says where to see it', async () => {
    api.post.mockResolvedValue({ saved: 2 });
    render(<RememberDefaults doc={doc()} accountId="acct-1" />);
    expect(screen.getByText(/Ink wash/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remember for my next comics' }));
    await waitFor(() => expect(screen.getByText(/Remembered\. See or remove it in Chat Settings/)).toBeTruthy());
    expect(api.post).toHaveBeenCalledWith('/api/comic/projects/66666666-6666-4666-8666-666666666666/remember-defaults', {});
  });

  it('says plainly why when the server refuses (memory off)', async () => {
    api.post.mockRejectedValue(Object.assign(new Error('Memory is off for your account, so your defaults weren’t saved.'), { status: 409 }));
    render(<RememberDefaults doc={doc()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remember for my next comics' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).not.toBe(''));
  });

  it('is not offered to a young creator in Comic settings', () => {
    render(<SettingsPanel doc={doc()} patch={() => undefined} caps={{ ...DEFAULT_CAPS, youngCreator: true }} />);
    expect(screen.queryByRole('button', { name: 'Remember for my next comics' })).toBeNull();
    cleanup();
    render(<SettingsPanel doc={doc()} patch={() => undefined} caps={DEFAULT_CAPS} />);
    expect(screen.getByRole('button', { name: 'Remember for my next comics' })).toBeTruthy();
  });
});

describe('New comic’s saved-defaults line', () => {
  it('names what the next comic starts with, read once, and nothing for a young creator', async () => {
    api.get.mockResolvedValue({ items: [{ kind: 'style', content: 'Comic look: Ink wash' }, { kind: 'preference', content: 'Comic format: storybook · 2:3 pages' }] });
    render(<SavedDefaultsLine accountId="acct-line" young={false} />);
    await waitFor(() => expect(screen.getByText('Ink wash · storybook · 2:3 pages')).toBeTruthy());
    cleanup();
    api.get.mockClear();
    render(<SavedDefaultsLine accountId="acct-young" young />);
    expect(api.get).not.toHaveBeenCalled();
    expect(document.querySelector('[data-saved-defaults]')).toBeNull();
    expect(defaultsWords([])).toBe('');
  });
});

describe('Chat Settings → Memory: Saved in your account', () => {
  const rows = [
    { id: 'm1', product: 'comic_studio', kind: 'style', content: 'Comic look: Ink wash' },
    { id: 'm2', product: 'chat_studio', kind: 'fact', content: 'Prefers short answers' }
  ];

  it('filters to Comic Studio and removes a row', async () => {
    api.get.mockResolvedValue({ enabled: true, memories: rows });
    api.del.mockResolvedValue({ deleted: true });
    render(<ServerMemoryList signedIn />);
    await waitFor(() => expect(screen.getByText('Prefers short answers')).toBeTruthy());
    fireEvent.click(screen.getByRole('radio', { name: 'Comic Studio' }));
    expect(screen.queryByText('Prefers short answers')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Remove “Comic look: Ink wash/ }));
    await waitFor(() => expect(api.del).toHaveBeenCalledWith('/api/chat/memory/m1'));
    expect(screen.getByText(/Nothing saved for Comic Studio/)).toBeTruthy();
    expect(filterMemories(rows, 'all')).toHaveLength(2);
  });

  it('removing a Comic Studio row makes New comic read the defaults afresh (no stale line)', async () => {
    const prefs = () => api.get.mock.calls.filter(([url]) => url === '/api/comic/preferences').length;
    api.get.mockImplementation(async (url: string) =>
      url === '/api/comic/preferences' ? { items: [{ kind: 'style', content: 'Comic look: Ink wash' }] } : { enabled: true, memories: rows }
    );
    api.del.mockResolvedValue({ deleted: true });
    render(<SavedDefaultsLine accountId="acct-forget" young={false} />);
    await waitFor(() => expect(screen.getByText('Ink wash')).toBeTruthy());
    cleanup();
    // Read once per page session: a second New comic reuses it.
    render(<SavedDefaultsLine accountId="acct-forget" young={false} />);
    await waitFor(() => expect(screen.getByText('Ink wash')).toBeTruthy());
    expect(prefs()).toBe(1);
    cleanup();

    render(<ServerMemoryList signedIn />);
    await waitFor(() => expect(screen.getByText('Prefers short answers')).toBeTruthy());
    // A Chat row does not touch New comic's read; the Comic Studio row does.
    fireEvent.click(screen.getByRole('button', { name: /Remove “Prefers short answers/ }));
    await waitFor(() => expect(api.del).toHaveBeenCalledWith('/api/chat/memory/m2'));
    fireEvent.click(screen.getByRole('button', { name: /Remove “Comic look: Ink wash/ }));
    await waitFor(() => expect(api.del).toHaveBeenCalledWith('/api/chat/memory/m1'));
    cleanup();

    api.get.mockImplementation(async (url: string) => (url === '/api/comic/preferences' ? { items: [] } : { enabled: true, memories: [] }));
    render(<SavedDefaultsLine accountId="acct-forget" young={false} />);
    await waitFor(() => expect(prefs()).toBe(2));
    expect(document.querySelector('[data-saved-defaults]')).toBeNull();
  });
});
