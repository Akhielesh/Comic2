// @vitest-environment node
// The library in the browser: signed out it is this device's alone; signed in it follows the account, opens again
// without a connection, and never lets one person's shelf reach another.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryDoc, LibraryHighlight, LibraryResource, ReadingPlace } from '../../shared/library/types';
import { ApiError } from '../apiClient';

const net = vi.hoisted(() => ({
  off: false,
  down: false,
  docs: new Map<string, LibraryDoc>(),
  files: new Map<string, { bytes: Uint8Array; compression: 'none' | 'gzip' }>(),
  calls: [] as string[],
  /** What the server answers a call that starts with this. */
  refuse: new Map<string, { status: number; code?: string }>(),
  /** Calls that start with this wait until it is let go. */
  hold: null as { call: string; go: Promise<void> } | null,
  n: 0
}));

vi.mock('./api', async (importOriginal) => {
  const real = await importOriginal<typeof import('./api')>();
  const { ApiError: Err } = await import('../apiClient');
  const answer = async (call: string) => {
    net.calls.push(call);
    if (net.down) throw new Err('no connection', 0);
    if (net.off) throw new real.LibraryOffError();
    for (const [start, { status, code }] of net.refuse) if (call.startsWith(start)) throw Object.assign(new Err('Take something out, then try again.', status), { code });
    if (net.hold && call.startsWith(net.hold.call)) await net.hold.go;
  };
  const usage = () => ({ usedBytes: [...net.docs.values()].reduce((s, d) => s + (d.storedBytes ?? 0), 0), heldBytes: 0, limitBytes: 1000, maxFileBytes: 500, count: net.docs.size });
  const doc = ({ connected, ...over }: Omit<Partial<LibraryDoc>, 'connected'> & { connected?: boolean }): LibraryDoc => {
    net.n += 1;
    return { id: `a${net.n}`, shelf: 'document', title: 'T', kept: 'account', compression: 'none', addedBy: 'address', highlights: [], tags: [], createdAt: net.n, updatedAt: net.n, ...over, ...(connected ? { connected: true as const } : {}) };
  };
  const api: typeof real.libraryApi = {
    list: async (owner) => (await answer(`list ${owner}`), { ok: true, items: structuredClone([...net.docs.values()]), usage: usage() }) as never,
    save: async (_o, r, w) => {
      await answer(`save ${r.url}`);
      const d = doc(r.licence ? { title: r.title, fileUrl: r.url, kind: 'txt', storedBytes: 5, ...w } : { title: r.title, fileUrl: r.url, kept: 'link', ...w });
      net.docs.set(d.id, d);
      net.files.set(d.id, { bytes: new TextEncoder().encode('words'), compression: 'none' });
      return { outcome: r.licence ? 'kept' : 'link', doc: d, usage: usage(), ...(r.licence ? {} : { why: 'no-licence' }) } as never;
    },
    addFile: async (_o, file, w) => {
      await answer(`addFile ${w.name}`);
      if (net.docs.size > 5) throw Object.assign(new Err('Your library is full.', 409, { why: 'full' }), {});
      const d = doc({ title: w.title ?? w.name, kind: 'txt', storedBytes: file.size, addedBy: 'upload' });
      net.docs.set(d.id, d);
      return { outcome: 'kept', doc: d, usage: usage() } as never;
    },
    link: async (_o, id) => (await answer(`link ${id}`), { url: `https://files.example/${id}`, expiresAt: 0, compression: net.files.get(id)!.compression, mimeType: 'text/plain' }),
    update: async (owner, id, change) => (await answer(`update ${id} ${owner}`), void Object.assign(net.docs.get(id)!, change), {}) as never,
    remove: async (_o, id) => (await answer(`remove ${id}`), net.docs.delete(id), { usage: usage() }) as never,
    toLink: async (_o, id) => (await answer(`toLink ${id}`), Object.assign(net.docs.get(id)!, { kept: 'link', storedBytes: undefined }), { item: structuredClone(net.docs.get(id)!), usage: usage() }) as never,
    place: async (_o, id, place) => (await answer(`place ${id} ${place.at}`), void Object.assign(net.docs.get(id)!, { place }), { kept: true }) as never,
    cover: async (_o, id) => (await answer(`cover ${id}`), { ...net.docs.get(id)!, cover: 'https://files.example/cover' }),
    highlight: async (_o, id, h) => {
      await answer(`highlight ${id} ${h.note ?? ''}`);
      const d = net.docs.get(id)!;
      d.highlights = [...d.highlights.filter((x) => x.id !== h.id), h];
      return {} as never;
    },
    unhighlight: async (_o, id, h) => {
      await answer(`unhighlight ${id}`);
      const d = net.docs.get(id)!;
      d.highlights = d.highlights.filter((x) => x.id !== h);
      return {} as never;
    }
  };
  return { ...real, libraryApi: api };
});

