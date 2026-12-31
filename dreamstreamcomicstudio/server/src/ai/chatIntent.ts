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
//  - 'maybe' could be about their code or about something else: with an account linked it is an ordinary turn that has the
//    tools as well, without the documentation servers, and it becomes a long one when it does work with them (./longTurn.ts).
// A message read as none of them still starts with repo_browse when an account is linked, and the other tools join the turn once
// that has answered (routes/chat.ts opensLater).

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
  [/\b(?:creat|craete|crate|crete|ceate|cretae)(?=\s[^.?!\n]{0,40}\brepo)/gi, 'create'],
  [/\b(?:conitnue|contiune|continiue|cotninue|contin?e|contnue|continu)\b/gi, 'continue']
];
const spelled = (text: string): string => SPELLINGS.reduce((t, [wrong, right]) => t.replace(wrong, right), text);

const REPO_NOUN = '(?:repos?|repositor(?:y|ies))';
/** Not the design pattern, not the rate of a bank, not what happens to a car, and not a store of packages or papers. */
const REPO =
  `(?<!\\b(?:institutional|university|library|apt|yum|dnf|rpm|maven|helm|bank)\\s)${REPO_NOUN}\\b` +
  '(?!\\s+(?:pattern|layer|interface|class|design|abstraction|method|rate|market|m[ae]n|guy|crew|driver|company|companie|truck|agent|(?:my|his|her|their|our|your|the)\\s+(?:car|truck|house|boat|bike|van|vehicle|home))(?:e?s)?\\b)';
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
  new RegExp(`\\b(?:ship|save|publish|release|export|push|upload|package|set ?up|start|put|make|create|store|keep|host)\\s+(?:(?:this|it|that|these|those|everything|all)|(?:my|our|the)\\s+(?:[\\w-]+\\s+){0,2}(?:code|app|project|site|website|game|bot|script|tool|work|files?))\\b${gap(20, 'about')}\\bas\\s+(?:(?:my|our|the|an?|new|private|public|open[- ]source|github|gh)\\s+){0,4}${REPO}`, 'gi'),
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

