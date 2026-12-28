# Voice dictation (on-device Whisper)

Dictation transcribes speech **fully in the browser** with open-source Whisper via
transformers.js — WebGPU where the engine that runs has it and the device has a usable GPU,
WASM otherwise. Audio never leaves the
device; no API key or inference service is involved. The browser's own online
dictation (Web Speech) is offered as the instant alternative. Reading words back aloud (Listen, Read to me, the
speaker on choices) shares one on-device speech channel, below. (Short readme:
`services/dictation/README.md`; this is the full doc. It names functions, not line
numbers, so it does not go stale as the files change.)

## Architecture

```
DictationButton (composer UI: mic + settings caret, the take's bar, the error box)
   └─ useDictation (one take at a time: state, settings, partials, why it ended)
        ├─ engine 'whisper'
        │    ├─ recorder.ts       mic → mono Float32 PCM @16 kHz (+ level meter, track `ended` watch)
        │    └─ whisperEngine.ts  transformers.js ASR pipeline (WebGPU q4 / WASM q8)
        └─ engine 'webspeech'
             └─ window.SpeechRecognition (the browser's online speech service)
ChatComposer, DashboardsView — write partial/final text into their own input
StudioComposer (Comic Studio) — words wait in the bar, then go in at the cursor
```

### Recorder — `services/dictation/recorder.ts`

