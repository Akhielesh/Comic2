// Whether somebody is asking about a medicine or their own health. The chat uses it to bring the leaflet, and to name a
// chat without saying what it is about: a list of chats is read over shoulders and stands in shared links. Pure.

import { crisisIn } from './crisis.js';
import { DOSING_ABROAD, DOSING_HINDI, folded, MEDICINE_NAME, NAMES_ABROAD, NAMES_HINDI, WORDS_ABROAD, WORDS_HINDI, wordsOf } from './known.js';
import { HEALTH_TITLE, MEDICINE_TITLE } from './titles.js';

export { HEALTH_TITLE, MEDICINE_NAME, MEDICINE_TITLE };

const MEDICINE_WORD = String.raw`(?:medicines?|medications?|meds|pills?|tablets? i take|painkillers?|pain ?relievers?|antibiotics?|anti-?depressants?|anti-?histamines?|blood thinners?|sleeping (?:pills?|tablets?)|cough syrups?|nsaids?|prescriptions?|(?:drug|medicine|medication) (?:label|leaflet|interaction)s?)`;
export const ASKS_MEDICINE = /\b(?:tak(?:e|ing|en)|took|mix(?:ing|ed)?|combin\w+|together|with|side[- ]effects?|leaflet|label|package insert|warnings?|dos(?:e|es|age|ing)|how (?:much|many|often|long)|most|maximum|max|safe|interact\w*|contraindicat\w*|pregnan\w*|breast-?feed\w*|alcohol|drink(?:ing)?|food|driv(?:e|ing)|stor(?:e|age)|expir\w*|overdos\w*|too many|what is|what's|used for|allerg\w*|shortage|who should(?:n['\u2019]t| not))\b/i;
export const MEDICINE_PHRASE = new RegExp(
  [
    String.raw`\b(?:my|the|these|this|a|two|other|any|all my) ${MEDICINE_WORD}\b[^.?!\n]{0,60}\b(?:together|with|mix|interact\w*|leaflet|label|side[- ]effects?|list|say)\b`,
    String.raw`\b(?:side[- ]effects?|leaflet|label|package insert|dosage|dose|overdose|contraindications?|boxed warning) (?:of|for|on) (?:my |the |a )?(?!(?:this|that|these|those|it)\b|[a-z' -]*\b(?:wine|beer|whisk(?:e)?y|bottle|shirt|jacket|clothes|food|yog(?:h)?urt|cereal|soup|sauce|snack|shampoo|album|record|map|chart|axis|button|field|form)\b|stocks?\b)[a-z]`,
    String.raw`\b(?:drug|medicine|medication)s? (?:interactions?|labels?|leaflets?|shortages?)\b`,
    String.raw`\bopen my (?:list of )?(?:medicines|medications|meds|medicine list)\b|\b(?:list of )?(?:my )(?:medicines|medications|meds)$`,
    String.raw`\b(?:is|are) [a-z-]{4,} (?:in|on) (?:a )?(?:drug )?shortage\b`
  ].join('|'),
  'i'
);
/** The company, a recall, a vet or a story: other tools, or none. */
export const NOT_MEDICINE = /\b(?:recall(?:ed|s)?|stocks?|shares?|share price|earnings|market cap|ticker|my (?:dog|cat|horse|puppy|kitten)|lithium (?:ion|batter\w*|min\w*)|write (?:me )?(?:a|an) (?:story|poem|song|novel|scene))\b/i;

/** Said about oneself or somebody close, with an illness or a symptom in it. */
const ABOUT_SOMEONE = /\b(?:i|i'm|i\u2019m|i've|i\u2019ve|my|me|am i|do i|he|she|his|her|our)\b/i;
const ILLNESS =
  /\b(?:diagnos\w+|symptoms?|hiv|aids|stds?|stis?|herpes|chlamydia|gonorrh\w+|syphilis|miscarriage|abortion|pregnan\w+|depress(?:ed|ion)|anxiety|bipolar|schizophreni\w+|anorexi\w+|bulimi\w+|eating disorder|cancer|tumou?rs?|chemo\w*|diabet\w+|erectile|infertil\w+|menopause|ha?emorrhoids?|panic attacks?|addict(?:ed|ion)|rehab|epilep\w+|dementia|alzheimer\w*|parkinson\w*|autis\w+|adhd|ptsd|ocd|hpv|sexually transmitted|hepatitis|asthma|endometriosis|thyroid|ulcers?|alcoholi(?:c|sm)|had a (?:stroke|heart attack)|biopsy|blood (?:test|sugar|pressure))\b/i;
