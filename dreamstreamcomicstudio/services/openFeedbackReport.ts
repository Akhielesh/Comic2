export const FEEDBACK_REPORT_EVENT = 'dreamstream:open-feedback-report';

/** Opens the shared report dialog from a studio or the public home page. */
export function openFeedbackReport(kind: 'feedback' | 'bug' = 'feedback', editorialContext?: string) {
  window.dispatchEvent(new CustomEvent(FEEDBACK_REPORT_EVENT, { detail: { kind, editorialContext } }));
}
