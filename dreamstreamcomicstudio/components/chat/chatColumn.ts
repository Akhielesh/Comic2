/**
 * Chat's reading column: the message column and the composer share one centred column, 768 px wide at most, whatever
 * the window, the sidebar and the side panel leave. Text wider than that is hard to read back to the start of the next
 * line. One constant, so the two can never drift apart. A reply, its tables, code and cards take the whole column; the
 * person's own messages keep to 80 % of it.
 */
export const CHAT_COLUMN = 'mx-auto w-full max-w-3xl';
