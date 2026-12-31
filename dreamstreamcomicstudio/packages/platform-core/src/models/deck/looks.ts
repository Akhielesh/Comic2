/**
 * The looks a deck can wear: colours, faces, shapes and how its opening slide is set. A look changes nothing about
 * what a deck says, so the person can change it at any time and the layout runs again.
 *
 * Every pair of ink and paper here passes the reading contrast it is used at (looks.test.ts holds them to it): text
 * 4.5 to 1 or better, the first words of a slide 7 to 1, chart colours 3 to 1 against their paper.
 */
import type { FaceId } from './measure.js';

export const LOOK_IDS = ['studio', 'midnight', 'harbour', 'field', 'ledger', 'poster', 'classroom', 'playbill', 'theatre'] as const;
export type LookId = (typeof LOOK_IDS)[number];

/** `#RRGGBB`. */
export type Ink = string;

export interface Paper {
  bg: Ink;
  ink: Ink;
  /** Second words: details, labels, sources. */
  soft: Ink;
  line: Ink;
  /** A quiet field behind something. */
  panel: Ink;
  accent: Ink;
  /** The accent as words on `bg`. */
  accentInk: Ink;
  /** Words on `accent`. */
  onAccent: Ink;
}

export type Motif = 'quarters' | 'dots' | 'rings' | 'hills' | 'bars' | 'steps' | 'stripes';

export interface Look {
  id: LookId;
  /** What the person picks it by. */
  name: string;
  about: string;
  dark: boolean;
  display: { face: FaceId; bold: boolean };
  /** The display face runs wide or heavy: its sizes are scaled by this. */
  displayScale: number;
  body: FaceId;
  page: Paper;
  /** The opening, the sections, the big statements and the closing. */
  cover: Paper;
  /** Where the shapes stand on the opening: beside the title, under it, or in the corner. */
  opening: 'beside' | 'under' | 'corner';
  motif: Motif;
  motifInks: Ink[];
  /** The small mark that opens a slide's title. */
  mark: 'none' | 'bar' | 'edge';
  /** Chart colours in the order they are used. */
  series: Ink[];
}

const page = (bg: Ink, ink: Ink, soft: Ink, line: Ink, panel: Ink, accent: Ink, accentInk: Ink, onAccent: Ink): Paper => ({ bg, ink, soft, line, panel, accent, accentInk, onAccent });

