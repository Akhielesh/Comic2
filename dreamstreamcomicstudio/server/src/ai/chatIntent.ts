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

/**
 * What is read of one message, however long it is: a request stands at its start or at its end. Code that is cut in the
 * middle stays marked as code on both sides.
 */
const READ_CHARS = 1_000;
const endsInCode = (part: string): boolean => part.split('```').length % 2 === 0;
const clipped = (text: string): string => {
  const t = (text || '').trim();
  if (t.length <= 2 * READ_CHARS) return t;
  const [start, end] = [t.slice(0, READ_CHARS), t.slice(-READ_CHARS)];
  return `${start}${endsInCode(start) === endsInCode(end) ? '\n' : '\n```\n'}${end}`;
};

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
  "github\\b(?!(?:'s)?\\s*(?:(?:links?|urls?|profiles?|user ?names?|handles?|bio|icons?|logos?|badges?|buttons?|stars?|trending|search|copilot|sponsors?|log-?ins?|sign-?(?:in|up)|o?auth\\w*|sso|api|integration|webhooks?|clone|alternatives?|desktop|student|contributions?|streak|activity|followers|passwords?|2fa|ssh|settings|notifications?|emails?|billing|bills?|billed|page|stats|statistics|plans?|has|was|are|is(?!\\s+(?:now\\s+)?(?:connected|linked|ready)))\\b|[:=]))";
/** Up to `n` characters of one sentence, without the words in `not`. */
const gap = (n: number, not: string): string => `(?:(?!\\b(?:${not})\\b)[^.?!\\n]){0,${n}}?`;
/** Where a request ends, or goes on with something else. */
const DONE = '(?=\\s*(?:$|[.,;:!?)\\n]|(?:and|then|now|again|please|pls|plz|too|also|first|for me|so|but|before|after|once|until|if|when|thanks|thx|asap|locally)\\b))';

const LOOKING = 'list|lists|links?|examples?|overview|summary|best|top|popular|trending|most|similar|famous|find|search|compare|know|learn|understand|projects|libraries|developers|users|people|languages|2fa|two[- ]factor|ssh|gpg|account|password|profile|star|stars|follow';

