// @vitest-environment node
// Files from the web kept on this device: opened again without a connection, inside one budget, and never by somebody else.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEVICE_CACHE_BYTES, deviceStore } from '../library/deviceStore';
import { forgetLibraryOf, setLibraryOwner } from '../library/owner';
import { fileStore, KEEP_FILE_BYTES } from './fileStore';

const URL_A = 'https://books.example.org/a.pdf';
const file = (words: string): Blob => new Blob([words], { type: 'application/pdf' });
/** A file that only says how large it is. */
const large = (size: number): Blob => Object.defineProperty(file('x'), 'size', { value: size }) as Blob;
let n = 0;

describe('fileStore', () => {
  beforeEach(() => {
    n += 1;
    setLibraryOwner(`person-${n}`);
  });

  it('gives what an address gave the last time', async () => {
    expect(await fileStore.byLink(URL_A)).toBeNull();
    await fileStore.keep('k1', file('one'), { name: 'a.pdf', url: URL_A });
    const kept = await fileStore.byLink(URL_A);
    expect(kept).toMatchObject({ key: 'k1', name: 'a.pdf' });
    expect(await kept!.blob.text()).toBe('one');
    expect(kept!.blob.type).toBe('application/pdf');
    // The address gives something new: that is what opens.
    await fileStore.keep('k2', file('two'), { name: 'a.pdf', url: URL_A });
    expect((await fileStore.byLink(URL_A))!.key).toBe('k2');
    await fileStore.forgetLink(URL_A);
    expect(await fileStore.byLink(URL_A)).toBeNull();
  });

  it('writes made at once do not lose each other', async () => {
    await Promise.all(Array.from({ length: 12 }, (_, i) => fileStore.keep(`k${i}`, file(String(i)), { name: `${i}.pdf`, url: `https://x.example/${i}` })));
    for (let i = 0; i < 12; i += 1) expect((await fileStore.byLink(`https://x.example/${i}`))?.key).toBe(`k${i}`);
  });

  it('lets the file opened longest ago go when the room is used up, and never a book kept only here', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const owner = `person-${n}`;
      await deviceStore.putFile(owner, 'own-book', { blob: large(DEVICE_CACHE_BYTES), compression: 'none' }, true);
      for (let i = 0; i < 6; i += 1) {
        vi.setSystemTime(1_000_000 + i * 1000);
        await fileStore.keep(`k${i}`, large(55 * 1024 * 1024), { name: `${i}.pdf`, url: `https://x.example/${i}` });
      }
      expect(await fileStore.byLink('https://x.example/0')).toBeNull();
      expect(await fileStore.byLink('https://x.example/5')).not.toBeNull();
      expect(await deviceStore.hasFile(owner, 'own-book')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not keep one very large file at the cost of all the others', async () => {
    await fileStore.keep('k1', large(KEEP_FILE_BYTES + 1), { name: 'a.pdf', url: URL_A });
    expect(await fileStore.byLink(URL_A)).toBeNull();
  });

  it('keeps a file that came with a message under its key alone', async () => {
    await fileStore.keep('k9', file('large'), { name: 'plan.pdf' });
    expect(await (await fileStore.get('k9'))!.text()).toBe('large');
  });

  it('is empty for another person, and after a sign-out', async () => {
    await fileStore.keep('k1', file('mine'), { name: 'a.pdf', url: URL_A });
    setLibraryOwner('somebody-else');
    expect(await fileStore.byLink(URL_A)).toBeNull();
    expect(await fileStore.get('k1')).toBeNull();
    setLibraryOwner(`person-${n}`);
    expect(await fileStore.byLink(URL_A)).not.toBeNull();
    // What contexts/AuthContext.tsx does when an account leaves, by its own choice or because it was deleted.
    await forgetLibraryOf(`person-${n}`);
    expect(await fileStore.byLink(URL_A)).toBeNull();
    expect(await fileStore.get('k1')).toBeNull();
  });
});
