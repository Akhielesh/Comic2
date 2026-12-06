import { describe, expect, it } from 'vitest';
import {
  deriveVoice,
  fixedLeansEasy,
  fullReplyText,
  jargonIn,
  latestStatedAge,
  mustShow,
  plainCopy,
  readingGrade,
  sentencesOf,
  shapeReply,
  statedYoungAge,
  turnIntentOf,
  voicePhraseChoice,
  voiceProfile,
  writingSignals,
  type Voice,
  type VoiceInputs
} from './voice.js';

describe('deriveVoice precedence', () => {
  // [label, inputs, expected]
  const rows: Array<[string, VoiceInputs, Voice]> = [
    // Kill switch
    ['switch off, nothing else', { simpleOn: false }, 'balanced'],
    ['switch off beats a young account', { simpleOn: false, youngCreator: true }, 'balanced'],
    ['switch off beats a simple choice', { simpleOn: false, choice: 'simple' }, 'balanced'],
    ['switch off beats a detailed choice', { simpleOn: false, choice: 'detailed' }, 'balanced'],
    ['switch off beats a stated age', { simpleOn: false, statedYoung: true }, 'balanced'],
    ['switch off beats signals', { simpleOn: false, lean: 'detailed' }, 'balanced'],
    // Nothing set
    ['nothing set', { simpleOn: true }, 'balanced'],
    // The comic's own choice
    ['comic: simple', { simpleOn: true, choice: 'simple' }, 'simple'],
    ['comic: balanced', { simpleOn: true, choice: 'balanced' }, 'balanced'],
    ['comic: detailed', { simpleOn: true, choice: 'detailed' }, 'detailed'],
    ['comic: balanced beats a young account', { simpleOn: true, choice: 'balanced', youngCreator: true }, 'balanced'],
    ['comic: detailed beats a young account', { simpleOn: true, choice: 'detailed', youngCreator: true }, 'detailed'],
    ['comic: balanced beats a stated age', { simpleOn: true, choice: 'balanced', statedYoung: true }, 'balanced'],
    ['comic: simple stays young for a young account', { simpleOn: true, choice: 'simple', youngCreator: true }, 'young'],
    ['comic: simple stays young for a stated age', { simpleOn: true, choice: 'simple', statedYoung: true }, 'young'],
    ['comic beats the account preference', { simpleOn: true, choice: 'detailed', preference: 'simple' }, 'detailed'],
    ['comic simple beats preference detailed', { simpleOn: true, choice: 'simple', preference: 'detailed' }, 'simple'],
    ['comic beats signals', { simpleOn: true, choice: 'balanced', lean: 'detailed' }, 'balanced'],
    ['comic simple beats a detailed lean', { simpleOn: true, choice: 'simple', lean: 'detailed' }, 'simple'],
    // The account preference
    ['preference: simple', { simpleOn: true, preference: 'simple' }, 'simple'],
    ['preference: detailed', { simpleOn: true, preference: 'detailed' }, 'detailed'],
    ['preference: balanced', { simpleOn: true, preference: 'balanced' }, 'balanced'],
    ['preference: balanced beats a young account', { simpleOn: true, preference: 'balanced', youngCreator: true }, 'balanced'],
    ['preference: detailed beats a stated age', { simpleOn: true, preference: 'detailed', statedYoung: true }, 'detailed'],
    ['preference: simple stays young for a young account', { simpleOn: true, preference: 'simple', youngCreator: true }, 'young'],
    ['preference beats signals', { simpleOn: true, preference: 'balanced', lean: 'simple' }, 'balanced'],
    // Who the creator is
    ['young account', { simpleOn: true, youngCreator: true }, 'young'],
    ['stated young age', { simpleOn: true, statedYoung: true }, 'young'],
    ['young account beats a detailed lean', { simpleOn: true, youngCreator: true, lean: 'detailed' }, 'young'],
    ['stated age beats a simple lean', { simpleOn: true, statedYoung: true, lean: 'simple' }, 'young'],
    ['youngCreator false is not young', { simpleOn: true, youngCreator: false }, 'balanced'],
    // Signals: one step from balanced, never young
    ['lean simple', { simpleOn: true, lean: 'simple' }, 'simple'],
    ['lean detailed', { simpleOn: true, lean: 'detailed' }, 'detailed'],
    ['lean null', { simpleOn: true, lean: null }, 'balanced'],
    // Junk never decides
    ['junk choice is ignored', { simpleOn: true, choice: 'loud' as never }, 'balanced'],
    ['junk choice falls to the preference', { simpleOn: true, choice: 'young' as never, preference: 'detailed' }, 'detailed'],
    ['junk preference falls to the account', { simpleOn: true, preference: 'young' as never, youngCreator: true }, 'young'],
    ['junk preference falls to signals', { simpleOn: true, preference: '' as never, lean: 'simple' }, 'simple']
  ];
  it.each(rows)('%s', (_label, inputs, expected) => {
    expect(deriveVoice(inputs)).toBe(expected);
  });

  it('signals alone never make a voice young', () => {
    for (const lean of ['simple', 'detailed', null] as const) expect(deriveVoice({ simpleOn: true, lean })).not.toBe('young');
  });

  it('never reads or returns a rating', () => {
    const inputs = { simpleOn: true, youngCreator: true } as VoiceInputs & { rating?: string };
    inputs.rating = 'PG-13';
    expect(deriveVoice(inputs)).toBe('young');
    expect(inputs.rating).toBe('PG-13');
  });
});

