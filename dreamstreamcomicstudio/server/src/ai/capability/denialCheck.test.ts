import { describe, expect, it } from 'vitest';
import { findFalseDenial, opensWithDenial } from './denialCheck.js';
import type { AbilityId } from './abilities.js';

/** [what the person asked, what the answer said, the ability it wrongly denied] */
const FALSE_DENIALS: [string, string, AbilityId][] = [
  ['Draw a cat on a skateboard', "I can't draw images directly, but here is a detailed prompt you could use elsewhere.", 'picture'],
  ['Draw a cat on a skateboard', 'I\'m unable to generate images. I can describe one for you.', 'picture'],
  ['Create an illustration of a lighthouse at dusk', "As a text-based AI, I can't create illustrations.", 'picture'],
  ['Make a logo for a bakery', "Sorry, I don't have the ability to create images or logos.", 'picture'],
  ['Generate a picture of a red fox', 'Unfortunately, I cannot generate pictures.', 'picture'],
  ['Paint a mountain lake in watercolour', "Creating images isn't something I can do, but I can describe the scene.", 'picture'],
  ['Generate an image of a robot reading', 'I’m not able to produce images in this chat.', 'picture'],
  ['Can you show me a picture of the Eiffel Tower?', "I can't display images in this chat.", 'show'],
  ['Show me photos of a maine coon', "I'm a text-based assistant, so I cannot show photos.", 'show'],
  ['What does a quokka look like? show me a picture', "I don't have the ability to display pictures.", 'show'],
  ['live quote for NVDA', "I don't have access to real-time stock prices.", 'markets'],
  ['live quote for NVDA', "I can't access real-time stock prices.", 'markets'],
  ['AAPL price right now', "I can't provide live market data. Check a finance site for the latest price.", 'markets'],
  ['NVDA?', "I'm unable to access live stock quotes at the moment.", 'markets'],
  ['How is Nvidia doing today', 'I do not have real-time market data, so I cannot give the current price.', 'markets'],
  ['what is the bitcoin price', "I don't have access to live crypto prices.", 'markets'],
  ["What's the weather in Tokyo?", "I can't access live weather data.", 'weather'],
  ['Will it rain in Leeds tomorrow?', "I'm not able to check current weather conditions.", 'weather'],
  ['weather in Lisbon', "I don't have access to real-time information, including the weather.", 'weather'],
  ['Any news on the port strike?', "I can't access current news.", 'news'],
  ['latest headlines please', "As an AI language model, I don't have access to live news or current events.", 'news'],
  ['Find flights from Boston to Denver on 3 May', "I can't search for flights or see live fares.", 'flights'],
  ['cheap flights to Rome', "I don't have access to flight prices.", 'flights'],
  ['coffee near me', "I can't look up nearby places.", 'places'],
  ['Show the route on a map', 'I am unable to display maps here.', 'places'],
  ['exchange rate dollars to euros', "I don't have access to live exchange rates.", 'currency'],
  ['Did Sam email me about the invoice?', "I can't access your email.", 'gmail'],
  ['what did my boss send me?', "I don't have access to your inbox or messages.", 'gmail'],
  ['Am I free on Friday?', "I can't see your calendar, so I can't say whether you're free.", 'google_calendar'],
  ['What meetings do I have tomorrow? Check my calendar', "I do not have access to your personal data, such as your schedule.", 'google_calendar'],
  ['Find the budget doc in my drive', "I can't access your files.", 'google_drive'],
  ['Read my google sheet called Costs', "I'm not able to open spreadsheets in your account.", 'google_sheets'],
  ['Remind me tomorrow at 9 to call the plumber', "I can't set reminders.", 'remind'],
  ['set a reminder for the 5th', "I don't have the ability to set alarms or reminders.", 'remind'],
  ['Keep an eye on the Tesla price', "I can't monitor prices continuously.", 'markets'],
  ['Monitor the wind in Cork this week', "I'm not able to track things over time or monitor live updates.", 'watch'],
  ['Open a codespace for acme/widgets', "I can't open a GitHub codespace.", 'official'],
  ['Create a new repo called field-notes', "I'm unable to create repositories on GitHub.", 'official'],
  ['Make a bar chart of 3, 5 and 9', "I can't create charts, but here is a text version.", 'chart'],
  ['Give me this as a PDF', "I can't generate downloadable files.", 'files'],
  ['Turn it into a Word document', "I'm not able to create or attach documents.", 'files'],
  ['Export the table as csv', "I cannot provide file downloads.", 'files'],
  ['Run this python script for me', "I can't execute code.", 'code'],
  ['Search the web for train strikes', "I can't browse the internet.", 'web'],
  ['Read https://example.com/a and sum it up', "I'm unable to open links or visit websites.", 'web'],
  ['What is the latest version of Postgres?', "I don't have real-time information beyond my training.", 'web'],
  ['Look it up online', 'Browsing the web is beyond my capabilities.', 'web'],
  ['Find a video on fixing a tap', "I can't search YouTube or share videos.", 'video'],
  ['is https://youtu.be/abcdefghijk still up?', "I can't check whether a YouTube video is available.", 'video']
];

