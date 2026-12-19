// The studio's runs as the iPhone app hears them (bridge v2 `run.state`) and the one notification ask (`notify.ask`):
// a picture run's started / progress / settled with needsYou and a Stop, a redraw that never revives an older run, a
// run across a reload, a cover run, cast pictures left out, a plan of work's row settling once the plan moves on, a
// Table read recording (its last lines landing with its end), a translation of the languages asked for only; the ask
// after the first approved run and never for a direct paid step ("Do these lines again"), a free plan or work already
// running, remembered per account.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicDoc, Gate, LanguageEdition, RenderTarget, WorkPlan } from '../../../shared/comic/doc';
import { editionProgress, lineSourceHash } from '../../../shared/comic/i18n';
import { makeSampleDoc, SAMPLE_NOW } from '../board/__fixtures__/sampleDoc';
import { teluguEdition } from '../export/__fixtures__/books';
import { studioReducer, type StreamInfo, type StudioState } from '../studioReducer';
import { __resetStudioStreamsForTests, begin, claim, studioStreamKey, subscribe } from './studioStreams';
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
    const streams: Record<string, StreamInfo> = { stream_tr: { id: 'stream_tr', kind: 'action', actionType: 'translate', languages: ['te'], startedAt: T } };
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

  it('a recording whose last lines land with its end (one change, no counts) settles with those lines counted', () => {
    const clip = (path: string) => ({ hash: 'h', path, ms: 900, at: T });
    const live = (clips: Record<string, ReturnType<typeof clip>>, done: number, failed = 0) =>
      quiet((d) => (d.tableRead = { cast: {}, editions: { en: { clips, run: { total: 3, done, failed, leaseUntil: NOW + 30_000 } } } }));
    const ended = (clips: Record<string, ReturnType<typeof clip>>) => quiet((d) => (d.tableRead = { cast: {}, editions: { en: { clips } } }));
    // Three flagged lines recorded again: the run starts at 0 of 3, and the server's final change lands all three.
    expect(report(live({ l1: clip('a/l1-old.wav'), l9: clip('a/l9.wav') }, 0))).toEqual([expect.objectContaining({ state: 'started', done: 0, total: 3 })]);
    expect(report(ended({ l1: clip('a/l1-new.wav'), l2: clip('a/l2.wav'), l3: clip('a/l3.wav'), l9: clip('a/l9.wav') }))).toEqual([
      { comicId: COMIC, runId: 'table_read:en', kind: 'table_read', state: 'settled', done: 3, total: 3, needsYou: false }
    ]);
    // A flush mid-run told 2 of 3; the last line failed: the end brings nothing new, and the count stays 2.
    resetAppRunsForTests();
    report(live({}, 0));
    expect(report(live({ l1: clip('a/l1.wav'), l2: clip('a/l2.wav') }, 2))).toEqual([expect.objectContaining({ state: 'progress', done: 2 })]);
    expect(report(ended({ l1: clip('a/l1.wav'), l2: clip('a/l2.wav') }))).toEqual([expect.objectContaining({ state: 'settled', done: 2, total: 3 })]);
  });

  it('a translation counts only the languages it was asked for: a finished edition or another draft beside it is not its work', () => {
    const counts = (doc: ComicDoc, langs: string[]) => {
      const each = langs.map((l) => editionProgress(doc, l));
      return { done: each.reduce((n, p) => n + p.done, 0), total: each.reduce((n, p) => n + p.total, 0) };
    };
    /** An edition with the first `n` of the comic's lines translated (all when n is absent). */
    const edition = (doc: ComicDoc, lang: string, n?: number): LanguageEdition => {
      const lines = doc.pages.flatMap((p) => p.panels.flatMap((panel) => panel.lines)).filter((l) => l.text.trim());
      const chosen = lines.slice(0, n ?? lines.length);
      return { lang, lines: Object.fromEntries(chosen.map((l) => [l.id, { text: `${lang}: ${l.text}`, status: 'reviewed', sourceHash: lineSourceHash(l), at: T }])), balloons: {}, register: 'everyday' };
    };
    const streams: Record<string, StreamInfo> = { s_es: { id: 's_es', kind: 'action', actionType: 'translate', languages: ['es'], startedAt: T } };
    // Telugu is there already (finished, or a draft halfway); Translate asks for Spanish, which has no edition yet.
    for (const draft of [false, true]) {
      resetAppRunsForTests();
      const base = quiet();
      const te = edition(base, 'te', draft ? 2 : undefined);
      const before = quiet((d) => (d.i18n = { editions: { te }, glossary: [] }));
      const tel = counts(before, ['te']);
      expect(tel.done).toBe(draft ? 2 : tel.total);
      const es = counts(before, ['es']);
      expect(report(before, streams)).toEqual([expect.objectContaining({ runId: 'translate:s_es', state: 'started', done: 0, total: es.total })]);
      // Spanish lands whole: the run reaches its total (Telugu, finished or not, is not in it) and settles there.
      const after = quiet((d) => (d.i18n = { editions: { te, es: edition(base, 'es') }, glossary: [] }));
      expect(report(after, streams)).toEqual([expect.objectContaining({ state: 'progress', done: es.total, total: es.total })]);
      expect(report(after, {})).toEqual([expect.objectContaining({ state: 'settled', done: es.total, total: es.total })]);
    }
    // A translate stream whose languages are unknown is no run the app can count.
    resetAppRunsForTests();
    expect(report(quiet(), { s_x: { id: 's_x', kind: 'action', actionType: 'translate', startedAt: T } })).toEqual([]);
  });

  it('a translate action’s languages ride on its stream, through the studio and the live registry', () => {
    const state = studioReducer({ streams: {} } as unknown as StudioState, { type: 'stream_start', streamId: 's_es', kind: 'action', actionType: 'translate', languages: ['es', 'te'], now: T });
    expect(state.streams.s_es).toEqual({ id: 's_es', kind: 'action', actionType: 'translate', languages: ['es', 'te'], startedAt: T });
    __resetStudioStreamsForTests();
    const key = studioStreamKey('acct_a', COMIC);
    begin(key, { streamId: 's_es', kind: 'action', actionType: 'translate', languages: ['es'], ctrl: new AbortController(), before: quiet() });
    claim(key);
    expect(subscribe(key, () => undefined)?.streams).toEqual([expect.objectContaining({ id: 's_es', actionType: 'translate', languages: ['es'] })]);
    __resetStudioStreamsForTests();
  });

});

