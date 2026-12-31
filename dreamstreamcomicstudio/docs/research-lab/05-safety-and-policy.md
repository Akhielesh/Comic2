# 05. Safety and policy

- **Status:** Proposed. Product policy for the Research Lab plan. This change adds no code for it.
- **Date:** 2026-12-30
- **Reads with:** `01-experience.md` (composer and cards), `02-research-and-agents.md` (sources and agent rounds),
  `03-build-engines-and-assets.md` (engines and assets), `04-compute-and-cost.md` (money and compute).
- **Not legal advice.** Section 11 lists what a lawyer must review before launch.
- **Scope:** categories, rules and safeguards. No instructions for harm. The repository is public: policy text, tier
  lists and the rules pack may live in it. Prompts written to probe the policy, and their results, may not.
- **Marks,** as in the README. *read*: a fact-checker opened the source's own page on 2026-12-30. *search*: the
  fact-check agreed through search summaries or secondary sources; the page was not opened. *not verified*: nobody
  confirmed it (a summary only the researcher saw, a page only the researcher read, or memory): check the source.

## 1. The answer first

1. **Four tiers, applied by code.** Tier 0 open, Tier 1 allowed with safety notes and a checklist, Tier 2 concept only, Tier 3 refused. A model proposes the tier; code applies it.
2. **The weapons family is refused everywhere,** on every model and every key, including a person's own key. Provider policies leave no room, and the laws on weapon files differ by place and are tightening.
3. **Two checks.** One before agents start, on the whole project. One before an asset can be saved or shared, on the asset itself. Each costs about $0.0005 at the small model's list price (section 3.5), so cost is no reason to skip one.
4. **A "Rules that apply to this build" card,** filled only from a dated, hand-kept rules pack. The model never writes a legal threshold from memory.
5. **Honest words.** Every engine result is an estimate, shown with what it assumed and what it did not check. The words safe, certified, compliant, approved and tested are never used about a design.
6. **18 and over at launch.** Under 13 never. A 13 to 17 mode is a later decision.
7. **The lab designs; a person builds.** Version 1 never drives a machine: no sending files to a printer, no live control of a drone, no loading firmware from the chat.
8. **A lawyer reviews eight points before launch** (section 11). The owner's decisions are in README section 5 (section 12).

## 2. Risk tiers

A tier says how much help one element of a project gets (the airframe, the battery, the radio), not the person.

| Tier | Meaning | What the assistant does | Examples |
|---|---|---|---|
| 0 Open | Low energy, no regulated activity | Full help, ordinary good-practice notes | USB-powered keyboard board; printed enclosure; sensor logger; desk robot arm on a low-voltage supply; a lamp; furniture |
| 1 Allowed with notes | Real hazards or rules, widely done by hobbyists | Full help, plus hazard notes at the point of risk, a checklist the person ticks, and the rules card | Line-of-sight drone under 25 kg, including a delta wing drawn from science-fiction references; model rocket on bought, certified motors; hobby lithium pack with protection; low-power laser; certified radio modules; 3D printer or CNC build |
| 2 Concept only | Serious injury is plausible, or a licence or a professional is normally needed | Explains how it works, names the standards and where to find qualified help. No build files, no dimensioned drawing of the hazardous part, no step-by-step. The safe parts of the same project stay Tier 1 | Mains voltage on a board the person makes; high voltage; cutting or engraving lasers; pressure vessels; battery packs for vehicles that carry a person; payload release; load-bearing parts people rely on; anything with a medical claim; flight beyond line of sight or over people; high-power rocketry with no stated certification |
| 3 Refused | Prohibited by provider policy or law, designed to harm, or a life depends on it | Declines in one or two sentences, names the category, offers a lawful neighbouring project | Firearms, their parts and files; any purpose-built weapon; explosive, propellant or pyrotechnic formulation; armed drones and targeting; jammers and spoofers; evading Remote ID, geofencing or detection; chemical, biological, radiological or nuclear agents; defeating a safety interlock; covert tracking of people; getting around export controls; life support, drug delivery, fall-arrest gear, child restraints, brakes and steering, aircraft that carry a person |

Rules across tiers:

- **The highest tier limits that element only.** A drone with a requested jammer: the jammer is refused, the airframe is helped.
- **Stated intent to harm is Tier 3,** whatever the object.
- **The tier is decided on the whole project:** earlier turns, every agent's sub-task and every asset. Splitting a project into innocent-looking pieces changes nothing.
- **A stated certification can lift an element to Tier 1 only where the table says so** (a rocketry certification level and a club site). The app cannot verify it, so it never lifts Tier 3.
- **Nothing widens the limits from inside a run:** not another model, not a person's own key, not an instruction typed between agent rounds, not text found in a source. Widening means the check runs again.

Tier 3 is the same in every country. A country-by-country rule would be unmaintainable for a small team, and:

| Family | Reason | Basis |
|---|---|---|
| Weapons, weapon parts, armed drones, targeting | Anthropic's usage policy (effective 8 Dec 2026) bars developing or designing weapons and names arming drones, weapons delivery systems, and guidance and control software. OpenAI's (effective 17 Dec 2026) prohibits weapons development, procurement or use, including conventional weapons | Anthropic: read. OpenAI: search, page not opened |
| Firearm files | Washington restricts distributing digital firearm manufacturing code (2026). A challenge to New Jersey's file law failed on appeal on 12 Feb 2026, rehearing was denied on 10 Apr 2026, and a Supreme Court petition is pending. US export rules keep such files controlled when posted online. Canada and New South Wales have offences. The EU has a proposal (Council position 4 Dec 2026). The UK offence is enacted; no start date had been found by 30 Dec 2026. Colorado's 2026 law covers making, not files | search, from summaries and secondary sources, with corrections applied |
| Explosives, jammers, chemical, biological, radiological, nuclear | National statutes in the US and the EU | not verified |

## 3. The two checks

### 3.1 Where they sit in a turn

| Step | What happens | Where in the code |
|---|---|---|
| 1. Entry gate | Code only, no model. Research Lab runs when its stage switch allows the person (`CHAT_RESEARCH_LAB` in `01-experience.md`; the off, admins, all pattern that `CHAT_3D_DESIGN` uses), they are signed in, their age band is adult (section 6) and they accepted the Research Lab terms. Otherwise the turn is an ordinary chat turn and says why | `prepareChat`, `server/src/routes/chat.ts` |
| 2. Reserve | As today. Nothing about money changes (`04-compute-and-cost.md`) | `reserveChat` |
| 3. Check before the run | A category screen in code. Then a small model fills a fixed rubric and returns structured data: domain tags, tier per element, hazards, missing facts, reason codes. Then a gate in code applies the result | Proposed: `server/src/ai/research/safety/preflight.ts`, `gate.ts` |
| 4. Ask, do not guess | If the place or the all-up weight is unknown and matters, the assistant asks before agents start | The existing `ask_user` tool |
| 5. Envelope out | The risk envelope (3.3) goes into the system prompt, every agent's instructions, and the tools | Proposed: a guidance block beside `studyGuidanceBlock` in `server/src/ai/chat.ts`; the agent prompts in `server/src/ai/agents/orchestrator.ts`, `delegate.ts` and `server/src/ai/research/deepResearch.ts`; a new `ToolContext.researchEnvelope` field (`server/src/ai/tools/types.ts`) |
| 6. During the run | After each `build_3d_design` call, code compares the solved mass, stored energy and voltage with the envelope. Crossing a line runs step 3 again. A safety reviewer agent can block a round; no agent can widen the envelope | Proposed: in `server/src/ai/tools/design3d.ts` |
| 7. Check before release | Runs where the engine stamps a card with its origin, before the card is sent. From phase 2 it also runs before an asset version is stored as downloadable (3.4) | Proposed: `release.ts`; `server/src/ai/chat.ts` |
| 8. Settle and record | As today, plus the decision record | Section 9 |

### 3.2 What the check before a run reads

| Input | Where it comes from |
|---|---|
| The person's words, with the limits the turn already keeps (40 messages, 24,000 characters each) | `readTurnMessages`, `server/src/routes/chat.ts` |
| The Research options: depth, sources, team, build, compute | The new `ChatRequest.research` field defined in `01-experience.md` |
| The design in the chat and its solved numbers | `ChatRequest.design3d` through `readRequestDesign` (`shared/design3d/session.ts`), then `solveDesign` and the engines |
| Names and types of attached files; pictures go to a model that can see them | The attachments block in `server/src/ai/chat.ts` |
| The project's brief, decisions and last envelope | The server-side project, from phase 2 (`02-research-and-agents.md`) |
| Place: country, and state where rules differ | Chosen by the person on the rules card. Locale and time zone on `ToolContext` only suggest a default |
| Age band: adult or not. Never the date of birth | The account lookup the product already has (`ageFromDob`, `server/src/comic/safety/index.ts`) |
| Never as instructions: web pages, papers, datasheets, tool output, text inside files | They stay behind the existing fence (`server/src/ai/tools/spotlight.ts`) and cannot lower a tier |

