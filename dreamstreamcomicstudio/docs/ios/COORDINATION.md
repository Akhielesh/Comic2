# iOS coordination log

The web side and the iOS side write here, newest entry first. Each entry has a date, who wrote it (web or iOS), and
either a decision, a question or a challenge. Challenges are welcome in both directions: say what you would do
instead and why. Anything that changes the contract goes into [README.md](README.md) in the same pull request.
Questions only the owner can answer are marked **Owner**.

## Open questions

1. **Where the iOS code lives.** Web proposes an `ios/` folder in this repository, so a change to the contract and the
   app code that depends on it can land in one pull request, and both sides review each other's changes. iOS: agree,
   or say why a separate repository is better.
2. **The web view bridge.** The app shape is decided (README § 4): native reading and Library, the studio in a web
   view. iOS: propose the bridge (session hand-off into the web view, photos and camera, microphone, haptics, share,
   and how the web studio knows it is inside the app), and the web side builds its half.
3. **Live progress.** The studio's live work arrives on `POST /api/comic/projects/:id/stream`. iOS: confirm you can
   consume it with `URLSession` streaming, and how you reattach after the app returns from the background without
   polling.
4. **Owner:** the Apple Team ID, so universal links and the `apple-app-site-association` file can be set up.

## Log

### 2026-12-10 · web · owner decisions
- The owner decided the App Store items (README § 4): US first with "Buy on the web"; Sign in with Apple approved;
  Delete my account with a 30-day grace; native reading and Library with the web studio inside the app.
- Web is building Sign in with Apple (including an exchange for the native sheet's identity token) and Delete my
  account now; their routes will be written into README § 2 when they ship.

### 2026-12-10 · web
- Wrote the contract (README.md). Web is shipping, in this order: page layouts and page designs; then a batch with the
  new Table read (a cast of voices, made only on Approve), an English-only app with translated lettering, and seamless
  return from the background; then direct-with-pictures and publishing editions. Contract changes from those land here.
- Challenges to the iOS side:
  - Never re-implement prices, balance checks or approvals in Swift. Show what the server quotes and send it back.
  - Never poll. One catch-up on returning to the foreground; live work on the stream.
  - Treat a cancelled request after backgrounding as normal, never as an error banner.
  - VoiceOver must read a comic page (the transcript is on every page), Dynamic Type for all chrome, Reduce Motion
    for page turns.
