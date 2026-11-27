// Read aloud's text, pieces, language and voice (fx-chatmodels: code-recent-read-aloud-markdown,
// code-chat-read-aloud-language). Synthetic replies only.
import { describe, expect, it } from 'vitest';
import { guessReplyLang, pickReadAloudVoice, readAloudLang, speechChunks, toSpokenText } from './readAloud';

describe('toSpokenText', () => {
  it('drops markup, names code blocks and reads links by their words', () => {
    const md = [
      '# Getting started',
      '',
      'Install the **app** from [our site](https://example.com/download) and run `npm start`.',
      '',
      '```bash',
      'npm install',
      'npm start',
      '```',
      '',
      '> A quoted _tip_ for later.',
      '',
      '---',
      'See https://www.example.org/docs/page for more [1].'
    ].join('\n');
    expect(toSpokenText(md)).toBe(
      'Getting started. Install the app from our site and run npm start. Code block. A quoted tip for later. See example.org for more.'
    );
  });

  it('reads a table row by row with its headers, and list items as sentences', () => {
    const md = '| Part | Pages |\n| --- | ---: |\n| Morning | 1–12 |\n| Night | 29–40 |\n\n- One wide panel\n- Two close-ups\n1. Ink it';
    expect(toSpokenText(md)).toBe('Part: Morning, Pages: 1–12. Part: Night, Pages: 29–40. One wide panel. Two close-ups. Ink it.');
  });

  it('keeps snake_case words, image alt text and footnote-free text', () => {
    expect(toSpokenText('Set my_value to 3. ![A red kite](https://x.test/k.png)\n\n[^1]: a note')).toBe('Set my_value to 3. A red kite.');
  });

  it('is empty for an empty or markup-only reply', () => {
    expect(toSpokenText('')).toBe('');
    expect(toSpokenText('---')).toBe('');
  });
});

describe('speechChunks', () => {
  it('packs whole sentences up to the limit and splits an overlong one at a comma or space', () => {
    const text = 'One. Two two. Three three three.';
    expect(speechChunks(text, 14)).toEqual(['One. Two two.', 'Three three', 'three.']);
    const long = `${'word, '.repeat(60)}end.`;
    const pieces = speechChunks(long, 50);
    expect(pieces.length).toBeGreaterThan(5);
    for (const p of pieces) expect(p.length).toBeLessThanOrEqual(50);
    expect(pieces.join(' ').replace(/\s+/g, ' ')).toBe(long);
  });
});

describe('language', () => {
  it('guesses from the script, then from common words, and stays quiet when unsure', () => {
    expect(guessReplyLang('Привет! Вот ваш ответ.')).toBe('ru');
    expect(guessReplyLang('こんにちは、これは答えです。')).toBe('ja');
    expect(guessReplyLang('你好，这是你的答案。')).toBe('zh');
    expect(guessReplyLang('Hola, esta es la respuesta que buscabas para el viaje.')).toBe('es');
    expect(guessReplyLang('Here is the answer and what you can do with it.')).toBe('en');
    expect(guessReplyLang('Okay.')).toBeNull();
    expect(guessReplyLang('Paris, Berlin, Rome.')).toBeNull();
  });

  it('prefers the reply, in the reader’s regional form, then the browser, then the page', () => {
    expect(readAloudLang('Hola, esta es la respuesta que buscabas para el viaje.', ['es-MX', 'en'], 'en')).toEqual({ lang: 'es-MX', confident: true });
    expect(readAloudLang('Here is the answer and what you can do with it.', ['es-ES'], 'en')).toEqual({ lang: 'en', confident: true });
    expect(readAloudLang('Okay.', ['es-ES'], 'en')).toEqual({ lang: 'es-ES', confident: false });
    expect(readAloudLang('Okay.', [], 'fr')).toEqual({ lang: 'fr', confident: false });
  });

  it('picks a local voice: exact, then the same language; none for a clear language it lacks', () => {
    const voices = [
      { lang: 'en-GB', localService: true, name: 'GB' },
      { lang: 'en_US', localService: true, name: 'US', default: true },
      { lang: 'es-ES', localService: false, name: 'Online ES' }
    ];
    expect(pickReadAloudVoice(voices, 'en-US', true)?.name).toBe('US');
    expect(pickReadAloudVoice(voices, 'en-AU', true)?.name).toBe('US');
    expect(pickReadAloudVoice(voices, 'es', true)).toBeNull();
    expect(pickReadAloudVoice(voices, 'es', false)?.name).toBe('US');
  });
});