/** Something to be done on GitHub. */
const WORK_RES: RegExp[] = [
  // A new repository.
  new RegExp(`\\b(?:create|make|start|set ?up|spin up|init(?:iali[sz]e)?|open|need|want|give me|get me|can i have|new|add)\\b${gap(40, `${LOOKING}|in|on|of|from|with|about|that|which|to(?!\\s+(?:create|make|start|open|have))`)}\\b(?!repos\\b|repositories\\b)${REPO}`, 'gi'),
  new RegExp(`(?:^|\\bset me up with\\s+)(?:please\\s+)?(?:(?:a|new|another|private|public|github|gh)\\s+)*(?:repo|repository)\\s+(?:for|called|named|create|please|pls)\\b`, 'gi'),
  /\b(?:create|make|start|set ?up)\s+(?:(?:a|new|another|the|my)\s+)*(?:github|gh)\s+project\b/gi,
  /\b(?:crea|crear|cria|criar|crée|créer|mach|erstell\w*|sube|subir|lade|mets)\b[^.?!\n]{0,40}\b(?:repo|repositorio|repositório|dépôt|github)\b/gi,
  // Something put on GitHub, or into a repository.
  new RegExp(`\\b(?:push|commit|upload|save|put|publish|ship|add|move|check|sync|back ?up|send|store|release|tag|stick|throw|drop|copy|import|deploy|get|turn|make|convert|export|want|need|bring|submit|(?<=\\b(?:to|please|you)\\s)have|pushing|committing|putting)\\b${gap(60, 'links?|url|badge|icon|logo|button|profile|username|handle|mention|reference|access|denied|rejected|errors?')}\\b(?:to|on|onto|in|into)\\s+(?:(?:my|our|the|a|that|this|new|private|public)\\s+){0,3}(?:[\\w.-]+\\s+)?(?:${HUB}|${REPO})`, 'gi'),
  new RegExp(`\\b(?:ship|save|publish|release|export|push|upload|package|set ?up|start|put|make|create|store|keep|host)\\s+(?:(?:this|it|that|these|those|everything|all)|(?:my|our|the)\\s+(?:[\\w-]+\\s+){0,2}(?:code|app|project|site|website|game|bot|script|tool|work|files?))\\b${gap(20, 'about')}\\bas\\s+(?:(?:my|our|the|an?|new|private|public|open[- ]source|github|gh)\\s+){0,4}${REPO}`, 'gi'),
  // A change in one particular repository.
  new RegExp(`\\b(?:create|write|make|fix|change|edit|update|delete|remove|rename|refactor|implement|replace|bump|upgrade|clean ?up)\\b${gap(60, 'about|summary|review')}\\b(?:in|on|to|from|of|inside)\\s+(?:my|our|the|this|that)\\s+(?:[\\w.-]+\\s+)?${REPO}`, 'gi'),
  // Something built there.
  new RegExp(`\\b(?!start (?:using|with)\\b)(?:build|code|write|develop|make|create|start|host|deploy|publish|version control|set ?up|work|prototype|implement|launch|do|run)\\b${gap(60, `${LOOKING}|link|badge`)}\\b(?:on|with|in|using|via|through|inside)\\s+(?:(?:my|our|the)\\s+)?${HUB}`, 'gi'),
  new RegExp(`(?<!\\b(?:a|an|the|this|that|any|of|your)\\s)\\b(?:connect|link|access|enable|hook up|integrate)\\b${gap(30, 'link|links')}\\b${HUB}(?!\\s+without\\b)`, 'gi'),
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
  /\b(?:don'?t(?! (?:forget|we|you))|do not|didn'?t|never|not|without|instead of|rather than|can(?:'?t(?! (?:you|we))|not)|couldn'?t(?! (?:you|we))|(?:un)?able to|(?:tried|trying|failed|fails?) to|(?:when(?:ever)?|if|after|before|every time) i)\s+(?:\w+\s+){0,2}$|\b(?:when(?:ever)?|while|after|before)\s+$/i;
/** "A command to commit all files", "a script that pushes to a repo": the request is for the program. */
const OF_A_PROGRAM_RE =
  /\b(?:write|make|create|build|give|generate|code|need|want|show)\b[^.?!\n]{0,40}\b(?:commands?|scripts?|tools?|functions?|programs?|bots?|cli|macros?|alias|snippet|one-?liner)\s+(?:that|which|to)\s+(?:(?!and\b|then\b)[\w'/-]+\s+){0,6}$/i;
/** GitHub joined to another service. "Connect GitHub to push my code" names none. */
const ELSEWHERE_RE =
  /\b(?:connect|link|integrate|hook(?: up)?|sync)\b[^.?!\n]{0,30}\bgithub\s+(?:up\s+)?(?:to|with)\s+(?:(?:my|our|the)\s+)?(?:jira|slack|notion|vercel|netlify|linear|linkedin|discord|trello|figma|asana|clickup|confluence|zapier|heroku|gitlab|bitbucket|azure|aws|google (?:drive|docs|sheets|calendar|chat|cloud)|(?:microsoft )?teams|telegram|jenkins|vs ?code|xcode)\b/i;

/** Their own code. "My boss wants a GitHub account" is about somebody else. */
const OWN_RE = new RegExp(
  `\\b(?:my|our)\\s+(?:(?!(?:is|was|has|had|wants?|needs?|says?|said|uses?|likes?|does|did|have|should|includes?|mentions?|contains?|resume|cv|bio|on|in|to|and|or|with|about|but|for)\\b)[\\w.-]+\\s+){0,3}(?:${REPO}|${HUB}|pull requests?\\b|(?:code(?: ?base)?|project|app|site|website)\\s+(?:on|in)\\s+${HUB})`,
  'i'
);
/** What may be done with it, or became of it: about having a repository, not work in one. */
const ADVICE_RE = /(?<!\bhow )\b(?:should|can|could|may|must) (?:i|it|others?|any(?:one|body)|some(?:one|body)|people|they|he|she)\b(?! (?:have|get|ask)\b)|\b(?:legal(?:ly)?|by accident|accidentally)\b/i;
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

const FILE_RE = /(?<![\w-])[\w-]{1,100}\.(?:tsx?|jsx?|mjs|py|go|rs|java|rb|php|css|scss|html|json|ya?ml|md|toml|sh|sql|swift|kt|cpp|cs|vue|svelte)\b/i;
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
  /\b(?:weather|forecast|temperature|umbrella|recipes?|cook(?:ing)?|dinner|lunch|breakfast|meals?|food|groceries|restaurants?|caf[eé]s?|coffee|milk|bread|poems?|haikus?|stor(?:y|ies)|songs?|jokes?|lyrics|movies?|films?|music|flights?|hotels?|trips?|travel|vacation|holiday|stock (?:price|market)|bitcoin|news|headlines|football|soccer|basketball|marathon|workouts?|diet|doctor|blood|medical|health(?! checks?\b)|biology|chemistry|physics|history|geography|maths?|algebra|exams?|homework|essays?|grammar|stud(?:y|ying)|revis(?:e|ion)|teachers?|students?|school|lecture|bank|bakery|office|landlord|boss|neighbou?rs?|wedding|birthday|gifts?|garden|stairs|wobbles?|furniture|gaming pc|pc parts|economist|magazine|newspaper|(?<!\b(?:i|you|we|they|users?|people|to)\s)press(?!\s+(?:the|an?|on|it|submit|enter|escape|save|send|cancel|\w+\s+(?:button|key))\b)|journalists?|capital of|president|translate)\b/i;

/** A piece of writing or a picture, unless it is the name of a program ("a quiz app"). */
const PROSE_RE = new RegExp(
  '\\b(?:write|draft|make|create|give|prepare|design|compose|need|want|generate|build|show)\\b[^.?!\\n]{0,40}\\b(?:lists?|tables?|charts?|graphs?|summary|overview|comparison|ranking|report|essays?|articles?|posts?|poems?|stor(?:y|ies)|songs?|jokes?|haikus?|slides?|deck|presentation|tutorial|guide|explanation|spreadsheet|quiz|flashcards?|infographic|diagrams?|flow ?charts?|cheat ?sheet|e-?mails?|letters?|messages?|bio|resume|cv|speech|statement|pitch|tweets?|thread|captions?|lesson|video|newsletter|announcement|press release|plan|ideas?|checklist|policy|logos?|posters?|qr codes?|(?:pictures?|images?|photos?|drawings?|illustrations?|paintings?|sketch(?:es)?) of)\\b' +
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
  /^\s*(?:(?:please|hi|hey|hello|so|and|but|ok(?:ay)?|also|now)[\s,]+)*(?:how (?:do|does|did|can|could|should|would|to|is|are|many|much)\b|what\b(?! about)|which\b|where\b|who\b|why\b(?! (?:not|don'?t (?:we|you)))|when (?:do|does|did|should|is|are|was|will|can)\b|explain\b|define\b|describe\b|compare\b|teach\b|difference between\b|[^.?!\n]{0,60}\b(?:vs\.?|versus)\s|(?:can|could|would|will) you (?:please )?(?:explain|teach|tell|show)\b|(?:tell|show|teach) me (?:how|what|why|about)\b|help me understand\b|i(?:'d| would)? (?:want|like|need) to (?:know|learn|understand)\b|(?:do|does|did|should|must|am|is|are|was|were) (?!the\b|my\b|our\b|all\b)\w+|(?:can|could|may) i (?!have\b|get\b|ask\b))/i;

const PAIR_RE = /(^|[\s"'`(:])([A-Za-z0-9][A-Za-z0-9_-]{0,38})\/([A-Za-z0-9][\w.-]{0,99})(?=$|[\s"'`),:;!?]|\.(?:\s|$))/g;
/** Words people join with a slash, and folders: neither is an owner. */
const NOT_AN_OWNER =
  /^(?:\d+|and|or|he|she|his|her|they|him|yes|no|true|false|on|off|in|out|input|read|write|client|server|front|front-?end|back|back-?end|tcp|udp|http|https|km|mi|w|n|c|a|b|i|pros|cons|day|night|src|app|apps|lib|libs|utils?|helpers|hooks|test|tests|docs?|public|server|components?|pages|packages|scripts|assets|styles|usr|etc|home|var|tmp|bin|opt|text|image|audio|video|application|dreamstream|dreamstream-run|feature|fix|origin)$/i;
/** Where an `owner/name` stands when it is a place to work in, and where it only describes something ("the good/evil essay"). */
const PLACE = '\\b(?:in|to|into|of|from|at|inside|for|against|clone|fork|convert|migrate|refactor|upgrade|port|debug|deploy|rewrite|make|work on|fix|update)\\s+(?:(?:the|my|our)\\s+)?(?:(?:repo|repository|project|github)\\s+)?';
const CHANGE_RE =
  /\b(?:fix|add|change|refactor|review|clone|run|update|implement|remove|delete|rename|upgrade|bump|migrate|build|test|deploy|debug|merge|commit|push|open|create|make|write|rewrite|convert|port|fork|revert|undo|optimi[sz]e|document|work on|resolve|solve|address)\b/i;

/** Something is asked for, also in words that name no change: "sort it out", "have a look". */
const REQUEST_RE = new RegExp(
  `${CHANGE_RE.source}|\\b(?:sort|clean) (?:it|this|that|them)\\b|\\b(?:look|check) (?:into|at|it)\\b|\\b(?:have|take) a look\\b|\\b(?:can|could|would) you (?:please )?(?:look|check|help)\\b|\\b(?:take care of|deal with|clean up|speed up|repair)\\b`,
  'i'
);
/** Anything to do or to find out in a repository of theirs. "My repo got 100 stars!" has nothing of the kind. */
const OWN_ASKED_RE = new RegExp(
  `${REQUEST_RE.source}|\\b(?:list|show|read|see|find|search|scan|check|explain|summari[sz]e|tell|describe|translate|copy|import|compare|use|go|get|give|let'?s?|take|look|work|start|continue|connect(?:ed)?|link|hook|sign in|log in(?:to)?|set|put|save|store|want|needs?|i'?d like|bugs?|typos?|broken|fail\\w*|red|wrong|errors?|issues?|crash\\w*|slow|outdated|missing|what|whats|which|why|where|how)\\b|^\\s*(?:(?:hi|hey|hello|so|and|ok(?:ay)?)[\\s,]+)*(?:is|are|do|does|did|has|have|any)\\b`,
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
  let t = text.replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/^[ \t]*>.*$/gm, ' ').trim();
  const handsOver = t.search(/:(?!\/\/)|\n/);
  if (handsOver > 0 && /\b(?:summari[sz]e|translate|proofread|rewrite|rephrase|paraphrase|shorten|polish|correct|spell-?check|grammar|explain|reply to|respond to|answer)\b/i.test(t.slice(0, handsOver))) {
    t = t.slice(0, handsOver);
  }
  return spelled(withoutQuotes(t));
};

/**
 * A repository they allowed, and how a person writes its name. `exact`: a name no everyday word has, with its dashes and
 * underscores alike. `spoken`: also with spaces, or run together. The patterns are made once for a turn, and only for a
 * name whose words are in a text.
 */
interface KnownRepo {
  repo: string;
  words: string[];
  shapes: () => { full: RegExp; spoken: RegExp; exact?: RegExp; place: RegExp };
}
const knownRepo = (repo: string): KnownRepo => {
  const name = repo.split('/')[1] || repo;
  const parts = name.split(/[-_.]+/).filter(Boolean);
  const several = parts.length > 1;
  const spoken = several ? parts.map(escaped).join('[-_.\\s]*') : escaped(name);
  const alone = (shape: string) => new RegExp(`(?:^|[^\\w/-])${shape}(?![\\w-])`, 'i');
  let made: ReturnType<KnownRepo['shapes']> | undefined;
  return {
    repo,
    words: (several ? parts : [name]).map((part) => part.toLowerCase()),
    shapes: () =>
      (made ??= {
        full: alone(escaped(repo)),
        spoken: alone(spoken),
        ...(several ? { exact: alone(parts.map(escaped).join('[-_.]+')) } : /[-_.\d]/.test(name) ? { exact: alone(escaped(name)) } : {}),
        // "Shop", "notes", "habit tracker": everyday words, unless that is where something is changed. "A shop app" is a new one.
        place: new RegExp(`\\b(?:in|to|into|of|from|on)\\s+(?:(?:the|my|our)\\s+)?${spoken}\\b${DONE}|(?<!\\b(?:an?|another|some|any|new|which)\\s+)\\b${spoken}\\s+(?:repo|project|app|site|code)\\b`, 'i')
      })
  };
};

/** What one turn reads: the repositories it knows, and what it made of the messages it has read already. */
interface Reading {
  known: KnownRepo[];
  intents: Map<string, RepoIntent>;
}
const newReading = (known: readonly string[]): Reading => ({ known: known.map(knownRepo), intents: new Map() });
const mayName = (text: string, known: readonly KnownRepo[]): KnownRepo[] => {
  const t = text.toLowerCase();
  return known.filter(({ words }) => words.every((word) => t.includes(word)));
};

/** What a repository they allowed, or an `owner/name`, adds to a sentence. */
const namedIntent = (s: string, all: string, known: readonly KnownRepo[], howTo: boolean): RepoIntent => {
  let found: RepoIntent = null;
  for (const repo of mayName(s, known)) {
    const { full, spoken, exact, place } = repo.shapes();
    if (full.test(s)) return 'mention';
    if (!spoken.test(s)) continue;
    if (exact?.test(s)) return 'mention';
    if (!place.test(s) || !CHANGE_RE.test(s)) continue;
    const rest = all.replace(new RegExp(spoken.source, 'gi'), ' ');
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

const intentOf = (s: string, all: string, known: readonly KnownRepo[]): RepoIntent => {
  if (HOW_TO_SAY_RE.test(s) || ELSEWHERE_RE.test(s)) return null;
  const howTo = HOW_TO_RE.test(s);
  const own = OWN_RE.test(s) && !ABOUT_ME_RE.test(s) && !(howTo && /\bgithub account\b/i.test(s));
  const prose = PROSE_RE.test(s) || (!own && TRANSLATE_RE.test(s));
  const line = s.match(ABOUT_ME_LINE_RE);
  // In a sentence that asks for a text, only a second request counts: "write a post and push it to GitHub".
  const asked = (re: RegExp): boolean =>
    [...s.matchAll(re)].some((m) => {
      const before = s.slice(Math.max(0, (m.index || 0) - 120), m.index);
      if (line && ADDS_RE.test(m[0]) && (m.index || 0) + m[0].length > (line.index || 0)) return false;
      // "I put my homework on GitHub" is told, "I need a repo" is asked.
      if (/\bi\s+(?:(?:just|already|once)\s+)?$/i.test(before) && !/^(?:need|want|have)\b/i.test(m[0])) return false;
      return !NOT_ASKED_RE.test(before) && !OF_A_PROGRAM_RE.test(before) && (!prose || /(?:\b(?:and|then|also)|[,;])\s*$/i.test(before));
    });
  if ((own && !prose && OWN_ASKED_RE.test(s) && !ADVICE_RE.test(s)) || (!howTo && WORK_RES.some(asked))) return 'work';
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

/** A text of very many lines is read at both ends. */
const SENTENCES = 60;
const sentencesOf = (t: string): string[] => {
  const all = t.split(/(?<=[.?!])\s+|\n+/).filter((sentence) => sentence.trim());
  return all.length <= SENTENCES ? all : [...all.slice(0, SENTENCES / 2), ...all.slice(-SENTENCES / 2)];
};

/** The intent of a text that is clipped already. A turn asks for that of an earlier message more than once. */
const intentIn = (text: string, reading: Reading): RepoIntent => {
  const read = reading.intents.get(text);
  if (read !== undefined) return read;
  const t = askIn(text);
  let best: RepoIntent = null;
  if (t && CARD_WORDS_RE.test(t)) best = 'mention';
  else if (t && (!OTHER_HOST_RE.test(t) || /\bgithub\b/i.test(t))) {
    const known = mayName(t, reading.known);
    for (const sentence of sentencesOf(t)) {
      const intent = intentOf(sentence.trim(), t, known);
      if (intent && (!best || STRENGTH[intent] > STRENGTH[best])) best = intent;
      if (best === 'work') break;
    }
    best ||= perhapsTheirs(t, text) ? 'maybe' : null;
  }
  reading.intents.set(text, best);
  return best;
};

/** What a message alone says about work in a repository. `known`: repositories the person already allowed. */
export const repoIntent = (text: string, known: readonly string[] = []): RepoIntent => intentIn(clipped(text), newReading(known));

// ── A message after the ones before it ──────────────────────────────────────────────────────────

/** "Yes", "go ahead, make it private", "done": words that only carry on with what was being done, unlike "thanks". */
const GO_ON_RE = new RegExp(
  "^(?:(?:yes|yep|yup|yeah|sure|ok(?:ay)?|k|please|right|perfect|sounds good|looks good|lgtm|great|cool|done|ready|connected|go(?: ahead| on| for it)?|continue|carry on|keep going|proceed|do (?:it|that|so)|try (?:it )?again|retry|again|next)\\b[\\s,.!-]*)+" +
    "(?:(?:and|then|now|it'?s|it|that|this|them|all|both|the|with|to|for|me|i|i'?ve|is|are|a|an|my|your|you|can|will|please|next|step|steps?|part|rest|plan|same|first|second|third|one|option|\\d|allowed|approved|connected|linked|pressed|signed|in|done|finish|start|create|make|build|run|fix|add|use|private|public|again|go|ahead|from|where|we|left|off|stopped|what|was|were|doing|before)\\b[\\s,.!?-]*){0,12}$",
  'i'
);

/** More ways to say it, read only with an account linked: "pls continue", "resume", "keep going with the checkout", "what's next?". */
const RESUME_RE = new RegExp(
  '^\\s*(?:(?:please|pls|plz|can|could|would|will|you|hey|hi|hello|yes|yeah|sure|great|ok(?:ay)?|so|and|now|just|then|go ahead and)[\\s,.!-]+)*' +
    '(?:continue|resume(?! (?:tips|templates?|writing|for|formats?|examples?|help|review|builder)\\b)|carry on(?! (?:luggage|baggage|bags?|size)\\b)|keep (?:on )?(?:going|at it|working)|go on(?! (?:an?|holidays?|vacation|tour|strike)\\b)|proceed|do the rest|try (?:it )?(?:once more|one more time)|pick (?:it|this)? ?up (?:where|from)|finish(?: (?:it|this|that|up|off|the (?:job|work|rest|task)|what you (?:started|were doing)))|next steps?|what(?:\'?s| is| else is) (?:next|left|missing))\\b[^?!\\n]{0,60}[.!?\\s]*$',
  'i'
);
/** Of these, the ones that carry on with something that was begun. "What is missing in my diet" is not one. */
const STILL_GOING_RE = /\b(?:continue|resume|(?:go|carry|keep) on|keep (?:going|at it|working)|proceed|pick)\b/i;
/** What may stand before it once work was cut off: "alright, let's continue", "can we continue". */
const LETS_RE = /^\s*(?:(?:thanks|thank you|alright|all right|right|fine|good|cool|perfect|let'?s|let us|i(?:'d| would) like you to|i (?:want|need) you to|(?:can|could|shall|should) we)[\s,.!-]+)+/i;
/** They pick GitHub for what was just planned: "great, github please". */
const ON_GITHUB_RE =
  /^(?:(?:yes|yep|yeah|sure|ok(?:ay)?|great|good|nice|cool|perfect|alright|fine|let'?s|and|then|do it|go|use|in|on|via|through|with|to|my|the|please|pls|plz)\b[\s,.!-]*)*github(?: it is)?[\s,.!]*(?:(?:please|pls|plz|then|repo|now|thanks|sounds good|is fine|is good|works)\b[\s,.!]*)*$/i;
/** "Yes push it": where it goes is only clear after talk about code. */
const SEND_IT_RE =
  /^(?:(?:yes|yep|yeah|sure|ok(?:ay)?|great|good|nice|cool|perfect|alright|and|then|now|go ahead and|please|pls|plz)\b[\s,.!-]*)*(?:push|commit|ship|upload|deploy|publish)\s+(?:it|this|that|them|everything|all(?: of it)?)(?:\s+(?:up|now|then|please|pls|plz|for me|too))*[\s.!]*$/i;
const PROGRAM_RE = /\b(?:app|web ?app|web ?site|bot|program|browser extension|plugin|cli|calculator|game)\b/i;
const NEVER_MIND_RE =
  /^(?:(?:oh|ok(?:ay)?|no|nope|nah|actually|sorry|perfect|great|good|nice|cool|fine|alright|thanks|thank you)[\s,.!]+)*(?:never ?mind|forget (?:it|that|about it)|olv[ií]dalo|laisse tomber|vergiss es|no,? thanks?(?: you)?|leave it|nothing|none|not (?:now|yet|today)|that(?:'?s| is| was|'?ll be| will be) (?:it|all))(?:[\s,]+(?:for now|right now|now|today|at the moment|thanks|thank you))*[\s.!]*$/i;
/** The words these patterns are for are short. A longer message is read by its beginning, or not at all. */
const SHORT_CHARS = 300;

const listOf = (words: string): Set<string> => new Set(words.split(/\s+/).filter(Boolean));
const wordsOf = (text: string): string[] => text.toLowerCase().replace(/['’]/g, '').match(/[\p{L}\p{N}]+(?:[-_./][\p{L}\p{N}]+)*/gu) || [];

/** Thanks, praise and good-byes, and the words that go with them. */
const THANKS = listOf(
  `thanks thank thx ty tysm cheers merci danke gracias obrigado obrigada grazie bedankt awesome amazing wow whoa super lovely yay excellent brilliant
  quick fast wonderful fantastic sweet neat perfect great nice cool good right well beautiful impressive lol haha hehe hm hmm hmmm huh uh um oh ah goodnight goodbye
  bye cya night sleep love congrats bravo kudos no nope nah nein non later tomorrow soon really wait lmao omg yo hello hi hey dank appreciated happy luck care
  enough`
);
const BESIDE_THANKS = listOf(
  `you very much so a lot that thats was is it its all for now then the best man dude mate bro buddy guys folks again i im me my am done job work works
  worked helps helped one not today tonight everything anything else ok okay k yes yeah yep and but friend are youre will be day have too here this looks
  see ya talk to off with your help just what how nice muchas beaucoup vielen new year dreams take fair`
);
const isSmallTalk = (text: string): boolean => {
  const words = wordsOf(text);
  if (!words.length || words.length > 12 || (text.includes('?') && words.length > 1)) return false;
  return words.some((word) => THANKS.has(word)) && words.every((word) => THANKS.has(word) || BESIDE_THANKS.has(word));
};
/** "Yes" and "continue". "Great" and "perfect" are a yes only to a question. */
const goesOnWith = (said: string, asked: boolean, work: WorkWords = NO_WORK): boolean =>
  said.length <= SHORT_CHARS && (GO_ON_RE.test(said) || RESUME_RE.test(said)) && (asked || !isSmallTalk(said)) && !hasOtherTopic(said, work);

/** What an answer says after it worked in a repository: its branch, its pull request, or the line below. */
const REPO_ANSWER_RE =
  /\bWork so far in [\w.-]{1,100}\/[\w.-]{1,100}:|\bdreamstream(?:-run)?\/[a-z0-9-]|\bpull request #\d|\bcodespaces\.new\/|\bgithub\.(?:com|dev)\/[\w-]{1,100}\/[\w.-]{1,100}\/(?:tree|pull|commit|actions)\b/i;
/** The line the page writes for work that was cut off in the middle (components/chat/AIChatPlatform.tsx repoWorkSoFar). */
const CUT_OFF_RE = /\bWork so far in [\w.-]{1,100}\/[\w.-]{1,100}:/i;

const HISTORY_LOOKBACK = 6;
/** As much of a text as the model is sent (routes/chat.ts MAX_TEXT_CHARS). A branch may be named anywhere in an answer. */
const TEXT_CHARS = 24_000;

/** The words of a message; of each text as much as the model is sent. */
const textOf = (content: unknown): string => {
  const cut = (text: string): string => text.trim().slice(0, TEXT_CHARS);
  if (typeof content === 'string') return cut(content);
  if (!Array.isArray(content)) return '';
  return content.map((p) => (p && typeof p === 'object' && typeof (p as { text?: unknown }).text === 'string' ? cut((p as { text: string }).text) : '')).join(' ');
};

const usedRepoTools = (m: Record<string, unknown>): boolean => {
  const events = Array.isArray(m.toolEvents) ? (m.toolEvents as { tool?: unknown }[]) : [];
  const cards = Array.isArray(m.artifacts) ? (m.artifacts as { type?: unknown }[]) : [];
  return (
    events.some((e) => typeof e?.tool === 'string' && e.tool.startsWith('repo_')) ||
    cards.some((a) => typeof a?.type === 'string' && a.type.startsWith('github_'))
  );
};

/** The links that tell what an answer worked on. */
const GITHUB_LINK_RE = /^https?:\/\/(?:github\.(?:com|dev)|codespaces\.new)\//i;
/**
 * An answer as the page shows it, without the marks for bold, headings, links and code in a line. Fences of code stay.
 * So do links to GitHub, and one to a repository is its `owner/name`.
 */
const plainOf = (text: string): string =>
  text
    .replace(/\[([^\][\n]{1,300})\]\(([^\s()]{1,500})(?:\s[^()\n]{0,200})?\)/g, (_, words: string, to: string) => (GITHUB_LINK_RE.test(to) ? `${words} ${to}` : words))
    .replace(/<?https?:\/\/(?:www\.)?github\.com\/((?!(?:settings|features|topics|orgs|apps|marketplace)\/)[\w-]{1,39}\/[\w.-]{1,100}?)(?:\.git)?\/?>?(?=$|[\s),;:!?*_`"']|\.(?:\s|$))/gim, '$1')
    .replace(/^[ \t]{0,8}#{1,6}[ \t]+/gm, '')
    .replace(/\*+|~~|(?<!`)`{1,2}(?!`)/g, '')
    .replace(/(?<!\w)_{1,3}(?=\w)|(?<=[^\W_])_{1,3}(?!\w)/g, '');
/** Does an answer say this, as it was written or as it is shown? */
const says = (re: RegExp, content: unknown): boolean => {
  const text = textOf(content);
  return re.test(text) || re.test(plainOf(text));
};

/** An earlier message, clipped once. */
interface Said {
  by?: 'user' | 'assistant';
  text: string;
  /** Marked as holding content of a connected account. */
  marked: boolean;
  /** It ran a GitHub tool. */
  used: boolean;
  /** An answer that reports work in a repository. */
  reports: boolean;
}
const saidIn = (history: readonly unknown[]): Said[] =>
  history.map((message) => {
    const m = (message && typeof message === 'object' ? message : {}) as Record<string, unknown>;
    const by = m.role === 'user' || m.role === 'assistant' ? m.role : undefined;
    return {
      by,
      text: clipped(by === 'assistant' ? plainOf(textOf(m.content)) : textOf(m.content)),
      marked: m.connectorData === true,
      used: usedRepoTools(m),
      reports: by === 'assistant' && says(REPO_ANSWER_RE, m.content)
    };
  });

// ── The answer to a question ──

/** A repository, in the languages the assistant may ask in. */
const REPO_ASKED = "(?:repos?\\b|repositor(?:y|ies|ios?)\\b|repositórios?\\b|dépôts?\\b|repozytori|репозитори|リポジトリ|仓库|倉庫|저장소)";
/** "Anything else?" at the end of a report asks for nothing in particular. */
const CLOSING_OFFER_RE = /\b(?:(?:any|some)thing (?:else|more)|what else|(?:any|other|more|further) questions)\b[^?\n]{0,80}\?/gi;
/** What may stand between "tell me" and the repository: "the name and owner of your". */
const WHICH_WORDS = '(?:(?:which|what|the|your|this|that|its|an?|one|of|at|to|for|and|or|know|first|full|exact|right|correct|names?|owner|links?|url|address|git|github)\\s+){0,10}';
/**
 * An answer that asks which repository is meant. Without a question mark it has to ask the person for it: "tell me which
 * repository", "I need its name".
 */
const ASKS_WHICH_RES: RegExp[] = [
  // "Shall I merge it in the repository?" is answered with yes or no, "what should I call the repository?" is not.
  new RegExp(`(?<!(?<!\\b(?:what|which|where|how)\\s)\\b(?:shall i|should i|(?:want|like) me to)\\b[^.?!\\n]{0,160})${REPO_ASKED}[^.?!\\n？]{0,160}[?？]`, 'i'),
  new RegExp(
    "(?:\\b(?:tell me|let me know|give me|send me|point me|i(?:'ll|'d| will| would)?(?: (?:just|only|still|first|also))* need)|(?:^|[.,;:!?\\n]|\\b(?:please|just|or|can you|could you))\\s*(?:share|send|provide|paste|specify|choose|pick|reply with))\\s+" +
      `${WHICH_WORDS}${REPO_ASKED}(?!\\s+(?:(?:links?|url|address)\\s+)?(?:with (?!me\\b)|to (?:be|have|your|them|an?)\\b))`,
    'i'
  ),
  new RegExp(`\\bwhich\\s+(?:(?:one|of|your|the|these|those|git|github)\\s+)*${REPO_ASKED}|(?<![\\w/.-])owner/(?:name|repo)\\b`, 'i')
];
const REPO_WORD_RE = new RegExp(`\\b${REPO_ASKED}`, 'i');
/** "Which one?" or "let me know which one", which needs a list or a word about repositories before it. */
const WHICH_ONE_RE =
  /\b(?:which|one of|any of|or|cu[áa]l(?:es)?|qual|quale|lequel|laquelle|welche[snrm]?|welke)\b[^.!\n]{0,120}[?？]|\b(?:tell me|let me know) which (?:one|of (?:them|these|those)|it is|you mean)\b/i;
/** An offer to put something into a repository, with a question after it. */
const OFFERS_REPO_RE = new RegExp(`\\b(?:i can|i could|i will|i'll|shall i|should i|want me to|let me|we can|we could)\\b[^?\\n]{0,160}\\b${REPO_ASKED}[^?\\n]{0,160}\\?`, 'i');
/** The offer asks which one, or for a name: "Want me to create a repository? What should it be called?" */
const NAMES_IT_RE = /\b(?:named?|call(?:ed| it)|which|specific|particular)\b/i;
/** An answer that asks for the name of something the person spoke of, or which of their projects it is. */
const ASKS_NAME_RE = /\b(?:which|what) (?:project|app|site|code ?base)\b[^.!\n]{0,60}\?|\bwhat(?:'s| is| do you call| would you call)\b[^.?!\n]{0,40}\b(?:called|names?|call it)\b[^.!\n]{0,20}\?/i;

/** The patterns above know "which do you prefer?" in English only. In another language an `owner/name` tells enough. */
const ENGLISH_RE = /\b(?:the|you|your|which|what|where|should|would|shall|this|that|it)\b/i;

/** What stands around a repository's name when a person only says which one it is. */
const AROUND_NAME_RE =
  /(?<![\w-])(?:it'?s|it is|that'?s|that is|that would be|it was|i mean|i think|i guess|i believe|the|my|our|this|one|repo|repository|project|app|is|called|named|name|in|use|try|take|pick|work|for|from|with|on|at|under|branch|main|master|develop|dev|please|pls|plz|thanks|thank you|thx|ok(?:ay)?|yes|yep|yeah|sure|hi|hey|just|only|and|en|es|est[áa]|dans|le|la|el|no|na|im)(?![\w-])/gi;
const NO_NAME = listOf('none nothing never mind idk dunno cancel stop skip neither any all which what why who how help fine done');
/** Which one of several, or that it should be a new one. */
const PICKS_RE =
  /^(?:(?:the|both|either|all)\s+)?(?:first|second|third|last|latest|newest|latter|former|other|bottom|top|\d+(?:st|nd|rd|th)?|both|all|either)(?:\s+(?:one|two|of them))?[\s.!]*$|\b(?:create|make|start|set ?up)\s+(?:(?:it|that)(?=\s*(?:$|[.,;!?]|(?:please|pls|plz|for|there|then|now|new|private|public|in|on|under|and|with)\b))|one\b|(?:a|the)\s+(?:new\s+)?(?:one|repo\w*)\b)|^(?:a\s+)?new(?:\s+one)?[\s.!]*$/i;
/** By its place in a list: "2", "2)", "no 2", "number two", "2 and 3". */
const NUMBER = '#?\\s*(?:\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\\b\\s*[.):]?';
const PICKS_NUMBER_RE = new RegExp(
  `^(?:(?:the|no|nr|num|number|option|repo(?:sitory)?)\\b[\\s.:]*){0,3}${NUMBER}(?:\\s*(?:,|&|and|or)\\s*${NUMBER}){0,9}(?:[\\s,]*\\b(?:please|pls|plz|thanks|thx|then|i think|i guess))?[\\s.!]*$`,
  'i'
);

/** The words before a name: "it's", "I think it was called", "oh right,". */
const BEFORE_NAME_RE =
  /^(?:(?:it'?s|it is|that'?s|that is|that would be|it was|it should be|i mean|i think|i guess|i believe|i'd say|probably|maybe|sorry|oh|right|ah|hm+|um+|well|so|ok(?:ay)?|yes|yep|yeah|sure|hi|hey|just|please|called|named|use|try|take|pick|go with|for|in|from|with)\b[\s,.!:-]*)+/i;
const AFTER_NAME_RE = /[\s,]+(?:i (?:think|guess|believe|mean)|please|pls|plz|thanks|thank you|thx|probably|maybe)[\s.!]*$/i;
/** Words of a sentence rather than of a name. "The one we worked on last week" may have them. */
const OF_A_SENTENCE = listOf(
  `i im ive id you youre he she they we me him us is isnt are arent was were am be been has hasnt have havent had does doesnt do dont did didnt can cant
  could will wont would should must may not no never here there tonight today tomorrow whats what who when where why how which whether if because but
  lets something anything went goes got came made said says feel feels looks seems keeps needs wants works broke fixed`
);
const ONE_THAT_RE = /^(?:the|that|this)\s+(?:(?:one|repo|repository|project|app|site)\s+)(?:that|which|with|for|from|about|where|i|we|you|on|of|in)\b/i;
/** "Book a table", "call me": something to do, where "book tracker" is a name. */
const TO_DO_RE = /^[a-z]+\s+(?:me|us|him|her|them|it|this|that|these|those|an?|the|my|your|our|some|all|\d+)\b|^(?:add|remove|delete|move|change|fix|update|convert|recommend|suggest|give|tell|find|make|buy|send|write|cancel|put|check)\s+\S+\s+\S/i;

/** Everyday things people ask to be done, and some that can also be done to code. With no word about the work they are no answer to a question about it. */
const ERRANDS = 'book|order|call|help me|remind|play|buy|convert|schedule|sing|e-?mail|text|tell|recommend|suggest|plan|cook|cancel|speak|translate';
const EVERYDAY_ERRAND_RE = new RegExp(`${POLITE}(?:${ERRANDS})\\b`, 'i');
const ERRAND_RE = new RegExp(`${POLITE}(?:${ERRANDS}|write|give|find|read|add|move|remove|draw|set|send|open|what|who|when|where|how)\\b`, 'i');
/** "Order pizza for two", or a sum. "Order tracker" and "text to speech" are names. */
const isErrand = (part: string): boolean =>
  TRANSLATE_RE.test(part) ||
  ARITHMETIC_ASK_RE.test(part) ||
  (PURE_ARITHMETIC_RE.test(part) && /[+*/×÷%^]/.test(part)) ||
  (EVERYDAY_ERRAND_RE.test(part) && /^\s*\S+\s+(?!(?:for|at|in|to|with|on|from|by)\b).*\b(?:for|at|in|to|with|on|from|by|today|tonight|tomorrow)\b/i.test(part));

/** Is this the name of a repository, as far as the words tell: "trip planner", "the X one", "my recipe site"? */
const soundsLikeName = (part: string): boolean => {
  const name = part.replace(BEFORE_NAME_RE, '').replace(AFTER_NAME_RE, '').trim();
  const words = wordsOf(name);
  if (!words.length || words.length > 12 || name.length > 80 || isSmallTalk(name) || isErrand(name)) return false;
  if (ONE_THAT_RE.test(name)) return true;
  return words.length <= 6 && !/^(?:an?|some|any|another)\s/i.test(name) && !NO_NAME.has(words[0]) && !words.some((word) => OF_A_SENTENCE.has(word)) && !TO_DO_RE.test(name);
};

/** The answer to "which repository?": a pick from the list, or a name, which may come with more: "the shop one. It says 2024 but …". */
const saysWhich = (said: string): boolean => {
  const start = said.slice(0, SHORT_CHARS);
  if (repoNamesIn(start).length) return !HOW_TO_RE.test(said);
  if (TRIVIAL_CHAT_RE.test(start)) return false;
  if (start.length <= 60 && PICKS_NUMBER_RE.test(start)) return true;
  if (PICKS_RE.test(start)) return true;
  for (const part of start.split(/(?<=[.,;:!?\n])\s+|\s+[-–—]\s+|\n/)) {
    if (!part.replace(BEFORE_NAME_RE, '').trim()) continue;
    // "Thanks, the shop one" goes on after the thanks. "No, it is only on my laptop" does not.
    if (isSmallTalk(part) && !/^(?:no|nope|nah)\b/i.test(part)) continue;
    return PICKS_RE.test(part.replace(/[,;:]$/, '')) || (!/[?]\s*$/.test(part) && soundsLikeName(part));
  }
  return false;
};

/** Is the message no more than an `owner/name`, or no more than the name of a repository they allowed? */
const onlyNames = (said: string, reading: Reading): 'pair' | 'known' | 'word' | null => {
  if (said.length > 100) return null;
  const others = (t: string): string[] => wordsOf(t.replace(AROUND_NAME_RE, ' '));
  const [pair] = repoNamesIn(said);
  if (pair) return others(said.replace(pair, ' ')).length ? null : 'pair';
  for (const repo of mayName(said, reading.known)) {
    const { spoken } = repo.shapes();
    if (spoken.test(said) && !others(said.replace(spoken, ' ')).length) return 'known';
  }
  return others(said).length === 1 && soundsLikeName(said) ? 'word' : null;
};

// ── More of the work that was just done ──

/** Words that say nothing about the subject of a message. */
const FUNCTION_WORDS = listOf(
  `a an the this that thats these those it its is are was were be been am im do does did done dont doesnt didnt has have had can cant could will wont would
  shall should may might must i ive id me my mine we our us you your youre he him his she her they them their and or but if then than so as at by for from
  in into of off on onto out over to up down with without about after before again all also any both each few more most less much many no not only other
  same some such too very just still yet now here there when where which who whom whose why how what whats please pls plz ok okay hey hi hello yes yeah
  maybe instead already else even really actually exactly one ones two once twice way kind bit little lot thing things something anything everything nothing
  first last next both whole thanks thank great nice good cool perfect looks look sure`
);
/** Words of going on, of results and of looks, that fit whatever was worked on. */
const WORK_WORDS = listOf(
  `happen happened stop stopped finish finished go going went goes keep work works worked working run runs ran running fail fails failed failing pass passes
  passed passing break broke broken breaks fix fixes fixed change changes changed update updated add adds added remove removed undo revert rename renamed merge
  merged push pushed try tried check checked see show shows shown use uses used make makes made put move moved set turn turns get got ready left missing step
  steps part rest result results output wrong right correct slow slower fast faster big bigger small smaller large larger wide wider tall taller high higher
  low lower dark darker lighter bright brighter bold round rounder short shorter long longer loud louder soft softer thick thin blue red green yellow orange
  purple pink black white grey gray color colors colour colours size text title label mobile phone phones desktop tablet users user visitors customers load
  loads loading loaded open opens close closes save saves saved live online explain describe empty blank visible hidden center centre top bottom side space
  spacing version default working description screenshot screenshots far end start`
);
const CODE_WORDS_RE = /^(?:codes?|bugs?|tests?|builds?|functions?|scripts?|css|html|sql|api|endpoints?|database|migrations?|login|signup|header|footer|navbar|sidebar|buttons?|components?|ui|frontend|backend|server|pages?|routes?|crash(?:es|ed|ing)?|errors?|exceptions?|variables?|app|site|website|widgets?|issues?|toggle|form|modal|screen|menu|layout|render(?:s|ing)?|branch|commit|repo|repository|pr|diff|deploy(?:ed|ment)?|readme|file|files)$/;

/** Parts of a page that are named after it was worked on: "hide the empty rows". */
const ON_SCREEN_RE = /\b(?:legend|charts?|columns?|rows?|labels?|dropdowns?|icons?|popups?|tooltips?|placeholders?|checkbox(?:es)?|decimals?|pagination|spinner|loading|sortable|searchable|clickable|responsive|csv|pdf)\b/i;

const SOFT_CODE_WORDS_RE = new RegExp(SOFT_CODE_RE.source, 'gi');

/** "Recipe" and "recipes", "story" and "stories" are one word. */
const singular = (word: string): string => (word.length > 3 ? word.replace(/(?<!s)s$/, '').replace(/e$/, '').replace(/y$/, 'i') : word);
const WORK_REPORT_WORDS = listOf('dreamstream draft github pull request repo repository branch commit main tests press button create created stopped finishing');
/** The words of the last work in these messages. `names`: only as part of a repository's name. */
interface WorkWords {
  said: Set<string>;
  names: Set<string>;
}
const NO_WORK: WorkWords = { said: new Set(), names: new Set() };
const wordsOfWork = (messages: readonly Said[]): WorkWords => {
  const said = new Set<string>();
  const names = new Set<string>();
  for (const { text } of messages) {
    const tokens = wordsOf(text.replace(/https?:\/\/\S+/g, ' '));
    tokens.forEach((token, i) => {
      const named = /[-_/]/.test(token) || /^(?:repo|repository|app|project)$/.test(tokens[i + 1] || '');
      for (const part of token.split(/[-_/.]+/)) {
        if (part.length < 4 || FUNCTION_WORDS.has(part) || WORK_WORDS.has(part) || WORK_REPORT_WORDS.has(part)) continue;
        (named ? names : said).add(singular(part));
      }
    });
  }
  return { said, names };
};
const TOPIC_WORDS_RE = new RegExp(OTHER_TOPIC_RE.source, 'gi');
/** Is there a topic other than the work? In a recipe app "the recipe page" is none. */
const hasOtherTopic = (t: string, { said, names }: WorkWords): boolean =>
  (t.match(TOPIC_WORDS_RE) || []).some((topic) => !wordsOf(topic).every((word) => said.has(singular(word)) || names.has(singular(word))));
const POINTING = listOf('the those these that this its our all each every more both other');

/** "It" that stands for nothing: "is it going to snow", "is it safe to …", "what time is it". */
const EMPTY_IT_RE =
  /\b(?:time|day|date|year|month|late|early) is it\b|\b(?:is it|it is|it'?s|its|will it be|was it) (?:true|ok(?:ay)?|safe|normal|legal|illegal|possible|bad|good|healthy|worth|hard|easy|difficult|too|better|cheaper|rude|cold|hot|warm|sunny|rainy|weird|necessary|common|going to|gonna|a|an|my|the)\b|\bit\s+(?:is |was |will |going to |gonna |be |to )*(?:rain|snow|hail|storm)\w*|\bwhat (?:else )?can you do\b|\bit (?:takes?|costs?|means?|feels?|hurts?|like|be like)\b/i;
/** A word for what was just made: "make it blue", "undo that". "This week" and "that book" name something else. */
const POINTS_BACK_RE = /\b(?:it|them|(?:this|that|these|those)(?=\s*(?:$|[.,;!?]|(?:does|did|didn'?t|broke|still|too|now|again|instead|please|for|in|on|to|with|and|or|off|up|down|out|back|first|work|look)\b))|(?:do|did|try) the same)\b/i;
/** Something named before the word: "the tap is dripping, how do I fix it". */
const NAMED_BEFORE_RE = /\b(?:the|my|an?|our|his|her|their|\d+|(?:this|that)(?! (?:and|then|so)\b))\s+[\w-]+|[,;.!?]/i;
/** A few words that only make sense after others: "and in spanish", "what about mobile?", "a bit larger". */
const FRAGMENT_RE = /^(?:and|also|or|but|what about|how about|a (?:bit|little)|more|less|only|except|without)\b(?!.*\b(?:i|i'?m|my|me|mum|dad)\b)/i;
/** "There's still a bug", "TypeError: x is not a function". "Trial and error" tells of nothing that went wrong. */
const WENT_WRONG_RE = /\b(?:bugs?|errors?|exceptions?|crash(?:es|ed|ing)?)\b/i;
const TOLD_RE = /\b(?:there|it|i|we|the|this|that|still|another|now)\b|[:\d]/i;
const ERROR_NAME_RE = /\w(?:Error|Exception)\b/;
const STILL_WRONG_RE = /\b(?:still (?:broken|failing|wrong)|(?:not|doesn'?t|didn'?t|won'?t) work(?:ing)?)\b/i;
/** What became of the work, or how it stands: "what happened?", "are you done?". */
const RECAP_RE = /\b(?:what (?:happened|changed|went wrong|is wrong|broke)|(?:did|have) you|(?:are|were) you (?:done|finished|ready|still|sure|stuck)|did (?:it|that)|you (?:stop|change|do|add|fix|finish)(?:ped|ed|d)?)\b|^so\s*\?/i;

/** Words of the code just worked on. "Test", "build", "issue" and the like need to be the ones at hand: "the tests", "add a test". */
const AT_HAND_RE =
  /\b(?:(?:add|write|fix|update|run|re-?run|more|unit|failing|last|latest)\s+(?:(?:a|an|the|some|more|unit|all|new|last|latest|failing)\s+){0,2}|(?:the|this|that|these|those|its|your)\s+(?:(?:some|more|unit|all|new|last|latest|failing)\s+){0,2})(?:commits?|branch(?!\s+(?:office|manager))|builds?(?! (?:quality|up|order))|tests?|issues?(?! (?:between|with|in))|codes?|pull request|pr(?=\s*(?:$|[.,;:!?#\d]|(?:and|to|for (?:it|that|this))\b))|diff|changes?|fix|function|files?)\b(?!\s+(?:of|results?|scores?|drive|kit|with (?:my|the|a)|on (?:my|the)|in (?:my|the)|for my|at|from|is|was|were|are)\b)|^(?:[\w']+[\s,.!]+){0,3}(?:merge|squash|rebase|revert|deploy|ship)(?:\s+(?:it|this|that|now|please|pls|then))*[\s.!]*$|\bcover\b[^.?!\n]{0,60}\btests?\b|\b(?:open|create|file|close)\s+(?:an?|the|another)\s+(?:new\s+)?(?:issue(?! (?:between|with|in))|pull request)\b/i;
/** Words of git and of code that also have an everyday sense. */
const EVERYDAY_WORDS_RE = /\b(?:github|repos?|repositor(?:y|ies)|commit(?:s|ted)?|branch(?:es)?|builds?|tests?|issue|code|ci|pull requests?)\b/gi;
const GIT_WORDS_RE = new RegExp(`\\b(?:github|pull requests?|commits|(?:an?|the|last|git|every|good) commit|commit messages?|${REPO})\\b`, 'i');

/** Something new, without a word on what is there: "write a script that renames photos". */
const FROM_NOTHING_RE = new RegExp(
  `${POLITE}(?:write|make|create|build|generate|give|show|draft|design|implement)\\s+(?:me\\s+)?(?:an?|some)\\s+(?!(?:[\\w-]+\\s+){0,2}(?:tests?|branch|pull request|pr|commit|issue|readme|release)\\b)(?!.*\\b(?:the|this|it|its|our)\\b)`,
  'i'
);
/** A thing in the house rather than in a program. */
const DEVICE_RE = /\b(?:(?:external|hard|usb|flash|thumb)\s+(?:drives?|disks?|sticks?)|printers?|wi-?fi|tvs?|televisions?|washing machine|dishwasher|fridge|oven|boiler|jacket|coat|shirt|(?:front|back|garage|car) doors?)\b/i;

const isQuestion = (t: string): boolean =>
  HOW_TO_RE.test(t) ||
  /[?？]\s*$/.test(t) ||
  /^\s*(?:(?:and|but|so|hey|hi)[\s,]+)*(?:how|whats|whos|wheres|when|will|would|did|does|do|is|are|am|was|were|has|have|had|any)\b|,\s*(?:(?:and|but|so)\s+)?(?:(?:can|should|could|may|do) i|(?:what|where|when|how|why|who) (?:do|does|did|can|should|is|are))\b/i.test(t);

/**
 * Is the message about the work before it? 'work' for a change to it or its tests, commits and files; 'maybe' for words
 * that point to it; null for everyday talk, whatever article it has: "what is the function of the liver".
 * `direct`: the work is what the last answer was about, so "it" and "a bit larger" speak of it.
 */
const aboutWork = (t: string, work: WorkWords, direct: boolean): 'work' | 'maybe' | null => {
  const plain = t.replace(OTHER_SENSE_RE, ' ');
  const code = plain.replace(EVERYDAY_WORDS_RE, ' ');
  const hard = HARD_CODE_RE.test(code) || FILE_RE.test(t) || GIT_WORDS_RE.test(plain);
  if (DEVICE_RE.test(t) && !hard) return null;
  const question = isQuestion(t);
  const changes = CHANGE_RE.test(t);
  // Another subject, a text to write, something new, or code in general rather than "the" code.
  const aside = hasOtherTopic(t, work) || PROSE_RE.test(t) || FROM_NOTHING_RE.test(t);
  const general = HOW_TO_RE.test(t) && !/\b(?:the|this|that|it|our|you|we|them|they)\b/i.test(t);
  const pointing = /\b(?:the|this|that|it|its|our)\b/i.test(t);
  const words = wordsOf(t);
  const unknown = words.filter((word) => !FUNCTION_WORDS.has(word) && !WORK_WORDS.has(word) && !CODE_WORDS_RE.test(word) && !/^\d+$/.test(word));
  // "Are the tests for adhd reliable" has the words of a build and is hardly about one.
  const atHand = AT_HAND_RE.test(plain);
  if (!aside && !general && (FILE_RE.test(t) || (atHand && (changes || unknown.length < 2)) || (HARD_CODE_RE.test(code) && (changes || pointing)))) return 'work';
  if (hard || (atHand && !aside)) return 'maybe';
  if (aside) return null;

  const shares = (word: string, i: number): boolean =>
    (work.said.has(singular(word)) || (!question && work.names.has(singular(word)))) && [words[i - 1], words[i - 2]].some((before) => POINTING.has(before));
  const soft = new Set((code.match(SOFT_CODE_WORDS_RE) || []).map((word) => word.toLowerCase()));
  const shared = words.some(shares);
  const left = unknown.filter((word) => !shares(word, words.indexOf(word)));
  if (!question && soft.size && (changes || (soft.size > 1 && /\bthe\b.*\b(?:still|again|now)\b/i.test(t)))) return left.length > 1 ? 'maybe' : 'work';
  if ((soft.size > 1 && /\b(?:the|our)\b/i.test(t)) || shared) return 'maybe';
  if (!left.length && soft.size && pointing) return 'maybe';
  if (!direct || EMPTY_IT_RE.test(t)) return null;
  // "There is an error in my form", but not "my car crashed".
  const wrong = ERROR_NAME_RE.test(t) || (WENT_WRONG_RE.test(t) && TOLD_RE.test(t));
  if (!question && wrong && (soft.size > 1 || !/\b(?:my|his|her|their)\b/i.test(t))) return 'maybe';
  if (left.length ? left.length < 2 && RECAP_RE.test(t) && words.some((word) => CODE_WORDS_RE.test(word)) : pointing || RECAP_RE.test(t) || STILL_WRONG_RE.test(t)) return 'maybe';
  if (!question && left.length < 3 && ON_SCREEN_RE.test(t)) return 'maybe';
  if (/\b(?:in|into|to|on|with|for|of) my\b/i.test(t)) return null;
  const from = t.replace(/^(?:(?:ok(?:ay)?|nice|great|cool|perfect|good|thanks|thank you|no|yes|hm+|wait|and|but|now|then|so|also|please|pls)\b[\s,.!]*)+/i, '');
  const at = from.search(POINTS_BACK_RE);
  if (at >= 0 && left.length <= 4 && !NAMED_BEFORE_RE.test(from.slice(0, at))) return 'maybe';
  return FRAGMENT_RE.test(t) && words.length <= 6 ? 'maybe' : null;
};

/** After work that was cut off: a word that goes on with it anywhere in the message, or one for a part of it. */
const ABOUT_CUT_WORK_RE = /\b(?:continue|keep going|(?:go|carry) on(?=\s*(?:$|[.,!?]|from\b|with\b|please\b|now\b|where\b))|(?<!\b(?:my|an?|the|your) )resume(?! (?:for|tips)\b)|pick (?:it )?up|start over|finish (?:the|it|that)|(?:the|that|this|last) (?:run|build|branch|commit|deploy|pr|pull request|tests?|checks?)(?! (?:of|for|in|at|on|is|was|results?|scores?|drive)\b))\b/i;
/** "That one", "exactly", and "that's it" to a question whether it is. */
const CONFIRMS_RE =
  /^(?:(?:yes|yep|yeah|yup|ok(?:ay)?|oh|exactly|correct)[\s,.!]+)*(?:correct|exactly|indeed|(?:that|this) one|(?:that|this)(?:'?s| is)? (?:it|right|correct|the (?:right )?one))(?:[\s,.!]+(?:please|pls|thanks|thank you))*[\s.!]*$/i;
/** A request about another connected account. */
const OTHER_ACCOUNT_RE = /\b(?:e-?mails?|mails?|inbox|calendar|meetings?|drive|sheets?)\b/i;
const IS_THAT_RE = /\b(?:is (?:that|this|it)|(?:do|did) you mean)\b[^?\n]{0,160}\?/i;
/** "No, the shop one". */
const NOT_THAT_RE = /^(?:no|nope|nah)\b[\s,.]*(?:it'?s |i mean(?:t)? )?the\s+(?:[\w-]+\s+){1,3}(?:one|repo|repository|project|app|site)\b/i;
/** "Yes, but skip the third step", "only do 1 and 2". */
const YES_BUT_RE = /^(?:(?:ok(?:ay)?|hm+|oh|great|perfect|cool|nice|and)[\s,.!]+)*(?:yes|yep|yeah|yup|sure|please do|go ahead|go for it|do (?:it|that)|only|just|skip|start with|s[ií]|oui|sim|ja)(?![\w-])/i;

/**
 * What a message that says little by itself means after the ones before it, with an account linked: the answer to
 * "which repository?", and going on with a plan or with work that was cut off. Null: it ends there, or is thanks.
 * Undefined: nothing of the kind.
 */
const inContext = (text: string, before: readonly Said[], reading: Reading): 'work' | 'maybe' | null | undefined => {
  const said = spelled(text);
  const recent = before.slice(-HISTORY_LOOKBACK);
  const last = recent[recent.length - 1];
  if (last?.by !== 'assistant') return undefined;
  const answer = last.text;
  const asking = answer.replace(CLOSING_OFFER_RE, ' ');
  const asks = /[?？]/.test(asking);
  const short = said.length <= 100;
  const asked = recent.filter((m) => m.by === 'user').map((m) => m.text);
  const intents = asked.map((t) => intentIn(t, reading));
  // The last thing they asked for: "octo/shop" and "yes" only answered something.
  const latest = intents[asked.map((t) => !onlyNames(t, reading) && !goesOnWith(spelled(t), true)).lastIndexOf(true)] || null;
  const ofCode = asked.some(hasCode);
  const goesOn = goesOnWith(said, asks);

  // The repositories the answer names, an allowed one also without its owner.
  const allowed = mayName(answer, reading.known).filter((repo) => repo.shapes().full.test(answer) || repo.shapes().exact?.test(answer));
  const named = new Set([...repoNamesIn(answer), ...allowed.map(({ repo }) => repo)].map((repo) => repo.toLowerCase()));
  const ofRepo = REPO_WORD_RE.test(answer);
  // Mail and calendars are connected content too, and may speak of a repository.
  const marked = last.marked && !OTHER_ACCOUNT_RE.test(asked[asked.length - 1] || '');
  // "Action/Adventure" is written like a repository too: something else has to say that this is about code.
  const ofTheirs = ofCode || last.marked || latest !== null;
  // A question about a repository, where they may have spoken of their code.
  const offers = asks && ((named.size > 0 && ofTheirs) || (ofRepo && marked) || OFFERS_REPO_RE.test(asking));
  const isThat = offers && IS_THAT_RE.test(asking);
  if (offers && CONFIRMS_RE.test(said) && (isThat || !NEVER_MIND_RE.test(said))) return 'work';
  if (said.length <= SHORT_CHARS && (NEVER_MIND_RE.test(said) || (isSmallTalk(said) && !goesOn))) return null;

  const which =
    ASKS_WHICH_RES.some((re) => re.test(asking)) ||
    (OFFERS_REPO_RE.test(asking) && NAMES_IT_RE.test(asking)) ||
    (((named.size > 1 && (allowed.length > 0 || ofTheirs)) || ofRepo) && WHICH_ONE_RE.test(asking));
  if (which && saysWhich(said)) return 'work';
  const name = onlyNames(said, reading);
  if (isThat && (name === 'pair' || name === 'known' || NOT_THAT_RE.test(said))) return 'work';
  if (name === 'pair' && (intents.some(Boolean) || ofCode || (asks && !ENGLISH_RE.test(answer)))) return 'work';
  // "Shop" and "recipes" are also words of a page or a quiz.
  if (name === 'known' && (intents.some(Boolean) || asked.some(hasHardCode) || (ofCode && ASKS_NAME_RE.test(answer)))) return 'work';
  if (name && intents.some(Boolean) && ASKS_NAME_RE.test(asking)) return 'work';

  const work = wordsOfWork(recent);
  const other = hasOtherTopic(said, work) || PROSE_RE.test(said);
  const cut = CUT_OFF_RE.test(answer);
  // "Sorry, dinner was ready. Please continue": what goes on with cut-off work is work, whatever else is in it.
  const carriesOn = (part: string): boolean => (RESUME_RE.test(part.replace(LETS_RE, '')) && (!other || STILL_GOING_RE.test(part))) || (/\bfinish the\b/i.test(part) && hasCode(part));
  if (cut && said.length <= SHORT_CHARS && said.split(/[.,;:!?\n]+|\b(?:and|but|so)\b/i).some(carriesOn)) return 'work';
  // "Yes" to a question: work when the question is about a repository, perhaps when it is about what may be their code.
  if (asks && !other && (which || offers) && (goesOn || (said.length <= 200 && YES_BUT_RE.test(said)))) return 'work';
  if (asks && !other && latest && goesOn) return 'maybe';

  const t = askIn(text);
  const about = aboutWork(t, work, true);
  if (cut && said.length <= SHORT_CHARS && !other) {
    if (goesOn || (ABOUT_CUT_WORK_RE.test(said) && !FROM_NOTHING_RE.test(said))) return 'work';
    if (isQuestion(t)) return about;
    if (about && hasCode(said)) return 'work';
    if (about || EVERYDAY_ERRAND_RE.test(t)) return about;
    if (short && !isTrivialChat(said) && !FROM_NOTHING_RE.test(said) && !DEVICE_RE.test(said)) return 'maybe';
  }
  // The detail that was asked for ("which colour?"), unless it asks for something else itself.
  if ((which || (asks && latest)) && short && !isTrivialChat(said) && (about || !(isQuestion(t) || ERRAND_RE.test(said) || PROSE_RE.test(said)))) return 'maybe';
  if (which && short && /\?\s*$/.test(said) && !other && !HOW_TO_RE.test(said)) return 'maybe';
  if (other || isTrivialChat(said) || said.length > SHORT_CHARS) return undefined;
  if (ON_GITHUB_RE.test(said)) return 'work';
  if (SEND_IT_RE.test(said) && (/```/.test(answer) || hasHardCode(answer) || asked.some((a) => hasCode(a) || PROGRAM_RE.test(a)))) return 'work';
  return undefined;
};

/** Which of these messages are about work in a repository. */
const workIn = (messages: readonly Said[], linked: boolean, reading: Reading): boolean[] =>
  messages.map(({ by, text, marked, used, reports }, i) => {
    if (used) return true;
    if (by === 'user') {
      const intent = intentIn(text, reading);
      return intent === 'work' || (linked && (intent === 'mention' || inContext(text, messages.slice(0, i), reading) === 'work'));
    }
    const before = messages[i - 1];
    return linked && (reports || (marked && before?.by === 'user' && intentIn(before.text, reading) !== null));
  });

/**
 * Do the last few messages before this one show work in a repository? The page sends its history as plain text, so
 * this reads what a person asked, what an answer reported, and the words a GitHub card sends once its button was
 * pressed; tool names and cards count too where a caller sends them.
 */
export const recentRepoWork = (history: readonly unknown[], linked: boolean, known: readonly string[] = []): boolean =>
  workIn(saidIn(history.slice(-2 * HISTORY_LOOKBACK)), linked, newReading(known)).slice(-HISTORY_LOOKBACK).some(Boolean);

/**
 * Does any message carry content of a repository of theirs: a GitHub tool ran for it, or an answer reports such work?
 * `linked`: an account is linked, or the conversation is marked as holding connected content (ai/privacy).
 */
export const holdsRepoContent = (history: readonly unknown[], linked: boolean): boolean =>
  history.some((message) => {
    const m = message && typeof message === 'object' ? (message as Record<string, unknown>) : null;
    if (!m) return false;
    return usedRepoTools(m) || (m.role === 'assistant' && says(linked ? REPO_ANSWER_RE : CUT_OFF_RE, m.content));
  });

/**
 * Is this turn work in a repository ('work': all six GitHub tools in front and the longer turn), or could it be
 * ('maybe': an ordinary turn that has the tools too)? `history` is what came before the message. Null is an ordinary
 * turn, where a linked account still has repo_browse and the rest once it has answered (routes/chat.ts). Without a
 * linked account only a clear request counts, or a "yes" right after one: anything less would offer to connect GitHub
 * out of nowhere.
 */
export const repoTurn = (turn: { text: string; history?: readonly unknown[]; linked: boolean; known?: readonly string[] }): 'work' | 'maybe' | null => {
  const { history = [], linked } = turn;
  const text = clipped(turn.text);
  const reading = newReading(turn.known || []);
  const intent = intentIn(text, reading);
  if (intent === 'work' || (linked && intent === 'mention')) return 'work';
  const before = saidIn(history.slice(linked ? -2 * HISTORY_LOOKBACK : -2));
  const last = before[before.length - 1];
  const asked = last?.by === 'assistant' && /[?？]/.test(last.text.replace(CLOSING_OFFER_RE, ' '));
  const goesOn = goesOnWith(spelled(text), asked);
  if (!linked) return goesOn && GO_ON_RE.test(text) && workIn(before, false, reading).some(Boolean) ? 'work' : null;

  const context = inContext(text, before, reading);
  if (context === 'work' || context === null) return context;
  if (goesOn || !isTrivialChat(text)) {
    const recent = before.slice(-HISTORY_LOOKBACK);
    const at = workIn(before, true, reading).slice(-HISTORY_LOOKBACK).lastIndexOf(true);
    if (at >= 0) {
      const work = wordsOfWork(recent.slice(0, at + 1));
      if (goesOnWith(spelled(text), asked, work)) return 'work';
      const direct = at >= recent.length - 2;
      const about = aboutWork(askIn(text), work, direct);
      if (about) return about;
      // "API_BASE_URL": the detail it asked for.
      if (direct && asked && !/[?？]\s*$/.test(text) && !hasOtherTopic(text, work) && soundsLikeName(text)) return 'maybe';
    }
  }
  return intent === 'maybe' || context === 'maybe' ? 'maybe' : null;
};

export const isRepoWork = (turn: Parameters<typeof repoTurn>[0]): boolean => repoTurn(turn) === 'work';
