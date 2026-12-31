import { expect, it, vi } from 'vitest';
import { onSignInRequest, requestSignIn } from './signInRequest';

it('asks whoever can open the sign-in page, until they stop listening', () => {
  const open = vi.fn();
  requestSignIn();
  const off = onSignInRequest(open);
  requestSignIn();
  expect(open).toHaveBeenCalledTimes(1);
  off();
  requestSignIn();
  expect(open).toHaveBeenCalledTimes(1);
});