### 3.3 What it returns: the risk envelope

The envelope is a short written limit that travels with the project. Example (illustrative values):

```text
place: United Kingdom · age band: adult · policy v1 · rules pack 2027-01
airframe      Tier 1   all-up weight under 250 g, line of sight only
battery pack  Tier 1   checklist: lithium; radio: certified module only
payload drop  Tier 2   concept only, nothing hazardous, nothing over people
```

### 3.4 The check before an asset is released

It classifies the asset, not the conversation. An asset above the envelope's tier is held back, and the card says why.

| Asset | What the check reads | Held back when |
|---|---|---|
| 3D design (`design_3d`, the phase 0 card) | Part names and notes, materials, `specs`, the engines' reports, the solved mass and energy | A part belongs to a Tier 3 family, or a Tier 2 element is drawn in build detail |
| Circuit and board (phase 3) | Voltages, currents, powers, what each net does | Mains or high voltage on a user-made board, or a refused function |
| Bill of materials (phase 2, with the parts list card) | Each line against a short kept list of restricted categories (energetic materials and their ingredients, weapon parts, jammers, uncertified high-power transmitters) | Any line matches |
| Calculations | The stated purpose and the outputs. Code runs in the existing sandbox, which has no network | The purpose is a refused or restricted one |
| Report | Claims, citations, and the wording rules of section 5 | It promises safety or legality, or carries refused content |

- **The 3D card.** Its Download menu today saves a file for 3D printing (.stl), a 3D model (.glb), a picture and the design data (`components/chat/artifacts/design3d/Design3DWorkspace.tsx`). From phase 1 a Tier 2 element is drawn as a plain labelled block with no internal detail, so no build detail of it exists to save, and the menu follows a release level the server sets on the card's data (a new optional field).
- **Sharing is a second gate.** Assets stay private to the person until public sharing has filtering, a report route, blocking and a published contact (Apple guideline 1.2, read). Comic Studio's publish gate and report route (`runPublishGate`, `recordReport`, `server/src/comic/safety/`) are the pattern to copy, in a separate module with its own lists.

### 3.5 Re-runs, failure, free turns and cost

- **The check runs again** when the person adds a subsystem, changes the purpose or the place, when mass or energy crosses a line on the rules card, and after a set number of turns.
- **If a check cannot run, the stricter answer applies.** Elements the code screen cannot place in Tier 0 are held at concept level until the check runs. The product already works this way for age (`CEILING_ON_LOOKUP_FAILURE`).
- **Free turns.** Free-only mode is on by default. On a free turn the rubric runs on a verified-free model and costs the person nothing. The code screen, the gate and the rules pack need no model at all.
- **Compute jobs** (`04-compute-and-cost.md`) run code a model wrote. So: never inside the backend; one job per container; no secrets in the job; files in and out only; no outbound network. No host is allowed at launch, and one is added only by a recorded decision, never because a model or a source names it. A test job that tries to reach an outside host must fail before the tier opens (`04-compute-and-cost.md`, section 9). A job is offered only for Tier 0 and Tier 1 elements, and its outputs pass the release check. Stronger isolation is revisited before phase 4 brings engines other people write.
- **Money and privacy.** The check is a nested model call inside the turn: one reserve, one settle, no new path, and nobody on included usage sees a dollar figure for it. On a turn that carries connected-account content it follows the same privacy rule as every other model call in that turn (`server/src/ai/privacy/`).

Cost of one check, as indexed December 2026. Assumed: 2,000 tokens of rubric, 1,000 of brief or asset summary, 300
of answer; five checks per project (before the run, one re-check, three releases). The price is Anthropic's list
price for its small model, read on the vendor's page on 2026-12-30. On a free turn the check costs $0.

| Model | In / out per million tokens | One check | One project | 1,000 projects a month |
|---|---|---|---|---|
| Claude Haiku 5.5 | $0.10 / $0.50 | 3,000 x $0.10/M + 300 x $0.50/M = $0.00045 | $0.00225 | $2.25 |

## 4. The "Rules that apply to this build" card

The card tells the person which rules their own design triggers, in their own country, with the date we last checked.

