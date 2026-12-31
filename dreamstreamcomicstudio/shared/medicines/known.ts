// Names of medicines the app knows by sight, in English and in the other languages it reads, and the one spelling that a
// message and the word lists are compared in. A name nobody listed is still found by the words around it (question.ts).
// Pure, and it imports nothing, so every reader of a message can use it.

/** Without accents and without the dot under a Hindi letter: people leave both out. */
const plain = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f\u093c]/g, '').normalize('NFC').replace(/\u0901/g, '\u0902');
/** A message in one spelling: small letters, no accents, straight quotes, single spaces. Line ends stay. */
export const folded = (s: string): string => plain(s.toLowerCase()).replace(/\u00df/g, 'ss').replace(/[\u2018\u2019\u02bc`\u00b4]/g, "'").replace(/[\u201c\u201d\u201e\u00ab\u00bb]/g, '"').replace(/[^\S\n]+/g, ' ');
/** A word list to look for in such a message. */
export const wordsOf = (...parts: string[]): RegExp => new RegExp(plain(parts.join('|')));

/** Common names, and the endings that generic names share. A name nobody listed is still found by the words around it. */
export const MEDICINE_NAME =
  /\b(?:ibuprofen|advil|motrin|nurofen|aspirin|bayer aspirin|paracetamol|acetaminophen|tylenol|panadol|calpol|lemsip|anadin|co-codamol|solpadeine|naproxen|aleve|diclofenac|voltaren|excedrin|nyquil|dayquil|benadryl|diphenhydramine|loratadine|claritin|cetirizine|zyrtec|allegra|sudafed|pseudoephedrine|mucinex|imodium|loperamide|pepto[- ]bismol|gaviscon|warfarin|coumadin|eliquis|apixaban|xarelto|rivaroxaban|clopidogrel|plavix|heparin|insulin|metformin|ozempic|wegovy|mounjaro|levothyroxine|synthroid|prednisone|prednisolone|gabapentin|pregabalin|lyrica|tramadol|codeine|morphine|oxycodone|hydrocodone|percocet|vicodin|naloxone|narcan|methadone|sertraline|zoloft|prozac|lexapro|escitalopram|citalopram|venlafaxine|bupropion|wellbutrin|trazodone|lithium|quetiapine|seroquel|xanax|valium|ativan|ambien|zolpidem|melatonin|adderall|ritalin|methylphenidate|furosemide|spironolactone|hydrochlorothiazide|digoxin|doxycycline|ciprofloxacin|cipro|azithromycin|z-?pack|bactrim|nitrofurantoin|albuterol|ventolin|salbutamol|sildenafil|viagra|tadalafil|cialis|finasteride|minoxidil|isotretinoin|accutane|methotrexate|hydroxychloroquine|birth control pills?|plan b|[a-z]{3,}(?:pril|sartan|statin|olol|cillin|mycin|floxacin|oxetine|triptyline|gliptin|gliflozin|glutide|azole|cycline|triptan|setron|azepam|zolam|dipine|parin|tidine))\b/i;

/**
 * The same in Spanish, French, German and Portuguese, written without accents: names that stand for nothing else, ...
 * (German joins words, so an ending is enough there.)
 */
export const NAMES_ABROAD =
  'ibuprofen[oe]?|paracetamol|acetaminofen|aspirin[ae]?|naproxen[oe]?|warfarin[ae]?|amoxicil\\w+|omeprazole?|metformin[ae]?|sertralin[ae]?|diclofenac[o]?|loratadin[ae]?|cetirizin[ae]?|dipirona|metamizole?|novalgin[ae]?|enalapril|losartan[a]?|atorvastatin[ae]?|levotirox\\w*|levothyrox\\w*|antibiotic\\w*|antibioti(?:kum|ka)|antidepres\\w*|' +
  'doliprane|dafalgan|efferalgan|clonazepam|rivotril|orfidal|lorazepam|diazepam|alprazolam|bromazepam|lexomil|tramadol|tilidin|fluoxetin[ae]?|insulin[ae]?|(?!\\w*(?:spul|wasch|reinig))\\w{3,20}tabletten|somniferos?|soniferos?|ansioliticos?|calmantes|neuroleptiques?|anxiolytiques?';
/** ... words that are often a medicine and often not: a pill, a remedy, a tablet ... */
export const WORDS_ABROAD = 'medicamentos?|medicinas?|pastillas?|pildoras?|comprimidos?|capsulas?|remedios?|medicaments?|cachets?|comprimes?|gelules?|pilules?|medikamente?n?|tabletten?|pillen?|kapseln?|arznei\\w*|pilulas?';
/** ... and what is asked about a medicine, which settles it for those. */
export const DOSING_ABROAD =
  'tomar|tomo|mezclar|juntos|efectos secundarios|dosis|embaraz\\w*|alcohol|prospecto|prendre|melanger|ensemble|effets secondaires|posologie|enceinte|alcool|notice|einnehmen|nehmen|zusammen|nebenwirkung\\w*|dosierung|beipackzettel|schwanger\\w*|alkohol|misturar|efeitos colaterais|bula|dose|gravid\\w*|amament\\w*';
/** Hindi: names, words that need company, and that company. */
export const NAMES_HINDI = 'पैरासिटामोल|इबुप्रोफेन|एस्पिरिन|डोलो';
export const WORDS_HINDI = 'दवा|गोलियां|गोली';
export const DOSING_HINDI = 'साथ|साइड इफेक्ट|दुष्प्रभाव|खुराक|ले सकत|लेनी|शराब|गर्भ';
