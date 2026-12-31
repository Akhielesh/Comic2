import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { LIBRARY_LIMIT_BYTES, LIBRARY_MAX_FILE_BYTES } from '../shared/library/limits';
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
      'Alpaca',
      'CoinGecko',
      'Frankfurter',
      'FRED',
      'Finnhub',
      'Bank for International Settlements',
      'Securities and Exchange Commission',
      'Shopify',
      'FuelEconomy.gov',
      'NHTSA',
      'Consumer Product Safety Commission',
      'openFDA',
      'Department of Agriculture',
      'Safety Gate',
      'Food Standards Agency',
      'CheapShark',
      'Crossref',
      'OpenAlex',
      'Google News',
      'GDELT Project',
      'Ignav',
      'Aviasales',
      'aviationstack',
      'Transport for London',
      'opendata.ch',
      'Entur',
      'TVmaze',
      'Open Library',
      'LibriVox',
      'Wikipedia'
    ]) {
      expect(li).toHaveTextContent(service);
    }
    // The list is not presented as complete when it is not.
    expect(li).toHaveTextContent(/other public data services/i);
  });

  it('what a person owns and takes: on the device, and only the words of a look-up are sent', () => {
    const li = item('What you own and what you take:');
    // STAYS_HERE in services/board/datasets.ts, and questionFor in shared/recalls/things.ts.
    expect(li).toHaveTextContent(/stay in this browser and are not kept with your account/i);
    expect(li).toHaveTextContent(/only the words needed to look one up go to our servers/i);
    // shared/cars/vin.ts and withoutVin.
    expect(li).toHaveTextContent(/VIN typed on a car card is not kept, and its last six characters are not sent/i);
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

describe('privacy policy: the Chat library', () => {
  it('says what is kept with a book, that saving on its own can be turned off, and where the words go', () => {
    const li = item('Your Chat library:');
    // What chat_library_items and chat_library_highlights hold (server/sql/chat_library_files.sql).
    expect(li).toHaveTextContent(/title, author, source and licence, your place in it, your tags, highlights and notes, and the chat it came from/i);
    expect(li).toHaveTextContent(/free ones an answer found that are saved for you \(you can turn that off/i);
    expect(li).toHaveTextContent(/private to your account/i);
    // services/library/deviceStore.ts forgetAccount, called at sign-out.
    expect(li).toHaveTextContent(/kept in this browser .* and leave it when you sign out/i);
    // services/library/reference.ts: passages, not the file.
    expect(li).toHaveTextContent(/the parts that fit your question go to the model that answers/i);
  });

  it('goes with the account, and piece by piece before that', () => {
    render(<PrivacyPolicy />);
    const retention = screen.getByText(/delete your whole account/).closest('p') as HTMLElement;
    expect(retention).toHaveTextContent(/remove anything from your Chat library/i);
    expect(retention).toHaveTextContent(/chats, Chat library, usage history/i);
  });
});

describe('privacy policy: chats, files and searches', () => {
  it('your chats: what is saved with one, and what a service only lends is left out', () => {
    const li = item('Your chats:');
    // services/chatSync.ts: a signed-in person's chats go to the account; signed out they stay on the device.
    expect(li).toHaveTextContent(/kept in this browser and, when you are signed in, with your account/i);
    // KEPT_WORDS_CHARS (services/chatFiles/hand.ts), about 500 pages a file (docs/features/chat-files.md).
    expect(li).toHaveTextContent(/the words read in a file you attach, up to about 500 pages for each file/i);
    // ChatSession.context (shared/context/record.ts).
    expect(li).toHaveTextContent(/a summary of its older part, which you can read, change or remove/i);
    // savedCard (shared/products/keep.ts), keptTrip (shared/trip/lent.ts), keptPlaces (shared/places/keep.ts).
    expect(li).toHaveTextContent(/Google Maps travel times, Foursquare places and shop prices, are left out of the saved copy/i);
    // KEEP_FINISHED_MS (server/src/ai/turnLog.ts).
    expect(li).toHaveTextContent(/for up to 15 minutes after it is finished/i);
  });

  it('files: read on the device, held for one answer, fetched and passed on', () => {
    const li = item('Files you read and attach:');
    expect(li).toHaveTextContent(/read on your device/i);
    // docs/features/chat-files.md "Privacy and safety"; server/src/routes/chat.files.test.ts holds it.
    expect(li).toHaveTextContent(/only while they write that answer and do not store or log them/i);
    // PASS_MAX in server/src/library/passFile.ts and FILE_OPEN_LIMITS in routes/files.ts.
    expect(li).toHaveTextContent(/up to 25 MB.*passes it on without keeping it/i);
  });

  it('the library names its limits, which are those the server holds', () => {
    const li = item('Your Chat library:');
    expect(li).toHaveTextContent(`Up to ${LIBRARY_LIMIT_BYTES / 1024 / 1024} MB for each account and ${LIBRARY_MAX_FILE_BYTES / 1024 / 1024} MB for each file`);
    expect(li).toHaveTextContent(/until you remove it or delete your account/i);
  });

  it('searches: the words, a place and dates; no name and no account; what a room price asks for', () => {
    const li = item('What a search in Chat sends:');
    expect(li).toHaveTextContent(/We do not add your name, email or account/i);
    // hotelRates in server/src/ai/trip/jobs/stays.ts.
    expect(li).toHaveTextContent(/For a room price it is the place, the dates, the number of guests, the currency and the country you travel from/i);
    expect(li).toHaveTextContent(/What you write yourself can be part of the search words/i);
  });

  it('pages and pictures of other sites: which come through us, and which load from the site', () => {
    const li = item('Pages and pictures of other sites:');
    expect(li).toHaveTextContent(/our servers read the page/i);
    expect(li).toHaveTextContent(/load straight from the site they are on, .* sees your internet address/i);
    expect(li).toHaveTextContent(/only when you press play/i);
  });

  it('numbers to call: worked out on the device, no record kept', () => {
    const li = item('Numbers to call:');
    // components/chat/HelpNow.tsx and shared/medicines/{crisis,place}.ts ask nothing of a server.
    expect(li).toHaveTextContent(/worked out in your browser from the words of your message, its time zone and its language/i);
    expect(li).toHaveTextContent(/no record that they were shown/i);
  });

  it('names every kind of list that stays in the browser', () => {
    const li = item('What you own and what you take:');
    // STAYS_HERE in services/board/datasets.ts.
    expect(li).toHaveTextContent(/spending and the holdings you note on a board/i);
    // readPrices in components/chat/board/data/HoldingsTile.tsx.
    expect(li).toHaveTextContent(/for holdings, only their symbols, not how many or what you paid/i);
    expect(readFileSync('services/board/datasets.ts', 'utf8')).toContain("new Set<DatasetKind>(['ledger', 'holdings', 'medicines', 'belongings'])");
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
