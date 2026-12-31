// W1.9: the slide deck card. It previews every slide from the DeckSpec, downloads a real .pptx through
// services/platformExport (exportPptx, then downloadPlatformFile), shows friendlyExportError when the export fails,
// blocks the download while content overlaps, and never shows '$' to a governed person.
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

const exporter = vi.hoisted(() => ({ exportPptx: vi.fn(), downloadPlatformFile: vi.fn() }));
vi.mock('../../../services/platformExport', () => exporter);

import { DeckDraftCard, deckPreviewTheme } from './DeckDraftCard';
import { deckDraftDemo } from '../ComponentGallery';
import { GALLERY_DEMOS } from '../ComponentGallery';
import type { DeckDraftArtifact } from '../../../apiTypes';
import { ExportError } from '../../comicstudio/export/errors';
import { checkDeckSpec, deckOverlaps } from '../../../packages/platform-core/src/models/deck/index';
import { textOn } from '../../../packages/platform-render/src/style';

const file = { blob: new Blob(['x']), fileName: 'deck.pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', size: 1 };

beforeEach(() => {
  exporter.exportPptx.mockReset().mockResolvedValue(file);
  exporter.downloadPlatformFile.mockReset();
});

describe('DeckDraftCard', () => {
  it('downloads through exportPptx(deck) then downloadPlatformFile(file)', async () => {
    render(<DeckDraftCard data={deckDraftDemo} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /download \.pptx/i }));
    });
    expect(exporter.exportPptx).toHaveBeenCalledTimes(1);
    expect(exporter.exportPptx.mock.calls[0][0]).toBe(deckDraftDemo.deck);
    expect(exporter.exportPptx.mock.calls[0][1]).toEqual({ fileName: deckDraftDemo.deck.title });
    expect(exporter.downloadPlatformFile).toHaveBeenCalledWith(file);
    expect(screen.getByText(/Downloaded\./)).toBeTruthy();
  });

  it('shows the friendly export error when the export fails', async () => {
    exporter.exportPptx.mockRejectedValueOnce(new ExportError('This deck would be 41 MB, over the 40 MB limit. Try fewer pages or smaller pictures.', 'too_big'));
    render(<DeckDraftCard data={deckDraftDemo} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /download \.pptx/i }));
    });
    expect(screen.getByRole('alert').textContent).toBe('This deck would be 41 MB, over the 40 MB limit. Try fewer pages or smaller pictures.');
    expect(exporter.downloadPlatformFile).not.toHaveBeenCalled();
    exporter.exportPptx.mockRejectedValueOnce(new Error('chunk failed'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /download \.pptx/i }));
    });
    expect(screen.getByRole('alert').textContent).toBe('Something went wrong: chunk failed');
  });

  it('blocks the download while content overlaps, and outlines the overlapping elements', async () => {
    const overlapping = GALLERY_DEMOS.find((d) => d.title.startsWith('Slide deck — overlap'))!;
    const data = (overlapping.node as React.ReactElement<{ data: DeckDraftArtifact }>).props.data;
    const { container } = render(<DeckDraftCard data={data} />);
    const button = screen.getByRole('button', { name: /download \.pptx/i }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    await act(async () => {
      fireEvent.click(button);
    });
    expect(exporter.exportPptx).not.toHaveBeenCalled();
    expect(screen.getByText(/1 pair of elements overlap/)).toBeTruthy();
    const outlined = [...container.querySelectorAll<HTMLElement>('[data-element]')].filter((el) => el.style.outline.includes('dashed'));
    expect(outlined.map((el) => el.dataset.element).sort()).toEqual(['b2', 'c2']);
    // The demo's overlap list is what the model's own check reports for that deck.
    expect(deckOverlaps(data.deck).map((o) => ({ slideId: o.slideId, pairs: o.pairs.map((p) => [p.a, p.b]) }))).toEqual([{ slideId: 's2', pairs: [['b2', 'c2']] }]);
  });

  it('previews each slide and switches the large preview from the slide strip', () => {
    render(<DeckDraftCard data={deckDraftDemo} />);
    expect(screen.getByRole('img', { name: 'Slide 1 of 3: Season one' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show slide 3: Budget' }));
    expect(screen.getByRole('img', { name: 'Slide 3 of 3: Budget' })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Selected slide' })).getByText('Fit-out')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show slide 2: What we shipped' }));
    expect(screen.getByRole('img', { name: /bar chart: RSVPs by week/ })).toBeTruthy();
    expect(screen.getByText(/Lead with the RSVP numbers/)).toBeTruthy();
  });

  it('words with a colour of their own have it, and a picture fills its place or is shown whole', () => {
    const uri = 'data:image/png;base64,iVBORw0KGgo=';
    const image = (id: string, fit: 'cover' | 'contain') => ({ kind: 'image' as const, id, rect: [0, 0, 1, 1] as [number, number, number, number], layer: 'background' as const, ref: { kind: 'data' as const, dataUri: uri }, alt: `Picture ${id}`, fit });
    const deck: DeckDraftArtifact['deck'] = {
      v: 1,
      title: 'T',
      size: '16:9',
      theme: { preset: 'light' },
      slides: [{ id: 's1', layout: 'content', elements: [image('a', 'cover'), image('b', 'contain'), { kind: 'text', id: 't', rect: [0, 0, 1, 0.2], layer: 'content', role: 'title', align: 'left', color: '#12AB34', paragraphs: [{ runs: [{ text: '312' }] }] }] }]
    };
    render(<DeckDraftCard data={{ draftId: 'd', deck, overlaps: [], governed: true }} />);
    const slide = within(screen.getByRole('region', { name: 'Selected slide' }));
    expect(slide.getByText('312').closest<HTMLElement>('[style*="color"]')!.style.color).toBe('rgb(18, 171, 52)');
    expect(slide.getByRole('img', { name: 'Picture a' }).className).toContain('object-cover');
    expect(slide.getByRole('img', { name: 'Picture b' }).className).toContain('object-contain');
    expect(slide.getByRole('img', { name: 'Picture b' }).getAttribute('src')).toBe(uri);
  });

  it('a paragraph takes its direction from its first letter, a table from most of them, and code keeps its spaces', () => {
    const cell = (text: string) => ({ runs: [{ text }] });
    const deck: DeckDraftArtifact['deck'] = {
      v: 1,
      title: 'T',
      size: '16:9',
      theme: { preset: 'light' },
      slides: [{ id: 's1', layout: 'content', elements: [
        { kind: 'text', id: 't', rect: [0, 0, 1, 0.3], layer: 'content', align: 'left', paragraphs: [{ runs: [{ text: 'شمس' }], bullet: true, indent: 1 }, { runs: [{ text: '    print(i)', marks: ['code'] }] }] },
        { kind: 'text', id: 'n', rect: [0, 0.4, 1, 0.1], layer: 'content', align: 'right', paragraphs: [{ runs: [{ text: '7' }] }] },
        { kind: 'text', id: 'm', rect: [0, 0.4, 1, 0.1], layer: 'content', align: 'right', paragraphs: [{ runs: [{ text: 'AI يغير العالم' }], bullet: true }] },
        { kind: 'table', id: 'b', rect: [0, 0.5, 1, 0.5], layer: 'content', header: true, rows: [{ cells: [cell('KPI'), cell('السنة')] }, { cells: [cell('المبيعات'), cell('-5%')] }] }
      ] }]
    };
    render(<DeckDraftCard data={{ ...deckDraftDemo, deck }} />);
    const slide = within(screen.getByRole('region', { name: 'Selected slide' }));
    const point = slide.getByText('شمس').closest<HTMLElement>('[dir]')!;
    expect(point.dir).toBe('auto');
    // At the side where its language starts, with its indent there too.
    expect(point.closest<HTMLElement>('[style*="text-align"]')!.style.textAlign).toBe('start');
    expect(point.style.marginInlineStart).not.toBe('');
    expect(slide.getByText('7').closest<HTMLElement>('[style*="text-align"]')!.style.textAlign).toBe('right');
    // Set to the right, a point that begins with a Latin word still runs from there.
    expect(slide.getByText('AI يغير العالم').closest<HTMLElement>('[dir]')!.dir).toBe('rtl');
    expect(slide.getByText('السنة').closest('table')!.dir).toBe('rtl');
    expect(slide.getByText('KPI').closest('td')!.style.textAlign).toBe('right');
    // A minus stays before its number.
    expect(slide.getByText('-5%').closest('td')!.dir).toBe('ltr');
    expect(slide.getByText('print(i)').className).toContain('whitespace-pre-wrap');
  });

  it('the names under a chart get the room their letters take: a Japanese one twice that of a Latin one', () => {
    const legend = (first: string) => {
      const series = [first, 'B'].map((name) => ({ name, values: [1, 2] }));
      const deck: DeckDraftArtifact['deck'] = { v: 1, title: 'T', size: '16:9', theme: { preset: 'light' }, slides: [{ id: 's1', layout: 'content', elements: [{ kind: 'chart', id: 'c', rect: [0, 0, 1, 1], layer: 'content', chart: 'line', categories: ['1', '2'], series }] }] };
      const view = render(<DeckDraftCard data={{ ...deckDraftDemo, deck }} />);
      const groups = [...within(screen.getByRole('region', { name: 'Selected slide' })).getByRole('img', { name: 'line chart' }).querySelectorAll('g[transform]')];
      const at = groups.map((g) => Number(/\(([\d.]+)/.exec(g.getAttribute('transform')!)![1]));
      const name = groups[0].textContent;
      view.unmount();
      return { apart: at[1] - at[0], name };
    };
    expect(legend('平均滞在').apart).toBe(legend('Visitors').apart);
    expect(legend('平均滞在時間平均滞在時間')).toEqual({ apart: legend('A name of 17 long').apart, name: '平均滞在時間平均…' });
  });

  it('a table head is written in the ink the file uses on that accent, and its cells wrap', () => {
    for (const accent of ['#F4B400', '#111827', '#22D3EE', '#1F6FEB', '#CB4519']) {
      const deck: DeckDraftArtifact['deck'] = {
        v: 1,
        title: 'T',
        size: '16:9',
        theme: { preset: 'light', accent },
        slides: [{ id: 's1', layout: 'content', elements: [{ kind: 'table', id: 't', rect: [0, 0, 1, 1], layer: 'content', header: true, rows: ['Head', 'Cell'].map((text) => ({ cells: [{ runs: [{ text }] }] })) }] }]
      };
      const view = render(<DeckDraftCard data={{ ...deckDraftDemo, deck }} />);
      const [head, cell] = [...view.container.querySelectorAll('td')];
      const rgb = `#${textOn(accent.slice(1))}`.match(/\w\w/g)!.map((x) => parseInt(x, 16));
      expect(head.style.color, accent).toBe(`rgb(${rgb.join(', ')})`);
      expect(cell.className).not.toContain('truncate');
      view.unmount();
    }
  });

  it('the usage line names no amount (the chat turn already counted it), so nobody sees $ or "Free"', () => {
    for (const governed of [true, false, undefined]) {
      const view = render(<DeckDraftCard data={{ ...deckDraftDemo, governed: governed as boolean }} />);
      const text = view.container.textContent || '';
      expect(text, String(governed)).toContain("Included in this chat's usage — no extra model call. The file is built on your device.");
      expect(text, String(governed)).not.toContain('$');
      expect(text, String(governed)).not.toMatch(/\bFree\b/);
      view.unmount();
    }
  });

  it('the gallery deck is a valid, overlap-free DeckSpec and the preview uses the renderer’s colours', () => {
    expect(checkDeckSpec(deckDraftDemo.deck).ok).toBe(true);
    expect(deckOverlaps(deckDraftDemo.deck)).toEqual([]);
    expect(deckPreviewTheme({ theme: { preset: 'dark' } })).toMatchObject({ background: '#1A1915', text: '#F5F4EF' });
    expect(deckPreviewTheme({ theme: { preset: 'light', background: '#102030' } }).background).toBe('#102030');
  });
});
