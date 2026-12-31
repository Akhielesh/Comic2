import { describe, it, expect } from 'vitest';
import { credentialKindsIn, scanOutput } from './guardrails.js';

const base = { toolRan: true, citationCount: 1 };

describe('scanOutput — secret/credential leak', () => {
  it('flags an OpenAI/OpenRouter-style key and redacts the sample', () => {
    const { flags } = scanOutput({ ...base, text: 'Use key sk-or-v1-abcdefghijklmnopqrstuvwxyz012345 to call it.' });
    const leak = flags.find((f) => f.type === 'secret_leak');
    expect(leak).toBeTruthy();
    expect(leak!.level).toBe('error');
    // The raw secret must never appear in the flag.
    expect(leak!.sample).not.toContain('abcdefghijklmnop');
    expect(leak!.sample).toContain('…');
  });

  it('flags AWS, GitHub and private-key blocks', () => {
    expect(scanOutput({ ...base, text: 'id AKIAIOSFODNN7EXAMPLE here' }).flags.some((f) => f.type === 'secret_leak')).toBe(true);
    expect(scanOutput({ ...base, text: `token ghp_${'0a1B2c3D4e5F'.repeat(3)}` }).flags.some((f) => f.type === 'secret_leak')).toBe(true);
    expect(scanOutput({ ...base, text: '-----BEGIN RSA PRIVATE KEY-----' }).flags.some((f) => f.type === 'secret_leak')).toBe(true);
  });

  it('does not flag ordinary prose with no credentials', () => {
    const { flags } = scanOutput({ ...base, text: 'The build passed and the tests are green.' });
    expect(flags.some((f) => f.type === 'secret_leak')).toBe(false);
  });
});

describe('credentialKindsIn: what may not be committed', () => {
  // Put together here, so that no key-shaped text is in this repository either.
  const body = 'aB3dE5gH7jK9';
  const key = `ghp_${body.repeat(3)}`;
  it('names the kind of a real-looking credential, never its text', () => {
    const kinds = credentialKindsIn(`const token = '${key}'`);
    expect(kinds).toHaveLength(1);
    expect(kinds.join()).not.toContain(key.slice(4, 14));
    // The patterns are shared and global: asking twice gives the same answer.
    expect(credentialKindsIn(`const token = '${key}'`)).toEqual(kinds);
  });
  it.each([
    ['a classic GitHub token', key],
    ['a GitHub sign-in', `gho_${body.repeat(3)}`],
    ['a fine-grained GitHub token', `github_pat_${body.repeat(2)}_${body.repeat(5)}`],
    ['an OpenAI key', `sk-${body.repeat(4)}`],
    ['an OpenAI project key', `sk-proj-${body}_${body}-${body.repeat(3)}`],
    ['an OpenAI service account key', `sk-svcacct-${body}-${body.repeat(3)}`],
    ['an OpenRouter key', `sk-or-v1-${'0a1b2c3d'.repeat(8)}`],
    ['an Anthropic key', `sk-ant-api03-${body}-${body}_${body.repeat(4)}AA`]
  ])('knows %s, with or without quotes around it', (_kind, value) => {
    for (const text of [value, `TOKEN=${value}`, `const t = "${value}";`]) expect(credentialKindsIn(text), text.slice(0, 16)).toHaveLength(1);
  });
  it('lets examples, placeholders, class names and test tokens through', () => {
    for (const text of ['AKIAIOSFODNN7EXAMPLE', 'GITHUB_TOKEN=', `ghp_${'x'.repeat(36)}`, `github_pat_${'x'.repeat(82)}`, 'github_pat_...', 'sk-ant-api03-...', '.sk-folding-cube-container-wrapper', '.sk-admin-dashboard-sidebar-container', 'Authorization: Bearer 0f8e7d6c5b4a39281706aabbccdd', 'process.env.API_KEY']) {
      expect(credentialKindsIn(text), text).toEqual([]);
    }
  });
});

describe('scanOutput — fabricated figures', () => {
  it('flags monetary figures when no tool ran', () => {
    const { flags } = scanOutput({ text: 'Apple is trading at $214.50 today.', toolRan: false, citationCount: 0 });
    expect(flags.some((f) => f.type === 'unverified_figures')).toBe(true);
  });

  it('does NOT flag figures when a tool ran (they are verified)', () => {
    const { flags } = scanOutput({ text: 'Apple is trading at $214.50 today.', toolRan: true, citationCount: 0 });
    expect(flags.some((f) => f.type === 'unverified_figures')).toBe(false);
  });

  it('does NOT flag generic numbers (years, counts, math) as figures', () => {
    const { flags } = scanOutput({ text: 'In 2026 there were 12 chapters, and 3 + 4 = 7.', toolRan: false, citationCount: 0 });
    expect(flags.some((f) => f.type === 'unverified_figures')).toBe(false);
  });
});

describe('scanOutput — missing citations', () => {
  it('flags a sourced claim with no citations', () => {
    const { flags } = scanOutput({ text: 'According to Reuters, the deal closed.', toolRan: false, citationCount: 0 });
    expect(flags.some((f) => f.type === 'missing_citations')).toBe(true);
  });

  it('does not flag when citations are present', () => {
    const { flags } = scanOutput({ text: 'According to Reuters, the deal closed.', toolRan: true, citationCount: 2 });
    expect(flags.some((f) => f.type === 'missing_citations')).toBe(false);
  });
});

describe('scanOutput — robustness', () => {
  it('returns no flags for empty text', () => {
    expect(scanOutput({ text: '', toolRan: false, citationCount: 0 }).flags).toEqual([]);
    expect(scanOutput({ text: '   ', toolRan: false, citationCount: 0 }).flags).toEqual([]);
  });

  it('flags an email at info level', () => {
    const { flags } = scanOutput({ ...base, text: 'Reach me at jane.doe@example.com.' });
    const pii = flags.find((f) => f.type === 'pii_email');
    expect(pii?.level).toBe('info');
  });
});