export const LOOKS: Record<LookId, Look> = {
  studio: {
    id: 'studio', name: 'Studio', about: 'Clear blue, bold shapes', dark: false,
    display: { face: 'grotesk', bold: true }, displayScale: 1, body: 'plex',
    page: page('#FFFFFF', '#14171F', '#555B68', '#D9DDE6', '#F2F4F9', '#2346DE', '#2346DE', '#FFFFFF'),
    cover: page('#2142D8', '#FFFFFF', '#DCE3FF', '#5C78EC', '#1B38B8', '#FFC83D', '#FFC83D', '#14171F'),
    opening: 'beside', motif: 'quarters', motifInks: ['#FFC83D', '#FFFFFF', '#14215E', '#FF7F5C'], mark: 'none',
    series: ['#2346DE', '#E8603C', '#0B8F80', '#A97400', '#8A4FD0', '#6B7280'],
  },
  midnight: {
    id: 'midnight', name: 'Midnight', about: 'Dark, with cool light', dark: true,
    display: { face: 'grotesk', bold: true }, displayScale: 1, body: 'plex',
    page: page('#0F141C', '#F2F5F9', '#A9B4C4', '#2C3747', '#19212D', '#5CC8FF', '#5CC8FF', '#06151F'),
    cover: page('#0A0E14', '#F2F5F9', '#A9B4C4', '#2C3747', '#19212D', '#5CC8FF', '#5CC8FF', '#06151F'),
    opening: 'corner', motif: 'dots', motifInks: ['#5CC8FF', '#2F7FB0', '#1D4763', '#F5B85A'], mark: 'none',
    series: ['#5CC8FF', '#F5B85A', '#6FD9A8', '#FF8FA3', '#B9A5FF', '#8695A8'],
  },
  harbour: {
    id: 'harbour', name: 'Harbour', about: 'Sea blues and a low sun', dark: false,
    display: { face: 'plex', bold: true }, displayScale: 1.02, body: 'plex',
    page: page('#F3F8FB', '#0D2A3E', '#45606F', '#C5D8E2', '#E2EEF4', '#0A6A92', '#0A6A92', '#FFFFFF'),
    cover: page('#0D2A3E', '#F4FAFD', '#B4CEDB', '#2A4B62', '#153A54', '#FFB35C', '#FFB35C', '#2A1602'),
    opening: 'beside', motif: 'rings', motifInks: ['#FFB35C', '#E8833A', '#3B9CC0', '#0A6A92'], mark: 'none',
    series: ['#0A6A92', '#D46A1F', '#24856F', '#7A6BB8', '#8F7420', '#66808F'],
  },
  field: {
    id: 'field', name: 'Field', about: 'Greens, open and calm', dark: false,
    display: { face: 'atkinson', bold: true }, displayScale: 0.98, body: 'atkinson',
    page: page('#FAFCF5', '#1D2A19', '#53604D', '#D3DDC8', '#EAF1DF', '#2E7136', '#2E7136', '#FFFFFF'),
    cover: page('#1F4A28', '#F6FBEF', '#C5DBBE', '#3C6B45', '#2B5C35', '#F2C14E', '#F2C14E', '#26200A'),
    opening: 'under', motif: 'hills', motifInks: ['#2E7136', '#7FA650', '#F2C14E', '#133A1C'], mark: 'none',
    series: ['#2E7136', '#C06A00', '#3E7FA8', '#A5533B', '#6E8A24', '#6F7868'],
  },
  ledger: {
    id: 'ledger', name: 'Ledger', about: 'White, exact, quiet', dark: false,
    display: { face: 'plex', bold: true }, displayScale: 1, body: 'plex',
    page: page('#FFFFFF', '#101820', '#54606A', '#D0D7DC', '#F3F6F6', '#0B6B55', '#0B6B55', '#FFFFFF'),
    cover: page('#F3F6F5', '#101820', '#4C5862', '#C9D3D1', '#E3EAE8', '#0B6B55', '#0B6B55', '#FFFFFF'),
    opening: 'beside', motif: 'steps', motifInks: ['#0B6B55', '#8CC7B5', '#101820', '#C9D3D1'], mark: 'bar',
    series: ['#0B6B55', '#C0671C', '#3A6BB0', '#8E5A9B', '#877A14', '#6F7C85'],
  },
  poster: {
    id: 'poster', name: 'Poster', about: 'Black on yellow, loud', dark: false,
    display: { face: 'dela', bold: false }, displayScale: 0.78, body: 'grotesk',
    page: page('#FFFFFF', '#121212', '#4B4B4B', '#C9C9C9', '#FFF4B8', '#121212', '#121212', '#FFD60A'),
    cover: page('#FFD60A', '#121212', '#3A3310', '#E0B800', '#F2C800', '#D7003A', '#A8002D', '#FFFFFF'),
    opening: 'corner', motif: 'stripes', motifInks: ['#121212', '#D7003A', '#FFFFFF', '#121212'], mark: 'edge',
    series: ['#121212', '#D7003A', '#A97A00', '#3C6C94', '#7A7A7A', '#A64B00'],
  },
  classroom: {
    id: 'classroom', name: 'Classroom', about: 'Round and friendly', dark: false,
    display: { face: 'fredoka', bold: true }, displayScale: 1.05, body: 'atkinson',
    page: page('#FFFFFF', '#1F2D46', '#52607A', '#D5E1EE', '#ECF6F8', '#00788A', '#00788A', '#FFFFFF'),
    cover: page('#006170', '#FFFFFF', '#D3F1F4', '#2E8A98', '#00505D', '#FFD166', '#FFD166', '#33260A'),
    opening: 'beside', motif: 'dots', motifInks: ['#FFD166', '#F2637E', '#FFFFFF', '#004B59'], mark: 'none',
    series: ['#00788A', '#D9365A', '#9A7300', '#5361BE', '#2F8A48', '#6D7B90'],
  },
  playbill: {
    id: 'playbill', name: 'Playbill', about: 'Slab letters, deep red', dark: false,
    display: { face: 'ultra', bold: false }, displayScale: 0.8, body: 'plex',
    page: page('#FFFBFA', '#2B1318', '#6A5358', '#E4D3D4', '#F8EBEA', '#9E1B32', '#9E1B32', '#FFFFFF'),
    cover: page('#6B1226', '#FFF5F2', '#F0CBCB', '#8E3145', '#5A0D1E', '#F5B98E', '#F5B98E', '#3A1206'),
    opening: 'under', motif: 'bars', motifInks: ['#F5B98E', '#C9384F', '#8E2239', '#FFF5F2'], mark: 'none',
    series: ['#9E1B32', '#B8672A', '#33616C', '#7D5A86', '#857022', '#84706F'],
  },
  theatre: {
    id: 'theatre', name: 'Theatre', about: 'Dark, with warm light', dark: true,
    display: { face: 'grotesk', bold: true }, displayScale: 1, body: 'plex',
    page: page('#1D1427', '#FBF6FF', '#C4B6D2', '#3E2F4F', '#2A1E38', '#FF9F6B', '#FF9F6B', '#2B1004'),
    cover: page('#150D1E', '#FBF6FF', '#C4B6D2', '#3E2F4F', '#2A1E38', '#FF9F6B', '#FF9F6B', '#2B1004'),
    opening: 'corner', motif: 'rings', motifInks: ['#FF9F6B', '#E0608F', '#8A4C9E', '#3E2F4F'], mark: 'none',
    series: ['#FF9F6B', '#E878B4', '#9C8CFF', '#6FD3C7', '#F6D06F', '#A393B5'],
  },
};