describe('run.state: a plan of work’s pictures', () => {
  /** A plan of work running its pages row (s2), as the server writes it: the row is `running` while its job draws. */
  const rowRunning = (row: 's2' | 'none' = 's2'): WorkPlan => {
    const p = plan('running');
    p.steps = [
      { ...p.steps[0], status: 'done' },
      { ...p.steps[1], status: row === 's2' ? 'running' : 'done' },
      { id: 's3', kind: 'cover', label: 'Draw the cover', usd: 0.1, status: 'todo' }
    ];
    return p;
  };
  const drawing = (mutate: (d: ComicDoc) => void) =>
    quiet((d) => {
      setPage(d, 1, 'ready', T + 1);
      setPage(d, 2, 'rendering');
      run(d, 'card_a', [page(1), page(2)]);
      d.workPlan = rowRunning();
      mutate(d);
    });

  it('the last page lands while the row is still running: nothing yet; the plan offered again at a checkpoint settles it needing the person', () => {
    expect(report(drawing(() => undefined))).toEqual([expect.objectContaining({ runId: 'card_a', state: 'started', done: 1, total: 2, needsYou: false })]);
    // The job's last page lands; the server has not marked the row yet.
    const landed = drawing((d) => setPage(d, 2, 'ready', T + 2));
    expect(report(landed)).toEqual([]);
    // The row is marked done; the next one has not started (the server prices it first).
    expect(report(drawing((d) => ((d.workPlan = rowRunning('none')), setPage(d, 2, 'ready', T + 2))))).toEqual([]);
    // "Show me first" before the cover: the rest is offered again, waiting on the person.
    const offered = drawing((d) => {
      setPage(d, 2, 'ready', T + 2);
      d.workPlan = { ...plan('proposed'), id: 'wp_2', stop: { reason: 'checkpoint', stepId: 's3', at: T + 3 } };
    });
    expect(report(offered)).toEqual([{ comicId: COMIC, runId: 'card_a', kind: 'pages', state: 'settled', done: 2, total: 2, needsYou: true }]);
    expect(report(offered)).toEqual([]);
  });

  it('a style check that pauses the plan settles it needing the person; the next row starting settles it not needing them', () => {
    report(drawing(() => undefined));
    const paused = drawing((d) => {
      setPage(d, 2, 'ready', T + 2);
      d.workPlan = { ...rowRunning('none'), status: 'paused', stop: { reason: 'style_check', stepId: 's2', at: T + 3 } };
    });
    expect(report(paused)).toEqual([expect.objectContaining({ runId: 'card_a', state: 'settled', done: 2, needsYou: true })]);

    resetAppRunsForTests();
    report(drawing(() => undefined));
    const next = drawing((d) => {
      setPage(d, 2, 'ready', T + 2);
      const p = rowRunning('none');
      p.steps[2] = { ...p.steps[2], status: 'running' };
      d.workPlan = p;
    });
    expect(report(next)).toEqual([expect.objectContaining({ runId: 'card_a', state: 'settled', done: 2, needsYou: false })]);
  });

  it('their own Stop pauses the plan while pages finish: the run settles when they land, not needing the person', () => {
    report(drawing(() => undefined));
    const stopping = drawing((d) => (d.workPlan = { ...rowRunning('none'), status: 'paused', stop: { reason: 'stopped', stepId: 's3', at: T + 3 } }));
    expect(report(stopping)).toEqual([]);
    const landed = structuredClone(stopping);
    setPage(landed, 2, 'ready', T + 4);
    expect(report(landed)).toEqual([expect.objectContaining({ runId: 'card_a', state: 'settled', done: 2, needsYou: false })]);
  });

  it('pictures drawn outside a plan of work settle at once', () => {
    report(quiet((d) => (setPage(d, 1, 'rendering'), run(d, 'card_a', [page(1)]), (d.workPlan = plan('done')))));
    expect(report(quiet((d) => (setPage(d, 1, 'ready', T + 2), run(d, 'card_a', [page(1)]), (d.workPlan = plan('done')))))).toEqual([
      expect.objectContaining({ state: 'settled', done: 1, total: 1 })
    ]);
  });
});

