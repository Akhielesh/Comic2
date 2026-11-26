/**
 * Chat's reading column. From 1440 px the message column and the composer share one centred column, 768 px wide
 * (max-w-3xl), so a message is never typed or read as one 2,000 px line; below 1440 both keep the pane's width as
 * before (the sidebar and the side panel already narrow it). One constant, so the two can never drift apart.
 */
export const CHAT_COLUMN = 'mx-auto w-full [@media(min-width:1440px)]:max-w-3xl';
