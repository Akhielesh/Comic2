// code-chat-v4-context-blank: Chat's DreamStream connector and the assistant's workspace summaries described every
// Comic Studio (v4) comic from its listing mirror's empty classic fields (step 0, no scenes, no panels), so "how far
// along is my comic?" was answered "it has nothing in it". The rows are now the mirror's own facts, and they survive
// the server's allowlist (server/src/ai/assistantPolicy.ts) as sent.
import { describe, expect, it } from 'vitest';
import type { ComicState, Project } from '../types';
import { studioComicSnapshot, toAssistantProjectSummary } from './assistantRows';
import { assistantProjectSnapshot } from './assistantContext';
import { sanitizeAssistantContext } from '../server/src/ai/assistantPolicy';

/** The mirror a v4 comic's listing row carries (synthetic). */
const v4 = (extra: Record<string, unknown> = {}): Project => ({
  id: 'v4-comic', name: 'The Lighthouse Keeper', createdAt: 1, updatedAt: 9,
  state: {
    studioVersion: 4, pipelineMode: 'classic', step: 0, scenes: [], panels: [], characters: [], items: [], locations: [], styleVariants: [],
    overview: ' A keeper and a storm that will not end. ', styleCategory: 'Ink wash', studioPages: 12, studioRendered: 6, coverImageId: 'u/cover.png',
    ...extra
  } as unknown as ComicState
});
const classic = (): Project => ({
  id: 'classic', name: 'Old wizard comic', createdAt: 1, updatedAt: 4,
  state: { step: 3, scenes: [{ id: 1 }], panels: [{ id: 'a', imageId: 'u/a.png' }, { id: 'b' }], characters: [], items: [], locations: [], styleVariants: [] } as unknown as ComicState
});

describe('toAssistantProjectSummary', () => {
  it('describes a v4 comic from its mirror: title, logline, pages planned and drawn, style, cover', () => {
    expect(toAssistantProjectSummary(v4())).toEqual({
      id: 'v4-comic', updatedAt: 9, kind: 'comic_studio', title: 'The Lighthouse Keeper',
      logline: 'A keeper and a storm that will not end.', pagesPlanned: 12, pagesDrawn: 6, styleCategory: 'Ink wash', hasCover: true
    });
  });

  it('never sends the mirror’s empty classic step, scenes or panels for a v4 comic', () => {
    const row = toAssistantProjectSummary(v4()) as Record<string, unknown>;
    for (const key of ['step', 'scenes', 'panels', 'panelCount', 'generatedPanels', 'name']) expect(row).not.toHaveProperty(key);
  });

  it('an older v4 row with no pages or logline yet reads as planned 0, not as a classic project', () => {
    expect(toAssistantProjectSummary(v4({ studioPages: undefined, studioRendered: undefined, overview: '', styleCategory: '', coverImageId: undefined })))
      .toEqual({ id: 'v4-comic', updatedAt: 9, kind: 'comic_studio', title: 'The Lighthouse Keeper', pagesPlanned: 0, pagesDrawn: 0, hasCover: false });
  });

  it('a classic project keeps its step and the allowlisted panel counts', () => {
    expect(toAssistantProjectSummary(classic())).toEqual({ id: 'classic', name: 'Old wizard comic', step: 3, updatedAt: 4, panelCount: 2, generatedPanels: 1, hasCover: false });
  });

  it('survives the server allowlist unchanged (what Chat sends is what the model reads)', () => {
    const rows = [v4(), classic()].map(toAssistantProjectSummary);
    expect(sanitizeAssistantContext({ view: 'chat', allProjectsSummary: rows }, { isAuthenticated: true }).allProjectsSummary).toEqual(rows);
  });
});

describe('the active project snapshot', () => {
  it('a v4 comic gets its mirror facts, not empty scenes and panels', () => {
    const snapshot = assistantProjectSnapshot(v4());
    expect(snapshot).toEqual(studioComicSnapshot(v4()));
    expect(snapshot).toMatchObject({ kind: 'comic_studio', title: 'The Lighthouse Keeper', pages: { planned: 12, drawn: 6 }, style: { category: 'Ink wash' }, cover: { ready: true } });
    expect(snapshot).not.toHaveProperty('counts');
  });

  it('a classic project keeps the full classic snapshot', () => {
    expect(assistantProjectSnapshot(classic())).toMatchObject({ counts: { scenes: 1, panels: 2 } });
  });
});
