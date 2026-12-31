// Is this message part of planning a trip? Read from the person's own words: the message, the ones before it (a
// question card's answers mean nothing alone) and whether this chat has a trip on the board. Used by routes/chat.ts
// to offer the planner, its guidance and a model that can use both.
//
// Phrases that only sound like travel are taken out first ("a flight of stairs", "trip switch", "train a model"), so
// what is left can be read simply. Missing a trip costs the person the planner; a false hit costs a longer prompt, so
// in doubt between two travel meanings this says yes, and between travel and something else it says no.
//
// The patterns here are English, read a second time with the usual typing slips put right. Every other language, and
// two languages in one message, is read by tripWords.ts. A message that is not surely about a trip but may be
// (`mayBeTripTurn`) still gets the planner on the table, and the model decides.

import { answersShortly, changesTripWords, goesSomewhere, mayBeOfTheTrip, mayBeTrip, mendSlips, namesWhereAndWhen, readsAsEnglish, saysANeed, saysTrip } from './tripWords.js';

/** What the decision needs to know of the trip on the board: only that there is one. */
export type TripOnBoard = { tripId: string } | null | undefined;

const rx = (parts: string[], flags = 'giu'): RegExp => new RegExp(parts.join('|'), flags);

const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const SEASON = '(?:spring|summer|autumn|fall|winter|christmas|easter|thanksgiving|new year(?:\'s)?|diwali|eid|spring break|the holidays)';
/** Words that follow "in", "to" or "from" without naming a place. */
const NOT_PLACE =
  "(?!(?:a|an|the|my|our|your|his|her|their|this|that|these|those|which|what|it|its|me|you|us|them|one|two|zero|scratch|here|there|home|work|school|bed|jail|prison|office|court|general|case|order|total|advance|between|front|fact|detail|theory|practice|python|java|javascript|react|sql|html|css|json|xml|csv|english|junior|senior|beginner|good|great|bad|worse|best|memory|production|staging|dev|main|master|class|minutes?|seconds?|hours?|row|charge|time|space|space-?time|mars|hospital|house|garden|kitchen|car|past|future|world|morning|afternoon|evening|dark|middle|background|same|first|last|next|cloud|wild|news|be|become|do|make|get|have|know|understand|learn|eat|sleep|run|start|stop|work|say|tell|ask|see|find|help|try|use|write|read|buy|sell|win|fail|failure|lift|swim|fight|teach|lose|gain|improve|predict|detect|classify|recogni[sz]e|think|talk|show|give|take|put|keep|let|call|come|leave|live|move|play|pay|send|watch|finish|quit)\\b)";
const PLACE = `(?:the\\s+)?${NOT_PLACE}[\\p{L}]{2,}`;

