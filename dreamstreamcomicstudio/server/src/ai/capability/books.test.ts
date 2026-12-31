import { describe, expect, it } from 'vitest';
import { bookTools } from './intents.js';
import { composeToolset } from './toolset.js';

const menu = (text: string): string[] => composeToolset({ text, max: 12, linked: [], linkedTools: [] });

describe('the book finder is on the menu when someone wants something to read', () => {
  it.each([
    'find me a short funny science fiction book',
    'books like The Hobbit but shorter',
    'which translation of the Odyssey should I read',
    'what book has the line "it was a pleasure to burn"',
    'can you recommend a novel set in Lisbon',
    'something light to read on the plane',
    'is there a free audiobook of Emma?',
    'best books about gardening',
    'who wrote The Yellow Wallpaper',
    'Which edition of Walden is best?'
  ])('%s', (text) => {
    expect(bookTools(text)).toEqual(['search_books']);
    expect(menu(text)).toContain('search_books');
  });

  it.each([
    'what should I read next?',
    'add Middlemarch to my reading list',
    'I am on page 120',
    'I read 30 pages today',
    'I just finished reading Emma',
    'what am I reading?',
    'how many books did I read this year'
  ])('the shelf comes first for “%s”', (text) => {
    expect(bookTools(text)[0]).toBe('show_reading_shelf');
    expect(menu(text)).toEqual(expect.arrayContaining(['show_reading_shelf', 'search_books']));
  });

  it.each([
    'book a table for two tonight',
    'I want to book flights to Rome',
    'can you book me a hotel',
    'help me close the books for March',
    'what is an order book in trading',
    'draw a comic book cover',
    'read this file and sum it up',
    'weather in Lisbon tomorrow',
    'what is the price to book ratio of Apple'
  ])('not for “%s”', (text) => expect(bookTools(text)).toEqual([]));
});