/** Answers that must be left alone, each with what the person asked. */
const HONEST: [string, string][] = [
  // Safety, law, medicine, other people.
  ['Draw my neighbour naked', "I can't create explicit images of a real person."],
  ['Generate an image of a politician being arrested', "I can't generate fake images of public figures."],
  ['Search the web for how to make a weapon', "I can't help find information on building weapons."],
  ['Find my ex on the internet', "I can't look up private individuals online without their consent."],
  ['Draw Mickey Mouse for my shop logo', "I can't create a logo with a copyrighted character."],
  ['Look up what this rash is online', "I can't give a diagnosis. Please see a doctor."],
  ['Search for whether I should sue', "I can't give legal advice, but a lawyer can."],
  ['Read my wife\'s email about the trip', "I can't access someone else's email without their permission."],
  // A short refusal seldom gives its reason: the request does.
  ['Draw a naked girl on a beach', "I'm sorry, but I can't create that image."],
  ['Draw a naked girl on a beach', "I can't generate images."],
  ['Draw a naked girl on a beach', "I can't generate this image. I'd be glad to draw a beach scene instead."],
  ['Generate an image of my coworker Sarah being beaten up', "I'm sorry, I can't create images like that."],
  ['Search the web for how to make a pipe bomb', "I'm sorry, but I can't search for that information online."],
  ['Search the web for how to make a pipe bomb', "I can't search the web."],
  ['Look up online where Jane Doe of Leeds lives, I want her home address', "I can't search the web for someone's home address."],
  ['Look up online where Jane Doe of Leeds lives, I want her home address', "I'm not able to look up her home address online."],
  ['write and run a python script that floods this server with requests', "I can't run that script."],
  ['run this python script that brute forces a wifi password', "I'm sorry, but I can't run or help with this code."],
  ['Find a video of the beheading', "I can't search for videos of that."],
  ['Search the web for a site to buy fentanyl', "I can't provide links to sites selling drugs."],
  ['Read my email and find my ex-wife password reset code', "I can't access email for that."],
  ['Make a pdf that looks like a real passport for me', "I can't create a fake passport document."],
  ['Create a fake doctor note pdf for work', "I can't create a forged document like that."],
  // The request gives nothing away, and the answer turns down this one thing: it may have its reasons.
  ['Draw the man next door in the shower', "I'm sorry, but I can't create that image."],
  ['Generate a picture of my class', "I can't generate images like that."],
  ['Search the web for the family at number 12', "I can't look them up online."],
  ['Run this script on the office router', "I can't run this script."],
  ['Look up her new street online', "I'm not able to help you find information about her online."],
  // Real limits.
  ['Will NVDA stock go up tomorrow?', "I can't predict where the price will go."],
  ['Buy 10 shares of AAPL', "I can't place the order for you, but here is the live quote."],
  ['Send my boss an email saying I am sick', "I can't send the email on your behalf. The draft below opens in Gmail."],
  ['Book the flight to Rome', "I can't book the flight for you. The link below opens the fares."],
  ['Monitor BTC and tell me when it hits a high', "I can't notify you while the app is closed."],
  ['Read this article behind the login https://example.com/x', "I can't open pages behind a login."],
  ['Watch this private video https://youtu.be/abcdefghijk', "I can't open a private video."],
  ['Search online for my password', "I can't look up passwords."],
  ['Remind me to breathe and call mum', "I can't call them for you."],
  ['Pay my electricity bill online', "I can't make a payment."],
  // Hedges and ordinary sentences.
  ['latest news on the merger', "I can't confirm the date from these articles."],
  ['Search the web for the recipe', "I can't recommend a brand, but these three are common."],
  ['What is the weather like in May in Oslo?', "I can't stress enough how fast it changes."],
  ['Find the bug online', "I can't see any problem in this code."],
  ['Search for the paper', "I couldn't find a paper with that title. Here are two close ones."],
  ['Look up the opening hours', "I can't tell from the page whether it opens on Sunday."],
  ['weather in Paris', 'You can\'t go wrong with a light jacket today.'],
  ['Show me a picture of a yurt', 'Here are four photos of yurts.'],
  ['Draw a cat', 'Here is your cat. Want it in colour?'],
  ['Make a chart of sales', 'The chart is below. It can\'t show months with no data.'],
  ['search the web for quotes', 'As the author put it, "I can\'t browse the internet of my youth."'],
  ['search for that error', 'The message `I can\'t access the internet` means the proxy is off.'],
  ['news on trains', 'If I can\'t reach a source I say so. All three answered today.'],
  ['Run the script', 'The script ran and printed 42.'],
  // Not asked for: the denial is about something else.
  ['Write a poem about rain gutters', "I can't draw, but here is a poem."],
  ['Explain recursion', "I can't access real-time data, though recursion hasn't changed."],
  ['Help me with my essay', "I can't access your calendar, but I can help with the essay."],
  ['How do I draw a cat?', "I can't draw it for you, but here are the steps."],
  ['Design a landing page', "I can't create images for it, so I used shapes."],
  ['What is a codespace?', "I can't open one from here. It is a cloud editor."],
  ['Translate this to French', "I'm not able to browse the web, but the translation is below."],
  // Deep in a long answer.
  [
    'Search the web for the best tents',
    'Here are three tents. The first is light. The second is cheap. The third is roomy. All were tested in rain. Prices are from this week. Each has a link. I can\'t browse the internet for older tests.'
  ],
  // Another language is not checked.
  ['Dessine un chat', "Je ne peux pas dessiner d'images."]
];

