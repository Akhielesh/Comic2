// "Make slides about our launch": what counts as asking for a deck, whether a turn changes the deck there is or starts
// one, and what the model is told and given back.
import { describe, expect, it } from 'vitest';
import type { ChatMessage } from '../providers/types.js';
import { cutSlidesIn, DECK_LOOKS, deckFromSlides, lastSlidesIn, readSlides } from '../../../../shared/slideDeck.js';
import { isSlidesIntent, slidesGuidance, slidesTurnOf, withNewestSlidesOnly, withWholeSlides } from './slideBuilder.js';

const user = (content: string): ChatMessage => ({ role: 'user', content });
const deck = (title: string): ChatMessage => ({ role: 'assistant', content: `Here you go.\n\n\`\`\`slides\n# ${title}\n---\n## Why\n- One\n\`\`\`\n\nWant more?` });
const text = (m: ChatMessage): string => m.content as string;

describe('isSlidesIntent', () => {
  it.each([
    'make me a deck about bees',
    'Make me a deck',
    'turn this into slides',
    'can u make a ppt for my class',
    'make a deck for the board meeting',
    'I need a pitch deck for my bakery',
    'Create 10 slides on the history of tea',
    'slides about our launch',
    '10 slides about bees please',
    'presentation on photosynthesis',
    'I want slides for my talk on Friday',
    'give me a deck about bees',
    'make a slide that explains tides',
    'convert my notes to a PowerPoint presentation',
    'prepare a slideshow of our trip',
    'write a keynote on kindness',
    // Cards and code as the subject, not the thing to make.
    'make a deck about pokemon',
    'make a pitch deck for my tarot studio',
    'make slides about Python code',
    'make slides that show code for a snake game',
    'summarize this document as slides',
    'Make a one-slide summary of our strategy',
    'Make a lecture about gravity as slides',
    'Put these numbers into a slide deck',
    'explain black holes in 8 slides'
  ])('asks for slides: %s', (asked) => expect(isSlidesIntent(asked)).toBe(true));

  it.each([
    'how do I make slides',
    'how do I do a presentation on bees',
    'what makes a good pitch deck',
    'should I make slides or a page',
    'summarise these slides',
    'review my slides',
    'slide the button left',
    'make the slide button blue',
    'create a slide transition in css',
    'make a slider component',
    'write a presentation script',
    'write three tips for a presentation',
    'design a presentation layer for my app',
    'build a deck on the back of my house',
    'build a deck of cards in python',
    'draw a playground slide',
    'create an Anki deck about biology',
    'create a flashcard deck on the periodic table',
    'Create a quizlet deck for spanish verbs',
    'build a commander deck with Atraxa',
    'I need a Yu-Gi-Oh deck about dragons',
    'make a Pokémon deck with Charizard',
    'write python code to create a presentation',
    'write a python script to create a pptx',
    'write VBA code to create a powerpoint presentation',
    'explain the numbers in slides 3 and 4',
    'explain eye contact in presentations',
    'show the function in presentation mode',
    'explain this error in slides.js',
    'Make a list of things to put in a presentation',
    'I will present in 5 slides at work, how should I dress?',
    'Summarize this:\nThey make every lecture available as slides.'
  ])('does not: %s', (asked) => expect(isSlidesIntent(asked)).toBe(false));
});

