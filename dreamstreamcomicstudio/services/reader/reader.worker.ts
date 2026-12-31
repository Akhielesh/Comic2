// The reader's worker: one for each open file, ended when the file is closed. It holds the file's bytes and runs one job
// at a time on them (parsers.ts). It has no use for the network, and functions/_middleware.ts serves it with a policy that
// gives it none.
import type { ReadCaps } from '../../packages/platform-read/src/caps';
import { handOver, runJob, troubleOf, type Trouble } from './jobs';
import type { JobName } from './parsers';

export type ToWorker = { file: Blob; caps: ReadCaps } | { id: number; job: JobName; options?: unknown };
export type FromWorker =
  | { ready: true }
  | { id: number; part: unknown }
  | { id: number; progress: number }
  | { id: number; result: unknown }
  | ({ id: number } & Trouble);

const page = self as unknown as { onmessage: ((event: MessageEvent<ToWorker>) => void) | null; postMessage(message: FromWorker, transfer?: Transferable[]): void };

let file: Promise<Uint8Array> | null = null;
let caps: ReadCaps;
let last: Promise<void> = Promise.resolve();

page.onmessage = ({ data }) => {
  if ('file' in data) {
    caps = data.caps;
    file = data.file.arrayBuffer().then((buffer) => new Uint8Array(buffer));
    // Said when a job asks for it.
    file.catch(() => undefined);
    return;
  }
  const { id, job, options } = data;
  last = last.then(async () => {
    try {
      const bytes = await (file ?? Promise.reject(new Error('no file')));
      const result = await runJob(bytes, job, options, caps, {
        part: (part) => page.postMessage({ id, part }, handOver(part, bytes.buffer)),
        progress: (progress) => page.postMessage({ id, progress })
      });
      page.postMessage({ id, result }, handOver(result, bytes.buffer));
    } catch (error) {
      page.postMessage({ id, ...troubleOf(error) });
    }
  });
};
page.postMessage({ ready: true });
