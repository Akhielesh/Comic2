// The studio's runs as the iPhone app hears them (bridge v2 `run.state`) and the one notification ask (`notify.ask`):
// a picture run's started / progress / settled with needsYou and a Stop, a redraw that never revives an older run, a
// run across a reload, a cover run, cast pictures left out, a Table read recording, a translation; the ask after the
// first approved run and never for a direct paid step, a free plan or work already running, remembered per account.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicDoc, Gate, RenderTarget, WorkPlan } from '../../../shared/comic/doc';
import { editionProgress } from '../../../shared/comic/i18n';
import { makeSampleDoc, SAMPLE_NOW } from '../board/__fixtures__/sampleDoc';
import { teluguEdition } from '../export/__fixtures__/books';
import type { StreamInfo } from '../studioReducer';
import {
  NOTIFY_ASK_KEY,
  approvedRunStarted,
  askToNotifyOnce,
  createApprovalWatch,
  liveRunsOf,
  readAskRecord,
  reportRuns,
  resetAppRunsForTests
} from './appRuns';

const COMIC = '0f8e1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b';
const T = SAMPLE_NOW;
const NOW = T + 60_000;
type Told = Record<string, unknown>;

/** The sample comic with nothing drawing and no conversation: pages 1-6 planned, nothing queued. */
const quiet = (mutate?: (d: ComicDoc) => void): ComicDoc =>
  makeSampleDoc((d) => {
    d.id = COMIC;
    d.conversation = [];
    for (const p of d.pages) p.render = { status: 'none', history: [] };
    d.cover.render = { status: 'none', history: [] };
    d.style.options = [];
    for (const c of d.cast) c.sheet = { status: 'none', history: [] };
    mutate?.(d);
  });
const page = (n: number): RenderTarget => ({ kind: 'page', id: `pg_${n}` });
const setPage = (d: ComicDoc, n: number, status: 'none' | 'queued' | 'rendering' | 'ready' | 'failed', at = T + n) => {
  const p = d.pages.find((x) => x.n === n)!;
  p.render = status === 'ready' ? { status, history: [], asset: { path: `u/p/pages/p${n}-${at}.png`, source: 'generated', at } } : { status, history: [], updatedAt: at };
};
const run = (d: ComicDoc, id: string, targets: RenderTarget[], since = T) => {
  d.conversation.push({ id: `m_${id}`, role: 'assistant', text: 'Drawing.', at: since, cards: [{ type: 'renders', id, targets, label: 'Drawing', since }] });
};
const report = (doc: ComicDoc, streams: Record<string, StreamInfo> = {}, now = NOW) => {
  const sent: Told[] = [];
  reportRuns(COMIC, doc, streams, now, (r) => sent.push({ ...r }));
  return sent;
};
const gate = (status: Gate['status'], action: Gate['action'] = { type: 'render_pages', pageIds: ['pg_1'], quotedUsd: 0.2 } as Gate['action']): Gate => ({
  id: 'gate_1',
  action,
  title: 'Draw page 1',
  summary: '',
  estimateUsd: 0.2,
  imageCount: 1,
  model: 'm',
  createdAt: T,
  status,
  reason: 'policy'
});
const plan = (status: WorkPlan['status'], paid = true): WorkPlan => ({
  id: 'wp_1',
  kind: 'run',
  status,
  createdAt: T,
  steps: [
    { id: 's1', kind: 'plan', label: 'Plan', usd: 0, status: 'todo' },
    { id: 's2', kind: 'pages', label: 'Draw 6 pages', count: 6, usd: paid ? 0.6 : 0, status: 'todo' }
  ]
});