/** `a` moved toward `b` by `t` (0 to 1). */
export const mixInk = (a: Ink, b: Ink, t: number): Ink => {
  let out = '#';
  for (let i = 1; i < 7; i += 2) {
    const v = Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t);
    out += `0${v.toString(16)}`.slice(-2);
  }
  return out.toUpperCase();
};

export const isLookId = (v: unknown): v is LookId => typeof v === 'string' && (LOOK_IDS as readonly string[]).indexOf(v) !== -1;

/** Words that say what a deck is about, and the look that suits it. The first list with the most hits wins. */
const SUITS: [LookId, RegExp][] = [
  ['classroom', /\b(lesson|school|pupil|student|kids?|child(?:ren)?|class(?:room)?|teach\w*|learn\w*|homework|curriculum|grammar|alphabet|workshop)\b/gi],
  ['field', /\b(climate|forest\w*|farm\w*|soil|garden\w*|plant\w*|food|nature|wildlife|bees?|recycl\w*|sustainab\w*|emission\w*|biodivers\w*|health|nutrition|agricultur\w*)\b/gi],
  ['harbour', /\b(sea|ocean|coast\w*|harbou?r|port|ship\w*|boat\w*|travel|trip|island\w*|water|fish\w*|wind|city|cities|transport|tram|rail\w*|beach)\b/gi],
  ['ledger', /\b(budget\w*|finance|financial|revenue|quarter\w*|q[1-4]|audit|tax\w*|legal|policy|compliance|report|board|invest\w*|insurance|bank\w*|costs?|procurement|governance)\b/gi],
  ['midnight', /\b(software|cloud|security|data|network|api|robot\w*|engineer\w*|space|chip\w*|code|platform|server\w*|cyber\w*|quantum|automation|machine learning)\b/gi],
  ['theatre', /\b(film|cinema|music|concert|game|games|gaming|festival|night|stage|album|series|season|theatre|theater|story|comic\w*)\b/gi],
  ['playbill', /\b(histor\w*|museum|restaurant|wine|coffee|heritage|century|war|empire|menu|chocolate|opera|literature|novel|book)\b/gi],
  ['poster', /\b(campaign|protest|launch|sports?|football|race|event|rally|brand|advert\w*|slogan|street|fashion|skate\w*)\b/gi],
  ['studio', /\b(product|strategy|pitch|startup|plan|roadmap|design|team|project|proposal|marketing|customers?|market)\b/gi],
];

/** A look that suits the words of a deck; `studio` when they say nothing. */
export const lookFor = (words: string): LookId => {
  let best: LookId = 'studio';
  let most = 0;
  SUITS.forEach(([id, re]) => {
    const n = (words.match(re) || []).length;
    if (n > most) {
      most = n;
      best = id;
    }
  });
  return best;
};
