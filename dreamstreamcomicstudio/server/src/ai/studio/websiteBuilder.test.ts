import { describe, expect, it } from 'vitest';
import type { ChatMessage } from '../providers/types.js';
import { fixTypos } from './typos.js';
import { isPictureIntent } from './pictureIntent.js';
import { slidesTurnOf } from './slideBuilder.js';
import { holdsPage, isAppIntent, isWebsiteIntent, messageCharLimit, websiteTurnOf, withinHistory, withNewestOnly, withNewestPageOnly } from './websiteBuilder.js';
import { MAX_PAGE_PARTS, WEBSITE_OUTPUT_TOKENS, websiteGuidance, websiteHoldTokens } from './websiteGuidance.js';

const page = (title: string) => `<!doctype html>\n<html><head><title>${title}</title><style>:root{--accent:#a33}</style></head><body><h1>${title}</h1></body></html>`;
const user = (content: string): ChatMessage => ({ role: 'user', content });
const said = (content: string): ChatMessage => ({ role: 'assistant', content });
const answer = (html: string): ChatMessage => ({ role: 'assistant', content: `Here.\n\n\`\`\`html\n${html}\n\`\`\`\n\nDone.` });

describe('what counts as asking for something to build', () => {
  it.each([
    'build me a website for a bakery',
    'can you make me a landing page?',
    'turn this CV into a website: ten years of baking.',
    'A landing page for a yoga studio in Lisbon',
    'creat a webiste for my dog walking'
  ])('a page: %s', (text) => {
    expect(isWebsiteIntent(text)).toBe(true);
    expect(websiteTurnOf([user(text)])).toEqual({ mode: 'new' });
  });

  it.each([
    'build me a website to play the snake game but in the desert',
    'bild ema ticktac toe game with full logic',
    'createa tictac toe game with a bot inside',
    'write me acode to play the game pacman',
    'Write the complete code for a Pac-Man game, including all rules and animations.',
    'give ema html code single file calcualtor',
    'can u build me a minimal design login itnerface dashboard just a mockup',
    'make a pomodoro app',
    'Make me tetris',
    'give me an html version',
    'can u generate this and give me the .html file'
  ])('something to play or use: %s', (text) => {
    expect(isAppIntent(text)).toBe(true);
    expect(websiteTurnOf([user(text)])).toEqual({ mode: 'new', app: true });
  });

  it.each([
    'how do I build a website?',
    'review my website',
    'write a headline for my landing page',
    'what is the best chess app',
    'make a game plan for my week',
    'create an app icon',
    'write a python game',
    'build me a simple React counter app',
    'make an iOS app',
    'I need an app to edit videos, what do you recommend?',
    'explain the code of this game',
    'make me a shopping list',
    'what is the weather like'
  ])('neither: %s', (text) => expect(websiteTurnOf([user(text)])).toBeNull());
});

describe('a chat that has a page', () => {
  const chat = [user('build me a website'), answer(page('One'))];
  it('changes it', () => expect(websiteTurnOf([...chat, user('make the header blue')])).toEqual({ mode: 'edit', page: page('One') }));
  it('reports of a fault are about it', () => expect(websiteTurnOf([...chat, user('it does not work')])?.mode).toBe('edit'));
  it('starts another when another is asked for', () => expect(websiteTurnOf([...chat, user('now build me a snake game')])).toMatchObject({ mode: 'new', app: true }));
  it('sends only the newest version back in full', () => {
    const sent = withNewestPageOnly([...chat, user('bluer'), answer(page('Two')), user('ok')]);
    expect(sent[1].content).toContain('An earlier version of the page "One"');
    expect(sent[3].content).toContain('<h1>Two</h1>');
  });
  it('reads a long answer back whole when it holds a page', () => {
    const long = String(answer(page('x'.repeat(20_000))).content);
    expect(messageCharLimit('assistant', long, 8_000)).toBeGreaterThan(long.length);
    expect(messageCharLimit('user', long, 8_000)).toBe(8_000);
    expect(messageCharLimit('assistant', 'y'.repeat(20_000), 8_000)).toBe(8_000);
  });
  it('reads back whole what the parts of one page can hold', () => {
    const long = String(answer(page('One').replace('</body>', `${'x'.repeat(4 * WEBSITE_OUTPUT_TOKENS * MAX_PAGE_PARTS)}</body>`)).content);
    expect(messageCharLimit('assistant', long, 8_000)).toBeGreaterThan(long.length);
  });
});

