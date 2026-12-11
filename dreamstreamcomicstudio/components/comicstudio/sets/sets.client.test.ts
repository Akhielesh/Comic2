// PUB-2 client pieces: My comics' series stacks, the side panel's nesting, the Previously… page, the title page's series
// line and the plates' page-design colours. Synthetic docs, ids and titles only.
import { describe, expect, it } from 'vitest';
import type { ComicDoc } from '../../../shared/comic/doc';
import { bookSequence } from '../../../shared/comic/book';
import { DEFAULT_PLATE_COLORS, plateThemeOf } from '../../../shared/comic/release/plateTheme';
import { previouslyText, titlePlateSeriesLine } from '../../../shared/comic/release/set';
import type { ComicStageRow } from '../../../services/comicWorkspaceActivity';
import { makeSampleDoc } from '../conversation/testing/fixtures';
import { readerItems } from '../reader/readerModel';
import { plateLayout, PLATE_COLORS } from '../timeline/plates';
import { ghostPlates, plateOffPatch } from '../timeline/bookModel';
import { panelComics } from '../panel/panelModel';
import { groupSeries, issueStatus, moveId, movedWords, nextIssueEntry, seriesCardModel, stackLine } from './setsModel';

const issueDoc = (extra: Partial<ComicDoc> = {}): ComicDoc =>
  makeSampleDoc({
    memberOf: [{ setId: 'set_moon', kind: 'series', n: 2, title: 'Moon Pirates' }],
    book: { ...makeSampleDoc().book!, titlePage: true, previously: { on: true, text: 'The crew found a map to the far side.' } },
    ...extra
  } as Partial<ComicDoc>);

const textOf = (layout: ReturnType<typeof plateLayout>, id: string) => layout.texts.find((t) => t.id === id)?.lines.join(' ') ?? '';

describe('the Previously… page', () => {
  it('sits after the title page in the book and opens the reader, while on with words', () => {
    const doc = issueDoc();
    const kinds = bookSequence(doc).map((s) => s.kind);
    expect(kinds.indexOf('previously')).toBe(kinds.indexOf('title') + 1);
    expect(readerItems(doc).map((i) => i.key)).toContain('previously');
    const layout = plateLayout(doc, 'previously');
    expect(textOf(layout, 'heading')).toBe('Previously…');
    expect(textOf(layout, 'recap')).toContain('far side');
  });

  it('is left out when off or empty, and older comics keep exactly their book', () => {
    const off = issueDoc({ book: { ...makeSampleDoc().book!, previously: { on: false, text: 'kept' } } } as Partial<ComicDoc>);
    expect(previouslyText(off)).toBe('');
    expect(bookSequence(off).some((s) => s.kind === 'previously')).toBe(false);
    const plain = makeSampleDoc();
    expect(bookSequence(plain).some((s) => s.kind === 'previously')).toBe(false);
    expect(readerItems(plain).some((i) => i.key === 'previously')).toBe(false);
  });

  it('switches off keeping its words, and comes back with them', () => {
    const off = issueDoc({ book: { ...makeSampleDoc().book!, previously: { on: false, text: 'The map burned.' } } } as Partial<ComicDoc>);
    expect(ghostPlates(off).find((g) => g.kind === 'previously')?.patch).toEqual({ previously: { on: true, text: 'The map burned.' } });
    expect(plateOffPatch('previously', issueDoc().book)).toEqual({ previously: { on: false, text: 'The crew found a map to the far side.' } });
  });
});

describe('the title page series line', () => {
  it('reads the owner pointer in the studio and the public pointer in a reader', () => {
    expect(titlePlateSeriesLine(issueDoc())).toBe('Issue 2 of Moon Pirates');
    const pub = makeSampleDoc({ issueOf: { slug: 'MoonPirates0000x1', title: 'Moon Pirates', n: 3, count: 4 } } as Partial<ComicDoc>);
    expect(titlePlateSeriesLine(pub)).toBe('Issue 3 of Moon Pirates');
    expect(textOf(plateLayout(issueDoc(), 'title'), 'series')).toBe('Issue 2 of Moon Pirates');
    expect(plateLayout(makeSampleDoc(), 'title').texts.some((t) => t.id === 'series')).toBe(false);
  });
});

describe('plate colours', () => {
  it('keep the plates’ own paper without a page design, and take the design’s paper with one', () => {
    const plain = makeSampleDoc();
    expect(plateThemeOf(plain)).toEqual(DEFAULT_PLATE_COLORS);
    expect(plateLayout(plain, 'end').colors).toEqual(PLATE_COLORS);
    const designed = makeSampleDoc({ pageDesign: { id: 'editorial', paper: 'kraft' } } as Partial<ComicDoc>);
    const colors = plateThemeOf(designed);
    expect(colors.paper).not.toBe(DEFAULT_PLATE_COLORS.paper);
    expect(plateLayout(designed, 'previously').colors).toEqual(colors);
  });
});

