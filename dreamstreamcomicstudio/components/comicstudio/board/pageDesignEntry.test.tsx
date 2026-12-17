// The ways into the Page design sheet (LAY-4): offered where a comic can wear a design and composed pages are on (or it
// already wears one, so it can be changed or taken off); hidden for a handmade book, a webtoon and, without composed
// pages, a comic with none; Change opens the sheet, loaded on demand. Synthetic comics only.

import React from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities';
import type { ComicDoc } from '../../../shared/comic/doc';
import { designGalleryDoc } from '../layout/designGalleryDoc';
import { makeStudio } from './__fixtures__/sampleDoc';
import { crowdedNote, PageDesignButton, PageDesignRow, pageDesignOffered, pageDesignWords } from './PageDesignEntry';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-page-design-entry' } }) }));

afterEach(() => cleanup());

// The sheet is a lazy chunk: load it first, so the waits below are for the sheet opening, not for a cold module transform.
beforeAll(async () => {
  await import('../layout/PageDesignSheet');
});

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

describe('crowded words under the art', () => {
  const long = 'The oars dipped in the dark water and the light on the far shore grew no nearer at all. ';
  const crowdedDoc = (): ComicDoc => {
    const doc = designGalleryDoc({ design: { id: 'story_under' } });
    doc.pages[1].panels[0].lines[0].text = long.repeat(16);
    const target = doc.pages[0].panels[0].lines[0];
    doc.i18n = {
      editions: { es: { lang: 'es', lines: { [target.id]: { text: long.repeat(16), status: 'machine', sourceHash: '', at: 0 } }, balloons: {}, register: 'everyday' } },
      glossary: []
    };
    return doc;
  };

  it('says where, in words: the pages, then each edition by name, and what to do', () => {
    const doc = designGalleryDoc({ design: { id: 'story_under' } });
    const own = doc.format.language;
    expect(crowdedNote(doc, [])).toBe('');
    expect(
      crowdedNote(doc, [
        { pageId: 'a', n: 3, lang: own },
        { pageId: 'b', n: 5, lang: 'es' },
        { pageId: 'c', n: 2, lang: 'es' }
      ])
    ).toBe('The words under the art are crowded on page 3; pages 2 and 5 in Spanish, so they are set smaller to fit. Shorten them, or pick a design with more room (free).');
    expect(crowdedNote(doc, [{ pageId: 'a', n: 3, lang: own }], { thisPage: true })).toBe(
      'The words under the art on this page are crowded, so they are set smaller to fit. Shorten them, or pick a design with more room (free).'
    );
    expect(crowdedNote(doc, [{ pageId: 'a', n: 3, lang: 'es' }], { thisPage: true })).toContain('on this page are crowded in Spanish,');
  });

  it('the row names the crowded pages, the editor button the page being edited; a quiet book says nothing', () => {
    const doc = crowdedDoc();
    render(<PageDesignRow studio={makeStudio(doc)} doc={doc} />);
    const note = screen.getByTestId('page-design-crowded');
    expect(note.textContent).toContain('page 2');
    expect(note.textContent).toContain('page 1 in Spanish');
    cleanup();
    render(<PageDesignButton studio={makeStudio(doc)} doc={doc} pageId={doc.pages[0].id} />);
    const button = screen.getByTestId('editor-page-design');
    expect(button.dataset.crowded).toBe('true');
    expect(button.textContent).toContain('Page design · crowded words');
    expect(button.getAttribute('aria-description')).toContain('on this page are crowded in Spanish');
    cleanup();
    const quiet = designGalleryDoc({ design: { id: 'story_under' } });
    render(<PageDesignRow studio={makeStudio(quiet)} doc={quiet} />);
    expect(screen.queryByTestId('page-design-crowded')).toBeNull();
    cleanup();
    render(<PageDesignButton studio={makeStudio(quiet)} doc={quiet} pageId={quiet.pages[0].id} />);
    expect(screen.getByTestId('editor-page-design').dataset.crowded).toBeUndefined();
    expect(screen.getByTestId('editor-page-design').textContent).not.toContain('crowded');
  });
});