/** The same as a line to add to one: the GitHub in it is what the line is about, not where something goes. */
const ABOUT_ME_LINE_RE =
  /\bgithub(?:'s)?\s+(?:(?!(?:and|then|to|on|in|into|under|at)\b)[\w-]+\s+){0,3}(?:to|on|in|into|under|at)\s+(?:(?:my|the|this|our|a|your|top|bottom|end|of)\s+)*(?:[\w-]+\s+)?(?:resume|résumé|cv|bio|footer|signature|cards?|profile|slides?|deck|letter|e-?mail|linkedin)\b/i;
const ADDS_RE = /^(?:add|put|include|insert|place|get|move|copy|make|create|write|build|have|want|need|do|work)\b/i;

/** A repository they have, told before what should change in it: "I have a repo with a flask app, add rate limiting to it". */
const HAVE_REPO_RE = new RegExp(
  `\\b(?:i|we)(?:'ve)?\\s+(?:(?:already|also|just|still)\\s+)*(?:have|got|own|made|created|started)\\s+(?:got\\s+)?(?:an?|this|one|another|my|our)\\s+(?:[\\w-]+\\s+){0,3}?${REPO}`,
  'i'
);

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
/** The pull requests that wait there, in a question too. */
const OPEN_PULLS_RE = /\b(?:any|my|our|the) open (?:prs?|pull requests?)\b/i;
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
  /\b(?:weather|forecast|temperature|umbrella|recipes?|cook(?:ing)?|dinner|lunch|breakfast|meals?|food|groceries|restaurants?|caf[eé]s?|coffee|milk|bread|poems?|haikus?|stor(?:y|ies)|songs?|jokes?|lyrics|movies?|films?|music|flights?|hotels?|trips?|travel|vacation|holiday|stock (?:price|market)|bitcoin|news|headlines|football|soccer|basketball|marathon|workouts?|diet|doctor|blood|medical|health(?! checks?\b)|biology|chemistry|physics|history|geography|maths?|algebra|exams?|homework|essays?|grammar|stud(?:y|ying)|revis(?:e|ion)|teachers?|students?|school|lecture|bank|bakery|office|landlord|boss|neighbou?rs?|wedding|birthday|gifts?|garden|stairs|wobbles?|furniture|gaming pc|pc parts|economist|magazine|newspaper|press(?!\s+(?:the|an?|on|it|submit|enter|escape|save|send|cancel|\w+\s+(?:button|key))\b)|journalists?|capital of|president|translate)\b/i;

/** A piece of writing or a picture, unless it is the name of a program ("a quiz app"). */
const PROSE_RE = new RegExp(
  '\\b(?:write|draft|make|create|give|prepare|design|compose|need|want|generate|build|show)\\b[^.?!\\n]{0,40}\\b(?:lists?|tables?|charts?|graphs?|summary|overview|comparison|ranking|report|essays?|articles?|posts?|poems?|stor(?:y|ies)|songs?|jokes?|haikus?|slides?|deck|presentation|tutorial|guide|explanation|spreadsheet|quiz|flashcards?|infographic|diagrams?|flow ?charts?|cheat ?sheet|e-?mails?|letters?|messages?|bio|resume|cv|speech|statement|pitch|tweets?|thread|captions?|lesson|video|newsletter|announcement|press release|plan|ideas?|checklist|policy|logos?|posters?)\\b' +
    '(?!\\s+(?:web ?)?(?:app|site|page|tool|game|bot|api|maker|generator|builder|tracker|manager|repo|repository|project|component|script|service|extension|plugin)s?\\b)' +
    '|^\\s*(?:[\\w-]+\\s+){0,3}(?:names?|ideas?|captions?|slogans?|tag ?lines?|jokes?)\\s+(?:for|about)\\b' +
    '|\\b(?:rewrite|rephrase|proofread|translate|shorten|reply to|answer)\\s+(?:this|the|my|that|these)\\s+(?:[\\w-]+\\s+)?(?:sentences?|paragraphs?|text|messages?|e-?mails?|notes?|posts?|bio|quote)\\b',
  'i'
);
const LANGUAGE =
  '(?:english|german|french|spanish|italian|portuguese|dutch|polish|russian|ukrainian|turkish|arabic|hebrew|persian|hindi|urdu|bengali|telugu|tamil|chinese|mandarin|cantonese|japanese|korean|vietnamese|thai|indonesian|malay|swedish|norwegian|danish|finnish|greek|czech|hungarian|romanian|bulgarian|croatian|serbian|swahili|latin|welsh|irish)';
const POLITE = "^\\s*(?:(?:please|pls|can|could|would|will|you|hey|hi|hello|ok(?:ay)?|so|and|now)[\\s,]+)*";
/** Words to put into another language. */
const TRANSLATE_RE = new RegExp(`${POLITE}translate\\b[^\\n]*\\b(?:in|into|to)\\s+(?:\\w+\\s+)?${LANGUAGE}\\b`, 'i');
const HOW_TO_SAY_RE = /^\s*(?:[\w']+[\s,]+){0,3}?how (?:do|would|can|should) (?:you|i|we|people) (?:say|spell|pronounce|translate)\b/i;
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

/** Something is asked for, also in words that name no change: "sort it out", "have a look". */
const REQUEST_RE = new RegExp(
  `${CHANGE_RE.source}|\\b(?:sort|clean) (?:it|this|that|them)\\b|\\b(?:look|check) (?:into|at|it)\\b|\\b(?:have|take) a look\\b|\\b(?:can|could|would) you (?:please )?(?:look|check|help)\\b|\\b(?:take care of|deal with|clean up|speed up|repair)\\b`,
  'i'
);
/** A change asked for at the start of a clause, so "a repo full of build scripts" is none. */
const ASKED_CHANGE_RE = new RegExp(
  `(?:[.,;:!?\\n-]\\s*|\\b(?:please|pls|plz|then|and|you to|can you|could you|let'?s|want to|need to)\\s+)(?:(?:please|pls|plz|now|and|then|so|also|just|can you|could you|i want you to|i need you to|i(?:'d| would) like you to)\\s+)*${CHANGE_RE.source}`,
  'i'
);

/** `owner/name` pairs a message names, without the words and folders that only look like one. */
export const repoNamesIn = (text: string): string[] =>
  Array.from((text || '').matchAll(PAIR_RE), (m) => ({ owner: m[2], name: m[3].replace(/\.+$/, '') }))
    .filter(({ owner, name }) => name.length > 1 && !NOT_AN_OWNER.test(owner) && !/^\d+$/.test(name))
    .map(({ owner, name }) => `${owner}/${name}`);

const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Quoted words stand for themselves. A quoted name, a command to run or a message that is one quote is part of the request. */
const QUOTES_RE = /"([^"\n]{1,400})"|“([^”\n]{1,400})”|„([^“”\n]{1,400})[“”]|«([^»\n]{1,400})»|(?<!\w)['‘]((?:[^'’\n]|(?<=\w)['’](?=\w)){1,400})['’](?!\w)/g;
const withoutQuotes = (text: string): string => {
  const rest = text.replace(QUOTES_RE, (quote: string, ...found: unknown[]) => {
    const at = found.find((v): v is number => typeof v === 'number') ?? 0;
    return !/\S\s+\S/.test(quote) || /\brun\s*$/i.test(text.slice(0, at)) ? quote : ' ';
  });
  return /\w/.test(rest) ? rest : text;
};

/** The part of a message that asks: not pasted code, quoted text, or the text it hands over ("Translate this: …"). */
const askIn = (text: string): string => {
  let t = (text || '').replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/^[ \t]*>.*$/gm, ' ').trim();
  const handsOver = t.search(/:(?!\/\/)|\n/);
  if (handsOver > 0 && /\b(?:summari[sz]e|translate|proofread|rewrite|rephrase|paraphrase|shorten|polish|correct|spell-?check|grammar|explain|reply to|respond to|answer)\b/i.test(t.slice(0, handsOver))) {
    t = t.slice(0, handsOver);
  }
  if (t.length > 2_000) t = `${t.slice(0, 1_000)}\n${t.slice(-1_000)}`;
  return spelled(withoutQuotes(t));
};