const NOT_TRAVEL = rx([
  // trip
  '\\btrip(?:ped|ping|s)?[- ]?(?:switch|wire|hazard|breaker|coil|relay|unit|point|setting|current)(?:es|s)?\\b',
  '\\btrip(?:ped|ping|s)?\\s+(?:over|up|on|the breaker|the alarm|a breaker|circuit)\\b',
  '\\b(?:guilt|ego|power|acid|head|drug|bad|field)[- ]trip(?:s|ping|ped)?\\b',
  '\\bround[- ]?trip\\s+(?:time|latency|delay|efficiency|conversion|serializ\\w+)\\b',
  '\\btrip(?:s)?\\s+to\\s+(?:the\\s+)?(?:dentist|doctor|vet|store|shops?|supermarket|bathroom|toilet|hospital|er|gym|moon|mars|database|server|api|cache|office)\\b',
  '\\btrip ?advisor\\s+(?:stock|shares?|api|scraper)\\b',
  '\\btrip\\s+(?:down memory lane|report)\\b',
  '\\b(?:(?:business|work|corporate)\\s+)?(?:trips?|travel)\\s+(?:expenses?|reimbursements?|mileage|per diem)\\s+(?:reports?|claims?|forms?|polic(?:y|ies)|sheets?|templates?|spreadsheets?|software|apps?)\\b[^.?!\\n]*',
  '\\bexpense\\s+(?:reports?|claims?|forms?)\\b[^.?!\\n]*',
  // flight, fly
  '\\bflights?\\s+of\\s+(?:stairs|steps|fancy|beers?|wines?|whisk(?:e)?ys?|imagination|the \\w+)\\b',
  '\\b(?:stair|staircase)\\s+flights?\\b',
  '\\bfight[- ]or[- ]flight\\b',
  '\\bflight\\s+(?:simulators?|sim|mode|controllers?|recorders?|attendants?|school|lessons?|paths?|log|deck|jackets?|risk|instructor|computer|control|dynamics|feathers?|test)\\b',
  '\\bhow\\s+(?:do|does|did|can)\\s+(?:\\w+\\s+){0,2}(?:birds?|bees?|insects?|planes?|airplanes?|aeroplanes?|jets?|rockets?|drones?|helicopters?|trains?|bats)\\s+(?:\\w+\\s+){0,2}(?:fly|flies|work|float|run|move|land|take off|stay)\\b',
  '\\b(?:birds?|butterfl(?:y|ies)|geese|bees?|drones?|bats?)\\s+(?:fly|flying|migrat\\w+)\\b',
  '\\bfly(?:ing)?[- ](?:fishing|wheel|leaf|over country|saucers?|squirrels?)\\b',
  '\\bfly\\.io\\b',
  '\\b(?:the\\s+)?wright brothers\\b[^.?!]*',
  '\\btime fl(?:ies|ying|y)\\b',
  // Somebody else, a long time ago.
  '\\b(?:when|why|how often|how many times)\\s+did\\s+(?!(?:i|we)\\b)\\p{L}+[^.?!\\n]*',
  // travel
  '\\b(?:time[- ]travel(?:l?ing|l?er)?|travel(?:l?ing)?\\s+(?:back\\s+)?in(?:to)?\\s+(?:time|the past|the future)|travel(?:l?ing)?\\s+(?:sales(?:man|person|people)|faster than light|at the speed)|interstellar travel|space travel|warp travel|travel\\s+(?:expenses?|reimbursements?|blog(?:ger)?|nurse|hockey|team|size))\\b',
  '\\b(?:light|sound|waves?|signals?|electrons?|photons?|neutrinos?|radiation|heat|packets?)\\s+(?:\\w+\\s+){0,2}travel(?:s|l?ing)?\\b[^.?!]*',
  // train, bus, coach, drive, transfer
  '\\btrain(?:ing|ed)?\\s+(?:a|an|my|our|your|the|this|new|multiple|on|for|up|with|at)\\s+(?:\\w+[- ]){0,3}(?:models?|dogs?|pupp(?:y|ies)|cats?|horses?|parrots?|teams?|staff|employees?|people|classifiers?|networks?|nets?|ai|llms?|agents?|muscles?|body|brain|voice|marathon|triathlon|race|chest|legs|gym|embeddings?|loras?|data|dataset|gpus?)\\b',
  '\\btrain(?:ing)?\\s+(?:sets?|data|tests?|loops?|loss|splits?|plans?|programs?|courses?|sessions?|steps?|epochs?|of thought)\\b',
  '\\b(?:pre|re)-?train(?:ed|ing)?\\b',
  '\\bhistory\\s+of\\s+(?:the\\s+)?(?:\\w+\\s+){0,3}(?:trains?|rail(?:way|road)?s?|aviation|flights?|flying|hotels?|airlines?|airports?|travel|tourism|ships?|ferr(?:y|ies)|buses|cars)\\b',
  '\\b(?:who|when)\\s+(?:invented|built|made|was|were)\\b[^.?!]*\\b(?:trains?|rail(?:way|road)s?|planes?|airplanes?|flights?|hotels?|invented)\\b',
  '\\b(?:toy|model|gravy|soul|freight|bullet)\\s+trains?\\s+(?:sets?|layouts?|movie|film|song)\\b',
  '\\b(?:usb|data|system|serial|event|message|service)\\s+bus(?:es)?\\b',
  '\\b(?:hard|usb|flash|test|google|thumb|c:|ssd|pen)\\s+drives?\\b|\\bdrive\\s+(?:train|shaft|traffic|sales|growth|engagement|letter)\\b',
  '\\b(?:heat|bank|wire|file|data|money|knowledge|transfer)\\s+transfers?\\b|\\btransfer\\s+(?:learning|money|funds|files?|function|pricing)\\b',
  '\\b(?:life|career|business|fitness|football|basketball|executive|health)\\s+coach(?:es|ing)?\\b',
  // hotel, visit, holiday, weekend, visa, tour
  '\\bhotel\\s+(?:california|rwanda|management|managers?|receptionists?|clerks?|staff|school|industry|revenue|jobs?|transylvania|chains? stock|del luna|alpha|india)\\b',
  '\\blodge\\s+(?:cast|pans?|skillets?|dutch|griddle)\\b',
  '\\b(?:grand budapest|white lotus)\\s*(?:hotel)?\\b',
  '\\bvisit(?:ing|s)?\\s+(?:hours|professor|scholar|card|(?:my|our|the|this|your)\\s+(?:web ?)?(?:site|page|docs|documentation|link|store|blog|url)|https?:\\S*|www\\S*|github|google|wikipedia|youtube|amazon|reddit|facebook|instagram|linkedin|stack ?overflow)\\b',
  '\\b(?:page|site|website|web|user|customer|doctor|unique|repeat)\\s+visits?\\b',
  '\\b(?:holiday|vacation)\\s+(?:part(?:y|ies)|season|gifts?|cards?|shopping|pay|schedule|lists?|movies?|recipes?|days?|policy|time|accruals?|requests?|repl(?:y|ies)|responder|hours|email|sweater|decorations?|songs?|bonus)\\b',
  '\\b(?:bank|public|federal|national)\\s+holidays?\\b',
  '\\b(?:h-?1b|h-?4|l-?1|o-?1|f-?1|k-?1|j-?1|tn|work|student|spouse|green card)\\s+visas?\\b',
  '\\bvisa\\s+(?:cards?|debit|credit|stock|shares?|inc|earnings|gift|network|mastercard|checkout|fees?)\\b|\\bvisa\\s+(?:and|or|vs\\.?)\\s+mastercard\\b',
  '\\btour\\s+(?:de france|of duty|dates for)\\b|\\b(?:code|product|office|house|virtual|world|concert|eras)\\s+tours?\\b',
  '\\b\\d+\\s+(?:days?|nights?|weeks?)\\s+in\\s+a\\s+row\\b',
  // everyday words that share an edit's vocabulary
  '\\bday\\s+(?:trader|trading|job|care|dream|one of my (?:job|period|fast))\\b'
]);

