// @vitest-environment node
/**
 * Sleepability guard (fx-sleep; CLAUDE.md "Keep it sleepable", docs/infrastructure/COST_RUNBOOK.md §2.0).
 *
 * The backend container sleeps 15 minutes after the last request and bills only while awake. One open tab that calls
 * /api on a timer keeps it awake all day: the studio's revision poll (every 45-60 s) and the private art renewal (every
 * ~4.5 min) did exactly that. This fails on a TIMER CHAIN under components/ or services/ whose callback reaches an /api
 * call (tests/config/sleepability.ts says precisely what counts): a setInterval, or a setTimeout that re-arms itself
 * (directly, or as a React effect whose dependencies the timer's own answer changes), that reaches apiClient,
 * `fetch('/api…')` / buildApiUrl, or a function a scanned module exports that does, or a hook's timer that calls a
 * parameter some caller feeds with such a function.
 *
 * A one-shot debounce, a stream's idle watchdog, an event listener and a read on focus or visibility are not chains.
 *
 * ALLOWLIST pinned the chains that existed, per file, with the reason each still ran; it only shrinks, and since dr-resume it
 * is empty: any chain fails. Refresh-on-focus (services/resume.ts onReturn) and a push channel are the ways out; never a
 * longer interval.
 */
import { rmSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_ROOT, listScannedFiles, REAL_TREE_TIMEOUT, tempTree } from './classLists';
import { analyzeSleepability, type SleepHit } from './sleepability';

/** Where a timer chain is looked for. */
const TIMER_ROOTS = ['components', 'services'];
/** Where exported functions are followed (a chain may reach /api through an import). */
const MODULE_ROOTS = ['components', 'services', 'contexts', 'hooks', 'lib', 'App.tsx'];

/**
 * Today's chains to /api, per file: how many, and why it still runs. Only shrinks, and it is empty (dr-resume): the outage
 * status re-reads on a return and on Check now, the consoles read on a return and on Refresh, telemetry flushes only what
 * a capture armed, and the last one-shot follow-ups depend on the one fact that schedules them. A new chain fails here;
 * a read on focus or visibility (the resume coordinator's onReturn) or a stream is the way, never an interval.
 */
export const ALLOWLIST: Record<string, { count: number; reason: string }> = {};

const scan = (root = APP_ROOT) => {
  const moduleFiles = listScannedFiles({ roots: MODULE_ROOTS, root });
  const timerFiles = listScannedFiles({ roots: TIMER_ROOTS, root });
  return analyzeSleepability(root, moduleFiles, timerFiles);
};

const describeHit = (h: SleepHit) => `${h.file}:${h.line} ${h.timer} in ${h.within} (${h.loop}) reaches ${h.via}`;

