import { describe, expect, it } from 'vitest';
import {
  DELETION_GRACE_DAYS,
  deletionCopy,
  deletionDateLabel,
  isDeletionConfirmed,
  parseDeletionStatus,
  purgeAfterFor,
  welcomeBackCopy
} from './accountDeletion';

describe('account deletion, shared', () => {
  it('accepts the typed word however it is cased or spaced, and nothing else', () => {
    expect(isDeletionConfirmed('DELETE')).toBe(true);
    expect(isDeletionConfirmed('  delete ')).toBe(true);
    expect(isDeletionConfirmed('Delete')).toBe(true);
    expect(isDeletionConfirmed('DELET')).toBe(false);
    expect(isDeletionConfirmed('DELETE ME')).toBe(false);
    expect(isDeletionConfirmed(undefined)).toBe(false);
    expect(isDeletionConfirmed(true)).toBe(false);
  });

  it('names the UTC day, the same everywhere', () => {
    expect(deletionDateLabel('2027-01-09T23:30:00.000Z')).toBe('January 9, 2027');
    expect(deletionDateLabel('2027-01-10T00:30:00.000Z')).toBe('January 10, 2027');
    expect(deletionDateLabel('nope')).toBe('in 30 days');
  });

  it('counts the grace from the request', () => {
    const at = Date.parse('2026-12-10T12:00:00.000Z');
    expect(purgeAfterFor(at)).toBe('2027-01-09T12:00:00.000Z');
    expect(DELETION_GRACE_DAYS).toBe(30);
  });

  it('reads a status defensively', () => {
    expect(parseDeletionStatus(null)).toBeNull();
    expect(parseDeletionStatus({ state: 'scheduled' })).toBeNull();
    expect(parseDeletionStatus({ available: false, state: 'none' })).toEqual({ available: false, state: 'none' });
    expect(parseDeletionStatus({ available: true, state: 'scheduled', purgeAfter: '2027-01-09T12:00:00.000Z', requestedAt: '2026-12-10T12:00:00.000Z' }))
      .toEqual({ available: true, state: 'scheduled', purgeAfter: '2027-01-09T12:00:00.000Z', requestedAt: '2026-12-10T12:00:00.000Z' });
    // A pending state with no date is not trusted (no gate with "deleted on undefined").
    expect(parseDeletionStatus({ available: true, state: 'scheduled' })).toEqual({ available: true, state: 'none' });
    expect(parseDeletionStatus({ available: true, state: 'odd' })?.state).toBe('none');
    expect(parseDeletionStatus({ available: true, state: 'none', details: { paidPlan: 'yes', nurseries: 2.7 } })?.details)
      .toEqual({ paidPlan: false, nurseries: 2 });
  });

  it('tells adults and young creators the same truths, without money', () => {
    const details = { paidPlan: true, nurseries: 1 };
    const adult = deletionCopy({ young: false, purgeDate: 'January 9, 2027', details });
    const young = deletionCopy({ young: true, purgeDate: 'January 9, 2027', details });
    for (const copy of [adult, young]) {
      const all = [copy.title, copy.askFirst, copy.goesLead, ...copy.goes, ...copy.also, copy.kept, copy.atOnce, copy.grace].join(' ');
      expect(all).not.toMatch(/\$|¢|cents?\b|dollars?/i);
      expect(copy.grace).toContain('January 9, 2027');
      expect(copy.goes.join(' ')).toMatch(/comics/);
      expect(copy.goes.join(' ')).toMatch(/allowance/);
      expect(copy.also).toHaveLength(2);
      expect(copy.kept).toMatch(/law/);
      expect(copy.confirmLabel).toContain('DELETE');
    }
    expect(young.askFirst).toMatch(/grown-up/);
    expect(adult.askFirst).toBeUndefined();
    expect(deletionCopy({ young: false, purgeDate: 'x' }).also).toEqual([]);
    expect(deletionCopy({ young: false, purgeDate: 'x', details: { paidPlan: false, nurseries: 3 } }).also[0]).toMatch(/3 Stream Studio nurseries/);
  });

  it('words the welcome-back screen for each state', () => {
    expect(welcomeBackCopy('January 9, 2027', 'scheduled').title).toBe('Your account is set to be deleted on January 9, 2027');
    expect(welcomeBackCopy('January 9, 2027', 'purging').body).toMatch(/can’t be stopped/);
  });
});
