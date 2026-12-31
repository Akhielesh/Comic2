// Raised and lowered figures as signs of their own: without them "10 to the 23rd" reads 1023, and "1,250" with a note
// 3 beside it reads 1,2503. Letter for letter, so every place in the words stays where it was; folded for finding
// (NFKD), the signs are plain figures and letters again.
const signs = (plain: string, shifted: string): ReadonlyMap<string, string> => {
  const to = [...shifted];
  return new Map([...plain].map((c, i) => [c, to[i]]));
};
const UP = signs('0123456789+-\u2212=()abcdefghijklmnoprstuvwxyzABDEGHIJKLMNOPRTUVW', '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁼⁽⁾ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁⱽᵂ');
const DOWN = signs('0123456789+-\u2212=()aehijklmnoprstuvx', '₀₁₂₃₄₅₆₇₈₉₊₋₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ');
/** Said the same raised or not: what stands between two notes, and signs that are raised as they are. */
const AS_IT_IS = /[\s.,;/*\u2020\u2021\u00a7\u00b0\u2032\u2033\u2044]/;
/** More than this is a sentence somebody raised, not a power or a note. */
const MOST = 16;

/** The words of a raised or lowered stretch. What has no sign of its own, "1st" and "TM" stay as they are written. */
export const shiftedText = (text: string, shift: 'up' | 'down'): string => {
  const words = text.trim();
  if (!words || words.length > MOST || /^\p{L}{2,}\.?$/u.test(words)) return text;
  const to = shift === 'up' ? UP : DOWN;
  return [...words].every((c) => to.has(c) || AS_IT_IS.test(c)) ? [...text].map((c) => to.get(c) ?? c).join('') : text;
};