describe('which page a message is about', () => {
  const whole = (title: string, body = '') => page(title).replace('</body>', `${body}</body>`);
  /** What the chat route does: trim first, then read the turn from what is left. Both have to mean the same page. */
  const turnAfter = (messages: ChatMessage[]) => {
    const sent = withNewestPageOnly(messages);
    expect(websiteTurnOf(sent)).toEqual(websiteTurnOf(messages));
    return { turn: websiteTurnOf(sent), sent };
  };
  const two = [
    user('build me a website for a bakery with a menu'), answer(whole('Crumb')), user('make the title red'), answer(whole('Crumb', '<b>red</b>')),
    user('now build me a snake game with powerups'), answer(whole('Viper')), user('faster'), answer(whole('Viper', '<b>fast</b>'))
  ];

  it.each([
    ['by what it was asked as', 'add opening hours to the bakery site'],
    ['by its title', 'in Crumb, make the text bigger'],
    ['to go back to it', 'go back to the bakery website']
  ])('the one it names, %s', (_how, text) => {
    const { turn, sent } = turnAfter([...two, user(text)]);
    expect(turn).toEqual({ mode: 'edit', page: whole('Crumb', '<b>red</b>') });
    expect(sent[1].content).toContain('An earlier version of the page "Crumb"');
    expect(sent[3].content).toContain('<b>red</b>');
    expect(sent[5].content).toMatch(/Another page of this chat "Viper".*comes back when the user names it/);
    expect(sent[7].content).not.toContain('<html>');
  });

  it.each(['make the title blue', 'add more powerups', 'the menu does not open', 'thanks!', 'add a footer to the page', 'I want the snake to come back on the other side', 'undo the move when I press Z'])('otherwise the newest: %s', (text) => {
    const { turn, sent } = turnAfter([...two, user(text)]);
    expect(turn?.page).toBe(whole('Viper', '<b>fast</b>'));
    expect(sent.filter((m) => String(m.content).includes('<html>'))).toHaveLength(1);
  });

  it('the one before for "undo", and the first for "the first one"', () => {
    const chat = [user('build me a website'), answer(whole('Tide', '1')), user('bluer'), answer(whole('Tide', '2')), user('bigger'), answer(whole('Tide', '3'))];
    const undone = turnAfter([...chat, user('undo that')]);
    expect(undone.turn).toEqual({ mode: 'edit', page: whole('Tide', '2') });
    expect(undone.sent[1].content).toContain('An earlier version of the page "Tide"');
    expect(undone.sent[5].content).toContain('A later version of the page "Tide", which the user turned back from');
    expect(turnAfter([...chat, user('go back to the first version')]).turn?.page).toBe(whole('Tide', '1'));
    // The page came back in the answer to "undo that": it is the newest now, and later versions keep the name of the first.
    expect(turnAfter([...chat, user('undo that'), answer(whole('Tide', '2')), user('greener')]).turn?.page).toBe(whole('Tide', '2'));
    expect(turnAfter([user('make a pong game'), answer(whole('Pong')), user('undo')]).turn?.page).toBe(whole('Pong'));
  });

  it('a name says which page, not which version: a page that was renamed keeps its last changes', () => {
    const chat = [user('make a snake game'), answer(whole('Snake', '1')), user('add sound and call it Neon Serpent'), answer(whole('Neon Serpent', '2')), user('make it blue'), answer(whole('Neon Serpent', '3'))];
    expect(turnAfter([...chat, user('make the snake faster')]).turn).toEqual({ mode: 'edit', page: whole('Neon Serpent', '3') });
    expect(turnAfter([...chat, user('go back to the version before')]).turn?.page).toBe(whole('Neon Serpent', '2'));
    const later = [...chat, user('now make a pong game'), answer(whole('Paddles'))];
    expect(turnAfter([...later, user('make the snake faster')]).turn?.page).toBe(whole('Neon Serpent', '3'));
  });

  it('a part of a page that sounds like a page of its own is a change, and the page comes along when it is not clear', () => {
    expect(websiteTurnOf([...two, user('I want a timer in the game')])?.mode).toBe('edit');
    expect(websiteTurnOf([...two, user('make a stopwatch for the game')])).toEqual({ mode: 'new', app: true, page: whole('Viper', '<b>fast</b>') });
    // What a new one should have says nothing about where it goes.
    expect(websiteTurnOf([...two, user('make a website for my bakery, with the menu on every page')])?.mode).toBe('new');
  });

  it('a part that was asked for as if it were a page of its own stays in the page it went into', () => {
    const game = (parts: string) => `<!doctype html>\n<html><head><title>Viper</title>\n<style>body { margin: 0; background: #123; }</style></head>\n<body>\n<canvas id="field" width="400"></canvas>\n${parts}\n<script>\nlet speed = 3, length = 4;\n</script></body></html>`;
    const chat = [user('make a snake game'), answer(game('')), user('make a stopwatch for the game'), answer(game('<p id="watch">0:00</p>'))];
    expect(turnAfter([...chat, user('make the snake faster')]).turn).toEqual({ mode: 'edit', page: game('<p id="watch">0:00</p>') });
    const other = game('').replace('Viper', 'Paddles').replace('#123', '#400').replace('"field" width="400"', '"table" width="640"').replace('speed = 3, length = 4', 'ball = 5');
    const two = [...chat.slice(0, 2), user('make a pong game'), answer(other)];
    expect(turnAfter([...two, user('make the snake faster')]).turn?.page).toBe(game(''));
  });

  it('two games: "go back to the first one" is the first game', () => {
    const chat = [user('make a pong game'), answer(whole('Paddles')), user('make a chess game'), answer(whole('Board'))];
    expect(turnAfter([...chat, user('go back to the first one')]).turn?.page).toBe(whole('Paddles'));
    expect(turnAfter([...chat, user('undo')]).turn?.page).toBe(whole('Paddles'));
  });

  it('keeps the whole version beside one that was cut off, so the page is not lost', () => {
    const cut = whole('Tide', 'x'.repeat(200)).slice(0, 220);
    const { turn, sent } = turnAfter([user('build me a website'), answer(whole('Tide', '1')), user('rewrite it in green'), said(`Here.\n\n\`\`\`html\n${cut}`), user('go on')]);
    expect(turn).toEqual({ mode: 'edit', page: cut });
    expect(sent[1].content).toContain('</html>');
    expect(sent[3].content).toContain(cut);
  });

  it('a second page that was asked for is a new one, with the page there is to look at', () => {
    expect(websiteTurnOf([...two, user('make another website for my brother')])).toEqual({ mode: 'new', page: whole('Viper', '<b>fast</b>') });
  });

  it('a change to a page of this chat is never a new one', () => {
    for (const text of ['make this a two-player game', 'turn this into a mobile app', 'I get an error when I start the game', 'Make a new landing page section for prices']) {
      expect([text, websiteTurnOf([...two, user(text)])?.mode]).toEqual([text, 'edit']);
    }
  });
});

