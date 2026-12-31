import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('../components/ds/Toast', () => ({ toast: h.toast }));
const { tellIfNewVersion, tellMenuDidNotOpen } = await import('./newVersion');

const serve = (html: string, ok = true) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, text: async () => html })));

beforeEach(() => {
  h.toast.mockClear();
  document.head.innerHTML = '<script type="module" src="/assets/main-old.js"></script>';
});
afterEach(() => vi.unstubAllGlobals());

describe('a file that could not be fetched', () => {
  it('a menu says it did not open, also while the check another listener began is still running', async () => {
    serve('<script type="module" src="/assets/main-old.js"></script>');
    await Promise.all([tellIfNewVersion(), tellMenuDidNotOpen()]);
    expect(h.toast).toHaveBeenCalledTimes(1);
    expect(h.toast.mock.calls[0][0]).toMatchObject({ title: 'That menu didn’t open', message: 'Check your connection, then try again.' });
  });

  it('says nothing when the page served now is this one, or cannot be read', async () => {
    serve('<script type="module" src="/assets/main-old.js"></script>');
    await tellIfNewVersion();
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))));
    await tellIfNewVersion();
    expect(h.toast).not.toHaveBeenCalled();
  });

  it('offers it again once another message has taken its place, so a menu never fails in silence', async () => {
    serve('<script type="module" src="/assets/main-new.js"></script>');
    await tellMenuDidNotOpen();
    const said = h.toast.mock.calls.length;
    await tellMenuDidNotOpen();
    expect(h.toast).toHaveBeenCalledTimes(said); // still on the screen
    h.toast.mock.calls.at(-1)?.[0].onLost?.();
    await tellMenuDidNotOpen();
    expect(h.toast).toHaveBeenCalledTimes(said + 1);
    expect(h.toast.mock.lastCall?.[0]).toMatchObject({ title: 'New version ready' });
    h.toast.mock.lastCall?.[0].onDismiss?.();
  });

  it('offers a refresh, once, when a new version replaced it', async () => {
    serve('<script type="module" src="/assets/main-new.js"></script>');
    await Promise.all([tellIfNewVersion(), tellIfNewVersion()]);
    expect(h.toast).toHaveBeenCalledTimes(1);
    expect(h.toast.mock.calls[0][0]).toMatchObject({ title: 'New version ready', duration: 0, action: { label: 'Refresh' } });
  });
});