const { library, LibraryError } = await import('./store');
const { deviceStore } = await import('./deviceStore');
const { forgetLibraryOf, setLibraryOwner } = await import('./owner');
const { appStatus } = await import('../appStatus');
const { gzipSync } = await import('node:zlib');

const FREE: LibraryResource = { url: 'https://books.example.org/t.txt', title: 'Tides', licence: { basis: 'open-licence', words: 'CC BY 4.0' } };
let fetched: string[] = [];

beforeEach(async () => {
  Object.assign(net, { off: false, down: false, hold: null, n: 0 });
  net.refuse.clear();
  appStatus.clear();
  net.docs.clear();
  net.files.clear();
  net.calls.length = 0;
  fetched = [];
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(url);
    if (net.down) throw new TypeError('Failed to fetch');
    return new Response(new Uint8Array(net.files.get(url.split('/').pop()!)!.bytes));
  });
  for (const owner of ['guest', 'ann', 'ben']) {
    for (const d of await deviceStore.docs(owner)) await Promise.all([deviceStore.dropDoc(owner, d.id), deviceStore.dropFile(owner, d.id)]);
    for (const c of await deviceStore.changes(owner)) await deviceStore.dropChange(owner, c.id);
  }
  setLibraryOwner('ben');
  setLibraryOwner(null);
  await library.refresh();
});

const signIn = async (who = 'ann') => {
  setLibraryOwner(who);
  await library.ensure();
};

describe('signed out', () => {
  it('keeps a file on this device, and asks the server for nothing', async () => {
    const words = 'the tide comes in. '.repeat(50);
    const out = await library.addFile(new Blob([words]), { name: 'My_tides.txt' });
    expect(out).toMatchObject({ outcome: 'kept', doc: { title: 'My tides', kind: 'txt', kept: 'device', compression: 'gzip', originalBytes: words.length } });
    expect(out.doc.storedBytes).toBeLessThan(200);
    expect(library.state()).toMatchObject({ owner: 'guest', where: 'device', usage: { usedBytes: out.doc.storedBytes, count: 1 } });
    const back = await library.open(out.doc.id);
    expect([await back.text(), back.type]).toEqual([words, 'text/plain']);
    expect((await library.addFile(new Blob([words]), { name: 'again.txt' })).outcome, 'the same file once').toBe('already');
    expect([net.calls, fetched]).toEqual([[], []]);
  });
  it('keeps only the link to something on the web', async () => {
    const out = await library.save(FREE, { addedBy: 'address' });
    expect(out).toMatchObject({ outcome: 'link', doc: { kept: 'link', fileUrl: FREE.url, licence: FREE.licence } });
    await expect(library.open(out.doc.id)).rejects.toMatchObject({ why: 'link-only' });
    expect(net.calls).toEqual([]);
  });
  it('refuses what it cannot hold, in words', async () => {
    await expect(library.addFile(new Blob([Uint8Array.of(0x4d, 0x5a, 0, 0)]), { name: 'a.pdf' })).rejects.toThrow('This kind of file cannot be kept in the library.');
    await expect(library.addFile(new Blob([]), { name: 'a.txt' })).rejects.toBeInstanceOf(LibraryError);
  });
  it('tells an EPUB from a Word document by what is inside', async () => {
    const { default: JSZip } = await import('jszip');
    const epub = new JSZip().file('mimetype', 'application/epub+zip').file('META-INF/container.xml', '<x/>');
    const word = new JSZip().file('word/document.xml', '<x/>');
    const add = async (zip: InstanceType<typeof JSZip>, name: string) => (await library.addFile(new Blob([await zip.generateAsync({ type: 'uint8array' }) as BlobPart]), { name })).doc;
    expect(await add(epub, 'a.zip')).toMatchObject({ kind: 'epub', shelf: 'book' });
    expect(await add(word, 'b.zip')).toMatchObject({ kind: 'docx', shelf: 'document' });
  });
});

