// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EmailConsole } from './EmailConsole';
import { previewEmail } from '../../services/adminEmail';

// The compose preview names a link the email will go out without.

vi.mock('../../services/adminEmail', () => ({
  listEmailTemplates: vi.fn(async () => ({ configured: true, templates: [{ name: 'announcement', kind: 'essential', composable: true }] })),
  getEmailUsage: vi.fn(async () => ({ day: 0, month: 0 })),
  previewEmail: vi.fn()
}));

afterEach(cleanup);

const preview = { subject: 'Studio notice', html: '<p>Notice</p>', text: 'Notice', kind: 'essential' };

describe('email console link notice', () => {
  it('says which link the email goes out without', async () => {
    vi.mocked(previewEmail).mockResolvedValueOnce({ ...preview, droppedLinks: ['ctaUrl'] });
    render(<EmailConsole />);
    fireEvent.click(screen.getByRole('button', { name: /Preview/ }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Left out: the button URL. It isn’t on one of our sites, so the email goes out without it.'
    );
  });

  it('shows no notice when every link is kept', async () => {
    vi.mocked(previewEmail).mockResolvedValueOnce(preview);
    render(<EmailConsole />);
    fireEvent.click(screen.getByRole('button', { name: /Preview/ }));
    expect(await screen.findByText(/Preview — Studio notice/)).toBeVisible();
    expect(screen.queryByText(/Left out/)).toBeNull();
  });

  it('tells the admin which sites a button may open', async () => {
    render(<EmailConsole />);
    await screen.findByRole('option', { name: 'announcement (essential)' });
    expect(screen.getByText(/Links open only our own sites/)).toBeVisible();
  });
});
