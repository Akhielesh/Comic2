// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { CodeExerciseArtifact, SqlExerciseArtifact } from '../../../../apiTypes.js';
import { codeExerciseTool, readChecks, readDeck, readQuestion, readQuiz, sqlExerciseTool } from './practice.js';

const two = [{ id: 'a', text: 'Leaf' }, { id: 'b', text: 'Root' }];

describe('quiz', () => {
  it('takes a right answer by its id or by its words', () => {
    expect(readQuestion({ type: 'single', prompt: 'Which?', choices: two, correct: ['root'] }, 0)).toMatchObject({ correct: ['b'], type: 'single' });
  });
  it('two right answers cannot be one choice', () => {
    expect(readQuestion({ type: 'single', prompt: 'Which?', choices: two, correct: ['a', 'b'] }, 0)).toMatchObject({ type: 'multi' });
  });
  it('says what is wrong with a question nobody could answer', () => {
    expect(readQuestion({ prompt: 'Which?', choices: two, correct: ['z'] }, 1)).toBe('the right answer of question 2 is not among its choices');
    expect(readQuestion({ type: 'order', prompt: 'Order', choices: two, correct: ['a'] }, 0)).toBe('question 1 does not give the whole order');
    expect(readQuestion({ type: 'match', prompt: 'Pairs', choices: two, matches: two, correct: ['a:b'] }, 0)).toBe('question 1 does not say the partner of each one');
    expect(readQuestion({ type: 'number', prompt: 'How far?', correct: ['far'] }, 0)).toContain('not a number');
  });
  it('keeps the good questions, gives each an id of its own, and links only to web pages', () => {
    const { data, left } = readQuiz({ title: 'T', questions: [
      { id: 'q', type: 'short', prompt: 'One?', correct: ['x'], source: { title: 'A book', url: 'javascript:alert(1)' } },
      { id: 'q', type: 'number', prompt: 'Two?', correct: ['1,200'], tolerance: 5, unit: 'km' },
      { prompt: '' }
    ] });
    expect(data?.questions.map((q) => q.id)).toEqual(['q', 'q-2']);
    expect(data?.questions[0].source).toEqual({ title: 'A book' });
    expect(data?.questions[1]).toMatchObject({ correct: ['1200'], tolerance: 5, unit: 'km' });
    expect(left).toEqual(['question 3 has no words']);
  });
});

describe('flashcards', () => {
  it('drops empty and repeated cards, and keeps only language tags a voice can have', () => {
    const deck = readDeck({ cards: [{ front: 'ser', back: 'to be', note: 'Soy alto.' }, { front: 'ser', back: 'to be' }, { front: '', back: 'x' }], frontLang: 'es', backLang: 'English please' });
    expect(deck?.cards).toEqual([{ front: 'ser', back: 'to be', note: 'Soy alto.' }]);
    expect([deck?.frontLang, deck?.backLang]).toEqual(['es', undefined]);
  });
});

describe('sql exercise', () => {
  const schema = "CREATE TABLE t (id INTEGER, name TEXT); INSERT INTO t VALUES (1,'Ann'),(2,'Bo');";
  it('gives nobody tables that do not load', async () => {
    const r = await sqlExerciseTool.execute({ schema: 'CREATE TABL t (id)', task: 'List all' });
    expect(r.artifacts).toBeUndefined();
    expect(r.content).toContain('do not load');
  });
  it('leaves out an answer that does not run, and says so', async () => {
    const r = await sqlExerciseTool.execute({ schema, task: 'List all', solution: 'SELECT nam FROM t' });
    expect((r.artifacts![0].data as SqlExerciseArtifact).solution).toBeUndefined();
    expect(r.content).toContain('left out');
  });
  it('keeps one that does', async () => {
    const r = await sqlExerciseTool.execute({ schema, task: 'List all', solution: 'SELECT name FROM t ORDER BY name', ordered: true, hints: ['Look at FROM', 2, ''] });
    expect(r.artifacts![0].data).toMatchObject({ solution: 'SELECT name FROM t ORDER BY name', ordered: true, hints: ['Look at FROM', '2'] });
  });
});

describe('code exercise', () => {
  it('keeps checks that are words and one expression', () => {
    expect(readChecks([{ say: 'Two are left', expr: 'a.length', equals: 2 }, { say: 'No check' }, { say: 'Long', expr: 'a\nb' }, { say: 'Says hello', prints: 'hello' }])).toEqual([
      { say: 'Two are left', expr: 'a.length', equals: 2 }, { say: 'Says hello', prints: 'hello' }
    ]);
  });
  it('knows what it can run and says when it cannot', async () => {
    const js = await codeExerciseTool.execute({ task: 'Do it', language: 'JS', tests: [{ say: 'x', expr: 'x' }] });
    expect((js.artifacts![0].data as CodeExerciseArtifact).language).toBe('javascript');
    const rust = await codeExerciseTool.execute({ task: 'Do it', language: 'Rust' });
    expect(rust.content).toContain('cannot run it');
  });
});