/**
 * How a person writes the short name of a repository. `exact`: a name no everyday word has, with its dashes and
 * underscores alike. `spoken`: also with spaces, or run together.
 */
const nameShapes = (repo: string): { exact?: string; spoken: string } => {
  const name = repo.split('/')[1] || repo;
  const parts = name.split(/[-_.]+/).filter(Boolean).map(escaped);
  if (parts.length < 2) return { ...(/[-_.\d]/.test(name) ? { exact: escaped(name) } : {}), spoken: escaped(name) };
  return { exact: parts.join('[-_.]+'), spoken: parts.join('[-_.\\s]*') };
};

/** What a repository they allowed, or an `owner/name`, adds to a sentence. */
const namedIntent = (s: string, all: string, known: readonly string[], howTo: boolean): RepoIntent => {
  let found: RepoIntent = null;
  for (const repo of known) {
    const { exact, spoken } = nameShapes(repo);
    if (new RegExp(`(?:^|[^\\w/-])${escaped(repo)}(?![\\w-])`, 'i').test(s)) return 'mention';
    if (!new RegExp(`(?:^|[^\\w/-])${spoken}(?![\\w-])`, 'i').test(s)) continue;
    if (exact && new RegExp(`(?:^|[^\\w/-])${exact}(?![\\w-])`, 'i').test(s)) return 'mention';
    // "Shop", "notes", "habit tracker": everyday words, unless that is where something is changed. "A shop app" is a new one.
    const place = new RegExp(`\\b(?:in|to|into|of|from|on)\\s+(?:(?:the|my|our)\\s+)?${spoken}\\b${DONE}|(?<!\\b(?:an?|another|some|any|new|which)\\s+)\\b${spoken}\\s+(?:repo|project|app|site|code)\\b`, 'i').test(s);
    if (!place || !CHANGE_RE.test(s)) continue;
    const rest = all.replace(new RegExp(`\\b${spoken}\\b`, 'gi'), ' ');
    if (OTHER_TOPIC_RE.test(rest)) continue;
    if (hasCode(rest)) return 'mention';
    if (!howTo) found = 'maybe';
  }
  for (const repo of repoNamesIn(s)) {
    // Nobody joins two everyday words into "jdoe/invoice-app", so there a plain request is enough. "utils/date.py" is a file.
    const coined = /[-_.\d]/.test(repo.split('/')[1]) && !FILE_RE.test(repo);
    const at = new RegExp(`${PLACE}${escaped(repo)}(?![\\w-])`, 'i').test(s) || (coined && new RegExp(`\\bon\\s+${escaped(repo)}(?![\\w-])`, 'i').test(s));
    if (!at && new RegExp(`\\b(?:the|a|an|my|our|your|this)\\s+${escaped(repo)}\\s+[a-z]`, 'i').test(s)) continue;
    const rest = s.replace(repo, ' ');
    const code = hasHardCode(rest) || (at && hasCode(rest));
    if (code || new RegExp(`\\b(?:clone|fork|refactor|port|migrate|debug|deploy)\\s+${escaped(repo)}`, 'i').test(s)) return !howTo && CHANGE_RE.test(rest) ? 'work' : 'mention';
    const around = all.replace(repo, ' ');
    if (at && !OTHER_TOPIC_RE.test(coined ? around : all)) {
      if (coined && !howTo && !PROSE_RE.test(around) && REQUEST_RE.test(around)) return 'work';
      found ||= 'maybe';
    }
  }
  return found;
};