describe('signed in', () => {
  it('reads the account once, and again only when it is asked to or old', async () => {
    await signIn();
    await library.ensure();
    await library.ensure();
    expect(net.calls).toEqual(['list ann']);
    await Promise.all([library.refresh(), library.refresh()]);
    expect(net.calls).toEqual(['list ann', 'list ann']);
    expect(library.state()).toMatchObject({ ready: true, where: 'account', behind: false, usage: { limitBytes: 1000 } });
  });

  it('saves, tells whoever listens, and opens again without a connection', async () => {
    await signIn();
    const heard: string[] = [];
    const stop = library.onEvent((e) => heard.push(e.type));
    const { doc } = await library.save(FREE, { addedBy: 'auto', chatId: 'c', turnId: 't' });
    expect(library.get(doc.id)).toMatchObject({ title: 'Tides', chatId: 'c' });
    expect(await (await library.open(doc.id)).text()).toBe('words');
    net.down = true;
    expect(await (await library.open(doc.id)).text()).toBe('words');
    expect(fetched).toHaveLength(1);
    expect(await library.isOffline(doc.id)).toBe(true);
    stop();
    expect(heard).toEqual(['saved']);
  });

  it('unpacks what was packed, and says so when it needs a connection', async () => {
    await signIn();
    const { doc } = await library.save(FREE, { addedBy: 'address' });
    net.files.set(doc.id, { bytes: gzipSync('packed words'), compression: 'gzip' });
    net.down = true;
    await expect(library.open(doc.id)).rejects.toMatchObject({ why: 'offline' });
    net.down = false;
    const seen: number[] = [];
    expect(await (await library.open(doc.id, { onProgress: (p) => seen.push(p) })).text()).toBe('packed words');
    expect(seen.at(-1)).toBe(100);
  });

  it('keeps the place here at once and sends it when the reader closes; a lost connection loses nothing', async () => {
    await signIn();
    const { doc } = await library.save(FREE, { addedBy: 'address' });
    net.calls.length = 0;
    for (let page = 1; page <= 9; page += 1) await library.setPlace(doc.id, { at: `p:${page}`, percent: page * 10, label: `Page ${page}` });
    expect(library.get(doc.id)?.place).toMatchObject({ at: 'p:9', percent: 90 });
    expect(net.calls, 'turning pages sends nothing').toEqual([]);
    net.down = true;
    await library.flush();
    net.down = false;
    await library.refresh();
    expect(net.docs.get(doc.id)?.place).toMatchObject({ at: 'p:9' });
    expect(net.calls.filter((c) => c.startsWith('place'))).toEqual([`place ${doc.id} p:9`, `place ${doc.id} p:9`]);
    await library.setPlace(doc.id, { at: 'p:1', percent: 1, when: 1 });
    expect(library.get(doc.id)?.place?.at, 'an older place does not win').toBe('p:9');
  });

  it('keeps highlights with their note and every chat they were asked in', async () => {
    await signIn();
    const { doc } = await library.save(FREE, { addedBy: 'address' });
    const mark = await library.putHighlight(doc.id, { at: 'c:5', text: 'the moon', hue: 3 });
    await library.putHighlight(doc.id, { ...mark, note: 'why?' });
    await library.linkHighlight(doc.id, mark.id, { chatId: 'c1', turnId: 't1' });
    await library.linkHighlight(doc.id, mark.id, { chatId: 'c1', turnId: 't1' });
    const sent = net.docs.get(doc.id)!.highlights;
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ text: 'the moon', note: 'why?', hue: 3, asked: [{ chatId: 'c1', turnId: 't1' }] });
    net.down = true;
    await library.putHighlight(doc.id, { ...mark, note: 'offline thought' });
    expect(library.get(doc.id)?.highlights[0].note).toBe('offline thought');
    net.down = false;
    await library.refresh();
    expect(net.docs.get(doc.id)!.highlights[0].note, 'sent once there is a connection').toBe('offline thought');
    await library.removeHighlight(doc.id, mark.id);
    expect(net.docs.get(doc.id)!.highlights).toEqual([]);
  });

  describe('a change the server does not take', () => {
    const told = () => appStatus.getSnapshot().events.map((e) => `${e.message} ${e.detail ?? ''}`.trim());
    it('does not keep the others waiting, whatever is wrong with it', async () => {
      await signIn();
      const { doc } = await library.save(FREE, { addedBy: 'address' });
      net.refuse.set(`highlight ${doc.id} bad`, { status: 503 });
      await library.putHighlight(doc.id, { id: '0', at: 'c:1', text: 'x', note: 'bad' });
      await library.putHighlight(doc.id, { id: '1', at: 'c:2', text: 'y', note: 'fine' });
      await library.setPlace(doc.id, { at: 'c:9', percent: 9 });
      await library.flush();
      expect(net.docs.get(doc.id)).toMatchObject({ highlights: [{ note: 'fine' }], place: { at: 'c:9' } });
      expect((await deviceStore.changes('ann')).map((c) => c.id), 'it waits for its next turn').toEqual([`mark:${doc.id}:0`]);
      net.refuse.clear();
      await library.flush();
      expect(net.docs.get(doc.id)!.highlights).toHaveLength(2);
      expect(told()).toEqual([]);
    });
    it('is let go when it can never be saved, and its person hears which and what to do', async () => {
      await signIn();
      const { doc } = await library.save(FREE, { addedBy: 'address' });
      net.refuse.set('highlight', { status: 400, code: 'BAD_WORDS' });
      await library.putHighlight(doc.id, { at: 'c:1', text: 'x' });
      expect(await deviceStore.changes('ann')).toEqual([]);
      expect(told()).toEqual(['A change to "Tides" could not be saved. Take something out, then try again.']);
    });
    it('waits when there is no room for more highlights: said once, and nothing is lost', async () => {
      await signIn();
      const { doc } = await library.save(FREE, { addedBy: 'address' });
      const old = await library.putHighlight(doc.id, { at: 'c:0', text: 'old' });
      net.refuse.set('highlight', { status: 409, code: 'FULL' });
      await library.putHighlight(doc.id, { at: 'c:1', text: 'new' });
      await library.putHighlight(doc.id, { at: 'c:2', text: 'newer' });
      expect(told()).toEqual(['Your newest highlights in "Tides" are on this device only. Take something out, then try again.']);
      await library.refresh();
      expect(library.get(doc.id)!.highlights.map((h) => h.text)).toEqual(['old', 'new', 'newer']);
      await library.removeHighlight(doc.id, old.id);
      expect(net.docs.get(doc.id)!.highlights, 'taking one out still goes through').toEqual([]);
      net.refuse.clear();
      await library.flush();
      expect(net.docs.get(doc.id)!.highlights.map((h) => h.text).sort()).toEqual(['new', 'newer']);
    });
    it('stays when the answer is about the account or the app, not the change', async () => {
      await signIn();
      const { doc } = await library.save(FREE, { addedBy: 'address' });
      for (const [status, code] of [[401, 'UNAUTHENTICATED'], [403, 'NOT_INCLUDED'], [404, undefined], [429, 'RATE_LIMITED']] as const) {
        net.refuse.set('update', { status, code });
        await library.update(doc.id, { title: `Tides ${status}` });
        expect((await deviceStore.changes('ann')).map((c) => c.what), `${status}`).toEqual(['patch']);
      }
      net.refuse.set('update', { status: 404, code: 'NOT_FOUND' });
      await library.flush();
      expect(await deviceStore.changes('ann'), 'the item is gone there').toEqual([]);
    });
  });

  it('a file for a download is plain bytes: a kept web page never opens as a page of this app', async () => {
    const made: Blob[] = [];
    const spy = vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => (made.push(b as Blob), 'blob:x'));
    const { doc } = await library.addFile(new Blob(['<!doctype html><script>steal()</script>']), { name: 'page.html' });
    expect((await library.open(doc.id)).type).toBe('text/html');
    await library.openUrl(doc.id);
    expect(made.map((b) => b.type)).toEqual(['application/octet-stream']);
    expect(await made[0].text()).toContain('steal');
    spy.mockRestore();
  });

  it('renames, removes, and lets a file go while its link stays', async () => {
    await signIn();
    const { doc } = await library.save(FREE, { addedBy: 'address' });
    await library.update(doc.id, { title: 'Tides again', author: 'M. Quill', tags: ['sea'] });
    expect(net.docs.get(doc.id)).toMatchObject({ title: 'Tides again', author: 'M. Quill', tags: ['sea'] });
    await library.open(doc.id);
    await library.keepAsLink(doc.id);
    expect(library.get(doc.id)).toMatchObject({ kept: 'link' });
    expect(library.state().usage.usedBytes).toBe(0);
    expect(await library.isOffline(doc.id)).toBe(false);
    const own = (await library.addFile(new Blob(['mine']), { name: 'mine.txt' })).doc;
    expect(library.canBeLink(own)).toBe(false);
    await expect(library.keepAsLink(own.id)).rejects.toThrow('no link to go back to');
    await library.remove(own.id);
    expect(library.get(own.id)).toBeUndefined();
    net.down = true;
    await expect(library.remove(doc.id), 'nothing disappears here that is still there').rejects.toMatchObject({ why: 'offline' });
    expect(library.get(doc.id)).toBeDefined();
  });

  it('says why a file was refused', async () => {
    await signIn();
    await expect(library.addFile(new Blob([new Uint8Array(600).fill(65)]), { name: 'large.txt' })).rejects.toMatchObject({ why: 'too-big' });
    for (let i = 0; i < 6; i += 1) await library.addFile(new Blob([`n${i}`]), { name: `${i}.txt` });
    await expect(library.addFile(new Blob(['one more']), { name: 'x.txt' })).rejects.toMatchObject({ why: 'full', message: 'Your library is full.' });
  });

  it('falls back to the device while the account cannot keep files, and moves them over when it can', async () => {
    net.off = true;
    await signIn();
    expect(library.state()).toMatchObject({ where: 'device', behind: false });
    const { doc } = await library.addFile(new Blob(['my own notes']), { name: 'notes.txt', title: 'Notes' });
    expect(doc.kept).toBe('device');
    await library.setPlace(doc.id, { at: 'c:3', percent: 30 });
    await library.putHighlight(doc.id, { at: 'c:1', text: 'own' });
    net.off = false;
    await library.refresh();
    expect(library.state().where).toBe('account');
    expect(library.get(doc.id), 'it is still here').toBeDefined();
    const moved = await library.moveToAccount(doc.id);
    expect(library.get(doc.id)).toBeUndefined();
    expect(net.docs.get(moved.doc.id)).toMatchObject({ title: 'Notes', place: { at: 'c:3' }, highlights: [{ text: 'own' }] });
  });

  it('shows what this device last knew when the account cannot be reached', async () => {
    await signIn();
    const { doc } = await library.save(FREE, { addedBy: 'address' });
    setLibraryOwner('ben');
    net.down = true;
    await signIn('ann');
    expect(library.state()).toMatchObject({ behind: true, ready: true });
    expect(library.get(doc.id)?.title).toBe('Tides');
  });
});

