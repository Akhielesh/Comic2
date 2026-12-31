// The letters of the old picture fonts (Symbol, Wingdings) as the characters everybody has, and the older code pages no
// browser reads.

/** Symbol, from code 0x20 on; a dot where there is nothing to show. */
const SYMBOL =
  ' !∀#∃%&∋()∗+,−./0123456789:;<=>?≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_‾αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼.' +
  '.................................' +
  'ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…⏐⎯↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊〈®©™∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪.〉∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭.';
/** The Wingdings letters people really use: ticks, boxes, arrows, hands, bullets. */
const WINGDINGS: Record<number, string> = {
  0x21: '✏', 0x22: '✂', 0x28: '☎', 0x2a: '✉', 0x36: '⌛', 0x3f: '✍', 0x41: '✌', 0x43: '👍', 0x44: '👎', 0x45: '☜', 0x46: '☞', 0x47: '☝', 0x48: '☟', 0x4a: '☺', 0x4b: '😐', 0x4c: '☹', 0x4d: '💣',
  0x4e: '☠', 0x51: '✈', 0x52: '☼', 0x54: '❄', 0x58: '✠', 0x59: '✡', 0x6c: '●', 0x6d: '❍', 0x6e: '■', 0x6f: '☐', 0x70: '☐', 0x71: '❑', 0x72: '❒', 0x73: '⬧', 0x74: '⧫', 0x75: '◆', 0x76: '❖', 0x77: '⬥',
  0x78: '☒', 0x7a: '⌘', 0x9e: '·', 0x9f: '•', 0xa0: '▪', 0xa1: '○', 0xa4: '◉', 0xa7: '▪', 0xa8: '☐', 0xaa: '✦', 0xab: '★', 0xd5: '⌫', 0xd8: '➢', 0xdc: '➲', 0xdf: '←', 0xe0: '→', 0xe1: '↑', 0xe2: '↓',
  0xe8: '➔', 0xf0: '⇨', 0xfb: '✗', 0xfc: '✓', 0xfd: '☒', 0xfe: '☑'
};
const WINGDINGS_2: Record<number, string> = { 0x4f: '✗', 0x50: '✓', 0x51: '☒', 0x52: '☑', 0x53: '☒', 0x54: '☒', 0x96: '•', 0xa2: '■', 0xa3: '☐' };

export const isSignFont = (font: string | undefined): boolean => Boolean(font && /^(?:symbol|wingdings(?: [23])?|webdings|zapf ?dingbats)$/i.test(font.trim()));

/** Words set in a picture font, as characters. Letters Office moved out of the way (U+F020 on) are moved back first. */
export const signs = (text: string, font: string | undefined): string => {
  const name = font?.trim().toLowerCase() ?? '';
  let out = '';
  for (const c of text) {
    const raw = c.codePointAt(0) as number;
    const code = raw >= 0xf000 && raw <= 0xf0ff ? raw - 0xf000 : raw;
    if (code > 0xff) out += c;
    else if (name === 'symbol') {
      const sign = SYMBOL[code - 0x20];
      out += sign && !(sign === '.' && code !== 0x2e) ? sign : code < 0x20 ? c : '•';
    } else if (name === 'wingdings') out += WINGDINGS[code] ?? (code <= 0x20 ? c : '•');
    else if (name === 'wingdings 2') out += WINGDINGS_2[code] ?? (code <= 0x20 ? c : '•');
    else if (raw !== code) out += code <= 0x20 ? ' ' : '•';
    else out += c;
  }
  return out;
};

/** The upper halves of the two code pages of old DOS programs, which TextDecoder does not know. */
const PAGES: Record<number, string> = {
  437: 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0',
  850: 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0'
};
const LABELS: Record<number, string> = { 708: 'iso-8859-6', 866: 'ibm866', 874: 'windows-874', 932: 'shift_jis', 936: 'gb18030', 949: 'euc-kr', 950: 'big5', 1361: 'euc-kr', 10000: 'macintosh', 10007: 'x-mac-cyrillic', 65001: 'utf-8' };

/** Bytes as a Windows code page reads them. An unknown one is read as Western European. */
export const readCodePage = (bytes: Uint8Array, page: number): string => {
  const table = PAGES[page];
  if (table) {
    let out = '';
    for (const b of bytes) out += b < 0x80 ? String.fromCharCode(b) : table[b - 0x80];
    return out;
  }
  try {
    return new TextDecoder(LABELS[page] ?? (page >= 1250 && page <= 1258 ? `windows-${page}` : 'windows-1252')).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
};
/** Two bytes to a letter: these bytes start one. */
export const startsPair = (byte: number, page: number): boolean => (page === 932 ? (byte >= 0x81 && byte <= 0x9f) || (byte >= 0xe0 && byte <= 0xfc) : (page === 936 || page === 949 || page === 950 || page === 1361) && byte >= 0x81 && byte <= 0xfe);
