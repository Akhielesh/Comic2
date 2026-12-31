// Made-up mail for the gallery. Nobody in it exists, the addresses end in example.org, and nothing here can be sent.
import React from 'react';
import { emailComposeLinks, type EmailComposeArtifact, type EmailDraftArtifact, type EmailInboxArtifact, type EmailMessage } from '../../../apiTypes';
import { brandKitById } from '../../../packages/platform-core/src/brand';
import { renderEmail, reviewEmail } from '../../../packages/platform-core/src/email';
import { EmailCompose } from '../artifacts/EmailCompose';
import { EmailDraftCard } from '../artifacts/EmailDraftCard';
import { EmailTerminal } from '../artifacts/EmailTerminal';
import { DensityProvider } from '../artifacts/kit';
import type { GalleryDemo } from '../ComponentGallery';
import { agoIso, relDay } from './demoDates';

const ME = 'sam@example.org';
const url = 'https://mail.google.com/';
const day = (n: number): string => new Date(`${relDay(n)}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
const mail = (id: string, minutes: number, name: string, address: string, subject: string, text: string, more: Partial<EmailMessage> = {}): EmailMessage => ({
  id, threadId: null, subject, from: { name, email: address }, to: ME, snippet: text.replace(/\s+/g, ' ').slice(0, 190), date: agoIso(minutes), category: 'primary', url, html: '', text, ...more
});

const H = 60;
const D = 24 * H;

/** The inbox of somebody who runs a small studio, on the day the card is looked at. */
export const mailDemo = (box: 'inbox' | 'unread' = 'inbox'): EmailInboxArtifact => {
  const cover = mail('d1', 3 * D + 2 * H, 'Marcus Hale', 'marcus@example.org', 'Cover of the winter issue', 'Hi Sam,\n\nThe printer needs the cover by Friday. Which of the two photos do you want on it, the pier or the greenhouse? Both files are here at full size.\n\nMarcus', {
    hasAttachments: true,
    // Made-up names: there is no file behind them to open.
    attachments: [
      { attachmentId: '', filename: 'Cover, the pier.jpg', mimeType: 'image/jpeg', size: 4_310_000 },
      { attachmentId: '', filename: 'Cover, the greenhouse.jpg', mimeType: 'image/jpeg', size: 3_870_000 },
      { attachmentId: '', filename: 'Winter issue, pages 1 to 24.pdf', mimeType: 'application/pdf', size: 9_120_000 }
    ]
  });
  cover.conversation = [
    mail('d0', 6 * D, 'Marcus Hale', 'marcus@example.org', 'Cover of the winter issue', 'The photographer sends her pictures tomorrow. I will pick two for you.'),
    mail('d00', 5 * D, 'Sam', ME, 'Re: Cover of the winter issue', 'Good. Something with water would suit the first story.'),
    { ...cover, conversation: undefined }
  ];
  const emails = [
    mail('m1', 2 * H + 10, 'Dana Petrov', 'dana@example.org', 'Review on Thursday', 'Hi Sam,\n\nCould we move the review to 14:30? The big room is free then, and Lee can join from home.\n\nThe notes from last time are in the same folder as before.\n\nDana', { unread: true }),
    cover,
    mail('m3', 27 * H, 'Ines Carvalho', 'ines@example.org', 'Your talk in March', 'We would love to have you at the reading in March. Please let me know by the end of the week, then your name goes on the poster.', { unread: true, starred: true }),
    mail('m4', 9 * H, 'Harbour Power', 'service@power.example.org', 'Your bill is ready', `Amount due: €48.20 by ${day(4)}. It covers one month at the studio. Nothing is collected by itself.`, { category: 'updates' }),
    mail('m5', 5 * H, 'Lee Ortiz', 'lee@example.org', 'Notes from the shop visit', 'The new shelves are in and the window looks good. I wrote down what is still missing, no hurry.', { unread: true, hasAttachments: true, attachments: [{ attachmentId: '', filename: 'Shop visit.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 48_200 }] }),
    mail('m6', 11 * H, 'Quayside Library', 'desk@library.example.org', 'Two books are ready for you', 'They are held at the front desk for ten days.', { bulk: true, unread: true }),
    mail('m7', 30 * H, 'Harbour Weekly', 'newsletter@weekly.example.org', 'Five walks for a clear winter day', 'Would you rather start by the lighthouse or in the old town? Both are flat and take two hours.', { bulk: true }),
    mail('m8', 2 * D + 4 * H, 'Paper and Ink', 'orders@paper.example.org', 'Your order is on its way', 'Six boxes of drawing paper left our shop this morning.', { bulk: true, category: 'updates' }),
    mail('m9', 4 * D, 'Anton Weiss', 'anton@example.org', 'Thank you', 'The evening was lovely. The photos follow when I have sorted them.')
  ];
  return {
    box, category: 'primary', account: ME, accountLabel: ME, connectionId: 'sample', nextCursor: null, fetchedAt: agoIso(4),
    emails: box === 'unread' ? emails.filter((m) => m.unread) : emails,
    ...(box === 'inbox' ? { waiting: [mail('w1', 5 * D + 3 * H, 'Sam', ME, 'Quote for the shelves', 'Hello Priya, can you send the new quote with the oak version?', { to: 'Priya Nair <priya@example.org>', lastFromMe: true, inThread: 3 })] } : {})
  };
};

/** Long names, other scripts, two accounts, no subject, and a hundred mails. */
export const mailHardDemo = (): EmailInboxArtifact => ({
  box: 'inbox', aggregated: true, connectionId: 'sample', account: '', accountLabel: '2 accounts', fetchedAt: agoIso(70),
  accounts: [{ connectionId: 'sample', account: ME }, { connectionId: 'sample-2', account: 'studio@example.org' }],
  emails: [
    mail('h1', 40, 'ليلى حداد', 'layla@example.org', 'موعد الأسبوع القادم', 'هل يمكنك الحضور يوم الخميس الساعة الثالثة؟ القاعة جاهزة.', { unread: true, connectionId: 'sample', account: ME }),
    mail('h2', 8 * D, 'Maximiliane Oberhuber-Schreckenbach von der Donaudampfschifffahrtsgesellschaft', 'm@example.org', 'Donaudampfschifffahrtsgesellschaftskapitänsmütze', 'Können Sie die Rechnungsadresse bis Freitag bestätigen?', { connectionId: 'sample-2', account: 'studio@example.org' }),
    mail('h3', 3 * D, 'Kiyomi Tanaka', 'kiyomi@example.org', '(no subject)', '来週の打ち合わせは何時がいいですか？', { connectionId: 'sample-2', account: 'studio@example.org' }),
    mail('h4', 12 * D, 'Wasserwerk Süd', 'konto@wasser.example.org', 'Rechnung', `Rechnung über 1.248,50 €, zahlbar bis ${new Date(`${relDay(-3)}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })}.`, { connectionId: 'sample', account: ME }),
    ...Array.from({ length: 96 }, (_, i) => mail(`h${10 + i}`, (i + 2) * 190, ['Harbour Weekly', 'Quayside Library', 'Paper and Ink', 'Tide Tables'][i % 4], 'news@example.org', `Issue ${220 - i}`, 'What is on this week, and one thing to read slowly.', { bulk: true, connectionId: i % 2 ? 'sample' : 'sample-2', account: i % 2 ? ME : 'studio@example.org' }))
  ]
});

