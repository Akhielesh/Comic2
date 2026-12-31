import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import type { TripBoardData, TripBrief } from '../../../shared/trip/types';
import { tripView } from '../../../shared/trip/when';
import { wholeTrip } from '../../../shared/trip/whole';
import { BudgetSection } from './BudgetSection';
import { askWithAges } from './ChildAges';
import { NO_EDITS } from './contract';

const board = (people: Partial<TripBrief>): TripBoardData => {
  const b = sampleTripBoard();
  return { ...b, brief: { ...b.brief, ...people } };
};
const show = (b: TripBoardData) => render(<BudgetSection board={b} view={tripView(b, { start: '2027-05-10', nights: 6 })} edits={NO_EDITS} mode="page" />);

describe('the ages of the children on the board', () => {
  let asked: string[] = [];
  const hear = (event: Event) => {
    asked.push((event as CustomEvent<{ text: string }>).detail.text);
    event.preventDefault();
  };
  beforeEach(() => {
    asked = [];
    window.addEventListener('dreamstream:send', hear);
  });
  afterEach(() => window.removeEventListener('dreamstream:send', hear));

  it('one quiet line for a family, and nothing for anybody else or once they are known', () => {
    const { unmount } = show(board({ children: 2 }));
    expect(screen.getByRole('button', { name: "Add the children's ages for truer prices" })).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();
    unmount();
    for (const people of [{}, { children: 2, childAges: [4, 9] }]) {
      const one = show(board(people));
      expect(screen.queryByRole('button', { name: /ages?\b/ })).toBeNull();
      one.unmount();
    }
    show(board({ children: 2, childAges: [4, 9] }));
    expect(screen.getByText(/2 adults and 2 children aged 4 and 9, 6 nights/)).toBeInTheDocument();
  });

  it('asks the chat for the prices again once every child has an age', () => {
    const b = board({ children: 2 });
    show(b);
    fireEvent.click(screen.getByRole('button', { name: /children's ages/ }));
    const again = screen.getByRole('button', { name: 'Look up the prices again' });
    expect(again).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Child 1'), { target: { value: '9' } });
    expect(again).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Child 2'), { target: { value: '0' } });
    fireEvent.submit(again.closest('form')!);
    expect(asked).toEqual([`Our children are under 1 and 9 years old. Look up the prices of my trip "${b.brief.title}" again: fares and places to stay. Keep the dates and everything else as they are.`]);
    expect(screen.getByRole('button', { name: 'Sent to the chat' })).toBeDisabled();
  });

  it('says one child the way people do', () => {
    expect(askWithAges({ title: 'x' }, [4])).toMatch(/^Our child is 4 years old\. /);
    expect(askWithAges({ title: 'x' }, [1])).toMatch(/^Our child is 1 year old\. /);
    expect(askWithAges({ title: 'x' }, [0])).toMatch(/^Our child is under 1\. /);
  });

  it('a board saved before ages were kept opens as it was, and a broken list is left out', () => {
    const old = board({ children: 2 });
    expect(wholeTrip(old)).toBe(old);
    const broken = board({ children: 2, childAges: 'young' as unknown as number[] });
    show(wholeTrip(broken)!);
    expect(screen.getByRole('button', { name: /children's ages/ })).toBeInTheDocument();
  });
});