/** Making something that is not a trip: a story, a page, a program. "Write an itinerary" is not one of these. */
const MAKING = rx([
  '\\b(?:write|draft|compose|translate|proofread|rewrite|rephrase|paraphrase|edit|summari[sz]e|draw|illustrate|sketch|paint|design|build|code|implement|develop|debug|fix|refactor|create|generate|make|give me|need|want)\\b[^.?!\\n]{0,70}\\b(?:articles?|resumes?|cv|cover letter|stor(?:y|ies)|poems?|songs?|lyrics|e-?mails?|essays?|letters?|captions?|comics?|manga|scripts?|screenplay|functions?|components?|apps?|application|websites?|web ?page|landing page|api|schema|database|code|logos?|posters?|images?|illustration|drawing|painting|wallpaper|slogans?|quiz(?:zes)?|jokes?|class|regex|quer(?:y|ies)|sql|dashboard|novel|chapters?|tweets?|(?:blog|instagram|linkedin|facebook)\\s*(?:posts?)?|paragraphs?|slides?|presentation|deck|crossword|board game|video game)\\b'
], 'iu');

const CODE = rx([
  '```',
  '\\b(?:javascript|typescript|python|node\\.?js|next\\.?js|django|flask|laravel|kotlin|swiftui|golang|postgres(?:ql)?|mongodb|graphql|kubernetes|docker|webpack|css|html|regex|json|sql|stack ?trace|compil(?:e|er|ing)|npm|git|github|api|endpoint|webhook|algorithm|neural|machine learning|dataset|data structure|unit tests?|foreign key|crud|react (?:component|native|hook|app)|useeffect|usestate)\\b'
], 'iu');

