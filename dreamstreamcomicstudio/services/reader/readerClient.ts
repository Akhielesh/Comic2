// The page's handle on the reader's worker. One client per open file:
//
//   const client = readerClient(file.blob);
//   const pages = await client.run('docx', {}, { signal, progress });
//   …
//   client.end();                       // in the adapter's `dispose`: the worker and its memory are gone
//
// The worker is given the file itself (a handle, so nothing is copied in the page) and keeps its bytes for the next job:
// the words of a workbook after its cells. Pictures and files come back handed over, not copied.
//
// A job that gives nothing within `firstContentMs` is ended with its worker and said to be slow. Letting go of a job
// (`signal`) ends the worker as well, because a parser cannot be asked to stop; the next job starts a new one. Where a
// worker cannot start (an old browser, a policy that forbids it) the same job runs in the page.
import type { ReadCaps } from '../../packages/platform-read/src/caps';
import { readerCaps } from './device';
import type { JobName, JobOptions, JobPart, JobResult } from './parsers';
import type { FromWorker, ToWorker } from './reader.worker';
import { ReaderError, type ReaderTrouble } from './types';

export interface JobIo<Part> {
  signal?: AbortSignal;
  /** 0 to 1. */
  progress?(done: number): void;
  /** What is ready before the rest is. */
  part?(part: Part): void;
}

export interface ReaderClient {
  run<J extends JobName>(job: J, options: JobOptions<J>, io?: JobIo<JobPart<J>>): Promise<JobResult<J>>;
  /** Let the worker go. Jobs that are still running fail as let go of; later ones start it again. */
  end(): void;
}

/** After its first part a job may take its time, but not all day. */
const WHOLE_JOB_MS = 120_000;

interface Waiting {
  job: JobName;
  options: unknown;
  io: JobIo<unknown>;
  timer: ReturnType<typeof setTimeout> | undefined;
  settle(answer: { result: unknown } | { error: unknown }): void;
}

const letGo = (): DOMException => new DOMException('The file was closed.', 'AbortError');

/** Set after a worker could not start once: the page does not wait for the next one to fail. */
let noWorkers = false;
/** Tests only. */
export const __resetReaderWorkers = (): void => {
  noWorkers = false;
};

const startWorker = (): Worker | null => {
  try {
    if (!noWorkers && typeof Worker !== 'undefined') return new Worker(new URL('./reader.worker.ts', import.meta.url), { type: 'module', name: 'reader' });
  } catch {
    // An old browser, or a policy that forbids it.
  }
  noWorkers = true;
  return null;
};

