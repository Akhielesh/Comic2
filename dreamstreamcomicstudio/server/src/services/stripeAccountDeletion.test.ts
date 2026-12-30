// @vitest-environment node
// Delete my account and Stripe: what the request stops, and the purge's first step, ending every subscription of an
// account that is going (docs/features/account-deletion.md).
// Synthetic ids; no call reaches Stripe.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const stripe = vi.hoisted(() => {
  process.env.STRIPE_SECRET_KEY = 'placeholder';
  return { list: vi.fn(), retrieve: vi.fn(), cancel: vi.fn(), update: vi.fn() };
});
vi.mock('stripe', () => ({ default: class { subscriptions = stripe; } }));

const db = vi.hoisted(() => ({ plan: null as unknown, profile: null as unknown }));
vi.mock('./supabase.js', () => ({
  getSupabaseAdmin: () => ({
    from: (table: string) => {
      const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: table === 'payment_profiles' ? db.profile : db.plan, error: null }) };
      return q;
    }
  })
}));

import { defaultDeps } from './accountDeletion.js';
import { cancelSubscriptionsForDeletedAccount } from './stripe.js';

const missing = Object.assign(new Error('No such customer'), { code: 'resource_missing' });
const listing = (subs: { id: string; status: string }[]) => ({ async *[Symbol.asyncIterator]() { yield* subs; } });
const failing = (err: Error) => ({ [Symbol.asyncIterator]: () => ({ next: async () => { throw err; } }) });

beforeEach(() => {
  db.plan = { stripe_subscription_id: 'sub_plan' };
  db.profile = { stripe_customer_id: 'cus_1' };
  stripe.list.mockReset().mockReturnValue(listing([]));
  stripe.retrieve.mockReset().mockImplementation(async (id: string) => ({ id, status: 'active' }));
  stripe.cancel.mockReset().mockResolvedValue({});
  stripe.update.mockReset();
});

describe('stopping the renewal when the account is asked to go', () => {
  it('only a paid plan that would renew', async () => {
    const { renewal } = defaultDeps();
    const paid = { plan_tier: 'plus', stripe_subscription_id: 'sub_plan', stripe_status: 'active', cancel_at_period_end: false };
    db.plan = paid;
    expect(await renewal.renews('u-1')).toBe(true);
    for (const other of [null, { ...paid, cancel_at_period_end: true }, { ...paid, stripe_status: 'canceled' }, { ...paid, plan_tier: 'free' }]) {
      db.plan = other;
      expect(await renewal.renews('u-1')).toBe(false);
    }
  });

  it('a subscription Stripe doesn’t know is nothing to stop, not a failure that comes back for ever', async () => {
    const { renewal } = defaultDeps();
    stripe.update.mockRejectedValueOnce(missing);
    expect(await renewal.stop('u-1')).toBe(false);
    stripe.update.mockRejectedValueOnce(new Error('Stripe is down'));
    await expect(renewal.stop('u-1')).rejects.toThrow('Stripe is down');
    expect(stripe.update).toHaveBeenCalledWith('sub_plan', { cancel_at_period_end: true });
  });
});

describe('ending the subscriptions of an account that is going', () => {
  it('ends the plan’s own and any other live one on its customer, once each', async () => {
    stripe.list.mockReturnValue(listing([{ id: 'sub_plan', status: 'active' }, { id: 'sub_two', status: 'past_due' }, { id: 'sub_old', status: 'canceled' }]));
    expect(await cancelSubscriptionsForDeletedAccount('u-1')).toBe(2);
    expect(stripe.cancel.mock.calls.map(([id]) => id)).toEqual(['sub_plan', 'sub_two']);
  });

  it('a customer Stripe doesn’t know has nothing to end, and never holds the deletion up', async () => {
    db.plan = null;
    stripe.list.mockReturnValue(failing(missing));
    expect(await cancelSubscriptionsForDeletedAccount('u-1')).toBe(0);
    // The plan's own subscription is still looked at.
    db.plan = { stripe_subscription_id: 'sub_plan' };
    expect(await cancelSubscriptionsForDeletedAccount('u-1')).toBe(1);
  });

  it('any other Stripe error fails the step, so it is tried again', async () => {
    stripe.list.mockReturnValue(failing(new Error('Stripe is down')));
    await expect(cancelSubscriptionsForDeletedAccount('u-1')).rejects.toThrow('Stripe is down');
    expect(stripe.cancel).not.toHaveBeenCalled();
  });
});
