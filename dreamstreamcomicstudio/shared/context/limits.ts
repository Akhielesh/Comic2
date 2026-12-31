// The sizes of a chat's context, in one place: the page plans with them and the server holds every request to them.

/** Messages sent whole, newest last. What is older travels as the earlier summary. */
export const MAX_RECENT_MESSAGES = 40;
/** One message (or one text part of it). Longer text is cut in the middle, and the model is told. */
export const MAX_MESSAGE_CHARS = 24_000;
/** The earlier summary, however it was made. */
export const MAX_SUMMARY_CHARS = 12_000;
/** What a new summary aims for, so that a second and a third round still fit. */
export const SUMMARY_TARGET_CHARS = 6_000;
/** Messages kept word for word: how many, and how much text together. */
export const MAX_PINNED = 12;
export const MAX_PINNED_CHARS = 24_000;
/** What one request to sum up a chat may carry. */
export const MAX_COMPACT_MESSAGES = 1_000;
export const MAX_COMPACT_CHARS = 600_000;

/** Older turns are summed up once the next question would fill this much of the model's room. */
export const COMPACT_AT = 0.8;
/** With an automatic summary, the whole chat is sent anyway while it fills less than this. */
export const WHOLE_BELOW = 0.6;
/** What stays whole after a summary: at least and at most this many messages, and at most this share of the room. */
export const KEEP_RECENT_MIN = 6;
export const KEEP_RECENT_MAX = 20;
export const KEEP_RECENT_SHARE = 0.3;
/** Summaries of a shorter beginning that stay on the record for a while. */
export const EARLIER_KEPT = 3;
