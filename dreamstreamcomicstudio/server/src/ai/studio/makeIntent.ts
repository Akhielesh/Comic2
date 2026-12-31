// "Build me a website", "turn this into slides": does the message ask for one of these to be made? Shared by the
// page builder and the slide maker, which differ only in the words for the thing.

import { fixTypos } from './typos.js';

/** Up to six words between the verb and the noun, none of which hands the verb to another object or starts a new clause. */
const BETWEEN =
  "(?:\\s+(?!(?:for|about|of|on|to|from|with|without|in|into|and|or|that|which|by|how|using|when|if|while|because|but|so|than|comparing|explaining|describing|reviewing)\\b)[\\p{L}\\p{N}'’&,-]+(?:\\.[\\p{L}\\p{N}]+)*){0,6}?";
const MAKES =
  'build|make|create|design|generate|(?:vibe ?)?code|program|write|develop|craft|prototype|mock ?up|put together|throw together|set ?up|spin up|whip (?:me )?up|redesign|recreate|remake|rebuild|clone|prepare|draft';
/** "I need a …", "can I get a …", "my shop needs a …": with an article, or with the thing itself behind it. */
const WANTS = "(?:need|want|get me|surprise (?:me|us) with|gimme|give (?:me|us)|(?:would|(?:i|we)['’]?d) (?:like|love)(?: to have)?|(?:can|could|may) (?:i|we) (?:get|have)|my(?: [\\p{L}'’-]+){1,2} (?:needs|wants))(?: (?:me|us))?";

/** What a request goes on with after the thing. Any other word belongs to it and makes it another thing: "app password", "game recap". */
const GOES_ON =
  "for|about|with|without|that|that['’]s|thats|which|where|whose|who|to|like|in|inside|out of|on|of|from|by|using|via|and|or|but|so|then|also|plus|as|at|when|while|if|because|called|named|titled|themed|based|inspired|similar|please|pls|plz|thanks|thx|now|asap|today|tonight|quickly|quick|fast|soon|already|ever|here|again|instead|too|just|only|not|no|i|we|you|it|my|me|u|people|users|kids|bro|man|dude|mate";
const COMPOUND = 'hosting|testing|pricing|marketing|branding|streaming|listing|training|building|loading|advertising|funding|engineering|publishing|scraping|monitoring|planning|onboarding|landing|wording|naming|setting|opening|closing|meeting|styling|programming';
export const HERE_IT_ENDS = `(?=[^\\S\\n]*(?:$|\\n|[^\\p{L}\\p{N}\\s'’-]|['’-](?![\\p{L}\\p{N}]))|\\s+(?:(?:${GOES_ON})(?![\\p{L}\\p{N}'’])|(?!(?:${COMPOUND})\\b)\\p{L}{2,}ing\\b))`;

