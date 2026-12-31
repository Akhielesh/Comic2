// A code review, read for someone who has to act on it: may it go in, what must change first, and where. Pure.
import type { CodeReviewArtifact, ReviewFinding, ReviewSeverity } from '../../../../apiTypes';
import { listWords } from './figures';

export const SEVERITIES: readonly ReviewSeverity[] = ['critical', 'major', 'minor', 'nit'];
/** What a weight means for the person who has to act on it. */
export const WEIGHT: Record<ReviewSeverity, { group: string; ink: string }> = {
  critical: { group: 'Must be fixed', ink: 'var(--ds-danger-mark)' },
  major: { group: 'Should be fixed', ink: 'var(--ds-warning)' },
  minor: { group: 'Small', ink: 'var(--ds-chart-2)' },
  nit: { group: 'A matter of taste', ink: 'var(--ds-chart-4)' }
};

export interface Finding extends ReviewFinding {
  id: string;
  /** "server/pay.ts:42". */
  place?: string;
}

export const readFindings = (data: CodeReviewArtifact): Finding[] =>
  (data.findings ?? [])
    .filter((f) => f?.title)
    .map((f, i) => ({
      ...f,
      id: `finding:${i}`,
      severity: SEVERITIES.includes(f.severity) ? f.severity : ('nit' as const),
      ...(f.file ? { place: `${f.file}${typeof f.line === 'number' ? `:${f.line}` : ''}` } : {})
    }))
    .sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity));

export const countOf = (findings: readonly Finding[]): { severity: ReviewSeverity; n: number }[] =>
  SEVERITIES.map((severity) => ({ severity, n: findings.filter((f) => f.severity === severity).length })).filter((c) => c.n);

/** "Not ready yet: 1 thing that must be fixed, 2 that should be and 3 small things." */
export const tellReview = (data: CodeReviewArtifact, findings: readonly Finding[]): string => {
  const n = (...which: ReviewSeverity[]): number => findings.filter((f) => which.includes(f.severity)).length;
  const [must, should, small] = [n('critical'), n('major'), n('minor', 'nit')];
  const things = (k: number): string => (k === 1 ? 'thing' : 'things');
  const parts = listWords([
    ...(must ? [`${must} ${things(must)} that must be fixed`] : []),
    ...(should ? [`${should} ${must ? '' : `${things(should)} `}that should be${must ? '' : ' fixed'}`] : []),
    ...(small ? [`${small} small ${things(small)}`] : [])
  ]);
  if (data.verdict === 'request-changes') return parts ? `Not ready yet: ${parts}.` : 'Not ready yet.';
  if (!parts) return data.verdict ? 'Ready to go in. Nothing was found that needs a change.' : 'Nothing was found that needs a change.';
  return data.verdict === 'approve' || data.verdict === 'approve-with-nits' ? `Ready to go in, with ${parts}.` : `Found ${parts}.`;
};

/** The findings by file, the file with the heaviest first. Those with no file come last. */
export const byFile = (findings: readonly Finding[]): { file: string; items: Finding[] }[] => {
  const files = new Map<string, Finding[]>();
  for (const f of findings) files.set(f.file ?? '', [...(files.get(f.file ?? '') ?? []), f]);
  return [...files].sort(([a], [b]) => Number(!a) - Number(!b)).map(([file, items]) => ({ file: file || 'Not in one file', items }));
};

/** The page that shows the change itself, when what was reviewed is a pull request. */
export const changePage = (target?: string): string | null => {
  const m = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/.exec(target ?? '');
  return m ? `${m[0]}/files` : null;
};

/** "acme/shop, pull request 128" for a pull request, the site's name for another page, the words as they are for the rest. */
export const targetWords = (target: string): string => {
  const m = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/.exec(target);
  if (m) return `${m[1]}, pull request ${m[2]}`;
  return target.replace(/^https?:\/\/(?:www\.)?/, '').replace(/\/$/, '');
};

/** The review as text, for a message or a ticket. */
export const reviewText = (data: CodeReviewArtifact, findings: readonly Finding[]): string =>
  [
    data.title ?? 'Code review',
    data.target,
    tellReview(data, findings),
    data.summary,
    ...countOf(findings).flatMap((c) => ['', `${WEIGHT[c.severity].group}:`, ...findings.filter((f) => f.severity === c.severity).map((f) => `- ${f.title}${f.place ? ` (${f.place})` : ''}${f.detail ? `: ${f.detail}` : ''}`)])
  ].filter((l): l is string => l !== undefined).join('\n');
