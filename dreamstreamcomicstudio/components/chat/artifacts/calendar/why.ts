// Why a change to the calendar did not go through, in plain words. What Google or the network said stays out of the card,
// and "nothing was changed" is said only when an answer says so: without one, the change may have been made.

export const whyNot = (e: unknown): string => {
  const status = (e as { status?: unknown } | null)?.status;
  if (status === 401 || status === 403) return 'DreamStream may not change this calendar. Connect it again in Connectors and allow changes.';
  if (status === 404 || status === 410) return 'This is not in your calendar any more. Nothing was changed.';
  if (status === 429) return 'Google asks for a pause. Try again in a minute.';
  if (typeof status === 'number' && status >= 400 && status < 500) return 'Google Calendar did not take it. Nothing was changed.';
  return 'There was no clear answer from your calendar. Look there before you try again.';
};