const compose = (d: { to: string; cc?: string; subject: string; body: string }): EmailComposeArtifact => {
  const { gmailUrl, mailto } = emailComposeLinks({ to: d.to ? [d.to] : [], subject: d.subject, body: d.body });
  return { ...d, account: ME, gmailUrl, mailto };
};
const composeDemo = compose({
  to: 'dana@example.org',
  subject: 'Re: Review on Thursday',
  body: 'Hi Dana,\n\n14:30 works for me, and the big room is a good idea. I will bring the two covers so that we can choose one together.\n\nCould you send Lee the link, so he can join from home?\n\nThank you,\nSam'
});
const wrongDay = new Date(`${relDay(9)}T12:00:00`);
/** Everything a draft can still lack: a person, a name to fill in, a file that is not there, a weekday of another date. */
const composeHardDemo = compose({
  to: '',
  subject: 'The quote for the shelves',
  body: `Dear [Name],\n\nPlease find Quote oak.pdf attached. We could put the shelves up on ${new Date(wrongDay.getTime() + 86_400_000).toLocaleDateString('en-GB', { weekday: 'long' })}, ${wrongDay.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}, if that suits you.\n\nKind regards,\nSam`
});

const said = (text: string) => [{ text }];
const openingDoc: EmailDraftArtifact['doc'] = {
  v: 1, mode: 'compose', subject: 'We open the studio on Friday', preheader: 'Tours, a short talk and drinks on the roof. Tell us by Wednesday if you come.',
  to: [{ address: 'dana@example.org', name: 'Dana Petrov' }, { address: 'press@news.example.org' }], cc: [{ address: 'marcus@example.org', name: 'Marcus Hale' }],
  blocks: [
    { type: 'heading', id: 'h1', level: 1, runs: said('We open the doors on Friday') },
    { type: 'paragraph', id: 'p1', runs: said('Hi Dana, the new studio is ready at last. Come from six in the evening for a walk through the rooms, a ten-minute talk about the first year, and drinks on the roof.') },
    { type: 'list', id: 'l1', ordered: false, items: [{ runs: said('18:00, doors and a walk through the studio') }, { runs: said('18:45, the first year in ten minutes') }, { runs: said('19:15, drinks on the roof') }] },
    { type: 'button', id: 'b1', label: 'I am coming', href: 'https://studio.example.org/opening/rsvp' },
    { type: 'paragraph', id: 'p2', runs: [{ text: 'How to find us and where to park is on the ' }, { text: 'event page', link: { href: 'https://studio.example.org/opening' } }, { text: '.' }] }
  ],
  signature: 'Sam\nHarbour Studio'
};
/** What the server's tool returns for this draft when the person named Dana and Marcus. */
const drafted = (doc: EmailDraftArtifact['doc'], userTyped: string[]): EmailDraftArtifact => {
  const { html, text } = renderEmail(doc, brandKitById(doc.brand));
  const review = reviewEmail(doc, { mode: doc.mode, participants: [], userTyped });
  const { gmailUrl, mailto } = emailComposeLinks({ to: review.prefill.to.map((r) => r.address), cc: review.prefill.cc.map((r) => r.address), subject: doc.subject, body: text });
  return { draftId: 'sample', doc, html, text, review, gmailUrl, mailto, governed: true };
};
export const emailDraftDemo = drafted(openingDoc, ['dana@example.org', 'marcus@example.org']);
const emailDraftHardDemo = drafted({
  v: 1, mode: 'compose', subject: 'دعوة إلى افتتاح الاستوديو', to: [], blocks: [
    { type: 'paragraph', id: 'p1', runs: said('مرحبا [Name]، يسعدنا أن تكون معنا يوم الجمعة. البرنامج كاملا في الملف المرفق: programme.pdf') },
    { type: 'paragraph', id: 'p2', runs: [{ text: 'www.example.org', link: { href: 'https://another-place.example.com/a/very/long/address/that/does/not/match/the/words/it/stands/under' } }] }
  ]
}, []);