describe('voiceProfile', () => {
  it('lengths by voice and screen', () => {
    expect(voiceProfile('young', 'phone')).toMatchObject({ shown: 2, actWords: 25, chips: 2, questions: 0, recap: false, words: 'kid' });
    expect(voiceProfile('simple', 'desktop')).toMatchObject({ shown: 2, actWords: 35, chips: 2, questions: 0, recap: false });
    expect(voiceProfile('balanced', 'desktop')).toMatchObject({ shown: 3, actWords: 80, discussWords: 220, chips: 3, recap: true });
    expect(voiceProfile('balanced', 'tablet').discussWords).toBe(150);
    expect(voiceProfile('balanced', 'phone')).toMatchObject({ shown: 2, discussWords: 80, options: 4 });
    // A question shows 4 options on a phone, 5 elsewhere, for detailed too (live-agent.md § Asking).
    expect(voiceProfile('detailed', 'phone').options).toBe(4);
    expect(voiceProfile('detailed', 'tablet').options).toBe(5);
    expect(voiceProfile('detailed', 'desktop')).toMatchObject({ shown: 3, discussWords: 220, chips: 4, words: 'craft' });
    expect(voiceProfile('detailed', 'phone').shown).toBe(2);
  });
});

describe('writingSignals', () => {
  it('craft words or why-questions lean detailed', () => {
    expect(writingSignals([{ text: 'Open on a splash page, then tighten the pacing.' }])).toBe('detailed');
    expect(writingSignals([{ text: 'Why did you pick blue?' }, { text: 'Why is she small here?' }])).toBe('detailed');
  });
  it('asking for easy words leans simple', () => {
    expect(writingSignals([{ text: 'can you use easy words' }])).toBe('simple');
    expect(writingSignals([{ text: "I don't understand" }])).toBe('simple');
  });
  it('skips pastes and option replies', () => {
    const script = `PAGE 1\nPanel 1: splash page.\nPanel 2: close-up.\nPanel 3: establishing shot.\nPanel 4: beat.`;
    expect(writingSignals([{ text: script }])).toBeNull();
    expect(writingSignals([{ text: 'x '.repeat(400) + 'splash page gutter' }])).toBeNull();
    expect(writingSignals([{ text: 'Simpler words please', option: true }])).toBeNull();
  });
  it('typing help fixing at least 3 words and a fifth of a message counts as one ask for easy words (KID-5)', () => {
    expect(writingSignals([{ text: 'the dragn flew ovr teh hill', fixed: 3 }])).toBe('simple');
    expect(fixedLeansEasy({ text: 'the dragn flew ovr teh hill', fixed: 3 })).toBe(true);
    expect(fixedLeansEasy({ text: 'the dragn flew ovr teh hill', fixed: 2 })).toBe(false);
    expect(fixedLeansEasy({ text: 'word '.repeat(20), fixed: 3 })).toBe(false);
    expect(fixedLeansEasy({ text: '', fixed: 3 })).toBe(false);
    expect(fixedLeansEasy({ text: 'a b c', fixed: Number.NaN })).toBe(false);
    // A paste is never read, whatever its count; craft words still cancel it.
    expect(writingSignals([{ text: 'x '.repeat(400), fixed: 100 }])).toBeNull();
    expect(writingSignals([{ text: 'splash page with pacing beats', fixed: 3 }])).toBeNull();
  });
  it('mixed or empty signals stay balanced', () => {
    expect(writingSignals([])).toBeNull();
    expect(writingSignals([{ text: 'A dragon who bakes bread.' }])).toBeNull();
    expect(writingSignals([{ text: 'splash page and pacing please, but easy words' }])).toBeNull();
  });
});

