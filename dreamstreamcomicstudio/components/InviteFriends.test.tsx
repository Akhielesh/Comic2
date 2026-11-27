import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { InviteFriends, joinedLine } from './InviteFriends';
import { getMemberReferral } from '../services/memberReferrals';
const auth = vi.hoisted(() => ({ user: { id:'one' } }));
vi.mock('../contexts/AuthContext', () => ({useAuth:() => auth}));
vi.mock('../services/memberReferrals', () => ({getMemberReferral: vi.fn()}));
afterEach(() => { vi.resetAllMocks(); auth.user.id='one'; });
it('shows only the owner’s verified count and shareable link, and supports manual copy',async () => {
  vi.mocked(getMemberReferral).mockResolvedValue({url:'https://comics.dreamstreamstudio.ai/?ref=aa',verifiedSignups:2});
  render(<InviteFriends/>);
  const link = await screen.findByRole('textbox',{name:'Your referral link'});
  fireEvent.click(screen.getByRole('button',{name:'Copy link'}));
  expect(await screen.findByRole('status')).toHaveTextContent('Your link is selected');
  expect(link).toHaveFocus();
  expect(screen.getByText('2 friends joined with your link.')).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:/send/i})).toBeNull();
});
it('says only what is true: who joined, never a reward that does not exist',async () => {
  expect(joinedLine(0)).toBe('No one has joined with your link yet.');
  expect(joinedLine(1)).toBe('1 friend joined with your link.');
  expect(joinedLine(3)).toBe('3 friends joined with your link.');
  expect(joinedLine(1200)).toBe('1,200 friends joined with your link.');
  for (const count of [0, 1, 3]) {
    vi.mocked(getMemberReferral).mockResolvedValueOnce({url:'https://comics.dreamstreamstudio.ai/?ref=aa',verifiedSignups:count});
    const view = render(<InviteFriends/>);
    await screen.findByRole('textbox',{name:'Your referral link'});
    // The landing's ban (landingCopy.test.tsx): no unbacked promise.
    expect(view.container.textContent).not.toMatch(/coming soon|reward|bonus|earn|credit/i);
    expect(view.container.querySelector('[data-slot="referral-count"]')).toHaveTextContent(joinedLine(count));
    view.unmount();
  }
});
it('clears the prior link on an account change and ignores a late response',async () => {
  let resolveOld!: (value:{url:string;verifiedSignups:number}) => void;
  vi.mocked(getMemberReferral).mockReturnValueOnce(new Promise(r => {resolveOld=r;}));
  vi.mocked(getMemberReferral).mockResolvedValueOnce({url:'new-owner',verifiedSignups:0});
  const view=render(<InviteFriends/>);
  auth.user.id='two';view.rerender(<InviteFriends/>);
  const link=await screen.findByRole('textbox');
  await act(async()=>resolveOld({url:'first-owner',verifiedSignups:10}));
  expect(link).toHaveValue('new-owner');
});
