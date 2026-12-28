# Models workspace

The `/models` page uses Atlas primitives and tokens, with the search, provider filtering, price columns and model details informed by [OpenRouter's model directory](https://openrouter.ai/models). Comic Studio keeps its own image lock and Director role choices; choosing a text default here does not overwrite them or an existing Chat conversation's pinned model.

## Scope and sources

- **Language:** ten featured model makers, initially up to three recent models each. Search and provider filters expose the rest of their supported text models. This is an editorial shortlist, not a claim that these makers occupy the ten highest benchmark ranks. Maker and serving connection are separate; each row names its serving connection.
- **Image:** five currently supported Comic models, Nano Banana 3 first, plus FLUX.3 for reference. Studio support is explicit. Reference price is tied to resolution and a registry observation date. A missing price is unknown, never free.
- **Benchmark:** Nano Banana 3 has no entry yet and says so. The other five image cards use Artificial Analysis text-to-image results from the [primary leaderboard](https://artificialanalysis.ai/image/leaderboard/text-to-image). The November 13, 2026 snapshot preserves exact tested variants, sample counts and dates. A `(max)` benchmark setting is not a claim about the cost of the selected Studio resolution. Other boards and history retain their own dates.
- **Response time:** successful Chat turns without tools, pooled across serving connections over seven days. This measures full response time, not tokens per second, first-token latency or intelligence. Different prompts and output lengths prevent controlled speed comparisons.
- **Usage:** monthly aggregate counters from recorded Chat responses and successful Comic calls. These are platform counts, not personal billing or provider market share. Missing records and failed reads have different UI states.

## Prices: dollars only where no usage limit applies

Every price on the page goes through `components/models/priceWords.ts` with one display context,
`costContextFromAllowance(...)` (`services/costDisplay.ts`), built once in `ModelLibrary`:

| Viewer | Context | What a price reads |
| --- | --- | --- |
| Admin, exempt account, metering off (the usage status says `governed: false`) | dollars | As before: "$0.03 / image", "Your provider cost $0.041", "$2.00" per 1M tokens. |
| Signed in on the included usage | governed, share known | Image: "about 4× {comparison model}" and "≈0.4% of your usage per image". Text: "about 4×" in the table, "about 4× {model}" in the detail. |
| Guest, or a status not loaded or unreadable | governed, share unknown | The relative words only. A guest never calls `/api/usage/allowance` (`useUsageAllowance({ enabled })`). |

- **Image comparison point:** the model Comic Studio's Standard pages use (`TIER_PRESETS.standard.model`) when it is
  priced at the chosen resolution, else the first priced card; its own card reads "Baseline for comparison". The share
  is `formatCostForUser` of the provider list price, which is what the included usage counts; the section note says a
  drawn page also plans and checks its panels, so it uses a little more.
- **Text comparison point:** the middle-priced featured model with both prices known, named in the caption ("per 1M
  tokens, compared with …"), the detail and the comparison dialog. Free models read "Free", unknown prices "Not
  reported". Text models get no share: a share per million tokens reads as more than all of someone's usage.
  `ModelLibrary` computes it once (`textPriceAnchor`) and passes it to the table, the detail and the comparison, so
  the page names one comparison point.
- **Whose status:** the usage status store (`services/usageAllowance.ts`) belongs to the account the tab acts as. A
  sign-out, or another account signing in, empties it and tells every mounted surface (read as governed until the
  next read), and a read still on its way for the previous account is dropped. On a shared device an admin's "no
  limit applies" is never reused for the next person, even inside the 30-second reuse window.
- **Observed provider cost** ("Your provider cost" / "Platform provider cost" and its "Median of N priced page calls")
  is the platform's bill, not the viewer's, so governed viewers do not see it. The Your / Platform results choice only
  changes that figure for them, so it is not offered; their cards keep their own generation time.
- Sorting by "Lowest output price" and the comparison bars use the same numbers for everyone; only the words differ.
- Ink only: no colour sits on or beside any of these figures. `modelPrice`, `imagePriceText`, `tokenPriceText`,
  `observedCostText` and `relativePrice` are in the colour guards' price list (`tests/config/priceDetect.ts`), and
  `priceWords.ts` is a cost module the spark guard checks. The guards see a price only where a listed formatter is
  called, so every price cell (the language table and its phone rows, each image card's price and observed cost, the
  detail and compare dialogs, the comparison bars) calls it in place, with no local wrapper or generic
  `[label, value]` row in between; `tests/config/modelsPriceCells.test.ts` keeps it that way.
- **Chat's model rows:** Chat's model picker and its "Describe your goal" suggester word each row's price with
  `chatModelPriceText` from the same module (docs/MODEL_PROVIDERS.md § Where models surface), so a governed person
  sees no dollar figure there either.
- **A guest's notes:** a signed-out visitor has no results of their own, so the governed footnote says how prices are
  compared and nothing about "your results"; that sentence appears only when the page carries the person's own
  measurements (`scope: 'platform_and_yours'`).

## Generated examples and privacy

`GET /api/models/showcase` joins registry facts with attributed published library images and privacy-approved image-call aggregates. With an authenticated session it also includes a bounded selection from that user's recent Comic documents and that owner's recorded image-call measurements. Only ready generated assets with explicit model provenance qualify; the project model lock is never substituted for an asset's model. Private images have short-lived signed URLs and are never included in a shared cache or public response.

The page clears private examples, measurements and open image dialogs on account changes. An explicit Your results / Platform results switch keeps private and aggregate observations separate. Private medians use the latest at most 20 successful priced or timed calls per exact model, kind and resolution, with at least three samples, from at most the latest 500 owner calls in 30 days. Cost and timing sample sizes can differ. These are provider-reported costs, not the customer billing amount. They are group observations, never an asserted cost for the displayed individual image. Published snapshots currently omit model provenance, so those images cannot be assigned to a model just by inspecting the artwork. An empty gallery is intentional until qualifying assets exist. No generated examples, measured latency, costs or usage are fabricated.

## Freshness and connections

The catalog combines live discovery, durable discoveries and explicitly dated curated fallback entries. A filtered browser request never replaces the full cached catalog. Each model carries catalog/pricing provenance and last observation; refresh failure retains the last usable list with a notice. Asynchronous batch models are excluded from interactive product selection.

Credential validation checks the selected credential, including an account-only credential. Saving or rotating a key is separate from verifying it. A late response cannot validate a replacement key. Disabling every source does not fall back to account or platform keys. Classic workflows accept only their implemented providers and report incompatible routes explicitly.

Scheduled catalog/NVIDIA workflows authenticate to fixed backend maintenance operations with short-lived GitHub OIDC tokens restricted to the production branch, repository and exact workflow. Provider/database credentials remain in backend configuration. Discovery is separate from credential validation and model callability; NVIDIA's public model list proves neither. Missing probe credentials remain explicit unavailability. Job execution and deployed commit evidence belong in the release audit; code changes alone do not establish operational success.

## Verification

Focused tests cover source governance, account-only key validation, stale credential responses, catalog persistence and paging, exact image provenance, owner isolation, observed costs by resolution, comparison limits and account-switch clearing, and the price words for each viewer (`components/models/priceWords.test.ts`; `ModelsWorkspace.test.tsx` checks a governed member, a guest, a status still loading and an admin, with no `$` on any tab or dialog for the first three). Design guards retain or lower existing baselines. The QA gallery's `models` scene (an admin's view, in dollars) and `models-governed` scene (the same fixtures through a governed usage status; `qa/app/scenes/models-governed.test.tsx` finds no `$` on any tab or dialog) use visibly marked synthetic fixtures, never production examples.

Production and frontend/server typechecks should pass before release. Browser checks cover 320 px and 390 px layouts, desktop filtering, three-way comparison controls, image inspection, missing/error states and theme tokens. A signed-in user's private output still requires an authenticated live smoke check; unit tests do not establish provider entitlements or paid generation success.
