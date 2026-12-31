// Labels in the shape openFDA documents for /drug/label.json, about medicines that do not exist. The wording follows the
// kind of sentence such labels have, so the parsers meet real layouts; nothing here is advice about anything.

export const ZOLPRIN_ID = '11111111-2222-4333-8444-555555555501';
export const ZOLPRIN_RX_ID = '11111111-2222-4333-8444-555555555502';
export const CORVANTA_ID = '11111111-2222-4333-8444-555555555503';
export const NIGHT_ID = '11111111-2222-4333-8444-555555555504';
export const OLD_ID = '11111111-2222-4333-8444-555555555505';

export const ZOLPRIN = {
  set_id: ZOLPRIN_ID, id: 'aaaaaaaa-0000-4000-8000-000000000001', version: '7', effective_time: '20260304',
  openfda: { brand_name: ['Zolprin'], generic_name: ['ZOLPROFEN'], substance_name: ['ZOLPROFEN'], manufacturer_name: ['Orchard Consumer Health'], product_type: ['HUMAN OTC DRUG'], route: ['ORAL'], pharm_class_epc: ['Nonsteroidal Anti-inflammatory Drug [EPC]'], spl_set_id: [ZOLPRIN_ID] },
  active_ingredient: ['Active ingredient (in each caplet) Zolprofen 200 mg (NSAID)* *nonsteroidal anti-inflammatory drug'],
  purpose: ['Purpose Pain reliever/fever reducer'],
  indications_and_usage: ['Uses \u25a0 temporarily relieves minor aches and pains due to: \u25a0 headache \u25a0 toothache \u25a0 temporarily reduces fever'],
  warnings: ['Warnings Allergy alert: Zolprofen may cause a severe allergic reaction, especially in people allergic to aspirin. Symptoms may include: \u25a0 hives \u25a0 facial swelling \u25a0 shock. If an allergic reaction occurs, stop use and seek medical help right away. Stomach bleeding warning: This product contains an NSAID, which may cause severe stomach bleeding. Do not use if you have ever had an allergic reaction to any other pain reliever/fever reducer'],
  do_not_use: ['Do not use if you have ever had an allergic reaction to any other pain reliever/fever reducer'],
  ask_doctor: ['Ask a doctor before use if \u25a0 stomach bleeding warning applies to you \u25a0 you have high blood pressure, heart disease or kidney disease \u25a0 you are taking a diuretic'],
  ask_doctor_or_pharmacist: ['Ask a doctor or pharmacist before use if you are \u25a0 under a doctor\u2019s care for any serious condition \u25a0 taking a blood thinning (anticoagulant) or steroid drug \u25a0 taking any other drug'],
  when_using: ['When using this product \u25a0 take with food or milk if stomach upset occurs'],
  stop_use: ['Stop use and ask a doctor if \u25a0 you feel faint \u25a0 vomit blood \u25a0 pain gets worse or lasts more than 10 days'],
  pregnancy_or_breast_feeding: ['If pregnant or breast-feeding, ask a health professional before use.'],
  keep_out_of_reach_of_children: ['Keep out of reach of children. In case of overdose, get medical help or contact a Poison Control Center right away.'],
  dosage_and_administration: ['Directions \u25a0 do not take more than directed \u25a0 adults and children 12 years and over: \u25a0 take 1 caplet every 4 to 6 hours while symptoms persist \u25a0 do not take more than 6 caplets in 24 hours, unless directed by a doctor \u25a0 children under 12 years: ask a doctor'],
  dosage_and_administration_table: ['<table><tbody><tr><td>Adults and children 12 years and over</td><td><paragraph>1 caplet every 4 to 6 hours</paragraph></td></tr><tr><td>Children under 12 years</td><td>Ask a doctor</td></tr></tbody></table>'],
  storage_and_handling: ['Other information \u25a0 store between 20-25\u00b0C (68-77\u00b0F) \u25a0 do not use if the seal under the cap is broken'],
  inactive_ingredient: ['Inactive ingredients colloidal silicon dioxide, corn starch, stearic acid'],
  package_label_principal_display_panel: ['ZOLPRIN 24 CAPLETS']
};

