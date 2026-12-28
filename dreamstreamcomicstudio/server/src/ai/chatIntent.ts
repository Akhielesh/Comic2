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