const row = (r: Partial<ComicStageRow>): ComicStageRow => ({ id: 'x', attention: null, ...r }) as ComicStageRow;

describe('My comics series stacks', () => {
  const projects = [{ id: 'set_moon' }, { id: 'i1' }, { id: 'i2' }, { id: 'lone' }, { id: 'orphan' }];
  const rows = new Map<string, ComicStageRow>([
    ['set_moon', row({ id: 'set_moon', set: { kind: 'series', count: 2 } })],
    ['i1', row({ id: 'i1', series: { setId: 'set_moon', n: 1 } })],
    ['i2', row({ id: 'i2', series: { setId: 'set_moon', n: 2 }, working: true })],
    ['orphan', row({ id: 'orphan', series: { setId: 'set_gone', n: 4 } })]
  ]);

  it('fold issues under their series, in issue order, and keep an issue whose series is not listed', () => {
    const { top, groups } = groupSeries(projects, rows);
    expect(top.map((p) => p.id)).toEqual(['set_moon', 'lone', 'orphan']);
    expect(groups.get('set_moon')?.issues).toEqual([
      { id: 'i1', n: 1 },
      { id: 'i2', n: 2 }
    ]);
  });

  it('say how many issues and where the latest stands, and start the next from the latest', () => {
    const { groups } = groupSeries(projects, rows);
    const base = { stage: null, pending: true, stageWord: 'Drawing', status: 'x', next: null, canRead: true };
    const model = seriesCardModel(base, groups.get('set_moon')!, new Map(), rows);
    expect(model.status).toBe('2 issues · Issue 2 drawing');
    expect(model.stageWord).toBe('Series');
    expect(model.series).toEqual({ count: 2 });
    expect(model.nextIssue).toEqual({ from: 'i2', n: 3 });
    expect(model.canRead).toBe(false);
  });

  it('offer Start issue 2 on a lone comic, the next number on an unfolded issue, none on a series', () => {
    expect(nextIssueEntry('lone', undefined)).toEqual({ from: 'lone', n: 2 });
    expect(nextIssueEntry('orphan', rows.get('orphan'))).toEqual({ from: 'orphan', n: 5 });
    expect(nextIssueEntry('set_moon', rows.get('set_moon'))).toBeUndefined();
  });

  it('word issue status and moves plainly', () => {
    expect(issueStatus({ isPublic: true }, undefined)).toBe('published');
    expect(issueStatus({}, { working: true } as ComicStageRow)).toBe('drawing');
    expect(stackLine(1)).toBe('1 issue');
    expect(moveId(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b']);
    expect(moveId(['a', 'b'], 'a', -1)).toEqual(['a', 'b']);
    expect(movedWords(3, 2)).toBe('Issue 3 moved to 2');
  });
});

describe('the side panel', () => {
  it('lists each issue indented right under its series in the same group', () => {
    const now = 1_000_000;
    const projects = [
      { id: 'set_moon', name: 'Moon Pirates', updatedAt: now - 50, createdAt: 0, state: { studioVersion: 4 } },
      { id: 'i2', name: 'Moon Pirates · Issue 2', updatedAt: now - 10, createdAt: 0, state: { studioVersion: 4 } },
      { id: 'i1', name: 'Moon Pirates · Issue 1', updatedAt: now - 20, createdAt: 0, state: { studioVersion: 4 } },
      { id: 'other', name: 'Other', updatedAt: now - 30, createdAt: 0, state: { studioVersion: 4 } }
    ] as never[];
    const stageRows = new Map<string, ComicStageRow>([
      ['set_moon', row({ id: 'set_moon', set: { kind: 'series', count: 2 } })],
      ['i1', row({ id: 'i1', series: { setId: 'set_moon', n: 1 } })],
      ['i2', row({ id: 'i2', series: { setId: 'set_moon', n: 2 } })],
      ['other', row({ id: 'other' })]
    ]);
    const { groups } = panelComics({ projects, projectsLoaded: true, rows: [], stageRows, now, recentLimit: 10 });
    const recent = groups.find((g) => g.group === 'recent')!.comics;
    expect(recent.map((c) => c.id)).toEqual(['other', 'set_moon', 'i1', 'i2']);
    expect(recent.find((c) => c.id === 'i1')?.nestedIn).toBe('set_moon');
    expect(recent.find((c) => c.id === 'set_moon')?.status).toBe('Series · 2 issues');
    expect(recent.find((c) => c.id === 'other')?.nestedIn).toBeUndefined();
  });
});
