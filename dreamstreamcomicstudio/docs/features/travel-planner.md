# Travel planner (the trip board)

"Peru in March, vegetarian, no eggs, from Boston" becomes one trip board: flights, trains, buses and rides, places to
stay, food that fits, sights, past weather, holidays, entry rules, money, news, photos, a plan for each day and a
budget. A dozen specialists look things up at the same time. Every fact has a source; what was not found is said, with
a link to look for it. Nothing is written from memory.

One day out is a smaller thing with its own tool, `plan_day` (below).

## The way through the code

| Step | Where |
| --- | --- |
| Is this message about a trip? | `server/src/ai/trip/tripTurn.ts` (English), `tripWords.ts` and `languages.ts` (every other language, typing slips) |
| The trip already on the board | `services/tripContext.ts` sends it, `server/src/ai/trip/tripContext.ts` checks it and tells the model |
| How the chat model behaves | `tripGuidance.ts`; what it may fill in: `args.ts` |
| The tool of the turn | `planTripTool.ts` (its own model calls), `tripTool.ts` (which trip, the time limit, an honest end) |
| What they said, made whole | `brief.ts`, with places from `place.ts` |
| The run | `engine.ts`: specialists in `jobs/`, their tools in `env.ts`, pages read by `pull.ts` and `read.ts` |
| The last check | `check.ts`: a fact without a source, or a figure no such thing can cost, does not reach the board |
| Days, budget, answer | `days.ts`, `budget.ts`, `digest.ts` (the text the chat model gets) |
| What both sides share | `shared/trip/types.ts` (the board), `shared/trip/when.ts` (dates, nights, prices for the slider) |

## What the planner understands

### Which messages are about the trip

With a trip on the board, a remark about the people who travel is a change to it, however casual: "I forgot to say, my
son is allergic to peanuts", "my mother gets tired quickly", in any language. A question in general ("what is coeliac
disease?") is not. When it is not sure, the planner is on the table and the model decides.

### What a follow-up keeps

A change carries only what changed. Everything else stays: food rules, wishes, budget, passports, nights.

- What it names is **added**. Food rules, wishes and things to avoid are never replaced by a shorter list.
- Only `drop` takes something off, in the words the board uses. The assumptions on the board say what was kept and
  what was dropped.
- `stops` is the whole route after the change. A place left out comes off, and the board says so.
- It starts from the dates and the length the slider was left at.
- A new last day moves only the last day; the first one stays.

### Dates and people

- Dates are read in the shapes people write them ("del 3 al 10 de mayo", "5月3日", "03.05.2027"). A day without a year
  is the next one to come; a day that has passed is moved a year on, and the board says so.
- Words that are no date ("next Friday" is for the model to count) are handed back with a request for YYYY-MM-DD. They
  never turn into "no dates given".
- 29 February in a year without one is the 28th, said on the board.
- The last day they gave counts when the nights are the planner's own choice. Nights they asked for win over it, and the
  board says that the trip ends after that day.
- At most 60 nights, 8 stops, 20 adults and 20 children on one board. More is said, not cut in silence.
- The ages of children are never asked for before a plan. When they are said ("two kids, 4 and 9"), they go to the
  sources that take ages (`shared/trip/ages.ts`), and only with one for every child. Without them the board has one quiet
  line, "Add the children's ages for truer prices", which asks in the chat for the fares and rooms again (`ChildAges.tsx`).
- Rooms are counted for the group: as many adults in each as the price is for (two when it does not say), children
  beside them up to four in a room. The budget line says "4 nights, 6 rooms".

### Places

- A state or province counts: "Portland, Maine" is never the Portland in Oregon, not from the second map either, not in
  the kept answers, and not in links and searches.
- A home is kept as a part of town. A street, a house number or a postcode is not kept, not sent to a search service and
  not put in a link.

## How a run works

- The whole run has 32 seconds; each specialist has less. The board is sent as it fills. A run that is stopped or late
  keeps what it found.
- **One message, one board.** A second call in the same turn gets the first answer back with a request to offer the other
  trip next. The turn holds money for the most model calls one plan may make (`TRIP_MODEL_CALLS`, `routes/chat.ts`) and
  settles what was used, also when it was stopped. A turn on free models holds nothing and stays free.
- **Kept answers.** What a specialist found is kept for 30 minutes and used again for the same place, dates and wishes.
  An answer is kept only when it is whole: not when a service, a search or the reading of a page did not answer.

### Copied, not written

The small model that reads pages copies words; `read.ts` makes figures of them.

