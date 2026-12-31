// How a message is read after the ones before it, and how long that takes. The agreed readings of single messages are in
// chatIntent.repoTable.test.ts.
import { describe, expect, it } from 'vitest';
import { holdsRepoContent, recentRepoWork, repoTurn } from './chatIntent.js';

type Turn = 'work' | 'maybe' | null;
const u = (content: string) => ({ role: 'user', content });
const a = (content: string, connectorData = true) => ({ role: 'assistant', content, ...(connectorData ? { connectorData } : {}) });
const NINA = ['nina/shop', 'nina/portfolio-2026', 'nina/api'];
const KAI = ['kai/ledger-lite', 'kai/bird-atlas', 'kai/tide-clock', 'kai/notes'];

/** Each message reads the same with and without repositories they allowed already. */
const reads = (history: object[], known: string[], messages: string[], wanted: Turn | 'about it') => {
  for (const text of messages) {
    for (const allowed of [[], known]) {
      const got = repoTurn({ text, history, linked: true, known: allowed });
      if (wanted === 'about it') expect(got, text).not.toBeNull();
      else expect(got, text).toBe(wanted);
    }
  }
};

const FINISHED = [
  u('add watering reminders to my plant-diary repo'),
  a('Done. Reminders are on dreamstream/reminders, 14 tests pass, and draft pull request #4 is open.')
];
const FINISHED_LEDGER = [
  u('the invoice totals in kai/ledger-lite are rounded wrong, please fix'),
  a('Fixed: totals are rounded once, at the end. The change is on dreamstream/round-totals, 31 tests pass, and draft pull request #7 is open.')
];
const CUT_OFF = [
  u('add watering reminders to my plant-diary repo'),
  a('Stopped before finishing. Work so far in nina/plant-diary: branch dreamstream/reminders (from main), commit 1a2b3c4.')
];

const EVERYDAY = `what is the function of the liver
who wrote the script for parasite
what caused the 1929 crash
help me fill in the tax form
which page of the bible has the ten commandments
find the file with my tax return in drive
who scored the header in the final last night
the branch of the apple tree broke, can i save it
i lost the button of my coat, where do i get a new one
tell me about the migration of storks
how tall is the eiffel tower
add eggs to my shopping list
who is the king of spain
i am so tired today
move my 3pm to 4pm
is the metro in lisbon open on sundays
which button do i press to defrost the windscreen
the script of the new season leaked, did you read it
put the kettle on lol
help me with the form for my passport
the server at the cafe forgot my order
how do i get the smell out of the fridge
it is snowing here
remind me to call the dentist
how long is the route from oslo to bergen
the header of the letter to my landlord sounds rude, what else could i write
the test drive went well, should i buy the car
is it weird to eat dinner at 5
the login code from my bank never arrives
what does the error light on my boiler mean`.split('\n');

describe('after finished repository work', () => {
  it('everyday talk is an ordinary turn, right after it and later on', () => {
    const later = [...FINISHED, u('thanks'), a('You are welcome.', false), u('what is a good name for a kitten'), a('Miso, Pixel or Olive.', false)];
    for (const history of [FINISHED, later]) reads(history, NINA, EVERYDAY, null);
  });

  it('so are thanks, praise and good-byes', () => {
    const offer = [u('add watering reminders to my plant-diary repo'), a('Done. The reminders are on main in your repository and all tests pass. Anything else?')];
    const thanks =
      'thanks man|thanks dude|cheers mate|thank you very much|thanks a lot, you are great|awesome|amazing|wow|hmm|nein|lunch?|super|lovely|yay|nice one|great job|love it|tomorrow|nope thats all|non merci|nah im good|not really|all good|no that was it|ok bye|fab|no all good, have a nice evening';
    for (const history of [FINISHED, offer]) reads(history, NINA, thanks.split('|').filter((t) => t !== 'fab' || history === offer), null);
  });

  it('a message that speaks of the work goes on with it', () => {
    reads(FINISHED_LEDGER, KAI, ['show me the diff', 'merge the pull request', 'merge', 'can you explain the change in src/total.ts', 'refactor that function a little', 'write a test for the empty case', 'revert the last change', 'now make the button green'], 'work');
    reads(
      FINISHED_LEDGER,
      KAI,
      ['now do the same for the tax line', 'also round the discounts', 'are the tests green?', 'the totals are still off by one cent', 'undo it', 'why did you round at the end?', 'is it live?', 'hide the empty rows', 'which files did you touch', 'open an issue for the remaining rounding in the pdf'],
      'about it'
    );
  });
});