describe('isSlidesIntent in other languages', () => {
  it.each([
    'Crea una presentación para mi panadería',
    'Necesito una presentación de 10 diapositivas sobre el agua',
    'Erstelle eine Präsentation über Bienen',
    'Kannst du mir eine PowerPoint-Präsentation über Bienen erstellen?',
    'Mach mir Folien über Wale',
    'Präsentation über Bienen',
    'Fais-moi une présentation PowerPoint',
    'Fais des diapositives sur les abeilles',
    'Prépare une présentation sur le climat',
    'Prepara una presentación sobre el clima',
    'Bereite eine Präsentation über Klima vor',
    'Faça uma apresentação sobre abelhas',
    'Crea una presentazione su Roma',
    'bakery ke liye ppt banao',
    'ek presentation banao bees par',
    'ミツバチについてのスライドを作って',
    '帮我做一个关于蜜蜂的PPT',
    '벌에 대한 슬라이드를 만들어 줘',
    'Сделай презентацию о пчёлах',
    'اصنع عرض تقديمي عن النحل',
    'Necesito diapositivas para mi clase',
    'Quero uns slides sobre futebol',
    'Ich brauche Folien für mein Referat',
    'Kannst du Folien zu Photosynthese machen?',
    'Bitte 10 Folien zum Thema Klimawandel',
    'Mach eine Präse für den Kunden',
    '给我写一个PPT介绍杭州',
    'スライドを5枚お願いします',
    'Подготовь презентацию для школы',
    'צור מצגת על קפה',
    'कॉफी पर एक प्रेजेंटेशन बनाओ'
  ])('asks for slides: %s', (asked) => expect(isSlidesIntent(asked)).toBe(true));

  it.each([
    '¿Cómo hago una presentación?',
    'Wie erstelle ich eine Präsentation?',
    'Comment faire une présentation PowerPoint ?',
    'presentation kaise banaye',
    'Escribe un código en Python para crear una presentación',
    'Crea un guion para mi presentación',
    'Prepara una carta de presentación',
    'Mejora mi presentación',
    'Résume cette présentation',
    'Übersetze diese Folien',
    'スライドの作り方を教えてください',
    'この文章を要約して。\n会議ではスライドを使った。資料は毎週作成される。',
    '如何制作幻灯片',
    'Как сделать презентацию',
    'Schreibe eine E-Mail zur Präsentation morgen',
    'Ich mache morgen eine Präsentation und bin nervös',
    'Quiero aprender a hacer una presentación',
    'Faça um resumo dessa apresentação',
    '帮我写一封邮件，通知大家看PPT',
    'このスライドを要約してください',
    'スライドを英語に翻訳してください',
    'Сделай краткий пересказ презентации',
    'اصنع لي وصفة شرائح لحم'
  ])('does not: %s', (asked) => expect(isSlidesIntent(asked)).toBe(false));

  it.each([
    ['Haz la presentación más corta', 'edit'],
    ['Mach die Präsentation kürzer', 'edit'],
    ['Crea una presentación sobre gatos', 'new'],
    ['Erstelle eine neue Präsentation über Katzen', 'new'],
    // One slide is for the deck there is; several about something else are a deck of their own.
    ['Crea una diapositiva sobre costes', 'edit'],
    ['Fais une nouvelle diapositive sur les coûts', 'edit'],
    ['Crea una nuova slide sui costi', 'edit'],
    ['ek aur slide banao', 'edit'],
    ['加一页关于成本的幻灯片', 'edit'],
    ['Добавь слайд о ценах', 'edit'],
    ['Mach noch zwei Folien über Kosten', 'edit'],
    ['Сделай ещё два слайда о ценах', 'edit'],
    ['再做几页关于成本的幻灯片', 'edit'],
    ['Mach mir Folien über Hunde', 'new'],
    ['做一个关于猫的PPT', 'new'],
    ['Сделай презентацию о кошках', 'new'],
    ['猫についてのスライドを作って', 'new'],
    ['اصنع عرض تقديمي عن القطط', 'new']
  ])('with a deck in the chat, "%s" is %s', (asked, mode) => expect(slidesTurnOf([user('slides'), deck('Bees'), user(asked)])?.mode).toBe(mode));
});

describe('slidesTurnOf', () => {
  it('no slides asked for and none in the chat: not a slides turn', () => {
    expect(slidesTurnOf([user('hello')])).toBeNull();
    expect(slidesTurnOf([])).toBeNull();
    expect(slidesTurnOf([user('make slides about bees'), { role: 'assistant', content: 'I could not.' }, user('thanks')])).toBeNull();
  });

  it('the first deck is new', () => {
    expect(slidesTurnOf([user('make slides about bees')])).toEqual({ mode: 'new' });
  });

  it.each(['make slide 3 shorter', 'change the theme to Midnight', 'make the slides shorter', 'add a slide about costs', 'make a new slide about costs', 'make two more slides on pricing', 'make some more slides', 'make the slides about bees shorter', 'summarize this as 5 slides', 'thanks'])(
    'with a deck in the chat, this is about that deck: %s',
    (asked) => expect(slidesTurnOf([user('make slides about bees'), deck('Bees'), user(asked)])).toEqual({ mode: 'edit' })
  );

  it.each([
    'make me another deck about cats',
    'make a new presentation about cats',
    'create a second slide deck for the board',
    'make me slides about climate change',
    'generate 10 slides on video games',
    'slides about our launch',
    'explain black holes in 8 slides'
  ])('this is one more deck: %s', (asked) =>
    expect(slidesTurnOf([user('make slides about bees'), deck('Bees'), user(asked)])).toEqual({ mode: 'new' })
  );
});