- A quote has to be on the page, and every figure in it has to be a whole figure there: "$200" is no part of "$1,200".
- Prices are read the way they are written around the world: 1.234,50 or 1,05,500, "150k", "2 lakh", "3万円". A figure
  that can be read two ways is left out.
- Languages without spaces between words (Japanese, Chinese, Thai) are looked up inside a run of letters.

### Not found, and not looked up

These are two different things and the board and the answer keep them apart:

- **Nothing found**: it was looked for. The section says so and has a link.
- **Could not be looked up**: a service, a search or the reader did not answer. The section says to ask again in a few
  minutes, and the answer says that nobody knows. It is never told as "there is nothing".

"Missing" on the board lists at most 16 things and says how many more there are. A board that reaches its size limit
says that it is full.

## What the facts on the board mean

### Food rules

- A rule the planner has a word for (vegetarian, halal, nut-free ...) and a rule in the person's own words ("no
  shellfish", "allergic to sesame") both hold, side by side. `foodRules` in `server/src/lib/travel/diet.ts` reads them
  for the restaurants, the plan of each day, the phrase card and `find_places`.
- A rule may be written in any language: `server/src/lib/travel/foodWords.ts` puts the food words of other languages into
  English for the reading, and the board keeps the person's own words. A word that is not in the list ends in "ask first".
- A place can be marked as fitting only for the rules something real speaks about. A rule in their own words that
  nothing read speaks about always ends in "ask first", and no dish is recommended or praised against it.
- The card to show in a restaurant always names the allergy. "None" or "no known allergies" is no rule.
- A page that says a kitchen uses the very food somebody must not have (peanuts, garlic for a Jain guest, sesame when they
  said that they are allergic to it) is told as a warning, and that kitchen is never called fitting. When the page says it
  of every dish, the kitchen is left out.
- With an allergy or a rule of faith, a kitchen nobody knows anything about stays in the list to ask, and is not put in
  the day plan while the same town has one that is known to fit.
- Words about the diet stand on the board only for people who have a food rule.

### Wheelchairs and steps

`server/src/ai/trip/access.ts`, for a need said in any language.

- What the map says about the door of a hotel, a kitchen or a sight is shown as the map's own line, never under "Guests
  like". A place it marks as not open to wheelchairs is not on any day, and the board says which ones that were. One it
  marks as only partly open says so in the plan too: "ask before you go".
- Whether a train, a bus, a taxi or a plane can be boarded is looked up by nobody, and the board says that.

### Prices

- Every price keeps the dates, the people and the way it was seen for. A fare seen for other dates is shown as that and
  never as the price of the dates on the slider. Fares seen for one day of a month give a range for the month, with
  the cheapest and the dearest day named: an estimate, not a live price.
- **A board opened on a later day** has no live prices: they are "price when checked", and the head names the day they are
  from, with a press to look them up again (`agedBoard` in `components/chat/trip/seek.ts`). No amount changes, and what
  is saved keeps the word it was read with.
- Not every month of a long window is asked for. A month without a fare is "no fare known", and the gap of the flights
  says which months were asked. When all months cost the same, none is called the cheapest.
- Somebody who wants no flights sees no lane of fares.
- With the ages of all children the fare source is told who is under 2 (on a lap, one for each adult, the next ones with
  a seat), who is a child and who pays as an adult, and the room sources get the ages. Without them every child is
  counted with a seat of their own, and the board says so. The range of a month is for the adults alone.
- After a flight that lands the next day, the rooms are asked for once more, for the nights somebody sleeps there: once for
  each town whose first night moved, and only while the source has calls and the plan has time left. Otherwise the price
  stays the one of the first look, and the board says for which nights it is.
- A bare "$" is US dollars, unless the address of the page (".com.au") or its words name another dollar. Where the
  country itself writes "$" and nothing settles which one is meant, the figure is left out.
- What a hotel asks for on the spot (resort fee, city tax) is added to the nightly price when it is in the same money.
  In other money it is named beside the price. A tax that a hotel service lists as already in the price is not added again.
  One that it leaves open is counted on top, and the price then says "about" and names that part.
- "Free" is written only for a place that is free as it stands. "Free on the first Sunday" is shown as that sentence, and
  a place with a price is not called free.

### The budget

- One way to it for the server and the slider: `budgetFor` in `shared/trip/when.ts`. Each town counts its own nights at
  its own price, and each night in its own month.
- A trip that flies home from another town counts the flight there and the flight home, each on its own line. When a
  part has no price, "Missing" names it, and the board does not call the trip inside their budget: "not the whole trip
  yet. Still to come: flight home".