describe('after repository work that was cut off', () => {
  it('everyday questions and thanks are ordinary turns', () => {
    reads(CUT_OFF, NINA, ['will it rain tomorrow', 'how far is the moon', 'what time is it in tokyo', 'how tall is the eiffel tower', 'is it a bank holiday on monday', 'who won the match yesterday', 'thank you so much', 'thanks man', 'leave it for now', 'sing me something'], null);
  });

  it('what goes on with it is work', () => {
    reads(CUT_OFF, NINA, ['please finish the reminders', 'carry on please', 'keep on going', 'do the rest', 'sorry i closed my laptop in the middle of it, is it all still there? please go on from where you were with the reminders'], 'work');
    reads(CUT_OFF, NINA, ['what happened?', 'so?', 'how far did you get?', 'why did the run fail', 'and send them at 7'], 'about it');
  });
});

describe('the answer to "which repository?"', () => {
  const which = [u('the footer year is wrong, fix it'), a('Which repository is this about?')];
  const list = [u('the footer year is wrong, fix it'), a('I found these:\n1. nina/shop\n2. nina/portfolio-2026\n3. nina/api\nWhich one is it?')];

  it('is a number of the list', () => {
    reads(list, NINA, ['1', '2', '3', '2.', '2)', '#2', 'no 2', '2 please', 'number 2', 'number two', 'option 2', 'two', '2 and 3', 'the 2nd', 'the last', 'the second, and also sort the names because people keep asking me for that'], 'work');
  });

  it('is a name, also one with an everyday word in it', () => {
    reads(
      which,
      NINA,
      [
        'trip planner',
        'my recipe site',
        'workout tracker',
        'the travel blog',
        'school timetable',
        'music player',
        'movie list app',
        'my coffee shop app',
        'the music school one',
        'garden center website',
        'my plant diary',
        'the plant diary app',
        'sorry, booking',
        'oh right, booking',
        'shop i think',
        'i believe its portfolio-2026',
        'christmas list',
        'football-scores, thanks',
        'https://github.com/nina/shop'
      ],
      'work'
    );
  });

  it('may come with a longer explanation', () => {
    reads(
      which,
      NINA,
      [
        'its the shop one. it says 2024 but it should be the current year, and while you are there please also fix the link',
        'nina/portfolio-2026 please. it should have the current year, and the contact form should ask for a name, an email address and a message, and after sending it should say thank you and not just sit there like it does now because people send it twice',
        'the one for my photography site, it should have the current year in the footer of every page, not only on the first one',
        'the repository for the shop, it says 2024 but it should be the current year, so please change that everywhere it shows'
      ],
      'work'
    );
  });

  it('is read in the language it was asked in', () => {
    const asked: [string, string, string[]][] = [
      ['el año del pie de página está mal', '¿En qué repositorio está?', ['nina/shop', 'shop', 'en nina/shop']],
      ['los totales salen mal', '¿Cuál es el repositorio?', ['kai/ledger-lite', 'es kai/ledger-lite', 'ledger']],
      ['o ano no rodapé está errado', 'Em qual repositório está?', ['nina/shop', 'shop', 'é o nina/shop']],
      ["l'année en bas de page est fausse", 'Dans quel dépôt est-ce ?', ['nina/shop', 'dans nina/shop', "c'est nina/shop"]],
      ['het jaartal klopt niet', 'Om welk project gaat het?', ['nina/shop']]
    ];
    for (const [first, question, answers] of asked) reads([u(first), a(question)], NINA, answers, 'work');
  });

  it('is not a change of mind, a refusal or another question', () => {
    reads(which, NINA, ['actually never mind', 'none for now, thanks', 'thanks', 'whats for dinner', 'when does the sun set today'], null);
    for (const text of ['add eggs to my shopping list', 'make it a double espresso', "let's talk about something else"]) {
      expect(repoTurn({ text, history: which, linked: true, known: NINA }), text).not.toBe('work');
    }
  });

  it('a report that only mentions a repository and offers more help asks for none', () => {
    const history = [u('rename the export button in my ledger-lite repo'), a('Renamed. The repository has no other uses of the old name. Is there anything else you would like?')];
    reads(history, KAI, ['how do i boil quinoa', 'book a table for two tonight', 'order pizza', 'top', 'nope'], null);
  });
});

describe('a yes to a plan', () => {
  it('is work when the assistant found the repository itself, allowed already or not', () => {
    const plan = [u('i want the shop to send receipts by mail'), a('Plan for nina/shop: 1. a template 2. a mail service 3. tests. Shall I start?')];
    reads(plan, NINA, ['yes', 'sounds good', 'lgtm', 'perfect', 'ok go ahead', 'yes but skip the third step', 'only do 1 and 2 for now', 'yes, but use resend instead of sendgrid'], 'work');
    reads(plan, NINA, ['no', 'never mind', 'how tall is the eiffel tower'], null);
  });
});

