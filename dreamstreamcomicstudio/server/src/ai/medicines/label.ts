// One openFDA label record made into parts a person can use. The FDA's own fields say which text is which; the parts
// only put them in the order people ask, with what was written for people before what was written for doctors.
//
// The words are never changed. Tags and character codes are read as text, a heading that repeats the part's name is
// left off, a long stretch is cut at a sentence and marked as cut. Fields are found by name and none is required: a
// label without a part simply has no such part.

import type { MedicineKind, MedicineLabel, MedicinePart, MedicinePartId, MedicineText } from '../../../../apiTypes.js';
import { groupFinder, groupName } from '../../../../shared/medicines/groups.js';
import { nameFinder, type ScanText } from '../../../../shared/medicines/mentions.js';
import { amountsIn, formOf, type Amount, type LabelForm } from '../../../../shared/medicines/asked.js';
import { limitsIn } from '../../../../shared/medicines/limits.js';
import { splitIngredients } from '../../../../shared/medicines/names.js';
import { PART_IDS } from '../../../../shared/medicines/parts.js';
import { linesOf, spansOf } from '../../../../shared/medicines/sentences.js';
import { allElements, decodeText, parsePage, textOf } from '../tools/pageTree.js';

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);

// Labels write "CrCl <30 mL/min", so only real tags are taken out, never everything between two angle brackets.
const TAGS = /<\/?(?:p|br|b|i|u|em|strong|sup|sub|span|div|table|thead|tbody|tfoot|tr|td|th|col|colgroup|caption|ul|ol|li|list|item|paragraph|content|linkhtml|footnote|section|text|title|h[1-6]|a)\b[^<>]{0,400}>/gi;
/** Plain text of a field, its words untouched. */
export const plainText = (v: unknown): string => {
  if (typeof v !== 'string') return '';
  return decodeText(v.includes('&lt;') || v.includes('<') ? decodeText(v).replace(TAGS, ' ') : v)
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/ ([.,;:])(?=\s|$)/g, '$1')
    .trim();
};
/** The texts of a field, whether it holds one or a list of them. */
const textsOf = (rec: Rec, field: string): string[] => {
  const v = rec[field];
  return [...new Set((Array.isArray(v) ? v : [v]).map(plainText).filter((s) => s.length > 1))];
};
const words = (v: unknown): string[] => [...new Set((Array.isArray(v) ? v : [v]).map(plainText).filter(Boolean))];

// ----------------------------------------------------- the parts of a label ---

interface Field { field: string; part: MedicinePartId; from: string; /** The heading as it stands at the start of the text. */ head?: RegExp }
const numbered = (name: string): RegExp => new RegExp(`^(?:\\d{1,2}(?:\\.\\d{1,2})?\\.?\\s+)?${name}\\s*[:.-]?\\s*`, 'i');

