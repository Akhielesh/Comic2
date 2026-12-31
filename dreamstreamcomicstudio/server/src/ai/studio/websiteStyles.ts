// The looks a chat-built web page can take. Colours, sizes and shapes are adapted from the design systems of
// nexu-io/open-design at aab2390249f4 (design-systems/<source>/tokens.css, Apache-2.0).
// Modified by DreamStream: trimmed to the values a page uses, sizes made fluid, fonts swapped for ones a browser can
// load, new names, and the colours that failed 4.5:1 darkened (websiteStyles.test.ts holds every pair).
// Attribution and licence: docs/chat/CREDITS-OPEN-DESIGN.md.

export interface WebsiteStyle {
  id: string;
  /** The name a person can ask for. */
  name: string;
  /** The open-design package it comes from. */
  source: string;
  mood: string;
  /** Words for this look: they also choose it when a finished page should look different. */
  looks: string[];
  /** Kinds of page it suits: they choose it for a new page only. */
  topics: string[];
  /** The `family=` part of the one Google Fonts request the page makes. */
  fonts: string;
  display: string;
  body: string;
  bg: string;
  surface: string;
  tint: string;
  fg: string;
  fg2: string;
  muted: string;
  border: string;
  accent: string;
  onAccent: string;
  /** Base, section heading and largest size in px. */
  sizes: [number, number, number];
  leading: number;
  tightLeading: number;
  tracking: string;
  radius: [number, number];
  shadow: string;
  sectionY: [number, number];
  container: number;
}

const SANS = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const SERIF = 'Georgia, "Times New Roman", serif';

