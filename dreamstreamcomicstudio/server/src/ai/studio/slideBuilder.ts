// "Make slides about our launch", in chat. The model writes the deck as words in one ```slides block, the app lays it
// out (shared/slideDeck.ts) and shows it with a button for the PowerPoint file (components/chat/SlidesCard). What the
// model is told here names only what slideDeck.ts can draw: a new kind of slide starts there.
//
// What makes a good deck of each kind is adapted from the scenarios of nexu-io/codex-slides at f33cb5d54bd2
// (src/lib/scenarios.ts, MIT, © 2026 Nexu and Codex Slides contributors), condensed. Attribution and licence:
// docs/chat/CREDITS-OPEN-DESIGN.md.

import type { ChatMessage } from '../providers/types.js';
import { cutSlidesIn, DECK_LOOKS, joinSlides, lastSlidesIn, readSlides, SLIDES_LANG } from '../../../../shared/slideDeck.js';
import { replaceFence } from '../../../../shared/websitePage.js';
import { askedInAny, theirHindi, theirs } from './buildIntent.js';
import { instructionIn, makeIntent, requested } from './makeIntent.js';
import { fixTypos } from './typos.js';
import { textOf, withNewestOnly } from './websiteBuilder.js';

/** A turn about slides: new ones are asked for, or the chat already has some. */
export interface SlidesTurn {
  mode: 'new' | 'edit';
  /** The newest deck, when its answer stopped before the end of it. Only its rest has to be written (withWholeSlides). */
  cut?: string;
}

/** The answer size a slides turn's hold assumes; settlement records the real size (routes/chat.ts). */
export const SLIDES_HOLD_TOKENS = 4_000;

/** Not a deck of cards. The look back waits for the word: blank space is not looked back through from every blank. */
const CARDS = "(?=deck)(?<!\\b(?:flash ?cards?|anki|quizlet|commander|edh|mtg|magic|yu-?gi-?oh!?|pok[eé]mon|tarot|playing cards?|card game)\\s+)";
/** "a deck for the board", not the one behind a house, and not one of cards. */
const DECK = `${CARDS}decks?(?=\\s*(?:$|[.,!?;:\\n]|(?:about|covering|explaining|presenting|please|with|from|(?:on|for)(?!\\s+(?:(?:the|my|our|an?)\\s+)?(?:back|front|side|house|home|garden|yard|backyard|patio|pool|roof|cabin|boat|hot tub)\\b))\\b))`;
const DECKS = `slides(?!\\s*\\d)|(?:slide|pitch|sales|investor|board|keynote|presentation) ?decks?|${DECK}|slide ?shows?|presentations?|power ?points?(?: presentations?)?|pptx?|google slides|keynotes?|(?:one|two|three|single|\\d{1,2})[- ]slide (?:summar(?:y|ies)|overviews?|versions?|recaps?|updates?|pitch(?:es)?)`;
/** One slide, where the word is not half of another: "a slide about tides", not "the slide button". */
const ONE_SLIDE = 'slide(?=\\s*(?:$|[.,!?;:\\n]|(?:about|on|for|that|with|covering|explaining|showing|from|and|please)\\b))';
// "a presentation script", "a slide rule"
const NOT_SLIDES =
  'scripts?|speech(?:es)?|skills?|tips?|titles?|names?|rules?|calculators?|scanners?|remotes?|clickers?|reviews?|checklists?|agendas?|invitations?|emails?|components?|transitions?|animations?|layers?|software|projects?(?! (?:about|on))';

const SLIDES = makeIntent(`${DECKS}|${ONE_SLIDE}`, NOT_SLIDES);
const WHOLE_DECK = makeIntent(DECKS, NOT_SLIDES);
/** "Slides about bees", "10 slides on tea", "I need slides for Friday": no verb that makes, or no article. */
const NAMED = new RegExp(`(?:^\\s*(?:please\\s+)?|\\b(?:(?:i|we) (?:need|want)|give me|do(?: me)?)\\s+)(?:(?:an?|some|a few|\\d{1,2})\\s+)?(?:${DECKS})\\s+(?:about|on|for|covering|explaining)\\b[^?]*$`, 'iu');

