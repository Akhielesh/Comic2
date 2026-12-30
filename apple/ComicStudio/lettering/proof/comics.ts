// Made-up comics that between them use every way the web letters a page. No real person's comic is in here.

import { createEmptyDoc, type Balloon, type ComicDoc, type Line, type Page } from '../../../../dreamstreamcomicstudio/shared/comic/doc';
import {
  BASE_LETTERING_PRESET_IDS, BORDER_STYLES, BUBBLE_SHAPES, DRAWN_PRO_SFX_EFFECTS, PRO_BUBBLE_SHAPES, PRO_LETTERING_PRESET_IDS,
  SFX_EFFECTS, TAIL_STYLES, WARP_STYLES
} from '../../../../dreamstreamcomicstudio/shared/comic/lettering/style';
import { MASTHEAD_PRESET_IDS } from '../../../../dreamstreamcomicstudio/shared/comic/lettering/masthead';
import { PRO_FONT_IDS } from '../../../../dreamstreamcomicstudio/shared/comic/lettering/proFonts';
import { FONT_IDS } from '../../../../dreamstreamcomicstudio/shared/comic/lettering/style';

export interface Case {
  name: string;
  doc: ComicDoc;
  /** 'cover' or a page's id. */
  page: string;
  language: string;
  /** The picture's shape, and the page's width on screen. */
  aspect: number;
  shown: number;
}

const W = 1000;
const H = 1500;
type Styled = Record<string, unknown>;
interface Said {
  kind?: Line['kind'];
  text: string;
  by?: string;
  style?: Styled;
  lang?: string;
  at?: Partial<Balloon>;
}

const page = (id: string, said: Said[], columns = 2, place = true): Page => {
  const rows = Math.ceil(said.length / columns);
  const lines = said.map((s, i): Line => ({
    id: `${id}_l${i}`, kind: s.kind ?? 'speech', text: s.text, ...(s.by === '' ? {} : { speakerId: s.by ?? (i % 2 ? 'ch_b' : 'ch_a') }),
    ...(s.style ? { style: s.style as Line['style'] } : {}), ...(s.lang ? { lang: s.lang } : {})
  }));
  const balloons = said.map((s, i): Balloon => {
    const column = i % columns;
    const row = Math.floor(i / columns);
    const x = (column + 0.12) / columns;
    const y = (row + 0.12) / rows;
    return { lineId: `${id}_l${i}`, x, y, w: 0.72 / columns, tailX: x + 0.5 / columns, tailY: Math.min(0.98, y + 0.72 / rows), pinned: true, ...s.at };
  });
  return {
    id, n: 1, summary: '', layout: '',
    panels: [0, 1].map((n) => ({
      id: `${id}_p${n}`, n: n + 1, size: 'wide' as const, shot: 'medium' as const, action: '', castIds: ['ch_a', 'ch_b'],
      lines: place ? (n === 0 ? lines : []) : lines.filter((_, i) => i % 2 === n)
    })),
    render: { status: 'ready', history: [], asset: { path: 'made-up/page.png', source: 'generated', at: 0, w: W, h: H } },
    balloons: place ? balloons : []
  };
};

const comic = (said: Said[], change?: (doc: ComicDoc) => void, columns?: number, place?: boolean): ComicDoc => {
  const doc = createEmptyDoc('made-up', 'The Paper Lighthouse', 0);
  doc.brief = { title: 'The Paper Lighthouse', notes: [] };
  doc.format.lettering = 'overlay';
  doc.pages = [page('p1', said, columns, place)];
  change?.(doc);
  return doc;
};

const each = <T extends string>(all: readonly T[], make: (one: T, i: number) => Said): Said[] => all.map(make);

const kinds: Said[] = [
  { kind: 'caption', text: 'Night on the paper sea.', by: '' },
  { text: 'Did you hear the lamp? It hums when the tide is near.' },
  { kind: 'thought', text: 'He never listens to lamps.' },
  { kind: 'whisper', text: 'Quiet now… it knows our names.' },
  { kind: 'shout', text: 'Row! Row for the light!' },
  { kind: 'sfx', text: 'KRAKOOM', by: '' }
];

const arabic = ['الليلة على البحر الورقي.', 'هل سمعت المصباح؟ إنه يهمس حين يقترب المد.', 'لا يستمع أبدًا إلى المصابيح.', 'اهدأ الآن… إنه يعرف أسماءنا.', 'جدّف! جدّف نحو الضوء!', 'بوم'];
const urdu = ['کاغذی سمندر پر رات۔', 'کیا تم نے چراغ سنا؟ جوار آئے تو یہ گنگناتا ہے۔', 'وہ کبھی چراغوں کی نہیں سنتا۔', 'خاموش… یہ ہمارے نام جانتا ہے۔', 'چلاؤ! روشنی کی طرف!', 'دھماکہ'];
const hindi = ['काग़ज़ के समुद्र पर रात।', 'क्या तुमने दीपक सुना? ज्वार पास हो तो वह गुनगुनाता है।', 'वह दीपकों की कभी नहीं सुनता।', 'चुप… उसे हमारे नाम पता हैं।', 'चप्पू चलाओ! रोशनी की ओर!', 'धड़ाम'];
const japanese = ['紙の海の夜。', 'ランプの音が聞こえた？潮が近いと、うなるんだよ。', '彼はランプの話を聞かない。', 'しーっ……名前を知られている。', 'こげ！光へ向かってこげ！', 'ドーン'];
const telugu = ['కాగితపు సముద్రం మీద రాత్రి.', 'దీపం విన్నావా? ఆటుపోటు దగ్గరైతే అది గుసగుసలాడుతుంది.', 'అతను దీపాల మాట వినడు.', 'నిశ్శబ్దం… దానికి మన పేర్లు తెలుసు.', 'తెడ్డు వేయి! వెలుగు వైపు!', 'ధన్'];

