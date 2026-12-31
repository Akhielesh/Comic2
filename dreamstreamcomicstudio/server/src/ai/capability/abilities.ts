// What the app can do, said once. The prompt's short map, the check for a wrong "I can't", the toolbox and the next
// steps card all read this list, so they never disagree about what is possible.

import { PLATFORM_ROLLOUT_TOOL_NAMES } from '../../../../toolCatalog.js';
import { needsFreshData } from '../chatIntent.js';
import { youtubeVideoIdsIn } from '../../../../shared/videoUrl.js';
import { DESIGN3D_TOOL_NAME } from '../../../../shared/design3d/index.js';
import { is3DDesignIntent } from './design3dIntent.js';
import { ACCOUNTS, carTools, currencyTools, gameTools, homeTools, marketTools, officialPageAsked, personalReads, shoppingTools, skyTools, wantsPicture, wantsReminder, type AccountId } from './intents.js';
import { toolRunnable } from './toolset.js';

export type AbilityId =
  | 'picture'
  | 'show'
  | 'video'
  | 'markets'
  | 'weather'
  | 'sky'
  | 'news'
  | 'flights'
  | 'shopping'
  | 'homes'
  | 'game_deals'
  | 'cars'
  | 'places'
  | 'currency'
  | 'gmail'
  | 'google_calendar'
  | 'google_drive'
  | 'google_sheets'
  | 'remind'
  | 'watch'
  | 'official'
  | 'design_3d'
  | 'chart'
  | 'files'
  | 'code'
  | 'web';

/**
 * What a turn may do, worked out from the plan that will really run (routes/chat.ts capabilityFor), so a turn moved to
 * free models after its usage ran out is described as that turn. Plain data: no tool and no key in it.
 */
export interface CapabilityState {
  signedIn: boolean;
  /** Connected accounts are kept out of this reply (a free model, or a provider not confirmed for them). */
  withheld: boolean;
  /** Connector ids this person has linked. */
  linked: string[];
  /** Accounts this person could link right now with one tap. */
  connectable: AccountId[];
  /** This turn's model may read linked accounts: never a free one, nor a provider not confirmed for them. */
  readsAccounts: boolean;
  /** A new picture: 'draw' makes one here, 'offer' puts a draw button in the chat. */
  picture: 'draw' | 'offer' | 'none';
  /** This page saves live boards. */
  boards: boolean;
  /** The shared email and slide drafts are open to this person. */
  drafts: boolean;
  /** 3D designs are open to this person (CHAT_3D_DESIGN). */
  design3d: boolean;
}

export interface Ability {
  id: AbilityId;
  /** The tools that do it, best first. */
  tools: string[];
  /** The person's words ask for it. */
  asked: (text: string) => boolean;
  /** What a denial of it is about, looked for beside "I can't". */
  denied: RegExp;
}

const has = (re: RegExp) => (text: string): boolean => re.test(text);
const reads = (account: AccountId) => (text: string): boolean => personalReads(text).some((p) => p.account === account);

