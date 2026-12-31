// What a message asks to have built: a web page, or something to play or use in the browser. No reading of a sentence is
// right every time, so every chat also knows where a page belongs (buildRule, websiteGuidance.ts); what is read here
// decides which rules, tools and hold a turn starts with.

import { HERE_IT_ENDS, instructionIn, makeIntent, requested } from './makeIntent.js';

/** "A clone of the Spotify home page": the name stands between the word and the thing. */
const CLONE_OF = '(?:clone|replica) of (?:(?:the|an?)\\s+)?(?:[\\p{L}\\p{N}.&-]+\\s+){1,3}?';

const PAGE = makeIntent(
  `${CLONE_OF}(?:web ?sites?|sites?|(?:home|landing|web) ?pages?)|` +
    '(?:web ?)?sites?|web ?pages?|(?:landing|home|sales|squeeze|splash|event|product|pricing|coming[- ]soon|link[- ]in[- ]bio)[- ]?pages?|micro ?sites?|portfolio (?:web ?)?(?:sites?|pages?)|(?:photography|designer|developer|artist|personal|online) portfolios?|(?:online|web|e[- ]?commerce) ?(?:stores?|shops?)|(?:web ?)?(?:site|page) (?:mock ?ups?|prototypes?|templates?|designs?|layouts?|demos?)|(?:landing|home) ?page (?:mock ?ups?|prototypes?|templates?|designs?|layouts?|demos?)|pages?(?=\\s+(?:that (?:explains?|shows?|lists?|teaches|lets)|where (?:i|you|we|people|users|visitors))\\b)'
);

/** Their names are requests by themselves: "make tetris". Of those that are also ordinary words, only "make snake" is one: "make a paper snake" is not. */
const GAME_NAMES =
  'tic[- ]?tac[- ]?toe|pac[- ]?man|tetris|pong|flappy ?bird|minesweeper|sudoku|solitaire|hangman|wordle|2048|space ?invaders|connect ?(?:4|four)|rock[- ]paper[- ]scissors|whac?k[- ]?a[- ]?mole|doodle ?jump|simon says|battleships?|pinball|brick ?breaker|(?<=\\b(?:make|build|create|code|program|write|clone|recreate|remake|me|us|for|of|play|classic)\\s)(?:snake|breakout|asteroids|checkers|chess)';