/** "Drug Facts", as on a box bought without a prescription. Written for the person who takes it. */
const OTC_FIELDS: readonly Field[] = [
  { field: 'do_not_use', part: 'avoid', from: 'Do not use', head: /^do not use\s*[:.]?\s*/i },
  { field: 'warnings', part: 'warnings', from: 'Warnings', head: /^warnings?\s*[:.]?\s*/i },
  { field: 'ask_doctor', part: 'warnings', from: 'Ask a doctor before use', head: /^ask a doctor before use\s*[:.]?\s*/i },
  { field: 'when_using', part: 'warnings', from: 'When using this product', head: /^when using (?:this product|it)\s*[:.]?\s*/i },
  { field: 'ask_doctor_or_pharmacist', part: 'mixing', from: 'Ask a doctor or pharmacist before use', head: /^ask a doctor or pharmacist before use\s*[:.]?\s*/i },
  { field: 'stop_use', part: 'side_effects', from: 'Stop use and ask a doctor', head: /^stop use and ask a doctor\s*[:.]?\s*/i },
  { field: 'pregnancy_or_breast_feeding', part: 'pregnancy', from: 'If pregnant or breast-feeding' },
  { field: 'keep_out_of_reach_of_children', part: 'overdose', from: 'Keep out of reach of children', head: /^keep out of (?:the )?reach of children\s*[:.]\s*/i },
  { field: 'indications_and_usage', part: 'uses', from: 'Uses', head: /^uses?\s*[:.]?\s*/i },
  { field: 'purpose', part: 'uses', from: 'Purpose', head: /^purposes?\s*[:.]?\s*/i },
  { field: 'dosage_and_administration', part: 'how', from: 'Directions', head: /^directions?\s*[:.]?\s*/i },
  { field: 'storage_and_handling', part: 'storing', from: 'Other information', head: /^(?:other information|storage(?: and handling)?)\s*[:.]?\s*/i },
  { field: 'active_ingredient', part: 'contents', from: 'Active ingredient' },
  { field: 'inactive_ingredient', part: 'contents', from: 'Inactive ingredients', head: /^inactive ingredients?\s*[:.]?\s*/i }
];
/** The label for doctors and pharmacists that comes with a prescription medicine. */
const RX_FIELDS: readonly Field[] = [
  { field: 'boxed_warning', part: 'boxed', from: 'Boxed warning', head: /^boxed warning\s*[:.]?\s*/i },
  { field: 'contraindications', part: 'avoid', from: 'Contraindications', head: numbered('contraindications') },
  { field: 'warnings_and_cautions', part: 'warnings', from: 'Warnings and precautions', head: numbered('warnings and precautions') },
  { field: 'warnings', part: 'warnings', from: 'Warnings', head: numbered('warnings') },
  { field: 'precautions', part: 'warnings', from: 'Precautions', head: numbered('precautions') },
  { field: 'general_precautions', part: 'warnings', from: 'General precautions', head: numbered('general') },
  { field: 'drug_interactions', part: 'mixing', from: 'Drug interactions', head: numbered('drug interactions') },
  { field: 'adverse_reactions', part: 'side_effects', from: 'Adverse reactions', head: numbered('adverse reactions') },
  { field: 'pregnancy', part: 'pregnancy', from: 'Pregnancy', head: numbered('pregnancy') },
  { field: 'lactation', part: 'pregnancy', from: 'Breast-feeding', head: numbered('lactation') },
  { field: 'nursing_mothers', part: 'pregnancy', from: 'Breast-feeding', head: numbered('nursing mothers') },
  { field: 'overdosage', part: 'overdose', from: 'Overdosage', head: numbered('overdosage') },
  { field: 'indications_and_usage', part: 'uses', from: 'Indications and usage', head: numbered('indications (?:and|&) usage') },
  { field: 'dosage_and_administration', part: 'how', from: 'Dosage and administration', head: numbered('dosage (?:and|&) administration') },
  { field: 'storage_and_handling', part: 'storing', from: 'Storage and handling', head: numbered('storage and handling') },
  { field: 'dosage_forms_and_strengths', part: 'contents', from: 'Dosage forms and strengths', head: numbered('dosage forms (?:and|&) strengths') }
];
/** Read for the names of other medicines, not shown as parts of their own. */
const SCAN_ONLY: readonly Field[] = [
  { field: 'information_for_patients', part: 'warnings', from: 'What doctors tell patients' },
  { field: 'drug_and_or_laboratory_test_interactions', part: 'mixing', from: 'Drug and laboratory test interactions' },
  // Studies of two medicines taken together stand in here, often in tables ("Table 3: ... ibuprofen 400 mg").
  { field: 'clinical_pharmacology', part: 'contents', from: 'Clinical pharmacology' },
  { field: 'pharmacokinetics', part: 'contents', from: 'Pharmacokinetics' }
];

// ---------------------------------------------- the guide written for people ---