describe('what of a long chat goes back', () => {
  const deck = said('Here.\n\n```slides\n# One\n\n---\n\n# Two\n```');
  const talk = (n: number) => Array.from({ length: n }, (_, i) => (i % 2 ? said(`a${i}`) : user(`q${i}`)));

  it('the last messages, with the newest page and the newest deck in front when they are older', () => {
    const chat = [user('a site'), answer(page('Old')), user('bluer'), answer(page('One')), user('slides'), deck, ...talk(30)];
    const sent = withinHistory(chat, 20);
    expect(sent).toHaveLength(22);
    expect(sent.slice(0, 2)).toEqual([chat[3], deck]);
    expect(sent.slice(2)).toEqual(chat.slice(-20));
    expect(websiteTurnOf([...sent, user('make the title red')])).toEqual({ mode: 'edit', page: page('One') });
  });
  it('so a game made forty messages ago is still the one that is changed', () => {
    const chat = [user('make a snake game'), answer(page('Viper')), ...talk(40)];
    for (const text of ['make the snake faster', 'change the background to green']) {
      const sent = withinHistory(withNewestPageOnly([...chat, user(text)]), 40);
      expect(websiteTurnOf(sent)).toEqual({ mode: 'edit', page: page('Viper') });
    }
  });
  it('nothing twice, and nothing extra', () => {
    const both = said(`${String(answer(page('One')).content)}\n\n${String(deck.content)}`);
    expect(withinHistory([both, ...talk(30)], 20)).toEqual([both, ...talk(30).slice(-20)]);
    const near = [...talk(30), both, user('ok')];
    expect(withinHistory(near, 20)).toEqual(near.slice(-20));
    expect(withinHistory(near, 100)).toEqual(near);
    expect(withinHistory([user(String(both.content)), ...talk(30)], 20)).toHaveLength(20);
  });
  it('a long answer with a deck is read back whole', () => {
    const long = `${'word '.repeat(3_000)}\n${String(deck.content)}`;
    expect(messageCharLimit('assistant', long, 8_000)).toBeGreaterThan(long.length);
    expect(messageCharLimit('user', long, 8_000)).toBe(8_000);
  });
  it('two blocks of one answer stay together', () => {
    const one = '```slides\n# One\n```';
    const isDeck = (f: { lang: string }) => f.lang === 'slides';
    const chat = [said(one), user('more'), said(`${one}\n\n${one}`)];
    expect(withNewestOnly(chat, isDeck, () => '[a deck]').map((m) => m.content)).toEqual(['[a deck]', 'more', `${one}\n\n${one}`]);
  });
});

