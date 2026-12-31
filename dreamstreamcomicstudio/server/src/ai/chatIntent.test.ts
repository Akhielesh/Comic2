// How a message is read after the ones before it, and how long that takes. The agreed readings of single messages are in
// chatIntent.repoTable.test.ts.
import { describe, expect, it } from 'vitest';
import { holdsRepoContent, recentRepoWork, repoTurn } from './chatIntent.js';

type Turn = 'work' | 'maybe' | null;
const u = (content: string) => ({ role: 'user', content });
const a = (content: string, connectorData = true) => ({ role: 'assistant', content, ...(connectorData ? { connectorData } : {}) });
const MARA = ['mara/bakery-site', 'mara/quiz-night', 'mara/inventory'];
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

describe('after finished work on an everyday subject', () => {
  const RECIPES = [
    u('add a print button to the recipe page in mara/recipe-box'),
    a('Done. The recipe page now has a print button. It is on dreamstream/print, and draft pull request #9 is open.')
  ];

  it('the words of the work itself are no other subject', () => {
    reads(
      RECIPES,
      MARA,
      ['merge it, the recipe page looks great', 'undo the change to the recipe page', 'fix the recipe page', 'the recipe page crashes now', 'put the button above the recipe', 'also print the recipe title', 'the recipes do not print'],
      'about it'
    );
  });

  it('everyday talk about the same subject is an ordinary turn', () => {
    reads(RECIPES, MARA, ['what is a good pasta recipe', 'recipe for lentil soup', 'find me a recipe with leeks', 'what should i cook tonight', 'translate this recipe to french'], null);
  });

  it('a statement that something went wrong is about the work', () => {
    reads(
      FINISHED,
      NINA,
      ['there is a bug: the last answer is not counted', 'there is an error in the console', "there's still a bug", 'it crashes when i press start', 'TypeError: x is not a function', 'i keep getting error 503', 'still broken', 'the app crashes'],
      'about it'
    );
    reads(FINISHED, NINA, ['my car crashed into a fence', 'trial and error quote', 'bug spray for camping', 'the bank made an error on my statement'], null);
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

  it('it is work whatever else the message is about', () => {
    const cut = (first: string, repo: string) => [u(`${first} in ${repo}`), a(`Stopped before finishing. Work so far in ${repo}: branch dreamstream/next (from main), commit 9f8e7d6.`)];
    const trip = cut('show a map of the trip', 'mara/trip-planner');
    reads(
      trip,
      MARA,
      [
        'continue with the trip map',
        'keep going with the hotel list',
        'carry on with the flights page',
        'resume the work on the trip page',
        'please continue, the hotel page is not needed',
        'sorry, dinner was ready. please go on',
        'finish the hotels page',
        "let's continue with the hotel page",
        'can we continue with the hotel page',
        'alright, thanks, continue with the hotel page',
        'i want you to continue with the hotel page'
      ],
      'work'
    );
    reads(cut('add a print button', 'mara/recipe-box'), MARA, ['continue with the recipe page'], 'work');
    reads(cut('list the students', 'mara/school-portal'), MARA, ['continue with the students table', 'go on with the homework page please'], 'work');
    reads(trip, MARA, ['book a hotel in rome', 'best hotels in lisbon', 'what is missing in my diet', 'recommend a restaurant', "let's go on holiday in june"], null);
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

  it('is found in a list however its names are marked', () => {
    const shown: ((repo: string) => string)[] = [
      (repo) => `**${repo}**`,
      (repo) => `*${repo}*`,
      (repo) => `_${repo}_`,
      (repo) => `\`${repo}\``,
      (repo) => `[${repo}](https://github.com/${repo})`,
      (repo) => `**[${repo}](https://github.com/${repo})** - a site`,
      (repo) => `[**${repo.split('/')[1]}**](https://github.com/${repo})`,
      (repo) => `<https://github.com/${repo}>`
    ];
    for (const show of shown) {
      for (const question of ['Which one should I change?', 'Let me know which one to change.']) {
        const list = MARA.map((repo, i) => `${i + 1}. ${show(repo)}`).join('\n');
        const history = [u('the opening hours are wrong on the contact page'), a(`You have a few that could fit:\n\n${list}\n\n${question}`)];
        reads(history, MARA, ['third one', 'the last one', 'bakery', 'quiz night', 'both', '1', 'mara/inventory'], 'work');
        reads(history, MARA, ['thanks', 'will it rain tomorrow'], null);
      }
    }
    const headings = [u('the opening hours are wrong'), a('### mara/bakery-site\nA bakery.\n\n### mara/quiz-night\nA quiz.\n\n**Which one is it?**')];
    reads(headings, MARA, ['the second', 'quiz night'], 'work');
    // Named without the owner, they are known as the ones that were allowed.
    const short = [u('the opening hours are wrong'), a('It could be **bakery-site** or **quiz-night**. Which one?')];
    for (const text of ['the first one', 'quiz night']) expect(repoTurn({ text, history: short, linked: true, known: MARA }), text).toBe('work');
  });

  it('is an answer also where the question has no question mark', () => {
    for (const question of [
      'Tell me which repository it is.',
      'Let me know which of your repositories holds it.',
      'I need the name of the repository first.',
      'Give me the owner/name.',
      '**Please share the repository** (`owner/name`).',
      'Send me the name of the repo and I will start.',
      'Point me at the right repo.'
    ]) {
      reads([u('the footer year is wrong, fix it'), a(question)], NINA, ['trip planner', 'nina/shop', 'the shop one'], 'work');
    }
  });

  it('a report that speaks of a repository asks for none', () => {
    for (const report of [
      'Done. The shop can now send a receipt by mail after every order, and the code is on main in your repository. All 31 tests pass.',
      'Done. Let me know what else you would like changed in this repository.',
      'The names in the menu now match the repository.',
      'You can share the repository with your team.',
      'Done. Tell me when you want the old folder removed from the repository.',
      'Done. You can send the link to the repository to your team.',
      'Done. To let others see it, share the repository link with your choir.',
      'Next steps:\n1. Open the repository on GitHub\n2. Send the repository link to your choir'
    ]) {
      const history = [u('send a receipt by mail after every order in my shop repo'), a(report)];
      reads(history, NINA, ['bitcoin price', 'capital of france', 'cheap flights to rome', 'translate good morning to french', 'muchas gracias', 'happy new year'], null);
    }
  });

  it('an offer to do something in a repository is answered with yes or no', () => {
    const offer = [u('send a receipt by mail after every order in my shop repo'), a('Done, on main. Shall I open a pull request in the repository?')];
    reads(offer, NINA, ['yes', 'yes please', 'sounds good'], 'work');
    reads(offer, NINA, ['no', 'thanks'], null);
    for (const text of ['bitcoin price', 'red wine stain on carpet']) expect(repoTurn({ text, history: offer, linked: true, known: NINA }), text).not.toBe('work');
    reads([u('make a page that counts down to my wedding'), a('What should I call the repository?')], NINA, ['wedding countdown', 'our big day'], 'work');
  });

  it('is a name also when the question comes with an offer', () => {
    const asked = u('make a page that counts down to my wedding');
    for (const question of [
      'Do you want me to create a new repository for it? If so, what should I call it?',
      'Want me to create a repository? What should it be called?',
      'Shall I create a repository for it? What name would you like?',
      'Should I look in a specific repository?'
    ]) {
      reads([asked, a(question)], NINA, ['wedding countdown', 'our big day'], 'work');
    }
  });

  it('is a name also when it starts like something to do', () => {
    const texts = ['text to speech', 'text to speech app', 'it is called text to speech', 'email to slack bridge', 'order for pickup'];
    reads([u('the voice is too fast, make it slower'), a('Which repository should I look in?')], ['leo/text-to-speech', 'leo/email-to-slack'], texts, 'work');
  });

  it('is not the pick from a list about something else', () => {
    const picks = ['2', 'the second one', 'both', 'yes', 'comedy', 'pasta', 'joplin'];
    for (const [question, list] of [
      ['recommend me a film for tonight', '1. **Action/Adventure**, big and loud\n2. **Sci-Fi/Fantasy**, other worlds\n3. **Comedy/Drama**, warm\n\nWhich one sounds good?'],
      ['what should i cook tonight', '- **Rice/quinoa bowl** with beans\n- **Chicken/tofu curry**\n- **Pasta**\n\nWhich one would you like the recipe for?'],
      ['what are good open source note taking apps', '- [joplin](https://github.com/laurent22/joplin)\n- [logseq](https://github.com/logseq/logseq)\n\nWhich one sounds closest to what you need?']
    ]) {
      reads([u(question), a(list, false)], NINA, picks, null);
    }
  });

  it('is not thanks, a good wish, an errand or a sum', () => {
    const texts =
      'merci beaucoup|muchas gracias|vielen dank|much appreciated|happy new year|take care|sweet dreams|good luck|good evening|fair enough|olvídalo|laisse tomber|vergiss es|translate good morning to french|2+2|perfect, that is all|remind me to water the beans tomorrow';
    reads(which, NINA, texts.split('|'), null);
    reads(which, NINA, ['order tracker', 'play store clone', 'book list'], 'work');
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

  it('is work also when the plan names the repository without its owner, or in bold', () => {
    const asked = u('customers should be able to order cakes online');
    const steps = '1. an order page 2. a mail to you 3. tests. Shall I start?';
    for (const answer of [`I looked at your bakery-site repository. The plan: ${steps}`, `Plan for **mara/bakery-site**: ${steps}`, `### Plan for [mara/bakery-site](https://github.com/mara/bakery-site)\n${steps}`]) {
      reads([asked, a(answer)], MARA, ['yes', 'sounds good', 'lgtm', 'go', 'please do', 'start with the first'], 'work');
    }
  });

  it('answers "is that the one?" as well', () => {
    const found = [u('customers should be able to order cakes online'), a('I found **mara/bakery-site**. Is that the one?')];
    reads(found, MARA, ['yes', 'correct', 'exactly', 'that one', "that's it", 'yes, that is the one', 'no, mara/inventory', 'no, the quiz one'], 'work');
    reads(found, MARA, ['no', 'thanks', 'never mind', 'how long do i boil an egg'], null);
    reads(
      [u('any important mails today'), a('Two stand out:\n1. **GitHub**, a notice about your repository\n2. **Landlord**, heating on Friday\n\nShall I draft a reply to the landlord?')],
      MARA,
      ['yes', 'ok', 'go ahead', 'yes please'],
      null
    );
    reads([u('any mail from the landlord'), a('The heating is fixed on Friday. Is that the one you mean?')], MARA, ['yes', 'exactly', "that's it"], null);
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
integrate github with notion
connect my github to our trello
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
there's a bug in my repo
connect github to push my code
link github to get started
connect github to build an app
connect my github to push this
connect github to fix the bug in my repo
please connect github to create a repo for my blog
connect github with one click`.split('\n');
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

  it.each(['a-', 'a', 'ok ', 'yes, ', 'go with ', 'shop ', 'octo/shop-0 ', 'a/b ', 'my repo ', '\n', 'a\n', '2024-12-31 12:00 GET /shop 200\n', '```', '"a', '“a ', 'github.com/a/', 'which repo? ', 'create a repo in the ', 'The shop is slow. ', '[a](', '[a](https://github.com/a/b) ', '**a', '_a', '`a', '# ', 'the recipe ', 'tell me the ', 'bug '])(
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