/** Prescription medicines with a Medication Guide answer these questions in it, in these words. */
const GUIDE: readonly [RegExp, MedicinePartId][] = [
  [/most important information/i, 'warnings'],
  [/\b(?:who should not|do not (?:take|use))\b/i, 'avoid'],
  [/\bbefore (?:you |i )?(?:take|taking|use|using|start|starting|receiv)/i, 'warnings'],
  [/\b(?:too much|overdose)\b/i, 'overdose'],
  [/\bshould i avoid\b/i, 'mixing'],
  [/\bside effects?\b/i, 'side_effects'],
  [/\bhow (?:should|do) i (?:take|use|give|receive|apply|inject)\b/i, 'how'],
  [/\bstore\b/i, 'storing'],
  [/\bingredients?\b/i, 'contents'],
  [/^what (?:is|are) /i, 'uses']
];
const QUESTION = /(?:Who|What|How|When|Where|Can|Should)\b[^?.!]{4,150}\?/g;
/** Some guides say these without asking. The words are the start of the part itself. */
const STATEMENTS: readonly [RegExp, MedicinePartId, string][] = [
  [/\bDo not (?:take|use|start) [^.?!:]{2,80}? if (?:you|your child)\b/, 'avoid', 'Do not take it if'],
  [/\bBefore (?:you |your child )?(?:tak|us|start)\w*\b[^.?!:]{2,90}, (?:tell|ask)\b/, 'warnings', 'Before taking it']
];
/** The end of what is about this medicine. */
const GUIDE_END = /\bGeneral information about\b|\bThis (?:Medication Guide|Patient Information|leaflet) has been approved\b/i;

/** A guide for patients, cut at its own questions. Questions that are about none of the parts are left to the full label. */
export const guideParts = (guide: string, name: string, about: readonly (RegExp | null)[] = []): { part: MedicinePartId; from: string; text: string }[] => {
  const end = GUIDE_END.exec(guide)?.index ?? guide.length;
  const body = guide.slice(0, end);
  const heads = [...body.matchAll(QUESTION)].map((m) => {
    // Without a full stop between them, words before the question would be taken for a part of it.
    const late = [...m[0].matchAll(/\s(?=(?:Who|What|How|When|Where|Can|Should)\s)/g)].map((x) => x.index + 1).filter((i) => m[0].length - i > 9).pop() ?? 0;
    return { at: m.index + late, to: m.index + m[0].length, ask: m[0].slice(late) };
  });
  for (const [re, part, ask] of STATEMENTS) {
    const m = re.exec(body);
    if (m && !heads.some((h) => (part === 'avoid' ? GUIDE[1][0] : GUIDE[2][0]).test(h.ask))) heads.push({ at: m.index, to: m.index, ask });
  }
  heads.sort((x, y) => x.at - y.at);
  const out: { part: MedicinePartId; from: string; text: string }[] = [];
  heads.forEach((h, i) => {
    const part = STATEMENTS.find(([, , ask]) => ask === h.ask)?.[1] ?? GUIDE.find(([re]) => re.test(h.ask))?.[1];
    const text = body.slice(h.to, heads[i + 1]?.at ?? body.length).trim();
    // "What is a stroke?" is a question of the guide as well, and says nothing about what the medicine is for.
    if (part === 'uses' && !about.some((re) => re && new RegExp(re.source, 'i').test(h.ask))) return;
    // A list of questions at the front has nothing between them.
    if (part && text.length >= 30) out.push({ part, from: `${name}: ${h.ask}`, text });
  });
  return out;
};

// --------------------------------------------------------------- one label ---

/** Cut at the end of a sentence or a list item. */
const fit = (text: string, max: number): { lines: string[]; cut?: true } => {
  const lines = linesOf(text);
  const out: string[] = [];
  let size = 0;
  for (const line of lines) {
    if (size + line.length <= max) {
      out.push(line);
      size += line.length;
      continue;
    }
    // Within a long line, the sentences that still fit.
    let to = 0;
    for (const s of spansOf(line)) if (size + s.to <= max || (!out.length && !to)) to = s.to;
    let last = line.slice(0, to).trim();
    if (last.length > max * 1.3) last = `${last.slice(0, last.lastIndexOf(' ', max)).trim()} \u2026`;
    if (last) out.push(last);
    return { lines: out, cut: true };
  }
  return { lines: out };
};

