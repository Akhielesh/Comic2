import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { EmailComposeArtifact } from '../../../apiTypes';
import { DensityProvider } from './kit';
import { EmailCompose } from './EmailCompose';

const draft: EmailComposeArtifact = { to: 'dana@example.org', subject: 'Re: Review', body: 'Hi Dana,\n\n14:30 works for me.', account: 'me@example.org', gmailUrl: '', mailto: '' };
const gmail = () => new URL(screen.getByRole('link', { name: 'Open in Gmail' }).getAttribute('href')!).searchParams;

describe('a mail to go over', () => {
  it('says who, what about and the words at a glance, with one way on', () => {
    const { container } = render(<DensityProvider value="compact"><EmailCompose data={draft} /></DensityProvider>);
    expect(container.textContent).toMatch(/To dana@example\.org, from me@example\.org.*Re: Review.*14:30 works for me\./s);
    expect(gmail().get('body')).toBe(draft.body);
  });

  it('says at a glance what is missing in an empty one', () => {
    const { container } = render(<DensityProvider value="compact"><EmailCompose data={{ gmailUrl: '', mailto: '' }} /></DensityProvider>);
    expect(container.textContent).toMatch(/nobody yet.*No subject yet.*No words yet\..*Nobody is in To yet\./s);
  });

  it('carries every change into the mail that opens, and goes back to the first version', () => {
    render(<EmailCompose data={draft} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'The words of the mail' }), { target: { value: 'Yes & no.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add somebody who gets a copy' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Cc' }), { target: { value: 'Lee <lee@example.org>' } });
    expect(gmail().get('body')).toBe('Yes & no.');
    expect(gmail().get('cc')).toBe('lee@example.org');
    fireEvent.click(screen.getByRole('button', { name: 'Back to the first version' }));
    expect(gmail().get('body')).toBe(draft.body);
  });

  it('points at what is still to fill in', () => {
    render(<EmailCompose data={{ ...draft, body: 'Dear [Name], the quote is attached.' }} />);
    expect(screen.getByText(/It speaks of a file, and none goes along/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Show me' })[0]);
    const words = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'The words of the mail' });
    expect(words).toHaveFocus();
    expect(words.value.slice(words.selectionStart, words.selectionEnd)).toBe('[Name]');
  });

  it('asks the chat for another version, with the words as they are now', () => {
    const asked: string[] = [];
    const hear = (e: Event) => { asked.push((e as CustomEvent).detail.text); e.preventDefault(); };
    window.addEventListener('dreamstream:send', hear);
    render(<EmailCompose data={draft} />);
    fireEvent.click(screen.getByRole('button', { name: 'Shorter' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'The words of the mail' }), { target: { value: 'My own words.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Warmer' }));
    window.removeEventListener('dreamstream:send', hear);
    expect(asked).toEqual(['Make that email shorter, with nothing important left out.', 'Make this email warmer and more personal. This is how it reads now:\n\nMy own words.']);
  });

  it('has no way to send', () => {
    render(<EmailCompose data={draft} />);
    for (const b of [...screen.getAllByRole('button'), ...screen.getAllByRole('link')]) expect(b.textContent).not.toMatch(/\bsend\b/i);
  });
});