const LOOKED_THROUGH = 'worlds?|scenes?|globes?|solar systems?|galax(?:y|ies)|universe|planets?|earth|landscapes?|terrains?|rooms?|galler(?:y|ies)|museums?|cit(?:y|ies)|mazes?|tours?|simulations?|visuali[sz]ations?|experiences?|animations?|clocks?|demos?|demonstrations?';
const APP = makeIntent(
  [
    '(?:video ?|mini ?|browser ?|web ?|arcade ?|board ?|card ?)?games?|platformers?|endless runners?|tower defen[cs]es?|shooter',
    `${CLONE_OF}apps?`,
    '(?:web ?|browser ?)?apps?|web ?applications?|(?:web ?|browser ?|game |app )(?:clones?|mock ?ups?|prototypes?|demos?|ui|interfaces?|screens?)',
    `(?:${GAME_NAMES}) (?:clones?|demos?)|(?:clone|copy|version|remake) of (?:${GAME_NAMES})`,
    GAME_NAMES,
    'calculators?|stop ?watch(?:es)?|(?:pomodoro |countdown |interval |workout |kitchen )?timers?|pomodoros?|metronomes?|(?:digital|analog(?:ue)?|flip|binary) clocks?|simulators?',
    '(?:unit|temperature|currency|file|length|roman numeral|time ?zone) converters?|(?:password|meme|palette|gradient|name|quote|excuse|maze|random \\p{L}+) generators?|(?:todo|task|habit|budget|expense|mood|workout|water|calorie|reading|sleep|study|savings?) trackers?',
    '(?:log ?in|sign ?(?:in|up)|user|chat|app|admin|interface) (?:interfaces?|screens?|forms?|pages?|ui|dashboards?)|(?:web|ui|dashboard|interface) (?:interfaces?|ui|dashboards?|mock ?ups?|prototypes?|demos?)',
    '(?:kanban|todo|drawing|paint(?:ing)?|sound|white) ?(?:boards?|pads?)|(?:drawing|paint(?:ing)?|pixel(?: art)?|text|code|markdown) (?:tools?|programs?|editors?)|colou?r pickers?|music players?|typing tests?|(?:aim|reaction|memory|brain) trainers?|drum (?:machines?|pads?|kits?)|synth(?:esi[sz]er)?s?|beat ?makers?',
    // Things to watch and touch.
    '(?:music |audio |sound )?visuali[sz]ers?|screen ?savers?|star ?fields?|particle (?:effects?|animations?|systems?|fountains?|playgrounds?)|firework (?:shows?|displays?)|fireworks (?:shows?|displays?|animations?)|virtual (?:pets?|pianos?|aquariums?|gardens?|museums?|galler(?:y|ies)|tours?|worlds?|escape rooms?|fireplaces?)',
    '(?:physics|particles?|gravity|flock(?:ing)?|fluid|solar system|orbit(?:al)?|pendulum|rocket|water|fire|traffic|flight|driving) simulations?',
    `(?:interactive|clickable|playable|explorable|immersive)\\s+(?:[\\p{L}\\p{N}-]+\\s+){0,3}?(?:${LOOKED_THROUGH}|pages?|stor(?:y|ies)|story ?books?|explainers?|posters?|cards?|invitations?|infographics?|timelines?|lessons?|art|artworks?|toys?|pianos?|keyboards?|periodic tables?|(?<!3-?d )models?|resumes?|cvs?|menus?)`,
    `(?:animated)\\s+(?:[\\p{L}\\p{N}-]+\\s+){0,3}?(?:${LOOKED_THROUGH}|pages?|cards?|greetings?|invitations?|backgrounds?|explainers?|infographics?|timelines?|stor(?:y|ies)|poems?|(?:love )?letters?|hearts?|fireworks)`,
    // A model of a thing ("a 3D model of a chess piece", "a 3D car") is no page: tools/design3d.ts builds those.
    `3-?d\\s+(?:[\\p{L}\\p{N}-]+\\s+){0,3}?(?:${LOOKED_THROUGH}|viewers?|ocean|forest)`,
    '(?:html5?|css|canvas|svg|web ?gl|three\\.?js) (?:animations?|demos?|effects?|art|scenes?|pages?|version|file|code)',
    '\\p{L}+(?=\\s[^.!?\\n]{0,80}\\b(?:i|we|you|people|users|kids|they|she|he) can play (?:online|here|in (?:the|my|a) browser|with (?:the|my) (?:keyboard|mouse))\\b)'
  ].join('|')
);
/** "A visualisation of the solar system I can fly through". Also "a chair I can rotate": see isOnlyHandled. */
const HANDLED = makeIntent('\\p{L}+(?=\\s[^.!?\\n]{0,80}\\b(?:i|we|you|people|users|kids|they|she|he) can (?:fly|click|drag|rotate|spin|zoom|steer|interact|poke)\\b)');

/** "Make me a small web …": a verb that builds, and nothing but plain words up to the thing. */
const plainly = (verbs: string): string =>
  `\\b(?:${verbs})(?:\\s+(?:me|us))?\\s+(?:an?|another)\\s+(?:(?:new|web|html|online|browser|small|simple|little|tiny|quick|basic|nice|cool|beautiful|personal|modern|free)\\s+){0,3}`;
/** "A page about bees for my report in Word": a sheet of paper. */
const ON_PAPER = '[^.!?\\n]*\\b(?:in|for|as|to) (?:(?:an?|my|our|the|this|microsoft|ms|google)\\s+){0,2}(?:word|docs?|documents?|pdf|reports?|essays?|notebook|books?(?! club)|magazine|newsletter)\\b';
const BLOG_OF = '(?:(?:travel|food|recipe|cooking|photo(?:graphy)?|fashion|tech|music|art|book|gaming|garden(?:ing)?|fitness|family|company|school)\\s+)?';
/** Words for things that are also written, drawn or held in the hand: only behind a verb that builds. "Write a page about
 *  my childhood" and "create a blog about yoga" ask for text. */
const PLAIN_PAGE = new RegExp(
  `${plainly('make|build|design|create|code|set ?up')}(?:page\\s+about\\b(?!${ON_PAPER})|${BLOG_OF}blog(?!\\s+(?:about|on)\\b)${HERE_IT_ENDS})|${plainly('build|design|code|set ?up')}${BLOG_OF}blog\\s+(?:about|on)\\b`,
  'giu'
);
const PLAIN_TOOL = new RegExp(`${plainly('make|build|create|code|program|develop')}tool\\s+(?:to|that|which|for|where)\\b`, 'giu');
/** "Website for my nail salon", as the whole message. */
const BARE_PAGE = /^\s*(?:(?:please|pls|ok|okay|hey|hi|now)\b[\s,]*)*(?:web ?site|web ?page|landing ?page|home ?page|online (?:store|shop))\s+(?:for|about(?!\s+(?:page|section)\b))\s[^?]*$/i;
/** "Website for learning Spanish", "online store for shoes near me": they look for one. "Landing page for my startup does not convert": they have one. */
const NOT_BARE =
  /^[^,.;:\n]{0,40}?\bfor\s+(?:sale|free|cheap\w*|(?:learn|check|find|search|look|watch|download|stream|buy|book|compar|convert|translat|read|play|edit|mak|creat|study|practi[cs])ing)\b|\bnear (?:me|here|by)\b|\bfor (?:my|our|the|this|your)\s+(?:(?!(?:that|which|who|where|called|named)\b)[\p{L}\p{N}'’-]+\s+){1,5}(?:is|are|was|isn['’]?t|does|doesn['’]?t|has|needs|looks|won['’]?t|keeps)\b/iu;