describe('statedYoungAge', () => {
  it.each([
    ["I'm 8", 8],
    ['im 9 and I love dragons', 9],
    ['I am 7 years old', 7],
    ['I’m eight!', 8],
    ['I am ten', 10],
    ["I'm in 3rd grade", 8],
    ['third grader here', 8],
    ['grade 2', 7],
    ['I go to kindergarten', 5]
  ])('%s → %s', (text, age) => {
    expect(statedYoungAge(text as string)).toBe(age);
  });
  it.each([
    "I'm 8 pages in",
    "I'm 3 chapters deep",
    'chapter 3',
    'page 3',
    "I'm 14",
    "I'm 30 years old",
    "I'm 12 minutes late",
    "I'm 5 panels short",
    'make it 8 pages',
    'grade 3 paper texture',
    "I'm happy",
    '',
    // Story text: a character's age, dialogue, a script line, a teacher, a pupil in the story.
    'Mia, age 8, finds a dragon',
    "I'm ten years into drawing comics",
    'A comic about a kindergarten teacher',
    'Sam is a 4th grader who finds a robot',
    'Panel 2: Mia: "I\'m 9 and I can fly!"',
    'MIA: I\'m 7!',
    'She says “I’m 6 and I’m brave.”'
  ])('no young age in %j', (text) => {
    expect(statedYoungAge(text)).toBeNull();
  });
  it('the latest age said wins', () => {
    expect(latestStatedAge(["I'm 8", 'more dragons'])).toBe(8);
    expect(latestStatedAge(["I'm 8", "sorry, I'm 18"])).toBe(18);
    expect(latestStatedAge(['a story about a cat'])).toBeNull();
  });
});

describe('readingGrade', () => {
  it('is within one grade of the expected level', () => {
    expect(Math.abs(readingGrade('The cat sat on the mat. It was a big red cat.') - 0)).toBeLessThanOrEqual(1);
    expect(Math.abs(readingGrade('Your dragon is blue now! Want stars in the sky too?') - 1.5)).toBeLessThanOrEqual(1.5);
    expect(readingGrade('The illustrator’s compositional considerations necessitate a reconsideration of panel architecture throughout the publication.')).toBeGreaterThan(12);
  });
  it('is 0 for empty text', () => {
    expect(readingGrade('')).toBe(0);
  });
});

describe('sentencesOf and shapeReply', () => {
  const reply =
    'Done — Maya now wears a red scarf. The harbour scene opens page 2. I kept the dawn light from your notes. Next, the gulls get a beat of their own. The cover can wait.';

  it('splits sentences, keeping prices together', () => {
    expect(sentencesOf('That costs $0.12. Approve to start!')).toEqual(['That costs $0.12.', 'Approve to start!']);
    expect(sentencesOf('Line one\n\nLine two')).toEqual(['Line one', 'Line two']);
  });

  it('shows the first N sentences and folds the rest; shown + more is the reply', () => {
    const shaped = shapeReply(reply, 2);
    expect(shaped.text).toBe('Done — Maya now wears a red scarf. The harbour scene opens page 2.');
    expect(shaped.more).toBe('I kept the dawn light from your notes. Next, the gulls get a beat of their own. The cover can wait.');
    expect(fullReplyText(shaped).replace(/\s+/g, ' ')).toBe(reply);
  });

  it('never folds a price, a failure or a safety change', () => {
    const priced = 'Got it. Page 2 is planned. The sky turns pink. Drawing it costs ≈ $0.07 — tap Approve. Then the cover.';
    const shaped = shapeReply(priced, 2);
    expect(shaped.text).toContain('$0.07');
    expect(shaped.more).toBe('Then the cover.');
    const failed = shapeReply('Okay. Two pages drew. One more thing. Page 3 failed to draw, nothing was charged.', 1);
    expect(failed.text).toContain('Page 3 failed');
    expect(failed.more).toBeUndefined();
    const safe = shapeReply('Here it is. Nice! A detail. I toned it down to keep it PG. More words here.', 2);
    expect(safe.text).toContain('toned it down');
    expect(safe.more).toBe('More words here.');
    const usage = shapeReply('Yes. Okay. That uses ≈2% of your usage. Fine.', 1);
    expect(usage.text).toContain('of your usage');
  });

  it('never folds a question the person has to answer', () => {
    const asked = shapeReply('Done. Maya is in. The dog gets a hat. Want me to plan the pages? The cover can wait.', 2);
    expect(asked.text).toBe('Done. Maya is in. The dog gets a hat. Want me to plan the pages?');
    expect(asked.more).toBe('The cover can wait.');
    expect(shapeReply('Done. Maya is in. The dog gets a hat. Should the dog say “woof?”', 1).more).toBeUndefined();
  });

  it('leaves short replies whole', () => {
    expect(shapeReply('One. Two.', 3)).toEqual({ text: 'One. Two.' });
    expect(shapeReply('', 2)).toEqual({ text: '' });
  });

  it('every shape rebuilds its input', () => {
    const inputs = [reply, 'A. B. C. D.', 'Price $1.50 here. And then! What? Yes…  Sure.\nNew line. Last'];
    for (const text of inputs) {
      for (const n of [1, 2, 3, 5]) {
        const shaped = shapeReply(text, n);
        expect(fullReplyText(shaped).replace(/\s+/g, ' ')).toBe(text.replace(/\s+/g, ' ').trim());
      }
    }
  });

  it('mustShow reads prices, failures, safety changes and questions', () => {
    expect(mustShow('That is $0.12.')).toBe(true);
    expect(mustShow('It uses a little of your usage.')).toBe(true);
    expect(mustShow("The cover couldn't draw.")).toBe(true);
    expect(mustShow('I kept it gentle for young readers.')).toBe(true);
    expect(mustShow('Want to see the options?')).toBe(true);
    expect(mustShow('Maya waves.')).toBe(false);
  });
});

