// What a message asks for, in the few cases where the words of a tool's catalogue entry cannot tell: a ticker symbol,
// a new picture, something that is in the person's own accounts, a last step on another site. Used on the server only;
// the catalogue's keyword scorer (toolCatalog.ts scoreTools) stays the same for the client that shares it.

import { ASKS_MEDICINE, MEDICINE_NAME, MEDICINE_PHRASE, NOT_MEDICINE } from '../../../../shared/medicines/question.js';
import { otherLanguageTools } from './otherLanguages.js';
import { SMALL_CODES } from './smallCodes.js';

// ── Markets ─────────────────────────────────────────────────────────────────────────────────────────────────────────

const TICKER = String.raw`[A-Z]{1,5}(?:[.-][A-Z]{1,2})?`;
const CASHTAG = /(?:^|[\s(,])\$([A-Za-z]{1,5}(?:[.-][A-Za-z]{1,2})?)(?=$|[\s),.!?;:])/g;
const MARKET_WORD =
  /\b(?:price[sd]?|quotes?|trading|trades?|shares?|stocks?|ticker|earnings|dividends?|market cap|after[- ]hours|pre-?market|valuation|p\/?e)\b/i;
/** Words that mean the market only beside a symbol. */
const SYMBOL_WORD = /\b(?:up|down|today|now|chart|doing|high|low|green|red|rally(?:ing)?|dip(?:ping)?|tank(?:ing)?|live|calls?|puts?|options?)\b/i;
const MARKET_PHRASE = /\b(?:shares? of|stock price|share price|trading at|live (?:stock |market )?quote|stock quote|market quote|ticker)\b/i;
const KNOWN_ASSET =
  /\b(?:nvidia|apple|tesla|microsoft|google|alphabet|amazon|meta|facebook|netflix|amd|intel|broadcom|palantir|coinbase|disney|boeing|walmart|costco|berkshire|jpmorgan|visa|mastercard|oracle|salesforce|adobe|uber|airbnb|shopify|spotify|paypal|starbucks|nike|ford|toyota|s&p(?: 500)?|nasdaq|dow(?: jones)?|russell 2000|ftse|nikkei|dax)\b/gi;
