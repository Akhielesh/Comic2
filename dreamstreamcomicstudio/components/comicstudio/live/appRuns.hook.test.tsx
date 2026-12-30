// useAppRuns, the studio's one call (useStudio): with a v2 app that offers them, the comic's runs go out as `run.state`
// from fresh states only (never while the first read is pending or a catch-up revalidates with no stream open), and the
// first approved run asks `notify.ask` once, and each approval that starts work plays one success haptic; with a v1 app
// or outside the app nothing at all. A fake `dsBridge` port.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import type { ComicDoc, WorkPlan } from '../../../shared/comic/doc';
import { resetAppBridgeForTests } from '../../../services/appBridge';
import { makeSampleDoc, SAMPLE_NOW } from '../board/__fixtures__/sampleDoc';
import { HAPTICS_KEY } from '../../../services/comicVoicePrefs';
import { ATTACH_ACTION, type StreamInfo, type StudioState } from '../studioReducer';
import { NOTIFY_ASK_KEY, resetAppRunsForTests, useAppRuns } from './appRuns';

type Message = Record<string, unknown> & { id: string; type: string; v: number };
const COMIC = '0f8e1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b';
const reply = (status: string, extra: Record<string, unknown> = {}) => (m: Message) => Promise.resolve({ v: 1, id: m.id, status, ...extra });
const app = (version: number, actions: string[], notify = 'success') => {
  const sent: Message[] = [];
  (window as unknown as { webkit?: unknown }).webkit = {
    messageHandlers: {
      dsBridge: {
        postMessage: (m: Message) => {
          sent.push(m);
          if (m.type === 'bridge.hello') return reply('success', { version, actions })(m);
          if (m.type === 'notify.ask') return reply(notify)(m);
          return reply('success', m.type === 'app.context' ? { surface: 'studio', buyOnWeb: false } : {})(m);
        }
      }
    }
  };
  return { sent, of: (type: string) => sent.filter((m) => m.type === type) };
};

const drawing = (mutate?: (d: ComicDoc) => void) =>
  makeSampleDoc((d) => {
    d.id = COMIC;
    d.conversation = [{ id: 'm_1', role: 'assistant', text: 'Drawing.', at: SAMPLE_NOW, cards: [{ type: 'renders', id: 'card_a', targets: [{ kind: 'page', id: 'pg_3' }], label: 'Drawing', since: SAMPLE_NOW }] }];
    mutate?.(d);
  });
type Frame = Pick<StudioState, 'doc' | 'streams' | 'loading' | 'refreshing'>;
const fresh = (doc: ComicDoc | null, extra: Partial<Frame> = {}): Frame => ({ doc, streams: {}, loading: false, refreshing: false, ...extra });
const Harness: React.FC<{ frame: Frame }> = ({ frame }) => {
  useAppRuns(COMIC, 'acct_1', frame);
  return null;
};
const settle = () => act(async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((r) => setTimeout(r, 0));
});
const plan = (status: WorkPlan['status']): WorkPlan => ({
  id: 'wp_1',
  kind: 'book',
  status,
  createdAt: SAMPLE_NOW,
  steps: [{ id: 's1', kind: 'pages', label: 'Draw 8 pages', count: 8, usd: 0.8, status: 'todo' }]
});

