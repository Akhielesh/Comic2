// @vitest-environment jsdom
// "Use this look" landing in one of the person's comics (STY-5; style-from-drawings.md § Studio Originals as looks): once
// the comic has loaded the look is adopted once (library_use original:<key>, free), the Undo toast names the book, a
// look already there says so and adds nothing, and a refusal with no note in the chat says its one sentence.
// Synthetic data only.
import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComicDoc } from '../../../shared/comic/doc';
import { ToastHost, resetToastsForTests } from '../../ds/Toast';
import { makeFakeStudio, makeSampleDoc } from '../conversation/testing/fixtures';
import type { StudioController } from '../types';
import { PendingLookAdopt } from './PendingLookAdopt';

afterEach(() => {
  cleanup();
  act(() => resetToastsForTests());
});

const OK = { ok: true, gated: false, aborted: false, retryable: false };

const studioOf = (doc: ComicDoc | null, act = vi.fn(async () => OK)) => makeFakeStudio({ doc, act: act as never }) as unknown as StudioController & { act: typeof act };

describe('PendingLookAdopt', () => {
  it('waits for the comic, adopts the look once, free, and offers Undo', async () => {
    const actSpy = vi.fn(async () => OK);
    const onDone = vi.fn();
    const loading = studioOf(null, actSpy);
    const { rerender } = render(<PendingLookAdopt studio={loading} lookKey="glass-hills" onDone={onDone} />);
    expect(actSpy).not.toHaveBeenCalled();
    const ready = studioOf(makeSampleDoc(), actSpy);
    rerender(<PendingLookAdopt studio={ready} lookKey="glass-hills" onDone={onDone} />);
    await waitFor(() => expect(actSpy).toHaveBeenCalledWith({ type: 'library_use', itemId: 'original:glass-hills' }));
    expect(await screen.findByText('Added the look of West of the Glass Hills · free')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Undo/ })).toBeInTheDocument();
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    rerender(<PendingLookAdopt studio={studioOf(makeSampleDoc(), actSpy)} lookKey="glass-hills" onDone={onDone} />);
    expect(actSpy).toHaveBeenCalledTimes(1);
  });

  it('a look already there says so and adds nothing', async () => {
    const doc = makeSampleDoc();
    doc.style.refs = [{ path: 'u/o/p/x/ref/k.webp', role: 'inspiration', addedBy: 'library', provenance: { kind: 'original', key: 'fox', title: 'The Fox Who Borrowed Tomorrow', item: 'original:fox' } } as never];
    const studio = studioOf(doc);
    render(
      <>
        <PendingLookAdopt studio={studio} lookKey="fox" />
        <ToastHost />
      </>
    );
    expect(await screen.findByText('The look of The Fox Who Borrowed Tomorrow is already there.')).toBeInTheDocument();
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('a refusal with no note in the chat says its one sentence', async () => {
    const refuse = vi.fn(async () => ({ ok: false, error: "That one is rated above this comic's G limit.", code: 'CONTENT_POLICY', gated: false, aborted: false, retryable: false }));
    const onDone = vi.fn();
    render(
      <>
        <PendingLookAdopt studio={studioOf(makeSampleDoc(), refuse)} lookKey="fox" onDone={onDone} />
        <ToastHost />
      </>
    );
    expect(await screen.findByText("That one is rated above this comic's G limit.")).toBeInTheDocument();
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  });

  it('a key that is not one of the published nine adopts nothing', async () => {
    const studio = studioOf(makeSampleDoc());
    const onDone = vi.fn();
    render(<PendingLookAdopt studio={studio} lookKey="tide" onDone={onDone} />);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(studio.act).not.toHaveBeenCalled();
  });
});