/** "Summarize this document as slides", "put the numbers into a deck", "a lecture about gravity in 8 slides", and not "a
 *  list of things to put in a presentation" or "I will present in 5 slides". */
const AS_SLIDES = new RegExp(
  `(?:(?<!\\b(?:i|we|they|he|she)\\s(?:will|must|can|have to|had to)\\s)\\b(?:summari[sz]e|make|write|create|present|explain|give|show|teach)\\b[^.!?\\n]{0,120}\\b(?:as\\s+(?:(?:an?|some|\\d{1,2})\\s+)?(?:short\\s+)?(?:${DECKS})|in\\s+(?:\\d{1,2}\\s+)?slides)|` +
    `(?<!\\b(?:things?|stuff|items?|points?|topics?|what)\\s(?:(?:i|we|you|to|should|can)\\s){1,2})\\bput\\b[^.!?\\n]{0,120}\\b(?:as|in(?:to)?)\\s+(?:(?:an?|some|\\d{1,2})\\s+)?(?:short\\s+)?(?:${DECKS}))(?!\\p{L}|\\.\\p{L}|\\s*\\d|\\s+(?:modes?|view|${NOT_SLIDES})\\b)`,
  'giu'
);
const asSlides = (text: string): boolean => requested(instructionIn(text), AS_SLIDES, true);