export const WEBSITE_STYLES: readonly WebsiteStyle[] = [
  {
    id: 'clear', name: 'Clear', source: 'default', mood: 'calm, exact, quietly confident; a product that explains itself',
    looks: ['clean', 'modern', 'simple', 'neutral'], topics: ['product', 'saas', 'app', 'software', 'startup', 'tool', 'platform'],
    fonts: 'Inter:wght@400;500;600;700', display: `"Inter", ${SANS}`, body: `"Inter", ${SANS}`,
    bg: '#fafafa', surface: '#ffffff', tint: '#f1f3f6', fg: '#111111', fg2: '#333333', muted: '#6b6b6b', border: '#e5e5e5', accent: '#2a66dc', onAccent: '#ffffff',
    sizes: [16, 32, 64], leading: 1.55, tightLeading: 1.1, tracking: '-0.02em', radius: [12, 16], shadow: '0 2px 8px rgba(17, 17, 17, 0.08)', sectionY: [48, 88], container: 1160
  },
  {
    id: 'minimal', name: 'Minimal', source: 'minimal', mood: 'white space, black type, hairlines; the work does the talking',
    looks: ['minimal', 'minimalist', 'stark', 'monochrome', 'black and white'], topics: ['portfolio', 'designer', 'photographer', 'photography', 'architect', 'architecture', 'agency'],
    fonts: 'Geist:wght@400;500;600;700', display: `"Geist", ${SANS}`, body: `"Geist", ${SANS}`,
    bg: '#ffffff', surface: '#fafafa', tint: '#f5f5f5', fg: '#111111', fg2: '#3a3a3a', muted: '#6f6f6f', border: '#e2e2e2', accent: '#111111', onAccent: '#ffffff',
    sizes: [16, 32, 64], leading: 1.55, tightLeading: 1.08, tracking: '-0.02em', radius: [4, 8], shadow: '0 12px 30px rgba(0, 0, 0, 0.08)', sectionY: [56, 112], container: 1120
  },
  {
    id: 'mono', name: 'Mono', source: 'mono', mood: 'typewriter-plain, dense and exact; a working notebook',
    looks: ['monospace', 'terminal', 'technical', 'code-like', 'plain'], topics: ['developer', 'engineer', 'programmer', 'open source', 'documentation', 'docs', 'hacker', 'resume', 'cv'],
    fonts: 'IBM+Plex+Mono:wght@400;500;600', display: '"IBM Plex Mono", ui-monospace, Menlo, monospace', body: '"IBM Plex Mono", ui-monospace, Menlo, monospace',
    bg: '#ffffff', surface: '#f7f7f7', tint: '#eeeeee', fg: '#111111', fg2: '#3a3a3a', muted: '#6a6a6a', border: '#d9d9d9', accent: '#111111', onAccent: '#ffffff',
    sizes: [15, 28, 52], leading: 1.6, tightLeading: 1.12, tracking: '-0.03em', radius: [4, 8], shadow: '0 16px 40px rgba(0, 0, 0, 0.10)', sectionY: [44, 80], container: 1080
  },
  {
    id: 'corporate', name: 'Corporate', source: 'professional', mood: 'cool, orderly, dependable; plain answers and clear next steps',
    looks: ['corporate', 'professional', 'trustworthy', 'business-like'], topics: ['clinic', 'dentist', 'doctor', 'law', 'lawyer', 'accountant', 'consultant', 'consulting', 'insurance', 'bank', 'finance', 'b2b', 'plumber', 'electrician', 'cleaning', 'repair'],
    fonts: 'Public+Sans:wght@400;500;600;700', display: `"Public Sans", ${SANS}`, body: `"Public Sans", ${SANS}`,
    bg: '#f5f8ff', surface: '#ffffff', tint: '#eaf1ff', fg: '#101828', fg2: '#344054', muted: '#5f697e', border: '#d7e0ef', accent: '#2563eb', onAccent: '#ffffff',
    sizes: [16, 36, 68], leading: 1.55, tightLeading: 1.08, tracking: '-0.025em', radius: [14, 20], shadow: '0 20px 52px rgba(16, 24, 40, 0.11)', sectionY: [48, 96], container: 1180
  },
  {
    id: 'news', name: 'News', source: 'publication', mood: 'a front page: heavy headlines, ruled columns, one red signal',
    looks: ['newspaper', 'press', 'headline'], topics: ['news', 'magazine', 'journalism', 'newsletter', 'publication', 'politics', 'campaign'],
    fonts: 'Libre+Franklin:wght@500;700;800&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600', display: `"Libre Franklin", ${SANS}`, body: `"Source Serif 4", ${SERIF}`,
    bg: '#ffffff', surface: '#f6f6f6', tint: '#fff2f0', fg: '#0b0b0b', fg2: '#333333', muted: '#666666', border: '#d6d6d6', accent: '#c1121f', onAccent: '#ffffff',
    sizes: [17, 40, 84], leading: 1.6, tightLeading: 1, tracking: '-0.02em', radius: [0, 0], shadow: 'none', sectionY: [44, 88], container: 1180
  },
  {
    id: 'journal', name: 'Journal', source: 'editorial', mood: 'long reading on warm paper; generous margins and a serif voice',
    looks: ['editorial', 'literary', 'bookish', 'serif'], topics: ['blog', 'essay', 'article', 'writer', 'author', 'book', 'poetry', 'story', 'museum', 'library'],
    fonts: 'Newsreader:opsz,wght@6..72,400;6..72,500;6..72,600&family=Source+Serif+4:opsz,wght@8..60,400;8..60,600', display: `"Newsreader", ${SERIF}`, body: `"Source Serif 4", ${SERIF}`,
    bg: '#fbf7f0', surface: '#fffdf8', tint: '#f1e6d6', fg: '#1f1a16', fg2: '#4b4038', muted: '#74685f', border: '#ded3c5', accent: '#9a5a2f', onAccent: '#ffffff',
    sizes: [18, 40, 84], leading: 1.65, tightLeading: 1.04, tracking: '-0.02em', radius: [4, 8], shadow: '0 20px 50px rgba(31, 26, 22, 0.12)', sectionY: [56, 112], container: 1080
  },
  {
    id: 'warm', name: 'Warm', source: 'warm-editorial', mood: 'cream paper, a serif sign over the door, unhurried hospitality',
    looks: ['warm', 'cozy', 'cosy', 'rustic', 'homely', 'earthy'], topics: ['restaurant', 'cafe', 'café', 'coffee', 'bakery', 'bistro', 'food', 'menu', 'catering', 'hotel', 'inn', 'farm', 'florist', 'pottery', 'craft', 'handmade'],
    fonts: 'Newsreader:opsz,wght@6..72,400;6..72,500;6..72,600&family=Figtree:wght@400;500;600', display: `"Newsreader", ${SERIF}`, body: `"Figtree", ${SANS}`,
    bg: '#fbf6ee', surface: '#fffdf8', tint: '#f1e3cf', fg: '#201914', fg2: '#4c4037', muted: '#75685e', border: '#ded2c3', accent: '#9b5b32', onAccent: '#ffffff',
    sizes: [17, 40, 84], leading: 1.62, tightLeading: 1.02, tracking: '-0.025em', radius: [14, 22], shadow: '0 20px 52px rgba(32, 25, 20, 0.12)', sectionY: [56, 112], container: 1160
  },
  {
    id: 'refined', name: 'Refined', source: 'premium', mood: 'graphite on warm white with a thread of bronze; quiet and costly',
    looks: ['refined', 'elegant', 'premium', 'sophisticated', 'upscale', 'classy'], topics: ['wedding', 'spa', 'salon', 'skincare', 'beauty', 'interior', 'real estate', 'property', 'boutique', 'yoga', 'wellness'],
    fonts: 'Cormorant+Garamond:wght@500;600&family=Figtree:wght@400;500;600', display: `"Cormorant Garamond", ${SERIF}`, body: `"Figtree", ${SANS}`,
    bg: '#faf8f4', surface: '#ffffff', tint: '#f0e7d8', fg: '#1c1b19', fg2: '#4b4740', muted: '#6f685e', border: '#ded6c9', accent: '#8f5c30', onAccent: '#ffffff',
    sizes: [16, 42, 88], leading: 1.6, tightLeading: 1.02, tracking: '-0.015em', radius: [10, 18], shadow: '0 24px 64px rgba(28, 27, 25, 0.12)', sectionY: [56, 112], container: 1140
  },
  {
    id: 'luxury', name: 'Luxury', source: 'luxury', mood: 'black lacquer, champagne gold, very few words',
    looks: ['luxury', 'luxurious', 'opulent', 'gold', 'black and gold', 'glamorous'], topics: ['jewellery', 'jewelry', 'watch', 'watches', 'perfume', 'fashion', 'couture', 'fine dining', 'cocktail', 'whisky', 'yacht'],
    fonts: 'Bodoni+Moda:opsz,wght@6..96,400;6..96,500&family=Jost:wght@400;500', display: '"Bodoni Moda", Didot, "Bodoni 72", Georgia, serif', body: `"Jost", ${SANS}`,
    bg: '#080706', surface: '#151310', tint: '#241e14', fg: '#fff8ea', fg2: '#d8cdb7', muted: '#a89b85', border: '#3a3020', accent: '#c6a15b', onAccent: '#080706',
    sizes: [16, 42, 92], leading: 1.6, tightLeading: 1.02, tracking: '-0.015em', radius: [2, 4], shadow: '0 30px 90px rgba(0, 0, 0, 0.52)', sectionY: [60, 120], container: 1140
  },
  {
    id: 'midnight', name: 'Midnight', source: 'sleek', mood: 'deep navy, one cool light, precise edges',
    looks: ['dark', 'dark mode', 'midnight', 'sleek', 'futuristic', 'techy'], topics: ['ai', 'developer tool', 'api', 'cybersecurity', 'security', 'robotics', 'crypto', 'analytics', 'space'],
    fonts: 'Geist:wght@400;500;600;700', display: `"Geist", ${SANS}`, body: `"Geist", ${SANS}`,
    bg: '#090b12', surface: '#121722', tint: '#1b2233', fg: '#f8fafc', fg2: '#cbd5e1', muted: '#94a3b8', border: '#2a3447', accent: '#60a5fa', onAccent: '#06101d',
    sizes: [16, 36, 72], leading: 1.55, tightLeading: 1.06, tracking: '-0.03em', radius: [12, 18], shadow: '0 24px 72px rgba(0, 0, 0, 0.42)', sectionY: [48, 104], container: 1160
  },
  {
    id: 'bold', name: 'Bold', source: 'bold', mood: 'black and white, very large type, no apology',
    looks: ['bold', 'loud', 'striking', 'strong', 'high contrast'], topics: ['gym', 'fitness', 'sport', 'sports', 'sneaker', 'streetwear', 'launch', 'barber', 'tattoo', 'skate'],
    fonts: 'Archivo:wght@400;600;800', display: `"Archivo", "Arial Black", ${SANS}`, body: `"Archivo", ${SANS}`,
    bg: '#ffffff', surface: '#f7f7f7', tint: '#eeeeee', fg: '#111111', fg2: '#3a3a3a', muted: '#6a6a6a', border: '#d9d9d9', accent: '#111111', onAccent: '#ffffff',
    sizes: [16, 40, 96], leading: 1.5, tightLeading: 0.98, tracking: '-0.035em', radius: [4, 8], shadow: 'none', sectionY: [48, 96], container: 1180
  },
  {
    id: 'pop', name: 'Pop', source: 'neobrutalism', mood: 'warm yellow, thick outlines, hard shadows; a poster that winks',
    looks: ['pop', 'brutalist', 'neobrutalist', 'retro', 'quirky', 'zine'], topics: ['creator', 'podcast', 'comic', 'comics', 'band', 'indie', 'game', 'games', 'toy', 'sticker'],
    fonts: 'Archivo+Black&family=Work+Sans:wght@400;500;600', display: `"Archivo Black", "Arial Black", ${SANS}`, body: `"Work Sans", ${SANS}`,
    bg: '#fff4cf', surface: '#fffaf0', tint: '#ffdca8', fg: '#2a1810', fg2: '#593625', muted: '#7d5a47', border: '#2a1810', accent: '#c2410c', onAccent: '#ffffff',
    sizes: [16, 36, 76], leading: 1.55, tightLeading: 1.04, tracking: '-0.01em', radius: [6, 10], shadow: '6px 6px 0 #2a1810', sectionY: [48, 96], container: 1160
  },
  {
    id: 'friendly', name: 'Friendly', source: 'friendly', mood: 'sunny, round and clear; made to be read by anyone',
    looks: ['friendly', 'playful', 'fun', 'cheerful', 'colorful', 'colourful', 'cute'], topics: ['kids', 'children', 'school', 'nursery', 'daycare', 'pet', 'dog', 'cat', 'charity', 'community', 'club', 'birthday', 'party', 'ice cream'],
    fonts: 'Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700&family=Nunito+Sans:wght@400;600;700', display: `"Bricolage Grotesque", ${SANS}`, body: `"Nunito Sans", ${SANS}`,
    bg: '#fff8d7', surface: '#ffffff', tint: '#ffef9f', fg: '#1d1836', fg2: '#4c426c', muted: '#6b6184', border: '#eadfba', accent: '#ff6b00', onAccent: '#1d1836',
    sizes: [17, 36, 72], leading: 1.55, tightLeading: 1.06, tracking: '-0.025em', radius: [16, 24], shadow: '0 18px 44px rgba(29, 24, 54, 0.14)', sectionY: [48, 96], container: 1140
  },
  {
    id: 'cosmic', name: 'Cosmic', source: 'cosmic', mood: 'violet night, stage light, a countdown in the air',
    looks: ['cosmic', 'neon', 'purple', 'cyberpunk', 'synthwave'], topics: ['festival', 'concert', 'dj', 'nightclub', 'esports', 'astrology'],
    fonts: 'Unbounded:wght@500;600&family=Figtree:wght@400;500;600', display: `"Unbounded", ${SANS}`, body: `"Figtree", ${SANS}`,
    bg: '#070711', surface: '#111126', tint: '#1e1540', fg: '#f8f7ff', fg2: '#d6ccff', muted: '#a899d8', border: '#34265e', accent: '#c084fc', onAccent: '#13051f',
    sizes: [16, 34, 68], leading: 1.55, tightLeading: 1.1, tracking: '-0.03em', radius: [14, 22], shadow: '0 24px 80px rgba(192, 132, 252, 0.22)', sectionY: [48, 96], container: 1160
  }
];