/** Room for a boxed warning. The longest ones, of strong painkillers, are about half of it. */
const BOXED = 9_000;

/** The rows of a label's table, when it is one that can be read on a phone. */
export const tableRows = (html: unknown): string[][] | undefined => {
  if (typeof html !== 'string' || !/<t[rd]\b/i.test(html) || html.length > 60_000) return undefined;
  const rows = allElements(parsePage(html).root)
    .filter((el) => el.tag === 'tr')
    .map((tr) => tr.children.flatMap((c) => (typeof c === 'string' || !['td', 'th'].includes(c.tag) ? [] : [textOf(c, 2_000).replace(/\s+/g, ' ').trim()])))
    .map((r) => r.filter((c, i) => c || i === 0))
    .filter((r) => r.some(Boolean));
  const wide = Math.max(0, ...rows.map((r) => r.length));
  return rows.length >= 2 && rows.length <= 14 && wide >= 2 && wide <= 3 && rows.every((r) => r.every((c) => c.length <= 260)) ? rows : undefined;
};

const isoOf = (v: unknown): string | undefined => {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '');
  return m && Number(m[2]) >= 1 && Number(m[2]) <= 12 && Number(m[3]) >= 1 && Number(m[3]) <= 31 ? `${m[1]}-${m[2]}-${m[3]}` : undefined;
};
const SET_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const isSetId = (v: unknown): v is string => typeof v === 'string' && SET_ID.test(v.trim());
export const labelPage = (id: string): string => `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=${id}`;