const MONEY_MARKETS = /\$[A-Z]{1,5}\b|\b(?:stocks?|share price|tickers?|market cap|earnings|dividends?|etfs?|nasdaq|nyse|s&p|options chain|call options?|bitcoin|crypto|portfolio|short interest|bull(?:ish)?|bear(?:ish)?)\b/iu;

const TRIP_NOUN = "(?:trips?|vacations?|holidays?|getaways?|honeymoon|tours?|journey|itinerar(?:y|ies)|travels?|road ?trips?|city breaks?|escape|staycation|cruise|safari|pilgrimage|yatra|weekend away|backpacking)";

/** They say in so many words that it is a trip to plan. */
const SAYS_SO = rx([
  '^\\s*/(?:trip|travel|itinerary|vacation)\\b',
  '\\bitinerar(?:y|ies)\\b',
  `\\b(?:plan|planning|organi[sz]e|map out|arrange|book|sort out|put together|help (?:me|us) (?:plan|with)|ideas? for|need|want|take|taking|thinking (?:of|about)|dreaming of)\\b[^.?!\\n]{0,60}\\b${TRIP_NOUN}\\b`,
  `\\b${TRIP_NOUN}\\s+(?:to|in|around|through|across|from)\\s+${PLACE}`,
  `\\b(?:\\d{1,2}|one|two|three|four|five|six|seven|ten)[- ]?(?:days?|nights?|weeks?)\\s+(?:\\p{L}+\\s+){0,2}${TRIP_NOUN}\\b`,
  '\\b(?:road ?trips?|honeymoons?|weekend getaways?|city breaks?|backpacking|layovers?|stopovers?|jet ?lag)\\b'
], 'iu');

const STAY = '(?:hotels?|hostels?|airbnbs?|resorts?|ryokans?|riads?|guest ?houses?|homestays?|accommodations?|places? to stay|b&bs?|lodges?|villas?)';
const TICKET = `(?:flights?|air ?fares?|plane tickets?|air tickets?|flight tickets?|train tickets?|rail pass(?:es)?|bus tickets?|ferry tickets?|${STAY})`;
const RIDE = '(?:trains?|rail|bus(?:es)?|coach(?:es)?|ferr(?:y|ies)|shuttles?|taxis?|cabs?|ubers?|drive|driving|transfers?|car rentals?|boats?)';
const DATE_HINT = `(?:in|for|this|next|over|during|around|early|mid|late|by)\\s+(?:the\\s+)?(?:early\\s+|mid\\s+|late\\s+)?(?:${MONTH}|${SEASON}|week|weekend|month|year|\\d+\\s+(?:days?|nights?|weeks?))\\b`;