const says = (text: string, word: string): boolean =>
  new RegExp(`(?<![\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:s|es)?(?![\\p{L}\\p{N}])`, 'iu').test(text);

/** The look the words ask for by its name or by how it should feel, or null. */
export const styleAskedFor = (text: string): WebsiteStyle | null => {
  let best: { style: WebsiteStyle; score: number } | null = null;
  for (const style of WEBSITE_STYLES) {
    const score = (says(text, `${style.name} style`) || says(text, `${style.name} look`) ? 4 : 0) + style.looks.filter((w) => says(text, w)).length;
    if (score > (best?.score ?? 0)) best = { style, score };
  }
  return best?.style ?? null;
};

/** The look for a new page: what the words ask for, else what suits its subject, else Clear. */
export const pickWebsiteStyle = (text: string): WebsiteStyle => {
  const asked = styleAskedFor(text);
  if (asked) return asked;
  let best = WEBSITE_STYLES[0];
  let score = 0;
  for (const style of WEBSITE_STYLES) {
    const n = style.topics.filter((w) => says(text, w)).length;
    if (n > score) [best, score] = [style, n];
  }
  return best;
};

const fluid = (min: number, max: number): string => (min >= max ? `${max}px` : `clamp(${min}px, ${(max / 11.6).toFixed(1)}vw, ${max}px)`);