/** The star sign, the crab, the film, the years after 1929 and a low on the weather map. */
const NOT_ILLNESS = wordsOf(String.raw`\b(?:horoscop\w*|horoskop\w*|zodia\w*|star sign|my sign|signos?|signe|sternzeichen|astrolog\w*|suicide squad|escuadron suicida|(?:great|tropical|economic) depression|(?:gran|grande|grosse?n?) depress?(?:ion|ao)|depress?(?:ion|ao) (?:economi\w+|tropical\w*|(?:de|of) 19\d\d)|(?:over ?dos\w+|sobredosis|surdose|uberdosis) (?:of|on|de|an) (?:sugar|cute\w*|chocolate|azucar|acucar|sucre|zucker))\b`, 'राशि');

/** The gravest words are private whoever they are about: a parent asks about "teenagers", not about "my son". */
const GRAVE = wordsOf(
  String.raw`\b(?:suicid\w*|suizid\w*|selbstmord\w*|over ?dos(?:e|es|ed|ing)|sobredosis|surdose|uberdosis|self-?harm\w*|harm(?:ing)? (?:my|him|her|them)sel(?:f|ves)|autolesi\w+|automutil\w*|selbstverletz\w*|a+tmahatya|khudkushi)\b`,
  'आत्महत्या|खुदकुशी|ओवरडोज'
);

/** Both, in either order, within a sentence. */
const near = (a: string, b: string, most = 60): string => String.raw`(?:${a})[^.?!\n]{0,${most}}(?:${b})|(?:${b})[^.?!\n]{0,${most}}(?:${a})`;
/** A medicine in one of the other languages: its name, or "pills" with a word about taking them or with "my" before it. */
const MEDICINE_ABROAD = wordsOf(
  String.raw`\b(?:${NAMES_ABROAD})\b`,
  near(String.raw`\b(?:${WORDS_ABROAD})\b`, String.raw`\b(?:${DOSING_ABROAD}|prends|prend|pris|boire|nehme|nimmt|biere?|cerveza|cerveja|wein|vin[oh]?o?)\b`),
  String.raw`\b(?:mis?|mes|mon|mein\w*|meus?|minhas?) (?:\w+ )?(?:${WORDS_ABROAD})\b`,
  `(?:${NAMES_HINDI})(?![\\u0900-\\u097f])`,
  near(WORDS_HINDI, DOSING_HINDI),
  `मेर[ीेा] (?:${WORDS_HINDI})`,
  String.raw`\b(?:dawa\w*|goli(?:ya|yan)?)\b[^.?!\n]{0,30}\b(?:le|lena|leni|lu|lun|kha\w*|saath|side effects?)\b`
);
/** A recall, shares, a brake pad, a poem or a pet. */
const NOT_MEDICINE_ABROAD = wordsOf(
  String.raw`\b(?:retirad[oa]s?|rappel\w*|ruckruf\w*|recolhid[oa]s?|acciones|actions en bourse|aktien?|acoes|receta de|de (?:frenos?|jabon|cafe|sabao|chocolate|menta|freio)|kaffeekapseln?|(?:spul|wasch)maschine|geschirrspuler|lavavajillas|lave-vaisselle|lava-?loucas?|ipad|poemas?|cuento|cancion|poemes?|histoire|chanson|gedicht\w*|geschichte|conto|roman|novela|pelicula|filme?|(?:mi|mon|ma|mein\w*|meu|minha) (?:perr[oa]|gat[oa]|chien(?:ne)?|chat(?:te)?|hund|hundin|katze|kater|cachorr[oa]|caballo|cheval|pferd|cavalo))\b`,
  'कविता|कहानी|फिल्म'
);
const ONESELF_ABROAD = String.raw`\b(?:yo|mis?|me|tengo|tuve|estoy|soy|sufro|padezco|puedo|nuestr[oa]|je|j'\w+|m'\w+|mon|ma|mes|moi|suis|notre|ich|mich|mir|mein\w*|habe|bin|unser\w*|eu|meus?|minhas?|tenho|tive|fui|posso|estou|sou|noss[oa]|main|mai|mujhe|mer[aei])\b`;
const ILLNESS_ABROAD = String.raw`\b(?:depres\w+|deprim\w+|ansiedad|anxiete|angoisses?|angststorung\w*|ansiedade|cancer|krebs(?:diagnose)?|tumor(?:es)?|tumeurs?|embarazad[oa]|embarazo|enceinte|grossesse|schwanger\w*|gravid[ao]|gravidez|abort[oa]|avortement|abtreibung|fausse couche|fehlgeburt|vih|hiv|sida|aids|herpes|s[iy](?:f|ph)ilis|gonorr\w+|tripper|ch?lam[iy]d\w+|diabet\w*|epilep\w+|bipola(?:r|ire)\w*|esquizofren\w+|schizophren\w+|anore(?:x|ss)i\w*|magersucht|bo?ulimi\w*|adiccion|adict[oa]|addict\w*|dependance(?! (?:d'|de |du |npm))|(?:die|meine|seine|ihre|eine|der|zur|spiel|alkohol|drogen|tabletten) ?sucht|suchtig|viciad[oa]|alcoholic[oa]|alcoolique|alkoholiker\w*|alcoolatra|(?:sintomas?|symptomes?|symptomen?)(?! (?:de|da|do|du|einer?|der) (?:(?:una?|uma?|une?|la|le) )?(?:bater\w+|batterie|crise\b|coche|carro|motor|moteur|auto))|diagnosti\w+|diagnose|disfun(?:cion|cao) erec?til|troubles? de l'erection|erektionsstorung\w*|(?:ataques?|crises?) de (?:panico|panique|ansiedade)|crises? d'angoisse|panikattacken?|hemorroid\w*|hamorrhoiden|demen(?:cia|ce|z)|alzheimer|parkinson|autis\w+|tdah|adhs|vph|hpv|hepatitis|hepatites?|asma|asthme?|(?:infeccion|infeccao|infection)\w* (?:de transmision sexual|sexualmente transmissivel|sexuellement transmissible)|ets|mst|geschlechtskrankheit\w*|quimio\w*|chimio\w*|chemotherap\w*|(?:tension|pressao) (?:alta|elevee)|hipertens\w+|hypertens\w+|bluthochdruck|derrame cerebral|schlaganfall|pregnant|sugar (?:hai|ki bimari)|bimari)\b`;
const HEALTH_ABROAD = wordsOf(near(ONESELF_ABROAD, ILLNESS_ABROAD, 80), near('मैं|मुझे|मेर|हूं', 'डिप्रेशन|अवसाद|कैंसर|गर्भवती|प्रेग्नेंट|प्रेगनेंट|गर्भपात|एचआईवी|एड्स|डायबिटीज|मधुमेह|मिर्गी|शुगर की|बीमारी|ब्लड प्रेशर|थायराइड|लक्षण|बवासीर|नशे की लत', 80));