beforeEach(() => {
  resetAppRunsForTests();
  window.localStorage.clear();
});
afterEach(() => {
  resetAppRunsForTests();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('run.state: a picture run', () => {
  it('started once, progress when done or needsYou changes, settled once after a Stop, with its final counts', () => {
    const d0 = quiet((d) => {
      [1, 2, 3].forEach((n) => setPage(d, n, 'queued'));
      run(d, 'card_a', [page(1), page(2), page(3)]);
    });
    expect(report(d0)).toEqual([{ comicId: COMIC, runId: 'card_a', kind: 'pages', state: 'started', done: 0, total: 3, needsYou: false }]);
    // Nothing changed: nothing said.
    expect(report(d0)).toEqual([]);

    const d1 = structuredClone(d0);
    setPage(d1, 1, 'ready', T + 10);
    setPage(d1, 2, 'rendering');
    expect(report(d1)).toEqual([expect.objectContaining({ runId: 'card_a', state: 'progress', done: 1, total: 3, needsYou: false })]);

    // A question for the person while it draws: the comic needs them.
    const d2 = structuredClone(d1);
    d2.gate = gate('open');
    expect(report(d2)).toEqual([expect.objectContaining({ state: 'progress', done: 1, needsYou: true })]);

    // Stop: page 2 lands, page 3 is put back (never drawn, so not done).
    const d3 = structuredClone(d2);
    d3.gate = gate('declined');
    setPage(d3, 2, 'ready', T + 20);
    setPage(d3, 3, 'none');
    expect(report(d3)).toEqual([{ comicId: COMIC, runId: 'card_a', kind: 'pages', state: 'settled', done: 2, total: 3, needsYou: false }]);
    expect(report(d3)).toEqual([]);
  });

  it('a failed picture is done; a picture put back from before the run is kept, not drawn by it, and still done', () => {
    const d = quiet((x) => {
      setPage(x, 1, 'failed');
      setPage(x, 2, 'ready', T - 5000);
      setPage(x, 3, 'rendering');
      run(x, 'card_a', [page(1), page(2), page(3)]);
    });
    expect(report(d)).toEqual([expect.objectContaining({ state: 'started', done: 2, total: 3 })]);
  });

  it('a later redraw of a page is its own run; the older run is never revived', () => {
    const d0 = quiet((d) => {
      [1, 2].forEach((n) => setPage(d, n, 'ready', T + n));
      run(d, 'card_a', [page(1), page(2)]);
    });
    expect(report(d0)).toEqual([]);
    const d1 = structuredClone(d0);
    setPage(d1, 1, 'queued');
    run(d1, 'card_b', [page(1)], T + 100);
    expect(report(d1)).toEqual([expect.objectContaining({ runId: 'card_b', state: 'started', done: 0, total: 1 })]);
  });

  it('a run that outlived the page is started again after a reload, with its counts so far', () => {
    const live = quiet((d) => {
      setPage(d, 1, 'ready', T + 1);
      setPage(d, 2, 'ready', T + 2);
      setPage(d, 3, 'rendering');
      run(d, 'card_a', [page(1), page(2), page(3)]);
    });
    expect(report(live)).toEqual([expect.objectContaining({ runId: 'card_a', state: 'started', done: 2, total: 3 })]);
    // A reload: the page forgets; the first fresh read shows the run still going.
    resetAppRunsForTests();
    expect(report(live)).toEqual([expect.objectContaining({ runId: 'card_a', state: 'started', done: 2, total: 3 })]);
  });

  it('a run the page told and that ended while the comic was closed is settled when it is opened again (one memory per comic)', () => {
    const live = quiet((d) => {
      setPage(d, 1, 'rendering');
      run(d, 'card_a', [page(1)]);
    });
    report(live);
    const done = structuredClone(live);
    setPage(done, 1, 'ready', T + 50);
    expect(report(done)).toEqual([expect.objectContaining({ state: 'settled', done: 1, total: 1 })]);
  });

  it('a cover run is `cover`; cast pictures alone are no run; a page deleted from the run leaves its count', () => {
    const cover = quiet((d) => {
      d.cover.render = { status: 'rendering', history: [] };
      run(d, 'card_c', [{ kind: 'cover' }]);
    });
    expect(liveRunsOf(cover, {}, NOW, COMIC)).toEqual([{ runId: 'card_c', kind: 'cover', done: 0, total: 1 }]);
    const sheets = quiet((d) => {
      d.cast[0].sheet = { status: 'rendering', history: [] };
      run(d, 'card_s', [{ kind: 'sheet', id: d.cast[0].id }]);
    });
    expect(liveRunsOf(sheets, {}, NOW, COMIC)).toEqual([]);
    const gone = quiet((d) => {
      setPage(d, 1, 'rendering');
      run(d, 'card_a', [page(1), { kind: 'page', id: 'pg_deleted' }, { kind: 'cover' }]);
    });
    expect(liveRunsOf(gone, {}, NOW, COMIC)).toEqual([{ runId: 'card_a', kind: 'pages', done: 0, total: 2 }]);
  });
});

describe('run.state: a Table read recording and a translation', () => {
  it('a recording counts its lines (done and failed), and settles with its last counts once its run is gone', () => {
    const rec = (done: number, failed = 0, leaseUntil = NOW + 30_000) =>
      quiet((d) => {
        d.tableRead = { cast: {}, editions: { en: { clips: {}, run: { total: 40, done, failed, leaseUntil } } } };
      });
    expect(report(rec(0))).toEqual([{ comicId: COMIC, runId: 'table_read:en', kind: 'table_read', state: 'started', done: 0, total: 40, needsYou: false }]);
    expect(report(rec(10, 2))).toEqual([expect.objectContaining({ state: 'progress', done: 12, total: 40 })]);
    expect(report(quiet((d) => (d.tableRead = { cast: {}, editions: { en: { clips: {} } } })))).toEqual([
      expect.objectContaining({ runId: 'table_read:en', state: 'settled', done: 12, total: 40 })
    ]);
    // A lease that ran out is no recording.
    resetAppRunsForTests();
    expect(report(rec(5, 0, NOW - 1))).toEqual([]);
  });

  it('a translation runs while its stream is open, counting the lines of the languages it works on', () => {
    const doc = quiet((d) => {
      const te = teluguEdition();
      te.lines = Object.fromEntries(Object.entries(te.lines).slice(0, 1));
      d.i18n = { editions: { te }, glossary: [] };
    });
    const progress = editionProgress(doc, 'te');
    expect(progress.done).toBeLessThan(progress.total);
    const streams: Record<string, StreamInfo> = { stream_tr: { id: 'stream_tr', kind: 'action', actionType: 'translate', startedAt: T } };
    expect(report(doc, streams)).toEqual([
      { comicId: COMIC, runId: 'translate:stream_tr', kind: 'translate', state: 'started', done: progress.done, total: progress.total, needsYou: false }
    ]);
    // Another kind of action stream is no translation; the stream closing settles it.
    expect(report(doc, { ...streams, stream_x: { id: 'stream_x', kind: 'action', actionType: 'render_pages', startedAt: T } })).toEqual([]);
    expect(report(doc, {})).toEqual([expect.objectContaining({ runId: 'translate:stream_tr', state: 'settled', done: progress.done })]);
  });

  it('an approved translate gate’s stream is a translation of the gate’s languages; an open one is not yet', () => {
    const withGate = (status: Gate['status']) =>
      quiet((d) => {
        d.i18n = { editions: { te: teluguEdition() }, glossary: [] };
        d.gate = gate(status, { type: 'translate', languages: ['te'], quotedUsd: 0.01 } as Gate['action']);
      });
    const streams: Record<string, StreamInfo> = { stream_g: { id: 'stream_g', kind: 'action', actionType: 'approve_gate', startedAt: T } };
    expect(report(withGate('open'), streams)).toEqual([]);
    const te = editionProgress(withGate('approved'), 'te');
    expect(report(withGate('approved'), streams)).toEqual([expect.objectContaining({ runId: 'translate:stream_g', kind: 'translate', done: te.done, total: te.total })]);
  });

  it('a plan of work held for the person (a checkpoint) needs them; their own Stop does not', () => {
    const held = quiet((d) => {
      setPage(d, 1, 'rendering');
      run(d, 'card_a', [page(1)]);
      d.workPlan = { ...plan('paused'), stop: { reason: 'checkpoint', at: T } };
    });
    expect(report(held)).toEqual([expect.objectContaining({ needsYou: true })]);
    resetAppRunsForTests();
    const stopped = structuredClone(held);
    stopped.workPlan = { ...plan('paused'), stop: { reason: 'stopped', at: T } };
    expect(report(stopped)).toEqual([expect.objectContaining({ needsYou: false })]);
  });
});

describe('notify.ask: after the first approved run', () => {
  const opts = { now: NOW, streamsOpen: true, translating: false };

  it('a plan of work approved (proposed → running) with a paid row starts it; a free plan, a running plan at load and a second look do not', () => {
    const watch = createApprovalWatch();
    expect(approvedRunStarted(watch, quiet((d) => (d.workPlan = plan('running'))), opts)).toBe(false);
    const free = createApprovalWatch();
    approvedRunStarted(free, quiet((d) => (d.workPlan = plan('proposed', false))), opts);
    expect(approvedRunStarted(free, quiet((d) => (d.workPlan = plan('running', false))), opts)).toBe(false);
    const paid = createApprovalWatch();
    approvedRunStarted(paid, quiet((d) => (d.workPlan = plan('proposed'))), opts);
    expect(approvedRunStarted(paid, quiet((d) => (d.workPlan = plan('running'))), opts)).toBe(true);
    expect(approvedRunStarted(paid, quiet((d) => (d.workPlan = plan('running'))), opts)).toBe(false);
  });

  it('a spend gate approved counts once its work shows; a gate put back (the spend never started) or a direct paid step never does', () => {
    const watch = createApprovalWatch();
    approvedRunStarted(watch, quiet((d) => (d.gate = gate('open'))), opts);
    expect(approvedRunStarted(watch, quiet((d) => (d.gate = gate('approved'))), opts)).toBe(false);
    expect(approvedRunStarted(watch, quiet((d) => ((d.gate = gate('approved')), setPage(d, 1, 'queued'))), opts)).toBe(true);

    const back = createApprovalWatch();
    approvedRunStarted(back, quiet((d) => (d.gate = gate('open'))), opts);
    approvedRunStarted(back, quiet((d) => (d.gate = gate('approved'))), opts);
    approvedRunStarted(back, quiet((d) => (d.gate = gate('open'))), opts);
    // Later, a direct redraw (no Approve) draws: not an approved run.
    expect(approvedRunStarted(back, quiet((d) => ((d.gate = gate('open')), setPage(d, 2, 'queued'))), opts)).toBe(false);

    const direct = createApprovalWatch();
    approvedRunStarted(direct, quiet(), opts);
    expect(approvedRunStarted(direct, quiet((d) => setPage(d, 1, 'queued')), opts)).toBe(false);

    // Approved, but its stream ended with nothing drawing: the watch ends.
    const ended = createApprovalWatch();
    approvedRunStarted(ended, quiet((d) => (d.gate = gate('open'))), opts);
    approvedRunStarted(ended, quiet((d) => (d.gate = gate('approved'))), { ...opts, streamsOpen: false });
    expect(approvedRunStarted(ended, quiet((d) => ((d.gate = gate('approved')), setPage(d, 1, 'queued'))), opts)).toBe(false);
  });

  it('a Table read recording starting is an approved run (it is only made after its Approve)', () => {
    const watch = createApprovalWatch();
    approvedRunStarted(watch, quiet(), opts);
    expect(approvedRunStarted(watch, quiet((d) => (d.tableRead = { cast: {}, editions: { en: { clips: {}, run: { total: 4, done: 0, failed: 0, leaseUntil: NOW + 1000 } } } })), opts)).toBe(true);
  });

  it('asked once per account: Notify me, an earlier answer or denied end it; Not now allows one more, then never', async () => {
    const yes = vi.fn(async () => 'success');
    await askToNotifyOnce('acct_a', yes);
    await askToNotifyOnce('acct_a', yes);
    expect(yes).toHaveBeenCalledTimes(1);
    expect(readAskRecord('acct_a')).toEqual({ asks: 1, done: true });

    const notNow = vi.fn(async () => 'cancelled');
    await askToNotifyOnce('acct_b', notNow);
    await askToNotifyOnce('acct_b', notNow);
    await askToNotifyOnce('acct_b', notNow);
    expect(notNow).toHaveBeenCalledTimes(2);

    for (const answer of ['unavailable', 'denied']) {
      const ask = vi.fn(async () => answer);
      await askToNotifyOnce(`acct_${answer}`, ask);
      await askToNotifyOnce(`acct_${answer}`, ask);
      expect(ask).toHaveBeenCalledTimes(1);
    }
    // Another account on this device is asked on its own.
    const other = vi.fn(async () => 'success');
    await askToNotifyOnce('acct_c', other);
    expect(other).toHaveBeenCalledTimes(1);
  });

  it('counted before it goes (a page that ends mid-ask never asks twice for it); skipped puts the count back; one at a time', async () => {
    let answer: (v: string) => void = () => undefined;
    const pending = vi.fn(() => new Promise<string>((resolve) => (answer = resolve)));
    const first = askToNotifyOnce('acct_a', pending);
    expect(readAskRecord('acct_a')).toEqual({ asks: 1, done: false });
    await askToNotifyOnce('acct_a', pending);
    expect(pending).toHaveBeenCalledTimes(1);
    answer('success');
    await first;

    const skipped = vi.fn(async () => 'skipped');
    await askToNotifyOnce('acct_s', skipped);
    expect(window.localStorage.getItem(NOTIFY_ASK_KEY + 'acct_s')).toBe(JSON.stringify({ asks: 0, done: false }));

    // No account, or a device that cannot keep the count: never asked.
    const never = vi.fn(async () => 'success');
    await askToNotifyOnce('', never);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    await askToNotifyOnce('acct_blocked', never);
    expect(never).not.toHaveBeenCalled();
  });
});