/** Getting somewhere, sleeping somewhere, seeing somewhere. */
const ON_THE_MOVE = rx([
  `\\b(?:flights?|air ?fares?|plane tickets?|air tickets?)\\b[^.?!\\n]{0,50}\\b(?:to|from|into|out of|between|via|over)\\s+${PLACE}`,
  `\\b(?:fly|flying)\\s+(?:\\p{L}+\\s+){0,3}?(?:to|from|into|out of|between|via|home)\\b\\s*${PLACE}`,
  `\\b${PLACE}\\s+to\\s+${PLACE}\\s+(?:flights?|trains?|bus(?:es)?|ferr(?:y|ies))\\b`,
  `\\b(?:cheap(?:est)?|direct|non-?stop|one[- ]way|round[- ]trip|return|red-?eye|overnight|book(?:ing)?|find(?: me)?|search(?: for)?|look(?:ing)? for|compare|best|budget|luxury|family[- ]friendly|affordable|boutique)\\s+(?:\\p{L}+\\s+){0,3}?${TICKET}\\b`,
  `\\b${STAY}\\b[^.?!\\n]{0,40}\\b(?:in|near|around|at|by|close to|between)\\s+${PLACE}`,
  `\\b${RIDE}\\b[^.?!\\n]{0,40}\\b(?:from|between)\\s+${PLACE}[^.?!\\n]{0,40}\\b(?:to|and)\\s+${PLACE}`,
  `\\b(?:trains?|bus(?:es)?|ferr(?:y|ies)|shuttles?|boats?)\\s+(?:to|for)\\s+${PLACE}`,
  `\\b(?:get(?:ting)?|go(?:ing)?|travel(?:l?ing)?)\\s+(?:around\\s+)?(?:by\\s+\\p{L}+\\s+)?from\\s+(?:the\\s+)?(?:airport|station|${PLACE})\\b[^.?!\\n]{0,40}\\bto\\s+${PLACE}`,
  `\\btravel(?:l?ing)?\\s+(?:to|around|through|across|within|from)\\s+${PLACE}`,
  `\\b(?:best|good|worst|cheapest|right|nicest)\\s+(?:time|month|season|week|weather)\\b[^.?!\\n]{0,20}\\b(?:visit|go|travel|see|fly|be in)\\b`,
  `\\b(?:things|places|what|where|stuff|sights|attractions)\\s+(?:\\p{L}+\\s+){0,3}?(?:to\\s+)?(?:do|see|visit|go|stay|eat)\\s+(?:in|around|near)\\s+${PLACE}`,
  `\\b(?:wear|pack)\\b[^.?!\\n]{0,20}\\b(?:in|for|to)\\s+${PLACE}[^.?!\\n]{0,30}\\b${DATE_HINT}`,
  `\\b(?:must[- ]sees?|sightseeing|attractions|landmarks)\\s+(?:in|around|near)\\s+${PLACE}`,
  `\\bwhere\\s+(?:should|can|could|do|to)\\s+(?:(?:i|we)\\s+)?(?:go|travel|fly|holiday|vacation)\\b[^.?!\\n]{0,60}\\b${DATE_HINT}`,
  `\\bwhere\\s+(?:should|can|could|do|to)\\s+(?:(?:i|we)\\s+)?stay\\s+(?:in|near|around)\\b`,
  '\\b(?:do|will|would)\\s+(?:i|we|\\p{L}+)\\s+need\\s+(?:a\\s+)?(?:tourist\\s+)?visa\\b|\\b(?:tourist|transit)\\s+visas?\\b|\\bvisa\\s+(?:on arrival|requirements?|free)\\b|\\be-?visas?\\b',
  `\\bvisas?\\s+(?:for|to)\\s+${PLACE}`,
  '\\btravel\\s+(?:advisor(?:y|ies)|insurance|adapter|plans?)\\b',
  `\\b(?:backpack(?:ing)?|road ?tripping|cruising|island[- ]hopping|trekking|hiking|cycling)\\s+(?:in|through|around|across)\\s+${PLACE}`,
  `\\b(?:\\d{1,2}|two|three|four|five|six|seven|ten|a few|a couple of)\\s*(?:days?|nights?|weeks?)\\s+(?:in|at|around|across|exploring|visiting)\\s+${PLACE}`,
  `\\b(?:a|the|this|next|long)\\s+(?:long\\s+)?week(?:end)?\\s+(?:in|away in)\\s+${PLACE}`,
  `^\\s*(?:a\\s+)?weekend\\s+(?:in|away)\\b`,
  `\\bvisit(?:ing)?\\s+${PLACE}[^.?!\\n]{0,50}\\b${DATE_HINT}`
], 'iu');

