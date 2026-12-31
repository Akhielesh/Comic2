// The official recall systems the check asks: what each one covers, where its own page is, and what is not covered at
// all. The words here are the ones people read, so a source that did not answer is always named the same way.

import type { RecallArea, RecallKind, RecallSourceId, RecallThing } from '../../apiTypes.js';
import { alsoOf, isCosmetic, isMeat, isPetFood, isVehiclePart, kindOf } from './match.js';

export interface RecallSourceInfo {
  id: RecallSourceId;
  area: RecallArea;
  /** The agency, as people know it. */
  name: string;
  /** In a list of several. */
  short: string;
  /** What it answers for: "US household goods". */
  covers: string;
  /** Its own page for people. */
  page: string;
  /** The line its data is shown with, where the licence asks for one. */
  credit: string;
}

const list: RecallSourceInfo[] = [
  { id: 'cpsc', area: 'US', name: 'Consumer Product Safety Commission', short: 'CPSC', covers: 'US household goods', page: 'https://www.cpsc.gov/Recalls', credit: 'US Consumer Product Safety Commission' },
  { id: 'nhtsa', area: 'US', name: 'National Highway Traffic Safety Administration', short: 'NHTSA', covers: 'US vehicles', page: 'https://www.nhtsa.gov/recalls', credit: 'National Highway Traffic Safety Administration' },
  { id: 'fda_food', area: 'US', name: 'Food and Drug Administration', short: 'FDA', covers: 'US food', page: 'https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts', credit: 'Data provided by the U.S. Food and Drug Administration (open.fda.gov)' },
  { id: 'fda_drug', area: 'US', name: 'Food and Drug Administration', short: 'FDA', covers: 'US medicines', page: 'https://www.fda.gov/drugs/drug-safety-and-availability/drug-recalls', credit: 'Data provided by the U.S. Food and Drug Administration (open.fda.gov)' },
  { id: 'fda_device', area: 'US', name: 'Food and Drug Administration', short: 'FDA', covers: 'US medical devices', page: 'https://www.fda.gov/medical-devices/medical-device-safety/medical-device-recalls-and-early-alerts', credit: 'Data provided by the U.S. Food and Drug Administration (open.fda.gov)' },
  { id: 'fsis', area: 'US', name: 'USDA Food Safety and Inspection Service', short: 'USDA', covers: 'US meat, poultry and eggs', page: 'https://www.fsis.usda.gov/recalls', credit: 'USDA Food Safety and Inspection Service' },
  { id: 'safety_gate', area: 'EU', name: 'Safety Gate, European Commission', short: 'EU Safety Gate', covers: 'EU goods and vehicles', page: 'https://ec.europa.eu/safety-gate-alerts/screen/webReport', credit: 'Safety Gate, European Commission' },
  { id: 'fsa', area: 'UK', name: 'Food Standards Agency', short: 'UK Food Standards Agency', covers: 'UK food', page: 'https://www.food.gov.uk/news-alerts/search/alerts', credit: 'Contains Food Standards Agency data under the Open Government Licence v3.0' }
];
export const RECALL_SOURCES = Object.fromEntries(list.map((s) => [s.id, s])) as Record<RecallSourceId, RecallSourceInfo>;
export const RECALL_AREAS: readonly RecallArea[] = ['US', 'EU', 'UK'];
export const AREA_NAMES: Record<RecallArea, string> = { US: 'United States', EU: 'European Union', UK: 'United Kingdom' };

/** "EU goods (EU Safety Gate)" says it twice, so a source that names its place in its own name leaves it out. */
export const coversWords = (id: RecallSourceId): string => `${RECALL_SOURCES[id].covers} (${RECALL_SOURCES[id].short.replace(/^(?:EU|UK) /, '')})`;