// The same in other languages: with the verbs of buildIntent.ts, and where words are not spaced or end in many ways,
// a word for slides and one for making them in the same sentence.
/** Several slides, or all of them. */
const THEIR_SLIDES = 'diapositivas|diapositives|diapos|folien|slides';
const THEIR_WHOLE = `presentaci(?:[óo]n|ones)|pr[ée]sentations?|diaporamas?|(?:power-?point-?)?pr[äa]e?sentation(?:en)?|pr[äa]e?sis?|pr(?:ä|ae)se|apresenta[çc](?:[ãa]o|[õo]es)|presentazion[ei]|power ?points?|pptx?|${THEIR_SLIDES}`;
/** "Zur Präsentation", "dessa apresentação": something is made about one there is. */
const THEIR_DECK = `(?<!(?<!\\p{L})(?:zu[mr]|beim|im|d?ess[ae]s?|dest[ae]s?|ness[ae]s?|nella|alla|diese[rnm]?|cette|ces|est[ae]s?|quest[ae])\\s)(?:${THEIR_WHOLE}|diapositiva|diapositive|diapo|slide)`;
const THEIR_DECKS = [
  ...theirs(THEIR_DECK),
  // "Prépare une présentation", "fais des diapositives": what is said of slides and not of a page.
  new RegExp(
    `(?<!\\p{L})(?:pr[ée]pare[rz]?|prep[áa]ra(?:me|mi|r)?|bereite|fais|faites|faire|cr[ée]e[rz]?)(?:[- ](?:moi|nous|mir|uns))?\\s+(?:un[ae]?|uma|une|eine|des|unas|umas|delle)\\s+(?:(?!d(?:e|u|es|el|i|a|o)\\s)\\p{L}+\\s+)?(?:${THEIR_DECK})(?!\\p{L})`,
    'iu'
  ),
  // "Ich brauche Folien", "quero uns slides", "kannst du Folien zu Bienen machen": several, without an article.
  new RegExp(`(?<!\\p{L})(?:necesito|quiero|quisiera|brauche|m[öo]e?chte|il me faut|voglio|vorrei|mi servono|preciso de|quero|queria)\\s+(?:(?:unas|uns|umas|des|delle|einige|ein paar|\\d{1,2})\\s+)?(?:${THEIR_SLIDES}|(?<=delle\\s)slide)(?!\\p{L})`, 'iu'),
  new RegExp(`(?<!\\p{L})(?:kannst|k[öo]e?nntest|k[öo]e?nnen|bitte)\\s[^.!?\\n]{0,30}?(?:folien|slides)\\s[^.!?\\n]{0,60}(?:machen|erstellen|vorbereiten|entwerfen)(?!\\p{L})`, 'iu'),
  theirHindi('presentations?|slides?|power ?points?|pptx?')
];
/** "Präsentation über Bienen", "bitte 10 Folien zum Thema Bienen", as the whole request. */
const THEIR_NAMED = new RegExp(`^\\s*(?:(?:bitte|por favor|per favore)[\\s,]+)?(?:(?:un[ae]?|uma|eine|\\d{1,2})\\s+)?(?:${THEIR_DECK})\\s+(?:sobre|acerca de|sur|[üu]e?ber|zu[mr]?|su|sugli|sulla?|para|pour|f[üu]e?r|per)\\s[^?]*$`, 'iu');
/** "Escribe un código en Python para crear una presentación". */
const THEIR_CODE = /(?<!\p{L})(?:c[óo]digo|codice|code|skript|script|macro|python|vba)(?!\p{L})[^.!?\n]{0,40}\s(?:para|pour|per|que|qui|che|das|der|um|zum)\s/iu;
/** "Ich mache morgen eine Präsentation", "aprender a hacer una presentación": what they do themselves. */
const THEY_DO = /(?<!\p{L})(?:(?:ich|wir|je|nous)\s+(?:mache|machen|erstelle|erstellen|halte|halten|fais|faisons|cr[ée]e|cr[ée]ons|pr[ée]pare|pr[ée]parons)|aprender a|apprendre à|imparare a)(?!\p{L})[^,.!?;\n]*/giu;
const OTHER_SCRIPTS: readonly { deck: RegExp; make: RegExp; how: RegExp }[] = [
  { deck: /スライド|プレゼン|パワポ|パワーポイント/, make: /作っ(?!た)|作成|作り(?!方)|つくっ|つくり(?!方)|制作|用意し|(?:スライド|資料|プレゼン|パワポ)を(?:\d+枚)?(?:お願い|ください)/, how: /方法|作り方|どう/ },
  { deck: /幻灯片|幻燈片|演示文稿|简报|簡報|ppt/i, make: /(?:做(?!的)|制作|製作|生成|创建|創建|建立|准备|準備|写|寫|设计|設計)(?:(?!邮件|郵件|封信|代码|代碼|脚本|腳本)[^，。,]){0,24}(?:幻灯片|幻燈片|演示文稿|简报|簡報|ppt)/i, how: /怎么|怎麼|如何|方法|什么(?!是)|什麼(?!是)/ },
  { deck: /슬라이드|프레젠테이션|프리젠테이션|파워포인트|발표 ?자료|ppt/i, make: /만들|작성|제작|준비/, how: /어떻게|방법/ },
  // In the cases of what is made: "текст для презентации" is a text.
  { deck: /(?<!\p{L})(?:презентац[иі][юя]|слайды?(?!\p{L})|\d+ слайд)/iu, make: /(?<!\p{L})(?:с?дела|созда|подготов|сгенериру|нужн|зроб|створ|підготу|потрібн)/iu, how: /(?<!\p{L})(?:как|як|что такое|що таке)(?!\p{L})/iu },
  { deck: /عرض(?:ا|اً|ًا)? تقديمي|شرائح (?:عرض|عن|حول)|بوربوينت|باوربوينت/, make: /اصنع|[أإا]نشئ|اعمل|جه[ّ]?ز|[أا]عد|تعد لي|صم[ّ]?م|اكتب|[أا]ريد|[أا]حتاج/, how: /كيف|ما هو|ما هي/ },
  { deck: /מצגת|שקופיות|שקפים/, make: /תכי[ןנ]|הכ[ןי]|צור|תיצור|תעש|עש[הי]|תבנ|בנה|צריכ?ה?(?!\p{L})/u, how: /איך|כיצד|מה זה/ },
  { deck: /प्रेजेंटेशन|प्रेज़ेंटेशन|प्रस्तुति|स्लाइड|पीपीटी|पावरपॉइंट/, make: /बना|तैयार|चाहिए/, how: /कैसे|क्या है/ }
];
const asksInAnother = (text: string): boolean => {
  if (THEIR_CODE.test(text)) return false;
  if (askedInAny(text.replace(THEY_DO, ' '), THEIR_DECKS) || THEIR_NAMED.test(text)) return true;
  return text.split(/[。！？!?.؟\n]/).some((said) => OTHER_SCRIPTS.some((l) => l.deck.test(said) && l.make.test(said) && !l.how.test(said)));
};
/** "Una presentación sobre gatos", "Folien über Hunde", and not "una diapositiva sobre costes" or "noch Folien über Kosten". */
const THEIR_ANOTHER = new RegExp(
  `(?<!\\p{L})(?:un[ae]?|uma|eine|otr[ao]|nuev[ao]|autre|nouvelle|neue|nov[ao]|nuov[ao]|outr[ao]|altr[ao]|ek|nayi)\\s+(?:\\p{L}+\\s+){0,2}(?:${THEIR_WHOLE})(?!\\p{L})|` +
    `(?<!(?<!\\p{L})(?:(?:las|les|le|die|os|mehr|weitere|m[áa]s|otras|autres|altre|mais|outros)|noch(?:\\s\\S+)?)\\s)(?<!\\p{L})(?:${THEIR_SLIDES})\\s+(?:sobre|acerca de|sur|[üu]e?ber|zu[mr]?|su|sugli|sulla?)\\s`,
  'iu'
);
const ABOUT_ANYWHERE = /关于|關於|介绍|介紹|について|に関する|에 ?(?:대한|대해|관한)|(?<!\p{L})(?:об?|про|عن|حول|על)\s|के बारे में/u;
/** One slide of a deck, or the deck there is. */
const OF_THIS_ONE = /[一1几幾][页頁张張枚]|[这這][个個页頁]|この|한 ?장|하나|(?<!\p{L})(?:слайд|эт[уао]й?|цю)(?!\p{L})|(?<!\p{L})(?:ещ[её]|ще)\s+(?:\p{L}+\s+)?слайд|هذا|הזאת/u;
/** With a deck in the chat: one with a subject of its own. */
const anotherOfTheirs = (text: string): boolean => asksInAnother(text) && (THEIR_ANOTHER.test(text) || (ABOUT_ANYWHERE.test(text) && !OF_THIS_ONE.test(text)));