/** The same, told apart by a capital: "visiting Rome" is a place, "visiting friends" is not. */
const NAMED_PLACE = /\b(?:[Vv]isit(?:ing)?|[Gg]oing to|[Hh]eading to|[Oo]ff to|[Dd]rive to|[Dd]riving to|[Gg]et to)\s+(?:the\s+)?\p{Lu}\p{Ll}{2,}/u;
const GOING = /\b(?:visit(?:ing)?|going|heading|off|driv(?:e|ing)|get)\b/iu;
const WHEN_HINT = new RegExp(`\\b${DATE_HINT}|\\b(?:tomorrow|tonight|with (?:the )?kids|with my (?:family|parents|wife|husband|partner|friends)|from \\p{Lu}\\p{Ll}+)\\b`, 'iu');

/** Things a trip is made of. Enough on their own once there is a trip. */
const TRIP_WORDS = rx([
  `\\b(?:${TRIP_NOUN}|${TICKET}|${RIDE}|airlines?|airports?|stations?|stays?|rooms?|check-?in|check-?out|luggage|bags?|pack(?:ing)?|wear|clothes|jacket|passport|visas?|insurance|altitude|jet ?lag|weather|rain(?:y|ing)?|forecast|museums?|sights?|sightseeing|beach(?:es)?|hikes?|hiking|temples?|restaurants?|food|eat(?:ing)?|dinner|lunch|breakfast|caf[eé]s?|tickets?|guides?|currency|cash|tips?|tipping|neighbou?rhoods?|area|route|stops?|leg|board|plan|budget|cost|costs)\\b`,
  '\\bday\\s*(?:\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\\b|\\b(?:first|second|third|fourth|last|final|extra|free|rest)\\s+(?:day|night|morning|evening|stop)\\b',
  `\\b\\d{1,2}\\s*(?:more\\s+|extra\\s+)?(?:days?|nights?|weeks?)\\b`,
  '\\b(?:adults?|kids?|children|toddler|travell?ers|people|person|of us)\\b',
  '\\b(?:vegan|vegetarian|eggless|halal|kosher|jain|gluten|dairy|pescatarian|nut-?free|no eggs)\\b'
], 'iu');

/** Changing something. With a trip on the board, the something is the trip unless the message names another thing. */
const CHANGE = rx([
  '\\b(?:light(?:er)?|slower|easier|relax(?:ed|ing)?|busier|fuller|less packed|cheaper|nicer|closer|shorter|longer|earlier|later|quieter|warmer|cooler|drier)\\b',
  '\\b(?:extend|shorten|swap|replace|skip|drop|remove|add|include|change|switch|upgrade|downgrade|push|start|leave|arrive|return|come back|go|stay|avoid|fly|drive|take|try)\\b',
  '\\b(?:instead|another|different|alternatives?|what about|how about|what if|make it|rather)\\b'
], 'iu');

const WHEN = new RegExp(`\\b(?:${MONTH}|${SEASON}|weekend|next (?:week|month|year)|\\d{4}-\\d{2}(?:-\\d{2})?|\\d{1,2}(?:st|nd|rd|th))\\b`, 'iu');

/** The message is about another thing, whatever it shares with a trip's words. */
const SOMETHING_ELSE =
  /\b(?:essay|e-?mail|function|code|file|folder|paragraph|slides?|font|colou?r|recipe|password|spreadsheet|table|chart|meeting|resume|cv|cover letter|invoice|homework|exam|poem|story|chapter|song|lyrics|comic|panel|logo|wallpaper|bug|server|database|variable|equation|proof|theorem|interest rate|mortgage|tax(?:es)?|cancer|workout|movie|series|episode|president|election|weight loss|minecraft|roblox|browser|engines?|launch)\b/iu;