/** The style as the font link and the :root block a page starts from. */
export const styleSheetOf = (s: WebsiteStyle): string => {
  const [base, h2, h1] = s.sizes;
  return `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${s.fonts}&display=swap">
:root {
  --bg: ${s.bg}; --surface: ${s.surface}; --tint: ${s.tint};
  --fg: ${s.fg}; --fg-2: ${s.fg2}; --muted: ${s.muted}; --border: ${s.border};
  --accent: ${s.accent}; --accent-on: ${s.onAccent};
  --font-display: ${s.display};
  --font-body: ${s.body};
  --text-sm: 14px; --text-base: ${base}px; --text-lg: ${base + 3}px; --text-xl: 24px;
  --text-2xl: ${fluid(Math.round(h2 * 0.78), h2)}; --text-3xl: ${fluid(Math.max(38, Math.round(h1 * 0.5)), h1)};
  --leading-body: ${s.leading}; --leading-tight: ${s.tightLeading}; --tracking-display: ${s.tracking};
  --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px; --space-6: 24px; --space-8: 32px; --space-12: 48px; --space-16: 64px;
  --section-y: ${fluid(s.sectionY[0], s.sectionY[1])}; --container: ${s.container}px; --gutter: clamp(16px, 4vw, 36px);
  --radius: ${s.radius[0]}px; --radius-lg: ${s.radius[1]}px; --shadow: ${s.shadow};
  --fast: 150ms; --base: 240ms; --ease: cubic-bezier(0.2, 0, 0, 1);
}`;
};
