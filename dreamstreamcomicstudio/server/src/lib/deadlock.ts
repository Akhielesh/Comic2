/** Postgres ended this write because it and another one were waiting for each other; the other one went through. */
const DEADLOCK = '40P01';
const TRIES = 3;

/**
 * Runs one database call, and again when Postgres picked it as the one of two waiting writes to end (at most three times
 * in all). Nothing of an ended call was saved, so asking again is safe, and the write it met has gone through by then: no
 * pause is needed. On a comic many people open at once another can already stand there, so a caller still has to handle
 * the error after the last try. Any other answer, a refusal included, is returned as it came. For single calls whose failure would leave a
 * person believing something was hidden or kept that was not: a deletion request, Keep my account, a moderation hold.
 */
export async function againAfterDeadlock<T extends { error: unknown }>(call: () => PromiseLike<T>): Promise<T> {
  let answer = await call();
  for (let tries = 1; tries < TRIES && (answer.error as { code?: unknown } | null)?.code === DEADLOCK; tries += 1) {
    answer = await call();
  }
  return answer;
}
