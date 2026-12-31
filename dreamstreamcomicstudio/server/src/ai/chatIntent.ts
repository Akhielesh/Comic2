// What a message asks for, read from its words alone: a greeting, a knowledge question the model can
// answer by itself, or something that needs fresh data. Used to pick the model tier, the first-token
// deadline and which lookups a turn can skip (ai/chat.ts, ai/chatChain.ts, routes/chat.ts).

// A clearly trivial / conversational message that needs no live web grounding:
// greetings, thanks, acknowledgements, or a bare arithmetic ask. Used to skip the
// always-on web plugin (which fires a search round-trip on EVERY message) for inputs
// like "hi"/"thanks"/"2+2" — the single biggest reason the SIMPLEST chats felt slow.
// The model still keeps the web_search TOOL, so a real question grounds the instant it
// needs to; we're only dropping the reflexive search on inputs that can't benefit.
const TRIVIAL_CHAT_RE =
  /^(?:hi+|hey+|hello+|yo|sup|hiya|howdy|gm|gn|good (?:morning|afternoon|evening|night)|thanks?|thank you|thank you so much|thx|ty|tysm|ok(?:ay)?|k|cool|nice|great|awesome|perfect|got it|gotcha|sounds good|understood|lol|haha|hehe|np|no problem|yw|you're welcome|please|yes|no|yep|yup|nope|nah|sure|right|bye|goodbye|see ya|cya|later|cheers)[\s!.?,]*$/i;
const PURE_ARITHMETIC_RE = /^[\d\s().,+\-*/×÷%^]+\??$/;
const ARITHMETIC_ASK_RE = /^(?:what(?:'s| is| are)?|calc(?:ulate)?|compute|solve|how much is)\s+[\d\s().,+\-*/×÷%^]+\s*\??$/i;

export const isTrivialChat = (text: string): boolean => {
  const t = (text || '').trim();
  if (!t) return true;
  if (t.length <= 80 && TRIVIAL_CHAT_RE.test(t)) return true;
  if (t.length <= 40 && PURE_ARITHMETIC_RE.test(t)) return true;
  if (t.length <= 60 && ARITHMETIC_ASK_RE.test(t)) return true;
  return false;
};

// "Fast lane": a focused, general-knowledge or conversational question the model can answer
// well from its OWN training — it does NOT need live/fresh data (news, prices, weather,
// "latest"), a specific recent year, a web lookup, the user's connected accounts, or a
// multi-step build. For these we lead with the FAST model and skip the always-on web
// round-trip, the same way trivial greetings do — but the web_search TOOL stays on the table,
// so if the model decides it actually needs to ground live, it still can. This is what keeps
// "why is the sky blue?" / "explain recursion" at ~1s instead of paying strong-model + reflexive
// search latency on EVERY message. Deliberately conservative: anything that smells like current
// events, real-time data, a web/connector action or an artifact build stays on the strong path.
const FAST_LANE_DISQUALIFIERS: RegExp[] = [
  // Freshness / current events / real-time
  /\b(latest|current(?:ly)?|today|tonight|right now|as of|this (?:week|month|year|morning|afternoon|evening)|yesterday|tomorrow|recent(?:ly)?|upcoming|news|headlines?|breaking|live|trending|nowadays)\b/i,
  // A specific recent calendar year usually implies "as of <year>" / current state
  /\b20[12]\d\b/,
  // Markets / finance / real-time numbers
  /\b(price[sd]?|stock|shares?|ticker|market cap|quotes?|exchange rate|conversion rate|crypto|bitcoin|ethereum|ipo|earnings)\b/i,
  // Weather / location / "near me"
  /\b(weather|forecast|near me|nearby|open now|opening hours|directions to)\b/i,
  // Events / results / schedules
  /\b(who won|final score|standings|fixtures?|election|when (?:is|are|was|were|does|do|did|will)|release date|out yet)\b/i,
  // Explicit web action
  /\b(search (?:for|the web|online)|look ?up|google (?:it|for)|browse|find (?:me )?(?:online|on the web|on the internet)|on the web|https?:\/\/|www\.)\b/i,
  // The user's connected accounts (needs tools/connectors, not knowledge)
  /\b(my (?:e-?mail|inbox|calendar|drive|files?|messages?|account|schedule)|send (?:an? )?(?:e-?mail|message)|reply to|draft (?:an? )?(?:e-?mail|reply)|add to (?:my )?calendar|schedule (?:a|an|my))\b/i,
  // Multi-step builds / artifact generation (these want the tool loop + strong model)
  /\b(build|generate|create|make|render|design|code|write)\b.{0,24}\b(app|application|website|web ?page|landing page|dashboard|chart|graph|diagram|comic|component|game|spreadsheet|table|report|essay|story)\b/i
];

/**
 * Does this message need FRESH data (news, prices, weather, events, "latest", a recent year, an
 * explicit web lookup)? Only these turns get the always-on web plugin up front; every other turn
 * keeps the web_search tool and searches only if the model decides it must. The first six
 * fast-lane disqualifiers are exactly the freshness signals (connector and build intents are
 * not — they want tools, not a web search).
 */
const FRESHNESS_RES = FAST_LANE_DISQUALIFIERS.slice(0, 6);
const STILL_TRUE_RE = /\b(still|anymore|any more|nowadays|these days|is it open|who (?:is|runs|leads|owns) (?:the )?(?:current|new))\b/i;
export const needsFreshData = (text: string): boolean => {
  const t = (text || '').trim();
  if (!t) return false;
  return FRESHNESS_RES.some((re) => re.test(t)) || STILL_TRUE_RE.test(t);
};

/** The message is about the person: what they told us before, or what is theirs. */
const ABOUT_THEM_RE = /\b(?:my|mine|me|myself|i|i'm|i've|i'd|our|ours|us|we|remember|remind)\b/i;

/** The answer may depend on the person's memory or connected accounts, so those lookups are worth a longer wait. */
export const isAboutThePerson = (text: string): boolean => ABOUT_THEM_RE.test(text || '');

/**
 * Is the message about code, a library, an API or a repository? Only then are the third-party
 * documentation servers (ai/studio/designSystem.ts ALWAYS_ON_STUDIO_MCP_SERVERS) worth contacting.
 */
const REFERENCE_DOCS_RES: RegExp[] = [
  /```|\bcontext7\b|\bdeepwiki\b/i,
  /\b(?:github|gitlab|npm|pypi|pip install|crates?\.io|sdks?|cli|graphql|webhooks?|stack ?trace|type ?error|compile error|code ?base|source code|pull request)\b/i,
  /\b(?:api|library|framework|package|component|hook|plugin|repo(?:sitory)?)\b.{0,40}\b(?:docs?|documentation|reference|version|method|function|parameters?|example|install|import|upgrade|migrat\w+|deprecated)\b/i,
  /\b(?:docs?|documentation|reference|version|method|function|parameters?|example|install|import|upgrade|migrat\w+|deprecated)\b.{0,40}\b(?:api|library|framework|package|repo(?:sitory)?)\b/i,
  /\b(?:typescript|javascript|node\.?js|next\.?js|react(?: native)?|vue(?:\.?js)?|svelte(?:kit)?|angular|tailwind(?:css)?|vite|webpack|express\.?js|django|flask|fastapi|rails|laravel|spring boot|swiftui|jetpack compose|flutter|pytorch|tensorflow|langchain|prisma|supabase|firebase|postgres(?:ql)?|redis|docker|kubernetes|terraform)\b/i
];
export const wantsReferenceDocs = (text: string): boolean => REFERENCE_DOCS_RES.some((re) => re.test(text || ''));

// Shapes that read as an answerable knowledge question rather than an open-ended instruction.
const ANSWERABLE_SHAPE_RE =
  /(?:\?\s*$)|^(?:what|why|how|when|where|who|which|whose|whom|is|are|was|were|do(?:es)?|did|can|could|should|would|will|define|explain|describe|summari[sz]e|tell me|give me (?:a |an |the )?(?:summary|overview|example|definition)|list|name|compare|difference between|meaning of|pros and cons|how (?:do(?: i| you)?|to)|what(?:'s| is) the (?:difference|syntax|meaning))\b/i;

export const isFastLaneChat = (text: string): boolean => {
  const t = (text || '').trim();
  if (!t) return false; // empty is "trivial", handled elsewhere
  if (isTrivialChat(t)) return false; // keep the two sets distinct — trivial already routes fast
  if (t.length > 240) return false; // long prompts tend to be real, multi-part tasks
  if (FAST_LANE_DISQUALIFIERS.some((re) => re.test(t))) return false;
  return ANSWERABLE_SHAPE_RE.test(t);
};

// ── Work in a repository ────────────────────────────────────────────────────────────────────────
// Whether a turn gets the six GitHub tools (ai/tools/github.ts) and what comes with them. Three strengths:
//  - 'work' asks for something done on GitHub, so a person without a linked account sees the card that links it;
//  - 'mention' names a repository, its tests, branches or issues: as clear, but only for someone whose account is linked;
//  - 'maybe' could be about their code or about something else: with an account linked it adds the tools and changes
//    nothing else about the turn.

export type RepoIntent = 'work' | 'mention' | 'maybe' | null;

/** Words people often mistype here, put right before anything is read. */
const SPELLINGS: [RegExp, string][] = [
  [/\bteh\b/gi, 'the'],
  [/\b(?:thsi|tihs|htis)\b/gi, 'this'],
  [/\b(?:psuh|puhs)\b/gi, 'push'],
  [/\b(?:git hub|gith?[iu]?bb?|githib|gihub|guth[iu]b|gituhb|githbu|gitbub|gthub|gtihub)\b/gi, 'github'],
  [/\btoo(?= github\b)/gi, 'to'],
  [/\b(?:res?po?s[ioa]?t[ioea]{0,3}r(y|ies)|repostary)\b/gi, 'repositor$1'],
  [/\breop(s?)\b/gi, 'repo$1'],
  [/\b(?:comm?m?itt?|commti)\b/gi, 'commit'],
  [/\bpull?[- ]?(?:req[ue]{0,3}s?t?|requets|requset)(s?)\b/gi, 'pull request$1'],
  [/\b(?:bracnh|branhc|brnach|brach)\b/gi, 'branch'],
  [/\b(?:creat|craete|crate|crete|ceate|cretae)(?=\s[^.?!\n]{0,40}\brepo)/gi, 'create']
];

const REPO_NOUN = '(?:repos?|repositor(?:y|ies))';
/** Not the design pattern, not the rate of a bank, not what happens to a car, and not a store of packages or papers. */
const REPO =
  `(?<!\\b(?:institutional|university|library|apt|yum|dnf|rpm|maven|helm|bank)\\s)${REPO_NOUN}\\b` +
  '(?!\\s+(?:pattern|layer|interface|class|design|abstraction|method|rate|market|m[ae]n|agent|(?:my|his|her|their|our|your|the)\\s+(?:car|truck|house|boat|bike|van|vehicle|home))(?:e?s)?\\b)';
/** GitHub as a place for code: not a link, a profile, a log-in or a feature of that name, and not "my GitHub is octocat". */
const HUB =
  "github\\b(?!(?:'s)?\\s*(?:(?:links?|urls?|profiles?|user ?names?|handles?|bio|icons?|logos?|badges?|buttons?|stars?|trending|search|copilot|sponsors?|log-?ins?|sign-?(?:in|up)|o?auth\\w*|sso|api|integration|webhooks?|clone|alternatives?|desktop|student|contributions?|streak|activity|followers|passwords?|2fa|ssh|settings|notifications?|emails?|billing|plans?|has|was|are|is(?!\\s+(?:now\\s+)?(?:connected|linked|ready)))\\b|[:=]))";
/** Up to `n` characters of one sentence, without the words in `not`. */
const gap = (n: number, not: string): string => `(?:(?!\\b(?:${not})\\b)[^.?!\\n]){0,${n}}?`;
/** Where a request ends, or goes on with something else. */
const DONE = '(?=\\s*(?:$|[.,;:!?)\\n]|(?:and|then|now|again|please|pls|plz|too|also|first|for me|so|but|before|after|once|until|if|when|thanks|thx|asap|locally)\\b))';

const LOOKING = 'list|lists|links?|examples?|overview|summary|best|top|popular|trending|most|similar|famous|find|search|compare|know|learn|understand|projects|libraries|developers|users|people|languages|2fa|two[- ]factor|ssh|gpg|account|password|profile|star|stars|follow';

/** Something to be done on GitHub. */
const WORK_RES: RegExp[] = [
  // A new repository.
  new RegExp(`\\b(?:create|make|start|set ?up|spin up|init(?:iali[sz]e)?|open|need|want|give me|get me|can i have|new|add)\\b${gap(40, `${LOOKING}|in|on|of|from|with|about|to(?!\\s+(?:create|make|start|open|have))`)}\\b(?!repos\\b|repositories\\b)${REPO}`, 'gi'),
  new RegExp(`(?:^|\\bset me up with\\s+)(?:please\\s+)?(?:(?:a|new|another|private|public|github|gh)\\s+)*(?:repo|repository)\\s+(?:for|called|named|create|please|pls)\\b`, 'gi'),
  /\b(?:create|make|start|set ?up)\s+(?:(?:a|new|another|the|my)\s+)*(?:github|gh)\s+project\b/gi,
  /\b(?:crea|crear|cria|criar|crée|créer|mach|erstell\w*|sube|subir|lade|mets)\b[^.?!\n]{0,40}\b(?:repo|repositorio|repositório|dépôt|github)\b/gi,
  // Something put on GitHub, or into a repository.
  new RegExp(`\\b(?:push|commit|upload|save|put|publish|ship|add|move|check|sync|back ?up|send|store|release|tag|stick|throw|drop|copy|import|deploy|get|turn|make|convert|export|want|need|bring|submit|(?<=\\b(?:to|please|you)\\s)have|pushing|committing|putting)\\b${gap(60, 'links?|url|badge|icon|logo|button|profile|username|handle|mention|reference|access')}\\b(?:to|on|onto|in|into)\\s+(?:(?:my|our|the|a|that|this|new|private|public)\\s+){0,3}(?:[\\w.-]+\\s+)?(?:${HUB}|${REPO})`, 'gi'),
  // A change in one particular repository.
  new RegExp(`\\b(?:create|write|make|fix|change|edit|update|delete|remove|rename|refactor|implement|replace|bump|upgrade|clean ?up)\\b${gap(60, 'about|summary|review')}\\b(?:in|on|to|from|of|inside)\\s+(?:my|our|the|this|that)\\s+(?:[\\w.-]+\\s+)?${REPO}`, 'gi'),
  // Something built there.
  new RegExp(`\\b(?:build|code|write|develop|make|create|start|host|deploy|publish|version control|set ?up|work|prototype|implement|launch|do|run)\\b${gap(60, `${LOOKING}|link|badge`)}\\b(?:on|with|in|using|via|through|inside)\\s+(?:(?:my|our|the)\\s+)?${HUB}`, 'gi'),
  new RegExp(`(?<!\\b(?:a|an|the|this|that|any|of|your)\\s)\\b(?:connect|link|access|enable|hook up|integrate)\\b${gap(30, 'link|links')}\\b${HUB}`, 'gi'),
  new RegExp(`(?:^|\\b(?:please|and|then|just|let'?s|you)\\s+)use\\s+${HUB}`, 'gi'),
  // Commits.
  /\bcommit (?:and|&|then|\+) push\b|\bcommit with (?:(?:the|a|this) )?message\b/gi,
  /\b(?:make|create|do|add)\s+(?:a|an|another|the|one)\s+(?:(?:new|single|small|git|empty)\s+)?commit\b(?!\s+to\b)/gi,
  /^(?:(?:please|pls|ok(?:ay)?|now|and|then)[\s,]+)*commit(?:\s+(?:now|all(?: of (?:it|them|this|that))?|please|pls))*\s*[.!]*$/gi,
  new RegExp(`\\bpush\\s+(?:all\\s+)?(?:the|my|these|those|your|our)\\s+(?:[\\w-]+\\s+)?(?:code|changes?|commits?|fix(?:es)?|branch|files?|updates?)(?:${DONE}|(?=\\s+(?:you|we|to|with|as)\\b))`, 'gi'),
  new RegExp(`\\bcommit(?:ting)?\\s+(?:(?:this|that|it|them|these|those|everything|all)|(?:all\\s+)?(?:(?:this|that|these|those|the|my|your|our|all)\\s+)?(?:[\\w-]+\\s+)?(?:code|changes?|files?|fix(?:es)?|work|updates?|edits?))(?:${DONE}|(?=\\s+(?:with|as)\\b|\\s+(?:to|on|onto|into|in)\\s+(?:(?:my|our|the|a|this|that|new)\\s+){0,2}(?:[\\w./-]+\\s+)?(?:main|master|dev|develop|branch|git|github|repo|repository)\\b))`, 'gi'),
  /\b(?:commit|push)\b[^.?!\n]{0,30}?\b(?:to|on)\s+(?:the\s+)?(?:main|master|develop)\b(?=\s*(?:branch|$|[.,;!?)]|and\b|then\b))/gi,
  /^(?:please\s+)?(?:(?:a|new|draft|another)\s+)*pull request (?:for|with|please|pls)\b/gi,
  // Pull requests. The two letters alone also stand for press work and for a personal best.
  /\b(?:open|create|make|raise|submit|draft|send|merge|update|put up|close)\b[^.?!\n]{0,30}\b(?:pull|merge) requests?\b(?!\s+(?:process|templates?|workflow|etiquette|checklist|culture|policy|guidelines?)\b)/gi,
  new RegExp(`\\b(?:open|create|make|raise|submit|merge|put up|close|update)\\s+(?:(?:a|an|the|this|that|my|our|your|another|new|draft|it|as)\\s+){0,4}prs?\\b(?:\\s*#?\\d+(?![:.]?\\d|\\s*(?:kg|lbs?|min|sec|km|miles?)\\b))?(?=\\s*(?:$|[.,;:!?)\\n]|(?:then|now|please|pls|plz|against|from|into|once|titled|called|with (?:the|these|those|this|my|your|all)\\b[^.?!\\n]{0,20}\\b(?:changes?|fix|code|work)|for (?:it|that|this|me|review|the (?:fix|changes?|feature|branch|bug))|to (?:main|master|develop|the repo|github)|(?:in|on|at) (?:(?:my|our|the|this|that) )?(?:repo\\b|github\\b|[\\w-]+/[\\w.-]+)|and (?:then |also )?(?:merge|push|run|tell|let|send|assign|request|review|link|deploy|show|give|add|fix|commit|check|wait|describe))\\b))`, 'gi'),
  // Issues.
  new RegExp(`\\b(?:open|create|file|raise|log|close)\\b[^.?!\\n]{0,30}\\bissues?\\b[^.?!\\n]{0,40}\\b(?:github|${REPO_NOUN})\\b`, 'gi'),
  /\b(?:open|create|file|raise|log|close)\b[^.?!\n]{0,20}\bgithub issues?\b/gi
];
/** Words before a request that take it back, or tell what went wrong with one. */
const NOT_ASKED_RE =
  /\b(?:don'?t(?! (?:forget|we|you))|do not|didn'?t|never|not|without|instead of|rather than|can(?:'?t(?! (?:you|we))|not)|couldn'?t(?! (?:you|we))|unable to|(?:tried|trying|failed|fails?) to|(?:when(?:ever)?|if|after|before|every time) i)\s+(?:\w+\s+){0,2}$/i;

/** Their own code. "My boss wants a GitHub account" is about somebody else. */
const OWN_RE = new RegExp(
  `\\b(?:my|our)\\s+(?:(?!(?:is|was|has|had|wants?|needs?|says?|said|uses?|likes?|does|did|have|should|includes?|mentions?|contains?|resume|cv|bio|on|in|to|and|or|with|about|but|for)\\b)[\\w.-]+\\s+){0,3}(?:${REPO}|${HUB}|pull requests?\\b|(?:code(?: ?base)?|project|app|site|website)\\s+(?:on|in)\\s+${HUB})`,
  'i'
);
/** Their GitHub as a line about them, for somebody to read. */
const ABOUT_ME_RE =
  /\bgithub\b[^.?!\n]{0,30}\b(?:to|on|in|into|at)\s+(?:(?:my|the|this|our|a|your|that|top|bottom|end|of)\s+)*(?:[\w-]+\s+)?(?:resume|résumé|cv|bio|footer|signature|header|web ?site|site|portfolio|cards?|page|profile|slides?|deck|letter|e-?mail|linkedin|contacts?)\b/i;

/** One particular repository. */
const NAMED_RES: RegExp[] = [
  /\bgithub\.com\/[A-Za-z0-9][\w-]*\/[\w.-]+/i,
  new RegExp(`\\b(?:the|this|that|these|those|which)\\s+(?:[\\w.-]+\\s+)?${REPO}`, 'i')
];
/** What a GitHub card sends once its button was pressed (components/chat/artifacts/GithubActionCard.tsx). */
const CARD_WORDS_RE = /^(?:i created \S+ on github|you can work in \S+ now|i approved the workflow change on \S+ in \S+|github is connected)\. go ahead\.$/i;
/** The words of the work, which only a second word about code, or the end of the request, makes certain. */
const TOPIC_RES: RegExp[] = [
  /\b(?:the|my|our|its|this|that|all)\s+(?:(?:unit |integration |e2e )?tests|test suite|build|ci)\s+(?:(?:is|are|still|keeps?|now|even)\s+)*(?:pass(?:es|ing|ed)?|fail(?:s|ing|ed)?|broken|red|green)\b/i,
  /\bwhy (?:did|does|is) (?:the|my|our) (?:build|ci|test suite) (?:fail(?:ing)?|broken|red)\b/i,
  /\b(?:open|create|file|close)\s+(?:an?|the|that|this)\s+(?:new\s+)?issues?\b(?!\s+(?:tracker|template|of|between|with|from)\b)/i,
  /\b(?:create|make|start|switch to|check ?out|delete|push)\s+(?:(?:a|the|that|this|my|new|another)\s+)*branch\b(?:\s+(?:called|named|from|off)\s+\S+)?/i,
  /\b(?:switch to|check ?out|delete|push)\s+(?:the\s+)?[\w./-]+\s+branch\b/i,
  /\b(?:re-?)?run\s+(?:(?:the|my|our|all|its|your|these|those)\s+){1,2}(?:[\w-]+\s+){0,2}(?:tests?|test suite|build|linter|checks|workflow)\b/i,
  /\b(?:do|are|did)\s+(?:the|my|our|all)\s+(?:[\w-]+\s+)?tests\s+(?:pass(?:ing|ed)?|green)\b/i,
  /\bfix\s+(?:the|my|our)\s+(?:failing\s+|broken\s+)?(?:tests?|build|ci)\b/i
];
/** Words that mean a repository by themselves, unless the sentence only asks how it is done. */
const GIT_RE = /\b(?:pull requests?|merge requests?|codespaces?|dev ?containers?|github (?:actions?|workflows?)|prs?\s*#\d+|(?:merge|review|close|check|look at) (?:the )?prs? \d+(?![:.]?\d)|(?:review|check|close|approve|comment on|look at)\s+(?:the\s+)?prs?\b(?!\s+(?:team|plan|people|agency|statement|strategy|firm)))/i;
const TOOL_RUN_RE = /\brun\s+(?:npm|yarn|pnpm|pytest|cargo|jest|vitest|eslint|tsc)\b/i;

/** Their own project, without a word on where it is. */
const THEIR_PROJECT_RE = new RegExp(
  `\\b(?:fix|add|refactor|change|implement|debug|deploy|test|update|remove|rename|upgrade|migrate|optimi[sz]e|document|review|clean ?up)\\b[^.?!\\n]{0,60}\\b(?:my|our)\\s+(?:[\\w-]+\\s+){0,2}(?:app|project|(?:web ?)?site|code(?: ?base)?|game|bot|extension|package|back-?end|front-?end|server)\\b${DONE}`,
  'i'
);

const FILE_RE = /\b[\w-]+\.(?:tsx?|jsx?|mjs|py|go|rs|java|rb|php|css|scss|html|json|ya?ml|md|toml|sh|sql|swift|kt|cpp|cs|vue|svelte)\b/i;
/** Words that belong to code and little else. */
const HARD_CODE_RE =
  /\b(?:repos?|repositor(?:y|ies)|github|branch(?:es)?|commit(?:s|ted)?|pull requests?|prs? ?#\d+|issue ?#\d+|readme|refactor\w*|npm|yarn|pnpm|eslint|lint(?:er|ing)?|type ?check|codespaces?|dev ?containers?|dockerfile|ci|unit tests?|failing tests?|test suite|code ?base|stack ?trace|merge conflicts?|dependenc(?:y|ies))\b/i;
/** Words of code that also have an everyday sense. */
const SOFT_CODE_RE =
  /\b(?:code|bugs?|tests?|build|deploy\w*|implement\w*|function|script|typescript|javascript|python|react|vite|vitest|jest|webpack|tailwind|next\.?js|django|flask|css|html|sql|api|endpoints?|database|migrations?|log-?in|sign-?(?:up|in)|auth\w*|dark mode|header|footer|nav ?bar|side ?bar|buttons?|components?|ui|front-?end|back-?end|server|pages?(?! (?:on|about|\d))|routes?|crash(?:es)?|errors?|exceptions?|compile\w*|variables?|(?:the|this|my|our) app|widgets?|issue|landing page|toggle|form|modal|screen|(?:push|merge|run|clone|fork) (?:it|this|that|them|everything))\b/i;
/** "The dress code", "a bank branch": words of code in another sense. */
const OTHER_SENSE_RE = /\b(?:bank|tree|olive|local|nearest) branch(?:es)?\b|\bbranch (?:out|office|manager)\b|\b(?:dress|zip|post|postal|area|promo|discount|voucher|penal|building|morse|bar|qr|country|colou?r|door|gate|pin)\s+codes?\b/gi;
const hasHardCode = (text: string): boolean => HARD_CODE_RE.test(text.replace(OTHER_SENSE_RE, ' ')) || FILE_RE.test(text);
const hasCode = (text: string): boolean => hasHardCode(text) || SOFT_CODE_RE.test(text.replace(OTHER_SENSE_RE, ' '));

/** Something of everyday life the message is about. */
const OTHER_TOPIC_RE =
  /\b(?:weather|forecast|temperature|umbrella|recipes?|cook(?:ing)?|dinner|lunch|breakfast|meals?|food|groceries|restaurants?|caf[eé]s?|coffee|milk|bread|poems?|haikus?|stor(?:y|ies)|songs?|jokes?|lyrics|movies?|films?|music|flights?|hotels?|trips?|travel|vacation|holiday|stock (?:price|market)|bitcoin|news|headlines|football|soccer|basketball|marathon|workouts?|diet|doctor|blood|medical|health|biology|chemistry|physics|history|geography|maths?|algebra|exams?|homework|essays?|grammar|stud(?:y|ying)|revis(?:e|ion)|teachers?|students?|school|lecture|bank|bakery|office|landlord|boss|neighbou?rs?|wedding|birthday|gifts?|garden|stairs|wobbles?|furniture|gaming pc|pc parts|economist|magazine|newspaper|press|journalists?|capital of|president|translate)\b/i;

/** A piece of writing or a picture, unless it is the name of a program ("a quiz app"). */
const PROSE_RE = new RegExp(
  '\\b(?:write|draft|make|create|give|prepare|design|compose|need|want|generate|build|show)\\b[^.?!\\n]{0,40}\\b(?:lists?|tables?|charts?|graphs?|summary|overview|comparison|ranking|report|essays?|articles?|posts?|poems?|stor(?:y|ies)|songs?|jokes?|haikus?|slides?|deck|presentation|tutorial|guide|explanation|spreadsheet|quiz|flashcards?|infographic|diagrams?|flow ?charts?|cheat ?sheet|e-?mails?|letters?|messages?|bio|resume|cv|speech|statement|pitch|tweets?|thread|captions?|lesson|video|newsletter|announcement|press release|plan|ideas?|checklist|policy|logos?|posters?)\\b' +
    '(?!\\s+(?:web ?)?(?:app|site|page|tool|game|bot|api|maker|generator|builder|tracker|manager|repo|repository|project|component|script|service|extension|plugin)s?\\b)' +
    '|^\\s*(?:[\\w-]+\\s+){0,3}(?:names?|ideas?|captions?|slogans?|tag ?lines?|jokes?)\\s+(?:for|about)\\b' +
    '|\\b(?:rewrite|rephrase|proofread|translate|shorten|reply to|answer)\\s+(?:this|the|my|that|these)\\s+(?:[\\w-]+\\s+)?(?:sentences?|paragraphs?|text|messages?|e-?mails?|notes?|posts?|bio|quote)\\b',
  'i'
);
/** A question about how something is done. It is answered in words, unless it names the person's own code. */
const HOW_TO_RE =
  /^\s*(?:(?:please|hi|hey|hello|so|and|but|ok(?:ay)?|also|now)[\s,]+)*(?:how (?:do|does|did|can|could|should|would|to|is|are|many|much)\b|what\b(?! about)|which\b|where\b|who\b|why\b(?! (?:not|don'?t (?:we|you)))|when (?:do|does|did|should|is|are|was|will|can)\b|explain\b|define\b|describe\b|compare\b|teach\b|difference between\b|[^.?!\n]{0,60}\b(?:vs\.?|versus)\s|(?:can|could|would|will) you (?:please )?(?:explain|teach|tell|show)\b|(?:tell|show|teach) me (?:how|what|why|about)\b|help me understand\b|i(?:'d| would)? (?:want|like|need) to (?:know|learn|understand)\b|(?:do|does|did|should|must|am|is|are|was|were) (?!the\b|my\b|our\b|all\b)\w+)/i;

const PAIR_RE = /(^|[\s"'`(:])([A-Za-z0-9][A-Za-z0-9_-]{0,38})\/([A-Za-z0-9][\w.-]{0,99})(?=$|[\s"'`),:;!?]|\.(?:\s|$))/g;
/** Words people join with a slash, and folders: neither is an owner. */
const NOT_AN_OWNER =
  /^(?:\d+|and|or|he|she|his|her|they|him|yes|no|true|false|on|off|in|out|input|read|write|client|server|front|front-?end|back|back-?end|tcp|udp|http|https|km|mi|w|n|c|a|b|i|pros|cons|day|night|src|app|apps|lib|libs|test|tests|docs?|public|server|components?|pages|packages|scripts|assets|styles|usr|etc|home|var|tmp|bin|opt|text|image|audio|video|application|dreamstream|dreamstream-run|feature|fix|origin)$/i;
/** Where an `owner/name` stands when it is a place to work in, and where it only describes something ("the good/evil essay"). */
const PLACE = '\\b(?:in|to|into|of|from|at|inside|for|against|clone|fork|convert|migrate|refactor|upgrade|port|debug|deploy|rewrite|make|work on|fix|update)\\s+(?:(?:the|my|our)\\s+)?(?:(?:repo|repository|project|github)\\s+)?';
const CHANGE_RE =
  /\b(?:fix|add|change|refactor|review|clone|run|update|implement|remove|delete|rename|upgrade|bump|migrate|build|test|deploy|debug|merge|commit|push|open|create|make|write|rewrite|convert|port|fork|revert|undo|optimi[sz]e|document|work on|resolve|solve|address)\b/i;

/** `owner/name` pairs a message names, without the words and folders that only look like one. */
export const repoNamesIn = (text: string): string[] =>
  Array.from((text || '').matchAll(PAIR_RE), (m) => ({ owner: m[2], name: m[3].replace(/\.+$/, '') }))
    .filter(({ owner, name }) => name.length > 1 && !NOT_AN_OWNER.test(owner) && !/^\d+$/.test(name))
    .map(({ owner, name }) => `${owner}/${name}`);

const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The part of a message that asks: not pasted code, quoted lines, or the text it hands over ("Translate this: …"). */
const askIn = (text: string): string => {
  let t = (text || '').replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/^[ \t]*>.*$/gm, ' ').trim();
  const handsOver = t.search(/:(?!\/\/)|\n/);
  if (handsOver > 0 && /\b(?:summari[sz]e|translate|proofread|rewrite|rephrase|paraphrase|shorten|polish|correct|spell-?check|grammar|explain|reply to|respond to|answer)\b/i.test(t.slice(0, handsOver))) {
    t = t.slice(0, handsOver);
  }
  if (t.length > 2_000) t = `${t.slice(0, 1_000)}\n${t.slice(-1_000)}`;
  for (const [wrong, right] of SPELLINGS) t = t.replace(wrong, right);
  return t;
};

/** What a repository they allowed, or an `owner/name`, adds to a sentence. */
const namedIntent = (s: string, all: string, known: readonly string[], howTo: boolean): RepoIntent => {
  let found: RepoIntent = null;
  for (const repo of known) {
    const name = repo.split('/')[1] || repo;
    if (new RegExp(`(?:^|[^\\w/-])${escaped(repo)}(?![\\w-])`, 'i').test(s)) return 'mention';
    if (!new RegExp(`(?:^|[^\\w/-])${escaped(name)}(?![\\w-])`, 'i').test(s)) continue;
    if (/[-_.\d]/.test(name)) return 'mention';
    // "Shop", "notes", "weather": an everyday word, unless it is where something is changed.
    const place = new RegExp(`\\b(?:in|to|into|of|from|on)\\s+(?:(?:the|my|our)\\s+)?${escaped(name)}\\b${DONE}|\\b${escaped(name)}\\s+(?:repo|project|app|site|code)\\b`, 'i').test(s);
    if (!place || !CHANGE_RE.test(s)) continue;
    const rest = all.replace(new RegExp(`\\b${escaped(name)}\\b`, 'gi'), ' ');
    if (OTHER_TOPIC_RE.test(rest)) continue;
    if (hasCode(rest)) return 'mention';
    found = 'maybe';
  }
  for (const repo of repoNamesIn(s)) {
    const at = new RegExp(`${PLACE}${escaped(repo)}(?![\\w-])`, 'i').test(s);
    if (!at && new RegExp(`\\b(?:the|a|an|my|our|your|this)\\s+${escaped(repo)}\\s+[a-z]`, 'i').test(s)) continue;
    const rest = s.replace(repo, ' ');
    const code = hasHardCode(rest) || (at && hasCode(rest));
    if (code || new RegExp(`\\b(?:clone|fork|refactor|port|migrate|debug|deploy)\\s+${escaped(repo)}`, 'i').test(s)) return !howTo && CHANGE_RE.test(rest) ? 'work' : 'mention';
    if (at && !OTHER_TOPIC_RE.test(all)) found ||= 'maybe';
  }
  return found;
};

const intentOf = (s: string, all: string, known: readonly string[]): RepoIntent => {
  const howTo = HOW_TO_RE.test(s);
  const prose = PROSE_RE.test(s);
  // In a sentence that asks for a text, only a second request counts: "write a post and push it to GitHub".
  const asked = (re: RegExp): boolean =>
    [...s.matchAll(re)].some((m) => {
      const before = s.slice(0, m.index);
      return !NOT_ASKED_RE.test(before) && (!prose || /(?:\b(?:and|then|also)|[,;])\s*$/i.test(before));
    });
  const own = OWN_RE.test(s) && !ABOUT_ME_RE.test(s) && !(howTo && /\bgithub account\b/i.test(s));
  if ((own && !prose) || (!howTo && WORK_RES.some(asked))) return 'work';
  if (own) return 'maybe';
  const named = namedIntent(s, all, known, howTo);
  if (named === 'work') return named;
  if (NAMED_RES.some((re) => re.test(s))) {
    return !howTo && !prose && /github\.com\//i.test(s) && CHANGE_RE.test(s.replace(/\S*github\.com\/\S*/gi, ' ')) ? 'work' : 'mention';
  }
  if (named === 'mention') return named;
  if (!howTo && !prose && (GIT_RE.test(s) || TOOL_RUN_RE.test(s))) return 'mention';
  for (const re of TOPIC_RES) {
    const m = s.match(re);
    if (!m || (howTo && !/\b(?:pass|fail|broken|red|green)/i.test(m[0]))) continue;
    const rest = all.replace(m[0], ' ');
    if (hasHardCode(rest)) return 'mention';
    if (OTHER_TOPIC_RE.test(rest)) continue;
    return new RegExp(`^${DONE}`, 'i').test(s.slice((m.index || 0) + m[0].length)) || hasCode(rest) ? 'mention' : 'maybe';
  }
  if (named) return named;
  return !howTo && !prose && !/\bgithub\b/i.test(s) && THEIR_PROJECT_RE.test(s) ? 'maybe' : null;
};

/** Code that is kept somewhere else: linking a GitHub account would not help. */
const OTHER_HOST_RE = /\b(?:gitlab|bitbucket|codeberg|azure devops|gitea|subversion)\b/i;
const STRENGTH: Record<NonNullable<RepoIntent>, number> = { work: 3, mention: 2, maybe: 1 };

/** What a message alone says about work in a repository. `known`: repositories the person already allowed. */
export const repoIntent = (text: string, known: readonly string[] = []): RepoIntent => {
  const t = askIn(text);
  if (!t || (OTHER_HOST_RE.test(t) && !/\bgithub\b/i.test(t))) return null;
  if (CARD_WORDS_RE.test(t)) return 'mention';
  let best: RepoIntent = null;
  for (const sentence of t.split(/(?<=[.?!])\s+|\n+/)) {
    const intent = sentence.trim() ? intentOf(sentence.trim(), t, known) : null;
    if (intent && (!best || STRENGTH[intent] > STRENGTH[best])) best = intent;
  }
  return best;
};

/** Words of the code just worked on. "Test", "build", "issue" and the like need to be the ones at hand: "the tests", "add a test". */
const AT_HAND_RE =
  /\b(?:add|write|fix|update|run|re-?run|more|unit|failing|the|this|that|these|those|its|last|latest|your)\s+(?:(?:a|an|the|some|more|unit|all|new|last|latest|failing)\s+){0,2}(?:commits?|branch|builds?(?! (?:quality|up|order))|tests?|issue(?! (?:between|with|in|of))|code(?! of)|pull request|pr(?=\s*(?:$|[.,;:!?#\d]|(?:and|to|for (?:it|that|this))\b))|diff|changes?|fix|function|files?)\b/i;
const EVERYDAY_WORDS_RE = /\b(?:github|repos?|repositor(?:y|ies)|commit(?:s|ted)?|branch(?:es)?|builds?|tests?|issue|code|ci|pull requests?)\b/gi;
const isAboutThatCode = (text: string): boolean =>
  FILE_RE.test(text) ||
  AT_HAND_RE.test(text) ||
  ((CHANGE_RE.test(text) || /\b(?:the|this|that|it|its|our)\b/i.test(text)) && hasCode(text.replace(EVERYDAY_WORDS_RE, ' ')));

/** "Yes", "go ahead, make it private", "done": words that only carry on with what was being done, unlike "thanks". */
const GO_ON_RE = new RegExp(
  "^(?:(?:yes|yep|yup|yeah|sure|ok(?:ay)?|k|please|right|perfect|sounds good|great|cool|done|ready|connected|go(?: ahead| on| for it)?|continue|carry on|keep going|proceed|do (?:it|that|so)|try (?:it )?again|retry|again|next)\\b[\\s,.!-]*)+" +
    "(?:(?:and|then|now|it'?s|it|that|this|them|all|both|the|with|to|for|me|i|i'?ve|is|are|a|an|my|your|you|can|will|please|next|step|steps?|part|rest|plan|same|first|second|third|one|option|\\d|allowed|approved|connected|linked|pressed|signed|in|done|finish|start|create|make|build|run|fix|add|use|private|public|again|go|ahead|from|where|we|left|off|stopped|what|was|were|doing|before)\\b[\\s,.!?-]*){0,12}$",
  'i'
);

/**
 * What an answer says after it worked in a repository: its branch, its pull request, or the line the page writes for one
 * that was cut off (components/chat/AIChatPlatform.tsx repoWorkSoFar).
 */
const REPO_ANSWER_RE = /\bWork so far in [\w.-]+\/[\w.-]+:|\bdreamstream(?:-run)?\/[a-z0-9-]+|\bpull request #\d+|\bcodespaces\.new\/|\bgithub\.(?:com|dev)\/[\w-]+\/[\w.-]+\/(?:tree|pull|commit|actions)\b/i;

const HISTORY_LOOKBACK = 6;

const textOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((p) => (p && typeof p === 'object' && typeof (p as { text?: unknown }).text === 'string' ? (p as { text: string }).text : '')).join(' ')
      : '';

/**
 * Do the last few messages before this one show work in a repository? The page sends its history as plain text, so
 * this reads what a person asked, what an answer reported, and the words a GitHub card sends once its button was
 * pressed; tool names and cards count too where a caller sends them.
 */
export const recentRepoWork = (history: readonly unknown[], linked: boolean, known: readonly string[] = []): boolean =>
  history.slice(-HISTORY_LOOKBACK).some((message) => {
    const m = message && typeof message === 'object' ? (message as Record<string, unknown>) : null;
    if (!m) return false;
    const events = Array.isArray(m.toolEvents) ? (m.toolEvents as { tool?: unknown }[]) : [];
    const cards = Array.isArray(m.artifacts) ? (m.artifacts as { type?: unknown }[]) : [];
    if (events.some((e) => typeof e?.tool === 'string' && e.tool.startsWith('repo_'))) return true;
    if (cards.some((a) => typeof a?.type === 'string' && a.type.startsWith('github_'))) return true;
    const text = textOf(m.content);
    if (m.role === 'user') {
      const intent = repoIntent(text, known);
      return intent === 'work' || (linked && intent === 'mention');
    }
    return m.role === 'assistant' && linked && REPO_ANSWER_RE.test(text);
  });

/**
 * Is this turn work in a repository ('work': all six GitHub tools in front and the longer turn), or could it be
 * ('maybe': an ordinary turn that has the tools too)? `history` is what came before the message. Without a linked
 * account only a clear request counts, or a "yes" right after one: anything less would offer to connect GitHub out of
 * nowhere.
 */
export const repoTurn = (turn: { text: string; history?: readonly unknown[]; linked: boolean; known?: readonly string[] }): 'work' | 'maybe' | null => {
  const { text, history = [], linked, known = [] } = turn;
  const intent = repoIntent(text, known);
  if (intent === 'work' || (linked && intent === 'mention')) return 'work';
  const goesOn = GO_ON_RE.test(text.trim());
  if (!goesOn && (!linked || isTrivialChat(text))) return null;
  if (recentRepoWork(linked ? history : history.slice(-2), linked, known)) {
    if (goesOn) return 'work';
    const t = askIn(text);
    // Another subject, a text to write, or a question about code in general rather than about "the" code.
    const aside = OTHER_TOPIC_RE.test(t) || PROSE_RE.test(t) || (HOW_TO_RE.test(t) && !/\b(?:the|this|that|it|our|you|we)\b/i.test(t));
    if (!aside && isAboutThatCode(t)) return 'work';
    return aside && !hasCode(t) ? null : 'maybe';
  }
  return linked && intent === 'maybe' ? 'maybe' : null;
};

export const isRepoWork = (turn: Parameters<typeof repoTurn>[0]): boolean => repoTurn(turn) === 'work';
