import { describe, expect, it } from 'vitest';
import { whyNot } from './why';

describe('why a change did not go through', () => {
  it('never shows the raw answer, and only an answer may say that nothing was changed', () => {
    const raw = (status?: number) => Object.assign(new Error('TypeError: x at y.ts:3'), status ? { status } : {});
    for (const s of [undefined, 400, 401, 403, 404, 409, 429, 500, 503]) expect(whyNot(raw(s))).not.toMatch(/TypeError|y\.ts/);
    expect(whyNot(raw(400))).toMatch(/Nothing was changed/);
    for (const s of [undefined, 500, 503]) expect(whyNot(raw(s))).not.toMatch(/Nothing was changed/);
    expect(whyNot(null)).toMatch(/Look there before you try again/);
  });
});