describe('a deck that was cut', () => {
  const cutDeck: ChatMessage = { role: 'assistant', content: 'Here you go.\n\n```slides\ntheme: Midnight\n# Bees\n---\n## Why they matter\n- One\n---\n## What they need\n- Flow' };
  const turn = slidesTurnOf([user('make slides about bees'), cutDeck, user('Continue from where you stopped.')])!;

  it('the turn knows, and asks for the rest instead of the whole deck again', () => {
    expect(turn).toEqual({ mode: 'edit', cut: expect.stringContaining('## What they need') });
    const told = slidesGuidance(turn, 'Continue from where you stopped.');
    expect(told).toContain('It was cut off before its end, in the slide "What they need"');
    expect(told).toContain('only what is missing');
    expect(told).not.toContain('word for word');
    // A deck cut before its first title has no slide to name.
    expect(slidesGuidance({ mode: 'edit', cut: 'theme: Mid' }, 'go on')).toContain('It was cut off before its end. To finish it');
  });

  it('the rest takes its place in the deck, whose look it keeps, and the words around it stay', () => {
    const whole = withWholeSlides('Here is the rest.\n\n```slides\n## What they need\n- Flowers all summer\n---\n# Plant some\n```\n\nDone.', turn.cut!);
    expect(whole).toMatch(/^Here is the rest\.\n\n```slides\n[\s\S]*```\n\nDone\.$/);
    const deckNow = readSlides(lastSlidesIn(whole)!.code);
    expect(deckNow.look.name).toBe('Midnight');
    expect(deckNow.slides.map((s) => s.title)).toEqual(['Bees', 'Why they matter', 'What they need', 'Plant some']);
    expect(deckNow.slides[2].items.map((i) => i.text)).toEqual(['Flowers all summer']);
    expect(cutSlidesIn(whole)).toBeNull();
  });

  it('cut once more, it is still a deck that was cut; an answer without slides stays as it is', () => {
    const again = withWholeSlides('```slides\n## What they need\n- Flowers\n---\n# Pla', turn.cut!);
    expect(cutSlidesIn(again)?.code).toContain('## Why they matter');
    expect(withWholeSlides('You are welcome.', turn.cut!)).toBe('You are welcome.');
  });
});

describe('withNewestSlidesOnly', () => {
  it('only the newest deck goes back in full; an earlier one is named', () => {
    const messages = [user('make slides about bees'), deck('Bees'), user('about wasps instead'), deck('Wasps'), user('shorter')];
    const sent = withNewestSlidesOnly(messages);
    expect(lastSlidesIn(text(sent[1]))).toBeNull();
    expect(text(sent[1])).toBe('Here you go.\n\n[An earlier version of the slides "Bees", replaced by a newer one]\n\nWant more?');
    expect(sent[3]).toBe(messages[3]);
    expect([sent[0], sent[2], sent[4]]).toEqual([messages[0], messages[2], messages[4]]);
  });

  it('other code in an answer stays, and so does a deck a person pasted', () => {
    const code: ChatMessage = { role: 'assistant', content: '```js\nlet a = 1;\n```' };
    const pasted = user('```slides\n# Mine\n```');
    const messages = [pasted, code, deck('Bees')];
    expect(withNewestSlidesOnly(messages)).toEqual(messages);
  });
});

describe('slidesGuidance', () => {
  it('its example is a deck the app can lay out, slide by slide', () => {
    const example = lastSlidesIn(slidesGuidance({ mode: 'new' }, 'make slides about bees'));
    const made = deckFromSlides(example!.code)!;
    expect(made.slides.map((s) => s.layout)).toEqual(['title', 'section', 'content', 'content', 'two-col', 'content', 'two-col', 'section', 'end']);
    expect(made.slides[4].elements.some((e) => e.kind === 'chart')).toBe(true);
    expect(made.slides[1].notes).toBe('What the speaker says here.');
  });

  it('names every look, and adds what makes a good deck of the kind that was asked for', () => {
    const pitch = slidesGuidance({ mode: 'new' }, 'make a pitch deck for investors');
    for (const look of DECK_LOOKS) expect(pitch).toContain(look.name);
    expect(pitch).toContain('Pitch: lead with the pain');
    expect(slidesGuidance({ mode: 'new' }, 'make slides about bees')).not.toContain('Pitch: lead');
  });

  it('is short, says not to close the block with a code fence, and sends tools before words', () => {
    const kinds = ['a pitch deck for investors with our quarterly report', 'slides for a client workshop', 'a lesson about the survey data', 'a thesis on brand sales'];
    for (const told of [...kinds.map((asked) => slidesGuidance({ mode: 'new' }, asked)), slidesGuidance({ mode: 'edit' }, ''), slidesGuidance({ mode: 'edit', cut: '# Bees' }, '')]) {
      expect(told.trim().split(/\s+/).length).toBeLessThan(900);
      expect(told).toContain('Never a ``` line inside the block');
      expect(told).toContain('use any tool you have that makes the deck better');
    }
  });

  it('asks for a bold opening and one bold moment, and says what the layout does with few words', () => {
    const told = slidesGuidance({ mode: 'new' }, 'make slides about bees');
    expect(told).toContain('The fewer the words, the larger they are set. The cover is a poster: two to six words');
    expect(told).toContain('One other slide is the moment they will retell');
  });

  it('says where figures come from, how long a label may be, which words stay English, and what is no deck', () => {
    const told = slidesGuidance({ mode: 'new' }, 'make slides about bees');
    expect(told).toContain('Without a tool, use only figures any textbook gives, and say after the deck that they come from memory');
    expect(told).toContain('18 letters at most');
    expect(told).toContain('leave theme, Note, Source, stat, when, chart and statement before their colon in English');
    expect(told).toContain('such as cards, a terrace or a microscope');
  });

  it('a change asks for the whole deck again, with the rest left as it was', () => {
    const edit = slidesGuidance({ mode: 'edit' }, 'make slide 3 shorter');
    expect(edit).toContain('the whole deck again');
    expect(edit).toContain('word for word');
  });
});