/** The same ingredient on prescription, with a guide for patients. */
export const ZOLPRIN_RX = {
  set_id: ZOLPRIN_RX_ID, version: 12, effective_time: '20251103',
  openfda: { brand_name: ['Zolprofen'], generic_name: ['ZOLPROFEN'], manufacturer_name: ['BRIARWOOD LABORATORIES'], product_type: ['HUMAN PRESCRIPTION DRUG'], pharm_class_epc: ['Nonsteroidal Anti-inflammatory Drug [EPC]'] },
  boxed_warning: ['WARNING: RISK OF SERIOUS CARDIOVASCULAR AND GASTROINTESTINAL EVENTS NSAIDs cause an increased risk of serious cardiovascular thrombotic events, which can be fatal.'],
  indications_and_usage: ['1 INDICATIONS AND USAGE Zolprofen tablets are indicated for the relief of the signs and symptoms of osteoarthritis.'],
  dosage_and_administration: ['2 DOSAGE AND ADMINISTRATION 2.1 General Use the lowest effective dose. Do not exceed 3200 mg total daily dose.'],
  contraindications: ['4 CONTRAINDICATIONS Zolprofen is contraindicated in patients with a history of asthma after taking aspirin. Patients with CrCl <30 mL/min and weight >60 kg were not studied.'],
  warnings_and_cautions: ['5 WARNINGS AND PRECAUTIONS 5.1 Bleeding NSAIDs can cause serious bleeding. 5.2 Kidney harm Long-term use has caused renal injury.'],
  drug_interactions: ['7 DRUG INTERACTIONS 7.1 Drugs That Interfere with Hemostasis Zolprofen and anticoagulants such as corvarin have a synergistic effect on bleeding. 7.2 Lithium Monitor patients.'],
  adverse_reactions: ['6 ADVERSE REACTIONS The most common adverse reactions are nausea and heartburn.'],
  overdosage: ['10 OVERDOSAGE Symptoms following acute overdosage have included lethargy and respiratory depression.'],
  how_supplied: ['16 HOW SUPPLIED Bottles of 100 NDC 00000-0000-00. Store at 20\u00b0 to 25\u00b0C.'],
  spl_medguide: [
    'Medication Guide for Nonsteroidal Anti-inflammatory Drugs What is the most important information I should know about zolprofen? Zolprofen can cause serious side effects, including: \u2022 Increased risk of a heart attack or stroke that can lead to death. Who should not take zolprofen? Do not take zolprofen: \u2022 if you have had an asthma attack with aspirin. ' +
      'How should I take zolprofen? Take zolprofen exactly as your healthcare provider tells you to take it. What are the possible side effects of zolprofen? Zolprofen can cause serious side effects, including trouble breathing. What is a stroke? A stroke is something else and this answer is long enough to stand here. General information about the safe use of zolprofen Medicines are sometimes prescribed for other purposes.'
  ]
};

export const CORVANTA = {
  set_id: CORVANTA_ID, version: '3', effective_time: '20260115',
  openfda: { brand_name: ['Corvanta'], generic_name: ['CORVARIN SODIUM'], manufacturer_name: ['Fernhill Pharma, Inc.'], product_type: ['HUMAN PRESCRIPTION DRUG'], pharm_class_epc: ['Vitamin K Antagonist [EPC]'] },
  boxed_warning: ['WARNING: BLEEDING RISK Corvanta can cause major or fatal bleeding. Tell patients to report signs of bleeding.'],
  contraindications: ['4 CONTRAINDICATIONS Corvanta is contraindicated in patients with hemorrhagic tendencies.'],
  drug_interactions: ['7 DRUG INTERACTIONS 7.1 Drugs that Increase Bleeding Risk Closely monitor patients receiving nonsteroidal anti-inflammatory drugs (NSAIDs), including zolprofen, with Corvanta.'],
  dosage_and_administration: ['2 DOSAGE AND ADMINISTRATION Individualize the dose for each patient.'],
  indications_and_usage: ['1 INDICATIONS AND USAGE Corvanta is indicated for the treatment of venous thrombosis.']
};

/** Another product that has the same ingredient in it. */
export const NIGHT = {
  set_id: NIGHT_ID, version: '1', effective_time: '20260601',
  openfda: { brand_name: ['Zolprin PM'], generic_name: ['ZOLPROFEN AND DOXAMINE CITRATE'], manufacturer_name: ['Orchard Consumer Health'], product_type: ['HUMAN OTC DRUG'] },
  active_ingredient: ['Active ingredients (in each caplet) Zolprofen 200 mg Doxamine citrate 38 mg'],
  do_not_use: ['Do not use with any other product containing doxamine'],
  warnings: ['Warnings This medicine makes you sleepy.']
};

/** A label the FDA has not matched to a product: no names of its own. */
export const UNMATCHED = {
  set_id: OLD_ID, version: '1', effective_time: '20190110', openfda: {},
  spl_product_data_elements: ['Mirelle Mirelline MIRELLINE CORN STARCH'],
  active_ingredient: ['Active ingredient (in each tablet) Mirelline 10 mg'],
  do_not_use: ['Do not use if you are allergic to mirelline'], stop_use: ['Stop use and ask a doctor if a rash appears']
};

export const SHORTAGES = [
  { generic_name: 'Zolprofen Tablets', status: 'Current', company_name: 'Briarwood Laboratories', presentation: 'Zolprofen, Tablet, 400 mg (NDC 00000-0000-00)', shortage_reason: 'Demand increase for the drug', initial_posting_date: '08/12/2026', update_date: '11/30/2026' },
  { generic_name: 'Zolprofen Injection', status: 'Resolved', company_name: 'Fernhill Pharma', update_date: '01/02/2026' }
];
