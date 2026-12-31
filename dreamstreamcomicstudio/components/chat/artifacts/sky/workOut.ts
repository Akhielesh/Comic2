import type { SkyJob, SkySums } from './sums';

// Asks the worker for another night. It is made when a night is first asked for and let go when nobody has asked for a
// while. Where no worker can start, the page does the same sums itself.

const IDLE_MS = 30_000;
const TIME_MS = 20_000;
let worker: Worker | null = null;
let noWorkers = false;
let ids = 0;
let idle: ReturnType<typeof setTimeout> | undefined;
interface Waiting { job: SkyJob; done: (s: SkySums) => void; fail: (e: Error) => void; timer: ReturnType<typeof setTimeout> }
const waiting = new Map<number, Waiting>();

const here = async (job: SkyJob): Promise<SkySums> => (await import('./sums')).doSums(job);
const letGo = (): void => {
  worker?.terminate();
  worker = null;
};
const settle = (id: number): Waiting | undefined => {
  const w = waiting.get(id);
  if (!w) return undefined;
  waiting.delete(id);
  clearTimeout(w.timer);
  if (!waiting.size) {
    clearTimeout(idle);
    idle = setTimeout(letGo, IDLE_MS);
  }
  return w;
};
/** The worker could not start, or it stopped: everybody waiting gets the page's own sums. */
const goRound = (): void => {
  noWorkers = true;
  letGo();
  for (const id of [...waiting.keys()]) {
    const w = settle(id);
    if (w) here(w.job).then(w.done, w.fail);
  }
};
const start = (): Worker | null => {
  if (worker || noWorkers || typeof Worker === 'undefined') return worker;
  try {
    worker = new Worker(new URL('./sky.worker.ts', import.meta.url), { type: 'module', name: 'sky' });
    worker.onmessage = ({ data }: MessageEvent<{ id: number; sums?: SkySums }>) => {
      const w = settle(data.id);
      if (data.sums) w?.done(data.sums);
      else w?.fail(new Error('This night could not be worked out'));
    };
    worker.onerror = goRound;
  } catch {
    noWorkers = true;
  }
  return worker;
};

const keyOf = (j: SkyJob): string => `${j.place.lat},${j.place.lng},${j.place.tz},${j.date},${j.now === undefined ? '' : 'ahead'}`;
const known = new Map<string, Promise<SkySums>>();
/** The same night is worked out once, however many cards ask. */
export const workOut = (job: SkyJob): Promise<SkySums> => {
  const key = keyOf(job);
  const had = known.get(key);
  if (had) return had;
  const made = new Promise<SkySums>((done, fail) => {
    const thread = start();
    if (!thread) return void here(job).then(done, fail);
    clearTimeout(idle);
    ids += 1;
    waiting.set(ids, { job, done, fail, timer: setTimeout(goRound, TIME_MS) });
    thread.postMessage({ id: ids, job });
  });
  known.set(key, made);
  if (known.size > 40) known.delete(known.keys().next().value!);
  made.catch(() => known.delete(key));
  return made;
};
