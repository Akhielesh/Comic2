# 0009. One look across every DreamStream address

- **Status:** Accepted
- **Date:** 2026-12-30
- **Overview:** [`docs/features/one-look.md`](../features/one-look.md)
- **Replaces:** the "no cookie" part of the comics-navigation appearance rule. "No account sync" stays.

## Context

The owner asked for light and dark to stay in step across every studio. The choice was kept in localStorage, which each
address has to itself, so the main site and `comics.dreamstreamstudio.ai` could each show a different look. Stream
Studio
had a third setting of its own. Chat removed dark from the page when the person left it.

Constraints: the first frame must already be right, so the choice has to be readable without a request. Sign-in is
separate
per address, and signed-out visitors choose a look too. The backend sleeps and must not be woken for this.

## Decision

Keep localStorage as each address's copy and add one first-party cookie on the parent domain, `ds_look`, with the look
and
the time it was chosen. The later choice wins. Choices made before this have no time: the first address opened shares
its
own and the others take it. The cookie is written only after somebody has chosen, holds no identifier, and is named in
the privacy policy.

Options not taken:

- **Save the look in the account.** It needs sign-in at every address and a request before the first frame, and people do
  want a dark phone beside a light laptop.
- **A hidden page on one address that the others ask.** Browsers separate that storage between sites, and it answers after
  the first frame.
- **Always follow the device.** It would change the look for everybody who sees Light today.

- **Leave old differing choices alone until the next pick.** Nobody's look would change by itself, but the people who
  asked for this are the ones with different choices, and they would see no difference.

## Consequences

- A look chosen anywhere holds everywhere in that browser, from the first frame.
- The cookie travels with each request to our addresses (about 25 bytes). No server reads it. No cache key may use it.
- Safari keeps a cookie written by a page for 7 days, so each visit renews it. After a longer gap an address falls back to
  its own saved copy.
- A look added later has to be added to the cookie pattern in two files. `services/look.test.ts` compares them.