/** "Tetris in html", "snake game in javascript", as the whole message. */
const IN_HTML = new RegExp(
  `^\\s*(?:(?:an?|simple|basic|classic|small|full|complete|working|playable)\\s+){0,3}(?:${GAME_NAMES}|snake|calculator|(?:(?!(?:my|your|our|the|this|that)\\b)\\p{L}+\\s+){0,2}game)\\s+(?:in|with|using)\\s+(?:(?:plain|pure|vanilla|just|one|a|single)\\s+){0,2}(?:html5?|css|javascript|js|canvas)(?![\\p{L}\\p{N}])[^?]*$`,
  'iu'
);
const isPlainPage = (said: string): boolean => (BARE_PAGE.test(said) && !NOT_BARE.test(said)) || requested(said, PLAIN_PAGE, true);
const isPlainApp = (said: string): boolean => requested(said, PLAIN_TOOL, true) || (IN_HTML.test(said) && !ASKS_ABOUT.test(said));

/** "Write the code for a Pac-Man game", "give me html for a calculator": the thing comes after the word code. */
const CODE_FOR = new RegExp(`\\b(?:write|give|make|create|generate|build|show|need|want)\\b(?:(?!\\b(?:tests?|reviews?|comments?|docs?)\\b)[^.!?\\n]){0,80}?\\b(?:code|html|css|javascript)\\b[^.!?\\n]{0,90}?\\b(?:games?|web ?apps?|(?:web|landing|home) ?pages?|web ?sites?|calculators?|${GAME_NAMES})(?![\\p{L}\\p{N}])`, 'iu');
/** "Give me an HTML version", "I need the .html file", and not "a pdf from this html file". */
const HTML_FILE = /\b(?:give|send|make|create|generate|need|want|get|show|convert|turn)\b(?:[^.!?\n]{0,60}?\b(?:in)?to)?(?:\s+(?:me|us|it|this|that|the|an?|my|as|in|one|single|full|complete|whole|working|just|only|also|please)){0,6}[\s.]{1,3}html (?:version|file|page|code)\b(?!\s+(?:in)?to\b|\s+\p{L}+er\b)/iu;
/** "A website to play the snake game": the page is the game. */
const PLAYED = new RegExp(`\\bplay(?:able|ed|ing)?\\b[^.!?\\n]{0,60}\\b(?:games?|${GAME_NAMES})\\b`, 'i');
/** "Mockup of a banking app". */
const MOCKUP = /\b(?:build|make|create|design|code|draft|need|want|give me|show me)\b[^.!?\n]{0,30}\b(?:mock ?ups?|prototypes?|wireframes?) (?:of|for)\b[^.!?\n]{0,60}\b(?:apps?|(?:web ?)?sites?|pages?|screens?|interfaces?|dashboards?)\b/i;
const ASKS_ABOUT = /^\s*(?:how|why|what|which|where|who|when|is|are|does|do|did|explain)\b|\bhow (?:do|to|can|would)\b/i;

/** They look for one that exists. */
const LOOKING = /\b(?:recommend\w*|suggest(?:ion|ions)?|which (?:one|app|game)|is there|are there|any ideas)\b|\b(?:need|want|give me|find|know|some)\b(?:\s+\p{L}+){0,2}\s+(?:good|best|top|popular|decent) (?:apps?|games?)\b|\b(?:need|want) (?:games|apps)\b|\bsome (?:\p{L}+ )?(?:games|apps)\b/iu;
/** Games people play together in a room, not on a screen. */
const NO_SCREEN = /\b(?:drinking|party|ice-?breaker|camp(?:fire|ing)?|playground|outdoor|car|road ?trip|classroom) games?\b|\bmake up\b|\b(?:in|for) (?:the|a|our) (?:car|pub|classroom|garden|backyard|playground)\b/i;

