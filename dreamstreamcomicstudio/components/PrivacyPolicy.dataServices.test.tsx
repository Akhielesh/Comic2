import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PrivacyPolicy } from './PrivacyPolicy';

// The privacy page names every place research words, Chat questions and the approximate location go, in the same
// list as the other third parties (section 3), on the day the features ship.
const item = (label: string) => {
  render(<PrivacyPolicy />);
  const li = screen.getByText(label).closest('li');
  expect(li).not.toBeNull();
  return li as HTMLElement;
};

describe('privacy policy: research and live data services', () => {
  it('research in Comic Studio: only the short search words go to Wikipedia and Wikimedia Commons, not the pages', () => {
    const li = item('Research in Comic Studio:');
    expect(li).toHaveTextContent(/when you search, or when the Director looks up a known story, place or period for your comic/i);
    // What the code enforces: the query is 2-120 characters (routes/comic.ts research route, tools/research.ts) and
    // nothing else of the comic is sent. What it does not enforce (what those words are) is not promised.
    expect(li).toHaveTextContent(/only the short search words \(up to 120 characters\) go to Wikipedia and Wikimedia Commons, not your pages or script/i);
    expect(li).not.toHaveTextContent(/never your script|the public name/i);
    expect(li).toHaveTextContent(/picture previews .* load from Wikimedia/i);
  });

  it('live data in Chat: the question, and for local answers the approximate city, go to the service that answers', () => {
    const li = item('Live data in Chat:');
    expect(li).toHaveTextContent(/your question, and for local answers your approximate city, go to the data service that answers it/i);
    for (const service of [
      'MET Norway',
      'Open-Meteo',
      'OpenStreetMap',
      'Foursquare',
      'Yahoo Finance',
      'Stooq',
      'Alpaca',
      'CoinGecko',
      'Google News',
      'Amadeus',
      'aviationstack',
      'Wikipedia'
    ]) {
      expect(li).toHaveTextContent(service);
    }
    // The list is not presented as complete when it is not.
    expect(li).toHaveTextContent(/other public data services/i);
  });

  it('approximate location in Chat: Cloudflare’s approximate city, never the IP address', () => {
    const li = item('Approximate location in Chat:');
    expect(li).toHaveTextContent(/when your browser does not share your location, we use the approximate city that our network provider, Cloudflare, attaches to each request/i);
    // The city sits in the assistant's context, which resolves "my area" and "local news" from it, so a news or web
    // search the assistant writes can carry it: the line says so instead of promising the country alone.
    expect(li).toHaveTextContent(/goes to the assistant and to the services that answer you, such as weather, maps and places, and news or web search when you ask about your area/i);
    expect(li).not.toHaveTextContent(/only the country/i);
    expect(li).toHaveTextContent(/your IP address is not sent to them/i);
  });

  it('the three lines sit in the third-party list of section 3', () => {
    render(<PrivacyPolicy />);
    const list = screen.getByText('Supabase:').closest('ul') as HTMLElement;
    for (const label of ['Research in Comic Studio:', 'Live data in Chat:', 'Approximate location in Chat:']) {
      expect(within(list).getByText(label)).toBeInTheDocument();
    }
  });
});

describe('privacy policy: a linked GitHub account', () => {
  it('says what goes to GitHub, what the model reads, and where the code runs', () => {
    render(<PrivacyPolicy />);
    const list = screen.getByText('Supabase:').closest('ul') as HTMLElement;
    const li = within(list).getByText('GitHub, if you connect it:').closest('li') as HTMLElement;
    // connectors/github/contract.ts: linking opens reading, and a yes for one repository opens commits and runs there.
    expect(li).toHaveTextContent(/once connected, Chat can read every repository that account can see; it changes or runs nothing in one until you allow it/i);
    expect(li).toHaveTextContent(/commits, commands to run, pull requests and issues, is sent to GitHub and stays in your GitHub account/i);
    // The repo_ tools are connector tools (server/src/ai/privacy/connectorData.ts): a free turn is not offered them.
    expect(li).toHaveTextContent(/what Chat reads in your repositories goes to the AI model that answers you; Chat uses GitHub only with standard models, not with free ones/i);
    // connectors/github/runs.ts starts the run in the person's repository; its output comes back in the run card.
    expect(li).toHaveTextContent(/code runs on your own GitHub Actions, not on our servers, and the end of its output is kept with your chat/i);
  });

  it('says what is stored, and what disconnecting does for a sign-in and for a pasted token', () => {
    render(<PrivacyPolicy />);
    const keys = screen.getByText('Keys saved to your account:').closest('ul') as HTMLElement;
    const li = within(keys).getByText('Your GitHub connection:').closest('li') as HTMLElement;
    // connectors/store.ts encrypts the tokens; the login, the name, the date, the allowed repositories and where work
    // branches started (connectors/github/grants.ts) sit with the connection.
    expect(li).toHaveTextContent(/your GitHub sign-in, or the token you paste, encrypted on our servers, with your GitHub name, when you connected it, the list of repositories you allowed and, for work that did not start from the default branch, the names of its branch and the one it started from/i);
    expect(li).toHaveTextContent(/disconnecting GitHub deletes it from our servers/i);
    // connectors/disconnect.ts takes a sign-in back and leaves a token the person made. GitHub can be down, so "ask".
    expect(li).toHaveTextContent(/if you signed in at GitHub, we also ask GitHub to end our access; a token you made yourself is yours to delete there/i);
  });
});

describe('privacy policy: the artwork backup', () => {
  it('names the backup and its processor among the third parties', () => {
    render(<PrivacyPolicy />);
    const list = screen.getByText('Supabase:').closest('ul') as HTMLElement;
    const li = within(list).getByText('Artwork backup (Cloudflare R2):').closest('li') as HTMLElement;
    expect(li).toHaveTextContent(/a private backup copy of Comic Studio artwork, including your drafts and the reference photos/i);
    // What the worker and the manifest SQL enforce: no quarantine, no Image Studio pictures.
    expect(li).toHaveTextContent(/does not copy images while they are held for safety review, or Image Studio pictures/i);
    expect(li).toHaveTextContent(/never public/i);
  });

  it('says how long copies of deleted artwork stay', () => {
    render(<PrivacyPolicy />);
    const retention = screen.getByText(/When artwork is deleted from Comic Studio/).closest('p') as HTMLElement;
    // RETENTION_MS in artwork-backup/worker/index.mjs.
    expect(retention).toHaveTextContent(/its backup copies are removed about 30 days later/i);
    // A hold moves the image to q/ and deletes the original: the sweep treats the original like deleted artwork.
    expect(retention).toHaveTextContent(/Images held for safety review are not copied; a copy made before an image was held is removed about 30 days after the hold/i);
    // isPhoto in the worker: the ref lane (reference photos, a handmade book's photos and flats) goes at the next scan.
    expect(retention).toHaveTextContent(/Photos you add to a comic, including the photos of a handmade book and the pages straightened from them, leave the backup sooner/i);
  });
});
