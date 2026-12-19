// KID-4 (docs/features/simple-creation.md § Make my comic): the drawings tray New comic's Simple start holds drawings in
// before the comic exists. Up to six, made ready on this device one at a time, each with its state in words; nothing is
// uploaded here. Synthetic files only; the preparation is faked (no canvas in jsdom).
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PrepareError, type PreparedImage } from '../refs/downscale';
import { DUPLICATE_COPY, DrawingTray, FULL_COPY, fullCopy, MAX_DRAWINGS, MAX_FULL_DRAWINGS, NOT_A_PICTURE_COPY, useDrawingTray, type DrawingTrayDeps } from './DrawingTray';

afterEach(cleanup);

const file = (name: string, type = 'image/png', body = name) => new File([body], name, { type });

const prepared = (f: Blob & { name?: string }, hash = `h-${f.name}`): PreparedImage => ({
  blob: f,
  mimeType: f.type,
  w: 800,
  h: 600,
  hash,
  name: f.name || 'drawing.png',
  bytes: f.size,
  sourceBytes: f.size
});

const deps = (over: Partial<DrawingTrayDeps> = {}): DrawingTrayDeps & { revoked: string[] } => {
  const revoked: string[] = [];
  let n = 0;
  return {
    revoked,
    prepare: async (f) => prepared(f),
    reject: async () => null,
    createUrl: () => `blob:drawing-${(n += 1)}`,
    revokeUrl: (url) => revoked.push(url),
    ...over
  };
};

const Harness: React.FC<{ d: DrawingTrayDeps }> = ({ d }) => {
  const tray = useDrawingTray(d);
  return (
    <>
      <DrawingTray tray={tray} />
      <span data-testid="ready">{tray.ready.map((r) => r.name).join(',')}</span>
      <span data-testid="busy">{String(tray.busy)}</span>
    </>
  );
};

const pick = (files: File[]) => {
  const input = document.querySelector<HTMLInputElement>('[data-drawing-input="pick"]')!;
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  fireEvent.change(input);
};