- `startPcmRecorder(onLevel?, { context, onEnded })` opens the mic with echo cancellation, noise suppression and
  mono, pipes it through a `ScriptProcessorNode` and resamples every block to **16 kHz** (Whisper's native rate)
  into a growing Float32 buffer. No MediaRecorder containers, no decode step.
- The node is wired through a zero-gain sink so the mic isn't echoed to the speakers.
- API: `snapshot()` (audio so far, for partials), `duration()`, `stop()` (releases the mic, returns the buffer).
- `onLevel` receives a 0..1 loudness about every 50 ms for the live waveform.
- `onEnded` fires when the **browser** ends a track (permission revoked in site settings, the device unplugged);
  never for our own `stop()`. The take then ends as `device` and keeps what was captured.
- `context` is the `AudioContext` made inside the tap (iOS starts audio only from a gesture). It stays suspended
  during the download and is resumed when the mic opens; one that will not start is the `audio-suspended` error.

### Engine — `services/dictation/whisperEngine.ts`

- Models: `onnx-community/whisper-{tiny,base,small}`, each fetched at **one fixed commit** (`WHISPER_MODELS`), never
  `main`. `main` moves (whisper-base changed on 2026-11-02); without a pin each browser would keep whatever the
  branch held at its first download.
  - **The pin is applied at the network, not with transformers.js's `revision` option.** Every Hub request
    transformers.js makes goes through its `env.fetch`; `pinHubFetch` wraps it so that any URL of these three
    repositories, at whatever revision, is asked for at the pinned commit (`pinnedModelUrl`). transformers.js itself
    still believes it loads `main`. That is deliberate: in 4.2.0 several of its own look-ups ignore the revision
    they are given and use `main` (`pipeline()`'s file list and file sizes, the tokenizer's "is there a
    `tokenizer_config.json`?" probe). With `revision` passed, those look-ups miss the cache on **every** load, so each
    take would ask Hugging Face for `main` again, and an offline take would fail outright (the probe cannot be
    answered, so no tokenizer is loaded). With one name for everything, a cached model needs no request at all,
    and no request ever names a branch (the e2e requires it).
  - **The cache says which commit it holds.** transformers.js stores the files under their `main` URLs, which do
    not say where the bytes came from, so `keepPinnedModelCache` keeps one small note per repository in the same
    cache (`…/resolve/main/.dreamstream-pinned-commit`) with the commit. Once per page, a model whose note is
    missing or names another commit has its note rewritten and its cached files dropped, so they are fetched again
    at the pin. Files cached before pins existed go the same way, once. If the note cannot be written, nothing is
    dropped.
  - To move a pin: read the new commit from `huggingface.co/api/models/<repo>`, check the q8 and q4 encoder and
    decoder sizes at it (`…/tree/<commit>/onnx`), update `MODEL_MB` if they changed, and change the constant in a
    reviewed commit. Browsers that hold the old files download the new ones once.
- `loadWhisper(size, onProgress?)` lazily imports `@huggingface/transformers` and builds an ASR pipeline with
  `device: webgpu | wasm` and `dtype: 'q4'` on GPU / `'q8'` on WASM. In-flight loads are shared (a take started
  after a cancel joins the same load and hears its progress); a failed download is evicted so retry works.
- **The device** (`whisperDevice`) is WebGPU only when both hold: the engine file transformers.js picked is the
  build with a WebGPU entry point (`ORT_WEBGPU_RUNTIME_MJS`, the asyncify build), and
  `navigator.gpu.requestAdapter()` answers with an adapter. Everything else is WASM. `'gpu' in navigator` alone
  (the old rule) is not enough: transformers.js gives Safari the plain build, which has no `webgpuInit`, and
  Safari 26 ships `navigator.gpu`, so every load failed there ("no available backend found … webgpuInit is not a
  function"); a browser with the API but no adapter failed too ("Failed to get GPU adapter"). The rule reads the
  pair transformers.js really picked, so there is no browser sniffing of our own in what runs.
- Per-file download progress is aggregated into one 0..1 number.
- `transcribe(asr, audio)` chunks long takes (`chunk_length_s: 30`, `stride_length_s: 5`) and skips audio under
  0.1 s. Language is auto-detected; Whisper adds punctuation and casing itself.
- `downloadMb(size, { device, runtime })`: the true one-time download, the model files plus the engine build that
  will run, rounded to 5 MB. By default it is what this browser will most likely use (`likelyVoiceSetup`): the
  plain engine and the WASM files on Safari (`picksPlainRuntime`, transformers.js's own Safari test, mirrored only
  for this number and pinned by a test), otherwise the asyncify engine with the WebGPU files when the browser has
  the API. It is an upper bound (no adapter means the smaller WASM files), so the copy says "up to about".

  | Size | Safari (plain engine, WASM) | WASM (asyncify engine) | WebGPU (asyncify engine) |
  |---|---|---|---|
  | Fast | 55 MB | 65 MB | 120 MB |
  | Balanced | 90 MB | 100 MB | 165 MB |
  | Accurate | 260 MB | 275 MB | 325 MB |

## Engines

- **`whisper` (default)** — private, on-device. The first use downloads the model once (progress shown); after
  that it starts from the browser's caches and works offline, for as long as the browser keeps both (see "What
  the browser keeps" below).
- **`webspeech`** — the browser's `SpeechRecognition`: instant and streamed, but the browser may send the voice
  to its speech service (Google in Chrome, Apple in Safari, Microsoft in Edge). Offered as the online choice,
  never the default.

`loadDictationSettings()` honours `webspeech` only where the browser has it (else `whisper`) and falls back to the
`base` model. `voiceInputSupported()` (mic API + AudioContext) gates the whole button: unsupported browsers render
nothing.

## Live partials (4-second re-transcribe)

Whisper has no native streaming, so partials re-transcribe the **whole take so far** every 4 s
(`PARTIAL_INTERVAL_MS`) and each partial replaces the previous one. A busy guard skips a tick while a pass is
still decoding, so passes never overlap. On stop the hook waits out any pass in flight, then transcribes the full
buffer once.

Chat Studio and Dashboards snapshot their draft when a take starts and splice `base + spoken` on every partial
and final. Comic Studio does not touch its box while you talk: the words heard so far show in the mic's bar
(`showHeard`; the newest two lines, `heardTail`), and the final words go in at the cursor (`insertSpoken` in
`StudioComposer.tsx`), so typing during a take is never overwritten.

## Settings

`{ engine, model }` persist in localStorage key **`ds.dictation.v1`** (read through `loadDictationSettings`,
written by `setSettings`). The settings (the caret next to the mic; in Comic Studio, + › Voice typing) offer "How it listens" (Private, on this
device · Browser dictation, online) and, for the private model, "Accuracy" with the true download per size on
this device (`downloadMb`). Choosing an engine also calls the caller's `onEngineChange`, so Comic Studio shows
its "Send when I tap Done" setting only while browser dictation is chosen.

## Where the downloads come from (one third-party host, the engine from our own site, no local `/models/` lookup)

The first use of the private model downloads two things, and the settings copy says where each comes from ("downloads
the voice model once from Hugging Face, and the voice engine from DreamStream"):

- **Hugging Face** (`huggingface.co`, which redirects to its CDN, `cas-bridge.xethub.hf.co` / `cdn-lfs*.hf.co`):
  the model weights (data, not code), at one fixed commit per size (`WHISPER_MODELS`, `pinHubFetch`).
  transformers.js keeps them in the browser **Cache API**. It is the only third-party host the private model
  contacts.
- **Our own site**, `/ort/<onnxruntime-web version>/` (`services/dictation/ortRuntime.ts`): the voice engine, the ONNX
  runtime (`ort-wasm-simd-threaded.asyncify.{mjs,wasm}`, about 23.6 MB; the plain build, about 13 MB, on Safari).
  The `.mjs` is code that runs in our origin next to the session, so it is never fetched from a third party, and
  the bytes we serve are pinned by SHA-256 in source (`ORT_RUNTIME_PIN`).

**How the engine is chosen and served.** transformers.js 4.2.0 picks the build itself when it is imported
(`src/backends/onnx.js` in `node_modules/@huggingface/transformers/dist/transformers.web.js`):

```js
if (!(typeof ServiceWorkerGlobalScope !== "undefined" && self instanceof ServiceWorkerGlobalScope) && ONNX_ENV.versions?.web && !ONNX_ENV.wasm.wasmPaths) {
  const wasmPathPrefix = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ONNX_ENV.versions.web}/dist/`;
  ONNX_ENV.wasm.wasmPaths = apis.IS_SAFARI ? {
    mjs: `${wasmPathPrefix}ort-wasm-simd-threaded.mjs`,
    wasm: `${wasmPathPrefix}ort-wasm-simd-threaded.wasm`
  } : {
    mjs: `${wasmPathPrefix}ort-wasm-simd-threaded.asyncify.mjs`,
    wasm: `${wasmPathPrefix}ort-wasm-simd-threaded.asyncify.wasm`
  };
}
```

So the choice is a `{ mjs, wasm }` pair keyed on transformers.js's own `IS_SAFARI` (Apple vendor, not
Chrome/Android/CriOS/FxiOS/EdgiOS/OPiOS/brave), never onnxruntime-web's: with a pair, onnxruntime-web imports exactly
`mjs` and loads exactly `wasm` (`importWasmModule(urlOverride, …)` and `locateFile` in its `wasm-factory.ts`). A string
prefix would instead let onnxruntime-web name the file from its build flags (always the asyncify build in the
`onnxruntime-web/webgpu` bundle transformers.js imports), which would change what Safari runs, so the page never sets
one. `pinOwnRuntime` (`whisperEngine.ts`), before the first `pipeline()`, keeps that pair's file names and moves only
the folder to `<origin><BASE_URL>ort/<__ORT_WEB_VERSION__>/`; it fails closed (the calm "didn't download" error,
nothing fetched) on anything else: no pair, a string, a file this build does not ship, halves of two builds, or an
engine of another version. It also sets `env.useWasmCache = false`, so transformers.js neither copies the engine's
code into its Cache API (where a script could rewrite it for every later page) nor turns it into a `blob:` script;
the browser imports the `.mjs` and fetches the `.wasm` from our origin and keeps them in its HTTP cache (immutable).

**Build, and the integrity pin.** `ortRuntime()` in `vite.config.ts` resolves onnxruntime-web from transformers.js's
own folder (the lockfile nests 1.26.0-dev under it; the app's own 1.30.0 is the sound model's), defines
`__ORT_WEB_VERSION__` as that version, and copies exactly the four files (`ORT_RUNTIME_FILES`) into
`<outDir>/ort/<version>/`, never into git. The engine is first-party code next to the session, so a version number
is not enough: `ORT_RUNTIME_PIN` (`ortRuntime.ts`) holds the version and the **SHA-256 of each file** as published
to npm (checked against the registry tarball, whose own hash is the lockfile's `integrity`). The build stops, and
emits none of the four, if the installed version is not the pinned one or transformers.js's own pin, if a file is
missing or is 25 MiB or more (the largest is 23.6 MB), or if a file's hash is not the pinned one (a stale, patched
or rewritten `node_modules`). A new transformers.js therefore needs the version and the four hashes changed in the
same reviewed commit, as the SRI pins in `services/legacyPdfLoader.ts` do. `vite dev` serves the same four files
from the package and `vite preview` from the build, with the production headers; both answer anything else under
`/ort/` with a 404 and refuse (500) a file whose bytes are not the pinned ones.

**Serving.** `/ort/*` goes through `functions/_middleware.ts` (`public/_routes.json` does not exclude it): every client
gets the file (no agent gate), with `Content-Type: text/javascript; charset=utf-8` or `application/wasm`,
`Cache-Control: public, max-age=31536000, immutable` (the path is versioned), `Cross-Origin-Resource-Policy:
same-origin` and `nosniff`, and **without** the `Access-Control-Allow-Origin: *` the Pages asset server adds to every
asset (CORP does not stop another site's CORS `import()` or `fetch()`; the page's own are same-origin on every
host). The middleware sets these itself, on a file it has checked:

- Only the four files of the **pinned version** are asked of the asset server. Any other path under `/ort/` (another
  version: an old tab after a deploy that moved the engine; a file this build does not ship) is a plain 404 with
  `no-store`, without asking it.
- What the asset server answers must be a file: a file status, not labelled HTML, and, whenever the answer carries the
  start of the file, **starting like the file** (the WebAssembly magic number `\0asm`; a module that does not begin
  with `<`). Pages answers a missing file with the SPA's `index.html` and a 200, which is what poisoned the model
  cache in F11, and it applies `public/_headers` to that fallback before the Function sees it: a `Content-Type` rule
  for `/ort/*.mjs` once made the page come back labelled as JavaScript, cached immutable for a year (seen with
  `wrangler pages dev`). So the label is not trusted, the first bytes are, and **`public/_headers` has no rule for
  `/ort` at all** (a test fails on one that names `Content-Type`, `Cache-Control` or a CORS grant).

The comics host proxies `/ort/*` to the Pages origin untouched. Tests: `services/dictation/whisperEngine.test.ts` (the
pair, Safari, fail-closed, the device rule, the model commits and the cache note, and the transformers.js source it
relies on: the selection names exactly these four files, `env.backends.onnx` shares onnxruntime-web's own `wasm`
object, the proxy worker is off, the Safari test, every Hub request goes through `env.fetch`),
`tests/edge/voiceRuntime.test.ts` (version = node_modules = pin = lockfile, the
hashes, a tampered engine stops the build, the emitted files, the middleware against the answers Pages really
gives, `_routes.json`, `_headers`, dev and preview) and `tests/e2e/studio.dictation.spec.ts` (a take requests the
engine from our origin only, as JavaScript and WebAssembly, and nothing but Hugging Face, answered there with
stand-ins, at a fixed commit; Safari's plain engine is never asked for WebGPU; the production CSP reports nothing
for the engine).

**What the browser keeps (the offline trade-off).** The weights live in the Cache API (transformers.js puts them
there). The engine lives only in the browser's **HTTP cache** (`immutable`, one year): with `env.useWasmCache = false`
no copy of the code is kept in the Cache API, on purpose, because a script that can write that cache could rewrite
the engine for every later page. Both are best-effort storage, and the HTTP cache is the one a browser trims first.
If the engine is evicted, the next take downloads it again (13 or 24 MB, no progress shown) and an offline take
fails with the calm "didn't download" error until the device is online once. A deploy that moves to a new
onnxruntime-web version has the same one-time cost. Within a session, once a take has run, later takes need no
network. The settings copy ("then it works offline") states the normal case; softening it is an owner's call.

Our own origin is never asked for model files. `loadWhisper` sets:

```ts
env.allowLocalModels = false;
env.useBrowserCache = true;
```

Why local lookup is off (production bug F11, fixed): it used to be on with `localModelPath = '/models/'`, so
transformers.js first asked our origin for `/models/onnx-community/whisper-*/config.json`. `public/models/` holds no
Whisper files, and the site's SPA fallback (`public/_redirects`: `/* /index.html 200`) answers a missing file with
`index.html`, HTTP **200** `text/html`, which the `/models/*` rule in `public/_headers` marks `immutable`.
transformers.js falls back to the hub only on a 404, so it parsed the HTML as JSON and the load failed. It also
stored that page in its cache under the local path, which it reads before the hub URL on every later load (even
with local models off). So, once per page before the first load, `dropStaleVoiceCache` deletes the
`transformers-cache` entries under our origin's `/models/onnx-community/`, and the copies of the jsDelivr engine
(about 24 MB of code) that older builds let transformers.js keep there (the real weights are cached under their
`huggingface.co` URLs and are kept). Tests: `services/dictation/whisperEngine.test.ts`.

Self-hosting the weights needs more than files in `public/models/`: the Pages limit is 25 MiB per file and the
decoders are larger (base q8 is 53.7 MB), so it waits for a read-only R2 lane, with local lookup turned back on and
SHA-256 pinning then (V-4).

**CSP (wave note).** The main site's policy is Report-Only (`functions/_middleware.ts` `mainCsp`, an inventory of
what enforcing would block). The engine now needs nothing beyond `'self'` and the `'wasm-unsafe-eval'` the policy
already has (a same-origin module import and fetch, no `blob:` script); the e2e sends that policy Report-Only on
the QA page and requires that a take reports no `script-src` or `worker-src` violation. Its `connect-src` does not
list Hugging Face, so the weights' download still files violation reports; that is expected, and enforcing the main
CSP before V-4 (ADR 0006 D6.5) would need `huggingface.co` and its CDN hosts in `connect-src`. Browser dictation is
unaffected.

**Downloads and Cancel.** Cancel, a hidden tab or leaving the page stops the take, and the mic never opens, but a
download already started keeps going in the background (up to the size shown) and is then cached for next time.
An abortable download is VOICE-A.

## Permissions-Policy

The API's security headers previously sent `microphone=()` (deny all). Dictation requires in-page capture, so the
policy is `camera=(), geolocation=(), microphone=(self)` (`server/src/middleware/security.ts`): mic access for
same-origin documents only, still denied to embedded third-party frames.

## Take lifecycle — the microphone is never left on (`hooks/useDictation.ts`)

- **One take, one id.** `start()` and `cancel()` bump the id; every async step (the model load, `getUserMedia`, the
  final decode) checks it when it resumes, and a step from a cancelled or replaced take stops whatever it opened
  and returns (a `getUserMedia` that resolves after a cancel has its tracks stopped at once).
- **Prepare, then open the mic.** Whisper loads the model first; the mic opens only after the load succeeds, so a
  failed or cancelled download never turns it on. Tapping the mic while it prepares cancels. While the browser
  then opens the mic (it may ask), `openingMic` is true and the bar says "Opening your microphone…" instead of
  "Your microphone stays off until it's ready."
- **One clean-up path** (`release`): stops the recorder and every track, aborts the recognition, clears every
  timer and listener, closes the audio context. Cancel, errors, a hidden tab, the 2-minute limit and unmount all
  run it. The recorder also stops its tracks if anything after `getUserMedia` fails.
- **Why a take ended** rides with the words: `onFinal(text, { end, engine })`, `end` one of `user` (Done), `escape`,
  `hidden` (tab in the background), `limit` (2 minutes from when the mic opened), `device` (the browser ended the
  mic: permission revoked, device unplugged), `engine` (the browser ended its own dictation, or never ended it
  after our stop). A caller that sends on its own checks `end === 'user'` (`services/dictation/autoSend.ts`).
- **Browser dictation:** after our stop the browser gets 2 s to end its session. If it never does, we end it: the
  words it had not finalized yet (which the bar showed) are kept, and the take ends as `engine`, so a shorter,
  different instruction can never go out by itself.

## UI — `components/chat/DictationButton.tsx`

- **Two shapes:** `shape="split"` (the default, Chat) is the mic beside its settings caret. `shape="round"` (Comic
  Studio) is one round button the size of the ones beside it, with no caret. The first time it is ever tapped
  (`services/dictation/choice.ts dictationChosen`) it asks one short question, "How should it listen?" ("With your
  browser" or "On this device", each with one plain line), keeps the answer and starts the take in the same tap; model
  sizes stay in the settings, which the caller opens from its own menu with `controlRef.openSettings()`. Where only one
  way exists it never asks.
- **Idle:** a quiet mic (and, split, its settings caret). The mic's title names the engine that will listen ("Voice typing ·
  private, on this device" / "… browser dictation, online").
- **Preparing:** "Getting voice typing ready… N%" and "Your microphone stays off until it's ready.", with Cancel;
  then "Opening your microphone…" and "Allow it if your browser asks." while the browser opens it.
- **Listening:** a live dot and "Listening", the timer, Discard and Done. The level meter shows for the private
  model only (the online engine gives us no level). Browser dictation says "online" at every width, since a phone
  shows no tooltip (one short word: the bar can be narrow in a side pane, and Done must stay in it). With `showHeard` (Comic Studio) the newest
  two lines of the words heard show in the bar (`aria-live="off"`), and a new take starts with an empty bar.
- **Done reads Send** when the caller passes `sendsOnDone` (Comic Studio's "Send when I tap Done" is on and can
  act) and the take is browser dictation: aria "Send the message", the mic "Finish and send". The private model
  never reads Send.
- **Writing it down:** "Writing down what you said…", with Discard (the words are dropped when the step ends).
- **Started from the caller's own control:** `controlRef` gives the caller `start()`, which starts a take exactly as
  a tap on the mic does (ignored while one runs) and moves the focus to the mic, the take's Done ("Finish
  dictation"), since the caller's control may close. Chat's "Tap to talk" sheet (a voice entry,
  `chat-models-voice.md`) calls it inside its own tap, since the browser opens the microphone only from a gesture.
  Nothing focuses the mic on its own any more (the old `focusOnEntry` prop is gone). `start()` says whether a take
  started (or a round mic asked its first question): it refuses while one runs, while the mic is disabled (the box takes no words) and where there is no voice
  input. The control is registered in a layout effect, so a caller that mounts the mic inside a `flushSync` can start
  it in the same gesture: the phone's Director Dock (press, hold, let go) opens its ask sheet and starts the sheet
  box's mic inside the release, through `StudioComposerHandle.dictate()` (`director-dock.md` § 3). The words land in
  that box and wait; only Send, or Done with "Send when I tap Done" on, sends them.
- **Where it can show at all:** `services/dictation/support.ts` (`dictationSupported`, no imports) says whether the
  browser has the microphone and Web Audio APIs; the landing asks it before offering "Talk by voice".
- **Error:** one calm sentence and one action (Try again · Type instead), a Dismiss, and the technical detail (the
  code and the browser's error name) only behind "Show details" (`services/dictation/errors.ts`). A blocked mic
  says where to allow it and offers "Try again": once a site is blocked the browser asks nothing, so no button of
  ours can allow it.
- **Esc** while a take runs stops it and keeps the words; while the words are written down it is held and does
  nothing (a window capture listener, so a sheet underneath stays open either way).
- **Placement** (`dictationPlacement.ts`): every box sits next to the mic on the side the caller names (`align`:
  `end` by default, `start` in Comic Studio, whose mic is at the left), flips below the mic when there is clearly
  more room there (the Dashboards header), and is clamped 8 px inside the visual viewport and any clipping
  ancestor. A caller whose mic sits under its text box passes `stackAboveRef` (Comic Studio and Chat: the composer box;
  on a phone Chat's mic sits on the tool row under the box, `chat-composer.md`),
  and the boxes open above that whole box (`placeVoiceBoxClearOf`), falling back to the mic where they do not fit.
  The boxes come after the mic in the DOM, so Tab from the caret reaches the open settings next. Tokens only
  (`Z.popover`, `OVERLAY`, `STATUS_*`). Checked in Chromium by `tests/e2e/studio.dictation.spec.ts` at 320, 390,
  768 and 1280 px (on screen, never over the text box, typing during a take kept, a second take starts empty).

## Speaking back: the device's voice (fn-readaloud)

The other direction, words read aloud, uses the browser's own speech synthesis with the voices on this device only:
no model, no `/api` call, no cost, and the words never leave the device. `services/speech.ts` is the one speech channel
for the whole app (what to say, plain words, sentence-sized pieces, the language and the voice, still comes from
`services/readAloud.ts`):

- **One owner per window.** SpeechSynthesis has one queue per window, so whoever starts speaking stops whoever spoke
  before (`speak()` returns a handle; the one stopped hears `onDone('stopped')`), and `stopSpeaking()` stops anyone.
  Pieces are spoken one after another, so a stop between sentences is immediate.
- **The mic stops it.** Starting a take in Comic Studio's composer (`DictationButton onStart={stopSpeaking}`) and in
  Chat's (`stopReadingAloud`) stops whatever is being read, so the microphone never hears a reply, a page or a set of
  choices. A reader's Read to me pauses on its line and Play says it again.
- **Local voices only** (`voiceFor`, `useSpeechVoices`, `useHasVoice`): the exact language or the same language, never a
  cloud voice, and never one of the device's novelty voices (Bubbles, Zarvox, Bad News, Whisper …) while a real one
  speaks the language (`readAloud.localVoicesFor`, shared by Listen and Read to me). The list fills a moment after load
  in Chrome; the page keeps one list (one `voiceschanged` listener, the same array for every control), and
  `useHasVoice` re-renders a control only when its answer changes, not on every list change. Where there is no voice
  for the words, the reader's Read to me, Table read, the "Read to me" chip and the speaker on choices are not there at
  all.
- **A tap unlocks it.** `unlockSpeech()` speaks one silent utterance once per page inside a tap (iOS speaks only from a
  gesture), so a reader opened by the "Read to me" chip can start reading after it mounts.
- **Who speaks through it:**
  - Listen on a Chat answer and on a **Director reply** in Comic Studio (`ReadReplyAloud`, bug
    code-chat-director-no-listen): a finished reply with words, its More included, in the reply's own language (an
    Arabic reply gets an Arabic voice). It sits on the reply's action row beside the thumbs, never while the reply
    streams, and is absent where the browser cannot speak. Cards and option sets get no Listen.
  - **Read to me** in every immersive reader and the owner's **Table read** (`comic-reader.md` § Read to me).
  - **The speaker on choices** (`conversation/cards/SpeakChoices.tsx`): one press reads the question, then each choice's
    words; a second press stops; a device that refuses the words leaves it ready again. Every Picked-for-you card has it; a question card has it only for a young or simple
    creator (a 48 px target) until it is answered. It is not there without a voice for the words' language.

- **Listen first for the young and simple voices (KID-5).** On a Director reply in the young or simple voice, Listen
  moves up to sit right under the reply's words, before its More and its cards (many of these creators listen before
  they read), and it is there only when this device has a voice for the reply's language: no "no voice" note for them.
  The check asks what Listen will speak (`ReadReplyAloud.replyReadingOf`: the reply's own language when its words say
  it, else any local voice, through `useHasVoice(lang, confident)`), never the comic's language, so an English reply on
  a Japanese comic keeps Listen on a device with an English voice.
  There it is a 48 px target with a hairline edge (`LISTEN_FIRST_BUTTON`), like the speaker on their choices. Every
  other voice keeps the small Listen on the action row beside the thumbs.

Proof: `services/speech.test.ts` (order, one owner, a handle stops only itself, errors, unlock, local voices, one list
per page), `services/readAloud.test.ts` (no novelty voice for Listen),
`components/comicstudio/conversation/MessageItem.listen.test.tsx` (an Arabic reply in an Arabic voice, More included,
not while streaming, beside the thumbs, nothing without speech; Read to me chips per voice and without a voice; Listen
first under the words for young and simple, and absent there without a voice),
`conversation/cards/SpeakChoices.test.tsx`, `immersive/useNarration.test.ts` ("anything else speaking pauses it").

## Typing help: "Fixed 3 words · Undo" (KID-5)

Say it or type it: talking is one way in, and for people who type, small slips are fixed **on the device**, after a
pause, with an exact Undo. Free, no model, no `/api` call, and the words never leave the device.

**Where it runs:** Comic Studio's box (`StudioComposer`: the docked composer and the phone's Ask sheet), New comic's
Simple start box (`start/SimpleStart.tsx`) and the Full idea form (`ComicIdeaForm`). Chat, the classic editor and
caption fields are left as they are.

**What it does** (`components/comicstudio/typing/useTypingHelp.ts`, the rules in `typingHelp.ts`):
- 900 ms after the last keystroke (`TYPING_IDLE_MS`, one local idle timer, cleared on every input, on a composition and
  on unmount; never an interval), the finished words before the caret are checked. A word is finished when a space or a
  mark follows it: **the word under the caret is never touched**, and nothing is fixed while text is selected.
- Each fix goes in with `setRangeText(…, 'preserve')`, so the caret stays where it was, and one bubbling `input` event
  lets a React box take the new value through its own `onChange`.
- The quiet row under the box (`TypingHelpRow.tsx`) reads **"Fixed 3 words · Undo"**: two CHIP-outline controls, ink on
  paper, no hue and no motion (nothing slides in, so reduced motion needs nothing), 44 px under a coarse pointer, and
  right after the box in the Tab order (before the toolbar). It mirrors in RTL, and the list's arrows turn round: the
  list is portalled out of the page, so it reads the box's direction (`isRtl`) and carries its own `dir`.
- **Each fix is followed as the person edits.** The hook diffs every input against the last value (`editOf`: the
  common start and end, held to the caret) and moves each fix it made by the edit before it. A fix whose word was typed
  into ("dragon" → "dragons"), or cut, is the person's own word from then on: it leaves the count, the list and Undo.
- **Undo** puts back the exact text and caret of the moment before the fixes when nothing was typed since; after more
  typing, it changes back each of that pause's words still in place, at the place each one is now (never a look-alike
  word nearby, which may be the person's own). **Ctrl/Cmd+Z** right after a fix, with nothing typed since, is the same
  Undo; otherwise the box's own undo runs. Focus goes back to the box.
- **"Fixed 3 words"** opens the list: one line a change ("dragun → dragon") with **Change back**, which reverts that one
  word where it is now and keeps it from being fixed again in this box. Focus moves to the next Change back (else the
  one before it), and to the box after the last one, never to the page. On a phone the list is the studio's bottom
  sheet; on a tablet or a desktop it is the Atlas popover (KID-4's `PicturePicker`, the Book card's pickers'
  presentation).
- One polite live-region line per pause says "Fixed 3 words" (`announce`).
- The row steps aside after a send, an Undo, the last Change back, an emptied box, or about 60 characters typed past it.
- How many fixes are still in place goes with the message as `hint.fixed` (0..200; `simple-creation.md` § 8) from the
  studio's box and from the Simple start's first message. The count is read when the message is built (`peekFixed`)
  and taken only once it is sent (`takeFixed`); a refused send that puts the words back in the box puts the count back
  too (`giveBack`), and while help is paused (the box disabled during a send) the count is kept. The idea form fixes
  but sends no count; a queued note carries none.

**Never touched:**
- the comic's own cast and place names (each word of them), and a capitalised word in mid sentence (a name: that word is
  then left alone everywhere in the box); a capitalised first word gets only a one-slip fix;
- all-caps and mixed-case words, words of one or two letters, a word typed twice or more (the person's own word), a
  word in the list or in its `@known` names;
- anything with a digit, a URL, an email, an `@handle`, a `#hashtag`, an emoji, and anything inside quotes ("…", “…”,
  ‘…’, an unclosed quote to the end);
- an IME composition while it is open (`compositionstart` to `compositionend`, `isComposing`, key code 229): no fix and
  no timer. Its finished words are typed words like any other and can be fixed after a later pause: an Android
  keyboard composes every word, so keeping them would turn typing help off there;
- **text that did not come from typing in the box, kept as it came for as long as it is there**, with typing before,
  after or between it: a paste, a drop, the system's own replacement text (its autocorrect or a picked suggestion) and
  the box's undo and redo (`inputType` `insertFromPaste|insertFromDrop|insertFromYank|insertReplacementText|history…`),
  and anything the app puts in (a dictation, a prefill, a restored draft, the words a refused send puts back, and what
  is in the box when help starts). The hook keeps these as spans that move with each edit (`spansAfter`) and hands them
  to `suggestFixes` as `keep`; a word that touches one is left alone. Typing inside a kept word keeps that word as
  it came; an emptied box starts with nothing kept;
- text-speak typed on purpose: our own short list ("pls", "idk", "tho", "lol", "bday", "gonna" …), any word with no
  a, e, i, o or u ("thx", "ppl"), a letter three times in a row ("sooo") and a sound said again and again ("hahaha");
- a comic not in English (`format.language`), a box with letters from another script, and text that does not read as
  English (with four words or more: under half in the list, or no everyday English word).

**How a fix is chosen** (`suggestFixes`, pure and tabled in `typingHelp.test.ts`): every list word one edit away (a
delete, a swap, a replace, an insert, an inserted apostrophe), or two for a word of 5 to 12 letters when nothing is one
away. At most 24 words are looked at a pause, newest first, and only one of them gets the two-edit look; the next
pause takes the next. Every answer, a miss too, is remembered per word list (up to 4,000 words), so a word left alone
is never searched again and a long or stretched word costs one quick pass. Cost: 1 an edit, 0.6 for a key next to it
on QWERTY, 0.8 for vowel for vowel or a doubled letter, 0.5 for a swap or an apostrophe. Score: the cost, plus a
quarter for each SCOWL size step above the commonest, plus 0.5 when the first letter changes, minus 0.6 for our own
short list of everyday words ("teh" is "the", never "ten"). A fix is made only when:
- the best scores 2 or less **and** beats the next by 0.45 or more;
- the best is also closer than the next without the rank (by 0.1 or more): how common a word is widens a win but never
  makes one, so "lettring" (as near "letting" as "lettering") is left alone;
- it does not just drop a final "s" ("flys" is never "fly", "superheros" never "superhero");
- for a three-letter word, it is a swapped pair ("teh") or an everyday word one near slip away ("tje").

A tie is left alone. The typed word's shape is kept ("Teh" → "The", "dont" → "don't", curly apostrophes when the box
uses them).

**The word list.** `public/lexicon/en-50.txt.gz` (146,271 bytes gzipped), served by our own origin (`/lexicon/*` is in
`public/_routes.json`'s exclude, a plain static file), never a third party:
- **Source:** SCOWL (Spell Checker Oriented Word Lists) release **2020.12.07**, downloaded as `scowl-2020.12.07.tar.gz`
  from `https://downloads.sourceforge.net/wordlist/` (sha256
  `5587667caa20c4891390c2d42dbb4d5c4c3f41bee77af1457ece3ba23fb859cc`).
- **Recipe:** the `english`, `american`, `british`, `british_z`, `canadian` and `australian` lists of size 50 and
  below (words and contractions); possessive forms (`'s`) dropped (a possessive is spelled right when its stem is);
  grouped by SCOWL size into sections `@10 @20 @35 @40 @50` (the size is the rank: lower is commoner); the `upper`,
  `proper-names` and `abbreviations` lists lower-cased into one `@known` section (accepted as spelled, never offered as
  a fix); **rude words moved to `@known` too** (spelled right, so never "fixed", and never offered for a slip); sorted
  and front-coded (each line is the count of letters shared with the line before, then the rest), with a `#SCOWL`
  header. No word added.
- **Never offered:** every word of the list that the app's own content check reads as rude at G (`prefilterDetail` in
  `server/src/comic/safety/contentPolicy.ts`: its language, sexual, nudity and hate categories), plus a short hand list
  of rude double meanings and slurs that check lets through on purpose because they are everyday words in a story.
  Everyday words that only look like one ("class", "assess", "scrap", "cocktail") stay offered.
- **Licence:** `public/lexicon/LICENSE-SCOWL.txt`, served beside the list: SCOWL's own copyright file unchanged, after a
  header that says what was modified (its Ispell-derived parts ask for marked modifications). The licence gate
  (`scripts/licence-check.mjs`) scans fonts, ICC profiles and model files, not word lists, so the list has no
  data-asset record: adding one needs a `LicenseRef-SCOWL` custom licence that a person has read (`verified`).
- **Loading** (`lexicon.ts`): fetched once per page session the first time one of the boxes gets focus (never on first
  load: the first-load ceilings are unchanged), gunzipped on the device with `DecompressionStream`, and checked (the
  gzip magic bytes, then the `#SCOWL` header), so an SPA fallback page is a failure, never a word list. Any failure (no
  `DecompressionStream`, offline, a bad body) means no fixes, said nowhere, and no retry until the next page load.
- To rebuild: unpack the release and read its `final/` lists (ISO-8859-1): for each size 10, 20, 35, 40, 50 and each
  dialect above, `<dialect>-words.<size>` and `<dialect>-contractions.<size>` (a word keeps the lowest size it first
  appears at; only lower-case words with letters and one inner apostrophe; `'s` forms dropped), then
  `<dialect>-upper|proper-names|abbreviations.<size>` lower-cased into `@known` (less the words already listed); move
  the never-offered words above from their size section to `@known`; sort each section, front-code it (one digit, 0-9,
  for the letters shared with the line before, then the rest), write the `#SCOWL` header lines first, and gzip at level
  9. `lexicon.test.ts` holds the shipped file to 150 KB gzipped, and `typingHelp.test.ts` fails when a word the content
  check reads as rude can be offered.

**Preference.** Preferences → "How the Director talks" → **Fix my typing** (`DirectorVoiceCard`), for everyone and on
by default: "Fixes small typos after you pause, with Undo. It works on this device; your words are not sent anywhere
to check." It is `typingHelp` in `services/comicVoicePrefs.ts`, synced through the account snapshot
(`studios.comic.typingHelp`) and read with `typing/useTypingHelpOn.ts`. Off: every box keeps what was typed and no row
shows.

**Privacy.** The words are checked in the page; nothing about them is sent or logged. The only thing that leaves is
the count, as `hint.fixed` on the message the person sends anyway; the server reads it for that turn and never stores
or logs it.

**Voice first.** For the young and simple voices the mic in Comic Studio's box is a 44 px round button on every
device, first in the row as KID-3 placed it, the same size as + and Send beside it. Listen comes first on replies (above), as a 48 px target.

Where to see it: Settings → Gallery → Comic Studio, "Typing help" (`typing/TypingHelpGallery.tsx`: the row after a
pause, the list as a sheet and a popover, right to left, turned off, and a Try it box that runs the real thing on the
real list), and the QA scene `typing-help` (`?surface=app&scene=typing-help`, `&state=row|list|off`,
`&as=sheet|popover`, `&dir=rtl`; a synthetic word list, no timer, no network; Undo and Change back are recorded ops).

Proof: `typing/typingHelp.test.ts` (the tables: what is fixed, what is never touched, text-speak and laughs, ties and
a final s, kept spans, no rude word offered for a slip, the one two-edit look a pause and its memory, and the shipped
list offering no word the content check reads as rude), `typing/lexicon.test.ts` (front-coded sections, one fetch from
our own origin, a 404, an HTML page or a broken gzip is no list and no second try, the shipped file at or under
150 KB), `typing/useTypingHelp.test.tsx` (the pause, the word under the caret, Undo exact, Change back, Ctrl/Cmd+Z,
IME, a paste or a drop left as it came with typing after and before it, words the app puts in kept, Undo and Change
back at the fix's own place after an earlier edit, a fixed word typed into no longer counted, focus after Change back,
the count kept while paused and given back, no fetch before focus, no timer after unmount),
`typing/TypingHelpGallery.test.tsx` (the list's own `dir`, focus), `conversation/StudioComposer.typingHelp.test.tsx`
(320 and 1024 px, LTR and RTL, IME, the count on the send and again after a refused send, the cast, a French comic,
the preference off, the large mic), `start/SimpleStart.test.tsx` (the Simple start's fixes and count),
`ComicIdeaForm.typingHelp.test.tsx` (the idea form's fixes, Undo, a pasted script left alone after more typing),
`components/chat/DictationButton.test.tsx` (the large mic), `qa/app/scenes/typing-help.test.tsx` (the portalled list
mirrors in RTL).

## Failure modes

| Failure | Behavior |
|---|---|
| Mic blocked | "To talk, allow the microphone for this site in your browser's settings, then try again." · Try again. |
| No mic / mic busy / page policy | "No microphone was found on this device." / "Another app is using the microphone right now." / "Voice typing is turned off on this page." |
| Mic taken away mid-take (permission revoked, unplugged) | The take ends as `device`; what was captured goes in the box. |
| Model download fails / offline | "The voice model didn't download, so your microphone stayed off." · Try again. The failed load is evicted so a retry downloads again. |
| Final transcription fails | "Couldn't turn that into text, and nothing was sent." |
| Browser dictation: no speech, offline, Siri off, language | Each has its own sentence; words already heard are kept in the input. |
| Partial pass fails | Silently ignored; partials are best-effort. |
| No mic API / no AudioContext | The button doesn't render at all. |

Deferred (VOICE-A/B): announcements when a take starts or its words land, and the silence filter for the
private model's stock phrases on silence ("Thank you.").

## Bundle impact

`@huggingface/transformers` is **dynamically imported** inside `loadWhisper`, so Vite splits it into its own lazy
chunk: the chat bundle pays nothing until dictation is first used. Model weights and the ONNX runtime are runtime
fetches (above), never part of the JS bundle. The recorder and hook are tiny and statically imported. The build output
grows by the engine's four files under `/ort/<version>/` (36.6 MB, 4 files; 103.9 MB to 140.5 MB for `dist/` on
2026-11-12). Pages bandwidth is not metered, and each browser downloads only its own build, once (two requests
through the Pages Function per browser per engine version; the Function reads the first bytes and streams the rest). The transformers.js
chunk still carries onnxruntime-web's own fallback copy of the asyncify `.wasm` under `/assets/` (Vite emits it from
the bundle's `new URL(…, import.meta.url)`); it is never requested while `wasmPaths` is set, and dropping it is a
later, separate change.

## Inside the iPhone app (bridge v2)

When the DreamStream iPhone app says it takes dictation itself (`app.context.dictation` "native" with the `dictate`
action), every mic asks the app instead: Apple's on-device recognition hears the person, and the words come back once
into the box at the caret, never sent by themselves. The engine choice (private model, browser dictation) is hidden
there, and a "no" or "not now" from the app is one line with Type instead; neither of this page's engines runs in such
an app (except a tap in the page's first moments, before the app has said how it takes dictation: browser dictation
then starts in the tap, as it must, while the private model waits for the app's answer). The app ends its own take: the
bar's "Don't add the words" keeps that take's words out of the box, and the mic
waits ("Finishing in the app") until the app has answered, one take at a time. With an older app, an app that keeps dictation to the keyboard, or outside the app, everything above stands.
Details: [ios-app-bridge.md § 8](ios-app-bridge.md#8-dictation-and-photos-with-a-v2-app-ios2-media).