/** Asked, tried or refused, and not requested: read in the clause that leads up to the verb. */
const NOT_ASKED =
  /\b(?:how (?:do|does|did|to|can|could|would|should|much|long|many|hard|is|are)|what|why|which|when|where|who|if|should (?:i|we)|is it|is there|are there|can (?:i|anyone)|do i|do you|did|tell me about|explain|learn(?:ing)?|teach|tutorials?|steps|tips|ways?|tried|trying|can(?:no|['’]?)t|could(?:n['’]?t| not)|did(?:n['’]?t| not)|don['’]?t|do not|never|no longer|without|instead of|stop|translate|summari[sz]e|proofread|rephrase)\b/i;
/** "I make games", "companies that build apps": what somebody does. "Can you make" is asked. */
const SOMEBODY_DOES = /(?:\b(?:i|they|he|she|it|people|who|that|which|companies|developers)|(?<!\b(?:can|could|would|will|may|should|if|and|please|when)\s)\b(?:you|we))\s+(?:(?:also|usually|always|often|just)\s+)?$/i;
/** "I want to build a website": a plan. With a question behind it, the question is what they ask. */
const PLAN = /\b(?:want|wanna|need|like|plan(?:ning)?|going|gonna|hoping|thinking(?: about)?|have|about)(?: to| of)?\s+$/i;
const QUESTION = /(?:^|[.,;!\n]\s*)(?:(?:and|so|but)\s+)?(?:what|how|which|where|why|who|is|are|does|do (?:i|you)|should|any)\b[^?\n]*\?/i;

/** Where a new clause begins: "I can't code, make me a website", "don't ask, just build it". */
const CLAUSE = /[.!?\n,;:()]|\s[-–—]\s|\b(?:so|but|just|then)\b/g;

const TEXT_TASK = /^\W*(?:(?:please|pls|hey|hi|ok|can you|could you)\W+)*(?:translate|summari[sz]e|proof ?read|rewrite|rephrase|paraphrase|reply|respond|shorten|polish|correct|explain|tl;?dr|what does)\b[^:\n]{0,120}[:\n]/i;

const readInstruction = (text: string): string => {
  let own = (text || '').replace(/```[\s\S]*?(?:```|$)/g, ' ');
  own = TEXT_TASK.exec(own)?.[0] ?? own;
  const unquoted = own.replace(/["“][^"”\n]*["”]|(?<![\p{L}\p{N}])['‘][^'’\n]*['’](?![\p{L}\p{N}])/gu, '""');
  // "a to-do app": the "to" of the name would end the phrase before it reaches the app.
  return fixTypos(/\p{L}/u.test(unquoted) ? unquoted : own).replace(/\bto[- ]do(?=[\s-]+(?:lists?|apps?|web|sites?|pages?|trackers?|boards?)\b)/gi, 'todo');
};

let last = { text: '', own: '' };
/** The person's own instruction, slips put right: without code, quoted words or the text they want worked on. */
export const instructionIn = (text: string): string => {
  // One message is asked several questions in a row.
  if (last.text !== text) last = { text, own: readInstruction(text) };
  return last.own;
};

/** The pattern stands where something is requested, not where it is asked about, tried or refused. `doing`: it begins with the verb. */
export const requested = (text: string, p: RegExp, doing: boolean): boolean => {
  const clauses = [0, ...[...text.matchAll(CLAUSE)].map((m) => m.index + m[0].length)];
  return [...text.matchAll(p)].some(({ index }) => {
    const before = text.slice(clauses.filter((at) => at <= index).at(-1), index);
    if (NOT_ASKED.test(before) || (doing && SOMEBODY_DOES.test(before))) return false;
    return !(PLAN.test(before) && QUESTION.test(text.slice(index)));
  });
};

export interface MakeIntent {
  /** The message asks for one to be made (not how it is done, and not for something about one). */
  wants: (text: string) => boolean;
  /** It asks for one more, not for a change to the one there is. */
  another: (text: string) => boolean;
}

/** `noun` is a regex source; `notNoun`, one for the words that follow it when it belongs to something else. */
export const makeIntent = (noun: string, notNoun?: string): MakeIntent => {
  const thing = `(?:${noun})(?![\\p{L}\\p{N}])${notNoun ? `(?!\\s+(?:${notNoun})\\b)` : ''}${HERE_IT_ENDS}`;
  const pattern = (source: string): RegExp => new RegExp(source, 'giu');
  // "build me a small website"
  const makes = pattern(`(?<!\\b(?:the|an?|this|that|my|your|our)\\s)\\b(?:${MAKES})\\b${BETWEEN}\\s+${thing}`);
  const others = [
    // "I need a landing page"
    pattern(`(?<!\\p{L})${WANTS}(?:\\s+(?:an?|another|some|my own|our own)\\b${BETWEEN})?\\s+${thing}`),
    // "turn my CV into a website". Only turning goes "to" a thing: "make slides to pitch my app" is about slides.
    pattern(`\\b(?:turn|convert|transform)\\b[^.!?]{0,300}?\\s(?:into\\b|to(?=\\s+an?\\b))${BETWEEN}\\s+${thing}`),
    pattern(`\\b(?:make|rework|change|put)\\b[^.!?]{0,300}?\\sinto\\s+(?:an?|one)\\b${BETWEEN}\\s+${thing}`)
  ];
  // "A landing page for a coffee shop", as the whole request, and not "a game I played as a child".
  const named = `an?\\b${BETWEEN}\\s+${thing}(?!\\s+(?:that\\s+|which\\s+)?(?:i|we|he|she|they|my\\s+\\p{L}+)\\s+(?!can\\b|could\\b|want|need|would))`;
  const alone = [
    new RegExp(`^\\s*(?:(?:please|pls|ok|okay|hey|hi|now|maybe)\\b[\\s,]*)*${named}[^?]*$`, 'iu'),
    // "Make something fun: a galaxy I can explore"
    new RegExp(`\\b(?:${MAKES})\\s+(?:(?:me|us)\\s+)?something\\b[^.!?:\\n]{0,60}:\\s*${named}`, 'iu'),
    new RegExp(`^\\s*(?:how|what) about\\s+${named}[^?]*\\?\\s*$`, 'iu')
  ];
  const more = pattern(`\\b(?:(?:an?|another|new|second|separate|different|some)\\b${BETWEEN}|(?:${MAKES})(?:\\s+(?:me|us))?)\\s+${thing}`);

  return {
    wants: (text) => {
      const said = instructionIn(text);
      return requested(said, makes, true) || others.some((p) => requested(said, p, false)) || alone.some((p) => p.test(said));
    },
    another: (text) => instructionIn(text).search(more) >= 0
  };
};
