// KID-4: Make my comic's drawings go to the new comic's inbox; the paths come back for the first message, in the tray's
// order, and a drawing that cannot come along is counted, never fatal. Synthetic blobs and a fake upload.
import { describe, expect, it, vi } from 'vitest';
import type { PreparedImage } from '../refs/downscale';
import { uploadDrawingsToInbox, type UploadRef } from './uploadDrawings';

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