describe('one shelf per person', () => {
  it('another account sees nothing of the last one, and an answer that comes late lands nowhere', async () => {
    await signIn();
    await library.save(FREE, { addedBy: 'address' });
    const late = library.save({ ...FREE, url: 'https://books.example.org/late.txt' }, { addedBy: 'address' });
    setLibraryOwner('ben');
    await expect(late).rejects.toMatchObject({ why: 'gone' });
    expect(library.state()).toMatchObject({ owner: 'ben', docs: [] });
    net.docs.clear();
    await library.ensure();
    expect(library.state().docs).toEqual([]);
    expect(net.calls).toContain('list ben');
  });
  it('signing out clears the account from the device, except what is only here', async () => {
    net.off = true;
    await signIn();
    const only = (await library.addFile(new Blob(['only copy']), { name: 'only.txt' })).doc;
    net.off = false;
    await library.refresh();
    const { doc } = await library.save(FREE, { addedBy: 'address' });
    await library.open(doc.id);
    await library.setPlace(doc.id, { at: 'c:2', percent: 40 });
    await forgetLibraryOf('Ann');
    expect((await deviceStore.docs('ann')).map((d) => d.id)).toEqual([only.id]);
    expect(await deviceStore.hasFile('ann', doc.id)).toBe(false);
    expect(await deviceStore.hasFile('ann', only.id)).toBe(true);
    expect((await deviceStore.changes('ann')).map((c) => c.what), 'a place not sent yet waits for its person').toEqual(['place']);
    await deviceStore.dropChange('ann', `place:${doc.id}`);
  });
  it('a shelf still on its way when its person signs out is not written down again', async () => {
    await signIn();
    const { doc } = await library.save(FREE, { addedBy: 'address' });
    let go = () => undefined as void;
    net.hold = { call: 'list', go: new Promise((ok) => (go = ok)) };
    const reading = library.refresh();
    const opening = library.open(doc.id);
    await vi.waitFor(() => expect(net.calls.filter((c) => c === 'list ann')).toHaveLength(2));
    // As contexts/AuthContext.tsx does it: the library forgets first, the session ends later.
    const gone = forgetLibraryOf('ann');
    go();
    await Promise.all([reading, opening, gone]);
    expect(await deviceStore.docs('ann')).toEqual([]);
    expect(await deviceStore.hasFile('ann', doc.id)).toBe(false);
    setLibraryOwner(null);
    net.hold = null;
    await signIn();
    expect((await deviceStore.docs('ann')).map((d) => d.id), 'and it is kept again once they are back').toEqual([doc.id]);
  });
  it('a change made while the account changes stays with its own person', async () => {
    await signIn();
    const { doc } = await library.save(FREE, { addedBy: 'address' });
    const change = library.update(doc.id, { title: 'Mine' });
    setLibraryOwner('ben');
    await expect(change).rejects.toMatchObject({ why: 'gone' });
    expect([library.state().docs, await deviceStore.changes('ben'), await deviceStore.docs('ben')]).toEqual([[], [], []]);
    setLibraryOwner(null);
    await library.ensure();
    const adding = library.addFile(new Blob(['a guest wrote this']), { name: 'guest.txt' });
    await Promise.resolve();
    setLibraryOwner('ben');
    await expect(adding).rejects.toMatchObject({ why: 'gone' });
    await library.ensure();
    expect([library.state().docs.filter((d) => d.kept === 'device'), (await deviceStore.docs('ben')).filter((d) => d.kept === 'device')]).toEqual([[], []]);
  });
  it('names the account a change is for', async () => {
    await signIn();
    const { doc } = await library.save(FREE, { addedBy: 'address' });
    await library.update(doc.id, { title: 'Tides again' });
    expect(net.calls).toContain(`update ${doc.id} ann`);
  });
  it('an item whose file this browser lost stays, with its highlights, until the file is there again', async () => {
    const { doc } = await library.addFile(new Blob(['lost words']), { name: 'lost.txt', title: 'Lost' });
    await library.putHighlight(doc.id, { at: 'c:1', text: 'lost' });
    await library.addFile(new Blob(['found words']), { name: 'found.txt', title: 'Found' });
    await deviceStore.dropFile('guest', doc.id);
    await signIn();
    expect(await library.bringIn()).toEqual({ moved: 1, stayed: 1 });
    expect((await deviceStore.docs('guest')).map((d) => [d.title, d.highlights.length])).toEqual([['Lost', 1]]);
    expect(library.state().fromBefore).toBe(1);
    const again = (await library.addFile(new Blob(['lost words']), { name: 'again.txt' })).doc;
    Object.assign(net.docs.get(again.id)!, { hash: doc.hash });
    await library.refresh();
    expect(await library.bringIn()).toEqual({ moved: 1, stayed: 0 });
    expect(net.docs.get(again.id)!.highlights.map((h) => h.text)).toEqual(['lost']);
    expect(library.state().fromBefore).toBe(0);
  });
  it('adds the tags of what came along to the ones the account has', async () => {
    const { doc } = await library.addFile(new Blob(['sea']), { name: 'sea.txt', title: 'Sea' });
    await library.update(doc.id, { tags: ['Exam', 'sea', ...Array.from({ length: 18 }, (_, i) => `t${i}`)] });
    await signIn();
    const mine = (await library.addFile(new Blob(['sea']), { name: 'sea.txt' })).doc;
    Object.assign(net.docs.get(mine.id)!, { hash: doc.hash, tags: ['exam', 'biology'] });
    await library.refresh();
    await deviceStore.dropFile('guest', doc.id);
    await library.bringIn();
    expect(net.docs.get(mine.id)!.tags.slice(0, 4)).toEqual(['exam', 'biology', 'sea', 't0']);
    expect(net.docs.get(mine.id)!.tags).toHaveLength(20);
  });
  it('what was kept before signing in comes along when its person says so, notes and all', async () => {
    const { doc } = await library.addFile(new Blob(['sea words '.repeat(40)]), { name: 'sea.txt', title: 'Sea' });
    await library.putHighlight(doc.id, { at: 'c:1', text: 'sea' });
    await library.save({ ...FREE, licence: undefined }, { addedBy: 'address' });
    await signIn();
    expect(library.state()).toMatchObject({ docs: [], fromBefore: 2 });
    expect(await library.bringIn()).toEqual({ moved: 2, stayed: 0 });
    expect(library.state().docs.map((d) => [d.title, d.kept]).sort()).toEqual([['Sea', 'account'], ['Tides', 'link']]);
    expect([...net.docs.values()].find((d) => d.title === 'Sea')!.highlights).toHaveLength(1);
    expect(library.state().fromBefore).toBe(0);
    expect(await deviceStore.docs('guest')).toEqual([]);
  });
  it('hands over the list and every highlight as a file', async () => {
    await signIn();
    const { doc } = await library.save(FREE, { addedBy: 'address' });
    await library.putHighlight(doc.id, { at: 'c:1', text: 'kept words' });
    const out = JSON.parse(await (await library.exportList()).text());
    expect(out.items).toHaveLength(1);
    expect(out.items[0]).toMatchObject({ title: 'Tides', fileUrl: FREE.url, highlights: [{ text: 'kept words' }] });
  });
});

it('the server\'s refusals are known by their code, not their status alone', () => {
  expect(new ApiError('x', 409, { why: 'full' }).details).toEqual({ why: 'full' });
  expect<ReadingPlace['percent']>(0).toBe(0);
  expect<LibraryHighlight['hue']>(1).toBe(1);
});