/** "Write Python code to create a presentation": they want the code. "Slides about Python code" are slides. */
const CODE = /\b(?:write|give me|create|make|generate|need)\b(?:(?!\b(?:slides?|decks?|presentations?|power ?points?|pptx?)\b)[^.!?\n]){0,40}\b(?:code|script|macro)\s+(?:to|that|which|for)\b/i;

/** The message asks for slides to be made (not how to make them, and not for something about a presentation). */
export const isSlidesIntent = (text: string): boolean =>
  !CODE.test(text) &&
  (SLIDES.wants(text) || ((NAMED.test(fixTypos(text)) || asSlides(text)) && !/^\s*(?:how|what|why|which|when|where|who|should|is|are|does)\b/i.test(text)) || asksInAnother(text));

const BARE_DECK = /(?<!\b(?:slide|pitch|sales|investor|board|keynote|presentation) )\bdecks?\b(?!\s+(?:about|covering|explaining|presenting|for)\b)/gi;
/** Nothing says slides but the word deck: beside a 3D design of a boat (tools/design3d.ts) it is the boat's. */
export const isOnlyADeck = (text: string): boolean => isSlidesIntent(text) && !isSlidesIntent(text.replace(BARE_DECK, 'part'));

/** "Make slides about tides" beside a deck about bees: a subject of its own, not "the slides" or "more slides". */
const OWN_SUBJECT = /\bslides\s+(?:about|on|covering)\b/i;
const THOSE_SLIDES = /\b(?:the|these|those|my|our|more|extra|additional)\s+(?:\w+\s+)?slides\b/i;

/** What this turn is, read from the conversation; null when no slides are involved. */
export const slidesTurnOf = (messages: ChatMessage[]): SlidesTurn | null => {
  const asked = textOf(messages.at(-1));
  const wants = isSlidesIntent(asked);
  const newest = messages.filter((m) => m.role === 'assistant').map(textOf).filter((text) => lastSlidesIn(text)).at(-1);
  if (!newest) return wants ? { mode: 'new' } : null;
  // "Make a slide about costs", "make some more slides": for the deck there is.
  const another = (WHOLE_DECK.another(asked) && !/\b(?:more|extra|additional) slides\b/i.test(asked)) || (OWN_SUBJECT.test(asked) && !THOSE_SLIDES.test(asked)) || anotherOfTheirs(asked) || (asSlides(asked) && !/\b(?:it|them|this|that|these|those|the (?:deck|slides|presentation))\b/i.test(asked));
  if (wants && another) return { mode: 'new' };
  const cut = cutSlidesIn(newest);
  return { mode: 'edit', ...(cut ? { cut: cut.code } : {}) };
};