const LANGUAGES = 'python|pygame|java|kotlin|swift|swiftui|c\\+\\+|c#|unity|unreal|godot|rust|golang|go|flutter|react(?: native)?|vue|svelte|angular|next\\.?js|django|flask|laravel|php|rails|wordpress|lua|roblox|scratch|bash|excel|(?:google )?sheets?|notion|ios|android|arduino|minecraft|ps[45]|playstation|xbox|switch|steam|vr|the terminal';
/** Another language or platform was named: that is what they want, not a page. "From scratch" and "balls that react to the mouse" name none. */
const ELSEWHERE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:pygame|kotlin|swiftui|c\\+\\+|c#|godot|golang|flutter|react native|svelte|angular|next\\.?js|django|laravel|wordpress|roblox|arduino|discord bot)(?![\\p{L}\\p{N}])` +
    `|\\b(?:in|with|using|via|on|for|as) (?:an? |the |my )?(?:${LANGUAGES})(?![\\p{L}\\p{N}])(?!-)|(?<![\\p{L}\\p{N}])(?:${LANGUAGES}) (?!style|like|inspired|themed)(?:[\\p{L}]+ )?(?:games?|apps?|code|scripts?|components?|widgets?|projects?|programs?|websites?|sites?|templates?)\\b`,
  'iu'
);

// ── The same request in other languages ──────────────────────────────────────
// Spanish, French, German, Portuguese, Italian, and Hindi in Latin letters.

const word = (source: string): string => `(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])`;
const THEIR_MAKES = [
  'haz(?:me|nos)?|hacer(?:me)?|hagas|h[áa]game|crea(?:r|rme)?|cr[ée]ame|constru(?:ye|ir|yeme)|constr[úu]yeme|dise[ñn]a(?:r|me)?|dis[ée][ñn]ame|genera(?:r|me)?|gen[ée]rame|programa(?:r|me)?|progr[áa]mame|desarrolla(?:r)?',
  'fais|fait(?=[- ]moi)|faites|faire|cr[ée]e|cr[ée]er|cr[ée]ez|construis|construire|con[çc]ois|concevoir|g[ée]n[èe]re|g[ée]n[ée]rer|coder?(?=-moi| une? )|programmer?(?=-moi| une? )|d[ée]velopper?',
  'erstell(?:e|en|st)?|mach(?:e|en|st)?|bau(?:e|en|st)?|programmier(?:e|en|st)?|entwickel?n?|entwickle|entwirf|entwerfen|generier(?:e|en)?|schreib(?:e|en)?',
  'faz(?:er|es)?|fa[çc]a|cri(?:a|e|ar)|constru(?:a|ir)|desenvolv(?:a|er)|ger(?:a|e|ar)|programe',
  'fammi|fai|fare(?= un)|crea(?:mi|re)|costrui(?:sci|scimi|re)|genera(?:mi|re)|svilupp(?:a|are)|programma(?:mi)?|progetta(?:mi)?|realizza(?:mi)?'
].join('|');
const THEIR_WANTS = 'quiero|necesito|quisiera|me gustar[íi]a|je (?:veux|voudrais)|j[\'’]aimerais|j[\'’]ai besoin d|il me faut|ich (?:brauche|m[öo]e?chte|will|h[äa]e?tte gern)|preciso de|quero|queria|gostaria de|voglio|vorrei|ho bisogno di|mi serve';
const THEIR_A = "un[ae]?|uno|uma?|eine?n?";
const THEIR_NEW = `${THEIR_A}|ek|otr[oa]|nuev[oa]|autre|nouve(?:au|lle)|neue[ns]?|nov[oa]|nuov[oa]|outr[oa]`;
/** Nothing here hands the verb to another object: "crea un logo para mi app". */
const THEIR_BETWEEN =
  "(?:[\\s'’-]+(?!(?:para|por|sobre|del?|con|en|que|pour|sur|des?|du|avec|dans|f[üu]e?r|[üu]e?ber|von|mit|auf|zu[mr]?|em|com|d[oa]s?|per|su|di|della|d[ae][rsm]|die|jugar|jouer|spielen|jogar|giocare)(?![\\p{L}]))[\\p{L}\\p{N}]+){0,4}?";
const THEIR_PAGE =
  "p[áa]ginas? web|sitios?(?: web)?|web|sites?(?: (?:web|internet|vitrine))?|pages? web|sito(?: web| internet)?|pagina web|web-?seiten?|internetseiten?|homepage|landing(?: ?page)?|web ?sites?|web ?pages?|tienda online|boutique en ligne|online-?shop|loja (?:virtual|online)|negozio online|p[áa]gina(?=\\s+(?:de aterrizaje|interactiva|interativa|para)\\b)";