const intentOf = (s: string, all: string, known: readonly string[]): RepoIntent => {
  if (HOW_TO_SAY_RE.test(s)) return null;
  const howTo = HOW_TO_RE.test(s);
  const own = OWN_RE.test(s) && !ABOUT_ME_RE.test(s) && !(howTo && /\bgithub account\b/i.test(s));
  const prose = PROSE_RE.test(s) || (!own && TRANSLATE_RE.test(s));
  const line = s.match(ABOUT_ME_LINE_RE);
  // In a sentence that asks for a text, only a second request counts: "write a post and push it to GitHub".
  const asked = (re: RegExp): boolean =>
    [...s.matchAll(re)].some((m) => {
      const before = s.slice(0, m.index);
      if (line && ADDS_RE.test(m[0]) && (m.index || 0) + m[0].length > (line.index || 0)) return false;
      return !NOT_ASKED_RE.test(before) && (!prose || /(?:\b(?:and|then|also)|[,;])\s*$/i.test(before));
    });
  if ((own && !prose) || (!howTo && WORK_RES.some(asked))) return 'work';
  if (own) return 'maybe';
  const had = !howTo && !prose ? s.match(HAVE_REPO_RE) : null;
  if (had && !PROSE_RE.test(all) && ASKED_CHANGE_RE.test(all.slice(all.indexOf(had[0]) + had[0].length))) return 'work';
  const named = namedIntent(s, all, known, howTo);
  if (named === 'work') return named;
  if (NAMED_RES.some((re) => re.test(s))) {
    return !howTo && !prose && /github\.com\//i.test(s) && CHANGE_RE.test(s.replace(/\S*github\.com\/\S*/gi, ' ')) ? 'work' : 'mention';
  }
  if (named === 'mention' || (OPEN_PULLS_RE.test(s) && !prose)) return 'mention';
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

/** A file by its place in a project, not on somebody's computer. */
const PATH_RE = /(?<![\w:/.~@\\-])(?:\.\/)?(?:(?:src|libs?|packages|components)\/\w|(?:[\w@.-]+\/)+[\w.-]+\.(?:tsx?|jsx?|mjs|cjs|py|go|rs|java|rb|php|css|scss|html|json|ya?ml|md|toml|sh|sql|swift|kt|cpp|cs|vue|svelte)\b)/i;
/** Something done to code that is there already. Writing and converting are not among them: those also start from nothing. */
const MEND = '(?:fix|refactor|debug|resolve|repair|clean ?up|upgrade|bump|update|change|rename|remove|replace|delete|implement|optimi[sz]e|stabili[sz]e|migrate|speed up|extract|simplify|restructure|rewrite|revert|add|improve|dockeri[sz]e|re-?run|run|(?:sort|clean|tidy) (?:it|this|that|them)|(?:have|take) a look|look (?:into|at)|(?:can|could) you (?:please )?look|get (?:it|them|this|the \\w+)|make (?:it|them|sure))';
const MEND_RE = new RegExp(`\\b${MEND}\\b`, 'i');
/** What checks, installs and describes a project. */
const DEV_TOOL_RE =
  /\b(?:npm|pnpm|yarn|poetry|cargo|gradle|pytest|jest|vitest|playwright|cypress|eslint|prettier|tsc|type ?check(?:s|er|ing)?|lint(?:er|ing| step| errors?)?|ci|test suite|dead code|dependabot|renovate config|(?:unit|integration|e2e|end[- ]to[- ]end|failing|flaky|missing) tests?|our code|docker(?:file)?|(?:deploy(?:ment)?|release) (?:workflow|step|script)|code ?base|readme|changelog|migrations?(?=\s*(?:$|[.,;:!?]|(?:for|that|file)\b))|(?:the|our|all) dependenc(?:y|ies))\b/i;
const CHECKS = '(?:tests?|specs?|build|pipeline|checks)\\b(?!\\s+(?:anxiety|scores?|results?|dates?|tube|quality|of\\b))';
/** Their tests or build: what is wrong with them, or what to do about it. */
const CHECKS_RE = new RegExp(
  `\\b(?:the|our|all|these|those)\\s+(?:[\\w-]+\\s+){0,3}${CHECKS}[^.?!\\n]{0,20}\\b(?:fail\\w*|red|green|broken|flaky|crash\\w*|pass\\w*|hang\\w*)\\b|\\b${MEND}\\s+(?:the|our)\\s+(?:[\\w-]+\\s+){0,3}${CHECKS}`,
  'i'
);
/** Parts only software has, as the thing that is changed. */
const PART_RE = new RegExp(
  `\\b(?:${MEND}|tests? for|cover)\\s+(?:[^.?!\\n]{0,40}\\s)?(?:the|our|all|its)\\s+(?:[\\w-]+\\s+){0,3}(?:middlewares?|end-?points?|apis?(?: routes?| client)?|auth(?:entication|orization)?|log-?in|sign-?(?:up|in)|check-?out|back-?end|front-?end|data ?base|schemas?|migrations?|quer(?:y|ies)|controllers?|reducers?|handlers?|routers?|serializers?|parsers?|web ?hooks?|web ?sockets?|cron jobs?|caching|modules?|components?|css|code ?base|(?:payment|user|order|search|mail|e-?mail|billing|account|notification)s? service)\\b`,
  'i'
);
/** Parts with no other sense, where a plainer request is enough: "make the search endpoint faster". */
const HARD_PART =
  '(?:the|our)\\s+(?:[\\w-]+\\s+){0,3}(?:middlewares?|end-?points?|api|back-?end|front-?end|controllers?|reducers?|serializers?|web ?hooks?|web ?sockets?|components?|code ?base)';
const HARD_PART_RE = new RegExp(
  `\\b(?:handle|make|support|format|show|use|let|split|write)\\b[^.?!\\n]{0,40}\\b${HARD_PART}\\b|\\b${HARD_PART}\\s+(?:should|must|needs?|never|does|doesn'?t|is not|isn'?t|returns?|throws?|crash\\w*)\\b`,
  'i'
);
const HANDED_RE = /\b(?:attached|attachment|below|above|pasted|this (?:file|code|script|snippet|function|query|html|css|python|sql|regex|error))\b/i;

/**
 * Could it be about code of theirs? A file named by its path, or a change to tests, a build or a part of a program that
 * is spoken of as there already. Only a guess: it counts with an account linked, and adds the tools to an ordinary turn.
 */
const perhapsTheirs = (t: string, text: string): boolean => {
  const said = t.replace(/\b(?:https?:\/\/|www\.)\S+/gi, ' ');
  // Code that came with the message is what the message is about.
  if (/```/.test(text) || HANDED_RE.test(said) || PROSE_RE.test(said) || OTHER_TOPIC_RE.test(said) || TRANSLATE_RE.test(said)) return false;
  if (PATH_RE.test(said)) return true;
  if (HOW_TO_RE.test(said) || /\bgithub\b/i.test(said)) return false;
  if (PART_RE.test(said) || HARD_PART_RE.test(said)) return true;
  if (!MEND_RE.test(said) && !/\b(?:write|format) (?:the|our)\b/i.test(said)) return false;
  // Two words of code beside "the" or "our": "the signup form does nothing, fix it in the app".
  const soft = new Set((said.match(new RegExp(SOFT_CODE_RE.source, 'gi')) || []).map((word) => word.toLowerCase()));
  return FILE_RE.test(said) || DEV_TOOL_RE.test(said) || CHECKS_RE.test(said) || (soft.size > 1 && /\b(?:the|our)\b/i.test(said));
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
  return best || (perhapsTheirs(t, text) ? 'maybe' : null);
};

/** Words of the code just worked on. "Test", "build", "issue" and the like need to be the ones at hand: "the tests", "add a test". */
const AT_HAND_RE =
  /\b(?:add|write|fix|update|run|re-?run|more|unit|failing|the|this|that|these|those|its|last|latest|your)\s+(?:(?:a|an|the|some|more|unit|all|new|last|latest|failing)\s+){0,2}(?:commits?|branch|builds?(?! (?:quality|up|order))|tests?|issue(?! (?:between|with|in|of))|code(?! of)|pull request|pr(?=\s*(?:$|[.,;:!?#\d]|(?:and|to|for (?:it|that|this))\b))|diff|changes?|fix|function|files?)\b/i;
const EVERYDAY_WORDS_RE = /\b(?:github|repos?|repositor(?:y|ies)|commit(?:s|ted)?|branch(?:es)?|builds?|tests?|issue|code|ci|pull requests?)\b/gi;
const isAboutThatCode = (text: string): boolean =>
  FILE_RE.test(text) ||
  AT_HAND_RE.test(text) ||
  ((CHANGE_RE.test(text) || /\b(?:the|this|that|it|its|our)\b/i.test(text)) && hasCode(text.replace(EVERYDAY_WORDS_RE, ' ')));

/** Something new, without a word on what is there: "write a script that renames photos". */
const FROM_NOTHING_RE = new RegExp(
  `${POLITE}(?:write|make|create|build|generate|give|show|draft|design|implement)\\s+(?:me\\s+)?(?:an?|some)\\s+(?!(?:[\\w-]+\\s+){0,2}(?:tests?|branch|pull request|pr|commit|issue|readme|release)\\b)(?!.*\\b(?:the|this|it|its|our)\\b)`,
  'i'
);

/** "Yes", "go ahead, make it private", "done": words that only carry on with what was being done, unlike "thanks". */
const GO_ON_RE = new RegExp(
  "^(?:(?:yes|yep|yup|yeah|sure|ok(?:ay)?|k|please|right|perfect|sounds good|great|cool|done|ready|connected|go(?: ahead| on| for it)?|continue|carry on|keep going|proceed|do (?:it|that|so)|try (?:it )?again|retry|again|next)\\b[\\s,.!-]*)+" +
    "(?:(?:and|then|now|it'?s|it|that|this|them|all|both|the|with|to|for|me|i|i'?ve|is|are|a|an|my|your|you|can|will|please|next|step|steps?|part|rest|plan|same|first|second|third|one|option|\\d|allowed|approved|connected|linked|pressed|signed|in|done|finish|start|create|make|build|run|fix|add|use|private|public|again|go|ahead|from|where|we|left|off|stopped|what|was|were|doing|before)\\b[\\s,.!?-]*){0,12}$",
  'i'
);

/** More ways to say it, read only with an account linked: "pls continue", "resume", "keep going with the checkout", "what's next?". */
const RESUME_RE = new RegExp(
  `${POLITE}(?:(?:yes|yeah|sure|ok(?:ay)?|great|plz|just|then|go ahead and)[\\s,.!-]+)*(?:continue|resume|carry on|keep (?:going|at it|working)|go on|proceed|pick (?:it|this)? ?up (?:where|from)|finish(?: (?:it|this|that|up|off|the (?:job|work|rest|task)|what you (?:started|were doing)))|next steps?|what(?:'?s| is| else is) (?:next|left|missing))\\b[^?!\\n]{0,60}[.!?\\s]*$`,
  'i'
);
/** They pick GitHub for what was just planned: "great, github please". */
const ON_GITHUB_RE =
  /^(?:(?:yes|yep|yeah|sure|ok(?:ay)?|great|good|nice|cool|perfect|alright|fine|let'?s|and|then|do it|go(?: with)?|use|in|on|via|through|with|to|my|the|please|pls|plz)\b[\s,.!-]*)*github(?: it is)?[\s,.!]*(?:(?:please|pls|plz|then|repo|now|thanks|sounds good|is fine|is good|works)\b[\s,.!]*)*$/i;
/** "Yes push it": where it goes is only clear after talk about code. */
const SEND_IT_RE =
  /^(?:(?:yes|yep|yeah|sure|ok(?:ay)?|great|good|nice|cool|perfect|alright|and|then|now|go ahead and|please|pls|plz)\b[\s,.!-]*)*(?:push|commit|ship|upload|deploy|publish)\s+(?:it|this|that|them|everything|all(?: of it)?)(?:\s+(?:up|now|then|please|pls|plz|for me|too))*[\s.!]*$/i;
const PROGRAM_RE = /\b(?:app|web ?app|web ?site|bot|program|browser extension|plugin|cli|calculator|game)\b/i;
const NEVER_MIND_RE = /^(?:(?:oh|ok(?:ay)?|no|actually|sorry)[\s,]+)*(?:never ?mind|forget (?:it|that|about it)|no,? thanks?(?: you)?|leave it|nothing|none|not (?:now|yet|today))(?:[\s,]+(?:for now|right now|now|today|at the moment|thanks|thank you))*[\s.!]*$/i;
/** Thanks, and nothing more to do. */
const THANKS_RE = /^(?:(?:ok(?:ay)?|great|perfect|cool|nice|alright|got it|good)[\s,.!]+)*(?:thanks?(?: you)?|thx|ty|cheers|good ?night|bye)(?:[\s,.!]+(?:a lot|so much|for now|that(?:'?s| is|'?ll be| will be) (?:all|it)|i'?m done|we'?re done|bye))*[\s.!]*$/i;

/**
 * What an answer says after it worked in a repository: its branch, its pull request, or the line the page writes for one
 * that was cut off (components/chat/AIChatPlatform.tsx repoWorkSoFar).
 */
const REPO_ANSWER_RE = /\bWork so far in [\w.-]+\/[\w.-]+:|\bdreamstream(?:-run)?\/[a-z0-9-]+|\bpull request #\d+|\bcodespaces\.new\/|\bgithub\.(?:com|dev)\/[\w-]+\/[\w.-]+\/(?:tree|pull|commit|actions)\b/i;

/** The answer that was cut off in the middle of such work (repoWorkSoFar). */
const CUT_OFF_RE = /\bWork so far in [\w.-]+\/[\w.-]+:/i;
/** An answer that asks which repository is meant. */
const ASKS_WHICH_RES: RegExp[] = [
  new RegExp(`\\b(?:which|what|names?|tell me|let me know|share|send|give me|point me|need|provide|paste)\\b[^.?!\\n]{0,80}\\b(?:${REPO}|owner/(?:name|repo)\\b)`, 'i'),
  new RegExp(`\\b${REPO}[^?\\n]{0,160}\\?`, 'i')
];
/** An answer that asks for the name of something the person spoke of, or which of their projects it is. */
const ASKS_NAME_RE = /\b(?:which|what) (?:project|app|site|code ?base)\b[^.!\n]{0,60}\?|\bwhat(?:'s| is| do you call| would you call)\b[^.?!\n]{0,40}\b(?:called|names?|call it)\b[^.!\n]{0,20}\?/i;

const HISTORY_LOOKBACK = 6;

const textOf = (content: unknown): string =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((p) => (p && typeof p === 'object' && typeof (p as { text?: unknown }).text === 'string' ? (p as { text: string }).text : '')).join(' ')
      : '';

const usedRepoTools = (m: Record<string, unknown>): boolean => {
  const events = Array.isArray(m.toolEvents) ? (m.toolEvents as { tool?: unknown }[]) : [];
  const cards = Array.isArray(m.artifacts) ? (m.artifacts as { type?: unknown }[]) : [];
  return (
    events.some((e) => typeof e?.tool === 'string' && e.tool.startsWith('repo_')) ||
    cards.some((a) => typeof a?.type === 'string' && a.type.startsWith('github_'))
  );
};

/**
 * Do the last few messages before this one show work in a repository? The page sends its history as plain text, so
 * this reads what a person asked, what an answer reported, and the words a GitHub card sends once its button was
 * pressed; tool names and cards count too where a caller sends them.
 */
export const recentRepoWork = (history: readonly unknown[], linked: boolean, known: readonly string[] = []): boolean =>
  history.slice(-HISTORY_LOOKBACK).some((message, i, recent) => {
    const m = message && typeof message === 'object' ? (message as Record<string, unknown>) : null;
    if (!m) return false;
    if (usedRepoTools(m)) return true;
    const text = textOf(m.content);
    if (m.role === 'user') {
      const intent = repoIntent(text, known);
      return intent === 'work' || (linked && (intent === 'mention' || inContext(text, history.slice(0, history.length - recent.length + i), known) === 'work'));
    }
    if (m.role !== 'assistant' || !linked) return false;
    const before = recent[i - 1] as { role?: unknown; content?: unknown } | undefined;
    return REPO_ANSWER_RE.test(text) || (m.connectorData === true && before?.role === 'user' && repoIntent(textOf(before.content), known) !== null);
  });

/**
 * Does any message carry content of a repository of theirs: a GitHub tool ran for it, or an answer reports such work?
 * `linked`: an account is linked, or the conversation is marked as holding connected content (ai/privacy).
 */
export const holdsRepoContent = (history: readonly unknown[], linked: boolean): boolean =>
  history.some((message) => {
    const m = message && typeof message === 'object' ? (message as Record<string, unknown>) : null;
    if (!m) return false;
    return usedRepoTools(m) || (m.role === 'assistant' && (linked ? REPO_ANSWER_RE : CUT_OFF_RE).test(textOf(m.content)));
  });

/** What stands around a repository's name when a person only says which one it is. */
const AROUND_NAME_RE =
  /(?<![\w-])(?:it'?s|it is|that'?s|that is|that would be|it was|i mean|i think|i guess|the|my|our|this|one|repo|repository|project|app|is|called|named|name|in|use|try|work|for|from|with|on|at|under|branch|main|master|develop|dev|please|pls|plz|thanks|thank you|thx|ok(?:ay)?|yes|yep|yeah|sure|hi|hey|just|only|and)(?![\w-])/gi;
const NO_NAME_RE = /^(?:no|none|nope|nah|nothing|never|mind|idk|dunno|cancel|stop|wait|later|skip|neither|any|all|which|what|why|who|how|help|hello|bye|lol|cool|great|good|nice|perfect|right|fine|done)$/i;
/** Which one of several, or that it should be a new one. */
const PICKS_RE =
  /^(?:(?:the|both|either|all)\s+)?(?:first|second|third|last|latest|newest|latter|former|other|bottom|top|\d+(?:st|nd|rd|th)?|both|all|either)(?:\s+(?:one|two|of them))?[\s.!]*$|\b(?:create|make|start|set ?up)\s+(?:it|one|that|(?:a|the)\s+(?:new\s+)?(?:one|repo\w*))\b|^(?:a\s+)?new(?:\s+one)?[\s.!]*$/i;

/** Is the message no more than the name of a repository: an `owner/name`, one they allowed, or a word that may be one? */
const saysRepo = (text: string, known: readonly string[]): 'pair' | 'known' | 'perhaps' | null => {
  if (text.length > 100) return null;
  const wordsOf = (t: string): string[] => t.replace(AROUND_NAME_RE, ' ').split(/[\s,;:!?"'`()]+/).filter((word) => /\w/.test(word));
  const [pair] = repoNamesIn(text);
  if (pair) return wordsOf(text.replace(pair, ' ')).length ? null : 'pair';
  for (const repo of known) {
    const name = new RegExp(`(?:^|[^\\w/-])${nameShapes(repo).spoken}(?![\\w-])`, 'i');
    if (name.test(text) && !wordsOf(text.replace(name, ' ')).length) return 'known';
  }
  const words = wordsOf(text);
  return words.length === 1 && /^[A-Za-z0-9][\w.-]{1,99}$/.test(words[0]) && !NO_NAME_RE.test(words[0].replace(/\.+$/, '')) ? 'perhaps' : null;
};

/** After work that was cut off: a word that goes on with it anywhere in the message, or one for a part of it. */
const ABOUT_CUT_WORK_RE = /\b(?:continue|keep going|go on|carry on|resume|pick (?:it )?up|(?:the|that|this|last) (?:run|build|branch|commit|deploy|pr|pull request|tests?|checks?))\b/i;

const namesKnown = (answer: string, known: readonly string[]): boolean =>
  known.some((repo) => new RegExp(`(?:^|[^\\w/-])${escaped(repo)}(?![\\w-])`, 'i').test(answer));

/**
 * What a message that says little by itself means after the ones before it, with an account linked: the answer to
 * "which repository?", and going on with a plan or with work that was cut off. Undefined: nothing of the kind.
 */
const inContext = (text: string, history: readonly unknown[], known: readonly string[]): 'work' | 'maybe' | null | undefined => {
  const said = spelled(text.trim());
  const recent = history.slice(-HISTORY_LOOKBACK).map((message) => (message && typeof message === 'object' ? (message as { role?: unknown; content?: unknown }) : {}));
  const last = recent[recent.length - 1];
  if (last?.role !== 'assistant') return undefined;
  const answer = textOf(last.content);
  const asked = recent.filter((m) => m.role === 'user').map((m) => textOf(m.content));
  const intents = asked.map((t) => repoIntent(t, known));
  const other = OTHER_TOPIC_RE.test(said) || PROSE_RE.test(said);
  const which = ASKS_WHICH_RES.some((re) => re.test(answer)) || (/\?/.test(answer) && (namesKnown(answer, known) || (repoNamesIn(answer).length > 0 && asked.some(hasCode))));
  const name = saysRepo(said, known);
  if (NEVER_MIND_RE.test(said) || THANKS_RE.test(said)) return null;
  // The name may come with more: "octo/shop, the crash is in the camera file".
  if (which && said.length <= 200 && repoNamesIn(said).length && !HOW_TO_RE.test(said)) return 'work';
  const ofCode = asked.some(hasCode);
  if (name && which) return 'work';
  if (name === 'pair' && (intents.some(Boolean) || ofCode)) return 'work';
  // "Shop" and "recipes" are also words of a page or a quiz.
  if (name === 'known' && (intents.some(Boolean) || asked.some(hasHardCode) || (ofCode && ASKS_NAME_RE.test(answer)))) return 'work';
  if (name && intents.some(Boolean) && ASKS_NAME_RE.test(answer)) return 'work';
  // "Yes" to a question: work when the question is about a repository, perhaps when it is about what may be their code.
  const latest = intents[intents.length - 1];
  if ((latest || which) && !other && (GO_ON_RE.test(said) || RESUME_RE.test(said)) && answer.includes('?')) return which ? 'work' : 'maybe';
  if (other || isTrivialChat(said)) return undefined;
  if (which && PICKS_RE.test(said)) return 'work';
  // After work that was cut off a short message goes on with it, unless it asks for something new or how a thing is done.
  if (CUT_OFF_RE.test(answer) && said.length <= 100) {
    if (RESUME_RE.test(said) || GO_ON_RE.test(said) || hasCode(said) || ABOUT_CUT_WORK_RE.test(said)) return 'work';
    if (!HOW_TO_RE.test(said) && !FROM_NOTHING_RE.test(said)) return 'maybe';
  }
  if (ON_GITHUB_RE.test(said)) return 'work';
  if (SEND_IT_RE.test(said) && (/```/.test(answer) || hasHardCode(answer) || asked.some((t) => hasCode(t) || PROGRAM_RE.test(t)))) return 'work';
  // A short reply to a question about what may be their code keeps the tools.
  return (which || (latest && answer.includes('?'))) && said.length <= 100 && !HOW_TO_RE.test(said) ? 'maybe' : undefined;
};

/** A thing in the house rather than in a program. */
const DEVICE_RE = /\b(?:(?:external|hard|usb|flash|thumb)\s+(?:drives?|disks?|sticks?)|printers?|wi-?fi|tvs?|televisions?|washing machine|dishwasher|fridge|oven|boiler|jacket|shirt|(?:front|back|garage|car) doors?)\b/i;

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
  const context = linked ? inContext(text, history, known) : undefined;
  if (context === 'work' || context === null) return context;
  const goesOn = GO_ON_RE.test(text.trim()) || (linked && RESUME_RE.test(spelled(text.trim())));
  if (!goesOn && (!linked || isTrivialChat(text))) return null;
  if (recentRepoWork(linked ? history : history.slice(-2), linked, known)) {
    if (goesOn) return 'work';
    const t = askIn(text);
    if (DEVICE_RE.test(t) && !hasHardCode(t)) return null;
    // Another subject, a text to write, or a question about code in general rather than about "the" code.
    const aside = OTHER_TOPIC_RE.test(t) || PROSE_RE.test(t) || (HOW_TO_RE.test(t) && !/\b(?:the|this|that|it|our|you|we)\b/i.test(t));
    if (!aside && isAboutThatCode(t) && !FROM_NOTHING_RE.test(t)) return 'work';
    return aside && !hasCode(t) ? null : 'maybe';
  }
  return linked && (intent === 'maybe' || context === 'maybe') ? 'maybe' : null;
};

export const isRepoWork = (turn: Parameters<typeof repoTurn>[0]): boolean => repoTurn(turn) === 'work';
