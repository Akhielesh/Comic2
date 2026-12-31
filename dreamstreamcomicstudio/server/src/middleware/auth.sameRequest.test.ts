// @vitest-environment node
// A chat route runs optionalAuth and then requireAuth. The sign-in is checked once for that request, and
// again for every new one.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const asked = vi.hoisted(() => ({ tokens: [] as string[], user: { id: 'u1', email: 'a@example.com' } as { id: string; email: string } | null }));
vi.mock('../services/supabase.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/supabase.js')>()),
  supabase: { auth: { getUser: async (token: string) => {
    asked.tokens.push(token);
    return asked.user ? { data: { user: asked.user }, error: null } : { data: { user: null }, error: new Error('invalid') };
  } } }
}));
const { optionalAuth, requireAuth } = await import('./auth.js');

const request = (token: string) => ({ headers: { authorization: `Bearer ${token}` } }) as any;
const run = async (middleware: (...a: any[]) => unknown, req: any) => {
  const next = vi.fn();
  const res = { statusCode: 200, status(code: number) { this.statusCode = code; return this; }, json: vi.fn() };
  await middleware(req, res, next);
  return { next, res };
};

beforeEach(() => {
  asked.tokens = [];
  asked.user = { id: 'u1', email: 'a@example.com' };
});

describe('one sign-in check per request', () => {
  it('requireAuth uses the check optionalAuth just made on the same request', async () => {
    const req = request('t1');
    await run(optionalAuth, req);
    const { next } = await run(requireAuth, req);
    expect(next).toHaveBeenCalledTimes(1);
    expect(req.user.id).toBe('u1');
    expect(asked.tokens).toEqual(['t1']);
  });

  it('a new request is checked again, even with the same token', async () => {
    await run(optionalAuth, request('t1'));
    await run(requireAuth, request('t1'));
    expect(asked.tokens).toEqual(['t1', 't1']);
  });

  it('a user set without a check, or a changed token, is still checked', async () => {
    const preset = { ...request('t1'), user: { id: 'someone' } };
    await run(requireAuth, preset);
    expect(asked.tokens).toEqual(['t1']);
    const req = request('t1');
    await run(optionalAuth, req);
    req.headers.authorization = 'Bearer t2';
    asked.user = null;
    const { next, res } = await run(requireAuth, req);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
  });

  it('a sign-in that ran out is told apart from any other 401, so the app can renew it', async () => {
    asked.user = null;
    const { res } = await run(requireAuth, request('t1'));
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: expect.objectContaining({ code: 'AUTH_TOKEN_EXPIRED' }) }));
    const none = await run(requireAuth, { headers: {} });
    expect(none.res.statusCode).toBe(401);
    expect(JSON.stringify(none.res.json.mock.calls)).not.toContain('AUTH_TOKEN_EXPIRED');
  });
});