export const ABILITIES: readonly Ability[] = [
  {
    id: 'picture',
    tools: ['generate_image', 'offer_picture'],
    asked: (t) => wantsPicture(t),
    denied:
      /\b(?:creat\w*|generat\w*|draw\w*|mak(?:e|ing)|produc\w*|paint\w*|sketch\w*|illustrat\w*|render\w*|design\w*|provid\w*)\b[^.!?\n]{0,60}\b(?:images?|pictures?|illustrations?|drawings?|visuals?|art(?:work)?|graphics?|photos?|logos?|posters?|wallpapers?|paintings?|sketch(?:es)?|portraits?|icons?)\b|\b(?:draw|paint|sketch|illustrate)\b|\b(?:image|picture|art)[- ](?:generation|creation|making)\b|\btext[- ](?:based|only)\b/i
  },
  {
    id: 'show',
    tools: ['image_search'],
    asked: has(/\b(?:show|find|see|get|display|send)\b[^.?!\n]{0,40}\b(?:pictures?|photos?|images?|pics?)\b|\b(?:pictures?|photos?|images?|pics?) of\b|\bwhat (?:does|do|did) [^?\n]{1,60} look like\b/i),
    denied: /\b(?:display|show|send|share|embed|attach|provide|find|search for|pull up|see)\b[^.!?\n]{0,60}\b(?:images?|pictures?|photos?|visuals?|pics?)\b|\btext[- ](?:based|only)\b/i
  },
  {
    id: 'video',
    tools: ['check_video', 'video_search'],
    asked: (t) => youtubeVideoIdsIn(t).length > 0 || /\b(?:videos?|clips?|trailers?|youtube|tutorials?)\b/i.test(t),
    denied: /\b(?:youtube|videos?|clips?|trailers?)\b/i
  },
  {
    id: 'markets',
    tools: ['get_stock', 'compare_stocks', 'crypto_price', 'build_portfolio'],
    asked: (t) => marketTools(t).length > 0 || /\b(?:stocks?|shares?|share price|bitcoin|ethereum|crypto|btc|eth|gold price|oil price)\b/i.test(t),
    denied:
      /\b(?:stock|share|market|crypto\w*|bitcoin|ticker|quotes?|prices?|financial)\b|\b(?:real[- ]time|live|current|up[- ]to[- ]date) (?:data|information|figures|prices?|quotes?|numbers)\b/i
  },
  {
    id: 'weather',
    tools: ['get_weather'],
    asked: has(/\b(?:weather|forecast|temperature|rain(?:ing)?|snow(?:ing)?|humid(?:ity)?|umbrella)\b/i),
    denied: /\b(?:weather|forecasts?|temperature|conditions)\b|\b(?:real[- ]time|live|current|up[- ]to[- ]date) (?:data|information|conditions)\b/i
  },
  {
    id: 'sky',
    tools: ['sky_tonight'],
    asked: (t) => skyTools(t).length > 0,
    denied: /\b(?:night sky|sky|planets?|stars?|constellations?|moon|eclipses?|meteors?|aurora|(?:northern|southern) lights)\b|\b(?:real[- ]time|live|current|up[- ]to[- ]date) (?:data|information|conditions)\b/i
  },
  {
    id: 'news',
    tools: ['get_news', 'web_search'],
    asked: has(/\b(?:news|headlines?|breaking|latest on|what happened)\b/i),
    denied: /\b(?:news|headlines?|current events|recent events|latest)\b|\b(?:real[- ]time|live|current|up[- ]to[- ]date) (?:data|information|updates?)\b/i
  },
  {
    id: 'flights',
    tools: ['search_flights', 'get_flight_status'],
    asked: has(/\b(?:flights?|airfares?|plane tickets?|fly (?:from|to))\b/i),
    denied: /\b(?:flights?|fares?|airlines?|airfares?|tickets?)\b/i
  },
  {
    id: 'shopping',
    tools: ['find_products', 'web_search'],
    asked: (t) => shoppingTools(t).length > 0,
    denied: /\b(?:products?|shops?|shopping|stores?|retailers?|offers?|deals?|where to buy|in stock|availability)\b/i
  },
  {
    id: 'homes',
    tools: ['rent_or_buy'],
    asked: (t) => homeTools(t).length > 0,
    denied: /\b(?:mortgages?|home loans?|rent(?:ing)? (?:or|vs|versus) buy(?:ing)?|house prices?|home prices?)\b/i
  },
  {
    id: 'game_deals',
    tools: ['find_game_deals', 'web_search'],
    asked: (t) => gameTools(t).length > 0,
    denied: /\b(?:games?|steam|prices?|deals?|discounts?|sales?)\b/i
  },
  {
    id: 'cars',
    tools: ['compare_cars', 'web_search'],
    asked: (t) => carTools(t).length > 0,
    denied: /\b(?:cars?|vehicles?|trucks?|suvs?|mpg|fuel (?:use|economy)|crash (?:tests?|ratings?)|vin|model years?)\b/i
  },
  {
    id: 'places',
    tools: ['find_places', 'show_map', 'get_directions'],
    asked: has(/\b(?:near me|nearby|restaurants?|cafes?|coffee|hotels?|pharmacy|directions|route (?:to|from)|on a map|where (?:is|can i)|map of)\b/i),
    denied: /\b(?:maps?|directions|routes?|nearby|places|restaurants?|businesses|locations?|opening hours)\b/i
  },
  {
    id: 'currency',
    tools: ['convert_currency', 'exchange_rate'],
    asked: (t) => currencyTools(t).length > 0 || /\b(?:convert \$?[\d.,]+|currency|usd|eur|gbp|inr|jpy|rupees?)\b/i.test(t),
    denied: /\b(?:exchange rates?|currency|currencies|conversion rates?)\b/i
  },
  {
    id: 'google_calendar',
    tools: ACCOUNTS.google_calendar.reads,
    asked: reads('google_calendar'),
    denied: /\b(?:calendar|schedule|agenda|meetings?|appointments?|availability|events?)\b|\bpersonal (?:data|information|accounts?)\b/i
  },
  {
    id: 'gmail',
    tools: ACCOUNTS.gmail.reads,
    asked: reads('gmail'),
    denied: /\b(?:e-?mails?|gmail|inbox|messages?|mail)\b|\bpersonal (?:data|information|accounts?)\b/i
  },
  {
    id: 'google_sheets',
    tools: ACCOUNTS.google_sheets.reads,
    asked: reads('google_sheets'),
    denied: /\b(?:google sheets?|spreadsheets?|sheets?)\b/i
  },
  {
    id: 'google_drive',
    tools: ACCOUNTS.google_drive.reads,
    asked: reads('google_drive'),
    denied: /\b(?:drive|files?|documents?|docs|folders?)\b/i
  },
  {
    id: 'remind',
    tools: ['calendar_create_events', 'calendar_create_event'],
    asked: wantsReminder,
    denied: /\b(?:reminders?|remind|alarms?|calendar|schedule|events?|appointments?)\b/i
  },
  {
    id: 'watch',
    tools: ['create_monitor', 'pin_live_board'],
    asked: has(/\b(?:monitor|keep (?:an )?eye on|keep track of|track|watch (?:the|my|this)|live updates?|auto(?:matically)? (?:refresh|update))\b/i),
    denied: /\b(?:monitor(?:ing)?|track(?:ing)?|keep (?:an )?eye|watch(?:ing)?|continuous(?:ly)?|auto(?:matic(?:ally)?)?[- ]?(?:refresh|updat)\w*|live updates?|ongoing)\b/i
  },
  {
    id: 'official',
    tools: ['official_page'],
    asked: (t) => officialPageAsked(t) !== null,
    denied: /\b(?:codespaces?|repo(?:sitor(?:y|ies))?|github)\b/i
  },
  {
    id: 'design_3d',
    tools: [DESIGN3D_TOOL_NAME],
    asked: is3DDesignIntent,
    denied: /\b3-?d\b|\b(?:three[- ]dimensional|holograms?|cad)\b/i
  },
  {
    id: 'chart',
    tools: ['render_chart', 'render_table', 'show_metrics'],
    asked: has(/\b(?:charts?|graphs?|plot|histogram|pie chart|bar chart|line chart|visuali[sz]e)\b/i),
    denied: /\b(?:charts?|graphs?|plots?|visuali[sz]ations?|visuals?|diagrams?)\b|\btext[- ](?:based|only)\b/i
  },
  {
    id: 'files',
    tools: ['generate_document', 'run_python', 'convert_data', 'generate_bundle', 'deck_create'],
    asked: has(/\b(?:pdf|docx?|word (?:doc(?:ument)?|file)|xlsx?|excel|csv|pptx?|powerpoint|zip|downloadable|download|export|attach(?:ment)?|as a file)\b/i),
    denied:
      /\b(?:creat\w*|generat\w*|produc\w*|mak(?:e|ing)|attach\w*|export\w*|provid\w*|send\w*|sav(?:e|ing)|upload\w*|convert\w*|giv(?:e|ing)|deliver\w*|offer\w*|download\w*)\b[^.!?\n]{0,60}\b(?:files?|pdfs?|docx?|documents?|spreadsheets?|excel|xlsx|csv|powerpoints?|pptx|zip|attachments?|downloads?|download links?)\b/i
  },
  {
    id: 'code',
    tools: ['run_python'],
    asked: has(/\b(?:run|execute|test)\b[^.?!\n]{0,40}\b(?:code|script|python|program|snippet|it)\b|\b(?:calculate|compute|simulate)\b/i),
    denied: /\b(?:run|execut\w*|test)\b[^.!?\n]{0,40}\b(?:code|scripts?|python|programs?|snippets?|it|this)\b|\bcode execution\b/i
  },
  {
    id: 'web',
    tools: ['web_search', 'read_url'],
    asked: (t) =>
      needsFreshData(t) || /https?:\/\/|\bwww\.|\b(?:search|look (?:it |this |that )?up|google|browse|online|on the (?:web|internet)|website|web ?page|link|article)\b/i.test(t),
    denied:
      /\b(?:brows(?:e|ing)|internet|online|the web|web ?(?:sites?|pages?|search(?:es)?)|links?|urls?|articles?|external (?:sites?|sources?|content))\b|\b(?:real[- ]time|live|current|up[- ]to[- ]date|latest|recent) (?:data|information|info|events?|updates?|figures|prices?|results?|sources?|access)\b/i
  }
];

