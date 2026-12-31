import { describe, expect, it } from 'vitest';
import { currencyTools, marketTools, officialPageAsked, personalReads, tickersIn, wantsPicture, wantsReminder } from './intents.js';

describe('marketTools', () => {
  it.each([
    ['live quote for NVDA', ['get_stock']],
    ['AAPL price right now', ['get_stock']],
    ['NVDA?', ['get_stock']],
    ['how is Nvidia doing today', ['get_stock']],
    ['TSLA live quote please', ['get_stock']],
    ['$amd', ['get_stock']],
    ['what are shares of Costco trading at', ['get_stock']],
    ['BRK.B earnings', ['get_stock']],
    ['NVDA and AMD stock today', ['compare_stocks', 'get_stock']]
  ])('%s', (text, tools) => expect(marketTools(text)).toEqual(tools));

  it.each([
    'I love AI', 'US history', 'CEO of a company', 'WHY IS THE SKY BLUE TODAY', 'convert 40 USD to EUR', 'open the PDF now', 'my TV is live on HDMI',
    'how is my sister doing today', 'an apple a day', 'what is the API price', 'visa requirements for Japan', 'Q3 earnings call tips for a CFO'
  ])('not a market question: %s', (text) => expect(marketTools(text)).toEqual([]));

  it('reads symbols, not shouting', () => {
    expect(tickersIn('compare NVDA, AMD and INTC stock')).toEqual(['NVDA', 'AMD', 'INTC']);
    expect(tickersIn('BUY STOCK IN GOOD COMPANIES NOW')).toEqual([]);
  });
});

describe('wantsPicture', () => {
  it.each([
    'Draw a cat on a skateboard', 'can you draw me a dragon', 'please sketch a lighthouse', 'Generate an image of a robot', 'make a logo for a bakery', 'create a poster for the fair',
    'paint a mountain lake', 'I want an illustration of two foxes', 'A watercolour of a harbour', 'design a sticker with a smiling pear', 'draw a hero in comic book style'
  ])('a new picture: %s', (text) => expect(wantsPicture(text)).toBe(true));

  it.each([
    'design a landing page', 'build an avatar component', 'explain this picture', 'change my profile picture', 'draw a chart of sales', 'make a flowchart of the process',
    'find photos of Rome', 'show me photos of a maine coon', 'how do I draw a cat?', 'draw a conclusion from this image', 'draw attention to the image', 'create an image classifier',
    'resize this image', 'draw a map of the route', 'make a comic about a dog', 'paint my bedroom wall', 'what is in this picture', 'write an image prompt', 'create a diagram'
  ])('not a new picture: %s', (text) => expect(wantsPicture(text)).toBe(false));

  it('a message that carries a picture means that picture', () => {
    expect(wantsPicture('make a logo like this', { hasPicture: true })).toBe(false);
  });
});

describe('personalReads', () => {
  it.each([
    ['what did my boss send me?', 'gmail', 'gmail_search'],
    ['find the invoice Sam emailed me', 'gmail', 'gmail_search'],
    ['any unread emails?', 'gmail', 'gmail_unread'],
    ['am I free on Friday', 'google_calendar', 'calendar_find_free_time'],
    ['when is my next meeting', 'google_calendar', 'calendar_agenda'],
    ['what do I have tomorrow', 'google_calendar', 'calendar_agenda'],
    ['find the plan in my drive', 'google_drive', 'drive_search'],
    ['look through my files for the lease', 'google_drive', 'drive_search'],
    ['total the second column of my budget spreadsheet', 'google_sheets', 'sheets_read']
  ])('%s', (text, account, tool) => {
    const found = personalReads(text).find((p) => p.account === account);
    expect(found?.tools).toContain(tool);
  });

  it.each(['write an email to the landlord', 'what is my email address format', 'schedule theory explained', 'drive to Boston', 'free time activities for kids', 'export it to Excel'])(
    'nobody\'s account: %s',
    (text) => expect(personalReads(text)).toEqual([])
  );
});

describe('wantsReminder and officialPageAsked', () => {
  it('a reminder is something with a date to keep', () => {
    for (const t of ['remind me tomorrow at 9', 'put it on my calendar', 'add the dentist to my calendar', 'schedule a call with Kim']) expect(wantsReminder(t), t).toBe(true);
    for (const t of ['reminds me of home', 'the bus schedule', 'what is a calendar year']) expect(wantsReminder(t), t).toBe(false);
  });

  it('knows a codespace and a new repository from questions about them', () => {
    expect(officialPageAsked('open a codespace for acme/widgets')).toBe('codespace');
    expect(officialPageAsked('Create a new repo called notes')).toBe('new_repo');
    for (const t of ['what is a codespace', 'create an issue in my repo', 'open a pull request on the repo', 'explain git']) expect(officialPageAsked(t), t).toBeNull();
  });
});

describe('currencyTools', () => {
  it.each([
    'Convert 200 dollars to yen', 'convert 20 usd to eur', 'how much is 50 euros in pounds', 'what is 100 USD in INR', '200 dollars in yen', '$40 in euros', '€25 to pounds',
    'USD/JPY today', 'how many pesos for 100 US dollars, or euros into pesos?', 'exchange rate for the peso', 'exchange some money before the trip'
  ])('%s', (text) => expect(currencyTools(text)[0]).toBe('convert_currency'));

  it.each(['convert 5 miles to km', 'convert 10 pounds to kilos', 'convert this photo to jpg', 'I won 20 dollars', 'try to be there by nine', 'a price of 20 dollars in total', 'exchange students in Lyon', 'lose ten pounds in two months'])(
    'not money into money: %s',
    (text) => expect(currencyTools(text)).toEqual([])
  );
});