describe('DrawingTray', () => {
  it('a picked drawing reads "Getting ready…", then "Ready" with its picture; nothing else happens', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const d = deps({ prepare: async (f) => (await gate, prepared(f)) });
    render(<Harness d={d} />);
    const add = screen.getByRole('button', { name: 'Add my drawings' });
    expect(add).toHaveAccessibleDescription(`Up to ${MAX_DRAWINGS}, or drop them here`);
    pick([file('bo.png')]);
    const list = await screen.findByRole('list', { name: 'Your drawings' });
    expect(within(list).getByText('Getting ready…')).toBeInTheDocument();
    expect(screen.getByTestId('busy')).toHaveTextContent('true');
    await act(async () => release());
    expect(await within(list).findByText('Ready')).toBeInTheDocument();
    expect(within(list).getByRole('img', { name: 'Drawing 1' })).toHaveAttribute('src', 'blob:drawing-1');
    expect(screen.getByTestId('ready')).toHaveTextContent('bo.png');
    expect(screen.getByTestId('busy')).toHaveTextContent('false');
  });

  it('a drawing that cannot be opened says so, and Try again makes it ready', async () => {
    let fail = true;
    const d = deps({
      prepare: async (f) => {
        if (fail) throw new PrepareError('decode', 'That file couldn’t be opened as an image.');
        return prepared(f);
      }
    });
    render(<Harness d={d} />);
    pick([file('kite.png')]);
    expect(await screen.findByText('Couldn’t add this one')).toBeInTheDocument();
    // Why, in words a sighted creator sees (not only a tooltip or screen-reader text), and Try again carries it too.
    const why = screen.getByText(/^Drawing 1: That file couldn.t be opened as an image\.$/);
    expect(why).toBeVisible();
    expect(why).not.toHaveClass('sr-only');
    expect(screen.getByRole('button', { name: 'Try again, drawing 1' })).toHaveAccessibleDescription(why.textContent ?? '');
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again, drawing 1' }));
    expect(await screen.findByText('Ready')).toBeInTheDocument();
    expect(screen.queryByText(/^Drawing 1:/)).toBeNull();
  });

  it('a file that is too big has no Try again (it would never work)', async () => {
    const d = deps({ reject: async () => 'That photo is over 40 MB — choose a smaller one.' });
    render(<Harness d={d} />);
    pick([file('huge.png')]);
    expect(await screen.findByText('Couldn’t add this one')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Try again/ })).toBeNull();
    expect(screen.getByText('Drawing 1: That photo is over 40 MB — choose a smaller one.')).toBeVisible();
  });

  it('six at most: the rest are left out and said once; Add is off while it is full', async () => {
    render(<Harness d={deps()} />);
    pick(Array.from({ length: MAX_DRAWINGS + 2 }, (_, i) => file(`d${i}.png`)));
    await waitFor(() => expect(screen.getAllByText('Ready')).toHaveLength(MAX_DRAWINGS));
    expect(screen.getByRole('status')).toHaveTextContent(FULL_COPY);
    expect(screen.getByRole('button', { name: 'Add my drawings' })).toBeDisabled();
  });

  it('the Full New comic form\'s tray holds eight (the same tray, its max given); the Simple start keeps six', async () => {
    expect(MAX_FULL_DRAWINGS).toBe(8);
    expect(fullCopy(8)).toBe('Up to 8 drawings. Remove one to add another.');
    render(<Harness d={deps({ max: MAX_FULL_DRAWINGS })} />);
    expect(screen.getByRole('button', { name: 'Add my drawings' })).toHaveAccessibleDescription('Up to 8, or drop them here');
    pick(Array.from({ length: 10 }, (_, i) => file(`f${i}.png`)));
    await waitFor(() => expect(screen.getAllByText('Ready')).toHaveLength(8));
    expect(screen.getByRole('status')).toHaveTextContent(fullCopy(8));
    expect(screen.getByRole('button', { name: 'Add my drawings' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add my drawings' })).toHaveAccessibleDescription('8 is the most');
  });

  it('the same drawing twice comes along once', async () => {
    const d = deps({ prepare: async (f) => prepared(f, 'same-hash') });
    render(<Harness d={d} />);
    pick([file('a.png')]);
    await screen.findByText('Ready');
    pick([file('a-copy.png')]);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(DUPLICATE_COPY));
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('only pictures come along (a dropped text file is left where it was)', async () => {
    render(<Harness d={deps()} />);
    pick([file('notes.txt', 'text/plain'), file('bo.png')]);
    await screen.findByText('Ready');
    expect(screen.getByRole('status')).toHaveTextContent(NOT_A_PICTURE_COPY);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('Remove (a 44 px target) drops the drawing, frees its picture and puts the focus on Add my drawings', async () => {
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 0;
    });
    const d = deps();
    render(<Harness d={d} />);
    pick([file('bo.png'), file('pip.png')]);
    await waitFor(() => expect(screen.getAllByText('Ready')).toHaveLength(2));
    const remove = screen.getByRole('button', { name: 'Remove drawing 1' });
    expect(remove.className).toContain('size-11');
    fireEvent.click(remove);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(d.revoked).toEqual(['blob:drawing-1']);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add my drawings' }));
    expect(screen.getByTestId('ready')).toHaveTextContent('pip.png');
    raf.mockRestore();
  });

  it('a drop of pictures adds them', async () => {
    render(<Harness d={deps()} />);
    const zone = document.querySelector('[data-drawing-tray]')!;
    fireEvent.drop(zone, { dataTransfer: { files: [file('dropped.png')], types: ['Files'] } });
    expect(await screen.findByText('Ready')).toBeInTheDocument();
  });

  it('leaving the page frees every picture it made', async () => {
    const d = deps();
    const { unmount } = render(<Harness d={d} />);
    pick([file('a.png'), file('b.png')]);
    await waitFor(() => expect(screen.getAllByText('Ready')).toHaveLength(2));
    unmount();
    expect(d.revoked.sort()).toEqual(['blob:drawing-1', 'blob:drawing-2']);
  });
});

// IOS-1: inside the DreamStream iOS app, Add my drawings opens the app's own photo picker when it offers one (Studio
// bridge `media.pick`, services/appBridge.ts) and the photos it returns join the tray like picked files; cancelling
// there adds nothing and never opens the file picker. Outside the app (or an app without it) the file picker opens.
describe('DrawingTray inside the DreamStream app', () => {
  const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const install = (pickReply: Record<string, unknown>) => {
    const sent: Array<Record<string, unknown>> = [];
    const postMessage = vi.fn((m: Record<string, unknown> & { id: string; type: string }) => {
      sent.push(m);
      if (m.type === 'bridge.hello') return Promise.resolve({ v: 1, id: m.id, status: 'success', version: 1, actions: ['bridge.hello', 'media.pick'] });
      if (m.type === 'media.pick') return Promise.resolve({ v: 1, id: m.id, ...pickReply });
      return Promise.resolve({ v: 1, id: m.id, status: 'unavailable' });
    });
    (window as unknown as { webkit?: unknown }).webkit = { messageHandlers: { dsBridge: { postMessage } } };
    return sent;
  };
  afterEach(async () => {
    vi.restoreAllMocks();
    delete (window as unknown as { webkit?: unknown }).webkit;
    (await import('../../../services/appBridge')).resetAppBridgeForTests();
  });

  it('asks the app for photos (no more than the room left) and adds what it returns', async () => {
    const bridge = await import('../../../services/appBridge');
    bridge.resetAppBridgeForTests();
    const sent = install({ status: 'success', files: [{ name: 'sketch.png', type: 'image/png', data: PNG_1PX }] });
    await bridge.startAppBridge();
    const click = vi.spyOn(HTMLInputElement.prototype, 'click');
    render(<Harness d={deps()} />);
    fireEvent.click(screen.getByRole('button', { name: /Add my drawings/ }));
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('sketch.png'));
    expect(sent.find((m) => m.type === 'media.pick')).toMatchObject({ source: 'library', max: MAX_DRAWINGS });
    expect(click).not.toHaveBeenCalled();
  });

  it('cancelling in the app adds nothing and opens no file picker', async () => {
    const bridge = await import('../../../services/appBridge');
    bridge.resetAppBridgeForTests();
    const sent = install({ status: 'cancelled' });
    await bridge.startAppBridge();
    const click = vi.spyOn(HTMLInputElement.prototype, 'click');
    render(<Harness d={deps()} />);
    fireEvent.click(screen.getByRole('button', { name: /Add my drawings/ }));
    await waitFor(() => expect(sent.some((m) => m.type === 'media.pick')).toBe(true));
    await act(async () => undefined);
    expect(screen.getByTestId('ready').textContent).toBe('');
    expect(click).not.toHaveBeenCalled();
  });

  it('a picture the app sends that the tray cannot take is named in the notice line, never dropped in silence', async () => {
    const bridge = await import('../../../services/appBridge');
    bridge.resetAppBridgeForTests();
    install({
      status: 'success',
      files: [
        { name: 'sketch.png', type: 'image/png', data: PNG_1PX },
        { name: 'scan.heic', type: 'image/heic', data: PNG_1PX }
      ]
    });
    await bridge.startAppBridge();
    render(<Harness d={deps()} />);
    fireEvent.click(screen.getByRole('button', { name: /Add my drawings/ }));
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('sketch.png'));
    expect(screen.getByRole('status')).toHaveTextContent('That photo couldn’t be opened — choose a JPG, PNG or WebP.');
    cleanup();
    // None it can take: the line alone, and no tile.
    bridge.resetAppBridgeForTests();
    install({ status: 'success', files: [{ name: 'scan.heic', type: 'image/heic', data: PNG_1PX }] });
    await bridge.startAppBridge();
    render(<Harness d={deps()} />);
    fireEvent.click(screen.getByRole('button', { name: /Add my drawings/ }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('That photo couldn’t be opened — choose a JPG, PNG or WebP.'));
    expect(screen.queryByRole('list', { name: 'Your drawings' })).toBeNull();
  });

  it('outside the app the file picker opens in the same tap', () => {
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    render(<Harness d={deps()} />);
    fireEvent.click(screen.getByRole('button', { name: /Add my drawings/ }));
    expect(click).toHaveBeenCalledTimes(1);
  });
});

// ios2-media: with a v2 app, a drawing it handed over keeps its delivery id through the tray (its upload acknowledges
// it), the app's copy is let go when the drawing is taken out on purpose or is already here, and photos the app still
// holds after a reload are offered where they were going.
describe('DrawingTray with a v2 app (media.ack, pending photos)', () => {
  const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const install = (files: Array<Record<string, unknown>>, pendingMedia = 0) => {
    const sent: Array<Record<string, unknown>> = [];
    const postMessage = vi.fn((m: Record<string, unknown> & { id: string; type: string }) => {
      sent.push(m);
      if (m.type === 'bridge.hello') return Promise.resolve({ v: 1, id: m.id, status: 'success', version: 2, actions: ['media.pick', 'media.ack'], pendingMedia });
      if (m.type === 'media.pick') return Promise.resolve({ v: 1, id: m.id, status: 'success', files });
      return Promise.resolve({ v: 1, id: m.id, status: 'success' });
    });
    (window as unknown as { webkit?: unknown }).webkit = { messageHandlers: { dsBridge: { postMessage } } };
    return sent;
  };
  const acks = (sent: Array<Record<string, unknown>>) => sent.filter((m) => m.type === 'media.ack').map((m) => m.mediaId);
  afterEach(async () => {
    vi.restoreAllMocks();
    delete (window as unknown as { webkit?: unknown }).webkit;
    sessionStorage.clear();
    (await import('../../../services/appBridge')).resetAppBridgeForTests();
  });

  it('a drawing from the app reaches Make my comic’s upload with its delivery id; only the stored one is acknowledged', async () => {
    const bridge = await import('../../../services/appBridge');
    const { uploadDrawingsToInbox } = await import('./uploadDrawings');
    bridge.resetAppBridgeForTests();
    const sent = install([
      { name: 'cat.png', type: 'image/png', data: PNG_1PX, id: 'd-cat' },
      { name: 'dog.png', type: 'image/png', data: PNG_1PX, id: 'd-dog' }
    ]);
    await bridge.startAppBridge();
    let tray: ReturnType<typeof useDrawingTray> | null = null;
    const Probe = () => {
      tray = useDrawingTray(deps());
      return <DrawingTray tray={tray} />;
    };
    render(<Probe />);
    fireEvent.click(screen.getByRole('button', { name: /Add my drawings/ }));
    await waitFor(() => expect(tray!.ready.map((r) => r.name)).toEqual(['cat.png', 'dog.png']));
    // Nothing is acknowledged while the drawings only wait in the tray.
    expect(acks(sent)).toEqual([]);
    const upload = vi.fn(async (_id: string, _blob: Blob, params: { name?: string }) => {
      if (params.name === 'dog.png') throw new Error('offline');
      return { ref: { path: `u/x/inbox/${params.name}` } as never, ops: [], urls: {} };
    });
    await uploadDrawingsToInbox('proj_1', tray!.ready, upload as never);
    await act(async () => undefined);
    expect(acks(sent)).toEqual(['d-cat']);
  });

  it('taking a drawing out lets the app’s copy go; the same drawing twice lets the second copy go', async () => {
    const bridge = await import('../../../services/appBridge');
    bridge.resetAppBridgeForTests();
    const sent = install([
      { name: 'cat.png', type: 'image/png', data: PNG_1PX, id: 'd-cat' },
      { name: 'cat-again.png', type: 'image/png', data: PNG_1PX, id: 'd-again' }
    ]);
    await bridge.startAppBridge();
    // Both files are the same picture to the tray (one hash).
    render(<Harness d={deps({ prepare: async (f) => prepared(f, 'same-picture') })} />);
    fireEvent.click(screen.getByRole('button', { name: /Add my drawings/ }));
    await waitFor(() => expect(screen.getByTestId('ready').textContent).toBe('cat.png'));
    await waitFor(() => expect(acks(sent)).toEqual(['d-again']));
    fireEvent.click(screen.getByRole('button', { name: 'Remove drawing 1' }));
    await waitFor(() => expect(acks(sent)).toEqual(['d-again', 'd-cat']));
  });

  it('held photos picked for the tray are offered as drawings; when the tab cannot tell, as the photos picked', async () => {
    const bridge = await import('../../../services/appBridge');
    sessionStorage.setItem('ds.appPickPlace', 'drawings');
    bridge.resetAppBridgeForTests();
    install([], 3);
    await bridge.startAppBridge();
    const first = render(<Harness d={deps()} />);
    expect(await screen.findByRole('group', { name: 'Add your 3 drawings?' })).toBeInTheDocument();
    first.unmount();
    sessionStorage.clear();
    bridge.resetAppBridgeForTests();
    install([], 3);
    await bridge.startAppBridge();
    render(<Harness d={deps()} />);
    expect(await screen.findByRole('group', { name: 'Add the 3 photos you picked?' })).toBeInTheDocument();
  });
});

