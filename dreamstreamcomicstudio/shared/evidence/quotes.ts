// What a sentence needs beside it to be quoted fairly. A quote may never say the opposite of its page, so a sentence
// that is turned round by the next one goes with it, and one that points back goes with what it points to.

/** The next sentence turns the one before it round, or says what became of it. */
export const TURNS =
  /^["'\u2018\u201c(]*(?:(?:but|however|yet|though|although|even so|nevertheless|nonetheless|on the contrary|instead|in fact|in reality|in truth|actually)\b|still,|facts?\b|(?:rating|verdict|ruling|conclusion|our (?:rating|ruling|verdict|conclusion))\b|false\b|not (?:so|true)\b|(?:wrong|untrue|incorrect|neither)\b|no[,.:!]|none of (?:this|that|it|these|those)\b|there (?:is|was|are|were|has been|have been) (?:no|not|little|never)\b|no (?:evidence|proof|study|studies|link|data)\b|(?:this|that|it|these|those|they|the (?:claim|idea|theory|myth|rumou?r|post|video|story|statement|belief|notion|suggestion|allegation|study|paper|article|finding|result)s?)\b[^.!?]{0,90}(?:\b(?:not|no|never|false|wrong|untrue|incorrect|myth|hoax|debunked|unproven|unfounded|baseless|misleading|retracted|withdrawn|cannot|without evidence|disproved|disproven|refuted|dismissed|denied|exaggerated|lacks?)\b|n['\u2019]t\b))/i;

/** It says something about what came before it, which the reader of a lone quote would not see. */
const POINTS_BACK = /^["'\u2018\u201c(]*(?:it|this|that|these|those|they|such|he|she|both|neither|either|the (?:claim|idea|theory|myth|rumou?r|belief|notion|allegation)s?)\b/i;
/** "This study found": the sentence names its own subject. */
const NAMES_ITS_OWN =
  /^["'\u2018\u201c(]*(?:this|these|that|those|such|the)\s+(?:[a-z-]+\s+){0,3}(?:stud(?:y|ies)|reviews?|trials?|papers?|articles?|analys[ei]s|meta-analys[ei]s|research|reports?|surveys?|cohorts?|results?|findings?|data|work|evidence|page|guide)\b/i;
export const pointsBack = (sentence: string): boolean => POINTS_BACK.test(sentence) && !NAMES_ITS_OWN.test(sentence);
/** It takes up what came before ("But", "However") and still says its own thing. */
export const takesUp = (sentence: string): boolean => /^["'\u2018\u201c(]*(?:but|however|yet|still,|though|instead|even so|nevertheless|nonetheless|and yet|on the contrary|in fact|in reality|actually)\b/i.test(sentence);

/** A quote that holds a turn or a denial is shown whole: cut short, it could say the opposite. */
export const mustBeWhole = (quote: string): boolean =>
  /\b(?:not|no|never|none|neither|nor|false|wrong|myth|untrue|incorrect|misleading|debunked|unproven|but|however|yet|although|though|fact|without|cannot|unlikely|retracted|withdrawn|unfounded|baseless)\b|n['\u2019]t\b/i.test(quote);
