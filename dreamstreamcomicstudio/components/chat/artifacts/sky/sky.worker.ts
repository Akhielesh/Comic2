import { doSums, type SkyJob } from './sums';

// Off the page's own thread: a night takes a phone a few tens of milliseconds, the dates ahead a few hundred.
const scope = self as unknown as { onmessage: ((e: MessageEvent<{ id: number; job: SkyJob }>) => void) | null; postMessage: (m: unknown) => void };
scope.onmessage = ({ data: { id, job } }) => {
  try {
    scope.postMessage({ id, sums: doSums(job) });
  } catch {
    scope.postMessage({ id });
  }
};