const HOW_DOING = /\bhow(?:'s| is| are| did| has| have)\b[^.?!\n]{1,60}\b(?:doing|performing|trading|looking|closed?|done|performed|moving)\b/i;

const uniq = (list: string[]): string[] => Array.from(new Set(list));

/** Ticker symbols in a message: $NVDA always, NVDA beside a market word or alone with a question mark. */
export const tickersIn = (text: string): string[] => {
  const t = text || '';
  const tagged = [...t.matchAll(CASHTAG)].map((m) => m[1].toUpperCase());
  const bare = [...t.matchAll(new RegExp(String.raw`(?:^|[\s(,/"'])(${TICKER})(?='s\b|$|[\s),.!?;:/"'])`, 'g'))]
    .map((m) => m[1])
    .filter((s) => s.length > 1 && !SMALL_CODES.has(s));
  // A message in capitals is shouting, not a list of symbols.
  const letters = t.replace(/[^A-Za-z]/g, '');
  const shouting = letters.length > 8 && letters === letters.toUpperCase();
  const alone = new RegExp(String.raw`^\s*${TICKER}\s*\?+\s*$`).test(t);
  const about = MARKET_WORD.test(t) || (SYMBOL_WORD.test(t) && t.trim().split(/\s+/).length <= 9);
  return uniq([...tagged, ...(!shouting && (alone || about) ? bare : [])]).slice(0, 8);
};

/** The market tools a message needs that its words alone would not reach. */
export const marketTools = (text: string): string[] => {
  const t = text || '';
  const symbols = tickersIn(t);
  const companies = uniq((t.match(KNOWN_ASSET) || []).map((c) => c.toLowerCase())).filter((c) => !symbols.includes(c.toUpperCase()));
  const wantsQuote =
    symbols.length > 0 ||
    MARKET_PHRASE.test(t) ||
    (companies.length > 0 && (HOW_DOING.test(t) || MARKET_WORD.test(t)));
  if (!wantsQuote) return [];
  return symbols.length + companies.length >= 2 ? ['compare_stocks', 'get_stock'] : ['get_stock'];
};

// ── Money from one currency into another ────────────────────────────────────────────────────────────────────────────

const MONEY = String.raw`(?:(?:us|canadian|australian|british|hong kong|singapore|new zealand|indian|mexican|swiss|japanese|korean|chinese) )?(?:dollars?|euros?|pounds?|yen|rupees?|yuan|renminbi|francs?|pesos?|won|kron(?:a|or|e|er)|rand|reais|liras?|dirhams?|riyals?|baht|ringgit|rupiah|dong|shekels?|zlot(?:y|ys)|forints?|usd|eur|gbp|jpy|inr|cny|cad|aud|nzd|chf|mxn|krw|sek|nok|dkk|zar|brl|try|aed|sar|thb|myr|idr|vnd|ils|pln|huf|czk|php|sgd|hkd|twd)`;
const MONEY_PAIR = new RegExp(String.raw`\b${MONEY}(?:\b[^.?!\n]{0,25}\b(?:to|in|into|for|vs|versus|against|worth)\b[^.?!\n]{0,12}\b|\s?/\s?)${MONEY}\b|[$€£¥₹]\s?\d[\d.,]*\s?k?\s(?:to|in|into)\s(?:\w+\s)?${MONEY}\b`, 'i');
const EXCHANGE_PHRASE = /\b(?:(?:exchange|conversion) rates?|currency (?:converter|conversion|exchange)|convert (?:the |this |my |some )?(?:currency|money)|exchange (?:my |some )?money)\b/i;

/** The tools that turn an amount into another currency: the words name the money, seldom the word "currency". */
export const currencyTools = (text: string): string[] =>
  MONEY_PAIR.test(text || '') || EXCHANGE_PHRASE.test(text || '') ? ['convert_currency', 'exchange_rate'] : [];

// ── Something to buy ─────────────────────────────────────────────────────────────────────────────────────────────────

/** Things people compare before they buy. Not cars, homes, books, food or medicine: those have tools of their own. */
const GOODS = String.raw`(?:laptops?|notebooks? computers?|chromebooks?|tablets?|e-?readers?|(?:smart)?phones?|headphones?|earbuds?|earphones?|headsets?|speakers?|soundbars?|tvs?|televisions?|monitors?|keyboards?|(?:computer |gaming |wireless )mouse|webcams?|microphones?|cameras?|lenses|drones?|printers?|routers?|hard drives?|ssds?|graphics cards?|gpus?|power banks?|chargers?|smart ?watch(?:es)?|fitness trackers?|consoles?|projectors?|dish ?washers?|washing machines?|washers?|dryers?|fridges?|refrigerators?|freezers?|ovens?|stoves?|cooktops?|microwaves?|air fryers?|toasters?|blenders?|food processors?|stand mixers?|coffee (?:machines?|makers?|grinders?)|espresso machines?|kettles?|rice cookers?|pressure cookers?|knives|pans?|cookware|vacuums?(?: cleaners?)?|robot vacuums?|mops?|air (?:purifiers?|conditioners?)|dehumidifiers?|humidifiers?|heaters?|fans?|mattress(?:es)?|pillows?|office chairs?|desk chairs?|standing desks?|desks?|sofas?|couch(?:es)?|lamps?|strollers?|prams?|car seats?|cribs?|baby monitors?|toys?|backpacks?|suitcases?|luggage|tents?|sleeping bags?|(?:running |hiking |walking |basketball |tennis )?shoes?|boots|sneakers|trainers|jackets?|raincoats?|bikes?|bicycles?|e-?bikes?|treadmills?|dumbbells?|yoga mats?|electric (?:toothbrush(?:es)?|shavers?|scooters?|bikes?)|hair ?dryers?|razors?|lawn ?mowers?|drills?|power tools?|grills?|sewing machines?|guitars?|gadgets?|appliances?)`;
const CHOOSING = String.raw`(?:best|good|great|top|cheap(?:est|er)?|affordable|quiet(?:est)?|which|recommend(?:ation)?s?|suggest(?:ion)?s?|compare|comparison|vs\.?|versus|better|buy|buying|purchase|get|need|want|looking for|under|below|less than|budget|upgrade|replace|worth|gift)`;
const WANTS_GOODS = new RegExp(String.raw`\b${CHOOSING}\b[^.?!\n]{0,70}\b${GOODS}\b|\b${GOODS}\b[^.?!\n]{0,70}\b(?:${CHOOSING}|for)\b|\b${GOODS}\b[^.?!\n]{0,40}[,$€£¥₹]\s?\d{2,}`, 'i');
const SHOP_PHRASE =
  /\b(?:(?:should i|which (?:one )?(?:should|do) i|where (?:can|do|should) i|want to|looking to|going to|help me) (?:buy|get|choose|order)\b(?! (?:a (?:house|home|car|flat|apartment)|stocks?|shares?|bitcoin|crypto|tickets?|flights?))|(?:is|was) (?:that|this|it|[$€£¥₹]?\s?\d[\d.,]*)[^.?!\n]{0,30}\b(?:good|fair|great|decent) (?:price|deal)|good (?:price|deal) (?:for|on) (?:a|an|the|this)|(?:cheaper |better )?alternatives? to (?:the |my )?[A-Z0-9][\w-]*|what (?:should|can) i get (?:my|for)|gift ideas?|product (?:recommendation|comparison)s?|who sells)\b/i;
/** A fault or a how-to about something they have, or shares of a company: no shop is wanted. */
const NOT_SHOPPING = /\b(?:won[’']?t (?:turn|start|charge|connect)|not working|stopped working|broken|how (?:do|to) (?:i )?(?:fix|clean|repair|connect|reset|use|install|set up)|error code|stocks?|shares?|recall(?:ed|s)?)\b/i;

/** The product finder, when someone is choosing a thing to buy: they name the thing, seldom the word "product". */
export const shoppingTools = (text: string): string[] => {
  const t = (text || '').slice(0, 600);
  return !NOT_SHOPPING.test(t) && (WANTS_GOODS.test(t) || SHOP_PHRASE.test(t)) ? ['find_products'] : [];
};

// ── A car ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

const CAR_MAKE = String.raw`(?:acura|alfa romeo|audi|bmw|buick|cadillac|chevrolet|chevy|chrysler|dodge|fiat|ford|gmc|honda|hyundai|infiniti|jaguar|jeep|kia|land rover|lexus|lincoln|lucid|mazda|mercedes(?:-benz)?|mini cooper|mitsubishi|nissan|polestar|porsche|rivian|subaru|tesla|toyota|volkswagen|vw|volvo)`;
/** Models people name without the maker. Only names that mean little else. */
const CAR_MODEL = String.raw`(?:cr-?v|hr-?v|rav-?4|camry|corolla|prius|highlander|4runner|tacoma|tundra|sienna|civic|passport suv|pathfinder|altima|sentra|leaf ev|ariya|cx-?(?:3|30|5|50|7|9|90)|mazda ?[36]|miata|mx-?5|outback|forester|crosstrek|impreza|wrx|elantra|sonata|tucson suv|santa fe suv|palisade|ioniq(?: ?[569])?|kona|telluride|sorento|sportage|ev[69]|niro|f-?[123]50|mustang(?: mach-?e)?|mach-?e|silverado|sierra 1500|tahoe|suburban suv|equinox|traverse|chevy bolt|bolt e[uv]v?|wrangler|grand cherokee|ram 1500|durango|pacifica|model [3sxy]|cybertruck|r1[st]|jetta|passat|tiguan|id\.? ?4|q[3578]|x[1357]|rx ?350h?|nx ?350h?|glc|xc[4690]0)`;
const CAR_NAMED = new RegExp(String.raw`\b(?:${CAR_MAKE}|${CAR_MODEL})\b`, 'i');
const CAR_WORD = /\b(?:cars?|vehicles?|suvs?|crossovers?|sedans?|hatchbacks?|minivans?|pick-?ups?(?: trucks?)?|trucks?|station wagons?|evs?|hybrids?|plug-?in hybrids?)\b/i;
const CAR_CHOICE =
  /\b(?:vs\.?|versus|or|compare|comparison|better|best|which|should i|buy(?:ing)?|get(?:ting)?|lease|choose|choosing|pick|used|second-?hand|look(?:ing)? at|reliab\w+|safe(?:r|st|ty)?|crash (?:test|rating)s?|stars?|mpg|mileage|fuel|gas|charg(?:e|ing)|electricity|range|years? (?:to avoid|should i avoid|are (?:good|bad|best|worst))|avoid|problems?|complaints?|issues?|cost|costs|cheap(?:er|est)?|run(?:ning)?|own(?:ing)?|commute|miles)\b/i;
const CAR_PHRASE =
  /\b(?:(?:check|decode|look up|run|read) (?:this |my |the |a )?vin\b|vin (?:check|number|decoder)|crash (?:test )?ratings? (?:of|for)|(?:best|cheapest|safest|good|which|what) (?:(?:used|new|small|electric|hybrid|family|first|cheap|reliable|safe) )*(?:cars?|suvs?|minivans?|pick-?up trucks?|evs?|hybrids?)\b|(?:buy|get|choose|compare|looking for)(?: me)? (?:a |an |two |some |used |new |these |electric |hybrid |family )*(?:cars?|suvs?|minivans?|evs?)\b|how much (?:does|would|will) (?:it|this|my|a|the) [^.?!\n]{0,30}\bcars? cost to run|(?:gas|petrol|electric|hybrid) (?:car )?(?:vs\.?|versus|or) (?:an? )?(?:gas|petrol|electric|hybrid)(?: cars?)?|help me choose a car)\b/i;
/** A recall alone, shares, a rental, a repair, a toy or a story: other tools, or none. */
const NOT_A_CAR_CHOICE =
  /\b(?:recall(?:ed|s)?|stocks?|shares?|share price|earnings|market cap|ticker|investors?|rent(?:al|ing)?|hire car|car hire|car seats?|car park|cable cars?|toy cars?|lego|hot wheels|taxi|uber|(?:change|replace|fix|repair|jump[- ]?start) (?:the|my|a)|civic (?:duty|engagement|education|center|centre)|draw|sketch|paint|picture of|write (?:me )?(?:a|an)|story|poem|song)\b/i;

/** The car chooser: they name two cars, or ask what one costs to run, how safe it is or which years to avoid. */
export const carTools = (text: string): string[] => {
  const t = (text || '').slice(0, 600);
  if (NOT_A_CAR_CHOICE.test(t)) return [];
  if (CAR_PHRASE.test(t)) return ['compare_cars'];
  return CAR_NAMED.test(t) && (CAR_CHOICE.test(t) || CAR_WORD.test(t) || /\b(?:19[89]\d|20[0-3]\d)\b/.test(t)) ? ['compare_cars'] : [];
};

// ── A home: rent, buy, borrow ────────────────────────────────────────────────────────────────────────────────────────

const HOME_THING = String.raw`(?:house|home|apartment|flat|condo|property|townhouse|place)`;
/** Rent against buy, a mortgage's payment, or how much home a figure pays for. */
const WANTS_HOME_SUMS = new RegExp(
  [
    String.raw`\b(?:rent(?:ing)?|lease|leasing)\b[^.?!\n]{0,40}\b(?:or|vs\.?|versus|than|instead of|against)\b[^.?!\n]{0,40}\b(?:buy(?:ing)?|own(?:ing)?|purchas(?:e|ing)|mortgage)\b`,
    String.raw`\b(?:buy(?:ing)?|own(?:ing)?|purchas(?:e|ing))\b[^.?!\n]{0,60}\b(?:or|vs\.?|versus|than|instead of|against)\b[^.?!\n]{0,40}\b(?:rent(?:ing)?|leasing)\b`,
    String.raw`\bshould (?:i|we) (?:buy|get) (?:a|an|our|my|this|that|the) (?:\w+ ){0,2}${HOME_THING}\b`,
    String.raw`\b(?:how (?:much|big|expensive)(?: of)?(?: an?)?|what(?: kind of| price)?|which) (?:\w+ ){0,2}(?:${HOME_THING}|mortgage|home loan)\b[^.?!\n]{0,30}\b(?:can|could) (?:i|we) (?:afford|buy|get)\b`,
    String.raw`\b(?:can|could) (?:i|we) afford\b(?=[\s\S]{0,120}\b(?:house|home|apartment|flat|condo|property|townhouse|mortgage)\b)`,
    String.raw`\b(?:mortgage|home loan|house loan)s?\b[^.?!\n]{0,60}\b(?:payments?|calculat\w*|a month|per month|monthly|interest|years?|cost|pay (?:off|down)|extra|deposit|down payment)\b`,
    String.raw`\b(?:payments?|interest|calculat\w*|pay (?:off|down)|cost|deposit|down payment|(?:extra|more) (?:a|per|each|every) month)\b[^.?!\n]{0,60}\b(?:mortgage|home loan|house loan)\b`,
    String.raw`\b(?:down payment|deposit) (?:for|on) (?:a|an|the|my|our) (?:\w+ )?${HOME_THING}\b`,
    // "We pay 1,800 in rent. Would it be smarter to own?"
    String.raw`\brent\b[^?!\n]{0,80}\b(?:smarter|better|cheaper|wiser|more sense)\b[^.?!\n]{0,20}\bto (?:own|buy)\b`,
    // A loan over many years is a home loan, whether or not the word is there.
    String.raw`\b(?:payments?|pay|cost)\b[^?!\n]{0,60}(?<!\b(?:student|personal|business|auto|boat|farm) )\bloan\b[^?!\n]{0,60}\b(?:15|20|25|30|35|40)[- ]?(?:years?|yrs?)\b`,
    String.raw`\bmortgage insurance\b|\b(?:mortgage|loan|house|home|condo)\b[\s\S]{0,120}\bpmi\b|\bpmi\b[^.?!\n]{0,60}\b(?:mortgage|loan|house|home|condo)\b`
  ].join('|'),
  'i'
);
/** Rates in the news, a company's shares, a holiday home for a week, a story, or advice about a tenancy. */
const NOT_HOME_SUMS =
  /\brent(?:ing)? an? (?!(?:\w+ ){0,3}(?:house|home|apartment|flat|condo|property|townhouse|place|room|studio)\b)\w+|\b(?:stocks?|shares?|share price|ticker|etf|reit|airbnb|vacation rental|holiday (?:rental|let)|hotel|(?:rent|hire|lease) (?:a |an |my )?(?:car|van|truck|bike|suit|dress|boat|server)|cars?|suvs?|evict\w*|landlord|tenan(?:t|cy)|write (?:me )?(?:a|an)|story|poem|song|news|headlines?)\b/i;

/** The rent or buy sums: people name the home and the figures, seldom the word "calculator". */
export const homeTools = (text: string): string[] => {
  const t = (text || '').slice(0, 600);
  return WANTS_HOME_SUMS.test(t) && !NOT_HOME_SUMS.test(t) ? ['rent_or_buy'] : [];
};

// ── A game to buy ────────────────────────────────────────────────────────────────────────────────────────────────────

const GAME_SHOP = String.raw`(?:steam|gog|epic games?(?: store)?|humble(?: bundle| store)?|green ?man ?gaming|fanatical|itch\.io|pc gam(?:e|es|ing)|video ?games?|(?:indie|co-?op|cozy|cosy|multiplayer|single[- ]player|strategy|roguelikes?|roguelites?|rpgs?|jrpgs?|metroidvanias?|farming|survival|horror|puzzle|platformer|deck[- ]?build(?:er|ing)|open[- ]world|racing|simulation|shooter) games?)`;
const PRICE_WORD = String.raw`(?:deals?|sales?|on sale|discount(?:s|ed)?|price[ds]?|cheap(?:er|est)?|cost|lowest|under|below|less than|worth|wait|buy(?:ing)?|bargains?|wish ?list|half off|\d+ ?% off)`;
const WANTS_GAME_PRICE = new RegExp(
  [
    String.raw`\b${GAME_SHOP}\b[^.?!\n]{0,70}\b${PRICE_WORD}\b`,
    String.raw`\b${PRICE_WORD}\b[^.?!\n]{0,70}\b${GAME_SHOP}(?![\w-])`,
    String.raw`\bgames?\b[^.?!\n]{0,40}\b(?:on sale|deals?|discount(?:s|ed)?|lowest price|historical low|(?:under|below|less than) [$]?\d+)\b`,
    String.raw`\b(?:deals?|discounts?|sales?|lowest price|historical low|bargains?) (?:on|for|of) (?:\w+ ){0,3}games?\b`,
    String.raw`\b(?:is|was) (?:[\w':&-]+ ){1,6}(?:on sale(?: on steam)?|at (?:its|a|an) (?:all[- ]time |historical )?low(?:est)?(?: price)?)\b[^.?!\n]{0,40}\b(?:steam|gog|epic|pc|game)\b`,
    String.raw`\bmy (?:list of games|games? (?:list|wish ?list)|steam wish ?list)\b`,
    String.raw`\b(?:historical|all[- ]time) low(?:est)? (?:price )?(?:for|of) (?!(?:the )?(?:dollar|euro|pound|yen|gold|silver|oil|bitcoin|stocks?|shares?)\b)[A-Z0-9]`
  ].join('|'),
  'i'
);
/** A match, a company, a console, something to build or play here: other tools, or none. */
const NOT_GAME_PRICE =
  /\b(?:stocks?|shares?|share price|earnings|market cap|tickets?|season pass(?:es)? for the|football|basketball|baseball|hockey|soccer|nba|nfl|mlb|board games?|card games?|consoles?|controllers?|headsets?|laptops?|gaming (?:chair|mouse|keyboard|monitor|desk)|(?:build|make|code|write|design|create) (?:me )?(?:a|an|my|the) (?:\w+ ){0,3}game|gamestop|ps[45]|playstation|xbox|nintendo|switch)\b/i;

/** Game deals, for PC games only: the source has no console prices. */
export const gameTools = (text: string): string[] => {
  const t = (text || '').slice(0, 600);
  return WANTS_GAME_PRICE.test(t) && !NOT_GAME_PRICE.test(t) ? ['find_game_deals'] : [];
};

// ── A medicine ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The medicine leaflet, when someone asks about a medicine: they name it, and seldom say "medicine". */
export const medicineTools = (text: string): string[] => {
  const t = (text || '').slice(0, 600);
  if (NOT_MEDICINE.test(t)) return [];
  return (MEDICINE_NAME.test(t) && ASKS_MEDICINE.test(t)) || MEDICINE_PHRASE.test(t) ? ['read_medicine_label'] : [];
};

// ── The night sky ──────────────────────────────────────────────────────────────────────────────────────────────────────

const PLANET = String.raw`(?:mercury|venus|mars|jupiter|saturn|uranus|neptune)`;
const WANTS_SKY = new RegExp(
  [
    // "what is that bright thing in the west", "which star is that near the moon"
    String.raw`\b(?:what|which)(?:['\u2019]?s| is| are| was| were)?\b[^.?!\n]{0,30}\b(?:lights?|stars?|dots?|thing|object|planets?|orb)\b[^.?!\n]{0,40}\b(?:in|above|over|near|next to|beside|below|under|low|high|to)\b[^.?!\n]{0,20}\b(?:sky|(?:north|south)?[ -]?(?:east|west)|north|south|moon|horizon|overhead|sunset|sunrise)\b`,
    String.raw`\b(?:night sky|sky tonight|tonight['\u2019]?s sky|star ?gazing|stargaze|(?:sky|star) (?:map|chart)|milky way|naked eye planets?|planet(?:ary)? (?:parade|alignment)|evening star|morning star)\b`,
    String.raw`\b(?:meteor(?:s| showers?)?|shooting stars?|perseids?|geminids?|quadrantids?|leonids?|orionids?|lyrids?|taurids?|ursids?|draconids?|(?:eta|delta) aquari[ia]ds?)\b`,
    String.raw`\b(?:northern|southern) lights\b|\baurora (?:borealis|australis|forecast|tonight|chance|alert)\b|\b(?:see|watch|chase|spot|chance of) (?:the |an )?aurora\b`,
    String.raw`\b(?:lunar|solar|total|partial|annular|next|see (?:the|an)|when is the) (?:\w+ )?eclipses?\b|\beclipse (?:of the|from|here|in|over|times?|visible)\b`,
    String.raw`\b(?:full|new|blood|super|harvest|crescent|quarter) ?moon\b|\bmoon(?: |-)?(?:phases?|rises?|sets?|light|tonight)\b|\bphase of the moon\b|\b(?:where|when) (?:is|does|will) the moon\b`,
    String.raw`\b(?:see|spot|watch|when does|pass(?:es)?(?: of)?|overhead)\b[^.?!\n]{0,25}\b(?:the )?(?:iss|space station)\b|\b(?:iss|space station)\b[^.?!\n]{0,25}\b(?:pass(?:es)?|overhead|fl(?:y|ies)|visible|tonight|sighting|cross(?:es)?)\b`,
    String.raw`\b${PLANET}\b[^.?!\n]{0,50}\b(?:tonight|tomorrow night|this (?:evening|week|month)|visible|sky|rises?|sets?|naked eye|telescope|binoculars|look(?:ing)? (?:for|up)|in the (?:east|west|north|south)|from here)\b`,
    String.raw`\b(?:see|find|spot|where is|where['\u2019]s|when is|is|are|which)\b[^.?!\n]{0,30}\b(?:${PLANET}|planets?|constellations?|orion|big dipper|southern cross|polaris|sirius)\b[^.?!\n]{0,40}\b(?:tonight|visible|up|now|sky|from (?:here|my)|this (?:evening|week|month)|at night)\b`,
    String.raw`\b(?:when|what time)\b[^.?!\n]{0,30}\b(?:really dark|fully dark|dark enough|astronomical (?:twilight|dusk|dawn))\b`
  ].join('|'),
  'i'
);
/** A singer, a car, a program, a chocolate bar, a horoscope, or something to write: other tools, or none. */
const NOT_SKY =
  /\b(?:bruno mars|mars bars?|mars (?:rover|mission|landing|colony)|venus williams|(?:my|a|the|used) (?:mercury|saturn) (?:dealer|car|sedan|outboard|vue|ion)|mercury (?:thermometer|poison\w*|levels?|in fish|retrograde)|astrolog\w*|horoscopes?|zodiac|retrograde|eclipse (?:ide|plugin|cross|gum)|twilight saga|total eclipse of the heart|moonlight (?:sonata|the film|movie)|(?:movie|film|song|album|band|lyrics|novel|book|game|stocks?|shares?|share price|wallpapers?|tattoos?) (?:\w+ ){0,3}(?:venus|mars|saturn|jupiter|moon|aurora|eclipse|northern lights)|(?:write|draw|paint|generate|create|make|design) (?:me )?(?:a|an|the|some) (?:\w+ ){0,3}(?:poem|story|song|picture|image|painting|logo|comic|poster|scene|website|app))\b/i;

/** The night sky: people name a light, a planet or a shower, and seldom say "astronomy". */
export const skyTools = (text: string): string[] => {
  const t = (text || '').slice(0, 600);
  return WANTS_SKY.test(t) && !NOT_SKY.test(t) ? ['sky_tonight'] : [];
};

// ── Books ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const BOOK = String.raw`(?:books?|novels?|novellas?|audio ?books?|e-?books?|paperbacks?|hardcovers?|memoirs?|biograph(?:y|ies)|short stories|poetry collections?|cook ?books?|page[- ]turners?)`;
/** A person looking for something to read, or asking about one book. */
const WANTS_BOOK = new RegExp(
  [
    // "book" is a verb too ("book a table", "I want to book flights"), so one book has to be named as a thing.
    String.raw`\b(?:a|an|the|this|that|which|what|any|some|good|great|best|short|long|funny|new|old|other|similar|next|favou?rite|free|\d+)\s(?:[\w'’-]+\s){0,3}${BOOK}\b(?!\s(?:a|an|my|me|us|flights?|tickets?|hotels?|tables?|rooms?)\b)`,
    String.raw`\b(?:books|novels|audio ?books|cook ?books)\s(?:about|like|by|on|for|with|similar|set|in|to|under|over|from|written|i)\b`,
    String.raw`\b${BOOK}\s(?:recommendations?|suggestions?|club|review)\b`,
    String.raw`\b(?:what|which|something|anything|stuff)\b[^.?!\n]{0,40}\b(?:to|should i|shall i|can i)\sread\b(?!\s(?:this|the|my)\b)`,
    String.raw`\b(?:translations?|editions?|paperback|hardcover|audio ?book|sequels?)\s(?:of|to|is|should|for)\b`,
    String.raw`\b(?:who wrote|by the author of|books? .{0,30}\blines?\b|isbn|librivox|project gutenberg|gutenberg\.org|standard ebooks|open library)\b`
  ].join('|'),
  'i'
);
/** Their own list and how far they are. */
const OWN_SHELF =
  /\b(?:my (?:reading (?:list|shelf|log|goal)|book ?shelf|shelf|books|novel|to[- ]read (?:list|pile)|tbr)|(?:reading|to[- ]read|book) (?:list|shelf|pile|goal)|(?:i(?:['’]m| am) on|i(?:['’]ve| have)? (?:got|reached)(?: to)?) page \d+|(?:i(?:['’]ve| have)? )?(?:just )?read \d+ (?:more )?pages|(?:i(?:['’]ve| have)? )?(?:just |finally )?(?:finished|started) (?:reading|the (?:book|novel))|what am i (?:currently )?reading|what (?:should|shall|do|can) i read (?:next|now|after)|how many books (?:have|did) i)\b/i;
/** Accounts, orders and comics made here have books of their own. */
const NOT_BOOKS = /\b(?:order books?|(?:close|balance|keep|cook|do) (?:the|my|our) books|book ?keep(?:ing|er)|book (?:value|entry|building|ratio)|price[- ]to[- ]book|by the book|comic books?|(?:want|need|like|have|help me|how|please|can (?:you|i|we)) (?:to )?book (?:a|an|the|my|me|us|it|this|that|flights?|tickets?|hotels?)|^book (?:a|an|the|my|me|us|it|this|that|flights?|tickets?|hotels?))\b/i;

/** The book finder and the person's shelf: "what should I read next" is a question for both. */
export const bookTools = (text: string): string[] => {
  const t = (text || '').trim().slice(0, 600);
  if (NOT_BOOKS.test(t)) return [];
  if (OWN_SHELF.test(t)) return ['show_reading_shelf', 'search_books'];
  return WANTS_BOOK.test(t) ? ['search_books'] : [];
};

// ── Something to cook ────────────────────────────────────────────────────────────────────────────────────────────────

const DISH = String.raw`(?:soups?|stews?|curr(?:y|ies)|chil(?:l)?i|sauces?|gravy|broth|stock from|bread|sourdough|dough|pizzas?|pasta|lasagn[ae]|risotto|noodles|ramen|rice|dal|biryani|paella|tacos?|burritos?|enchiladas?|quesadillas?|guacamole|hummus|salsa|falafel|cakes?|cookies|brownies|muffins|pancakes?|waffles?|cr[e\u00ea]pes?|scones?|pies?|crumble|pudding|cheesecakes?|frosting|omelett?e?s?|(?:scrambled |fried |poached |boiled )?eggs|quiche|frittata|meatballs?|meatloaf|burgers?|steaks?|chicken|turkey|salmon|roast|potatoes|fries|dumplings?|stir[- ]fry|casserole|salad(?: dressing)?|marinade|jam|yog(?:h)?urt|granola|porridge)`;
/** How a dish is made: people name the dish, and seldom say "recipe". */
const WANTS_DISH = new RegExp(
  [
    String.raw`\bhow (?:do|can|should|would) (?:i|you|we) (?:best |properly )?(?:cook|bake|roast|grill|fry|saut[e\u00e9]|braise|poach|steam|simmer)\b`,
    String.raw`\bhow (?:(?:do|can|should|would) (?:i|you|we)|to) (?:make|prepare) (?:\w+[ -]){0,4}${DISH}\b`,
    String.raw`\bwhat (?:can|could|should|shall) (?:i|we) (?:cook|bake|make (?:for (?:dinner|lunch|breakfast|supper|dessert)|with (?:my |the |these |this |some |leftover )?(?:\w+[ -]){0,2}${DISH}))\b`
  ].join('|'),
  'i'
);
/** A stock, a slice of a chart or a book that is cooked, and food that is only talked about. */
const NOT_DISH = /\b(?:cook (?:the )?books|pie charts?|cookies? (?:banner|consent|policy)|(?:http|browser|session|tracking) cookies|minecraft|roblox|website|app)\b/i;

/** Recipes from real pages, and the kitchen screen one of them opens on. */
export const cookTools = (text: string): string[] => {
  const t = (text || '').slice(0, 600);
  return WANTS_DISH.test(t) && !NOT_DISH.test(t) ? ['find_recipe', 'cook_along'] : [];
};

// ── Is it true ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** A claim someone wants looked into: a rumour, a health claim, "does X cause Y", whether a paper was withdrawn. */
const WANTS_CHECK = new RegExp(
  [
    String.raw`\bis (?:it|this|that|the \w+) (?:really |actually |even )?(?:true|a fact|a myth|a hoax|fake(?: news)?|real|legit|accurate|debunked|proven|made up)\b`,
    String.raw`\b(?:fact[- ]?check|debunk(?:ed)?|claim check|(?:check|verify|test|assess|weigh) (?:this|the|that|a|my) claim|myth or|true or false:?|old wives['\u2019]? tale|urban legend|conspiracy theor(?:y|ies)|rumou?rs?|hoax)\b`,
    String.raw`\b(?:evidence|proof) (?:for|against|that|behind|on whether|of)\b|\b(?:is there|any|what(?:['\u2019]s| is)(?: the)?|how (?:good|strong) is the) (?:\w+ )?(?:evidence|proof|scientific basis)\b`,
    String.raw`\b(?:what (?:does|do) (?:the )?(?:science|research|evidence|stud(?:y|ies)|experts?) (?:really |actually )?say|(?:do|does|have|has|are there) (?:any )?(?:stud(?:y|ies)|research|science) (?:\w+ )?(?:show|support|prove|back|found|on)|scientifically (?:proven|proved|true)|both sides of)\b`,
    String.raw`\b(?:does|do|did|can|could|will|would) (?:[^.?!\n]{2,60}? )(?:really |actually )?(?:cause|cure|prevent|stunt|lead to|make (?:you|people|kids|children)|damage|harm|boost|raise your|lower your|trigger|treat|kill|ruin|slow (?:ageing|aging)|help (?:with|against|you))\b`,
    String.raw`\bdid (?:[^.?!\n]{2,80}? )?(?:really|actually)\b`,
    String.raw`\b(?:paper|study|article|trial)\b[^.?!\n]{0,80}\b(?:retracted|withdrawn|retraction)\b|\b(?:retracted|withdrawn) (?:paper|study|article)\b`,
    String.raw`\b(?:i (?:just )?(?:heard|read|saw)|people (?:say|claim)|they say|someone (?:told me|said)|my \w+ (?:says|claims|swears)) (?:somewhere |online )?that\b`
  ].join('|'),
  'i'
);
/** The same words about code, sums, or a thing that is broken. */
const NOT_A_CLAIM = /\b(?:code|function|compile[rd]?|exception|stack ?trace|bug|deploy|css|html|sql|python|javascript|typescript|regex|api|memory leak|crash(?:es|ing)?|error|equation|theorem|integral|proof by|poem|story|lyrics)\b/i;

/** The evidence board, when someone asks whether something is so. */
export const claimTools = (text: string): string[] => {
  const t = (text || '').slice(0, 600);
  return WANTS_CHECK.test(t) && !NOT_A_CLAIM.test(t) ? ['check_claim'] : [];
};

// ── All of them ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** The tools a message asks for in its own words, in any of the app's languages: for the menu and for open_toolbox. */
export const askedTools = (text: string): string[] =>
  uniq([marketTools, currencyTools, medicineTools, homeTools, skyTools, gameTools, shoppingTools, carTools, bookTools, claimTools, cookTools, otherLanguageTools].flatMap((tools) => tools(text)));

// ── Pictures ────────────────────────────────────────────────────────────────────────────────────────────────────────

const PICTURE_NOUN = String.raw`(?:picture|image|illustration|drawing|painting|sketch|portrait|wallpaper|poster|logo|icon|sticker|avatar|cartoon|artwork|watercolou?r|cover art|album cover|book cover|thumbnail|background image|photo)`;
const MAKE = String.raw`(?:draw|paint|sketch|illustrate|generate|create|make|design|render|produce|give me|i (?:want|need|'?d like)|can you (?:do|make))`;
/** "Draw a cat on a skateboard": these verbs need no noun. */
const DRAW_VERB = /(?:^|[.!?\n]\s*|\b(?:please|can you|could you|would you|will you|now|then|and|to|just|let'?s|you)\s+)(?:draw|paint|sketch|illustrate)\s+(?!(?:a |an |the |some |me )*(?:conclusions?|attention|comparisons?|parallels?|distinctions?|inspiration|blood|near|from|on|up|out|a line|the line|lines? between|house|room|wall|fence|door|walls|kitchen|bedroom|(?:my|our|your|his|her) (?:\w+ )?(?:house|room|walls?|car|fence|deck|kitchen|bedroom|nails|door)))/i;
const MAKE_PICTURE = new RegExp(String.raw`\b${MAKE}\b[^.?!\n]{0,60}\b${PICTURE_NOUN}s?\b`, 'i');
const PICTURE_OF = new RegExp(String.raw`^\s*(?:a |an |the )?(?:\w+ ){0,3}${PICTURE_NOUN} (?:of|showing|with)\b`, 'i');
/** Reading, finding, sorting or placing pictures, and things only named after one. */
const NOT_A_PICTURE =
  /^\s*(?:how|why|what|when|where|who|is|are|does|did)\b|\b(?:find|search|look (?:for|up)|show me (?:some |a few |the )?(?:photos?|pictures?|images?|pics?)|(?:photos?|pictures?|images?) (?:from|taken)|google images|profile (?:picture|photo|image)|(?:explain|describe|analy[sz]e|read|transcribe|caption|identify|resize|compress|convert|crop|upload|delete|remove|save|download|open|extract|what(?:'s| is) in) (?:\w+ ){0,3}(?:picture|image|photo|drawing|logo|icon)s?|(?:picture|image|photo|icon|avatar|logo|thumbnail) (?:component|tag|element|library|classifier|recognition|processing|size|file|format|upload(?:er)?|gallery|carousel|url|prompt)s?|(?:landing|web|home) ?page|website|web ?app|component|css|html|svg|react|tailwind|flow ?chart|chart|graph|diagram|table|dashboard|mind ?map|org chart|plot|heat ?map|timeline|spreadsheet|slides?|presentation|deck|comics?(?: strip| page| story)?\b(?! (?:book )?(?:style|art|cover|look))|floor plan|(?:draw|drawn|jump(?:ing)? to) (?:a |any |some |the )?(?:conclusions?|attention|comparisons?|parallels?|distinctions?)|big(?:ger)? picture|the full picture|picture this|draw me a map|map of)\b/i;

/** The message asks for a NEW picture. A chart, a page, a found photo, or a picture sent along to read is not one. */
export const wantsPicture = (text: string, opts: { hasPicture?: boolean } = {}): boolean => {
  const t = (text || '').trim();
  if (!t || opts.hasPicture) return false;
  const lead = t.slice(0, 600);
  if (NOT_A_PICTURE.test(lead)) return false;
  return DRAW_VERB.test(lead) || MAKE_PICTURE.test(lead) || PICTURE_OF.test(lead);
};

// ── The person's own accounts ───────────────────────────────────────────────────────────────────────────────────────

export type AccountId = 'gmail' | 'google_calendar' | 'google_drive' | 'google_sheets';

/** How each account is said, and the tools that read it. Drafts and event cards need no account and are not here. */
export const ACCOUNTS: Record<AccountId, { name: string; holds: string; reads: string[] }> = {
  gmail: { name: 'Gmail', holds: 'your email', reads: ['gmail_search', 'gmail_inbox', 'gmail_unread'] },
  google_calendar: { name: 'Google Calendar', holds: 'your calendar', reads: ['calendar_agenda', 'calendar_find_free_time'] },
  google_drive: { name: 'Google Drive', holds: 'your files', reads: ['drive_search'] },
  google_sheets: { name: 'Google Sheets', holds: 'your sheets', reads: ['sheets_read'] }
};

const MAIL = String.raw`(?:e-?mails?|gmail|inbox|mail)`;
const READS: { account: AccountId; tools: string[]; when: RegExp }[] = [
  { account: 'gmail', tools: ['gmail_unread', 'gmail_inbox'], when: new RegExp(String.raw`\b(?:unread|new) (?:${MAIL}|messages?)\b|\bany(?:thing)? new in my ${MAIL}\b`, 'i') },
  {
    account: 'gmail',
    tools: ['gmail_search'],
    when: new RegExp(
      String.raw`\b(?:my|the) (?:\w+ )?${MAIL}\b(?! (?:address|client|list|template|marketing|campaign))|\b(?:sent|emailed|wrote|messaged) (?:to )?me\b|\bemails? from\b|\bdid \w+(?: \w+)? (?:reply|respond|write back|email)\b|\b(?:my|search) messages\b|\bin my inbox\b|\bwhat did \w+(?: \w+)? (?:send|say|write)\b(?=.*\b(?:me|us)\b)`,
      'i'
    )
  },
  {
    account: 'google_calendar',
    tools: ['calendar_find_free_time', 'calendar_agenda'],
    when: /\b(?:am i|are we|when (?:am i|are we)|i'?m) (?:free|available|busy)\b|\bmy (?:free time|availability)\b|\bfree (?:slot|time) (?:in|on) my\b|\bplan my (?:week|day)\b/i
  },
  {
    account: 'google_calendar',
    tools: ['calendar_agenda'],
    when: /\bmy (?:\w+ )?(?:calendar|schedule|agenda|meetings?|appointments?)\b|\bnext meeting\b|\bwhat(?:'s| is| do i have) (?:on|coming up)(?: for me)?\b(?=.*\b(?:today|tomorrow|week|calendar|monday|tuesday|wednesday|thursday|friday)\b)|\bwhat do i have (?:today|tomorrow|this week|next week|on)\b/i
  },
  {
    account: 'google_sheets',
    tools: ['sheets_read'],
    when: /\bmy (?:\w+ )?(?:google )?(?:spread)?sheets?\b|\bin (?:google )?sheets\b/i
  },
  {
    account: 'google_drive',
    tools: ['drive_search'],
    when: /\b(?:in|on|from|search|check) (?:my |our |the )?(?:google )?drive\b|\bmy (?:google )?drive\b|\bmy (?:files|documents|docs|folders?|google docs?)\b|\b(?:shared with me|i shared)\b/i
  }
];

/** Which of the person's accounts a message is about, and the tools that read them. */
export const personalReads = (text: string): { account: AccountId; tools: string[] }[] => {
  const t = text || '';
  const found = new Map<AccountId, string[]>();
  for (const { account, tools, when } of READS) {
    if (!when.test(t)) continue;
    found.set(account, uniq([...(found.get(account) || []), ...tools]));
  }
  return [...found].map(([account, tools]) => ({ account, tools }));
};

/** Something with a date to keep. It becomes an event card the person confirms, so it needs no linked account. */
const REMINDER =
  /\bremind me\b|\bset (?:a |an )?(?:reminder|alarm)\b|\b(?:put|add|get) (?:it|this|that|them|these|those|\w+(?: \w+){0,5}) (?:on|to|in) (?:my |the )?calendar\b|\bschedule (?:it|this|that|a|an)\b/i;
export const wantsReminder = (text: string): boolean => REMINDER.test(text || '');

// ── The last step on another site ───────────────────────────────────────────────────────────────────────────────────

const CODESPACE = /\bcodespaces?\b/i;
const NEW_REPO = /\b(?:create|make|start|open|new|set ?up|need)\b[^.?!\n]{0,40}\b(?:repo|repository)\b/i;
const NOT_NEW_REPO = /\b(?:issue|pull request|branch|file|folder|commit|release|readme|workflow|(?:in|on|from|to|for|of) (?:my|the|this|that|our|a) (?:\w+ )?(?:repo|repository))\b/i;

/** The message asks for a page on GitHub that opens with its details filled in. */
export const officialPageAsked = (text: string): 'codespace' | 'new_repo' | null => {
  const t = text || '';
  if (CODESPACE.test(t) && /\b(?:open|start|launch|create|make|spin up|set ?up|run|new|resume|give me|get me|can you|could you)\b/i.test(t)) return 'codespace';
  return NEW_REPO.test(t) && !NOT_NEW_REPO.test(t) ? 'new_repo' : null;
};
