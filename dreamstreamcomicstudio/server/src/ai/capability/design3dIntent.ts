// 3D design intent. When a message asks for a physical thing in 3D, build_3d_design is put on the table even if
// the keyword router gave its slots away: "design a desk lamp" names no keyword of the tool. Kept specific, so it
// does not fire on everyday chat: either the words for it in a message that asks for something to be made or
// shown, or a making verb followed in the same sentence by a thing you could hold. Nouns that usually mean
// something else (table, case, frame, part, tool, model) are not listed.
//
// The words alone are not a request. "How does 3D printing work?", "is it better in 3D?" and "what does CAD stand
// for?" are questions about the subject, and a design turn leaves the fast lane, which takes more of a person's
// allowance than the question needs.
const DESIGN_3D_WORDS = /\b(?:3-?d|three[- ]dimensional|holograms?|holographic|exploded[- ]view|cad (?:model|drawing|design|file)s?)\b/i;
// Things called 3D that are not a design ("a 3D printer", "3D movies"): taken out first.
const NOT_A_3D_DESIGN = /\b3-?d[- ](?:print(?:er|ers|ing)|scann(?:er|ers|ing)|movies?|films?|tvs?|televisions?|glasses|cinemas?|games?|audio|sound|touch|secure|animations?|graphics)\b/gi;
// Asking for it: a making verb, a showing verb, the frame of a request, or the thing named as what is wanted
// ("3D model of a drone", "a gearbox in 3D").
const MAKING_VERB =
  /\b(?:mak(?:e|ing)|creat(?:e|ing)|build(?:ing)?|design(?:ing)?|draw|sketch(?:ing)?|render|visuali[sz](?:e|ing)|generat(?:e|ing)|produc(?:e|ing)|prototyp(?:e|ing)|construct(?:ing)?|mock(?:ing)?[- ]?up)\b|\bmodel (?:it|this|that|these|those|me)\b/i;
const ASKS_FOR_IT =
  /\b(?:show|display|turn|convert|put|open)\b(?! (?:me |us )?(?:how|why|what|when|where|whether|if)\b)|\b(?:i want|i need|we want|we need|i(?:'d| would) (?:like|love)|can you|could you|would you|will you|can i|could i|may i|let'?s|let me|give me|help me|please|pls|looks? like)\b|\b(?:models?|views?|designs?|render(?:ing)?s?|drawings?|mock[- ]?ups?|prototypes?|blueprints?|versions?|holograms?) (?:of|for)\b|\b(?:in|into|as) (?:a )?(?:3-?d|three dimensions|cad|hologram)\b/i;
// Asking about it instead: an explanation, a yes-or-no question, a comparison, something to learn or to buy.
const ASKS_ABOUT_IT =
  /^\s*(?:is|are|was|were|does|do|did|has|have|should|which|when|where)\b|\b(?:explain|describe|define|tell me (?:about|how|why|what)|what(?:'s| is| are| was| were| does| do)|how (?:does|do|did|is|are|was|were)|why|who|difference between|meaning of|history of|stands? for|learn(?:ing)?|teach|tutorials?|courses?|recommend|best|should i|buy(?:ing)?)\b/i;
// A question that is still a request: "how do I make a 3D model of my house?", "can you explain it, then build one?".
const ASKS_HOW_TO_MAKE =
  /\b(?:how (?:do|can|could|would|should) (?:i|we|you)|help me|can you|could you|would you|please)\b[^.?!\n]{0,40}?\b(?:make|create|build|design|draw|sketch|render|visuali[sz]e|generate|prototype|model)\b/i;
const asksFor3D = (text: string): boolean => (ASKS_ABOUT_IT.test(text) ? ASKS_HOW_TO_MAKE.test(text) : MAKING_VERB.test(text) || ASKS_FOR_IT.test(text));
// "CAD" alone counts too, except where it is the Canadian dollar ("100 usd to cad", "the price in CAD").
const CAD_WORD = /\bcad\b/i;
const CAD_AS_MONEY = /[$€£¥]|\d\s?cad\b|\b(?:usd|eur|gbp|aud|inr|jpy|dollars?|currenc(?:y|ies)|exchange|pric(?:e|es|ed|ing)|costs?|worth|salary|tax(?:es)?)\b/i;
// Where a listed thing is software or money ("machine learning", "search engine", "housing market"): taken out first.
const NOT_A_THING =
  /\b(?:machine[- ]learning|(?:virtual|state) machines?|(?:search|recommendation|game|rendering|rules|query) engines?|device (?:drivers?|management)|housing (?:market|prices?|costs?|data)|(?:tax|income|tournament) brackets?|keyboard shortcuts?|(?:help|service) desk|car (?:loans?|insurance|payments?|rentals?))\b/gi;
// What is being made lives on a screen or a page, whatever it is about ("an app for my drone", "a story about a robot").
const SCREEN_WORK =
  '\\b(?:apps?|applications?|web ?(?:sites?|pages?)|landing pages?|dashboards?|logos?|apis?|databases?|games?|simulat(?:or|ion)s?|stor(?:y|ies)|comics?|essays?|poems?|scripts?|programs?|software|spreadsheets?|presentations?)\\b';
const MAKES_A_THING = new RegExp(
  '\\b(?:design(?:ing)?|build(?:ing)?(?! quality)|model(?:l?ing)?(?! (?:of|year|number|name)\\b)|prototyp(?:e|ing)|mock(?:ing)?[- ]?up|sketch(?:ing)?|visuali[sz](?:e|ing))\\b' +
    `(?:(?!${SCREEN_WORK})[^.?!\\n]){0,60}?` +
    '\\b(?:drones?|quadcopters?|robots?|enclosures?|housings?|brackets?|chassis|gadgets?|devices?|machines?|mechanisms?|furniture|chairs?|desks?|shel(?:f|ves)|lamps?|vehicles?|cars?|bikes?|rockets?|engines?|gearbox(?:es)?|keyboards?|speakers?|headsets?|bottles?|mugs?)\\b' +
    `(?![^.?!\\n]{0,30}${SCREEN_WORK})`,
  'i'
);

export const is3DDesignIntent = (text: string): boolean => {
  if (!text) return false;
  const said = text.replace(NOT_A_3D_DESIGN, ' ');
  const names3D = DESIGN_3D_WORDS.test(said) || (CAD_WORD.test(said) && !CAD_AS_MONEY.test(said));
  if (names3D && asksFor3D(said)) return true;
  return MAKES_A_THING.test(text.replace(NOT_A_THING, ' '));
};
