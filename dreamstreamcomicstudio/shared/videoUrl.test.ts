import { describe, expect, it } from 'vitest';
import { youtubeVideoId, youtubeVideoIdsIn, youtubeWatchUrl } from './videoUrl';

const ID = 'aB3_-xY9zQ1';

describe('the video a link points at', () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?list=PL1&v=${ID}&t=90s`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}?feature=share`,
    `https://www.youtube-nocookie.com/embed/${ID}`
  ])('%s', (url) => expect(youtubeVideoId(url)).toBe(ID));

  it.each(['https://www.youtube.com/@somechannel', 'https://www.youtube.com/playlist?list=PL1', 'https://youtu.be/short', `https://example.org/watch?v=${ID}`, `https://youtube.com.example.org/watch?v=${ID}`, `ftp://youtu.be/${ID}`, 'not a link', ''])('is none for %s', (url) =>
    expect(youtubeVideoId(url)).toBeNull());

  it('reads them out of a message: once each, in order, with or without https', () => {
    expect(youtubeVideoIdsIn(`Is https://youtu.be/${ID}, real? And (www.youtube.com/watch?v=AAAAAAAAAAA)! Again youtu.be/${ID}.`)).toEqual([ID, 'AAAAAAAAAAA']);
    expect(youtubeVideoIdsIn('no link here')).toEqual([]);
  });

  it('writes its address', () => expect(youtubeVideoId(youtubeWatchUrl(ID))).toBe(ID));
});
