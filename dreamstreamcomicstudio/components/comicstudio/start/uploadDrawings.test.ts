// KID-4: Make my comic's drawings go to the new comic's inbox; the paths come back for the first message, in the tray's
// order, and a drawing that cannot come along is counted, never fatal. Synthetic blobs and a fake upload.
import { describe, expect, it, vi } from 'vitest';
import type { PreparedImage } from '../refs/downscale';
import { createEmptyDoc, type ComicDoc } from '../../../shared/comic/doc';
import { bringDrawingsToStyle, uploadDrawingsTo, uploadDrawingsToInbox, type DrawingsToStyleDeps, type UploadRef } from './uploadDrawings';

const drawing = (name: string, hash?: string): PreparedImage => ({
  blob: new Blob([name], { type: 'image/webp' }),
  mimeType: 'image/webp',
  w: 800,
  h: 600,
  name,
  bytes: name.length,
  sourceBytes: name.length,
  ...(hash ? { hash } : {})
});

describe('uploadDrawingsToInbox', () => {
  it('uploads each ready drawing to the inbox, with its name and hash, and keeps the order', async () => {
    const upload = vi.fn<UploadRef>(async (_id, _blob, params) => ({ ref: { path: `u/x/inbox/${params.name}` } as never, ops: [], urls: {} }));
    const out = await uploadDrawingsToInbox('proj_1', [drawing('a.webp', 'aaaa'), drawing('b.webp'), drawing('c.webp')], upload);
    expect(out).toEqual({ inboxPaths: ['u/x/inbox/a.webp', 'u/x/inbox/b.webp', 'u/x/inbox/c.webp'], dropped: 0 });
    expect(upload).toHaveBeenCalledTimes(3);
    expect(upload.mock.calls[0][0]).toBe('proj_1');
    expect(upload.mock.calls[0][2]).toEqual({ to: { kind: 'inbox' }, name: 'a.webp', hash: 'aaaa' });
    expect(upload.mock.calls[1][2]).toEqual({ to: { kind: 'inbox' }, name: 'b.webp' });
  });

  it('a refused or failed drawing is left out and counted; an exact copy already there is used once', async () => {
    const upload = vi.fn<UploadRef>(async (_id, _blob, params) => {
      if (params.name === 'blocked.webp') throw Object.assign(new Error('Not allowed'), { code: 'CONTENT_POLICY' });
      if (params.name === 'twin.webp') return { duplicateOf: 'u/x/inbox/a.webp', ops: [], urls: {} };
      if (params.name === 'empty.webp') return { ops: [], urls: {} };
      return { ref: { path: `u/x/inbox/${params.name}` } as never, ops: [], urls: {} };
    });
    const out = await uploadDrawingsToInbox('proj_1', [drawing('a.webp'), drawing('blocked.webp'), drawing('twin.webp'), drawing('empty.webp')], upload);
    expect(out).toEqual({ inboxPaths: ['u/x/inbox/a.webp'], dropped: 2 });
  });

  it('never more than two at once', async () => {
    let running = 0;
    let most = 0;
    const upload = vi.fn<UploadRef>(async (_id, _blob, params) => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 1));
      running -= 1;
      return { ref: { path: `p/${params.name}` } as never, ops: [], urls: {} };
    });
    await uploadDrawingsToInbox(
      'proj_1',
      ['1', '2', '3', '4', '5', '6'].map((n) => drawing(`${n}.webp`)),
      upload
    );
    expect(most).toBe(2);
  });

  it('no drawings, no uploads', async () => {
    const upload = vi.fn<UploadRef>();
    expect(await uploadDrawingsToInbox('proj_1', [], upload)).toEqual({ inboxPaths: [], dropped: 0 });
    expect(upload).not.toHaveBeenCalled();
  });
});

describe('uploadDrawingsTo: the Full New comic form sends its drawings to Style (STY-2)', () => {
  it('the same upload with another destination: each drawing to the new comic\'s Style, in the tray\'s order', async () => {
    const upload = vi.fn<UploadRef>(async (_id, _blob, params) => ({ ref: { path: `u/x/style/${params.name}` } as never, ops: [], urls: {} }));
    const eight = ['1', '2', '3', '4', '5', '6', '7', '8'].map((n) => drawing(`${n}.webp`, `h${n}`));
    const out = await uploadDrawingsTo('proj_1', eight, upload, { kind: 'style' });
    expect(out).toEqual({ paths: eight.map((d) => `u/x/style/${d.name}`), dropped: 0 });
    expect(upload).toHaveBeenCalledTimes(8);
    expect(upload.mock.calls.every(([, , params]) => params.to.kind === 'style')).toBe(true);
    expect(upload.mock.calls[0][2]).toEqual({ to: { kind: 'style' }, name: '1.webp', hash: 'h1' });
  });

  it('a drawing that cannot come along is counted, never fatal', async () => {
    const upload = vi.fn<UploadRef>(async (_id, _blob, params) => {
      if (params.name === 'offline.webp') throw new TypeError('offline');
      return { ref: { path: `u/x/style/${params.name}` } as never, ops: [], urls: {} };
    });
    expect(await uploadDrawingsTo('proj_1', [drawing('a.webp'), drawing('offline.webp')], upload, { kind: 'style' })).toEqual({ paths: ['u/x/style/a.webp'], dropped: 1 });
  });
});