const translated = (language: string, words: string[], change?: (doc: ComicDoc) => void) =>
  comic(kinds, (doc) => {
    const said = (text: string) => ({ text, status: 'reviewed' as const, sourceHash: '', at: 0 });
    doc.cover.title = 'The Paper Lighthouse';
    doc.i18n = {
      editions: {
        [language]: {
          lang: language, register: 'everyday',
          lines: Object.fromEntries(words.map((text, i) => [`p1_l${i}`, said(text)])),
          cover: { title: said(words[0]), tagline: said(words[3]) },
          balloons: { p1_l1: { x: 0.5, w: 0.44, fontScale: 1.1 } }
        }
      },
      glossary: [], published: []
    } as unknown as ComicDoc['i18n'];
    change?.(doc);
  });

const cover = (preset: string, extra: (doc: ComicDoc) => void = () => {}): ComicDoc =>
  comic(kinds, (doc) => {
    doc.cover = {
      title: 'The Paper Lighthouse', tagline: 'A story that folds', lettering: 'overlay', titleStyle: { preset } as ComicDoc['cover']['titleStyle'],
      render: { status: 'ready', history: [], asset: { path: 'made-up/cover.png', source: 'generated', at: 0, w: W, h: H } }
    };
    extra(doc);
  });

export function cases(): Case[] {
  const out: Case[] = [];
  const add = (name: string, doc: ComicDoc, more: Partial<Case> = {}) => out.push({ name, doc, page: 'p1', language: 'en', aspect: W / H, shown: 390, ...more });

  add('kinds', comic(kinds));
  add('kinds-placed-by-the-engine', comic(kinds, undefined, 2, false));
  add('kinds-wide-window', comic(kinds), { shown: 1024 });
  add('kinds-other-shape', comic(kinds), { aspect: 1.4 });
  for (const [i, part] of [BUBBLE_SHAPES.slice(0, 8), BUBBLE_SHAPES.slice(8), PRO_BUBBLE_SHAPES].entries())
    add(`shapes-${i + 1}`, comic(each(part as readonly string[], (shape) => ({ text: `A ${shape} balloon, folded twice.`, style: { shape } }))));
  add('tails', comic(each(TAIL_STYLES, (tail, i) => ({ text: `Tail: ${tail}`, style: { tail, tailWidth: 0.6 + i * 0.22 } }))));
  add('borders', comic(each(BORDER_STYLES, (borderStyle, i) => ({ text: `Border: ${borderStyle}`, style: { borderStyle, borderWidth: 1 + i * 0.5, border: '#8a1c3acc' } }))));
  add('see-through', comic(each(['oval', 'cloud', 'burst', 'scroll', 'ribbon', 'telepathic', 'none', 'note'], (shape, i) => ({
    text: 'You can see the art through this one.', kind: i % 3 === 1 ? 'thought' : 'speech',
    style: { shape, fill: i % 2 ? '#fff59d80' : '#ffffff99', border: '#1d355780', textColor: '#111111cc' }
  }))));
  add('sound-effects', comic(each(SFX_EFFECTS, (sfxEffect, i) => ({ kind: 'sfx', by: '', text: ['CRASH', 'WHOOSH', 'THUD', 'ZING', 'KABOOM', 'POP'][i], style: { sfxEffect, arc: i % 2 ? 0.7 : -0.6, rotate: -20 + i * 8 } }))));
  add('sound-effects-pro', comic(each(DRAWN_PRO_SFX_EFFECTS, (sfxEffect, i) => ({ kind: 'sfx', by: '', text: ['CRASH', 'WHOOSH', 'THUD', 'SHATTER', 'KABOOM'][i], style: { sfxEffect, rotate: 12 - i * 6, textStroke: { color: '#111111', width: 0.1 } } }))));
  add('warps', comic(each(WARP_STYLES, (warp, i) => ({ text: `Words that ${warp === 'none' ? 'stay' : warp}`, style: { warp, warpAmount: i % 2 ? 0.8 : -0.8, shape: 'none', sizeScale: 1.8, textStroke: { color: '#ffffff', width: 0.12 } } }))));
  add('styled-words', comic([
    { text: 'Red into gold', style: { fillGradient: { from: '#d7263d', to: '#f7b801', angle: 0 }, sizeScale: 2 } },
    { text: 'And down', style: { fillGradient: { from: '#1b998b', to: '#2d308080', angle: 70 }, sizeScale: 2, strokes: [{ color: '#ffffff', w: 0.1 }, { color: '#111111', w: 0.2 }] } },
    { text: 'A soft glow', style: { glow: { color: '#00e5ff', size: 0.4 }, shape: 'none', textColor: '#ffffff', sizeScale: 2 } },
    { text: 'Shadowed', style: { shadow: { color: '#00000066', dx: 0.12, dy: 0.12 }, sizeScale: 2 } },
    { text: 'Spaced out words, aligned left on purpose', style: { letterSpacing: 0.18, align: 'left' } },
    { text: 'Aligned right, in italics, and lower case', style: { align: 'right', italic: true, textCase: 'lower' } },
    { text: 'Outlined softly', style: { textStroke: { color: '#ffffff88', width: 0.25 }, shape: 'none', sizeScale: 2, rotate: 14 } },
    { text: 'Leaning, in a face with no italics', style: { font: 'bangers', italic: true, rotate: -12 }, at: { rot: 9 } }
  ]));
  add('joined', comic([
    { text: 'First I said this,', by: 'ch_a', at: { x: 0.08, y: 0.06, w: 0.36 } },
    { text: 'and then, after a breath, this,', by: 'ch_a', at: { x: 0.34, y: 0.17, w: 0.36, linkTo: 'p1_l0', tailX: undefined, tailY: undefined } },
    { text: 'and at last this.', by: 'ch_a', at: { x: 0.1, y: 0.3, w: 0.34, linkTo: 'p1_l1', tailX: 0.5, tailY: 0.45 } },
    { text: 'See-through,', by: 'ch_b', style: { fill: '#ffd1dc80', border: '#c2185b99' }, at: { x: 0.1, y: 0.6, w: 0.34 } },
    { text: 'and joined all the same.', by: 'ch_b', style: { fill: '#ffd1dc80', border: '#c2185b99' }, at: { x: 0.32, y: 0.68, w: 0.4, linkTo: 'p1_l3', tailX: 0.8, tailY: 0.9 } },
    { text: 'Fat tail', style: { tailWidth: 2, tail: 'curved' }, at: { x: 0.62, y: 0.44, w: 0.24, tailX: 0.95, tailY: 0.6, rot: -14 } }
  ]));
  add('over-each-other', comic(kinds.map((s, i) => ({ ...s, at: { x: 0.2 + i * 0.05, y: 0.2 + i * 0.07, w: 0.4, z: -i } }))));
  add('awkward-words', comic([
    { text: 'Tabs\tand\nnew lines, “quotes” & <angles>' }, { text: 'Naïve façade — œuvre, Łódź, İstanbul, €5…' }, { text: 'Wave 👋🏽 and fold 📄' },
    { text: 'Antidisestablishmentarianism-Donaudampfschifffahrtsgesellschaft' }, { text: '   ' }, { text: '!!' }, { kind: 'sfx', text: 'ÅAARGH', by: '' }, { text: 'שלום, mixed with English' }
  ]));

  for (const presetId of [...BASE_LETTERING_PRESET_IDS, ...PRO_LETTERING_PRESET_IDS])
    add(`look-${presetId}`, comic(kinds, (doc) => { doc.letterStyle = { presetId } as ComicDoc['letterStyle']; }));
  const latin = [...FONT_IDS.filter((id) => !id.startsWith('noto')), ...PRO_FONT_IDS];
  for (let i = 0; i < latin.length; i += 14)
    add(`faces-${i / 14 + 1}`, comic(each(latin.slice(i, i + 14), (font, n) => ({ text: `${font}: Fold it, AVA, quickly!`, style: { font, textCase: 'as_typed', weight: [400, 700, 900][n % 3], italic: n % 4 === 1 } }))));

  for (const [language, words] of Object.entries({ ar: arabic, ur: urdu, hi: hindi, ja: japanese, te: telugu })) {
    add(`words-${language}`, translated(language, words), { language });
    add(`cover-${language}`, translated(language, words, (doc) => { const made = cover('poster').cover; doc.cover = { ...made, titleStyle: { preset: 'poster' } as ComicDoc['cover']['titleStyle'] }; }), { language, page: 'cover' });
  }
  add('words-ja-manga', translated('ja', japanese, (doc) => { doc.format.readingDirection = 'rtl'; doc.letterStyle = { presetId: 'manga' }; }), { language: 'ja' });
  add('language-that-is-not-there', translated('hi', hindi), { language: 'fr' });

  for (const preset of MASTHEAD_PRESET_IDS) add(`cover-${preset}`, cover(preset), { page: 'cover' });
  add('cover-extras', cover('kicker', (doc) => { doc.cover.kicker = 'Folded stories'; doc.cover.badge = { kind: 'text', text: 'No. 2' }; }), { page: 'cover' });
  add('painted-cover-extras', cover('classic', (doc) => { doc.cover.lettering = 'in_art'; doc.cover.kicker = 'Folded stories'; doc.cover.badge = { kind: 'text', text: 'No. 2' }; }), { page: 'cover' });
  return out;
}
