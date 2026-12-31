// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FactList, GlanceGrid, GlanceMeta, GlanceRow, GlanceStrip, glanceColumns, labelStep } from './Glance';
import { LinkGroup, useLinked } from './link';

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(640);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const line = (root: HTMLElement) => root.querySelector('[data-peek-line]') as HTMLElement;

describe('glanceColumns', () => {
  it('fills the last row', () => {
    expect([1, 2, 3, 4, 5, 6].map((n) => glanceColumns(n, 6))).toEqual([1, 2, 3, 4, 5, 6]);
    expect(glanceColumns(4, 3)).toBe(2);
    expect(glanceColumns(8, 6)).toBe(4);
    expect(glanceColumns(9, 4)).toBe(3);
    expect(glanceColumns(7, 6)).toBe(4);
  });

  it('keeps two columns on a narrow card, also for an odd number of facts', () => {
    expect([3, 5, 9].map((n) => glanceColumns(n, 2))).toEqual([2, 2, 2]);
    expect(glanceColumns(3, 1)).toBe(1);
  });
});

describe('labelStep', () => {
  it('writes every label when each fits, and fewer when they would touch', () => {
    expect(labelStep(4, 12, 720)).toBe(1);
    expect(labelStep(5, 12, 340)).toBe(2);
    expect(labelStep(5, 24, 340)).toBe(3);
  });
});

describe('GlanceGrid', () => {
  const facts = [{ label: 'Wind', value: '9 mph', detail: 'Gusts reach 17 mph.' }, { label: 'UV', value: '7' }];

  it('puts a fact’s words in the sentence’s place while it is pointed at', () => {
    const { container } = render(<GlanceGrid say="Dry until seven." facts={facts} />);
    const wind = screen.getByRole('button', { name: /Wind/ });
    fireEvent.pointerEnter(wind, { pointerType: 'mouse' });
    expect(line(container).textContent).toContain('Gusts reach 17 mph.');
    fireEvent.pointerLeave(wind, { pointerType: 'mouse' });
    expect(line(container).textContent).toBe('Dry until seven.');
  });

  it('holds the words on a tap until the next one, and lets go on Escape', () => {
    const { container } = render(<GlanceGrid say="Dry until seven." facts={facts} />);
    const wind = screen.getByRole('button', { name: /Wind/ });
    fireEvent.click(wind);
    expect(wind.getAttribute('aria-pressed')).toBe('true');
    fireEvent.pointerLeave(wind, { pointerType: 'mouse' });
    expect(line(container).textContent).toContain('Gusts reach');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(line(container).textContent).toBe('Dry until seven.');
  });

  it('reads the detail with the fact, and is no button when there is nothing more to say', () => {
    render(<GlanceGrid say="Dry until seven." facts={facts} />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button').textContent).toContain('Gusts reach 17 mph.');
    cleanup();
    render(<GlanceGrid facts={facts} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('takes no more columns than asked for, however wide the card is', () => {
    const widest = (root: HTMLElement) => (root.querySelector('.glance-grid') as HTMLElement).style.getPropertyValue('--cols-6');
    const six = Array.from({ length: 6 }, (_, i) => ({ label: `Fact ${i}`, value: i }));
    expect(widest(render(<GlanceGrid facts={six} />).container)).toBe('6');
    cleanup();
    expect(widest(render(<GlanceGrid facts={six} most={3} />).container)).toBe('3');
  });
});

describe('GlanceStrip', () => {
  it('gives the figures over a line a rim, so that a line falling past one does not look drawn through it', () => {
    const stops = [{ label: '1 PM', value: 74 }, { label: '2 PM', value: 60 }, { label: '3 PM', value: 58 }];
    const { container, rerender } = render(<GlanceStrip label="x" stops={stops} />);
    expect(container.querySelectorAll('.glance-mark[data-over-line]')).toHaveLength(3);
    rerender(<GlanceStrip label="x" bars stops={stops} />);
    expect(container.querySelectorAll('.glance-mark')).toHaveLength(3);
    expect(container.querySelectorAll('.glance-mark[data-over-line]')).toHaveLength(0);
  });
  it('says the stop under the arrow keys in the sentence’s place, and to a screen reader', () => {
    const { container } = render(<GlanceStrip say="Warmest at two." label="By the hour" format={(n) => `${n}°`} stops={[{ label: '1 PM', value: 70 }, { label: '2 PM', value: 74, detail: 'The warmest hour.' }]} />);
    const strip = screen.getByRole('slider', { name: 'By the hour' });
    fireEvent.keyDown(strip, { key: 'Home' });
    expect(strip.getAttribute('aria-valuetext')).toBe('1 PM, 70°');
    expect(line(container).textContent).toContain('1 PM, 70°');
    fireEvent.keyDown(strip, { key: 'ArrowRight' });
    expect(line(container).textContent).toContain('The warmest hour.');
  });

  it('keeps a place for a stop with no reading', () => {
    const { container } = render(<GlanceStrip label="x" stops={[{ label: 'a', value: 1 }, { label: 'b', value: null }, { label: 'c', value: 3 }]} />);
    expect(container.textContent).toContain('b');
    expect(container.querySelector('path')?.getAttribute('d')).toMatch(/^M0\.5 \S+M2\.5 /);
  });
});

describe('the small parts', () => {
  it('drop what is empty', () => {
    const { container } = render(<><GlanceMeta items={['Now', null, '', false, 'met office']} /><GlanceMeta items={[undefined]} /></>);
    expect(container.querySelectorAll('.glance-meta')).toHaveLength(1);
    expect(container.querySelectorAll('.glance-meta span')).toHaveLength(2);
    cleanup();
    expect(render(<FactList facts={[]} />).container.textContent).toBe('');
  });

  it('a row leads with its figure and says what it means', () => {
    const { container } = render(<GlanceRow figure="72°" say="Dry until seven." meta={['Now']} />);
    expect(container.textContent).toBe('72°Dry until seven.Now');
  });
});

describe('linked highlight', () => {
  const End: React.FC<{ id: string; as: string }> = ({ id, as }) => {
    const { on, dim, bind } = useLinked(id);
    return <i data-testid={`${as}-${id}`} data-state={on ? 'on' : dim ? 'dim' : 'idle'} {...bind} />;
  };
  it('points at both ends and steps the others back', () => {
    render(<LinkGroup><End as="mark" id="a" /><End as="row" id="a" /><End as="row" id="b" /></LinkGroup>);
    const state = (id: string) => screen.getByTestId(id).getAttribute('data-state');
    fireEvent.pointerEnter(screen.getByTestId('mark-a'), { pointerType: 'mouse' });
    expect([state('mark-a'), state('row-a'), state('row-b')]).toEqual(['on', 'on', 'dim']);
    fireEvent.pointerLeave(screen.getByTestId('mark-a'), { pointerType: 'mouse' });
    expect(state('row-b')).toBe('idle');
  });
});
