// code-chat-v4-context-blank: Chat's DreamStream connector and the assistant's workspace summaries described every
// Comic Studio (v4) comic from its listing mirror's empty classic fields (step 0, no scenes, no panels), so "how far
// along is my comic?" was answered "it has nothing in it". The rows are now the mirror's own facts, and they survive
// the server's allowlist (server/src/ai/assistantPolicy.ts) as sent.
import { describe, expect, it } from 'vitest';
import type { ComicState, Project } from '../types';
import { buildDreamStreamContext, studioComicSnapshot, toAssistantProjectSummary } from './assistantRows';
import { assistantProjectSnapshot } from './assistantContext';
import { ASSISTANT_CONTEXT_MAX_CHARS, assistantContextJson, sanitizeAssistantContext } from '../server/src/ai/assistantPolicy';

/** The mirror a v4 comic's listing row carries (synthetic). */
const v4 = (extra: Record<string, unknown> = {}): Project => ({
  id: 'v4-comic', name: 'The Lighthouse Keeper', createdAt: 1, updatedAt: 9,
  state: {
    studioVersion: 4, pipelineMode: 'classic', step: 0, scenes: [], panels: [], characters: [], items: [], locations: [], styleVariants: [],
    overview: ' A keeper and a storm that will not end. ', styleCategory: 'Ink wash', studioPages: 12, studioRendered: 6, coverImageId: 'u/comic/pages/1.png',
    ...extra
  } as unknown as ComicState
});
const classic = (): Project => ({
  id: 'classic', name: 'Old wizard comic', createdAt: 1, updatedAt: 4,
  state: { step: 3, scenes: [{ id: 1 }], panels: [{ id: 'a', imageId: 'u/a.png' }, { id: 'b' }], characters: [], items: [], locations: [], styleVariants: [] } as unknown as ComicState
});

describe('toAssistantProjectSummary', () => {
  it('describes a v4 comic from its mirror: title, logline, pages planned and drawn, style', () => {
    expect(toAssistantProjectSummary(v4())).toEqual({
      id: 'v4-comic', updatedAt: 9, kind: 'comic_studio', title: 'The Lighthouse Keeper',
      logline: 'A keeper and a storm that will not end.', pagesPlanned: 12, pagesDrawn: 6, styleCategory: 'Ink wash'
    });
  });

  it('never says a v4 comic has a cover: the mirror’s coverImageId falls back to the first drawn page', () => {
    // No cover made yet, page 1 drawn: the listing mirror's coverImageId is that page (server/src/comic/store.ts).
    const row = toAssistantProjectSummary(v4()) as Record<string, unknown>;
    expect(row).not.toHaveProperty('hasCover');
    expect(studioComicSnapshot(v4())).not.toHaveProperty('cover');
  });

  it('never sends the mirror’s empty classic step, scenes or panels for a v4 comic', () => {
    const row = toAssistantProjectSummary(v4()) as Record<string, unknown>;
    for (const key of ['step', 'scenes', 'panels', 'panelCount', 'generatedPanels', 'name']) expect(row).not.toHaveProperty(key);
  });

  it('an older v4 row with no pages or logline yet reads as planned 0, not as a classic project', () => {
    expect(toAssistantProjectSummary(v4({ studioPages: undefined, studioRendered: undefined, overview: '', styleCategory: '', coverImageId: undefined })))
      .toEqual({ id: 'v4-comic', updatedAt: 9, kind: 'comic_studio', title: 'The Lighthouse Keeper', pagesPlanned: 0, pagesDrawn: 0 });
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
    expect(snapshot).toMatchObject({ kind: 'comic_studio', title: 'The Lighthouse Keeper', pages: { planned: 12, drawn: 6 }, style: { category: 'Ink wash' } });
    expect(snapshot).not.toHaveProperty('counts');
  });

  it('a classic project keeps the full classic snapshot', () => {
    expect(assistantProjectSnapshot(classic())).toMatchObject({ counts: { scenes: 1, panels: 2 } });
  });
});

// Chat's DreamStream connector (components/chat/AIChatPlatform.tsx) used to send step, scenes and panels, which the
// server's allowlist dropped, so every Comic Studio comic reached the model as an empty row.
describe('Chat’s DreamStream connector context', () => {
  it('sends the allowlisted rows (no classic step, scenes or panels for a v4 comic) and survives the server unchanged', () => {
    const context = buildDreamStreamContext([v4(), classic()]);
    expect(context.allProjectsSummary).toEqual([v4(), classic()].map(toAssistantProjectSummary));
    const [studioRow] = context.allProjectsSummary as Record<string, unknown>[];
    for (const key of ['step', 'scenes', 'panels', 'isGenerating']) expect(studioRow).not.toHaveProperty(key);
    expect(context.appSnapshot).toMatchObject({ view: 'chat', totalProjects: 2, lastUpdatedProject: { id: 'v4-comic', name: 'The Lighthouse Keeper', updatedAt: 9 } });
    // server/src/routes/chat.ts re-sanitizes with no showMoney: what Chat sends is what the model reads.
    const safe = sanitizeAssistantContext(context, { isAuthenticated: true });
    expect(safe.allProjectsSummary).toEqual(context.allProjectsSummary);
    expect(safe.appSnapshot).toEqual(context.appSnapshot);
  });

  it('30 comics with 400-character loglines reach the model whole, with the comic count and the last one updated', () => {
    // server/src/routes/chat.ts: sanitize, then assistantContextJson (the 12,000-character budget, by whole rows).
    const many = Array.from({ length: 30 }, () => v4({ overview: `${'A storm over the harbour. '.repeat(16)}`.slice(0, 400) }))
      .map((project, i) => ({ ...project, id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, name: `Synthetic comic number ${i}` }));
    const raw = assistantContextJson(sanitizeAssistantContext(buildDreamStreamContext(many), { isAuthenticated: true }));
    expect(raw.length).toBeLessThanOrEqual(ASSISTANT_CONTEXT_MAX_CHARS);
    const parsed = JSON.parse(raw);
    expect(parsed.appSnapshot).toMatchObject({ totalProjects: 30, lastUpdatedProject: { name: 'Synthetic comic number 0' } });
    expect(parsed.allProjectsSummary).toHaveLength(30);
    expect(parsed.allProjectsSummary[29]).toMatchObject({ title: 'Synthetic comic number 29', pagesPlanned: 12, pagesDrawn: 6 });
  });

  it('caps the rows at 30 comics and still counts them all', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ ...v4(), id: `v4-${i}` }));
    const context = buildDreamStreamContext(many);
    expect(context.allProjectsSummary).toHaveLength(30);
    expect(context.appSnapshot).toMatchObject({ totalProjects: 40 });
  });
});