const APP_FILES: Record<string, string> = {
  'services/apiClient.ts': `export const get = async (path: string) => fetch(path); export const post = async (path: string, body: unknown) => fetch(path, { body: JSON.stringify(body) });`,
  'components/x/studioApi.ts': [
    "import { get, post } from '../../services/apiClient';",
    'export async function loadRevision(id: string) { return get(`/projects/${id}/revision`); }',
    'export const signUrls = (id: string, paths: string[]) => post(`/projects/${id}/urls`, { paths });',
    'export const shape = (n: number) => n * 2;'
  ].join('\n')
};
/** The hits in a small app tree whose extra files are `files`. */
const hitsIn = (files: Record<string, string>) => {
  const root = tempTree({ ...APP_FILES, ...files });
  try {
    return scan(root).hits.map((h) => `${h.file}:${h.timer}:${h.via}`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

describe('what counts as a timer chain to /api', () => {
  it('the studio revision poll this package removed: schedule() → setTimeout(check) → check() → schedule(), via an alias', () => {
    expect(
      hitsIn({
        'components/x/useThing.ts': `import { loadRevision } from './studioApi';
export function useThing(deps: { read?: typeof loadRevision }) {
  const read = deps.read ?? loadRevision;
  let timer: ReturnType<typeof setTimeout>;
  const schedule = () => { timer = setTimeout(check, 45_000); };
  const check = async () => { try { await read('p'); } finally { schedule(); } };
  schedule();
  return () => clearTimeout(timer);
}`
      })
    ).toEqual(['components/x/useThing.ts:setTimeout:loadRevision']);
  });

  it('the private art renewal this package removed: a hook re-arming a timer that calls a callback a caller feeds with /api', () => {
    expect(
      hitsIn({
        'components/x/useRenewal.ts': `import { useEffect, useRef } from 'react';
export function useRenewal(entries: Record<string, number>, renew: (paths: string[]) => void) {
  const callbacks = useRef({ renew });
  callbacks.current = { renew };
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function schedule() { timer = setTimeout(schedule, 270_000); callbacks.current.renew(Object.keys(entries)); }
    schedule();
    return () => clearTimeout(timer);
  }, [entries]);
}`,
        'components/x/Viewer.tsx': `import { useRenewal } from './useRenewal';
import { signUrls } from './studioApi';
export const Viewer = ({ urls }: { urls: Record<string, number> }) => { useRenewal(urls, (due) => void signUrls('p', due)); return null; };`
      })
    ).toEqual(['components/x/useRenewal.ts:setTimeout:renew ← components/x/Viewer.tsx:3 (signUrls)']);
  });

  it('the usual React poll: a one-shot setTimeout in an effect that its own answer runs again (useState or useReducer)', () => {
    expect(
      hitsIn({
        'components/x/Poll.tsx': `import { useCallback, useEffect, useReducer, useState } from 'react';
import { loadRevision } from './studioApi';
export const Poll = () => {
  const [data, setData] = useState<unknown>(null);
  const load = useCallback(async () => setData(await loadRevision('p')), []);
  useEffect(() => { const t = setTimeout(() => void load(), 30_000); return () => clearTimeout(t); }, [data, load]);
  return null;
};
export const Watch = () => {
  const [state, dispatch] = useReducer((s: { n: number }, n: number) => ({ n }), { n: 0 });
  useEffect(() => { const t = setTimeout(async () => dispatch(Number(await loadRevision('p'))), 8_000); return () => clearTimeout(t); }, [state.n]);
  return null;
};`
      })
    ).toEqual(['components/x/Poll.tsx:setTimeout:loadRevision', 'components/x/Poll.tsx:setTimeout:loadRevision']);
  });

  it('not the React poll: a debounce in an effect re-armed by what the person types, and a timer whose answer the effect does not depend on', () => {
    expect(
      hitsIn({
        'components/x/Search.tsx': `import { useEffect, useState } from 'react';
import { loadRevision } from './studioApi';
export const Search = ({ query }: { query: string }) => {
  const [results, setResults] = useState<unknown>(null);
  const [draft, setDraft] = useState('');
  useEffect(() => { const t = setTimeout(async () => setResults(await loadRevision(query + draft)), 300); return () => clearTimeout(t); }, [query, draft]);
  return results ? null : <input value={draft} onChange={(e) => setDraft(e.target.value)} />;
};`
      })
    ).toEqual([]);
  });

  it('a setInterval that fetches /api, a namespace import, and a dynamic import are chains', () => {
    expect(
      hitsIn({
        'components/x/A.tsx': `export const A = () => { setInterval(() => void fetch('/api/ping'), 600_000); return null; };`,
        'components/x/B.ts': `import * as api from './studioApi';
export const start = () => window.setInterval(() => void api.loadRevision('p'), 60_000);`,
        'services/c.ts': `export const start = () => setInterval(async () => { const { signUrls } = await import('../components/x/studioApi'); await signUrls('p', []); }, 30_000);`
      })
    ).toEqual(['components/x/A.tsx:setInterval:fetch(\'/api/ping\')', 'components/x/B.ts:setInterval:api.loadRevision', "services/c.ts:setInterval:signUrls (import('../components/x/studioApi'))"]);
  });

  it('not chains: a debounce, a retry sleep, an idle watchdog, a clock tick, a read on focus, and a name shadowed by a parameter', () => {
    expect(
      hitsIn({
        'components/x/Quiet.tsx': `import { loadRevision, signUrls, shape } from './studioApi';
let pending: ReturnType<typeof setTimeout> | null = null;
export const requestSign = (paths: string[]) => { if (!pending) pending = setTimeout(() => { pending = null; void signUrls('p', paths); }, 600); };
export async function withRetry() { for (let i = 0; i < 3; i += 1) { try { return await loadRevision('p'); } catch { await new Promise((r) => setTimeout(r, 2000)); } } }
export function watch(ctrl: AbortController) { let t: ReturnType<typeof setTimeout>; const arm = () => { clearTimeout(t); t = setTimeout(() => ctrl.abort(), 45_000); }; arm(); return arm; }
export const Clock = () => { setInterval(() => shape(1), 1000); return null; };
export const onFocus = () => window.addEventListener('focus', () => void loadRevision('p'));
const helper = (loadRevision: () => void) => { const tick = () => { loadRevision(); setTimeout(tick, 1000); }; tick(); };
export const local = () => helper(() => undefined);`
      })
    ).toEqual([]);
  });
});

describe('sleepability guard: no /api call on a timer', () => {
  it(
    'the real tree: every timer chain that reaches /api is pinned, and the pins only shrink',
    () => {
      const { hits } = scan();
      const byFile = new Map<string, SleepHit[]>();
      for (const h of hits) byFile.set(h.file, [...(byFile.get(h.file) ?? []), h]);
      const problems: string[] = [];
      for (const [file, list] of byFile) {
        const pin = ALLOWLIST[file];
        if (!pin) problems.push(`new timer chain to /api (use a read on focus/visibility, or a stream): ${list.map(describeHit).join('; ')}`);
        else if (list.length > pin.count) problems.push(`${file}: ${list.length} chains to /api, pinned ${pin.count}: ${list.map(describeHit).join('; ')}`);
        else if (list.length < pin.count) problems.push(`${file}: ${list.length} chains to /api now, pinned ${pin.count}. Lower the pin (it only shrinks).`);
      }
      for (const file of Object.keys(ALLOWLIST)) {
        if (!byFile.has(file)) problems.push(`${file}: no chain to /api any more. Remove its pin (it only shrinks).`);
      }
      expect(problems).toEqual([]);
    },
    REAL_TREE_TIMEOUT
  );
});
