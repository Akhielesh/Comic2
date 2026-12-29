// When two model ids name the same model. A vendor may answer a request for "anthropic/claude-sonnet-4.5"
// with a dated id, and OpenRouter serves speed and price variants of one model; none of that means another
// model answered. A `:free` id stays its own model: its price and its data policy are different.

const SAME_MODEL_VARIANT = /:(?:nitro|floor|online)$/;
const DATE_SUFFIX = /-(?:20\d{6}|20\d{2}-\d{2}-\d{2})(?=$|:)/;

/** The id to compare and to key records by. */
export const modelKey = (id: string | null | undefined): string =>
  String(id ?? '')
    .trim()
    .toLowerCase()
    .replace(SAME_MODEL_VARIANT, '')
    .replace(DATE_SUFFIX, '');

export const sameModel = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const key = modelKey(a);
  return key !== '' && key === modelKey(b);
};

/** The name as people say it: "Anthropic: Claude Sonnet 4.5" is "Claude Sonnet 4.5", in the picker, the box and the chat alike. */
export const spokenModelName = (name: string): string => name.replace(/^[^:]{1,40}:\s+/, '');