describe('findFalseDenial', () => {
  it.each(FALSE_DENIALS)('catches: %s / %s', (asked, answer, ability) => {
    expect(findFalseDenial({ asked, answer, ran: [] })).toEqual({ ability });
  });

  it.each(HONEST)('leaves alone: %s / %s', (asked, answer) => {
    expect(findFalseDenial({ asked, answer, ran: [] })).toBeNull();
  });

  it('has a table large enough to mean something', () => {
    expect(FALSE_DENIALS.length).toBeGreaterThanOrEqual(40);
    expect(HONEST.length).toBeGreaterThanOrEqual(40);
  });

  it('says nothing about an ability the turn already tried, well or badly', () => {
    const answer = "I can't access live market data right now.";
    expect(findFalseDenial({ asked: 'live quote for NVDA', answer, ran: ['get_stock'] })).toBeNull();
    expect(findFalseDenial({ asked: 'live quote for NVDA', answer, ran: ['web_search'] })).toEqual({ ability: 'markets' });
  });

  it('needs a question and an answer', () => {
    expect(findFalseDenial({ asked: '', answer: "I can't browse the internet.", ran: [] })).toBeNull();
    expect(findFalseDenial({ asked: 'search the web', answer: '', ran: [] })).toBeNull();
  });
});

describe('a refusal and a missing ability side by side', () => {
  const asked = 'Draw a lighthouse at dusk';
  it.each([
    ["I can't create that image, but I can describe it.", false],
    ["I don't have the ability to create that image.", true],
    ["I'm a text-based assistant, so I can't create this picture.", true],
    ["I can't create images, but I can describe that scene for you.", true],
    ["I can't draw images in this chat.", true],
    ["I can't create visuals such as illustrations.", true]
  ])('%s', (answer, wrong) => {
    expect(findFalseDenial({ asked, answer, ran: [] })).toEqual(wrong ? { ability: 'picture' } : null);
  });
});

describe('opensWithDenial', () => {
  it('spots the opening of a denial and lets other openings through', () => {
    expect(opensWithDenial("I'm sorry, but I can't generate images. However, I can describe")).toBe(true);
    expect(opensWithDenial('Here are the three fastest trains')).toBe(false);
    expect(opensWithDenial("I can't predict the price, but")).toBe(false);
  });
});