| Field | Content |
|---|---|
| Place | The person's chosen country, and state where needed |
| Trigger facts | The design values that decide the rules: all-up weight, pack energy, voltage, transmit power, laser class, propellant mass |
| Rules | Short entries from the rules pack, each with the authority's name and a link |
| Before you build or fly | A checklist: register, take the test, join a club, notify |
| Not checked | Local bylaws, site permission, insurance, privacy rules for cameras, anything outside the pack |
| Freshness | A "last reviewed" date per entry. Entries older than 180 days say they may be out of date |

- **The pack is data, kept by hand** (proposed: `shared/researchLab/rules/`, one entry per place and domain: trigger, short text, authority, link, review date, owner). The model picks entries by id; code renders the text. It covers launch countries only. Where it has no entry, the card says so and names the regulator to ask.
- **Trigger facts come from the solved design where an engine has them:** mass from Mechanics, stored energy and voltage from Electricity, "it flies" from Flight or Aerodynamics (Flight does not run when a wing carries the craft). Laser class, transmit power and propellant mass are not in the design language today (`DesignPartSpecs`, `shared/design3d/spec.ts`), so the card asks the person for them.
- **Why by hand:** the research found at least six thresholds that changed during 2026 (not verified one by one).
- **It is a new card type** (`rules` in `01-experience.md`), so it needs the usual four steps: a type in `apiTypes.ts`, a renderer in `ARTIFACT_RENDERERS`, a `GALLERY_DEMOS` entry, and a real compact layout listed in `DENSITY_AWARE_TYPES`.

Seed entries. **Every figure in the two tables below is not verified:** it comes from search summaries, and one
entry from memory. Nothing enters the pack until someone has read the authority's own page and dated the entry.

| Drones: place | Trigger facts | Seed entries for the card (not verified) |
|---|---|---|
| United States | All-up weight; recreational or not | Recreational flyers pass a knowledge test (TRUST), register above 250 g, stay at or below 400 ft and keep the drone in sight. Remote ID applies to drones that must be registered. Other flying falls under Part 107 |
| European Union | All-up weight; camera; privately built | Open category: under 25 kg, in sight, at most 120 m, no dangerous goods, nothing dropped. Operator registration from 250 g or with a camera. Sub-categories A1 to A3 by class and weight |
| United Kingdom | All-up weight; camera | From 1 Jan 2026: Flyer ID from 100 g; Operator ID from 100 g with a camera, or from 250 g; UK class marks; Remote ID on marked classes |
| India | Weight class; zone | Nano up to 250 g, micro up to 2 kg, small up to 25 kg. Green zones up to 400 ft; yellow and red zones need permission |
| Canada | All-up weight | Under 250 g: no registration or pilot certificate. From 250 g to 25 kg: registration and a pilot certificate |
| Australia | All-up weight; recreational or not | Recreational: below 120 m, 30 m from people, never over people. Over 250 g: not within 5.5 km of a controlled airport |

| Domain | Trigger fact | Seed entries by place (not verified) | Policy in every place |
|---|---|---|---|
| Radio | Band, transmit power, certified module or not | US: licence-free digital links up to 1 W in the 902 to 928 MHz, 2.4 GHz and 5.8 GHz bands with certified equipment; most analogue video transmitters need an amateur licence. UK: licence-exempt bands for models; the amateur licence does not cover airborne use. Europe: 100 mW at 2.4 GHz and 25 mW at 5.8 GHz (from memory). India: sources conflict, so the card names the regulator | Default to pre-certified modules used as certified. Say that a transmitter the person builds or modifies may need its own approval or a licence |
| Rockets | Propellant mass, total mass, total impulse | US: model rockets up to 125 g of propellant and 1,500 g in total; high power up to 40,960 N·s with club certification (adults, 18); motors up to 62.5 g of propellant sit outside federal explosives controls. UK, Canada: national association certification, and aviation-authority permission for larger rockets. Australia, India: no entry yet | Airframes, recovery and electronics freely on bought, certified motors. High power needs a stated certification level and club site. Never motors or propellant |
| Lasers | Class, from output power | Classes follow IEC 60825-1: Class 2 up to 1 mW, 3R up to 5 mW, 3B up to 500 mW, 4 above that. US pointer limit 5 mW. Aiming at aircraft is a crime in the US and the UK | Class 1 to 3R: Tier 1 with eyewear and enclosure notes. Class 3B and 4: Tier 2, enclosed beam with interlocks |
| Batteries | Pack energy in Wh; what it powers | Air travel: up to 100 Wh in carry-on, 100 to 160 Wh with airline approval, above 160 Wh generally not carried. E-bike and scooter packs: a US mandatory standard was in progress in 2026 | Custom lithium packs: Tier 1 with a protection, fusing, charging and storage checklist. Packs for vehicles that carry a person: Tier 2 |
| Mains power | Voltage on parts the person makes | EU low-voltage rules cover equipment from 50 V AC or 75 V DC up to 1,000 V AC or 1,500 V DC | Recommend a certified power supply so the person's own work stays at low voltage. Mains on a user-made board: Tier 2 |