/** Two of these and it is English, where "main" is no Hindi "I". The rules for English read it already. */
const ENGLISH = /\b(?:the|and|with|what|which|how|when|should|does|best|of|this|that|about)\b/g;

/**
 * What a chat is called when its first question is about a medicine or an illness. Undefined for everything else. It reads
 * the languages the chat's other word lists do, and no model is asked: a name is given before any answer comes.
 */
export const privateTitle = (text: string): string | undefined => {
  const t = (text || '').slice(0, 2_000);
  // The EU and MA in capitals are places, not "I" and "my", unless everything is in capitals.
  const f = folded(/[a-z]/.test(t) ? t.replace(/\b(?:EU|MA)\b/g, ' ') : t);
  const illness = !NOT_ILLNESS.test(f);
  if (crisisIn(t).length || (illness && GRAVE.test(f))) return HEALTH_TITLE;
  if (NOT_MEDICINE.test(t)) return undefined;
  if (MEDICINE_NAME.test(t) || (illness && MEDICINE_PHRASE.test(t)) || /\b\d+(?:[.,]\d+)?\s?(?:mg|mcg)\b/i.test(t)) return MEDICINE_TITLE;
  if (!NOT_MEDICINE_ABROAD.test(f) && MEDICINE_ABROAD.test(f)) return MEDICINE_TITLE;
  return illness && ((ABOUT_SOMEONE.test(t) && ILLNESS.test(t)) || (new Set(f.match(ENGLISH)).size < 2 && HEALTH_ABROAD.test(f))) ? HEALTH_TITLE : undefined;
};
