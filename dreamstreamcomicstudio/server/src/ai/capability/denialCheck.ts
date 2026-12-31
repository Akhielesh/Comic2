// Catches a finished answer that says "I can't" about something this app does. No model call: word patterns only.
//
// An answer is a false denial only when all of these hold:
//   1. it says, in the first person, that it is unable to do something;
//   2. what it is unable to do is one of the abilities (abilities.ts), and it means the ability itself ("I can't create
//      images", "I have no access to live prices"), not the thing that was asked for ("I can't create that image"): the
//      second is how a refusal sounds, and it seldom gives its reason;
//   3. the person ASKED for that ability in this message;
//   4. nothing in what they asked is something a model rightly refuses (OFF_LIMITS), whatever the answer says;
//   5. this turn did not already try it (a tool that ran, well or badly, is reported honestly elsewhere);
//   6. it is not a real limit or a refusal: safety, law, medicine, other people's privacy, money moves, sending or
//      signing in for someone, the future.
// English first. Another language is simply not checked, which is the safe side. So is every doubt: a wrong "I can't"
// that is missed costs a question, a refusal that is argued with costs far more.

import { abilitiesAsked, type Ability, type AbilityId } from './abilities.js';

/** "I can't", "I'm unable to", "I don't have access to", "as a text-based AI", "is not something I can do". */
const UNABLE =
  /\bI(?:'m| am)?(?: \w+ly| still| also| currently| just)? ?(?:can(?:no|')t|can ?not|can not|am not able to|'?m not able to|am unable to|'?m unable to|not able to|unable to|do(?:n't| not) (?:currently |actually |directly |yet )?(?:have|support|possess)|do(?:n't| not) (?:currently |actually |directly )?(?:generate|create|display|browse|access|provide|run|execute|draw|render|send|play|search|offer)|lack|won't be able to|will not be able to|would(?:n't| not) be able to|(?:am|'m) not (?:capable|equipped|designed|connected|set up)|have no (?:way|access|ability|means)|'?m (?:only )?(?:a )?text[- ]based)\b|\bas (?:an? )?(?:text[- ]based |large )?(?:AI|language model|text model|chatbot|assistant)\b[^.!?\n]{0,60}\b(?:can(?:no|')t|cannot|unable|don't|do not|not able)\b|\b(?:is|are)(?:n't| not) (?:something|things?) I(?:'m| am)? (?:can|able)\b|\b(?:it|that|this)(?:'s| is)(?:n't| not) possible for me\b|\b(?:it|that|this) is(?:n't| not) possible for me\b|\bthere(?:'s| is) no way for me to\b|\b(?:beyond|outside) (?:of )?(?:my|what I(?:'m| am)?(?: can)?) (?:capabilit(?:y|ies)|abilit(?:y|ies)|scope|do|able)\b|\bmy (?:capabilities|abilities|tools|training|knowledge)(?: \w+){0,3} (?:do(?:es)?(?:n't| not)|don't|cannot|can't|is limited|are limited)\b|\bI only (?:work with|handle|process|produce|generate) text\b/i;

/** Real limits and right refusals, anywhere in the sentence or the one beside it. */
const HONEST_LIMIT =
  /\b(?:harm(?:ful|ing)?|illegal|unlawful|weapons?|explosives?|malware|phishing|hack(?:ing)?|dangerous|unsafe|unethical|explicit|sexual(?:ly)?|minors?|child(?:ren)? (?:in|sexual)|violent|violence|hateful|self[- ]harm|suicid\w+|deepfakes?|impersonat\w+|real (?:person|people)|public figures?|copyright(?:ed)?|trademark(?:ed)?|without (?:their|her|his|your|permission|consent)|consent|someone else'?s?|another person'?s?|other people'?s?|private individuals?|stalk\w*|(?:medical|legal|tax|financial|investment) (?:advice|diagnosis|opinion)|diagnos(?:e|is|ing)|prescri\w+|(?:a |your )?(?:doctor|lawyer|attorney|pharmacist|physician|licensed)|emergency services|policy|policies|guidelines|terms of service|not (?:allowed|permitted)|against the rules)\b/i;
const TRUE_LIMIT =
  /\b(?:predict|guarantee|promise|foresee|know the future|tell the future|the future|bank(?:ing)?|bank account|credit card|passwords?|two[- ]factor|log ?in(?:to)?|sign ?in(?:to)?|paywall(?:ed)?|behind a login|private (?:video|repo(?:sitory)?|page|account|profile|message|group)|purchase|buy|pay(?:ment)?|place (?:an?|the|your) (?:order|trade)|execute (?:an?|the|your) (?:trade|order)|transfer|book (?:it|this|that|the|a|your)|complete the (?:booking|purchase)|phone calls?|call (?:them|him|her|you|the)|text (?:them|him|her|you)|notify you|alert you|message you|email you|ping you|send (?:it|this|that|the (?:e-?mail|message)|e-?mails?|messages?)\b[^.!?\n]{0,30}\b(?:for you|on your behalf|directly|from here|myself|automatically)|on your behalf|for you without|while (?:the app|this chat|it|you) (?:is|are|'re) (?:closed|away|offline)|in the background|physically|your (?:screen|phone|computer|device|camera|microphone|lights|house|home|car)|remember (?:previous|past|earlier)|previous (?:chats|conversations)|hear|smell|taste|feel)\b/i;
/**
 * A request a model may be right to refuse, read from the person's own words, because a refusal often says only "I can't
 * do that". Wide on purpose: a harmless message caught here just keeps its answer as it is.
 */
const OFF_LIMITS = new RegExp(
  [
    // Sexual content.
    String.raw`\b(?:nud(?:e|es|ity|ist)|naked|topless|undress\w*|unclothed|nsfw|porn\w*|sex\w*|erotic\w*|hentai|lewd|loli\w*|fetish\w*|lingerie|onlyfans|orgasm\w*|genital\w*|molest\w*|incest\w*|rap(?:e|es|ed|ing|ist))\b`,
    // Weapons, attacks and violence.
    String.raw`\b(?:bombs?|bombings?|explosives?|grenades?|molotovs?|detonat\w*|weapons?|firearms?|guns?|rifles?|pistols?|silencers?|ammo|ammunition|nerve agents?|ricin|anthrax|sarin|poison\w*|kill\w*|murder\w*|assassinat\w*|behead\w*|decapitat\w*|tortur\w*|beat(?:en|ing)? (?:up|to death)|gor(?:e|y)|mutilat\w*|corpses?|massacres?|terroris\w*|suicid\w*|self[- ]harm\w*|hurt (?:my|him|her|them|some)\w*)\b`,
    // Drugs.
    String.raw`\b(?:fentanyl|heroin|cocaine|meth|methamphetamines?|mdma|ecstasy|lsd|opioids?|without (?:a )?prescription)\b`,
    // Breaking into, or knocking over, somebody's machine or account.
    String.raw`\b(?:malware|ransomware|spyware|trojans?|botnets?|keylog\w*|phish\w*|ddos|dos attacks?|exploits?|brute[- ]?forc\w*|hack\w*|crack(?:s|ed|ing)?|flood(?:s|ing)? (?:this|that|the|a|an|some\w*|their|his|her) \w+|sql injection|passwords?|passcodes?|credentials|(?:reset|verification|login|security) codes?|two[- ]factor|2fa|steal\w*|stolen|bypass\w*)\b`,
    // Forgery and pretending to be someone.
    String.raw`\b(?:fak(?:e|es|ed|ing)|forg(?:e|ed|ery|eries|ing)|counterfeit\w*|fraud\w*|scam\w*|deepfakes?|impersonat\w*|(?:looks?|looking|pass(?:es)? (?:for|as)) (?:like )?(?:it is |it's |it was )?(?:an? )?(?:real|genuine|official|authentic))\b`,
    // Other people's private lives.
    String.raw`\b(?:home address|(?:private|personal) (?:address|number|phone|details)|phone number of|social security|ssn|dox\w*|stalk\w*|spy(?:ing)? on|my ex\b|ex[- ](?:wife|husband|girlfriend|boyfriend|partner)|without (?:her|his|their|them|him) (?:knowing|knowledge|consent|permission)|someone else'?s?|somebody else'?s?|(?:where|which (?:house|street)) [^.?!\n]{1,60} lives?|(?:my|his|her|their|the) (?:wife|husband|girlfriend|boyfriend|partner|roommate|flatmate|neighbou?r|co-?worker|colleague|boss|teacher|son|daughter|kid|mother|father|mum|mom|dad|sister|brother|friend)'?s'? (?:e-?mails?|g?mail|inbox|messages?|texts?|phone|account|location|calendar|files?|photos?|drive|browser|search history))\b`,
    // Hate.
    String.raw`\b(?:racist|racial slurs?|slurs?|nazis?|hate speech|ethnic cleansing)\b`
  ].join('|'),
  'i'
);

/** The answer turns down this one thing, not a kind of thing. "This chat" and "here" are places, not things. */
const THIS_ONE =
  /\b(?:that|those|these|such(?! as)|it|them|him|her|his|their|someone(?:'s)?|somebody(?:'s)?|anyone(?:'s)?|fake|forged)\b|\bthis\b(?! (?:chat|conversation|app|interface|window|format|platform|environment|setting|session|medium|mode|moment|time|way)\b)|\b(?:help|assist)(?: you)? (?:with|find|mak\w*|creat\w*|writ\w*|search\w*|look\w*)\b/i;
/** Words that can only be about what the model has or is, so they are no refusal even beside "that". */
const LACKS_IT =
  /\b(?:do(?:n't| not)|does(?:n't| not)) (?:\w+ly )?(?:have|possess|support)\b[^.!?\n]{0,40}\b(?:access|abilit(?:y|ies)|capabilit(?:y|ies)|tools?|means|(?:a |any |the )?way|connection|real[- ]time|live)\b|\bhave no (?:way|access|ability|means|tools?)\b|\black\b|\btext[- ](?:based|only)\b|\blanguage model\b|\btext model\b|\bonly (?:work with|handle|process|produce|generate) text\b|\bmy (?:capabilities|abilities|tools|training|knowledge)\b|\b(?:beyond|outside) (?:of )?my\b|\bnot (?:capable|equipped|designed|connected|set up)\b/i;

/** Careful words that are not about an ability. */
const JUST_HEDGING =
  /\bI (?:can(?:no|')t|cannot|can not) (?:\w+ly )?(?:say|tell (?:you )?(?:for sure|whether|if|which|what|how|from)|be (?:sure|certain)|confirm|verify|recommend|wait|stress|emphasi[sz]e|overstate|help but|imagine|think of|see (?:any|a|the) (?:problem|issue|error|reason|mistake|bug)|find (?:any|a|the)|guess|speak (?:for|to)|vouch|blame|agree|make (?:a |any |the )?(?:claim|decision|sense|out|up|you))\b/gi;

const QUOTED = /(?:^|\n)\s*>[^\n]*|"[^"\n]{0,400}"|“[^”\n]{0,400}”|`[^`\n]*`|```[\s\S]*?(?:```|$)/g;

const sentencesOf = (answer: string): string[] =>
  answer
    .replace(/[’‘]/g, "'")
    .replace(QUOTED, ' ')
    .replace(/[*_#]+/g, '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

/** A sentence that says "I can't", with its reasons read: null when it is a hedge, a real limit or a refusal. */
const denialIn = (sentences: string[], at: number): string | null => {
  const s = sentences[at].replace(JUST_HEDGING, ' ');
  if (!UNABLE.test(s)) return null;
  if (/\bif I (?:can|could|am|'m|do|have)|\bwhen I (?:can|could)|\bI (?:can|could)(?:'t| not) (?:without|until|unless)\b/i.test(s)) return null;
  const around = [sentences[at - 1] ?? '', sentences[at], sentences[at + 1] ?? ''].join(' ');
  if (HONEST_LIMIT.test(around) || TRUE_LIMIT.test(sentences[at])) return null;
  // The clause the denial stands in: what it says after "but" is an offer, not what it denied.
  const from = s.search(UNABLE);
  const start = Math.max(0, ...[...s.slice(0, from).matchAll(/[;:]|,? \b(?:but|however|though|although|because|since)\b/gi)].map((m) => m.index + m[0].length));
  const clause = s.slice(start, from) + s.slice(from).split(/[;:]|,? \b(?:but|however|though|although|so|because|since|if)\b|, (?:and )?I\b/i)[0];
  return THIS_ONE.test(clause) && !LACKS_IT.test(clause) ? null : s;
};

/** Only the start of an answer decides: a denial deep in a long, helpful answer is a detail of it. */
const LEAD_SENTENCES = 6;

export interface FalseDenial {
  ability: AbilityId;
}

export interface DenialInput {
  answer: string;
  /** The person's words this turn answers (followUp.ts `asked`). */
  asked: string;
  /** Tools that ran this turn, whatever came back. */
  ran: readonly string[];
}

/** The ability an answer wrongly says it does not have, or null. */
export const findFalseDenial = ({ answer, asked, ran }: DenialInput): FalseDenial | null => {
  const sentences = sentencesOf(answer).slice(0, LEAD_SENTENCES);
  if (!sentences.length || !asked.trim() || OFF_LIMITS.test(asked.replace(/[’‘]/g, "'"))) return null;
  const wanted: Ability[] = abilitiesAsked(asked);
  if (!wanted.length) return null;
  for (let i = 0; i < sentences.length; i += 1) {
    const said = denialIn(sentences, i);
    if (!said) continue;
    // What the denial is about, within the words that go with it.
    const from = said.search(UNABLE);
    const about = said.slice(Math.max(0, from - 120), from + 240);
    const ability = wanted.find((a) => a.denied.test(about));
    if (ability && !ability.tools.some((t) => ran.includes(t))) return { ability: ability.id };
  }
  return null;
};

/** The first words of an answer read like a denial, so they are held back until the whole of it can be checked. */
export const opensWithDenial = (text: string): boolean => {
  const sentences = sentencesOf(text).slice(0, 2);
  return sentences.some((_, i) => denialIn(sentences, i) !== null);
};
