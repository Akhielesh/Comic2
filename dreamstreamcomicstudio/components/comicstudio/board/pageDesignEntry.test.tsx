// The ways into the Page design sheet (LAY-4): offered where a comic can wear a design and composed pages are on (or it
// already wears one, so it can be changed or taken off); hidden for a handmade book, a webtoon and, without composed
// pages, a comic with none; Change opens the sheet, loaded on demand. Synthetic comics only.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import type { ComicDoc } from '../../../shared/comic/doc';
import { designGalleryDoc } from '../layout/designGalleryDoc';
import { makeStudio } from './__fixtures__/sampleDoc';
import { PageDesignButton, PageDesignRow, pageDesignOffered, pageDesignWords } from './PageDesignEntry';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-page-design-entry' } }) }));

afterEach(() => cleanup());

const COMPOSED: StudioCaps = { ...DEFAULT_CAPS, composedPages: true };
const handmade = (doc: ComicDoc): ComicDoc => ({ ...doc, handmade: { status: 'ready' } as unknown as ComicDoc['handmade'] });
const webtoon = (doc: ComicDoc): ComicDoc => ({ ...doc, format: { ...doc.format, kind: 'webtoon' } });

describe('pageDesignOffered', () => {
  it('needs composed pages, or a design already on the pages', () => {
    expect(pageDesignOffered(designGalleryDoc(), DEFAULT_CAPS)).toBe(false);
    expect(pageDesignOffered(designGalleryDoc(), COMPOSED)).toBe(true);
    expect(pageDesignOffered(designGalleryDoc({ design: { id: 'poster' } }), DEFAULT_CAPS)).toBe(true);
    expect(pageDesignOffered(null, COMPOSED)).toBe(false);
  });

  it('never for a handmade book or a webtoon', () => {
    expect(pageDesignOffered(handmade(designGalleryDoc({ design: { id: 'poster' } })), COMPOSED)).toBe(false);
    expect(pageDesignOffered(webtoon(designGalleryDoc()), COMPOSED)).toBe(false);
  });

  it('names the design, Classic when there is none', () => {
    expect(pageDesignWords(designGalleryDoc())).toBe('Classic');
    expect(pageDesignWords(designGalleryDoc({ design: { id: 'story_under' } }))).toBe('Story text under');
  });
});

describe('PageDesignRow', () => {
  it('is hidden without composed pages', () => {
    const doc = designGalleryDoc();
    render(<PageDesignRow studio={makeStudio(doc)} doc={doc} />);
    expect(screen.queryByTestId('page-design-row')).toBeNull();
  });

  it('is hidden for a handmade book', () => {
    const doc = handmade(designGalleryDoc());
    render(<PageDesignRow studio={makeStudio(doc, { caps: COMPOSED })} doc={doc} />);
    expect(screen.queryByTestId('page-design-row')).toBeNull();
  });

  it('says the design and opens the sheet on Change', async () => {
    const doc = designGalleryDoc({ design: { id: 'poster' } });
    render(<PageDesignRow studio={makeStudio(doc)} doc={doc} />);
    expect(screen.getByTestId('page-design-row').textContent).toContain('Page design: Poster panorama');
    const change = screen.getByRole('button', { name: 'Change the page design' });
    expect(change.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(change);
    expect(await screen.findByTestId('page-design-sheet')).toBeTruthy();
    expect(change.getAttribute('aria-expanded')).toBe('true');
  });
});

describe('PageDesignButton', () => {
  it('opens the sheet from the page editor', async () => {
    const doc = designGalleryDoc();
    render(<PageDesignButton studio={makeStudio(doc, { caps: COMPOSED })} doc={doc} />);
    fireEvent.click(screen.getByTestId('editor-page-design'));
    expect(await screen.findByTestId('page-design-sheet')).toBeTruthy();
  });

  it('is hidden without composed pages', () => {
    const doc = designGalleryDoc();
    render(<PageDesignButton studio={makeStudio(doc)} doc={doc} />);
    expect(screen.queryByTestId('editor-page-design')).toBeNull();
  });
});