/** An answer that carries the end of a deck that was cut, with the whole deck in its place. */
export const withWholeSlides = (answer: string, cut: string): string => {
  const rest = lastSlidesIn(answer);
  return rest ? replaceFence(answer, rest, `\`\`\`${SLIDES_LANG}\n${joinSlides(cut, rest.code).trimEnd()}${rest.closed ? '\n```' : ''}`) : answer;
};

/** Asked when an answer stopped at the length limit inside its slides. */
export const SLIDES_REST_REQUEST = `Your answer stopped at the length limit, inside the slides. Send only what is missing, in ONE \`\`\`${SLIDES_LANG} block without a theme: line: the slide that was cut, whole, and the ones after it up to the end, in few words. No introduction, nothing repeated.`;

/** Only the newest deck goes back to the model in full. */
export const withNewestSlidesOnly = (messages: ChatMessage[]): ChatMessage[] =>
  withNewestOnly(
    messages,
    (f) => f.lang === SLIDES_LANG,
    (f) => `[An earlier version of the slides${readSlides(f.code).slides[0]?.title ? ` "${readSlides(f.code).slides[0].title}"` : ''}, replaced by a newer one]`
  );

const KINDS: readonly { when: RegExp; how: string }[] = [
  { when: /\b(?:pitch|investors?|fund ?rais\w*|seed|series [a-d]|start-?up)\b/i, how: 'Pitch: lead with the pain and why now, tie the product to its traction, then the business model, what protects it, and the ask. Keep checked numbers apart from assumptions.' },
  { when: /\b(?:report|review|quarter\w*|monthly|weekly|kpis?|results?|retro\w*|board)\b/i, how: 'Report: the answer first. Then outcomes, evidence, problems, their causes, decisions and next steps. Exact periods and what each number measures; facts and interpretation never mixed.' },
  { when: /\b(?:proposal|client|plan|strategy|roadmap|project)\b/i, how: 'Proposal: from the situation to the goal, the approach, the steps, dates, owners, risks and a result that can be measured. Say what is assumed.' },
  { when: /\b(?:data|csv|spreadsheet|numbers|trends?|statistics|survey|analysis)\b/i, how: 'Data: the three to seven strongest findings, one a slide, each with the chart that fits its comparison and the finding as its title.' },
  { when: /\b(?:class|lesson|course|teach\w*|students?|training|workshop|onboarding|school|lecture)\b/i, how: 'Teaching: what they will be able to do, then one idea at a time with an example, a short exercise or question after each part, and a recap.' },
  { when: /\b(?:research|thesis|paper|study|academic|defen[cs]e|conference)\b/i, how: 'Research: the question, why it matters, the method, the evidence with its source, the limits, and what it adds.' },
  { when: /\b(?:sales|customers?|buyers?|product|launch|marketing|campaign|brand)\b/i, how: "Sales or launch: the audience's problem in their words, what changes for them, proof, a comparison, and one clear next step." }
];

const HOW_TO_WRITE = `The block is Markdown with a line of --- between slides. Write only words and numbers, the app does the layout:

\`\`\`${SLIDES_LANG}
theme: Editorial
# Two to six strong words
One line under them
---
statement: One sentence, alone on a slide full of colour.
Note: What the speaker says here.
---
## A title that says the point
- A short point with **one** strong word
---
## The number behind it
stat: 1,240 | what it counts, very large
---
## Sales doubled in a year
chart: bar
| Quarter | Sales ($K) |
| --- | --- |
| Q1 | 120 |
| Q2 | 240 |
- What the chart means
Source: where the numbers are from
---
## How it came to this
when: 1968 | What happened
when: 2019 | What happened next
---
## Two ways, side by side
### First
- Point
### Second
- Point
---
> A quote worth a slide of its own
Who said it
---
# The last word
What to do next
\`\`\`

- "# " is a full-page title: the cover, a new part, the end. "## " is every other slide.
- A slide holds one of these: points (or steps, 1. 2. 3.), 2 or 3 columns, one stat: or up to four, two to five when: moments, a chart, a table, a quote, a statement. Up to three short points may stand with it.
- chart: bar, line or pie, then a table: labels first (18 letters at most, longer ones are cut), then only numbers. Without a chart: line it stays a table, at most 5 columns and 8 rows.
- Pictures: only by an address you were given, on a line of their own: ![what it shows](picture:1a2b3c4d). Under "# " it fills the slide and may lose its edges; under "## " it stands whole beside the points.
- Never a \`\`\` line inside the block, it would end the deck: short code is \`inline code\`, one line a point.`;

const DECK_RULES = `DIRECT IT like an art director with a point of view.
- One idea that every slide carries further. 8 to 12 slides unless they said how many.
- A slide's title is its message in at most ten words: "Churn halved after the redesign", not "Churn". The titles alone tell the story.
- The fewer the words, the larger they are set. The cover is a poster: two to six words, a claim, a scene or a question, never the name of the topic. No agenda, no "Introduction", no "Thank you".
- One other slide is the moment they will retell, where the story turns: a statement: of at most eight words, one stat: alone with a value of a few letters ("42%", "3 in 4"), or a full picture. The slide after it is calm.
- Change the rhythm: a chart, then a quote, then a number. At most two statements, never two plain point slides in a row, four points a slide of twelve words each.
- Note: on most slides, two or three sentences to say, never the slide read out.

MAKE IT TRUE AND RICH
- First use any tool you have that makes the deck better: search the web, read pages, fetch real data, do the calculations. What you find goes in with a Source: line.
- With a tool that draws pictures, draw the cover: 16:9, one strong subject, the mood of the theme, no words in it. One more where words fail.
- Figures, quotes and anything recent come from the user or a tool. Without a tool, use only figures any textbook gives, and say after the deck that they come from memory and need checking. For a missing one write a placeholder such as [revenue 2025], and never chart it.
- Write in the user's language, but leave theme, Note, Source, stat, when, chart and statement before their colon in English.`;

/** What a change to the deck in the chat is answered with. */
const howToChange = (cut: string | undefined): string => {
  const block = `\`\`\`${SLIDES_LANG}`;
  if (cut === undefined) return `To change it, reply with one short sentence and the whole deck again in ONE ${block} block, with what they asked for changed and every other slide word for word as it was.`;
  const at = readSlides(cut).slides.at(-1)?.title;
  return `It was cut off before its end${at ? `, in the slide "${at}"` : ''}. To finish it (that is what "continue" means), reply with ONE ${block} block that holds only what is missing, without a theme: line: the slide that was cut, whole, and the ones after it up to the end. The app joins them to the slides before. For any other change send the whole deck again, theme: line included, a little shorter.`;
};

/** The instructions a slides turn adds to the system prompt. */
export const slidesGuidance = (turn: SlidesTurn, asked: string): string => {
  if (turn.mode === 'edit') {
    return `\n\nSLIDES IN THIS CHAT: the last \`\`\`${SLIDES_LANG} block above is a deck you wrote for the user, and the app shows it as slides they can download as a PowerPoint file. If their message is not about it, just answer them and leave the slides out.
${howToChange(turn.cut)} Themes: ${DECK_LOOKS.map((l) => l.name).join(', ')}. No tool or card makes the deck itself.
${HOW_TO_WRITE}

${DECK_RULES}`;
  }
  const kinds = KINDS.filter((k) => k.when.test(asked)).slice(0, 2);
  return `\n\nSLIDES: the user wants a slide deck. (If they only ask about presentations, or mean another deck or slide such as cards, a terrace or a microscope, answer that and ignore this.)
Make it now, without asking anything first. Write one short sentence, then the deck in ONE \`\`\`${SLIDES_LANG} block, then one or two more: which placeholders to fill and one change worth trying. The app shows designed slides with a button for the PowerPoint file, so do not explain the format. No tool makes the deck. The brevity rule of the chat is about your words, not the deck.
${HOW_TO_WRITE}

theme: is one of ${DECK_LOOKS.map((l) => `${l.name} (${l.suits})`).join('; ')}. Fit the subject and its mood. "size: 4:3" on a line of its own only when they ask for it.

${DECK_RULES}${kinds.length ? `\n\n${kinds.map((k) => k.how).join('\n')}` : ''}`;
};
