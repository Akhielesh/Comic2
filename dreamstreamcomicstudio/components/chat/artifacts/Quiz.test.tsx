// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QuizArtifact, QuizQuestion } from '../../../apiTypes';
import { loadQuizAttempt, quizIdFor, saveQuizAttempt } from '../../../services/studyProgress';
import { DensityProvider } from './kit';
import { byTopic, isCorrect, lookAgain, mixed, quizFile, readNumber, resultSentence, type Marked } from './learn/quizLogic';
import { Quiz } from './Quiz';

const q = (o: Partial<QuizQuestion>): QuizQuestion => ({ id: 'a', type: 'single', prompt: 'Which one?', correct: ['x'], ...o });
const pair = [{ id: 'x', text: 'Leaf' }, { id: 'y', text: 'Root' }];
const quiz: QuizArtifact = {
  title: 'Plants',
  questions: [
    q({ id: 'a', prompt: 'Where is it green?', choices: pair, topic: 'the leaf', explanation: 'It holds the pigment.', source: { title: 'A book', url: 'https://example.com/a' } }),
    q({ id: 'b', type: 'multi', prompt: 'What goes in?', choices: [{ id: '1', text: 'Light' }, { id: '2', text: 'Water' }, { id: '3', text: 'Sugar' }], correct: ['1', '2'], topic: 'what goes in' })
  ]
};
const show = (data: QuizArtifact, compact = false) => render(<DensityProvider value={compact ? 'compact' : 'detailed'}><Quiz data={data} /></DensityProvider>);

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('marking', () => {
  it('reads a number the way people write one', () => {
    expect(['1,200.5 km', '1.200,5', '3,5', '384 400', '-2', '12,500', 'about 7.'].map(readNumber)).toEqual([1200.5, 1200.5, 3.5, 384400, -2, 12500, 7]);
    const n = q({ type: 'number', correct: ['384400'], tolerance: 5000 });
    expect([isCorrect(n, '385,000 km'), isCorrect(n, '400000'), isCorrect(n, 'far')]).toEqual([true, false, false]);
  });
  it('an order must be whole and right, pairs may come in any order', () => {
    const order = q({ type: 'order', correct: ['1', '2', '3'] });
    expect([isCorrect(order, ['1', '2', '3']), isCorrect(order, ['1', '3', '2']), isCorrect(order, ['1', '2'])]).toEqual([true, false, false]);
    const match = q({ type: 'match', correct: ['a:1', 'b:2'] });
    expect([isCorrect(match, ['b:2', 'a:1']), isCorrect(match, ['a:2', 'b:1'])]).toEqual([true, false]);
  });
  it('things to put in order never start out in order', () => {
    const items = ['1', '2', '3', '4'].map((id) => ({ id }));
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) expect(mixed(items, seed, ['1', '2', '3', '4']).map((x) => x.id).join('')).not.toBe('1234');
  });
});

describe('the result', () => {
  const marked = (oks: boolean[], topics: (string | undefined)[] = []): Marked[] => oks.map((ok, at) => ({ at, ok, answer: [], q: q({ id: String(at), topic: topics[at] }) }));
  it('says how many and what to look at again', () => {
    expect(resultSentence(marked([true, true, true]))).toBe('All 3 right.');
    expect(resultSentence(marked([true, false, false], ['light', 'sugars', 'Sugars']))).toBe('1 of 3 right. Look again at sugars.');
    expect(lookAgain(marked([true, false, false]))).toBe('questions 2 and 3');
    expect(lookAgain(marked(Array(12).fill(false)))).toBe('questions 1, 2, 3 and 9 more');
    expect(resultSentence(marked([true]), true)).toBe('Right. That is everything you had missed.');
  });
  it('adds up by topic, the weakest first, and only when there is more than one', () => {
    expect(byTopic(marked([true, false, true], ['light', 'sugars', 'light']))).toEqual([{ topic: 'sugars', right: 0, of: 1 }, { topic: 'light', right: 2, of: 2 }]);
    expect(byTopic(marked([true, false], ['light', 'light']))).toEqual([]);
  });
  it('prints the questions first and the answers after', () => {
    const file = quizFile(quiz, quiz.questions);
    expect(file.indexOf('What goes in?')).toBeLessThan(file.indexOf('## Answers'));
    expect(file).toContain('2. Light and Water');
  });
});

describe('Quiz', () => {
  it('shows nothing without questions', () => {
    expect(show({ title: 'Empty', questions: [] }).container.textContent).toBe('');
  });

  it('the glance asks the next question and marks it in place, with why and where it is from', () => {
    show(quiz, true);
    fireEvent.click(screen.getByRole('button', { name: 'Root' }));
    expect(screen.getByRole('status').textContent).toContain('Not quite. The answer is Leaf.');
    expect(screen.getByText('It holds the pigment.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'A book' }).getAttribute('href')).toBe('https://example.com/a');
    fireEvent.click(screen.getByRole('button', { name: 'Next question' }));
    expect(screen.getByText('What goes in?')).toBeTruthy();
  });

  it('practises exactly what was missed, and keeps the tries', () => {
    show(quiz);
    fireEvent.click(screen.getByRole('button', { name: 'Root' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next question' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Light' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Water' }));
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    fireEvent.click(screen.getByRole('button', { name: 'See how it went' }));
    expect(screen.getByText('1 of 2 right. Look again at the leaf.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try the missed one again' }));
    expect(screen.getByText('Question 1 of 1, from the ones you missed')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Leaf' }));
    fireEvent.click(screen.getByRole('button', { name: 'See how it went' }));
    expect(screen.getByText('Right. That is everything you had missed.')).toBeTruthy();
    const id = quizIdFor(quiz.questions, quiz.title);
    expect(loadQuizAttempt(id)?.tries?.map((t) => [t.right, t.of])).toEqual([[1, 2], [1, 1]]);
  });

  it('all at once: nothing is marked until it is checked', () => {
    show(quiz);
    fireEvent.click(screen.getByRole('radio', { name: 'All' }));
    fireEvent.click(screen.getByRole('button', { name: 'Leaf' }));
    expect(screen.queryByText('Right.')).toBeNull();
    expect(screen.getByText('1 still open')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Check the answers' }));
    expect(screen.getByText('1 of 2 right. Look again at what goes in.')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'How each topic went' })).getAllByRole('listitem')).toHaveLength(2);
  });

  it('answers with the letter of a choice', () => {
    show(quiz);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Root' }), { key: 'a' });
    expect(screen.getByRole('status').textContent).toContain('Right.');
  });

  it('opens an answer sheet from before as it was: marked as a whole', () => {
    saveQuizAttempt(quizIdFor(quiz.questions, quiz.title), { answers: { a: ['x'], b: ['1', '2'] }, text: {}, checked: true, updatedAt: 1 });
    show(quiz, true);
    expect(screen.getByText('Both right.')).toBeTruthy();
  });
});