/** "Active ingredient (in each tablet) Ibuprofen 200 mg (NSAID)*" as "Ibuprofen 200 mg". */
const AMOUNT = /([A-Za-z][A-Za-z' ,-]{2,70}?),?\s+(\d[\d.,]*\s?(?:mg|mcg|g|mL|%|units?|IU)(?:\s?\/\s?\d*\s?(?:mL|g|mg))?)(?![A-Za-z])/g;
const LEAD_WORDS = /^(?:.*\b(?:ingredients?|contains?|each|purposes?)\b\s*)/i;
export const strengthIn = (text: string): { name: string; amount: string }[] => {
  const body = text.replace(/\((?:in|per) (?:each|every)[^)]{0,60}\)/gi, ' ').replace(/^active ingredients?\s*[:.]?\s*/i, '');
  return [...body.matchAll(AMOUNT)].flatMap((m) => {
    const name = m[1].replace(LEAD_WORDS, '').trim();
    return splitIngredients(name).length ? [{ name, amount: m[2].replace(/\s+/g, ' ') }] : [];
  });
};

export interface ReadLabel {
  label: MedicineLabel;
  /** Everything to search for names, whole. */
  scan: ScanText[];
  /** All the words of its warnings, for emergency signs. */
  about: string;
  /** What the label is for, to hold against what was asked. */
  amounts: Amount[];
  form: LabelForm;
}
export interface Room { people: number; professionals: number }

const kindOf = (types: readonly string[], rec: Rec): MedicineKind | undefined => {
  const t = types.join(' ').toUpperCase();
  if (t.includes('OTC')) return 'otc';
  if (t.includes('PRESCRIPTION')) return 'rx';
  // Some labels come without the FDA's own fields. Their headings tell the two apart.
  if (rec.boxed_warning || rec.contraindications || rec.adverse_reactions) return 'rx';
  return rec.do_not_use || rec.stop_use || rec.purpose ? 'otc' : undefined;
};

/** A label record as the card uses it, or null when it has no number of its own or no words. */
export const readLabel = (raw: unknown, room: Room): ReadLabel | null => {
  if (!isRec(raw)) return null;
  const fda = isRec(raw.openfda) ? raw.openfda : {};
  const id = [raw.set_id, ...words(fda.spl_set_id)].find(isSetId)?.trim().toLowerCase();
  if (!id) return null;
  const kind = kindOf(words(fda.product_type), raw);
  const active = textsOf(raw, 'active_ingredient');
  const strengths = active.flatMap(strengthIn);
  const generic = words(fda.generic_name);
  const ingredients = [...new Set((generic.length ? generic : words(fda.substance_name)).flatMap(splitIngredients))];
  if (!ingredients.length) for (const s of strengths) for (const i of splitIngredients(s.name)) if (!ingredients.includes(i)) ingredients.push(i);
  if (!ingredients.length) return null;

  const groups = [...new Set(words(fda.pharm_class_epc).map(groupName).filter(Boolean))].slice(0, 6);
  const brand = words(fda.brand_name)[0];

  const parts = new Map<MedicinePartId, MedicineText[]>();
  const scan: ScanText[] = [];
  const add = (part: MedicinePartId, t: MedicineText) => {
    if (t.lines.length || t.rows?.length) parts.set(part, [...(parts.get(part) ?? []), t]);
  };

  if (kind !== 'otc') {
    const itself = [nameFinder([{ id, ingredients, groups, url: '', parts: [], ...(brand ? { brand } : {}) }]), groupFinder(groups)];
    for (const [field, name] of [['spl_medguide', 'Medication Guide'], ['spl_patient_package_insert', 'Patient information']] as const) {
      for (const text of textsOf(raw, field)) {
        const cuts = guideParts(text, name, itself);
        for (const c of cuts) {
          scan.push(c);
          add(c.part, { from: c.from, reader: 'people', ...fit(c.text, room.people) });
        }
      }
      // One guide is enough: the second mostly says the same.
      if ([...parts.values()].flat().length) break;
    }
  }

  const fields = kind === 'otc' ? OTC_FIELDS : RX_FIELDS;
  // The whole "Warnings" of a box may hold its smaller parts again. Those are said once, under their own headings.
  const inner = fields.filter((f) => f.field !== 'warnings').flatMap((f) => textsOf(raw, f.field)).filter((t) => t.length > 15);
  for (const f of [...fields, ...(kind === 'otc' ? [{ field: 'boxed_warning', part: 'boxed', from: 'Boxed warning', head: /^boxed warning\s*[:.]?\s*/i } as Field] : [])]) {
    for (const full of textsOf(raw, f.field)) {
      let text = full;
      if (f.field === 'warnings') for (const t of inner) text = text.replace(t, ' ');
      text = text.replace(/\s+/g, ' ').trim();
      if (f.head) text = text.replace(f.head, '').trim();
      if (text.length < 3) continue;
      scan.push({ part: f.part, from: f.from, text: f.field === 'warnings' ? text : full });
      const reader = kind === 'otc' ? 'people' : 'professionals';
      const max = reader === 'people' ? room.people : (parts.get(f.part) ?? []).some((t) => t.reader === 'people') ? Math.round(room.professionals * 0.6) : room.professionals;
      const table = raw[`${f.field}_table`];
      const rows = f.part === 'how' || f.part === 'mixing' ? tableRows(Array.isArray(table) ? table[0] : table) : undefined;
      add(f.part, { from: f.from, reader, ...fit(text, f.part === 'boxed' ? BOXED : max), ...(rows ? { rows } : {}) });
    }
  }
  for (const f of SCAN_ONLY) for (const text of textsOf(raw, f.field)) scan.push({ part: f.part, from: f.from, text });

  // Where to keep it is often one sentence among other things.
  const keepWords = (text: string): string[] => spansOf(text).map((s) => text.slice(s.from, s.to)).filter((s) => /\b(?:stor(?:e|ed|age)|refrigerat|freez|protect(?:ed)? from|room temperature|expir|discard|dispos|tamper|seal(?:ed)?\b.*\b(?:broken|missing))/i.test(s) && s.length < 500);
  if (!parts.has('storing') || kind === 'rx') {
    const other = [...textsOf(raw, 'how_supplied'), ...textsOf(raw, 'spl_unclassified_section'), ...textsOf(raw, 'other_information')];
    const lines = [...new Set(other.flatMap(keepWords))].slice(0, 5);
    if (lines.length && !(parts.get('storing') ?? []).some((t) => t.reader === 'professionals')) add('storing', { from: kind === 'otc' ? 'Other information' : 'How supplied', reader: kind === 'otc' ? 'people' : 'professionals', lines, cut: true });
  }
  if (kind === 'rx') {
    const inside = textsOf(raw, 'description').flatMap((t) => spansOf(t).map((s) => t.slice(s.from, s.to))).filter((s) => /\binactive ingredients?\b/i.test(s) && s.length < 900).slice(0, 2);
    if (inside.length) add('contents', { from: 'Description', reader: 'professionals', lines: inside, cut: true });
  }

  const limits = scan
    .filter((s) => s.part === 'how')
    .map((s) => ({ from: s.from, rows: limitsIn(s.text.replace(/^directions?\s*[:.]?\s*/i, '')) }))
    .find((l) => l.rows.length);
  // How strong it is stands in one field on a box from the shelf, and in others on a prescription label.
  const strong = [...textsOf(raw, 'dosage_forms_and_strengths'), ...textsOf(raw, 'how_supplied')];
  const amounts = (active.length ? active : strong.length ? strong : textsOf(raw, 'description')).flatMap(amountsIn);
  const form = formOf(words(fda.route), [
    ...active.map((t) => t.slice(0, 200)), ...generic, ...words(fda.brand_name),
    ...(kind === 'otc' ? [] : (textsOf(raw, 'dosage_forms_and_strengths').length ? textsOf(raw, 'dosage_forms_and_strengths') : textsOf(raw, 'how_supplied')).map((t) => t.slice(0, 600)))
  ]);
  const maker = words(fda.manufacturer_name)[0];
  const date = isoOf(raw.effective_time);
  const version = plainText(typeof raw.version === 'number' ? String(raw.version) : raw.version);
  const listed = ingredients.length === 1 ? [...new Set(textsOf(raw, 'dosage_forms_and_strengths').flatMap(amountsIn).map((a) => a.said))].slice(0, 8) : [];
  const strength = strengths.length ? strengths.slice(0, 5).map((s) => `${s.name} ${s.amount}`).join(', ') : listed.length ? `${ingredients[0].replace(/^./, (c) => c.toUpperCase())} ${listed.join(', ')}` : undefined;
  const list: MedicinePart[] = PART_IDS.flatMap((part) => {
    const texts = parts.get(part);
    return texts?.length ? [{ id: part, texts: [...texts.filter((t) => t.reader === 'people'), ...texts.filter((t) => t.reader !== 'people')] }] : [];
  });
  if (!list.length) return null;
  return {
    label: {
      id,
      ...(version ? { version } : {}),
      ...(kind ? { kind } : {}),
      ...(brand ? { brand: brand.slice(0, 120) } : {}),
      ingredients: ingredients.slice(0, 12),
      ...(strength ? { strength: strength.slice(0, 200) } : {}),
      ...(maker ? { maker: maker.slice(0, 120) } : {}),
      groups,
      ...(date ? { date } : {}),
      url: labelPage(id),
      parts: list,
      ...(form.words ? { form: form.words } : {}),
      ...(limits ? { limits } : {})
    },
    scan,
    amounts,
    form,
    about: scan.filter((s) => ['boxed', 'warnings', 'avoid', 'overdose', 'side_effects'].includes(s.part)).map((s) => s.text).join(' ')
  };
};
