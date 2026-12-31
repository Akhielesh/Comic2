/**
 * Which way a text reads: from the letters it is written in, never from a language somebody named. One rule for a slide
 * and for a mail.
 */
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/g;
const LTR = /[A-Za-z\u00c0-\u058f\u0900-\u1fff\u2e80-\ud7ff]/g;

const lettersOf = (text: string): { rtl: number; ltr: number } => {
  const r = text.match(RTL);
  const l = text.match(LTR);
  return { rtl: r ? r.length : 0, ltr: l ? l.length : 0 };
};

/** Reads from right to left when most of its letters do. */
export const readsRtl = (text: string): boolean => {
  const n = lettersOf(text);
  return n.rtl > n.ltr;
};

/** The way a text reads, or nothing for one without letters ("2026", "+1 555"): that follows what stands around it. */
export const directionOf = (text: string): 'rtl' | 'ltr' | undefined => {
  const n = lettersOf(text);
  return n.rtl + n.ltr === 0 ? undefined : n.rtl > n.ltr ? 'rtl' : 'ltr';
};