/** Asked in general: "what is coeliac disease" is a question, "my son is coeliac" is about the people who travel. */
const IN_GENERAL = /^\s*(?:what(?:'s| is| are| causes| does)|explain|define|how (?:does|do|common|many)|why|who|symptoms|is there a (?:cure|test)|tell me about)\b/iu;
const THEIRS = /\b(?:i|i'?m|i'?ve|i'?ll|we|we'?re|we'?ve|my|our|me|us|one of us|both of us)\b/iu;

/** Answers and nods that mean "about what we were just saying". */
const GO_ON =
  /^\s*(?:yes|yep|yeah|yup|sure|ok(?:ay)?|please|go ahead|do it|go for it|sounds good|perfect|great|either|any(?:thing|where|time)?|no preference|not sure(?: yet)?|you (?:choose|pick|decide)|surprise me|just (?:plan|do|book|pick|choose) (?:it|one|something|them)|as (?:cheap|soon) as possible|flexible|i'?m flexible|whatever(?: is)?(?: \w+)?)\b[\s\S]{0,80}$/iu;
const SHORT_ANSWER = /^\s*(?:from\s+\p{L}|in\s+\p{L}|to\s+\p{L}|\$?\d|just (?:me|us|the two)|(?:me|us|my)\s+(?:and|wife|husband|partner|family)|solo|alone|with\s+\p{L}|under\s+\W?\d|about\s+\W?\d|no\s+\p{L})/iu;

const CARD_ANSWERS = /^\s*here are my answers:/iu;
const CARD_ABOUT_TRIP = /\b(?:travel(?:l?ing)?|trip|fly(?:ing)?|flights?|destination|depart\w*|dates?\s+(?:for|of|work)|when (?:do|would|are) you (?:want|like|planning|going|thinking)|how many nights|nights|hotels?|stay(?:ing)?|where (?:do|would|are) you (?:want|like|start\w*|going|leaving|coming)|starting from|leaving from)\b/iu;

/** Who goes, said first, the way people describe a trip without the word: "family of five, two weeks, Bangkok". */
const PARTY = rx([
  "^\\s*(?:hi\\W+|hello\\W+)?(?:(?:we(?:'re| are)|it'?s|for)\\s+)?(?:(?:a|the)\\s+)?(?:family of \\p{L}+|(?:\\d{1,2}|two|three|four|five|six|seven|eight|nine|ten|twelve)\\s+(?:of us|friends|adults|people|colleagues|travell?ers)|(?:me|myself) and my \\p{L}+|my \\p{L}+ and (?:i|me)|solo|alone|on my own|just me|(?:a\\s+)?couple)\\b"
], 'iu');
/** Something that happened, or work: the same people, no trip. */
const PAST_OR_WORK = /\b(?:was|were|had|did|met|got|born|died|killed|arrested|injured|sent|moved|used to|team|office|review|meeting|star sign|recipes?|dinner ideas)\b/iu;
const describesATrip = (text: string): boolean => PARTY.test(text) && !PAST_OR_WORK.test(text) && !SOMETHING_ELSE.test(text) && namesWhereAndWhen(clip(text));

/** Two ends of a message are plenty to tell what another language is about. */
const SHORT_ENDS = 600;
const clip = (text: string): string => (text.length <= 2 * SHORT_ENDS ? text : `${text.slice(0, SHORT_ENDS)}\n${text.slice(-SHORT_ENDS)}`);

/** One message by itself, in English as it is typed. */
const asksInEnglish = (message: string): boolean => {
  const text = message.replace(NOT_TRAVEL, ' ');
  if (/^\s*\/(?:trip|travel|itinerary|vacation)\b/i.test(text)) return true;
  if (MAKING.test(text) || CODE.test(text)) return false;
  if (SAYS_SO.test(text)) return true;
  if (MONEY_MARKETS.test(text)) return false;
  if (ON_THE_MOVE.test(text)) return true;
  if (describesATrip(text)) return true;
  return (NAMED_PLACE.test(text) && GOING.test(text) && WHEN_HINT.test(text)) || (!SOMETHING_ELSE.test(text) && goesSomewhere(clip(text)));
};

/** One message by itself, in any language, typed in a hurry or not. */
/**
 * A press on a saved board that opens a new chat brings the trip along in these words (components/chat/trip/boardFacts.ts,
 * tripInWords). No trip is in that chat yet, and what is asked for may not name one: "Look again for places to eat".
 */
const FROM_A_BOARD = /(?:^|\n)The trip: [^\n]*\b\d{4}\b/;

const asksForTravel = (message: string): boolean => {
  if (FROM_A_BOARD.test(message)) return true;
  if (asksInEnglish(message)) return true;
  const mended = mendSlips(message);
  if (mended !== message && asksInEnglish(mended)) return true;
  return !readsAsEnglish(clip(message)) && saysTrip(clip(message.replace(NOT_TRAVEL, ' ')));
};

/** A message that means a trip only because one is already being talked about. */
const changesTheTrip = (message: string): boolean => {
  if (!readsAsEnglish(message) && changesTripWords(message)) return true;
  const text = message.replace(NOT_TRAVEL, ' ');
  if (text.length > 400 || MAKING.test(text) || CODE.test(text) || MONEY_MARKETS.test(text) || SOMETHING_ELSE.test(text)) return false;
  if (TRIP_WORDS.test(text) || (saysANeed(text) && (THEIRS.test(text) || !IN_GENERAL.test(text)))) return true;
  return CHANGE.test(text) && (WHEN.test(text) || text.trim().length <= 60);
};

/** What is asked for stands at the start or the end of a long message. What was pasted in between is not read. */
const ENDS = 2_000;
const asked = (text: string): string => (text.length <= 2 * ENDS ? text : `${text.slice(0, ENDS)}\n${text.slice(-ENDS)}`);

/**
 * Whether the newest of the person's messages (`texts`, oldest first) belongs to planning a trip. `trip` is the one on
 * this chat's board, when there is one.
 */
export const isTripTurn = (texts: readonly string[], trip?: TripOnBoard): boolean => {
  const said = texts.map((t) => asked(t.trim())).filter(Boolean).slice(-4);
  const now = said[said.length - 1];
  if (!now) return false;
  const before = said.slice(0, -1);
  if (CARD_ANSWERS.test(now)) return Boolean(trip) || CARD_ABOUT_TRIP.test(now) || (before.length > 0 && isTripTurn(before));
  if (asksForTravel(now)) return true;
  if (trip && changesTheTrip(now)) return true;
  if (!before.length || !isTripTurn(before, trip)) return false;
  if (answersShortly(now)) return true;
  // The conversation was about a trip a moment ago: a change, a nod or a bare answer carries on with it.
  if (GO_ON.test(now) && !SOMETHING_ELSE.test(now) && !CODE.test(now)) return true;
  return changesTheTrip(now) || (now.length <= 80 && (SHORT_ANSWER.test(now) || WHEN.test(now)) && !SOMETHING_ELSE.test(now) && !CODE.test(now) && !MONEY_MARKETS.test(now) && !/\?\s*$/.test(now));
};

/**
 * The newest message may be about a trip, though nothing says so for sure: it names a place, some days or a word of
 * travel, or is in a language nobody here can read. The planner is then one of the tools on the table.
 *
 * With a trip on the board, whatever they tell of themselves may change it ("my mother gets tired quickly", an allergy
 * in a long letter): not offering the planner then would leave the board as it was without a word.
 */
export const mayBeTripTurn = (texts: readonly string[], trip?: TripOnBoard): boolean => {
  const now = texts[texts.length - 1]?.trim();
  if (!now) return false;
  const text = clip(now).replace(NOT_TRAVEL, ' ');
  if (MAKING.test(text) || CODE.test(text) || MONEY_MARKETS.test(text)) return false;
  if (trip) {
    if (saysANeed(asked(now)) && (THEIRS.test(text) || !IN_GENERAL.test(text))) return true;
    if (readsAsEnglish(text) ? THEIRS.test(text) && !/\?\s*$/.test(text) && text.length <= 400 && !SOMETHING_ELSE.test(text) : mayBeOfTheTrip(text)) return true;
  }
  return mayBeTrip(mendSlips(text));
};