- A price for a room is counted for every room the group needs, a ride for every car. Booking links ask for all rooms.
- Two dates are compared as like for like only when both sides are known in the same way. A total that holds a fare or
  a room seen for other dates carries a caution.

### The days

- The first day starts when they land by the clock of that place, the last one ends when they have to leave. The night
  on the way needs no room; a flight over the date line can need one more.
- A place is not planned on a day it is known to be closed, and a kitchen not at an hour it is known to be shut. A sight
  that is closed on every day with room has no day, and the board says so.
- How often a train or a bus runs is said for the hours it was read for ("in the morning"). For the way from the airport
  the board asks again for the hour they really land, once a flight is known (`shared/trip/landing.ts`, `WhenYouLand.tsx`).
  Where no timetable could be asked it says that the hour was not checked, and shows only what a page says about late hours.
- A flight that leaves shortly after midnight means the evening before at the airport, and the plan of that evening says so.
  A flight over the date line can land on the day before.
- A season they came for ("cherry blossom") is looked up by name. Dates that a page gives for every year are shown as
  its usual dates, not as those of this year.

### Entry rules

- They are looked up for the passports the person named (`passports`, two at most, more are said). A passport is not
  the country they leave from: when nobody named one, that country is only a guess, every line says "If your passport is
  from ...", and the board asks.
- A line is shown only when the page speaks about that passport, or about everybody. A line about other people's
  passports is left out. Every rule sends them to the embassy before they book.
- A flight that changes planes in a country the trip does not visit is named (`transit.ts`): whether a visa is needed to
  change there is not looked up.

### Places with the same name

- A town that several places share ("Springfield") is not chosen in silence, also when the country was named. The board
  says which one was taken and names the others.

## The board on screen

`components/chat/trip/`. In a chat answer it is a digest that opens in place (`TripDigest`), on a board and opened large
it is a page (`TripBoardPage`), and a tile on a board shows the dates and what is picked (`TripGlance`). All three read one
view of the dates, `tripView`, so a total is the same number in the bar, the tile, the card and the budget.

### Moving the dates

- A change of the dates changes everything that hangs on them: fares, rooms, totals, weather, opening days, links, the
  plan of each day. A price seen for other dates says so and is never called live.
- **Short stays.** With fewer nights than towns, the last towns get none, and the board says "The trip is too short for
  Porto" with a press that makes it longer. After a night flight a stop of one night has no night left: that is said too.
- **A day that has passed.** Advice with a deadline ("ten days before you travel") that is over for the chosen dates says
  so, and offers dates that leave time for it.
- **Two dates compared.** "Keep to compare" holds one choice beside the other.
- **Speed.** What is in sight follows the finger. Parts far away take the new dates when the slider rests (`pace.ts`).

### Reading it

- The bar with the dates and the total stays at the top once the slider has scrolled away. It watches the box the board
  scrolls in, which is the window only on a page of its own (`scroller.ts`).
- Names go through `PlaceName` (or `nameInLine` in a line of plain words), so an Arabic or Hebrew name never changes
  places with the number behind it.
- On a map the names of the towns come first, then the times on the lines, then what is said beside a town's name, then the
  names of places (`MapCanvas.tsx`, `fitNames` in `components/chat/map/layout.ts`). Nothing is written under the buttons,
  half over an edge or on the line with the map's authors.
- A place opened under a narrow map is brought into sight. Esc or Close goes back to its pin. One finger on a map in a
  page scrolls the page, two move the map.
- **Printing** gives the whole trip and nothing else, in light colours, without the slider and the buttons (`print.css`,
  `usePrint.ts`). The map and pictures are on paper when they were scrolled to before.

### Asking for more

"Look again", "Find more to see" and a day's "Change" ask in the chat the trip came from. From a saved board they start a
new chat, and the message then carries the trip in words: places, dates, people, food rules, budget and picks
(`tripInWords`), because the new chat has never seen it. `tripTurn.ts` knows a message by these words.

## Saved boards

Travel times of a map service may not be stored with a board, so a saved board asks for them again
(`POST /api/chat/trip-ways`, `routes/tripWays.ts`, `waysAgain.ts`). Each journey is asked for when it comes into sight, and
the answer is kept for the visit; nothing is asked on a timer. Journeys that come into sight together go in one question
(three at most). There is a limit for each person (12 questions a minute, 40 a day), and a part of the service's day is kept
for new plans. When it is used up the board says so and its links still open each journey. The day plan, the map and a
print show the minutes of the journeys that were in sight.