export const readerClient = (file: Blob, caps: Readonly<ReadCaps> = readerCaps()): ReaderClient => {
  let worker: Worker | null = null;
  let ready = false;
  let ids = 0;
  /** In the order they were asked for: the worker does the first one now. */
  const waiting = new Map<number, Waiting>();

  const endWorker = (): void => {
    worker?.terminate();
    worker = null;
    ready = false;
  };
  const finish = (id: number, answer: { result: unknown } | { error: unknown }): void => {
    const w = waiting.get(id);
    if (!w) return;
    waiting.delete(id);
    clearTimeout(w.timer);
    w.settle(answer);
    // The next one's time starts when the worker turns to it.
    const next = waiting.entries().next().value;
    if (next && worker) time(next[0], caps.firstContentMs);
  };
  const time = (id: number, ms: number): void => {
    const w = waiting.get(id);
    if (!w) return;
    clearTimeout(w.timer);
    w.timer = setTimeout(() => {
      endWorker();
      finish(id, { error: new ReaderError('slow') });
      resume();
    }, ms);
  };

  const inPage = async (id: number): Promise<void> => {
    const w = waiting.get(id);
    if (!w) return;
    const { runJob, troubleOf } = await import('./jobs');
    try {
      // Let the page draw "Opening" first: the parser holds it until it is done.
      await new Promise((resolve) => setTimeout(resolve, 0));
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!waiting.has(id)) return;
      const result = await runJob(bytes, w.job, w.options, caps, { part: (p) => w.io.part?.(p), progress: (p) => w.io.progress?.(p) });
      finish(id, { result });
    } catch (error) {
      const { trouble, say } = troubleOf(error);
      finish(id, { error: new ReaderError(trouble, say) });
    }
  };

  const take = (event: MessageEvent<FromWorker>): void => {
    const message = event.data;
    if ('ready' in message) {
      ready = true;
      return;
    }
    const w = waiting.get(message.id);
    if (!w) return;
    if ('part' in message) {
      time(message.id, WHOLE_JOB_MS);
      w.io.part?.(message.part);
    } else if ('progress' in message) w.io.progress?.(message.progress);
    else if ('result' in message) finish(message.id, { result: message.result });
    else finish(message.id, { error: new ReaderError(message.trouble, message.say) });
  };

  const died = (): void => {
    const started = ready;
    endWorker();
    if (!started) {
      // It never ran: no worker will here. The page does the work instead.
      noWorkers = true;
      for (const id of [...waiting.keys()]) {
        clearTimeout(waiting.get(id)?.timer);
        void inPage(id);
      }
      return;
    }
    // It ran and fell over, most likely out of memory: the same work in the page would take the page with it.
    const first = waiting.keys().next().value;
    if (first !== undefined) finish(first, { error: new ReaderError('failed') });
    resume();
  };

  const send = (message: ToWorker): void => worker?.postMessage(message);
  /** The worker, and everything that waits for it, once more. */
  const resume = (): void => {
    if (!waiting.size || worker) return;
    worker = startWorker();
    if (!worker) {
      for (const id of [...waiting.keys()]) void inPage(id);
      return;
    }
    worker.onmessage = take;
    worker.onerror = (event) => {
      event.preventDefault?.();
      died();
    };
    worker.onmessageerror = died;
    send({ file, caps: { ...caps } });
    for (const [id, { job, options }] of waiting) send({ id, job, options });
    const first = waiting.keys().next().value;
    if (first !== undefined) time(first, caps.firstContentMs);
  };

  return {
    run(job, options, io = {}) {
      return new Promise((resolve, reject) => {
        const { signal } = io;
        if (signal?.aborted) return reject(letGo());
        const id = (ids += 1);
        const stopped = (): void => {
          const busy = waiting.keys().next().value === id;
          finish(id, { error: letGo() });
          // Only a job the worker is doing now has to be stopped by ending it; the others are simply not listened to.
          if (busy && worker) {
            endWorker();
            resume();
          }
        };
        waiting.set(id, {
          job,
          options,
          io: io as JobIo<unknown>,
          timer: undefined,
          settle(answer) {
            signal?.removeEventListener('abort', stopped);
            if ('result' in answer) resolve(answer.result as never);
            else reject(answer.error);
          }
        });
        signal?.addEventListener('abort', stopped, { once: true });
        if (worker) {
          send({ id, job, options });
          if (waiting.size === 1) time(id, caps.firstContentMs);
        } else if (noWorkers) void inPage(id);
        else resume();
      });
    },
    end() {
      endWorker();
      for (const id of [...waiting.keys()]) finish(id, { error: letGo() });
    }
  };
};

/** One job on a file nobody keeps open: a file out of a zip, the words of an attachment. */
export const readOnce = async <J extends JobName>(file: Blob, job: J, options: JobOptions<J>, io?: JobIo<JobPart<J>>): Promise<JobResult<J>> => {
  const client = readerClient(file);
  try {
    return await client.run(job, options, io);
  } finally {
    client.end();
  }
};

/** Something a reader could not do, as the shell shows it. Letting go is passed on as it is. */
export const asReaderError = (error: unknown, otherwise: ReaderTrouble = 'failed'): unknown =>
  error instanceof ReaderError || (error as Error | null)?.name === 'AbortError' ? error : new ReaderError(otherwise);