describe('plainCopy and jargonIn', () => {
  it('young readers get everyday words; prices, names and numbers stay', () => {
    const text = 'Render Maya on 3 panels with the Noir preset — ≈ $0.21, queued now.';
    expect(plainCopy(text, 'young')).toBe('Draw Maya on 3 pictures with the Noir style — ≈ $0.21, waiting now.');
    expect(plainCopy('The image model draws the lettering.', 'young')).toBe('The art helper draws the words.');
    expect(plainCopy('Character sheets are ready.', 'young')).toBe('Character pictures are ready.');
    expect(plainCopy('Cast sheets (2) · Show me the cast before drawing · Story, panels and words for every page', 'young')).toBe(
      'Character pictures (2) · Show me the cast before drawing · Story, pictures and words for every page'
    );
  });
  it('other voices read the studio text as written', () => {
    for (const v of ['simple', 'balanced', 'detailed'] as const) expect(plainCopy('Render 3 panels.', v)).toBe('Render 3 panels.');
  });
  it('jargonIn lists the banned words a text uses', () => {
    expect(jargonIn('Rendering the panels with a preset model')).toEqual(['rendering', 'panels', 'preset', 'model']);
    expect(jargonIn(plainCopy('Rendering the panels with a preset model', 'young'))).toEqual([]);
    expect(jargonIn('Your dragon is blue now!')).toEqual([]);
  });
});

describe('voicePhraseChoice and turnIntentOf', () => {
  it.each([
    ['talk simpler', 'simple'],
    ['Talk simpler please', 'simple'],
    ['use easy words', 'simple'],
    ['can you use simple words?', 'simple'],
    ['explain more', 'detailed'],
    ['Answer in more detail please', 'detailed'],
    ['talk like a pro', 'detailed'],
    ['talk normally', 'balanced'],
    ['automatic', 'auto']
  ])('%s → %s', (text, choice) => {
    expect(voicePhraseChoice(text as string)).toBe(choice);
  });
  it.each([
    'explain more about the dragon and why she left home',
    'make it simpler to read the sign',
    'talk',
    'Simple Sam is the hero',
    // About the art, or the answer to an option of that name: the Director answers it, the voice stays.
    'More detail please',
    'more detail',
    'Keep it simple',
    'simpler',
    'details',
    // About the last answer: the Director says more, the voice stays.
    'tell me more',
    'go deeper',
    'say more'
  ])('not a voice phrase: %s', (text) => {
    expect(voicePhraseChoice(text)).toBeNull();
  });
  it('side questions: real-world facts with nothing about this comic', () => {
    expect(turnIntentOf('How tall is a giraffe?')).toBe('side');
    expect(turnIntentOf('What do owls eat?')).toBe('side');
    expect(turnIntentOf('How tall is the Eiffel Tower?')).toBe('side');
    expect(turnIntentOf('who invented the bicycle?')).toBe('side');
    expect(turnIntentOf('What year did the Titanic sink?')).toBe('side');
  });
  it.each([
    'What happens next?',
    'Who is the villain?',
    "What's a good name for the cat?",
    'What should the ending be?',
    'How about a purple dragon?',
    'Can the cat wear a hat?',
    'Could the dragon breathe ice?',
    'What about Sparky?',
    'Why is the sky green?'
  ])('a story question or suggestion is never a side question: %s', (text) => {
    expect(turnIntentOf(text)).not.toBe('side');
  });

  it('a question about this comic, a name in it or a command is never a side question', () => {
    expect(turnIntentOf('How tall is Maya?', { names: ['Maya'] })).not.toBe('side');
    expect(turnIntentOf('What is on page 2?')).not.toBe('side');
    expect(turnIntentOf('Can you make the sky pink?')).not.toBe('side');
    expect(turnIntentOf('Is it done?')).not.toBe('side');
    expect(turnIntentOf('Add a dragon')).toBe('act');
  });
  it('talk-it-through and voice turns', () => {
    expect(turnIntentOf('Explain why the second page feels slow')).toBe('discuss');
    expect(turnIntentOf('What do you think of the ending?')).toBe('discuss');
    expect(turnIntentOf('talk simpler')).toBe('voice');
    expect(turnIntentOf('')).toBe('act');
  });
});
