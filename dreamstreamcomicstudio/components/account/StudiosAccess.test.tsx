// @vitest-environment jsdom
// "Your studios" in Settings: a studio is shown by its own mark, as in the studio menu (docs/design/brand.md).
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AccountAccess } from '../../services/studioAccessApi';

const access: AccountAccess = {
  account: { id: 'u1', email: 'a@x.dev', name: 'Alice', username: 'alice_1', since: null, plan: 'free', admin: false },
  confined: false,
  studios: [
    { id: 'comic_studio', label: 'Comic Studio', tagline: 'Comics', status: 'open', detail: '2 comics', href: '/?view=dashboard' },
    { id: 'chat_studio', label: 'Chat Studio', tagline: 'Chat', status: 'open', detail: '3 chats', href: '/?view=chat' },
    { id: 'stream_studio', label: 'Stream Studio', tagline: 'Go live', status: 'locked', detail: 'Not yet', href: '/live' },
    { id: 'baby_monitor', label: 'Baby monitor & family calls', tagline: 'A nursery camera', status: 'open', detail: '1 nursery', href: '/live#/monitor' }
  ]
};
vi.mock('../../services/studioAccessApi', async (orig) => ({ ...(await orig<object>()), fetchAccountAccess: async () => access, onAccountAccessChange: () => () => undefined }));

import { StudiosAccess } from './StudiosAccess';

describe('the studios an account has', () => {
  it('each studio wears its mark at 40 px; the baby monitor, no studio, a line icon in a tile', async () => {
    const { container } = render(<StudiosAccess />);
    await screen.findByText('Comic Studio');
    const marks = [...container.querySelectorAll('svg[data-mark]')];
    expect(marks.map((m) => m.getAttribute('data-mark'))).toEqual(['comic', 'chat', 'stream']);
    for (const mark of marks) expect(mark.getAttribute('class')).toContain('size-10');
  });
});
