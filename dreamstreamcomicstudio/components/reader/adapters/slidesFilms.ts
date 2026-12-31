// Films and sounds that are inside the file, played on the slide where they stand. Nothing of them is read before somebody
// presses play, and one that is only a link to somewhere else was left out when the file was washed.
import { cn } from '../../../lib/utils';
import type { SlidePiece } from '../../../packages/platform-read/src/pptxText';
import { FOCUS_RING, OVERLAY, WIDGET_LABEL_SIZE } from '../../chat/studioDesign';
import type { SlideBook } from './slidesBook';
import { per } from './slidesWords';

type Film = SlidePiece & { as: 'film' | 'sound' };
const MIME: Readonly<Record<string, string>> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', ogv: 'video/ogg', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg' };
const PLAY = 'M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5Z';

const play = async (book: SlideBook, film: Film, holder: HTMLElement, button: HTMLButtonElement): Promise<void> => {
  const { part, ending = '', box, as } = film;
  if (!part || !box || button.getAttribute('aria-busy')) return;
  button.setAttribute('aria-busy', 'true');
  const fail = (): void => {
    const say = document.createElement('p');
    say.className = cn('pointer-events-auto absolute m-0 max-w-72 -translate-x-1/2 -translate-y-1/2 px-3 py-2 text-center', OVERLAY, WIDGET_LABEL_SIZE);
    say.setAttribute('role', 'alert');
    say.style.left = button.style.left;
    say.style.top = button.style.top;
    say.textContent = `This ${as} cannot be played here. Download the file to play it.`;
    holder.querySelector(`[data-film="${CSS.escape(part)}"]`)?.remove();
    button.replaceWith(say);
  };
  const url = MIME[ending] ? await book.filmUrl(part, MIME[ending]).catch(() => null) : null;
  if (!button.isConnected) return;
  if (!url) return fail();
  const player = document.createElement(as === 'film' ? 'video' : 'audio');
  player.controls = true;
  player.dataset.film = part;
  player.setAttribute('aria-label', film.alt || (as === 'film' ? 'Film' : 'Sound'));
  if (player instanceof HTMLVideoElement) player.playsInline = true;
  player.className = cn('pointer-events-auto absolute', as === 'film' ? 'bg-[black] object-contain' : 'h-11 w-72 max-w-full -translate-x-1/2 -translate-y-1/2');
  player.style.cssText = as === 'film' ? `left:${per(box.x)};top:${per(box.y)};width:${per(box.width)};height:${per(box.height)}` : `left:${button.style.left};top:${button.style.top}`;
  // The page's own keys (space, arrows) are the player's while it has the focus.
  player.onkeydown = (e: KeyboardEvent) => void (e.key === 'Escape' || e.stopPropagation());
  player.addEventListener('error', fail, { once: true });
  player.src = url;
  holder.append(player);
  button.hidden = true;
  player.focus({ preventScroll: true });
  await player.play().catch(() => undefined);
};

/** Put the buttons of a slide's films and sounds into `holder`, which lies over the slide. */
export const putFilms = (book: SlideBook, number: number, holder: HTMLElement): void => {
  holder.replaceChildren();
  for (const film of book.slide(number).pieces) {
    if ((film.as !== 'film' && film.as !== 'sound') || !film.part || !film.box) continue;
    const button = document.createElement('button');
    button.className = cn('pointer-events-auto absolute grid size-12 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-[var(--ds-ink)] text-[var(--ds-canvas)] shadow-[shadow:var(--ds-shadow-lift)] aria-busy:opacity-60', FOCUS_RING);
    button.type = 'button';
    button.style.left = per(film.box.x + film.box.width / 2);
    button.style.top = per(film.box.y + film.box.height / 2);
    button.setAttribute('aria-label', `Play ${film.alt || (film.as === 'film' ? 'the film' : 'the sound')}`);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'size-5 fill-current');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', PLAY);
    svg.append(path);
    button.append(svg);
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      void play(book, film, holder, button);
    });
    holder.append(button);
  }
};