const emptyMail: EmailInboxArtifact = { box: 'unread', category: 'primary', account: ME, connectionId: 'sample', emails: [], fetchedAt: agoIso(2) };

export const MAIL_DEMOS: GalleryDemo[] = [
  { title: 'Mail sorted by what to do (who waits for an answer · what is due · open a conversation in place)', type: 'email_inbox', category: 'News & knowledge', node: <EmailTerminal data={mailDemo()} /> },
  { title: 'Mail, at a glance', type: 'email_inbox', category: 'News & knowledge', node: <DensityProvider value="compact"><EmailTerminal data={mailDemo()} /></DensityProvider> },
  { title: 'Mail from two accounts, a hundred of them, in other languages', type: 'email_inbox', category: 'News & knowledge', state: true, node: <EmailTerminal data={mailHardDemo()} /> },
  { title: 'Mail not read yet', type: 'email_unread', category: 'News & knowledge', node: <EmailTerminal data={mailDemo('unread')} /> },
  { title: 'Mail not read yet, with nothing in it', type: 'email_unread', category: 'News & knowledge', state: true, node: <EmailTerminal data={emptyMail} /> },
  { title: 'A mail to go over (write on it · shorter, warmer, more formal · your own mail sends it)', type: 'email_compose', category: 'News & knowledge', node: <EmailCompose data={composeDemo} /> },
  { title: 'A mail to go over, with what is still missing', type: 'email_compose', category: 'News & knowledge', state: true, node: <EmailCompose data={composeHardDemo} /> },
  { title: 'A designed mail (as it looks on a computer and a phone · a suggested address stays out until you add it · every link listed)', type: 'email_draft', category: 'News & knowledge', node: <EmailDraftCard data={emailDraftDemo} /> },
  { title: 'A designed mail with nobody in it, a gap, a file that is not there and a link that goes elsewhere', type: 'email_draft', category: 'News & knowledge', state: true, node: <EmailDraftCard data={emailDraftHardDemo} /> }
];