beforeEach(() => {
  resetAppBridgeForTests();
  resetAppRunsForTests();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/?view=studio&id=' + COMIC);
});
afterEach(() => {
  delete (window as unknown as { webkit?: unknown }).webkit;
  resetAppBridgeForTests();
  resetAppRunsForTests();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('useAppRuns', () => {
  it('a v2 app: nothing while the first read is pending, then the run once the comic is fresh', async () => {
    const { of } = app(2, ['app.context', 'run.state']);
    const view = render(<Harness frame={fresh(drawing(), { loading: true })} />);
    await settle();
    // A recalled snapshot revalidating, with no stream open: still not fresh.
    view.rerender(<Harness frame={fresh(drawing(), { refreshing: true })} />);
    await settle();
    expect(of('run.state')).toHaveLength(0);
    view.rerender(<Harness frame={fresh(drawing())} />);
    await settle();
    expect(of('run.state')).toEqual([expect.objectContaining({ comicId: COMIC, runId: 'card_a', kind: 'pages', state: 'started', done: 0, total: 1 })]);
    // The page lands.
    view.rerender(
      <Harness
        frame={fresh(
          drawing((d) => {
            d.pages.find((p) => p.id === 'pg_3')!.render = { status: 'ready', history: [], asset: { path: 'u/p/p3.png', source: 'generated', at: SAMPLE_NOW + 1 } };
          })
        )}
      />
    );
    await settle();
    expect(of('run.state').map((m) => [m.state, m.done, m.total])).toEqual([
      ['started', 0, 1],
      ['settled', 1, 1]
    ]);
  });

  it('notify.ask once, after the plan of work is approved, and remembered for the account', async () => {
    const { of } = app(2, ['app.context', 'notify.ask']);
    const view = render(<Harness frame={fresh(drawing((d) => (d.workPlan = plan('proposed'))))} />);
    await settle();
    expect(of('notify.ask')).toHaveLength(0);
    view.rerender(<Harness frame={fresh(drawing((d) => (d.workPlan = plan('running'))))} />);
    await settle();
    expect(of('notify.ask')).toEqual([expect.objectContaining({ reason: 'approved_run' })]);
    expect(JSON.parse(window.localStorage.getItem(NOTIFY_ASK_KEY + 'acct_1') ?? 'null')).toEqual({ asks: 1, done: true });
    // Run.state was not offered: none sent.
    expect(of('run.state')).toHaveLength(0);
  });

  describe('the success haptic of an approval', () => {
    const stream = (actionType: string): Record<string, StreamInfo> => ({ s_1: { id: 's_1', kind: 'action', actionType, startedAt: SAMPLE_NOW } });
    const approving = { streams: stream('approve_work_plan') };
    const styles = (of: (type: string) => Message[]) => of('haptics.play').map((m) => m.style);
    /** The states a comic goes through, each settled before the next. */
    const play = async (frames: Frame[]) => {
      const view = render(<Harness frame={frames[0]} />);
      await settle();
      for (const frame of frames.slice(1)) {
        view.rerender(<Harness frame={frame} />);
        await settle();
      }
      return view;
    };
    const withPlan = (status: WorkPlan['status'], extra: Partial<Frame> = {}, usd = 0.8) =>
      fresh(drawing((d) => (d.workPlan = { ...plan(status), steps: [{ ...plan(status).steps[0], usd }] })), extra);

    it('plays once when the approved work starts, however often the comic changes after it, and the question still goes', async () => {
      const { of } = app(2, ['app.context', 'notify.ask', 'haptics.play']);
      const view = await play([withPlan('proposed'), withPlan('running', approving), withPlan('running', approving), withPlan('done')]);
      expect(styles(of)).toEqual(['success']);
      expect(of('notify.ask')).toHaveLength(1);
      // The next plan of work is another approval: another success, and no second question.
      const next = (status: WorkPlan['status'], extra: Partial<Frame> = {}) =>
        fresh(drawing((d) => (d.workPlan = { ...plan(status), id: 'wp_2' })), extra);
      for (const frame of [next('proposed'), next('running', approving)]) {
        view.rerender(<Harness frame={frame} />);
        await settle();
      }
      expect(styles(of)).toEqual(['success', 'success']);
      expect(of('notify.ask')).toHaveLength(1);
    });

    it('plays with an app that offers no question and no runs', async () => {
      const { of } = app(2, ['app.context', 'haptics.play']);
      await play([withPlan('proposed'), withPlan('running', approving)]);
      expect(styles(of)).toEqual(['success']);
      expect(of('notify.ask')).toHaveLength(0);
    });

    it('plays nothing for a free plan, after a reload, or for work found running on a return', async () => {
      const { of } = app(2, ['app.context', 'notify.ask', 'haptics.play']);
      (await play([withPlan('proposed', {}, 0), withPlan('running', approving, 0)])).unmount();
      (await play([withPlan('running'), withPlan('running', { streams: stream(ATTACH_ACTION) })])).unmount();
      expect(of('notify.ask')).toHaveLength(0);
      // Approved, then away: the page hears of the start only when it catches up.
      (await play([withPlan('proposed'), withPlan('running', { streams: stream(ATTACH_ACTION) })])).unmount();
      expect(of('notify.ask')).toHaveLength(1);
      expect(of('haptics.play')).toHaveLength(0);
    });

    it('plays nothing with Haptics off, or when the app does not offer it, and the question still goes', async () => {
      window.localStorage.setItem(HAPTICS_KEY, 'off');
      const off = app(2, ['app.context', 'notify.ask', 'haptics.play']);
      (await play([withPlan('proposed'), withPlan('running', approving)])).unmount();
      expect(off.of('haptics.play')).toHaveLength(0);
      expect(off.of('notify.ask')).toHaveLength(1);
      window.localStorage.clear();
      resetAppBridgeForTests();
      resetAppRunsForTests();
      const without = app(2, ['app.context', 'notify.ask']);
      await play([withPlan('proposed'), withPlan('running', approving)]);
      expect(without.of('haptics.play')).toHaveLength(0);
      expect(without.of('notify.ask')).toHaveLength(1);
    });
  });

  it('a v1 app (even one listing the v2 names) and outside the app: nothing at all', async () => {
    const { sent } = app(1, ['app.context', 'run.state', 'notify.ask', 'haptics.play']);
    const view = render(<Harness frame={fresh(drawing((d) => (d.workPlan = plan('proposed'))))} />);
    await settle();
    view.rerender(<Harness frame={fresh(drawing((d) => (d.workPlan = plan('running'))))} />);
    await settle();
    expect(sent.map((m) => m.type)).toEqual(['bridge.hello', 'app.context']);
    view.unmount();

    delete (window as unknown as { webkit?: unknown }).webkit;
    resetAppBridgeForTests();
    const outside = render(<Harness frame={fresh(drawing((d) => (d.workPlan = plan('proposed'))))} />);
    outside.rerender(<Harness frame={fresh(drawing((d) => (d.workPlan = plan('running'))))} />);
    await settle();
    expect(window.localStorage.getItem(NOTIFY_ASK_KEY + 'acct_1')).toBeNull();
  });
});
