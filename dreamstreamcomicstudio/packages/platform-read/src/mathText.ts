// An equation as a line somebody can read: "x = (-b ± √(b² - 4ac))/(2a)". From Office's math (`ommlText`) and from MathML
// (`mathmlText`), with the same signs for both.
import { childOf, childrenOf, textOf, type XmlNode } from './xml.js';

const UP: Record<string, string> = Object.fromEntries([...'0123456789+-=()ni'].map((c, i) => [c, [...'⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ'][i]]));
const DOWN: Record<string, string> = Object.fromEntries([...'0123456789+-=()aeoxhklmnpst'].map((c, i) => [c, [...'₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₒₓₕₖₗₘₙₚₛₜ'][i]]));

const tidy = (s: string): string => s.replace(/[\u2061-\u2064\u200b]/g, '').replace(/[ \t\r\n]+/g, ' ');
/** One thing that needs no brackets: a number, a name, one letter, or something already in brackets. */
const single = (s: string): boolean => /^(?:[\p{L}\p{N}.,'′″]+|\([^()]*\)|\[[^[\]]*\]|\|[^|]*\||[√∛∜](?:\([^()]*\)|[\p{L}\p{N}₀-₉]+))[\p{M}⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉]*$/u.test(s);
const held = (s: string): string => (single(s) ? s : `(${s})`);
const small = (s: string, letters: Record<string, string>, sign: string): string => {
  const t = s.trim().replace(/\u2212/g, '-');
  if (!t) return '';
  if (t === '′' || t === '″' || t === '*' || t === '°' || t === '†') return t;
  if ([...t].every((c) => Object.hasOwn(letters, c)) && t.length <= 6) return [...t].map((c) => letters[c]).join('');
  return `${sign}${[...t].length === 1 ? t : held(t)}`;
};
const BIG = /^[∑∏∐∫∬∭∮∯∰⋃⋂⋁⋀⨁⨂⨀]$/u;
const up = (s: string): string => small(s, UP, '^');
const down = (s: string): string => small(s, DOWN, '_');
const base = (s: string): string => (single(s) || BIG.test(s.trim()) || !s.trim() ? s : `(${s.trim()})`);
/** "x/2a" would read as half of x, times a. */
const over = (top: string, bottom: string): string => `${held(top.trim())}/${/^[\d.,]+\p{L}/u.test(bottom.trim()) ? `(${bottom.trim()})` : held(bottom.trim())}`;
const root = (of: string, degree: string): string => {
  const d = degree.trim();
  const sign = !d || d === '2' ? '√' : d === '3' ? '∛' : d === '4' ? '∜' : `${up(d)}√`;
  const t = of.trim();
  return `${sign}${/^(?:\p{L}|[\d.]+)[₀-₉]*$/u.test(t) ? t : `(${/^\([^()]*\)$/.test(t) ? t.slice(1, -1) : t})`}`;
};
const big = (sign: string, from: string, to: string, of: string): string => `${sign}${down(from)}${up(to)}${of ? ` ${of.trim()}` : ''}`;
const ACCENTS: Record<string, string> = { '^': '\u0302', 'ˆ': '\u0302', '~': '\u0303', '˜': '\u0303', '¯': '\u0304', '‾': '\u0304', '―': '\u0304', '_': '\u0332', '→': '\u20d7', '⃗': '\u20d7', '˙': '\u0307', '.': '\u0307', '¨': '\u0308', '´': '\u0301', '`': '\u0300', '˘': '\u0306', 'ˇ': '\u030c' };
const accent = (sign: string, of: string): string => {
  const mark = ACCENTS[sign.trim()] ?? (/^\p{M}$/u.test(sign.trim()) ? sign.trim() : '');
  const t = of.trim();
  return mark ? ([...t].length === 1 ? t + mark : `(${t})${mark}`) : t;
};
const grid = (rows: string[][]): string => `[${rows.map((r) => r.map((c) => c.trim()).join(', ')).join('; ')}]`;

// ── Office ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const valOf = (node: XmlNode | undefined, props: string, name: string): string | undefined => childOf(childOf(node, props), name)?.attrs.val;

export const ommlText = (node: XmlNode): string => tidy(omml(node)).trim();
const kids = (node: XmlNode | undefined): string => (node ? childrenOf(node).map(omml).join('') : '');
const part = (node: XmlNode, name: string): string => kids(childOf(node, name));
const omml = (node: XmlNode): string => {
  switch (node.name) {
    case 'r':
      return childrenOf(node).map((c) => (c.name === 't' ? textOf(c) : c.name === 'br' ? '\n' : '')).join('');
    case 'f': {
      const kind = valOf(node, 'fPr', 'type');
      const [top, bottom] = [part(node, 'num'), part(node, 'den')];
      return kind === 'noBar' ? `(${top.trim()} ${bottom.trim()})` : over(top, bottom);
    }
    case 'rad':
      return root(part(node, 'e'), part(node, 'deg'));
    case 'sSup':
      return base(part(node, 'e')) + up(part(node, 'sup'));
    case 'sSub':
      return base(part(node, 'e')) + down(part(node, 'sub'));
    case 'sSubSup':
      return base(part(node, 'e')) + down(part(node, 'sub')) + up(part(node, 'sup'));
    case 'sPre':
      return down(part(node, 'sub')) + up(part(node, 'sup')) + part(node, 'e');
    case 'nary':
      return big(valOf(node, 'naryPr', 'chr') || '∫', part(node, 'sub'), part(node, 'sup'), part(node, 'e'));
    case 'd': {
      const [from, by, to] = [valOf(node, 'dPr', 'begChr') ?? '(', valOf(node, 'dPr', 'sepChr') || ' | ', valOf(node, 'dPr', 'endChr') ?? ')'];
      return `${from}${childrenOf(node, 'e').map((e) => kids(e).trim()).join(by)}${to}`;
    }
    case 'func': {
      const [name, of] = [part(node, 'fName').trim(), part(node, 'e').trim()];
      return `${name}${/^[([{|]/.test(of) ? '' : ' '}${of}`;
    }
    case 'limLow':
      return `${part(node, 'e').trim()}${down(part(node, 'lim'))}`;
    case 'limUpp':
      return `${part(node, 'e').trim()}${up(part(node, 'lim'))}`;
    case 'acc':
      return accent(valOf(node, 'accPr', 'chr') ?? '\u0302', part(node, 'e'));
    case 'bar':
      return accent(valOf(node, 'barPr', 'pos') === 'top' ? '‾' : '_', part(node, 'e'));
    case 'm':
      return grid(childrenOf(node, 'mr').map((r) => childrenOf(r, 'e').map(kids)));
    case 'eqArr':
      return childrenOf(node, 'e').map((e) => kids(e).replace(/&/g, '').trim()).join('\n');
    case 'phant':
      return valOf(node, 'phantPr', 'show') === '0' ? '' : part(node, 'e');
    case 'oMathPara':
      return childrenOf(node, 'oMath').map(kids).join('\n');
    case 'del':
    case 'moveFrom':
      return '';
    default:
      return node.name.endsWith('Pr') ? '' : kids(node);
  }
};

// ── MathML ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export const mathmlText = (node: XmlNode): string => tidy(mathml(node)).trim();
const inner = (node: XmlNode): string => childrenOf(node).map(mathml).join('');
const mathml = (node: XmlNode): string => {
  const at = (i: number): string => {
    const child = childrenOf(node)[i];
    return child ? mathml(child) : '';
  };
  switch (node.name) {
    case 'mi':
    case 'mn':
    case 'mtext':
      return textOf(node).trim();
    case 'ms':
      return `"${textOf(node).trim()}"`;
    case 'mo': {
      const sign = textOf(node).trim();
      return /^[=<>≤≥≠≈≡∼≃≅→←↔⇒⇐⇔±∓×÷⋅·+\u2212-]$/.test(sign) || /^(?:∈|∉|⊂|⊆|∪|∩|∧|∨|:=)$/.test(sign) ? ` ${sign} ` : sign === ',' ? ', ' : sign;
    }
    case 'mspace':
      return ' ';
    case 'mfrac':
      return node.attrs.linethickness === '0' ? `(${at(0).trim()} ${at(1).trim()})` : over(at(0), at(1));
    case 'msqrt':
      return root(inner(node), '');
    case 'mroot':
      return root(at(0), at(1));
    case 'msup':
      return base(at(0)) + up(at(1));
    case 'msub':
      return BIG.test(at(0).trim()) ? big(at(0).trim(), at(1), '', '') : base(at(0)) + down(at(1));
    case 'msubsup':
    case 'munderover':
      return base(at(0)) + down(at(1)) + up(at(2)) + (BIG.test(at(0).trim()) ? ' ' : '');
    case 'munder':
      return /^[_‾¯]$/.test(at(1).trim()) ? accent('_', at(0)) : at(0).trim() + down(at(1));
    case 'mover':
      return ACCENTS[at(1).trim()] ? accent(at(1), at(0)) : at(0).trim() + up(at(1));
    case 'mmultiscripts': {
      const all = childrenOf(node);
      const cut = all.findIndex((c) => c.name === 'mprescripts');
      const said = (from: number, to: number): string => {
        let s = '';
        for (let i = from; i < to; i += 2) s += down(all[i] ? mathml(all[i]) : '') + up(all[i + 1] ? mathml(all[i + 1]) : '');
        return s;
      };
      const end = cut === -1 ? all.length : cut;
      return (cut === -1 ? '' : said(cut + 1, all.length)) + at(0) + said(1, end);
    }
    case 'none':
    case 'mphantom':
    case 'annotation':
    case 'annotation-xml':
      return '';
    case 'mtable':
      return grid(childrenOf(node).filter((r) => r.name === 'mtr' || r.name === 'mlabeledtr').map((r) => childrenOf(r, 'mtd').map(inner)));
    case 'mfenced': {
      const by = (node.attrs.separators ?? ',').trim();
      return `${node.attrs.open ?? '('}${childrenOf(node).map((c) => mathml(c).trim()).join(by ? `${by[0]} ` : ' ')}${node.attrs.close ?? ')'}`;
    }
    case 'semantics':
      return at(0);
    default:
      return inner(node);
  }
};
