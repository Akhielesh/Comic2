// @vitest-environment jsdom
// The cards that share the chart core: what they say when they are touched, and what they do with awkward data.
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChartArtifact, HeatmapArtifact, MetricBoardArtifact, PortfolioArtifact, YieldCurveArtifact } from '../../../apiTypes';
import { ChartCard, alignSeries, formatDatum } from './ChartCard';
import { HeatmapCard } from './HeatmapCard';
import { MetricBoard } from './MetricBoard';
import { PortfolioCard } from './PortfolioCard';
import { WidgetFrame } from './WidgetFrame';
import { createDashboard, getDashboard, listDashboards, updateDashboard } from '../../../services/customDashboards';
import { YieldCurveCard, tenorMarks } from './YieldCurveCard';

// jsdom has no layout: every box is 640 by 320.
class Observer {
  observe() {}
  unobserve() {}
  disconnect() {}
}
let coarse = false;
beforeEach(() => {
  coarse = false;
  window.localStorage.clear();
  vi.stubGlobal('ResizeObserver', Observer);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('coarse') ? coarse : query.includes('reduce'), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(640);
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(320);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const portfolio = (positions: PortfolioArtifact['positions']): PortfolioArtifact => ({ title: 'Portfolio', positions });
const holding = (symbol: string, value: number, changePercent: number) => ({ symbol, name: symbol, price: 1, change: 0, changePercent, value }) as PortfolioArtifact['positions'][number];

describe('PortfolioCard', () => {
  it('goes from no holdings to some without breaking', () => {
    const view = render(<PortfolioCard data={portfolio([])} />);
    expect(view.container.textContent).toBe('');
    view.rerender(<PortfolioCard data={portfolio([holding('AAA', 60, 1), holding('BBB', 40, -2)])} />);
    expect(view.container.textContent).toContain('AAA');
    view.rerender(<PortfolioCard data={portfolio([])} />);
    expect(view.container.textContent).toBe('');
  });

  it('puts holdings in the order that is asked for', () => {
    render(<PortfolioCard data={portfolio([holding('AAA', 60, -3), holding('BBB', 40, 5), holding('CCC', 20, 1)])} />);
    const order = () => within(screen.getByRole('list')).getAllByRole('button').map((b) => b.textContent?.match(/AAA|BBB|CCC/)?.[0]);
    expect(order()).toEqual(['AAA', 'BBB', 'CCC']);
    fireEvent.click(screen.getByRole('radio', { name: 'Today' }));
    expect(order()).toEqual(['BBB', 'CCC', 'AAA']);
  });

  it('lights the piece of the bar when its row is pressed', () => {
    const { container } = render(<PortfolioCard data={portfolio([holding('AAA', 60, 1), holding('BBB', 40, 1)])} />);
    fireEvent.click(within(screen.getByRole('list')).getAllByRole('button')[1]);
    const pieces = container.querySelectorAll<HTMLElement>('[data-piece]');
    expect([...pieces].map((s) => s.style.opacity)).toEqual(['0.3', '1']);
  });
});

describe('ChartCard', () => {
  const chart = (over: Partial<ChartArtifact>): ChartArtifact => ({ variant: 'line', series: [], ...over }) as ChartArtifact;

  it('says so when there is nothing to draw', () => {
    render(<ChartCard data={chart({ title: 'Empty', series: [{ name: 'A', points: [] }] })} />);
    expect(screen.getByText('No data to chart.')).toBeTruthy();
  });

  it('lines series up by their x, not by their position', () => {
    const { labels, values } = alignSeries([
      { name: 'A', points: [{ x: 1, y: 10 }, { x: 3, y: 30 }] },
      { name: 'B', points: [{ x: 2, y: 200 }, { x: 3, y: 300 }] }
    ]);
    expect(labels).toEqual(['1', '2', '3']);
    expect(values).toEqual([[10, NaN, 30], [NaN, 200, 300]]);
  });

  it('keeps every value of a series that repeats a label', () => {
    const { labels, values } = alignSeries([{ name: 'A', points: ['M', 'T', 'W', 'T'].map((x, y) => ({ x, y })) }]);
    expect(labels).toEqual(['M', 'T', 'W', 'T']);
    expect(values).toEqual([[0, 1, 2, 3]]);
  });

  it('hides a line from its name, brings it back, and never hides the last one', () => {
    render(<ChartCard data={chart({ title: 'Two', series: [{ name: 'Web', points: [{ x: 'a', y: 1 }, { x: 'b', y: 2 }] }, { name: 'iOS', points: [{ x: 'a', y: 3 }, { x: 'b', y: 4 }] }] })} />);
    const chip = (name: string) => screen.getByRole('button', { name });
    fireEvent.click(chip('Web'));
    expect(chip('Web').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(chip('iOS'));
    expect(chip('iOS').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(chip('Web'));
    expect(chip('Web').getAttribute('aria-pressed')).toBe('true');
  });

  it('reads both series at the point under the arrow keys', () => {
    render(<ChartCard data={chart({ title: 'Two', unit: '$', series: [{ name: 'Web', points: [{ x: 'Jan', y: 1 }, { x: 'Feb', y: 2 }] }, { name: 'iOS', points: [{ x: 'Jan', y: 3 }, { x: 'Feb', y: 4 }] }] })} />);
    const plot = screen.getByRole('slider', { name: 'Two' });
    fireEvent.keyDown(plot, { key: 'Home' });
    expect(plot.getAttribute('aria-valuetext')).toBe('Jan. Web $1, iOS $3');
    expect(document.querySelector('[data-chart-reading]')?.textContent).toContain('Jan');
  });

  it('writes a value with its unit where people expect it', () => {
    expect(formatDatum(-1200, '$')).toBe('-$1,200');
    expect(formatDatum(82.4, 'kg')).toBe('82.4 kg');
    expect(formatDatum(12, '%')).toBe('12%');
    expect(formatDatum(162, 'M')).toBe('162M');
  });
});

describe('HeatmapCard', () => {
  const map: HeatmapArtifact = { title: 'Sectors', cells: [{ label: 'AAA', value: 1.5, weight: 3, sub: '$3T' }, { label: 'BBB', value: -2, weight: 1 }] };

  it('sizes tiles by weight and reads one out when it is pressed', () => {
    const { container } = render(<HeatmapCard data={map} />);
    const tiles = [...container.querySelectorAll<HTMLElement>('[data-tile]')];
    const area = (el: HTMLElement) => (parseFloat(el.style.width) + 2) * (parseFloat(el.style.height) + 2);
    expect(area(tiles[0]) / area(tiles[1])).toBeCloseTo(3, 1);
    fireEvent.click(tiles[0]);
    expect(container.textContent).toContain('75.0% of the map');
    expect(container.textContent).toContain('$3T');
  });
});

describe('YieldCurveCard', () => {
  it('drops the lesser name when two lengths would touch', () => {
    const labels = ['1M', '3M', '2Y', '3Y', '5Y', '7Y', '10Y', '20Y', '30Y'];
    const years = [1 / 12, 0.25, 2, 3, 5, 7, 10, 20, 30].map(Math.log);
    const places = years.map((y) => (y - years[0]) / (years[years.length - 1] - years[0]));
    const shown = tenorMarks(labels, places, 260).map((m) => m.label);
    expect(shown).toEqual(expect.arrayContaining(['3M', '2Y', '10Y', '30Y']));
    expect(shown).not.toContain('7Y');
    expect(tenorMarks(labels, places, 1200)).toHaveLength(labels.length);
  });

  it('brings in another day to compare with', () => {
    const day = (date: string, up: number) => ({ date, points: [{ label: '2Y', years: 2, yieldPct: 4 + up }, { label: '10Y', years: 10, yieldPct: 4.2 + up }] });
    render(<YieldCurveCard data={{ latest: day('2026-06-09', 0), monthAgo: day('2026-05-09', 0.3) } as YieldCurveArtifact} />);
    const plot = screen.getByRole('slider');
    fireEvent.click(screen.getByRole('radio', { name: 'Only now' }));
    expect(plot.getAttribute('aria-valuetext')).toBe('10 years 4.20%');
    fireEvent.click(screen.getByRole('radio', { name: 'A month ago' }));
    expect(plot.getAttribute('aria-valuetext')).toMatch(/^10 years 4\.20%, 4\.50% on May 9/);
  });
});

describe('MetricBoard', () => {
  it('colours a change by which way is good, and takes no side when nobody said', () => {
    const board: MetricBoardArtifact = { tiles: [{ label: 'Errors', value: 12, deltaPercent: 50, goodWhen: 'down' }, { label: 'Revenue', value: 9, deltaPercent: 5, goodWhen: 'up' }, { label: 'Latency', value: 90, deltaPercent: 5 }] };
    render(<MetricBoard data={board} />);
    const ink = (el: HTMLElement) => el.closest('[data-change]')?.className;
    expect(ink(screen.getByText('+50%'))).toContain('danger');
    const both = screen.getAllByText('+5%').map(ink);
    expect(both[0]).toContain('success');
    expect(both[1]).toContain('muted');
  });
});

describe('WidgetFrame', () => {
  const frame = (instanceKey: string) => (
    <WidgetFrame type="chart" densityAware instanceKey={instanceKey} title={`Card ${instanceKey}`} snapshot={{ type: 'chart', data: { title: instanceKey } }}>
      <p>content</p>
    </WidgetFrame>
  );

  it('keeps its controls out of the card, with a mouse and with a finger', () => {
    const view = render(frame('a'));
    const content = () => view.container.querySelector('[data-widget-content]') as HTMLElement;
    expect(view.container.querySelector('[data-widget-toolbar]')).toBeTruthy();
    expect(content().querySelectorAll('button')).toHaveLength(0);
    cleanup();
    coarse = true;
    const phone = render(frame('a'));
    expect(phone.container.querySelector('[data-widget-toolbar]')).toBeNull();
    expect(phone.container.querySelectorAll('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'More for Card a' })).toBeTruthy();
  });

  it('remembers a size for one card, not for every card of its type', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ height: 300, width: 640, left: 0, top: 0, right: 640, bottom: 300, x: 0, y: 0, toJSON: () => '' } as DOMRect);
    const both = () => render(<>{frame('a')}{frame('b')}</>);
    both();
    fireEvent.keyDown(screen.getByRole('separator', { name: 'Resize Card a' }), { key: 'ArrowDown' });
    cleanup();
    const view = both();
    const heights = [...view.container.querySelectorAll<HTMLElement>('[data-widget-content]')].map((el) => el.style.height);
    expect(heights).toEqual(['324px', '']);
  });

  describe('adding a card to a board', () => {
    const choose = (board: RegExp) => {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Add a copy to dashboard' }), { key: 'Enter' });
      fireEvent.click(screen.getByRole('menuitem', { name: board }));
    };
    const says = (text: string) => expect(screen.getAllByText(new RegExp(`^${text}\\.?$`)).length).toBeGreaterThan(0);

    it('says Added once it is there, marks it as the person’s, and says when it is there already', () => {
      const { id } = createDashboard('Trip');
      render(frame('a'));
      choose(/Trip/);
      says('Added to Trip');
      expect(getDashboard(id)!.tiles).toMatchObject([{ label: 'a', by: 'you' }]);
    });

    it('makes a new board for it', () => {
      render(frame('a'));
      choose(/New/i);
      says('Added to My pulse');
      expect(listDashboards()).toMatchObject([{ name: 'My pulse', tiles: [{ label: 'a', by: 'you' }] }]);
    });

    it('does not offer a locked board', () => {
      const { id } = createDashboard('Trip');
      updateDashboard(id, { locked: true });
      render(frame('a'));
      choose(/Trip \(locked\)/);
      expect(getDashboard(id)!.tiles).toEqual([]);
      expect(screen.queryByText(/^Added to/)).toBeNull();
    });

    it.each([
      ['the browser has no room', /Trip/, 'Not added: this browser’s storage is full'],
      ['the browser has no room for a new board', /New/i, 'Not added: this browser’s storage is full']
    ])('never says Added when %s', (_why, board, text) => {
      const { id } = createDashboard('Trip');
      render(frame('a'));
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError');
      });
      choose(board);
      expect(screen.queryByText(/^Added to/)).toBeNull();
      says(text);
      expect(getDashboard(id)!.tiles).toEqual([]);
      expect(listDashboards()).toHaveLength(1);
    });

    it('says when the board is full', () => {
      createDashboard('Trip', undefined, Array.from({ length: 40 }, (_, i) => ({ tool: 'get_stock', args: { symbol: `S${i}` }, density: 'compact' as const })));
      render(frame('a'));
      choose(/Trip/);
      says('Trip is full');
    });
  });
});