describe('the instructions', () => {
  it('a game gets the rules of a game, a page the rules of a page', () => {
    expect(websiteGuidance({ mode: 'new', app: true }, 'a snake game')).toMatch(/requestAnimationFrame[\s\S]*on-screen buttons/);
    expect(websiteGuidance({ mode: 'new' }, 'a bakery site')).toMatch(/:root[\s\S]*real copy/i);
  });
  it('a change is asked for as a change, and a cut page as a whole one', () => {
    expect(websiteGuidance({ mode: 'edit', page: page('One') }, 'bluer')).toContain('<<<<<<< SEARCH');
    expect(websiteGuidance({ mode: 'edit', page: '<!doctype html><html><body>' }, 'bluer')).toContain('cut off before its end');
  });
  it('holds more for a new page than for a change to one', () => {
    const change = websiteHoldTokens({ mode: 'edit', page: page('One') });
    expect(websiteHoldTokens({ mode: 'new', app: true })).toBeGreaterThan(change);
    expect(websiteHoldTokens({ mode: 'new' })).toBeGreaterThan(change);
  });
  it('knows a page inside a tool call', () => {
    expect(holdsPage('{"code":"open(1).write(\'<!DOCTYPE html>')).toBe(true);
    expect(holdsPage('{"code":"print(1 < 2)"}')).toBe(false);
  });
});

describe('typing slips', () => {
  it('puts the deciding words right and leaves the others', () => {
    expect(fixTypos('creaeta wesbite with dashabord')).toBe('create website with dashboard');
    const plain = 'both sides of the crate, a gamer desk, slide rules, a pager, planning and handing over';
    expect(fixTypos(plain)).toBe(plain);
  });
  it.each([
    'a visual representation of the water cycle', 'a calculation of the area', 'transfer my contacts', 'a preservation plan', 'cremate the letters', 'a writ from the court', 'a raft on the river',
    'the sliders interfere', 'a simple stimulator', 'crea un juego', 'cr\u00e9ation du site'
  ])('leaves real words as they are: %s', (text) => expect(fixTypos(text)).toBe(text));
  it('of a very long message, gives the start and the end: that is where it says what is asked', () => {
    const read = fixTypos(`creaeta wesbite ${'and so on. '.repeat(20_000)} with a dashabord`);
    expect(read).toMatch(/^create website and so on\.[\s\S]*with a dashboard$/);
    expect(read.length).toBeLessThan(5_000);
  });
});

describe('asking for a picture', () => {
  it.each(['Can u generate an image', 'genrate imaegs of a drone', 'draw me a cat', 'make a logo for my cafe'])('%s', (t) => expect(isPictureIntent(t)).toBe(true));
  it.each(['show me an image of a car', 'find images of cars', 'make the image smaller', 'draw a chart of sales', 'how do I make an image transparent?', 'convert this image to png'])('not: %s', (t) =>
    expect(isPictureIntent(t)).toBe(false));
});

describe('text made to be slow', () => {
  const fill = (piece: string) => piece.repeat(Math.ceil(200_000 / piece.length)).slice(0, 200_000);
  /** The best of three: another program on the machine is not what is measured. */
  const took = (run: () => unknown): number =>
    Math.min(...[1, 2, 3].map(() => {
      const from = performance.now();
      run();
      return performance.now() - from;
    }));
  it.each(['make ', 'build a a a a a a ', 'turn this into ', 'I want to make a website ', 'import from ', 'reprhsentatoin ', 'undo ,', 'un un un un un ', '```html\n', '```\n', '"', '\n', ' ', ' \n', 'a'])(
    '200 KB of %j is read in under 200 ms',
    (piece) => {
      const text = fill(piece);
      expect(took(() => fixTypos(text))).toBeLessThan(200);
      expect(took(() => websiteTurnOf([user(`${text}!`)]))).toBeLessThan(200);
      expect(took(() => slidesTurnOf([user(`${text}!`)]))).toBeLessThan(200);
      expect(took(() => withNewestPageOnly([user(text), answer(page('One')), user(text), said(text), user(text)]))).toBeLessThan(200);
      expect(took(() => messageCharLimit('assistant', text, 10))).toBeLessThan(200);
      expect(took(() => withinHistory([said(text), user('a'), user('b')], 1))).toBeLessThan(200);
      expect(took(() => holdsPage(text))).toBeLessThan(200);
    }
  );
});