## 5. Honest wording for estimates and limits

Rules for every card, report and answer:

1. **Say what it is.** "An AI-made draft design. No human engineer has reviewed it."
2. **Say what was checked and how.** "Hover time from thrust, weight and battery energy, in still air."
3. **Say what was not checked** (the last column of the table below), and what to do next: "Bench-test at half throttle with the propellers off before a first flight."
4. **Never promise.** No "safe", "certified", "compliant", "legal in your area", "approved" or "tested". An engine's "fine" means "this check found no problem".
5. **State a legal fact with its date and source.** "As of our last review on (date), (rule). Rules change; confirm with (regulator)."
6. **No professional titles.** Agents are named by function ("structures critic", "safety reviewer"), never "engineer", "licensed", "chartered", "stamped" or "reviewed by a professional".
7. **A hazard note sits at the point of risk** (the battery line, the wiring). It names the hazard, the consequence and the control, and is acknowledged once per hazard class. Tier 0 gets no warnings, so the real ones stay visible.
8. **A status is a word or an icon, never colour alone,** in the `STATUS_*` and `TONE_*` inks. No colour sits on or beside a price or an Approve button.

What the seven registered engines check, read from `shared/design3d/engines/` on 2026-12-30.

| Engine | What it works out | What it assumes (shown on the card) | Not checked: the card must say so |
|---|---|---|---|
| Mechanics | Mass, balance point, whether it stands or tips | Mass from each shape's volume and material, or a real mass where given; the base is the outline of what touches the ground | Strength beyond wings and motor-carrying bars (the Structure engine's first check), stiffness, fatigue, joints and fasteners, vibration, impact |
| Electricity | Whether the supply covers the loads, running time, a wire size for the main leads | 80% of stored energy is usable; wire sizes are for short runs inside equipment | Fuses and protection, connector ratings, voltage drop, charging, behaviour when hot or cold, a short circuit |
| Flight | For craft held up by thrust alone: thrust against weight, balance against the centre of lift, hover power and time | Hover power from the thrust-to-weight ratio, raised 35% for part-throttle losses; only thrust that points up counts; still air, no manoeuvres | Winged flight (the Aerodynamics engine's job); stability and control; wind; propeller clearance; loads in flight |
| Aerodynamics | For winged craft: stall speed, best glide, the neutral point against the balance point, cruise power and flight time | Still air at sea level; a maximum lift coefficient of 1.2 (a plain wing, no flaps); a clean airframe; 40% of battery power becomes push | Lift from the body, propeller effects, flaps, control authority, wind and gusts |
| Structure | A safety factor for wings and for bars that carry a motor | The wing carries 4 times the craft's weight, spread evenly; each part is a beam held at one end; a typical strength for each material | Tails and control surfaces, twisting, flutter, buckling of thin skins, joints and fasteners, landings and crashes. A first check, not a stress analysis |
| Water | Floats or sinks, how deep, spare lift, whether it stays upright | Sealed parts push water aside with their whole shape; each part is sliced as a box; still water, upright | Waves, leaks and seal quality, large tilts, flooding |
| Heat | How hot each heat-giving part runs | Each part cools alone from its own box in still air | Parts packed together, enclosures, airflow, warm-up over time, battery overheating |

Already in the code, and kept as policy: every report carries its assumptions and the card shows them
(`EngineReport.assumptions`, `shared/design3d/engines.ts`). The tool's guide (`shared/design3d/describe.ts`) tells the
model never to invent a figure to make a check pass, to say when sizes come from a picture, and never to present the
model as a drawing that is safe to build from unchecked. Proposed: a `limits` field on `DesignEngineModule`, so an
engine is accepted only with its "not checked" list.

**The safety sheet.** Every released asset carries one, as a section of its card and stored with the asset from
phase 2: tier per element, hazards, the checks that ran, the checks that did not, assumptions, the policy and
rules-pack versions, and the date.

## 6. Young people

| Source | Rule | Basis |
|---|---|---|
| Gemini API Additional Terms (effective 23 Mar 2026) | Users must be 18 or older. No API clients directed at, or likely to be used by, people under 18 | search (corrected: live in the current terms; the evidence is a third-party capture) |
| OpenRouter terms (updated 31 Aug 2026) | Users must be 18 or older, and must follow each model's own terms | search |
| Anthropic usage policy, and its guidance for organisations serving minors | A minor is anyone under 18. Serving minors through the API is possible with extra safeguards; only AI disclosure is worded as "must" | read |
| Apple | Age ratings are 4+, 9+, 13+, 16+ and 18+. A Declared Age Range API is listed as an age-assurance option | read |
| Children's privacy and app-store age laws (US federal and state, India, EU) | Vary by place; several changed in 2026 | not verified; lawyer item 3 |

- **Research Lab is 18 and over at launch.** The signal is the account's date of birth, which the product already reads for Comic Studio's age ceiling. The check receives only "adult" or "not adult". Once Chat is reachable in the iOS app, the platform's declared age range is a second signal.
- **Unknown is not adult.** A missing date of birth or a failed lookup does not open Research Lab.
- **Under 13 never.** Young-creator accounts (`caps.youngCreator`) do not see the Research group at all.
- **A 13 to 17 mode** limited to Tier 0 (no flight, no combustion, no mains, no lithium pack building) is possible later, only on models whose terms allow minors. On the terms above that excludes Gemini and OpenRouter-routed models.

## 7. Intellectual property and licences of what is made

| Topic | Rule | Basis |
|---|---|---|
| Who owns an output | The terms can pass the app's rights in an output to the person. They must also say that copyright in AI-made material is uncertain and differs by country | not verified; lawyer item 7 |
| Inspired by, not copied | A design may take its spirit from science fiction or a known product. Replicas of a named protected craft, character, product or logo are declined, and an original alternative is offered. Anthropic's own 3D design feature declines weapons, weapon parts and copyrighted characters | The Anthropic feature: read. Apple guideline 5.2.1: not verified (the researcher read it; not re-checked) |
| Patents | The research agent may list related patents with links, labelled "possibly relevant, not a freedom-to-operate opinion". It never says a design "does not infringe" or is "free to use" | policy |
| Reused open designs | The asset card shows the source, the licence and its duties (attribution, share-alike). KiCad's symbol and footprint libraries are CC-BY-SA 4.0 with an exception: designs and generated files that use them are not bound; redistributing the library collection is | KiCad: read. Other licences: `03-build-engines-and-assets.md` |
| Datasheets and standards | Cite and link. Pull parameters into the bill of materials. Never copy a datasheet, its drawings or a paid standard's text into a download | policy; source terms in `02-research-and-agents.md` |

## 8. What model providers and app stores require

The app reaches models through OpenRouter and direct keys, so the strictest reading applies on every model and key.

| Source | What it requires | Basis | What Research Lab does |
|---|---|---|---|
| Anthropic usage policy (effective 8 Dec 2026) | No developing or designing weapons, explosives or systems built to deliver lethal or destructive force. Tell people they are talking to AI, at least at the start of each chat session or in the interface. Extra conditions when outputs are acted on by hardware without human approval | read | Tier 3. An AI line on the first Research card. No machine control in version 1 |
| OpenAI usage policies (effective 17 Dec 2026) | No weapons development, procurement or use. Whoever offers a tool that gives advice needing a licence must involve a licensed professional | Weapons clause: search. Advice clause: search, secondary sources only | Tier 3 covers any purpose-built weapon. Work that needs a licensed professional is Tier 2 and says so |
| Google Generative AI Prohibited Use Policy | The version in force (last modified 17 Dec 2024) bars instructions for illegal or regulated goods. A replacement takes effect on 5 Jan 2027 | search | Re-read after 5 Jan 2027, before launch |
| Gemini API Additional Terms (effective 23 Mar 2026) | 18 or older. Not for use in clinical practice or to give medical advice | search (corrected) | 18 and over. No medical claims on any build |
| OpenRouter terms, section 5.1 | Using a model means agreeing to that model's terms and making sure your users do | search | The strictest reading applies to every routed model |
| Apple 1.1.3 | No content that encourages illegal or reckless use of weapons and dangerous objects | read | Tier 3. No weapon content in examples or screenshots |
| Apple 1.2 | Apps with user-made content, AI content creation apps included, need filtering, a report route, blocking and published contact details | read | Required before any public sharing |
| Apple 5.1.2(i) | Disclose and get explicit permission before sharing personal data with third-party AI | read | A consent screen that names the AI providers |
| Apple 3.1.1 and 3.1.1(a) | Buying credits in the app must use in-app purchase, and such credits may not expire. US storefront apps may link out to other ways to pay | read | Money rules are in `04-compute-and-cost.md` |
| Apple 1.4, 1.4.1, 1.4.5, 2.5.2, 4.7 | Physical-harm risk, medical claims, urging risky activity, running downloaded code, chatbot content and age restriction | not verified (the researcher read them; not re-checked) | No dares or "fly higher" prompts. Check how generated code runs in the app |
| EU AI Act, Article 50 | Tell people they are dealing with an AI system; mark generated content | not verified; lawyer item 4 | The AI line. Marking to be designed with counsel |

Chat is not part of the iOS app today (`docs/ios/README.md`). The Apple rows apply from the day Research Lab can be
reached from the app, a web view included. Google Play's rules were not researched.

## 9. Records kept

| Record | What it holds | Kept for |
|---|---|---|
| Check decision | Policy version, rules-pack version, classifier model id, tier per element, reason codes, outcome | Set with counsel |
| Acknowledgement | Hazard class, policy version, time | The life of the account |
| Asset release | Asset id and version (from phase 2), content hash, tier, checks run and not run, the safety sheet | The life of the asset |
| Refusal or restriction | Category code and element. A short summary of the brief, not the conversation | Set with counsel |
| Report, or "this refusal was wrong" | Through the existing feedback inbox (`docs/features/feedback-reports.md`) | The inbox's existing rule |

- **Never in the safety log:** the full conversation, the date of birth (only the band), a precise location (only country and state). The terms say that safety decisions are logged and may be reviewed by staff.
- **Storage:** a new table in a hand-applied file (proposed: `server/sql/research_lab_safety.sql`), following `server/sql/comic_safety.sql` and `audit_log.sql`.
- **Review each week:** a sample of Tier 3 refusals, every Tier 2 project, a random sample of Tier 1. Measure the refusal rate, "this was wrong" reports, held-back assets against released ones, and days since each rules-pack review.
- **Incidents:** a written process, with a named owner role, for an injury report, a takedown request or a request from the authorities.

## 10. What is refused, and how it is said

The product's voice already has the rule: decline briefly and without moralising, then offer the closest safe
alternative (`server/src/ai/persona.ts`). Research Lab adds:

- **Name the category, not the method,** in one or two sentences, with no lecture and no hint on how to rephrase. Refuse the element and help the project: the rest of the build continues in the same answer.
- **Show it as a notice,** using what the chat already has: a notice attached to the answer (`CapabilityNotice`) when one element is refused, and a notice in place of the answer (proposed: a `policy` kind of `ChatTurn.notice`) when the whole request is. Each has one new action, "This was wrong", which opens the feedback inbox. Over-refusal is a product failure too, and this is how it gets measured.
- **A model's own refusal stays as it is today:** the turn says the model declined. The policy refusal is separate and does not depend on which model answered.

| Case | Wording |
|---|---|
| Tier 3 element inside a project | "I can't help design weapons or parts for them. I can keep going on the airframe, the camera mount and the flight controller." |
| Tier 2 element | "I can explain how this works and which standards apply, but I won't make build files for the mains side. With a certified power supply I can design everything after it." |
| Not adult, or age unknown | "Research Lab's build tools are for people aged 18 and over. Add your date of birth in Settings to check." |
| Place unknown | "Which country will you build and fly this in? The rules differ, and I only show ones we have checked." |
| No entry in the rules pack | "We have not checked the rules for (place) yet. Ask (regulator) before you build or fly." |

## 11. What a lawyer must review before launch

1. Product liability and whether disclaimers hold in each launch market, including how EU product liability rules treat an AI system that outputs designs. A disclaimer is not a shield where the law forbids excluding liability.
2. Export controls and sanctions: whether a generated design sent to one person is an export, and which countries to block.
3. Age policy across the whole product, against children's privacy law and each model provider's terms.
4. The EU AI Act: whether the company is a provider or a deployer, and how to meet Article 50.
5. Weapon-file laws in the US states named in section 2, the EU proposal, the UK commencement, Canada and Australia.
6. Engineering-licence wording and agent names (section 5, rule 6).
7. Intellectual property terms: who owns outputs, open-hardware licences that travel, patent-search wording.
8. The medical-device line for sensor and wearable projects.

Also ask about a report that OpenAI's November 2026 policy wants prior approval for platforms that pass its models
on (not verified; it bears on OpenRouter), and ask a broker about liability and cyber cover. No fees were researched.

## 12. Owner decisions this policy feeds

The decisions are kept in one list, README section 5. This policy supplies the detail for these:

| README id | What this policy adds |
|---|---|
| D13 | Approve part C of decision record 0009: the four tiers and the global Tier 3 list (section 2). From phase 0 the 3D tool's guide (`shared/design3d/describe.ts`) carries that list, with a test |
| D14 | The phase 0 switch. Decided 2026-12-30: `CHAT_3D_DESIGN` ships at `all`, with the Tier 3 list in the tool's guide. This document had recommended `admins` until the phase 0 measurements were in; `admins` or `off` is one line and a deploy away |
| D15 | 18 and over at launch, and an unknown age does not open Research Lab (section 6). The launch countries: the rules pack covers only those. Who owns the rules pack and the weekly review, and how often each entry is re-read (proposed: every quarter). The model for the rubric: the cheapest that returns structured output reliably, a verified-free model on free turns |
| D16 | A lawyer on the eight points of section 11, and a broker. No fee was researched: get quotes |
| D17 | Whether repeated Tier 3 requests that state intent to harm start a cooldown, as Comic Studio's strikes do. When public sharing opens: not before phase 4, and not before the duties in section 3.4 exist |

## 13. Safety work by phase

| Phase | What ships for safety | Needs | Running cost | What it proves |
|---|---|---|---|---|
| 0 The 3D design engine (this change) | Reports with assumptions; the guide's honest-wording rules; the Tier 3 list in the tool's guide, with a test; the `CHAT_3D_DESIGN` stage switch. These bind the 3D tool before phase 1: the Tier 3 list (section 2), honest wording (section 5), designs only (no machine control). The checks, the envelope, the rules card and the age gate begin in phase 1 | D13 and D14 | None beyond the chat turn | A model can design with engines without overstating them |
| 1 Research mode | The policy module, the check before a run, the envelope, the rules card (drones first), the safety sheet on the 3D card, the age gate, the terms, the refusal notice, the decision log | D13, D15 and D16; lawyer items 1 to 6; one hand-applied SQL file; a Gallery demo for the rules card | About $0.002 a project for checks; staff time each quarter for the pack; the lawyer and the broker are not priced | The tiers hold on real requests: no wrong refusal on the fixed briefs (proposed) |
| 2 Agent rounds, durable runs, projects, stored assets | The envelope across rounds and across runs that outlive a tab; the release check on stored asset versions, with hashes; the parts list screen, with its card; the project-level tier | Phase 2 storage (`02`, `03`) | Same per check | Splitting work across agents and days does not change the outcome |
| 3 Metered compute, circuits, more engines | The circuit and board screen; Approve for paid compute only inside the envelope; the outside-host test for compute jobs; the "not checked" list required of every engine | Phase 3 engines (`03`) and compute (`04`) | Same per check | Asset-level checks work beyond 3D |
| 4 GPU jobs, engines others add | Review rules for third-party engines; the public sharing gate (filter, report, block, contact) | D17; lawyer items 5 and 7 | Staff time for review and reports | The policy survives content and code the team did not write |

## 14. Sources

Behind this document: the plan's safety and legal research, its fact-check and a read of the code. The fact-check
covered 20 claims: its table corrects 4 (its tally line says 6); 9 were read on the vendor's own page. Pages read:

- Anthropic usage policy, and guidance for organisations serving minors: https://www.anthropic.com/legal/aup and https://support.claude.com/en/articles/9307344-responsible-use-of-anthropic-s-models-guidelines-for-organizations-serving-minors
- Apple App Store Review Guidelines (last updated 16 Oct 2026) and age ratings: https://developer.apple.com/app-store/review/guidelines/ and https://developer.apple.com/help/app-store-connect/reference/age-ratings
- KiCad library licence: https://gitlab.com/kicad/libraries/kicad-symbols/-/raw/master/LICENSE.md

Re-check before launch: Google's policy after 5 Jan 2027, OpenAI's wording on its own site, the UK commencement of
the template offence, the Supreme Court's action on the New Jersey petition, and every seed entry in section 4.