- **What is only lent is never kept.** Map minutes, fares and texts that may be shown but not stored are taken out of a
  board before it is saved on a board and before its chat is stored, sent to another device or copied
  (`shared/trip/lent.ts`). A stored chat that still holds them is cleaned when it is read. A card in an old chat asks for the
  minutes only when it is opened large or when "Show them here" is pressed.
- **A request that fails** is said beside the journeys with a press to try again. It is not taken for "nothing found".
- **An old or damaged board opens** with what is whole in it: `shared/trip/whole.ts` leaves out what cannot be read and
  makes nothing up. A tile that still cannot be drawn says so, with "Try again" and a way to remove it, and the rest of
  the board stays.
- **Saving picks** writes each hotel from the night one really arrives there, and names picks that have no night on these
  dates instead of saving them.

## One day out: `plan_day`

`server/src/ai/tools/dayPlan.ts`. "Plan my Saturday in Lisbon", "does this day work?". The model gives the stops in
order (12 at most); the tool looks up the rest and hands back what does not fit, so the model can move a stop and ask
again. A trip with nights, fares or somewhere to stay is `plan_trip`.

- **Where and when open**: OpenStreetMap through Nominatim, one look-up a stop. A name found more than 80 km away is
  taken for another place and left out. The hours of that weekday and of public holidays are read by
  `shared/trip/openingHours.ts`; hours it cannot read are not shown as open or closed.
- **From one stop to the next**: OSRM, on foot unless asked otherwise, and by car as well when the walk is long.
- **The day**: hourly forecast, sunset, the public holiday, and pictures from Wikimedia Commons with their credit.
- **What fits**: `shared/trip/dayLine.ts` works out each stop's time, when to leave and what clashes. The server and the
  card use the same file, so the answer and the card cannot disagree.
- All look-ups share 13 seconds. What was not found in that time is said to be missing.

## Card UX — `components/chat/artifacts/ItineraryCard.tsx`

Type `itinerary`, density-aware. The words and sums are in `artifacts/itinerary/model.ts`, the picture in
`DayLine.tsx`.

**Compact**: what is next and when to leave for it, the day as one line of time, the first thing that does not fit,
and what is still to book. It uses the clock of the place, not of the reader.

**Detailed**: the day as a line with the ways between stops, the hour it is now and the chance of rain. "Running late"
moves what can move and names what will not wait (booked tables, departures). "To sort out" lists the clashes and asks
the chat for an order that fits. Each stop has its hours, the way on, and a press for "It is booked", kept on the
device. Pointing at a stop lights it on the line, in the list and on the map. A trip saved earlier with several days
gets a day picker, its costs, tips and packing. "Plan this fully" asks for the trip board.

## Entry points

- **A message**: any trip, fare, way between two places or place to stay, in any language.
- **`/trip`** (`services/chatSkills.ts`; also `/travel`, `/itinerary`, `/vacation`): the person's own words go into the
  chat whole. Runs the recipe below.
- **Recipe `travel-planner`** (`server/src/ai/recipes/library.ts`): a destination, and days, style and budget only when
  they were filled in. It is a chat turn like any other, with the live board.

## Related tools and travel MCPs

- `find_places`, `get_weather` and `convert_currency` answer a narrow question without a plan. `show_map` is a map alone.

Free travel MCPs in the curated catalog (`server/src/ai/tools/mcpCatalog.ts`,
category `travel`) extend planning with one-click connect from the Tools dashboard:

- **Ferryhopper** (`https://mcp.ferryhopper.com/mcp`) —
  ferry routes, schedules and booking info across operators (island-hopping legs).
- **SubwayInfo NYC** (`https://subwayinfo.nyc/mcp`) — NYC
  subway/transit status, delays and service alerts.

See `docs/features/mcp-directory.md` for how connected MCP tools enter the loop.

## Gotchas

- Tests of the engine never call a live service: they pass `find`, `jobs`, `search` and `readPage`.
- `travellers.test.ts` follows five invented people from their message to the saved board, with stand-in sources
  (`travellers.worlds.ts`). A new rule about people belongs there too. `japanKorea.test.ts` follows one trip through three
  messages and checks that every part of the board moves with each change.
- `shared/trip/when.ts` works out nights, rooms and prices for the slider and for the server. Do not work them out a
  second time elsewhere.
- Public map and weather services are shared and may be slow or down. That is "could not be looked up", see above.
- A trip saved before the trip board exists as an `itinerary` card and still opens.