describe('bringDrawingsToStyle: the Full form after the comic exists (STY-2)', () => {
  const created = (drafting: boolean): ComicDoc => {
    const doc = createEmptyDoc('proj_1', 'Untitled comic', 0);
    return drafting ? ({ ...doc, rev: 1, directorDraft: { idea: 'A lighthouse keeper', status: 'ready' } } as ComicDoc) : { ...doc, rev: 1 };
  };
  const toStyle: UploadRef = async (_id, _blob, params) => ({ ref: { path: `u/x/style/${params.name}` } as never, ops: [], urls: {} });
  const deps = (over: Partial<DrawingsToStyleDeps> = {}): DrawingsToStyleDeps & { opened: number } => {
    const out = {
      opened: 0,
      upload: vi.fn(toStyle),
      load: vi.fn(async () => ({ doc: { ...created(true), rev: 3 } })),
      openOnStyle: () => {
        out.opened += 1;
      },
      live: () => true,
      ...over
    };
    return out;
  };

  it('Draft it for me: the drawings go to Style, then the draft starts on the comic as it is now (its new revision)', async () => {
    const d = deps();
    const doc = await bringDrawingsToStyle('proj_1', created(true), [drawing('a.webp'), drawing('b.webp')], true, d);
    expect(d.upload).toHaveBeenCalledTimes(2);
    expect((d.upload as ReturnType<typeof vi.fn>).mock.calls.every(([, , params]) => params.to.kind === 'style')).toBe(true);
    expect(d.load).toHaveBeenCalledExactlyOnceWith('proj_1');
    expect(doc?.rev).toBe(3);
    expect(d.opened).toBe(0);
  });

  it('a failed read of the comic keeps the created copy (the draft then says it could not start; the idea is saved)', async () => {
    const d = deps({ load: vi.fn(async () => Promise.reject(new TypeError('offline'))) });
    const first = created(true);
    expect(await bringDrawingsToStyle('proj_1', first, [drawing('a.webp')], true, d)).toBe(first);
  });

  it('Work step by step: the drawings go to Style and the studio opens on the Style tab; nothing is read again', async () => {
    const d = deps();
    const first = created(false);
    expect(await bringDrawingsToStyle('proj_1', first, [drawing('a.webp')], false, d)).toBe(first);
    expect(d.opened).toBe(1);
    expect(d.load).not.toHaveBeenCalled();
  });

  it('none came along: nothing changes (no read, no Style tab)', async () => {
    const d = deps({ upload: vi.fn(async () => Promise.reject(new TypeError('offline'))) });
    const first = created(true);
    expect(await bringDrawingsToStyle('proj_1', first, [drawing('a.webp')], true, d)).toBe(first);
    expect(d.load).not.toHaveBeenCalled();
    expect(d.opened).toBe(0);
  });

  it('the account changed meanwhile: it stops (null)', async () => {
    const d = deps({ live: () => false });
    expect(await bringDrawingsToStyle('proj_1', created(false), [drawing('a.webp')], false, d)).toBeNull();
    expect(d.opened).toBe(0);
  });
});

// ios2-media: a drawing the iPhone app handed over is acknowledged (bridge v2 media.ack) once it is stored, never before
// and never when the upload failed.
describe('uploadDrawingsTo: the app’s temporary copies', () => {
  it('acks each stored drawing that came from the app, and none that failed', async () => {
    const bridge = await import('../../../services/appBridge');
    bridge.resetAppBridgeForTests();
    const sent: Array<Record<string, unknown>> = [];
    const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const postMessage = vi.fn((m: { id: string; type: string }) => {
      sent.push(m);
      if (m.type === 'bridge.hello') return Promise.resolve({ v: 1, id: m.id, status: 'success', version: 2, actions: ['media.pick', 'media.ack'] });
      if (m.type === 'media.pick') return Promise.resolve({ v: 1, id: m.id, status: 'success', files: [{ name: 'a.png', type: 'image/png', data: PNG, id: 'd-a' }, { name: 'b.png', type: 'image/png', data: PNG, id: 'd-b' }] });
      return Promise.resolve({ v: 1, id: m.id, status: 'success' });
    });
    (window as unknown as { webkit?: unknown }).webkit = { messageHandlers: { dsBridge: { postMessage } } };
    try {
      await bridge.startAppBridge();
      const picked = await bridge.pickImagesFromApp({ source: 'library', max: 2 });
      if (picked.status !== 'picked') throw new Error('expected drawings');
      const ready = picked.files.map((f) => {
        const d = drawing(f.name);
        bridge.carryAppDelivery(f, d);
        return d;
      });
      const upload = vi.fn<UploadRef>(async (_id, _blob, params) => {
        if (params.name === 'b.png') throw new Error('offline');
        return { ref: { path: `u/x/inbox/${params.name}` } as never, ops: [], urls: {} };
      });
      await uploadDrawingsToInbox('proj_1', ready, upload);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(sent.filter((m) => m.type === 'media.ack')).toEqual([expect.objectContaining({ mediaId: 'd-a' })]);
    } finally {
      delete (window as unknown as { webkit?: unknown }).webkit;
      bridge.resetAppBridgeForTests();
    }
  });
});
