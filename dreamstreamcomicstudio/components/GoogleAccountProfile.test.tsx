// @vitest-environment jsdom
// Google's profile step after Sign in with Apple joined it (docs/features/sign-in-with-apple.md). Google's form is now
// ProviderAccountProfile with provider="Google": this pins that a Google sign-up reads and sends exactly what it did
// before Apple came (the same words, the same fields, no last name, the same payload). Synthetic data only.
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/usernames', () => ({ checkUsername: vi.fn(async () => ({ available: true, suggestions: [] })) }));

import { GoogleAccountProfile } from './GoogleAccountProfile';

afterEach(cleanup);

describe('Google’s profile step', () => {
  it('reads and sends what it did before Apple: no last name, no Apple words, the same four fields', () => {
    const onSubmit = vi.fn();
    const { container } = render(
      <GoogleAccountProfile email="ada@example.test" firstName="Ada" maxDob="2018-12-11" busy={false} onSubmit={onSubmit} onCancel={vi.fn()} />
    );
    expect(screen.getByText('Google verified ada@example.test. Complete your profile to open the studio.')).toBeTruthy();
    expect(screen.queryByLabelText(/Last name/)).toBeNull();
    expect(container.textContent).not.toMatch(/Apple/);
    expect((screen.getByLabelText(/First name/) as HTMLInputElement).value).toBe('Ada');

    fireEvent.change(screen.getByLabelText(/Username/), { target: { value: 'ada_l' } });
    fireEvent.change(screen.getByLabelText(/Date of birth/), { target: { value: '2000-01-01' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.submit(container.querySelector('form')!);

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0]).toStrictEqual({ firstName: 'Ada', username: 'ada_l', dob: '2000-01-01', acceptedTerms: true });
  });

  it('sends nothing until the terms are accepted', () => {
    const onSubmit = vi.fn();
    const { container } = render(
      <GoogleAccountProfile email="ada@example.test" firstName="Ada" maxDob="2018-12-11" busy={false} onSubmit={onSubmit} onCancel={vi.fn()} />
    );
    fireEvent.submit(container.querySelector('form')!);
    expect(onSubmit).not.toHaveBeenCalled();
    expect((screen.getByRole('button', { name: 'Create account' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
