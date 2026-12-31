// Gallery demo "Adaptive reply" (Settings → Gallery → Comic Studio; docs/features/simple-creation.md): the same ask
// answered in the four voices — young, simple, balanced, detailed — each folded after the voice's shown sentences with
// the rest behind More (inline on wider screens, the 44 px row on a phone), and the next-step chips cut to the voice's
// cap. Synthetic only: an invented comic and invented replies; nothing reaches the server (a chip does nothing here).

import React from 'react';
import { cn } from '../../../lib/utils';
import type { ComicDoc, NextStep } from '../../../shared/comic/doc';
import { chipPolicy, CHIP_CAPS } from '../../../shared/comic/chipPolicy';
import { shapeReply, voiceProfile, type Surface, type Voice } from '../../../shared/comic/voice';
import { ChatMarkdown } from '../../chat/ChatMarkdown';
import { OVERLINE, RADIUS_PANEL } from '../../chat/studioDesign';
import { ReplyMore } from '../conversation/MessageItem';
import { NextStepChips, type ChipModel } from '../conversation/cards/NextStepChips';
import type { ComicStudioController } from '../useStudio';

/** One invented ask ("Make Mia's cape red and plan page 2"), answered the way each voice answers it. */
export const ADAPTIVE_REPLIES: Readonly<Record<Voice, string>> = {
  young:
    'Mia has a red cape now. Page 2 is planned too. It starts with a big chase on the roofs. Then Mia jumps over the gap and saves the cat. The moon is big and yellow.',
  simple:
    'Mia’s cape is red now. Page 2 is planned: the chase, then the rescue. I kept the night colours soft so the red stands out. The cat gets a small picture of its own just before the jump.',
  balanced:
    'Mia’s cape is red now. Page 2 is planned: a wide chase over the rooftops, then a close rescue. I kept the night colours soft so the red reads first. The cat gets one panel of its own before the jump. The last panel ends at the edge of the roof, so the reader turns the page to see the rescue.',
  detailed:
    'Mia’s cape is red in her picture and on page 1. Page 2 opens on a wide rooftop chase, then cuts close for the rescue. The night palette stays desaturated so the cape carries the eye. The cat gets its own beat panel before the jump, which slows the read. The chase runs left to right and the rescue turns back against it. The rescue lands on the page turn, so the reveal hits on the next spread.'
};

const STEPS: NextStep[] = [
  { label: 'Draw page 2', say: 'Draw page 2' },
  { label: 'Darker red', say: 'Make the cape a darker red' },
  { label: 'Add a sidekick', say: 'Add a sidekick for Mia' },
  { label: 'Change the look', say: 'Try another look' },
  { label: 'Read it', say: 'Read it to me' }
];

const VOICE_NAMES: Readonly<Record<Voice, string>> = {
  young: 'Young (under 13)',
  simple: 'Simple',
  balanced: 'Balanced',
  detailed: 'Detailed'
};

const GALLERY_STUDIO = {
  doc: { conversation: [], settings: {} } as unknown as ComicDoc,
  send: async () => undefined,
  runNextStep: async () => undefined,
  act: async () => undefined,
  messageBusy: false,
  byok: false,
  caps: null
} as unknown as ComicStudioController;

const Reply: React.FC<{ voice: Voice; surface: Surface }> = ({ voice, surface }) => {
  const profile = voiceProfile(voice, surface);
  const shaped = shapeReply(ADAPTIVE_REPLIES[voice], profile.shown);
  const chips: ChipModel[] = chipPolicy(
    STEPS.map((step) => ({ step })),
    { voice }
  );
  return (
    <div className="flex min-w-0 flex-col gap-2" data-adaptive-reply={voice}>
      <div className="min-w-0 text-[14px] leading-relaxed text-[var(--ds-ink)] [overflow-wrap:anywhere]">
        <ChatMarkdown text={shaped.text} className="comicstudio-md" />
      </div>
      {shaped.more && <ReplyMore id={`gallery-reply-more-${voice}-${surface}`} text={shaped.more} phone={surface === 'phone'} />}
      <NextStepChips chips={chips} studio={GALLERY_STUDIO} />
    </div>
  );
};

const Caption: React.FC<{ children: React.ReactNode }> = ({ children }) => <figcaption className={OVERLINE}>{children}</figcaption>;

export function AdaptiveReplyGallery() {
  const voices: Voice[] = ['young', 'simple', 'balanced', 'detailed'];
  return (
    <div className="flex flex-col gap-4" data-slot="adaptive-reply-gallery">
      <div className="grid gap-4 sm:grid-cols-2">
        {voices.map((voice) => (
          <figure key={voice} className={cn('m-0 space-y-2 border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-3', RADIUS_PANEL)}>
            <Caption>{`${VOICE_NAMES[voice]} · ${voiceProfile(voice, 'desktop').shown} sentences, then More · ${CHIP_CAPS[voice]} chips`}</Caption>
            <Reply voice={voice} surface="desktop" />
          </figure>
        ))}
      </div>
      <figure className={cn('m-0 max-w-sm space-y-2 border border-[var(--ds-hairline)] bg-[var(--ds-surface)] p-3', RADIUS_PANEL)}>
        <Caption>On a phone · More is a full-width row</Caption>
        <Reply voice="balanced" surface="phone" />
      </figure>
    </div>
  );
}

export default AdaptiveReplyGallery;
