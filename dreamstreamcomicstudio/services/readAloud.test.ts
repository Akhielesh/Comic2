// Read aloud's text, pieces, language and voice (fx-chatmodels: code-recent-read-aloud-markdown,
// code-chat-read-aloud-language). Synthetic replies only.
import { describe, expect, it } from 'vitest';
import { guessReplyLang, installVoiceWords, languageName, pickReadAloudVoice, readAloudLang, speechChunks, toSpokenText } from './readAloud';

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

  it('keeps the sentence’s full stop after a bare address, so the pause stays', () => {
    expect(toSpokenText('See https://www.example.org/path. Also try this.')).toBe('See example.org. Also try this.');
    expect(toSpokenText('Open https://example.com/a, then sign in.')).toBe('Open example.com, then sign in.');
  });

  it('passes over the places cited in a file, and keeps other brackets', () => {
    expect(toSpokenText('Sixty days [Lease.pdf, p. 12]. The fee is one month [Costs.xlsx, Fees, rows 1 to 40] [a, b].')).toBe('Sixty days. The fee is one month [a, b].');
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

  it('reads short, ordinary replies in their own language, whatever the browser’s', () => {
    // Words shared by several languages ('de', 'en', 'la', 'a', 'in', 'is') no longer decide: these used to read as
    // Dutch (Spanish and French) or in the browser's Spanish voice (English).
    const spanish = [
      'La fiesta de cumpleaños de mi hermana es en julio.',
      'Te recomiendo un libro de cocina de Ferran Adrià.',
      'Puedes usar la función de búsqueda en la parte de arriba de la pantalla.',
      'Sí, se puede hacer en dos minutos.'
    ];
    for (const reply of spanish) expect(readAloudLang(reply, ['es-ES', 'es']), reply).toEqual({ lang: 'es-ES', confident: true });
    expect(readAloudLang('Le phare est sur la côte et on le voit depuis le village.', ['fr-FR'])).toEqual({ lang: 'fr-FR', confident: true });
    expect(readAloudLang('Il faut enregistrer le fichier avant de fermer la page.', ['fr-FR'])).toEqual({ lang: 'fr-FR', confident: true });
    const english = [
      'Great question. In short, yes: you can do it as long as the file is small.',
      'Tokyo is a great place to visit in spring.',
      'Use a lighter colour in the sky.'
    ];
    for (const reply of english) expect(readAloudLang(reply, ['es-ES', 'es']), reply).toEqual({ lang: 'en', confident: true });
    expect(guessReplyLang('De vuurtoren staat aan de kust in het noorden.')).toBe('nl');
    expect(guessReplyLang('Der Leuchtturm steht an der Küste im Norden.')).toBe('de');
    expect(guessReplyLang('O farol fica na costa e você pode vê-lo da vila.')).toBe('pt');
    expect(guessReplyLang('Il faro è sulla costa e si vede dal paese.')).toBe('it');
  });

  it('a reply its words cannot tell apart is read in the browser’s language', () => {
    // Only shared words: as Spanish as it is French, so the French browser's voice reads it.
    expect(guessReplyLang('Voici la liste de la semaine de travail.')).toBe('fr');
    expect(guessReplyLang('La liste de la semaine.')).toBeNull();
    expect(readAloudLang('La liste de la semaine.', ['fr-FR'])).toEqual({ lang: 'fr-FR', confident: false });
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

  it('says which voice to install, in a sentence that fits every language', () => {
    expect(installVoiceWords('English', 'this reply')).toBe('Install a voice for English on this device to listen to this reply.');
    expect(installVoiceWords('Arabic')).toBe('Install a voice for Arabic on this device to listen.');
    expect(installVoiceWords(null, 'replies')).toBe('Install a voice on this device to listen to replies.');
    // A page that says it does not know its language names none.
    expect(['und', 'xx', '', 'es-MX'].map(languageName)).toEqual([null, null, null, 'Spanish']);
  });

  it('Listen never picks a novelty voice when the device has a real one', () => {
    const voices = [
      { lang: 'en-US', localService: true, name: 'Albert' },
      { lang: 'en-US', localService: true, name: 'Zarvox' },
      { lang: 'en-GB', localService: true, name: 'Daniel' }
    ];
    expect(pickReadAloudVoice(voices, 'en-US', true)?.name).toBe('Daniel');
    expect(pickReadAloudVoice(voices, 'fr', false)?.name).toBe('Daniel');
    // Nothing else for the language: the novelty voice still reads.
    expect(pickReadAloudVoice(voices.slice(0, 2), 'en-US', true)?.name).toBe('Albert');
  });
});
