// tests/setup.ts ends a Testing Library wait only when React has had its turn (it runs effects from a setImmediate).
// A busy machine is what lets the timer that used to end a wait go first, so this keeps the thread busy past it.
import { getConfig } from '@testing-library/react';
import { expect, it } from 'vitest';

it('a wait ends after the work React had queued, on a busy machine too', async () => {
  let effectRan = false;
  await getConfig().asyncWrapper(async () => {
    await new Promise<void>((next) => {
      setImmediate(next);
      // Runs right after the wait's own last step below, so the timer it may have set is already due.
      setImmediate(() => {
        for (const until = performance.now() + 5; performance.now() < until; );
      });
    });
    setImmediate(() => {
      effectRan = true;
    });
  });
  expect(effectRan).toBe(true);
});