describe('notify.ask: after the first approved run', () => {
  const stream = (id: string, actionType: string): Record<string, StreamInfo> => ({ [id]: { id, kind: 'action', actionType, startedAt: T } });
  const opts = { now: NOW, streams: stream('s_ok', 'approve_gate'), translations: [] as string[] };
  const recordingOf = (d: ComicDoc) => (d.tableRead = { cast: {}, editions: { en: { clips: {}, run: { total: 4, done: 0, failed: 0, leaseUntil: NOW + 1000 } } } });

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
    approvedRunStarted(ended, quiet((d) => (d.gate = gate('approved'))), { ...opts, streams: {} });
    expect(approvedRunStarted(ended, quiet((d) => ((d.gate = gate('approved')), setPage(d, 1, 'queued'))), opts)).toBe(false);
  });

  it('a recording from the Table read sheet’s Approve asks; "Do these lines again" (a direct small paid step) or another tab’s never does', () => {
    const sheet = createApprovalWatch();
    approvedRunStarted(sheet, quiet(), { ...opts, streams: stream('s_tr', 'table_read') });
    expect(approvedRunStarted(sheet, quiet(recordingOf), { ...opts, streams: stream('s_tr', 'table_read') })).toBe(true);

    const redo = createApprovalWatch();
    approvedRunStarted(redo, quiet(), { ...opts, streams: stream('s_redo', 'table_read_redo') });
    expect(approvedRunStarted(redo, quiet(recordingOf), { ...opts, streams: stream('s_redo', 'table_read_redo') })).toBe(false);

    const elsewhere = createApprovalWatch();
    approvedRunStarted(elsewhere, quiet(), { ...opts, streams: {} });
    expect(approvedRunStarted(elsewhere, quiet(recordingOf), { ...opts, streams: {} })).toBe(false);

    // A recording the budget cap held for a gate: the gate's Approve, then the recording.
    const gated = createApprovalWatch();
    const trGate = gate('open', { type: 'table_read', lang: 'en', quotedUsd: 0.4 } as Gate['action']);
    approvedRunStarted(gated, quiet((d) => (d.gate = trGate)), opts);
    approvedRunStarted(gated, quiet((d) => (d.gate = { ...trGate, status: 'approved' })), opts);
    expect(approvedRunStarted(gated, quiet((d) => ((d.gate = { ...trGate, status: 'approved' }), recordingOf(d))), opts)).toBe(true);
  });

  it('a translation already running when a gate is approved is not that gate’s work; one that starts with it is', () => {
    const running = createApprovalWatch();
    const direct = { ...opts, translations: ['translate:s_direct'] };
    approvedRunStarted(running, quiet((d) => (d.gate = gate('open'))), direct);
    expect(approvedRunStarted(running, quiet((d) => (d.gate = gate('approved'))), direct)).toBe(false);
    // The spend never started: the server opens the gate again.
    expect(approvedRunStarted(running, quiet((d) => (d.gate = gate('open'))), direct)).toBe(false);

    const translateGate = gate('open', { type: 'translate', languages: ['te'], quotedUsd: 0.01 } as Gate['action']);
    const fromGate = createApprovalWatch();
    approvedRunStarted(fromGate, quiet((d) => (d.gate = translateGate)), opts);
    expect(approvedRunStarted(fromGate, quiet((d) => (d.gate = { ...translateGate, status: 'approved' })), { ...opts, translations: ['translate:s_ok'] })).toBe(true);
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
