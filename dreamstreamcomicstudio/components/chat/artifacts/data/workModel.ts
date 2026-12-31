// Agents and tools at work, read the same way: who does what, how it stands, and when. Pure.
import type { AgentActivityArtifact, SwarmTraceArtifact } from '../../../../apiTypes';
import type { IconName } from '../../../icons';
import { liveStepsOf, toolWords, toolsLine, type ToolIcon } from '../../turnStage';
import { listWords } from './figures';

export type WorkState = 'waiting' | 'working' | 'done' | 'failed' | 'silent';
export interface Worker {
  id: string;
  who: string;
  task?: string;
  icon: IconName;
  state: WorkState;
  from?: number;
  to?: number;
  /** What it brought back, or why it did not. */
  found?: string;
  /** What to know before relying on it. */
  checks: string[];
  lookups: { text: string; ok: boolean }[];
  tries?: number;
}
export interface Work {
  title: string;
  workers: Worker[];
  running: boolean;
  /** What a glance says. */
  say: string;
}

/** Nothing heard for this long: it is not still at work, the page only never heard how it ended. */
const SILENT_AFTER = 20 * 60_000;

/** One icon for each kind of lookup. */
export const TOOL_ICON: Record<ToolIcon, IconName> = {
  web: 'globe', page: 'note', news: 'newspaper', weather: 'cloud', market: 'chart-line', place: 'pin', media: 'film', code: 'code', chart: 'chart-bar',
  calendar: 'calendar', mail: 'mail', file: 'file', trip: 'plane', board: 'dashboard', agents: 'robot', image: 'image', connected: 'link', tool: 'settings'
};

const CHECKS: Record<string, string> = {
  no_sources: 'No source was named',
  unverified_figures: 'Some figures have no source',
  hedged: 'It was not sure itself',
  thin: 'A very short answer'
};

const count = (n: number, one: string): string => `${n} ${n === 1 ? one : `${one}s`}`;

const stateOf = (status: string | undefined, from: number | undefined, now: number): WorkState =>
  status === 'done' ? 'done' : status === 'error' ? 'failed' : status === 'running' ? (from && now - from > SILENT_AFTER ? 'silent' : 'working') : 'waiting';

/** "38 s", "2 min 5 s". */
export const tookWords = (ms: number): string => {
  const s = Math.max(1, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`;
};

/** From the first start to the last end, or null when the times were not kept. */
export const spanOf = (workers: readonly Worker[], now: number): { from: number; to: number } | null => {
  const timed = workers.filter((w) => w.from !== undefined && (w.to !== undefined || w.state === 'working'));
  if (!timed.length) return null;
  return { from: Math.min(...timed.map((w) => w.from!)), to: Math.max(...timed.map((w) => w.to ?? now)) };
};

const endWords = (workers: readonly Worker[]): string => {
  const failed = workers.filter((w) => w.state === 'failed');
  const silent = workers.filter((w) => w.state === 'silent').length;
  return [
    failed.length === 1 ? `${failed[0].who} did not finish.` : failed.length > 1 ? `${failed.length} did not finish.` : '',
    silent ? `${count(silent, 'part')} never reported back.` : ''
  ].filter(Boolean).join(' ');
};

export const readSwarm = (data: SwarmTraceArtifact, now: number): Work => {
  // Searches of one run all carry one name: what each looks for tells them apart.
  const agents = data.agents ?? [];
  const alike = agents.length > 1 && agents.every((a) => a.id === 'read' || (a.task && a.name === agents[0].name));
  const workers = agents.map((a, i): Worker => {
    const state = stateOf(a.status, a.startedAt, now);
    return {
      id: `work:${a.id}:${i}`,
      who: (alike ? a.task : a.name) || `Agent ${i + 1}`,
      ...(a.task && !alike ? { task: a.task } : {}),
      icon: a.id === 'read' ? 'note' : /^q\d+$/.test(a.id) ? 'search' : 'robot',
      state,
      from: a.startedAt,
      to: a.endedAt,
      ...(a.summary && state !== 'working' && a.summary !== 'Did not finish' ? { found: a.summary } : {}),
      checks: state === 'done' ? (a.flags ?? []).flatMap((f) => CHECKS[f] ?? []) : [],
      lookups: (a.toolEvents ?? []).map((e) => ({ text: `${toolWords(e.tool).name}${e.query ? `: ${e.query}` : ''}`, ok: e.ok }))
    };
  });
  const active = workers.filter((w) => w.state === 'working');
  const done = workers.filter((w) => w.state === 'done').length;
  const running = active.length > 0 || workers.some((w) => w.state === 'waiting');
  const say = running
    ? `${done} of ${workers.length} are done.${active.length ? ` ${active.length === 1 ? (alike ? '1 is at work now.' : `${active[0].who} is still at work.`) : `${active.length} are at work now.`}` : ''}`
    : `${alike ? `${count(workers.length, 'step')} in this search.` : `${count(workers.length, 'agent')} worked on this${workers.length > 1 ? ' together' : ''}.`} ${alike && workers.some((w) => w.state === 'failed') ? `${workers.filter((w) => w.state === 'failed').length} did not finish.` : endWords(workers)}`.trim();
  return { title: data.goal || 'Agents at work', workers, running, say };
};

export const readSteps = (data: AgentActivityArtifact, now: number): Work => {
  const steps = data.steps ?? [];
  const folded = liveStepsOf(steps);
  // One line for a lookup made again: its times are the last try's. Without retries the lists match one to one.
  const same = folded.length === steps.length;
  const workers = folded.map((s, i): Worker => {
    const step = same ? steps[i] : undefined;
    return {
      id: `step:${i}`,
      who: s.state === 'running' ? s.words.doing : s.words.name,
      ...(s.query ? { task: s.query } : {}),
      icon: TOOL_ICON[s.words.icon],
      state: s.state === 'failed' ? 'failed' : s.state === 'done' ? 'done' : stateOf('running', step?.startedAt, now),
      from: step?.startedAt,
      to: step?.endedAt,
      ...(s.result ? { found: s.result } : {}),
      checks: [],
      lookups: [],
      ...(s.tries ? { tries: s.tries } : {})
    };
  });
  const running = !data.done && workers.some((w) => w.state === 'working');
  const failed = workers.filter((w) => w.state === 'failed').length;
  const names = [...new Set(workers.filter((w) => w.state === 'done').map((w) => w.who.toLowerCase()))];
  const say = running
    ? `${toolsLine(steps)}.`
    : `${names.length ? `Used ${listWords(names.length > 3 ? [...names.slice(0, 3), `${names.length - 3} more`] : names)}.` : ''} ${failed ? `${count(failed, 'lookup')} did not work.` : ''}`.trim();
  return { title: 'How this was looked up', workers, running, say };
};
