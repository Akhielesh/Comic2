// Tests only: an account database and storage in memory, with the same rules as server/sql/chat_library_files.sql (which
// has its own test against a real Postgres: server/sql/tests/chat_library_files.test.sql).
import type { FullRow, ItemRow, MarkRow } from './rows.js';

type Json = Record<string, any>;
interface Usage {
  used: number;
  held: number;
  count: number;
  limit: number | null;
}

export const createFakeLibraryDb = () => {
  const items = new Map<string, ItemRow & { owner_id: string }>();
  const marks = new Map<string, MarkRow & { item_id: string; owner_id: string }>();
  const holds = new Map<string, { owner: string; bytes: number; paths: string[]; lapsed: boolean; at?: number }>();
  const usage = new Map<string, Usage>();
  const objects = new Map<string, { bytes: Buffer; type: string }>();
  const fail = {
    upload: null as string | null,
    /** The upload takes too long for the server, and lands after all. */
    lateUpload: false,
    rpc: null as { code?: string; message: string } | null,
    /** This one does its work, and its answer is lost on the way back. */
    answerOf: null as string | null
  };
  const calls: string[] = [];
  let clock = 0;

  const of = (owner: string): Usage => {
    if (!usage.has(owner)) usage.set(owner, { used: 0, held: 0, count: 0, limit: null });
    return usage.get(owner)!;
  };
  const usageJson = (owner: string, limit: number) => ({ used: of(owner).used, held: of(owner).held, count: of(owner).count, limit: of(owner).limit ?? limit });
  const mine = (owner: string) => [...items.values()].filter((i) => i.owner_id === owner);
  const blank = (row: Json, owner: string): ItemRow & { owner_id: string } => {
    const now = new Date(Date.UTC(2026, 0, 1, 0, 0, (clock += 1))).toISOString();
    const nothing = Object.fromEntries(
      ['kind', 'author', 'language', 'page_count', 'object_path', 'cover_path', 'mime_type', 'original_bytes', 'stored_bytes', 'content_hash', 'page_url', 'file_url', 'licence_basis', 'licence_words', 'licence_url', 'licence_source', 'chat_id', 'turn_id', 'place_at', 'place_percent', 'place_label', 'place_when', 'opened_at'].map((k) => [k, null])
    );
    return { ...nothing, compression: 'none', connected: false, tags: [], created_at: now, updated_at: now, ...row, owner_id: owner } as unknown as ItemRow & { owner_id: string };
  };

  const rpc: Record<string, (a: Json) => unknown> = {
    list: (a) => ({
      usage: usageJson(a.p_owner, a.p_limit),
      items: mine(a.p_owner)
        .filter((i) => !a.p_item || i.id === a.p_item)
        .sort((x, y) => y.created_at.localeCompare(x.created_at))
        .map(({ owner_id: _o, ...i }) => ({ ...i, highlights: [...marks.values()].filter((m) => m.item_id === i.id).map(({ item_id: _i, owner_id: _w, ...m }) => m) }) as FullRow)
    }),
    usage_json: (a) => usageJson(a.p_owner, a.p_limit),
    hold: (a) => {
      const u = of(a.p_owner);
      const running = [...holds.values()].filter((h) => h.owner === a.p_owner && !h.lapsed).length;
      const lapsed = [...holds.entries()].filter(([, h]) => h.owner === a.p_owner && h.lapsed && (h.at ?? 0) < Date.now() - 30 * 60_000).map(([hold, h]) => ({ hold, paths: h.paths }));
      const reason = u.count + running >= a.p_max_items ? 'too-many' : u.used + u.held + a.p_bytes > (u.limit ?? a.p_limit) ? 'full' : null;
      if (!reason) {
        holds.set(a.p_hold, { owner: a.p_owner, bytes: a.p_bytes, paths: a.p_paths, lapsed: false, at: Date.now() });
        u.held += a.p_bytes;
      }
      return { ok: !reason, reason, lapsed, usage: usageJson(a.p_owner, a.p_limit) };
    },
    lapse: (a) => {
      const h = holds.get(a.p_hold);
      if (!h || h.owner !== a.p_owner) return false;
      if (!h.lapsed) of(a.p_owner).held -= h.bytes;
      h.lapsed = true;
      return true;
    },
    release: (a) => {
      const h = holds.get(a.p_hold);
      if (!h || h.owner !== a.p_owner) return false;
      holds.delete(a.p_hold);
      if (!h.lapsed) of(a.p_owner).held -= h.bytes;
      return true;
    },
    settle: (a) => {
      const h = holds.get(a.p_hold);
      if (!h || h.owner !== a.p_owner || h.lapsed) return { ok: false, reason: 'hold-gone' };
      if (a.p_item.stored_bytes !== h.bytes || !h.paths.includes(a.p_item.object_path)) throw Object.assign(new Error('not what was held for'), { code: '22023' });
      const u = of(a.p_owner);
      u.held -= h.bytes;
      const same = mine(a.p_owner).find((i) => i.content_hash === a.p_item.content_hash);
      if (same) {
        h.lapsed = true;
        return { ok: true, already: true, id: same.id, left: h.paths };
      }
      const link = items.get(a.p_item.id);
      const left = link?.cover_path && a.p_item.cover_path ? [link.cover_path] : [];
      if (left.length) Object.assign(h, { lapsed: true, paths: left });
      else holds.delete(a.p_hold);
      if (link) {
        const kept = { title: link.title, tags: link.tags, author: link.author ?? a.p_item.author, language: link.language ?? a.p_item.language, added_by: link.added_by };
        items.set(link.id, { ...link, ...a.p_item, ...kept, cover_path: a.p_item.cover_path ?? link.cover_path, kept: 'account' });
      } else {
        items.set(a.p_item.id, blank({ ...a.p_item, kept: 'account' }, a.p_owner));
        u.count += 1;
      }
      u.used += h.bytes;
      return { ok: true, already: false, id: a.p_item.id, left };
    },
    add_link: (a) => {
      const same = mine(a.p_owner).find((i) => [i.file_url, i.page_url].some((x) => x && (x === a.p_item.file_url || x === a.p_item.page_url)));
      if (same) return { ok: true, already: true, id: same.id };
      if (of(a.p_owner).count >= a.p_max_items) return { ok: false, reason: 'too-many' };
      items.set(a.p_item.id, blank({ ...a.p_item, kept: 'link' }, a.p_owner));
      of(a.p_owner).count += 1;
      return { ok: true, already: false, id: a.p_item.id };
    },
    remove: (a) => {
      const i = items.get(a.p_item);
      if (!i || i.owner_id !== a.p_owner) return false;
      items.delete(a.p_item);
      of(a.p_owner).used -= i.stored_bytes ?? 0;
      of(a.p_owner).count -= 1;
      return true;
    },
    to_link: (a) => {
      const i = items.get(a.p_item);
      if (!i || i.owner_id !== a.p_owner || i.kept !== 'account' || !(i.file_url || i.page_url)) return false;
      of(a.p_owner).used -= i.stored_bytes ?? 0;
      Object.assign(i, { kept: 'link', object_path: null, mime_type: null, stored_bytes: null, compression: 'none', content_hash: null });
      return true;
    },
    set_place: (a) => {
      const i = items.get(a.p_item);
      if (!i || i.owner_id !== a.p_owner || (i.place_when && i.place_when >= a.p_when)) return false;
      Object.assign(i, { place_at: a.p_at, place_percent: a.p_percent, place_label: a.p_label, place_when: a.p_when, opened_at: a.p_when });
      return true;
    },
    mark: (a) => {
      const i = items.get(a.p_item);
      if (!i || i.owner_id !== a.p_owner) return { ok: false, reason: 'not-found' };
      if (!marks.has(a.p_mark.id) && [...marks.values()].filter((m) => m.item_id === i.id).length >= a.p_max) return { ok: false, reason: 'too-many' };
      const size = (m: Json) => 300 + [m.body, m.note ?? '', m.at_place, JSON.stringify(m.asked)].reduce((n, t) => n + Buffer.byteLength(t), 0);
      const others = [...marks.values()].filter((m) => m.owner_id === a.p_owner && m.id !== a.p_mark.id).reduce((n, m) => n + size(m), 0);
      if (others + size(a.p_mark) > a.p_max_bytes) return { ok: false, reason: 'full' };
      marks.set(a.p_mark.id, { ...a.p_mark, item_id: i.id, owner_id: a.p_owner });
      return { ok: true };
    }
  };

  const from = (table: string) => {
    const rows = (): Json[] => (table === 'chat_library_items' ? [...items.values()] : [...marks.values()]);
    const tests: ((r: Json) => boolean)[] = [];
    let act = (): Json[] => rows().filter((r) => tests.every((t) => t(r)));
    const q = {
      select: () => q,
      eq: (col: string, v: unknown) => (tests.push((r) => r[col] === v), q),
      order: () => q,
      limit: () => q,
      update: (patch: Json) => {
        const hit = act;
        act = () => hit().map((r) => Object.assign(r, patch));
        return q;
      },
      delete: () => {
        const hit = act;
        act = () => (hit().forEach((r) => (table === 'chat_library_items' ? items : marks).delete(r.id)), []);
        return q;
      },
      then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(fail.rpc ? { data: null, error: fail.rpc } : { data: act(), error: null }).then(ok, bad)
    };
    return q;
  };

  const client = {
    rpc: async (name: string, args: Json) => {
      const short = name.replace('chat_library_', '');
      calls.push(short);
      if (fail.rpc) return { data: null, error: fail.rpc };
      try {
        // Postgres takes no NUL and no half characters: JSON writes both as escapes it refuses.
        if (/\\u(?:0000|d[89a-f][0-9a-f]{2})/i.test(JSON.stringify(args))) return { data: null, error: { code: '22P05', message: 'unsupported Unicode escape sequence' } };
        const data = structuredClone(rpc[short](args));
        if (fail.answerOf !== short) return { data, error: null };
        fail.answerOf = null;
        return { data: null, error: { message: 'fetch failed' } };
      } catch (err) {
        return { data: null, error: err };
      }
    },
    from,
    storage: {
      from: () => ({
        upload: async (path: string, body: Blob | Buffer, opts: { contentType: string; upsert?: boolean }) => {
          calls.push('upload');
          if (fail.upload) return { data: null, error: { message: fail.upload } };
          if (objects.has(path) && !opts.upsert) return { data: null, error: { message: 'exists' } };
          objects.set(path, { bytes: Buffer.isBuffer(body) ? body : Buffer.from(await body.arrayBuffer()), type: opts.contentType });
          if (fail.lateUpload) throw Object.assign(new Error('library upload timed out'), { timeout: true });
          return { data: { path }, error: null };
        },
        remove: async (paths: string[]) => (paths.forEach((p) => objects.delete(p)), { data: [], error: null }),
        createSignedUrl: async (path: string, seconds: number) => ({ data: { signedUrl: `https://files.example/${path}?for=${seconds}` }, error: null }),
        createSignedUrls: async (paths: string[], seconds: number) => ({ data: paths.map((path) => ({ path, signedUrl: `https://files.example/${path}?for=${seconds}` })), error: null })
      })
    }
  };
  return { client, items, marks, holds, usage, objects, fail, calls, of };
};
