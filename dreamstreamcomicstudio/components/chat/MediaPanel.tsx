import React, { useEffect, useId } from 'react';
import { ExternalLink } from 'lucide-react';
import { buttonClasses } from '../ds/Button';
import { DENSITY, FOCUS_RING, WIDGET_BODY, WIDGET_LABEL } from './studioDesign';
import { safeHref } from './artifacts/kit/format';
import { movePlayer, playVideo, usePlayer } from './video/playerStore';
import { PlayerControls, playerKeys, PlayerSlot } from './video/Player';
import { startOf, toVideoEmbed } from './videoEmbed';

export interface MediaPanelData {
  kind: 'video';
  url: string;
  title?: string;
  /** Original page URL (for "open original") when `url` is an embed/player URL. */
  sourceUrl?: string;
}

const Bar: React.FC<{ title?: string; children?: React.ReactNode }> = ({ title, children }) => (
  <div className="flex shrink-0 items-center gap-2 border-b border-[var(--ds-hairline)] bg-[var(--ds-raised)] px-3 py-1.5">
    <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--ds-ink)]">{title}</span>
    {children}
  </div>
);

const nothing = () => undefined;
const keys = playerKeys();

/** A video the app's own player knows: it goes on in the corner when the panel is closed, and has the same controls. */
const PanelVideo: React.FC<{ url: string; title: string; link?: string }> = ({ url, title, link }) => {
  const slot = useId();
  const { on, place, phase } = usePlayer((s) => ({ on: s.slot === slot, place: s.place, phase: s.phase }));
  // Opening the panel was the press.
  useEffect(() => {
    playVideo(slot, { url, title }, startOf(url));
  }, [slot, url, title]);
  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={keys}>
      <div className="grid min-h-0 flex-1 place-items-center">
        <PlayerSlot id={slot} className="aspect-video max-h-full min-h-[200px] w-full overflow-hidden">
          <button type="button" onClick={() => movePlayer('page')} className={`absolute inset-0 grid w-full place-items-center bg-[var(--ds-well)] ${WIDGET_LABEL} ${FOCUS_RING}`}>
            {place === 'mini' ? 'Playing in the corner. Press to bring it back.' : 'Playing in the wide view.'}
          </button>
        </PlayerSlot>
      </div>
      <div className="shrink-0 border-t border-[var(--ds-hairline)] bg-[var(--ds-raised)] px-3 py-1.5">
        {on && phase !== 'problem' ? <PlayerControls /> : (
          <p className={`m-0 ${WIDGET_BODY}`}>{link ? 'This video did not start here. Its own page is one press away, above.' : 'This video did not start here.'}</p>
        )}
      </div>
    </div>
  );
};

/** The side panel's viewer: a video that plays in place. Files, pictures and documents open in the reader (components/reader). */
export const MediaPanel: React.FC<{ data: MediaPanelData }> = ({ data }) => {
  const { url, title } = data;
  const original = safeHref(data.sourceUrl || url);
  const known = [data.sourceUrl, url].find((u) => u && toVideoEmbed(u));
  return (
    <div className="flex h-full w-full flex-col bg-black">
      <Bar title={title}>
        {original ? (
          <a href={original} target="_blank" rel="noopener noreferrer" aria-label="Open original" title="Open original" className={`${buttonClasses({ variant: 'ghost', size: 'icon' })} ${DENSITY.coarseSquare}`}>
            <ExternalLink aria-hidden="true" />
          </a>
        ) : null}
      </Bar>
      {known ? <PanelVideo url={known} title={title || 'Video'} link={original} /> : (
        <iframe
          title={title || 'Video'}
          src={url}
          referrerPolicy="strict-origin-when-cross-origin"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
          className="w-full flex-1 border-0"
        />
      )}
    </div>
  );
};