/** The systems that fit a thing, in the areas asked for. A thing that may be of two kinds is looked up as both. */
export const sourcesFor = (thing: RecallThing, areas: readonly RecallArea[]): RecallSourceId[] => [
  ...new Set([kindOf(thing), ...alsoOf(thing)].flatMap((kind) => sourcesOfKind(thing, kind, areas)))
];
const sourcesOfKind = (thing: RecallThing, kind: RecallKind, areas: readonly RecallArea[]): RecallSourceId[] => {
  const out: RecallSourceId[] = [];
  if (areas.includes('US')) {
    if (kind === 'vehicle') out.push('nhtsa');
    else if (kind === 'food') out.push('fda_food', ...(isMeat(thing) ? (['fsis'] as const) : []));
    else if (kind === 'medicine') out.push('fda_drug');
    else if (kind === 'device') out.push('fda_device');
    else if (!isVehiclePart(thing) && !isCosmetic(thing)) out.push('cpsc');
  }
  if (areas.includes('EU') && (kind === 'product' || kind === 'vehicle')) out.push('safety_gate');
  if (areas.includes('UK') && kind === 'food') out.push('fsa');
  return out;
};

export interface RecallGap { words: string; url: string; link: string }

/** What nobody here can answer for this thing, and the official page that can. Never left out: silence would read as "none". */
export const gapsFor = (thing: RecallThing, areas: readonly RecallArea[]): RecallGap[] => {
  const kinds = [kindOf(thing), ...alsoOf(thing)];
  const out: RecallGap[] = [];
  if (areas.includes('US') && kinds.includes('product') && isCosmetic(thing)) out.push({ words: 'US creams and make-up were not checked: their recalls are only on the agency\'s own page.', url: 'https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts', link: 'Look it up at the FDA' });
  if (areas.includes('US') && isPetFood(thing)) out.push({ words: 'US pet food was not checked in full: its recalls are on a page of their own.', url: 'https://www.fda.gov/animal-veterinary/safety-health/recalls-withdrawals', link: 'Look it up at the FDA' });
  if (areas.includes('US') && isVehiclePart(thing)) out.push({ words: 'US car seats and tires were not checked: their agency answers for whole vehicles only.', url: 'https://www.nhtsa.gov/recalls', link: 'Look it up at NHTSA' });
  if (areas.includes('UK')) {
    if (kinds.includes('product')) out.push({ words: 'UK household goods were not checked.', url: 'https://www.gov.uk/product-safety-alerts-reports-recalls', link: 'See the UK list' });
    if (kinds.includes('vehicle')) out.push({ words: 'UK vehicles were not checked.', url: 'https://www.gov.uk/check-vehicle-recall', link: 'Check a UK vehicle' });
    if (kinds.some((k) => k === 'medicine' || k === 'device')) out.push({ words: 'UK medicines and devices were not checked.', url: 'https://www.gov.uk/drug-device-alerts', link: 'See the UK alerts' });
  }
  if (areas.includes('EU')) {
    if (kinds.includes('food')) out.push({ words: 'EU food was not checked.', url: 'https://webgate.ec.europa.eu/rasff-window/screen/search', link: 'See the EU food alerts' });
    if (kinds.some((k) => k === 'medicine' || k === 'device')) out.push({ words: 'EU medicines and devices were not checked: each country keeps its own list.', url: 'https://www.ema.europa.eu/en/partners-networks/eu-partners/eu-member-states/national-competent-authorities-human', link: 'Find your national agency' });
  }
  return out;
};

const EU = new Set('AT BE BG HR CY CZ DK EE FI FR DE GR EL HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE NO IS LI'.split(' '));
/** The area a country's own systems are in. Null for a country none of them answers for. */
export const areaOf = (country: string | undefined): RecallArea | null => {
  const c = (country ?? '').trim().toUpperCase();
  if (!c) return null;
  if (c === 'EU' || c === 'EUROPE' || c === 'EUROPEAN UNION' || EU.has(c)) return 'EU';
  if (['US', 'USA', 'UNITED STATES', 'UNITED STATES OF AMERICA', 'PR'].includes(c)) return 'US';
  if (['UK', 'GB', 'GBR', 'UNITED KINGDOM', 'GREAT BRITAIN', 'ENGLAND', 'SCOTLAND', 'WALES', 'NORTHERN IRELAND'].includes(c)) return 'UK';
  return null;
};
