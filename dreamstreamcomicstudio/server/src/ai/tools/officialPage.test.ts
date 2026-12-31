// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { makeOfficialPageTool } from './officialPage.js';

const run = (asked: string, args: Record<string, unknown>) => makeOfficialPageTool({ asked } as never).execute(args);
const first = (out: Awaited<ReturnType<typeof run>>) => (out.artifacts?.[0].data as { routes: Record<string, unknown>[] }).routes[0];

describe('official_page', () => {
  it('opens a codespace for the repository the person wrote', async () => {
    const out = await run('Open a codespace for octo-org/demo-app', { page: 'codespace', owner: 'octo-org', repo: 'demo-app' });
    expect(first(out)).toMatchObject({ kind: 'open_link', url: 'https://codespaces.new/octo-org/demo-app' });
    expect(out.content).toContain('You did not create anything');
  });

  it('asks which one when they did not write it, whatever the model filled in', async () => {
    const out = await run('Open a codespace for my project', { page: 'codespace', owner: 'someone-else', repo: 'popular' });
    expect(first(out)).toMatchObject({ kind: 'compose' });
    expect(JSON.stringify(out.artifacts)).not.toContain('someone-else');
  });

  it('fills in the new repository page', async () => {
    const out = await run('Create a private repo called garden-notes', { page: 'new_repo', name: 'garden-notes', visibility: 'private' });
    expect(first(out)).toMatchObject({ kind: 'open_link', url: 'https://github.com/new?name=garden-notes&visibility=private' });
  });

  it('another page is a call made wrong', async () => {
    expect((await run('hello', { page: 'https://example.org' })).failure).toBe('input');
  });
});
