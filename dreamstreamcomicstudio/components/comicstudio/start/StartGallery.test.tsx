// New comic's Gallery demo (Settings → Gallery → Comic Studio): chips filled in from the words, a phone with a failed start;
// a tap says what it would do in its own demo and nothing is priced.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, within } from '@testing-library/react';
import { StartGallery } from './StartGallery';

afterEach(cleanup);

describe('StartGallery', () => {
  it('fills the chips from the words, and leaves the focus where it was', () => {
    const { container } = render(<StartGallery />);
    const [first] = Array.from(container.querySelectorAll('figure'));
    expect(within(first).getByRole('button', { name: /^Format/ })).toHaveTextContent(/Manga/);
    expect(within(first).getByRole('button', { name: /^Length/ })).toHaveTextContent(/12/);
    expect(document.body).toHaveFocus();
    expect(container.textContent).not.toMatch(/\$\s?\d/);
  });

  it('Try again and Make my comic say what they would do, each in its own demo', () => {
    const { container } = render(<StartGallery />);
    const [first, phone] = Array.from(container.querySelectorAll('figure'));
    expect(within(phone).getByRole('alert')).toHaveTextContent(/Couldn’t create your comic/);
    fireEvent.click(within(phone).getByRole('button', { name: 'Try again' }));
    expect(within(phone).queryByRole('alert')).toBeNull();
    fireEvent.click(within(first).getByRole('button', { name: 'Make my comic' }));
    expect(first).toHaveTextContent(/Would make a comic and send: “A funny 12-page manga/);
    expect(phone).not.toHaveTextContent(/Would make a comic/);
  });
});
