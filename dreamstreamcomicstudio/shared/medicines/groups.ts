// The group a medicine belongs to, as the FDA lists it on the label, and the words other labels use for that group. A
// label rarely says "naproxen": it says "other NSAIDs". Which group a medicine is in always comes from its own label
// (openFDA `pharm_class_epc`); only the ways to say it are written here.

export interface Group {
  /** Matches the FDA's name for the group. */
  is: RegExp;
  /** How a label for people or doctors writes it. */
  words: string;
}

const GROUPS: readonly Group[] = [
  { is: /nonsteroidal anti-?inflammatory/i, words: String.raw`non-?\s?steroidal anti-?\s?inflammator(?:y|ies)(?: (?:drugs?|medicines?|agents?))?|NSAIDs?` },
  { is: /vitamin k antagonist/i, words: String.raw`vitamin K antagonists?|(?:oral )?anti-?coagulants?|blood[- ]thinn(?:ers?|ing)(?: \(anticoagulant\))?|coumarins?(?: derivatives?)?` },
  { is: /factor xa inhibitor|thrombin inhibitor|heparin|anti-?coagulant/i, words: String.raw`factor Xa inhibitors?|(?:direct )?thrombin inhibitors?|heparins?|(?:oral )?anti-?coagulants?|blood[- ]thinn(?:ers?|ing)(?: \(anticoagulant\))?` },
  { is: /platelet (?:aggregation )?inhibitor|p2y12/i, words: String.raw`anti-?platelet(?: (?:agents?|drugs?|medicines?))?|platelet (?:aggregation )?inhibitors?|P2Y12(?: platelet)? inhibitors?` },
  { is: /serotonin and norepinephrine reuptake/i, words: String.raw`serotonin[- ](?:and )?norepinephrine reuptake inhibitors?|SNRIs?|serotonergic (?:drugs?|agents?|medicines?)|anti-?depressants?` },
  { is: /^(?!.*norepinephrine).*serotonin reuptake/i, words: String.raw`(?:selective )?serotonin reuptake inhibitors?|SSRIs?|serotonergic (?:drugs?|agents?|medicines?)|anti-?depressants?` },
  { is: /tricyclic/i, words: String.raw`tricyclic(?: anti-?depressants?|s)?|TCAs?|anti-?depressants?` },
  { is: /monoamine oxidase/i, words: String.raw`monoamine oxidase inhibitors?|MAO inhibitors?|MAOIs?` },
  { is: /angiotensin converting enzyme/i, words: String.raw`angiotensin[- ]converting enzyme(?: \(ACE\))? inhibitors?|ACE[- ]inhibitors?` },
  { is: /angiotensin (?:2|ii) (?:receptor|type)/i, words: String.raw`angiotensin (?:II|2) (?:receptor|type 1 receptor) (?:blockers?|antagonists?)|angiotensin receptor blockers?|ARBs?` },
  { is: /beta.*adrenergic blocker|beta-?blocker/i, words: String.raw`beta-?\s?(?:adrenergic )?(?:receptor )?block(?:ers?|ing agents?)` },
  { is: /diuretic/i, words: String.raw`(?:loop |thiazide |potassium[- ]sparing )?diuretics?|water pills?` },
  { is: /hmg-?coa/i, words: String.raw`HMG[- ]?CoA reductase inhibitors?|statins?` },
  { is: /calcium channel blocker/i, words: String.raw`(?:dihydropyridine )?calcium[- ]channel block(?:ers?|ing agents?)` },
  { is: /opioid (?:agonist|agonist\/antagonist)|full opioid|partial opioid/i, words: String.raw`opioids?(?: (?:analgesics?|agonists?))?|narcotics?|CNS depressants?|central nervous system \(CNS\) depressants?` },
  { is: /benzodiazepine/i, words: String.raw`benzodiazepines?|CNS depressants?|central nervous system \(CNS\) depressants?|sedatives?(?:\/hypnotics?)?|tranquilizers?` },
  { is: /barbiturate/i, words: String.raw`barbiturates?|CNS depressants?|sedatives?` },
  { is: /corticosteroid/i, words: String.raw`(?:oral |systemic )?(?:gluco)?corticosteroids?|steroid drugs?|steroids?` },
  { is: /histamine-1|h1 receptor/i, words: String.raw`anti-?histamines?` },
  { is: /histamine-2|h2 receptor/i, words: String.raw`H2[- ](?:receptor )?(?:blockers?|antagonists?)|histamine-?2 (?:receptor )?(?:blockers?|antagonists?)` },
  { is: /proton pump/i, words: String.raw`proton[- ]pump inhibitors?|PPIs?` },
  { is: /sulfonylurea/i, words: String.raw`sulfonylureas?|(?:oral )?anti-?diabetic (?:drugs?|agents?|medicines?)|hypoglycemic (?:drugs?|agents?)` },
  { is: /insulin/i, words: String.raw`insulins?(?: secretagogues?)?` },
  { is: /biguanide/i, words: String.raw`biguanides?|(?:oral )?anti-?diabetic (?:drugs?|agents?|medicines?)` },
  { is: /phosphodiesterase 5/i, words: String.raw`phosphodiesterase(?:[- ]type)?[- ]?5(?: \(PDE-?5\))? inhibitors?|PDE-?5 inhibitors?` },
  { is: /nitrate vasodilator/i, words: String.raw`(?:organic )?nitrates?` },
  { is: /macrolide/i, words: String.raw`macrolides?(?: antibiotics?)?` },
  { is: /quinolone/i, words: String.raw`(?:fluoro)?quinolones?(?: antibiotics?)?` },
  { is: /tetracycline/i, words: String.raw`tetracyclines?` },
  { is: /penicillin/i, words: String.raw`penicillins?` },
  { is: /cephalosporin/i, words: String.raw`cephalosporins?` },
  { is: /sulfonamide/i, words: String.raw`sulfonamides?|sulfa drugs?` },
  { is: /azole antifungal/i, words: String.raw`azole anti-?fungals?|azoles?` },
  { is: /atypical antipsychotic|typical antipsychotic|phenothiazine/i, words: String.raw`anti-?psychotics?|phenothiazines?` },
  { is: /central nervous system stimulant|amphetamine/i, words: String.raw`(?:CNS |central nervous system )?stimulants?|amphetamines?` },
  { is: /estrogen/i, words: String.raw`(?:o)?estrogens?` },
  { is: /progest(?:in|ogen)/i, words: String.raw`progest(?:ins?|ogens?)` },
  { is: /thyroid|thyroxine/i, words: String.raw`thyroid (?:hormones?|medicines?|drugs?)` },
  { is: /skeletal muscle relaxant/i, words: String.raw`(?:skeletal )?muscle relaxants?` },
  { is: /anti-?epileptic|anticonvulsant/i, words: String.raw`anti-?epileptic(?: drugs?|s)?|anti-?convulsants?` }
];

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The FDA's name without its mark: "Nonsteroidal Anti-inflammatory Drug [EPC]". */
export const groupName = (raw: string): string => raw.replace(/\s*\[[A-Za-z/ ]+\]\s*$/, '').replace(/\s+/g, ' ').trim();

/** Every way to write the groups, for one search. Null when the label lists no group. */
export const groupFinder = (groups: readonly string[]): RegExp | null => {
  const all = groups.flatMap((g) => {
    const known = GROUPS.filter((x) => x.is.test(g)).map((x) => x.words);
    // A group nobody listed here is looked for by the FDA's own name.
    return known.length ? known : [`${escape(g)}s?`];
  });
  return all.length ? new RegExp(`(?<![A-Za-z0-9-])(?:${[...new Set(all)].join('|')})(?![A-Za-z0-9])`, 'gi') : null;
};