const BY_ID = new Map(ABILITIES.map((a) => [a.id, a]));
export const abilityById = (id: AbilityId): Ability => BY_ID.get(id)!;
export const abilityOfTool = (tool: string): Ability | undefined => ABILITIES.find((a) => a.tools.includes(tool));

export const isAccountAbility = (id: AbilityId): id is AccountId => Object.hasOwn(ACCOUNTS, id);

/** The abilities a message asks for, most particular first ("web" is last: almost anything can be looked up). */
export const abilitiesAsked = (text: string): Ability[] => ABILITIES.filter((a) => a.asked(text));

/** The tools of an ability this turn could use, best first. */
export const toolsForAbility = (ability: Ability, state: CapabilityState): string[] =>
  ability.tools.filter((name) => {
    if (!toolRunnable(name)) return false;
    if (isAccountAbility(ability.id)) return !state.withheld && state.linked.includes(ability.id);
    if (name === 'generate_image') return state.picture === 'draw';
    if (name === 'offer_picture') return state.picture === 'offer';
    if (name === 'pin_live_board') return state.boards;
    if (PLATFORM_ROLLOUT_TOOL_NAMES.includes(name)) return state.drafts;
    if (name === DESIGN3D_TOOL_NAME) return state.design3d;
    return true;
  });
