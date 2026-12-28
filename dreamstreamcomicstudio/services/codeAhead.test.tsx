import React, { Suspense } from 'react';
import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { codeAhead } from './lazyImportWithRetry';

const Form = () => <p>the form</p>;

describe('code fetched before its button is pressed', () => {
  it('is drawn in the same frame once it is here, with one request', async () => {
    const importer = vi.fn(async () => ({ Form }));
    const ahead = codeAhead(importer);
    const Ahead = () => React.createElement(ahead.read().Form);
    await Promise.all([ahead.fetch(), ahead.fetch()]);
    render(<Suspense fallback="waiting"><Ahead /></Suspense>);
    expect(screen.getByText('the form')).toBeInTheDocument();
    expect(importer).toHaveBeenCalledTimes(1);
  });

  it('is waited for when it is not here yet, and a fetch that failed ahead of time is asked for again', async () => {
    const importer = vi.fn<() => Promise<{ Form: typeof Form }>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ Form });
    const ahead = codeAhead(importer);
    const Ahead = () => React.createElement(ahead.read().Form);
    await ahead.fetch();
    await act(async () => void render(<Suspense fallback="waiting"><Ahead /></Suspense>));
    expect(await screen.findByText('the form')).toBeInTheDocument();
    expect(importer).toHaveBeenCalledTimes(2);
  });
});