const THEIR_APP =
  '(?:mini-?)?(?:juegos?|jueguito|jeux?|jogos?|joguinho|gioc(?:o|hi|hino))|(?!beispiel)\\p{L}*spiele?|games?|apps?|aplicaci[óo]n|aplica[çc][ãa]o|aplicativo|applicazione|application|appli|anwendung|calculadora|calculatrice|calcolatrice|(?:taschen)?rechner|cron[ôóo]metro|chronom[èe]tre|stoppuhr|temporizador|minuteur|simulador|simulateur|simulatore|calculator';
const HINDI_THING = 'web ?sites?|web ?pages?|sites?|pages?|games?|khel|apps?|calculator';
const HINDI_MAKE = 'ba?na(?:o|na|ni|do|de|den|dein|dijiye|iye|ke|kar|wa|wao)?|ba?naa+o|chahi?ye|chaiye';
const HOW_IN_ANY = /(?<!\p{L})(?:c[óo]mo|qu[ée] es|cu[áa]nto|cu[áa]l(?:es)?|por qu[eé]|d[óo]nde|comment|pourquoi|combien|quel(?:le)?s?|qu['’]est|wie|warum|wieso|was ist|welche\p{L}*|quanto|onde|qual|come|perch[ée]|quale|dove|kaise|kaisi|kyu|kyun|kya hai|kitna|tarika|no quiero|kein\p{L}*)(?!\p{L})/iu;

/** Someone asks for that thing in one of these languages. */
export const theirs = (thing: string): RegExp[] => [
  new RegExp(`${word(THEIR_MAKES)}${THEIR_BETWEEN}[\\s'’-]+${word(thing)}`, 'iu'),
  new RegExp(`(?<!\\p{L})(?:${THEIR_WANTS})[\\s'’]+(?:${THEIR_A})(?!\\p{L})${THEIR_BETWEEN}[\\s-]+${word(thing)}`, 'iu'),
  // "Kannst du mir eine Webseite erstellen", "crear" and "banao" at the end.
  new RegExp(`${word(THEIR_A)}${THEIR_BETWEEN}[\\s-]+${word(thing)}[^.!?\\n]{0,60}\\s(?:erstellen|machen|bauen|programmieren|entwickeln|entwerfen|generieren)(?!\\p{L})`, 'iu')
];
/** The same in Hindi: the word for the thing, before or after the word for making it, is group 1 or 2. */
export const theirHindi = (thing: string): RegExp =>
  new RegExp(`(?<!\\p{L})(${thing})(?!\\p{L})[^.!?\\n]{0,60}?\\s(?:${HINDI_MAKE})(?!\\p{L})|(?<!\\p{L})(?:${HINDI_MAKE})\\s(?:[\\p{L}]+\\s){0,3}?(${thing})(?!\\p{L})`, 'iu');
const THEIR_PAGES = theirs(THEIR_PAGE);
const THEIR_APPS = theirs(THEIR_APP);
const HINDI = theirHindi(HINDI_THING);
const THEIR_ANOTHER = new RegExp(`${word(THEIR_NEW)}${THEIR_BETWEEN}[\\s'’-]+(?:${word(THEIR_PAGE)}|${word(THEIR_APP)})`, 'iu');

/** One of the patterns stands in the text, with no question word before it: "cómo hacer una página web" asks how. */
export const askedInAny = (said: string, patterns: RegExp[]): boolean =>
  patterns.some((p) => {
    const m = p.exec(said);
    return Boolean(m) && !HOW_IN_ANY.test(said.slice(0, m!.index));
  });
const hindiThing = (said: string): string => {
  const m = HINDI.exec(said);
  return m && !HOW_IN_ANY.test(said) ? (m[1] ?? m[2]).toLowerCase() : '';
};

/** The message asks for a web page to be built (not how to build one, and not for something about a website). */
export const isWebsiteIntent = (text: string): boolean => {
  const said = instructionIn(text);
  if (ELSEWHERE.test(said)) return false;
  return PAGE.wants(text) || isPlainPage(said) || askedInAny(text, THEIR_PAGES) || /^(?:web|site|page)/.test(hindiThing(text));
};

const readsAsApp = (text: string, handled: boolean): boolean => {
  const said = instructionIn(text);
  if (ELSEWHERE.test(said) || LOOKING.test(said) || NO_SCREEN.test(said)) return false;
  if (handled && HANDLED.wants(text)) return true;
  if (APP.wants(text) || isPlainApp(said) || (PLAYED.test(said) && PAGE.wants(text))) return true;
  if (askedInAny(text, THEIR_APPS) || /^(?:game|khel|app|calc)/.test(hindiThing(text))) return true;
  return (CODE_FOR.test(said) || HTML_FILE.test(said) || MOCKUP.test(said)) && !ASKS_ABOUT.test(said);
};

/** The message asks for something to play or use that runs in a browser. */
export const isAppIntent = (text: string): boolean => readsAsApp(text, true);

/** Nothing says page or app but that they can turn, fly or click it: in a design turn (tools/design3d.ts) it is the object. */
export const isOnlyHandled = (text: string): boolean => isAppIntent(text) && !readsAsApp(text, false) && !isWebsiteIntent(text);

// ── In a chat that has a page ────────────────────────────────────────────────

/** "Make it a harder game", "turn this into a mobile app", "a login page for the site": about the page there is. "Turn this
 *  CV into a website" and "a landing page for my app" are not. */
const ABOUT_IT =
  /\b(?:make|turn|change|convert|transform|rework|rebuild|redesign|redo|improve|fix|update)\s+(?:it|them|(?:this|that|the|my)(?:\s+(?:whole|same|current))?(?:\s+(?:game|page|site|web ?site|web ?page|app|one|design))?(?=\s+(?:into|to|an?|look|feel|work|run|more|less|better)\b|\s*(?:$|[.,!?])))|\b(?:pages?|screens?|forms?) (?:for|on|to|in) (?:the|this) (?:web ?)?site\b/i;
/** "A timer in the game", "a boss for each level": where a part of the page goes. */
const PLACE_IN_IT = /\b(?:in|on|inside|behind) (?:the|this|my|each|every) (?:game|page|(?:web ?)?site|app|level|screen)\b|\bfor (?:each|every) (?:level|page|screen|round)\b/i;
/** A request in its pieces: the thing, then what it should have. */
export const piecesOf = (said: string): string[] => said.split(/[,.;:\n]|\s(?=(?:with|that|which|where|and|but|so|using|including)\s)/).filter((p) => p.trim());
/** The thing goes into the page there is. "A quiz app with a timer on every page" has its own pages. */
const isPartOfIt = (said: string): boolean => {
  if (!PLACE_IN_IT.test(said)) return false;
  const pieces = piecesOf(said);
  const thing = pieces.findIndex((p) => isAppIntent(p) || isWebsiteIntent(p));
  return pieces.slice(0, thing + 1).some((p) => PLACE_IN_IT.test(p)) || thing < 0;
};
/** Words they want worked on came along: "turn this into a website: …" is about those. */
const MATERIAL = /^[^\n:]{0,200}[:\n][\s\S]{300,}/;
const TROUBLE =
  /\b(?:errors?|bugs?|buggy|crash(?:es|ed|ing)?|broken|glitch\w*|freez\w+|frozen|stuck|nothing happens|stopped working|not working|(?:does|do|did|is|are|was|can)(?:n['’]?t| not) (?:work|load|start|open|move|show|respond|run|do)\w*|won['’]?t (?:work|load|start|open|move|show|respond|run|do)\w*)\b/i;
const ONE_MORE = /\b(?:another|new|second|separate|different)\b/i;

/** With a page in the chat: the message asks for one more, not for a change to that one. */
export const asksForAnother = (text: string): boolean => {
  if (!isAppIntent(text) && !isWebsiteIntent(text)) return false;
  const said = instructionIn(text);
  if ((ABOUT_IT.test(said) || isPartOfIt(said)) && !MATERIAL.test(text)) return false;
  if (TROUBLE.test(said) && !ONE_MORE.test(said)) return false;
  return PAGE.another(text) || APP.another(text) || HANDLED.another(text) || isPlainPage(said) || isPlainApp(said) || THEIR_ANOTHER.test(text) || Boolean(hindiThing(text));
};

/** An earlier version by its name: "the old design", "my first version". Not "my old high score". */
const OLD = '(?:the|my|your|that)\\s+(?:very\\s+)?(?:old|older|last|previous|earlier|first|original)\\s+(?:[\\w-]+\\s+)?';
const OLD_LOOK = `(?:${OLD}(?:version|design|look|layout|theme|style)|the original|version (?:1|one))`;
const OLD_ONE = `(?:${OLD_LOOK}|${OLD}(?:one|page|game|web ?site|site))`;
const TO_OLD_ONE = `(?:to\\s+(?:${OLD_ONE}|the (?:[\\w-]+\\s+){0,2}version)|(?:one|a|two|2) (?:versions?|steps?)|one)`;
const IT = `(?:it|that|this|them|everything|${OLD_ONE})`;
const AS_IT_WAS = '(?:(?:to|into|like|as)\\s+)?(?:how|the way|what|as)\\s+(?:(?:it|that|this|everything)\\s+(?:was|were|looked|used to be)|(?:we|i|you) had)(?:\\s+before)?';
const CLAUSE_ENDS = '(?=\\s*(?:$|[.,!?;:)\\n]|(?:please|pls|plz|now|again|instead|for me|thanks|thank you|because|cause|than|though)\\b))';
const REQUEST_ENDS = '(?=\\s*(?:$|[.,!?;:)\\n]|(?:please|pls|plz|now|again|instead|for me|thanks|thank you|because|cause|than|though|and|but|then)\\b))';
/** After a version by its name more may be said about it: "the old one with the green header". */
const VERSION_ENDS = `(?:${REQUEST_ENDS}|(?=\\s+(?:before|with|without|from|where|that|you|we|i)\\b))`;
/** Such a request begins a sentence, follows a short remark ("too loud, undo it") or a "please". */
const BEGINS =
  "(?<=(?:(?:^|[.!?\\n])\\s*(?:[^.!?\\n]{0,60}(?:[,;:]|\\s[-–—])\\s*)?|\\b(?:(?:can|could|would) (?:you|u)|please|pls|plz)\\s+)(?:(?:please|pls|can|could|you|we|u|let['’]?s|i want|to|just|ok|okay|no|nope|oops|ugh|wait|sorry|hmm|actually|and|now|so|then)\\s+)*)";
/** "Undo that", "go back to the first one", "I liked the old version better": what comes back is a version or the change
 *  itself. "Give the player his lives back" and "undo the move when I press Z" are changes like any other. */
// Every look back over blank space stands behind a look ahead for its word: a message of blank lines would otherwise be
// looked back through from each of them.
const GO_BACK = new RegExp(
  [
    `(?=undo|re|roll|go|take|switch|change|swap|back)${BEGINS}(?:` +
      [
        `(?:undo(?!\\s*(?:,|/|&|and\\b)\\s*redo\\b)|revert|restore|roll ?back|(?:go|revert) back)${CLAUSE_ENDS}`,
        `(?:undo|revert|restore|roll ?back)\\s+(?:to\\s+)?(?:${IT}|(?:(?:the|my|your|that|this|those|these|all|last|latest|previous|two|three|few|\\d)\\s+){0,4}(?:change|edit|update|request|step|bit|tweak)s?|(?:it )?all(?: of (?:it|that|this))?|what you (?:just )?did)` +
          `(?:\\s+back)?(?:\\s+(?:${AS_IT_WAS}|${TO_OLD_ONE}|(?:that )?(?:you|we|i) (?:just )?(?:made|did|asked for)))?${REQUEST_ENDS}`,
        `(?:(?:go|roll|revert|switch|change|swap)\\s?back|back|return|reset|revert|restore)\\s+(?:${AS_IT_WAS}${REQUEST_ENDS}|${TO_OLD_ONE}${VERSION_ENDS}|to before\\b)`,
        `take (?:it|that) back${REQUEST_ENDS}`
      ].join('|') +
      ')',
    '^\\W*(?:please\\s+)?(?:switch|change|swap) back(?:\\s+please)?\\W*$',
    `\\b(?:put|change|turn|switch|swap|bring|give|want|get|have)\\s+(?:(?:me|us)\\s+)?(?:${IT}\\s+back|back\\s+${IT})(?:\\s+(?:${AS_IT_WAS}|${TO_OLD_ONE}))?${REQUEST_ENDS}`,
    `\\bback\\s+(?:${AS_IT_WAS}${REQUEST_ENDS}|(?:to\\s+)?${OLD_LOOK}${VERSION_ENDS})`,
    // "The original was better", not "the original price should look better".
    `(?=first|original|old|previous|earlier|last|the )(?<!\\b(?:make|get)\\s+(?:the|my|your)\\s+)\\b(?:(?:first|original|old|older|previous|earlier|last) (?:one|version|design|look|layout)|the original(?=\\s+(?:was|is|looked|looks|better|more|back|again)\\b))\\b(?:(?!\\b(?:should|must|needs?|could|can|to)\\b)[^.,;!?\\n]){0,40}\\b(?:back|better|more|nicer|again)\\b${REQUEST_ENDS}`,
    `\\b(?:better|nicer) before${REQUEST_ENDS}`,
    `\\bmake (?:it|this|that|everything) ${AS_IT_WAS}${REQUEST_ENDS}`,
    `\\b(?:liked?|prefer(?:red)?|use|(?:show|give) me|keep|want)\\b[^.!?\\n]{0,30}\\b(?:(?:how|as) it was${REQUEST_ENDS}|(?:first|original|old|older|previous|earlier) (?:one${VERSION_ENDS}|(?:version|design|look|layout)\\b(?!\\s+(?:of|to|for(?! (?:now|me)\\b))\\b)))`,
    '(?=how|as|like)(?<!\\b(?:to|that) shows?\\s+)\\b(?:how|as|like) it was before\\b(?! and after\\b)'
  ].join('|'),
  'gi'
);
/** What the page itself does: "when the ball leaves the screen, bring it back", "after the last question, return to the
 *  first page", "buttons for clear, undo and save". */
const IN_THE_PAGE =
  /\b(?:when(?:ever)?(?!\s+(?:it|that|this|everything)\s+(?:was|looked|had)\b)|once|until|(?:each|every) time|if(?!\s+(?:possible|(?:you|u|we)\s+(?:can|could))\b))\b|\b(?:after|on|at)\b.*\b(?:first|last|previous) (?:page|web ?site|site)$|\b(?:buttons?|controls?|toolbar|shortcuts?|keys?|icons?|options?|toggles?|links?)(?:\s*:|\s+(?:for|to|like|such as|(?:that|which)(?!\s+(?:you|i|we)\b))\b)/i;
export const asksToGoBack = (text: string): 'first' | 'before' | null => {
  const said = instructionIn(text);
  const back = [...said.matchAll(GO_BACK)].filter((m) => !IN_THE_PAGE.test(said.slice(0, m.index).split(/[.!?\n]/).at(-1) + m[0]));
  if (!back.length) return null;
  // Only the words for what comes back say how far: "undo that, the first level is too hard" is one step.
  return back.some((m) => /\b(?:first|original|version (?:1|one))\b/i.test(m[0])) ? 'first' : 'before';
};

// ── Scripts from elsewhere ───────────────────────────────────────────────────

const LIBRARIES =
  'chart\\.?js|d3(?:\\.?js)?|jquery|bootstrap|tailwind(?:css)?|p5(?:\\.?js)?|phaser|gsap|anime\\.?js|pixi(?:\\.?js)?|babylon(?:\\.?js)?|alpine\\.?js|htmx|leaflet|mapbox|lodash|axios|firebase|supabase|socket\\.?io|tensorflow(?:\\.?js)?|ml5|mathjax|katex|highlight\\.?js|prism\\.?js|plotly|echarts|highcharts|matter\\.?js|howler(?:\\.?js)?|tone\\.?js|font ?awesome|swiper\\.?js|aos\\.?js|react|vue|svelte|angular|next\\.?js|ember|backbone|jinja2?|handlebars|nunjucks|ejs|django|flask|laravel|php|shopify|wordpress|webflow|squarespace|wix';
/** The message names a library, a CDN, an analytics tag, separate files or a framework's template: a script from elsewhere is then what they want. */
const OUTSIDE = new RegExp(
  [
    `(?<![\\p{L}\\p{N}])(?!(?:react|flask|ember|backbone|leaflet)(?![\\p{L}\\p{N}])(?!\\s+(?:apps?|components?|sites?|websites?|templates?|native|router|map)))(?:${LIBRARIES})(?![\\p{L}\\p{N}])`,
    '\\b(?:in|with|using|use|via) (?:react|flask|ember|backbone|leaflet)\\b',
    '\\bcdns?\\b|\\bnpm\\b|\\bunpkg\\b|\\bjsdelivr\\b|<script\\b',
    '\\b(?:analytics|gtag|google tag|tag manager|hotjar|plausible|mixpanel|adsense|(?:meta|facebook|tracking) pixel|recaptcha|stripe (?:checkout|button|payments?|js)|paypal button)\\b',
    '\\b(?:js|javascript|css|charting|animation|external|third[- ]party|ui|component|icon)\\s+(?:librar(?:y|ies)|frameworks?|packages?|scripts?)\\b|\\b(?:use|using|with|import|load|include) (?:an?|any|the|some) (?:librar(?:y|ies)|frameworks?)\\b',
    '\\b(?:separate|different|multiple|individual|own|two|three|3) (?:\\p{L}+ )?files?\\b|\\b(?:script|app|main|index|game)\\.js\\b|\\bstyles?\\.css\\b|\\b(?:html|css|js|javascript)(?:,| and| \\+|,? and) (?:css|js|javascript)\\b[^.!?\\n]{0,20}\\bfiles\\b',
    '\\b(?:template engine|templating|server[- ]side|theme file)\\b'
  ].join('|'),
  'iu'
);
export const wantsOutsideScript = (text: string): boolean => OUTSIDE.test((text || '').slice(0, 20_000));