describe('without a linked account', () => {
  it('only a clear request for something on GitHub counts', () => {
    const nothingAsked = `my repo got 100 stars!
write a bash command to commit all files
make a tool that creates a repo from a template
make a qr code for my github page
make a picture of the octocat on github
someone forked my repo and sells it, what can i do legally
can i put a private photo on github
my github bill was higher, why
what should i put in my github readme
should i put my school project on github
i get permission denied when pushing to github
my repo is private, can others see it?
i deleted my repo by accident, can it be restored
i want to start using github
help me understand my github bill
access github without a vpn
link github to jira
connect github to slack
i put my homework on github, will my teacher see it
is github down
make a powershell script that clones every repo in an org
write a function that commits a transaction
draw an octopus holding a github sticker`.split('\n');
    for (const text of nothingAsked) expect(repoTurn({ text, linked: false }), text).toBeNull();
    const asked = `can you create a repo?
can you push code to github
can you connect to github?
create a new repo called tide-clock and put a readme in it
push this to github please
please open a pull request with this fix on kai/ledger-lite
can you look at the code in my repo and tell me why the login fails
there's a bug in my repo`.split('\n');
    for (const text of asked) expect(repoTurn({ text, linked: false }), text).toBe('work');
  });

  it('the conversation around it adds nothing', () => {
    for (const [history, text] of [
      [[u('the footer year is wrong, fix it'), a('Which repository is this about?', false)], 'nina/shop'],
      [FINISHED.map(({ role, content }) => ({ role, content })), 'merge it'],
      [CUT_OFF.map(({ role, content }) => ({ role, content })), 'please finish the reminders']
    ] as [object[], string][]) {
      expect(repoTurn({ text, history, linked: false }), text).toBeNull();
    }
  });
});

describe('long messages', () => {
  const LONG = 24_000;
  const known = Array.from({ length: 200 }, (_, i) => `octo/${['shop', 'trip-planner', 'garden', 'music_box', 'site'][i % 5]}-${i}`);
  const fill = (unit: string, end = '') => unit.repeat(Math.ceil(LONG / unit.length)).slice(0, LONG - end.length) + end;
  // Goal: under 50 ms on a machine with nothing else to do.
  const LIMIT_MS = 1_000;

  it.each(['a-', 'a', 'ok ', 'yes, ', 'go with ', 'shop ', 'octo/shop-0 ', 'a/b ', 'my repo ', '\n', 'a\n', '2024-12-31 12:00 GET /shop 200\n', '```', '"a', '“a ', 'github.com/a/', 'which repo? ', 'create a repo in the ', 'The shop is slow. '])(
    'a conversation of %j is read quickly with 200 allowed repositories',
    (unit) => {
      const history = Array.from({ length: 12 }, (_, i) => (i % 2 ? a(fill(unit, ' Which one?')) : u(fill(unit))));
      const started = performance.now();
      for (const text of [fill(unit), fill(unit, 'x'), unit.repeat(40), 'hm what now', 'yes please']) {
        repoTurn({ text, history, linked: true, known });
        repoTurn({ text, history, linked: false, known });
      }
      recentRepoWork(history, true, known);
      holdsRepoContent(history, true);
      expect(performance.now() - started).toBeLessThan(LIMIT_MS);
    }
  );

  it('one of a million characters too', () => {
    const history = [u('a-'.repeat(500_000)), a(`${'a-'.repeat(500_000)} Which one?`)];
    const started = performance.now();
    repoTurn({ text: 'hm what now', history, linked: true, known });
    holdsRepoContent(history, true);
    expect(performance.now() - started).toBeLessThan(LIMIT_MS);
  });

  it('are read at their start and at their end', () => {
    const middle = 'The sun was low over the hills and nobody said a word. '.repeat(400);
    for (const text of [`Fix the login bug in my GitHub repo. ${middle}`, `${middle}\nFix the login bug in my GitHub repo.`]) {
      expect(repoTurn({ text, linked: true })).toBe('work');
      expect(repoTurn({ text, linked: false })).toBe('work');
    }
    // Code that goes on for longer than what is read is still code, not words of theirs.
    expect(repoTurn({ text: `what does this print\n\`\`\`\n${'// push this to github\n'.repeat(400)}\`\`\``, linked: false })).toBeNull();
  });

  it('a branch named anywhere in an answer is found', () => {
    const filler = 'A line about the change. '.repeat(400);
    const answer = a(`${filler}The work is on dreamstream/receipts. ${filler}`, false);
    expect(holdsRepoContent([u('hi'), answer], true)).toBe(true);
    expect(repoTurn({ text: 'continue', history: [u('hi'), answer], linked: true })).toBe('work');
  });
});
