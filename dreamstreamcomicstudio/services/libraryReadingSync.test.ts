import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createReadingRecorder, readingSettings } from './libraryReadingSync';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('./supabase', () => ({ supabase: { rpc } }));
const slug = 'Story000000000001';
const enabled = { enabled: true, epoch: 'epoch-1', reads: [] };
const result = (data: unknown) => ({ data, error: null });
beforeEach(() => rpc.mockReset());

describe('private reading sync', () => {
  it('requires consent and never sends covers or out-of-range positions', async () => {
    rpc.mockResolvedValue(result({ ...enabled, enabled: false, epoch: null }));
    const recorder = createReadingRecorder('member', slug);
    await recorder.record(0, 5);
    await recorder.record(6, 5);
    expect(rpc).not.toHaveBeenCalled();
    await recorder.record(2, 5);
    await recorder.record(3, 5);
    expect(rpc.mock.calls.map((c) => c[1])).toEqual([{ p_owner: 'member', p_action: 'get', p_epoch: null }]);
  });
  it('restores versioned progress and never revives an old epoch after another device clears or disables sync', async () => {
    rpc
      .mockResolvedValueOnce(
        result({ ...enabled, reads: [{ slug, page: 2, lastPage: 5, at: Date.now(), revision: 7 }] })
      )
      .mockResolvedValueOnce(result({ saved: true, revision: 8 }))
      .mockResolvedValueOnce(result({ saved: false }));
    const reader = createReadingRecorder('member', slug);
    await reader.record(2, 5);
    await reader.record(3, 5);
    await reader.record(4, 5);
    await reader.record(5, 5);
    expect(rpc.mock.calls.map((c) => [c[1].p_action, c[1].p_revision])).toEqual([
      ['get', undefined],
      ['save', 7],
      ['save', 8]
    ]);
    expect(rpc.mock.calls[1][1]).toEqual({
      p_owner: 'member',
      p_action: 'save',
      p_slug: slug,
      p_page: 3,
      p_last_page: 5,
      p_revision: 7,
      p_epoch: 'epoch-1'
    });
    expect(JSON.stringify(localStorage)).not.toContain(slug);
  });
  it('coalesces overlapping turns into the latest known page and closes pending writes on identity change', async () => {
    let resolve!: (value: ReturnType<typeof result>) => void;
    rpc
      .mockReturnValueOnce(
        new Promise((r) => {
          resolve = r;
        })
      )
      .mockResolvedValueOnce(result({ saved: true, revision: 1 }));
    const reader = createReadingRecorder('member', slug);
    const first = reader.record(1, 5);
    await reader.record(3, 5);
    await vi.waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    resolve(result(enabled));
    await first;
    expect(rpc.mock.calls[1][1].p_page).toBe(3);
    reader.close();
    await reader.record(4, 5);
    expect(rpc).toHaveBeenCalledTimes(2);
    rpc.mockClear();
    rpc.mockReturnValueOnce(
      new Promise((r) => {
        resolve = r;
      })
    );
    const another = createReadingRecorder('different', slug);
    const pending = another.record(2, 5);
    await vi.waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
    another.close();
    resolve(result(enabled));
    await pending;
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  // A Studio Original before the account can save one (comic_reader_library_originals.sql not applied): the place goes
  // to keepUnsaved, under the epoch the account just confirmed, and never without consent or once the account saved it.
  describe('places the account cannot save', () => {
    const original = 'DSOriginalTree001';
    it('with sync off nothing is kept anywhere', async () => {
      rpc.mockResolvedValue(result({ enabled: false, epoch: 'epoch-off', reads: [] }));
      const keepUnsaved = vi.fn();
      const recorder = createReadingRecorder('member', original, { keepUnsaved });
      await recorder.record(2, 15);
      await recorder.record(3, 15);
      expect(keepUnsaved).not.toHaveBeenCalled();
      expect(rpc).toHaveBeenCalledTimes(1);
    });
    it('a book the account never held and cannot save is kept under the confirmed epoch, with no further saves', async () => {
      rpc.mockResolvedValueOnce(result(enabled)).mockResolvedValueOnce(result({ saved: false }));
      const keepUnsaved = vi.fn();
      const recorder = createReadingRecorder('member', original, { keepUnsaved });
      await recorder.record(2, 15);
      await recorder.record(3, 15);
      expect(keepUnsaved.mock.calls).toEqual([
        [{ page: 2, lastPage: 15 }, 'epoch-1'],
        [{ page: 3, lastPage: 15 }, 'epoch-1']
      ]);
      expect(rpc.mock.calls.map((c) => c[1].p_action)).toEqual(['get', 'save']);
      recorder.close();
      await recorder.record(4, 15);
      expect(keepUnsaved).toHaveBeenCalledTimes(2);
    });
    it('a turn made while the first save is in flight is kept too, in order', async () => {
      let answer!: (value: ReturnType<typeof result>) => void;
      rpc.mockResolvedValueOnce(result(enabled)).mockReturnValueOnce(new Promise((r) => { answer = r; }));
      const keepUnsaved = vi.fn();
      const recorder = createReadingRecorder('member', original, { keepUnsaved });
      const first = recorder.record(2, 15);
      await vi.waitFor(() => expect(rpc).toHaveBeenCalledTimes(2));
      await recorder.record(5, 15);
      answer(result({ saved: false }));
      await first;
      expect(keepUnsaved.mock.calls.map((c) => c[0].page)).toEqual([2, 5]);
    });
    it('a refusal for a book the account holds or already saved is a conflict: it stops, keeping nothing', async () => {
      rpc
        .mockResolvedValueOnce(result({ ...enabled, reads: [{ slug: original, page: 2, lastPage: 15, at: Date.now(), revision: 4 }] }))
        .mockResolvedValueOnce(result({ saved: false }));
      const held = vi.fn();
      const reader = createReadingRecorder('member', original, { keepUnsaved: held });
      await reader.record(3, 15);
      await reader.record(4, 15);
      expect(held).not.toHaveBeenCalled();
      rpc.mockReset();
      rpc
        .mockResolvedValueOnce(result(enabled))
        .mockResolvedValueOnce(result({ saved: true, revision: 1 }))
        .mockResolvedValueOnce(result({ saved: false }));
      const saved = vi.fn();
      const another = createReadingRecorder('member', original, { keepUnsaved: saved });
      await another.record(2, 15);
      await another.record(3, 15);
      await another.record(4, 15);
      expect(saved).not.toHaveBeenCalled();
      expect(rpc).toHaveBeenCalledTimes(3);
    });
    it('without somewhere to keep it, a refused save just stops (a member publication)', async () => {
      rpc.mockResolvedValueOnce(result(enabled)).mockResolvedValueOnce(result({ saved: false }));
      const recorder = createReadingRecorder('member', slug);
      await recorder.record(2, 5);
      await recorder.record(3, 5);
      expect(rpc).toHaveBeenCalledTimes(2);
    });
  });
  it('rejects malformed or inaccessible settings and does not expose unexpected server fields', async () => {
    rpc
      .mockResolvedValueOnce({ data: null, error: { code: '42501' } })
      .mockResolvedValueOnce(result({}))
      .mockResolvedValueOnce(
        result({
          ...enabled,
          reads: [
            { slug: 'bad', at: 1, revision: 2 },
            { slug, page: 2, lastPage: 4, at: 11, revision: 1, extra: 'secret' }
          ]
        })
      );
    await expect(readingSettings('someone')).rejects.toThrow();
    await expect(readingSettings('someone')).rejects.toThrow();
    expect((await readingSettings('member')).reads).toEqual([{ slug, page: 2, lastPage: 4, at: 11, revision: 1 }]);
  });
});
