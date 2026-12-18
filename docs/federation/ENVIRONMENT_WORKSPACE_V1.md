# Environment workspace v1 (candidate)

TheHub's Environment workspace is the `environment` tab of the AguaYLuz page, opened at `/aguayluz?tab=environment`. It is
the Hub's home, under ADR 0001, for environmental context that the reference application shows on its live-operations
and data screens. It holds two panels: the latest report of a weather station of Puerto Rico, from the National Weather Service
(Phase 7, P7-B, TWIN-034 to 038), with a registry of the stations the service lists and an on-demand check of one station's latest report
inside it (Phase 7, P7-C, FDX-042 and FDX-044), and the earthquakes the U.S. Geological Survey's catalogue lists around a place, in a
window, at or above a magnitude (Phase 7, P7-A).

Under ADR 0006 the Hub, not a producer repository, owns external acquisition. Both services are keyless and answer cross-origin
reads, so the page reads them directly from the browser, once when the tab opens and again only when the person presses the
button (the registry's check reads one station when its own button is pressed). Nothing is polled, stored, or sent to a producer, so the capability `aguayluz-environment` is classified `client_only` in
`.federation/gui-capabilities.json`.

The panels report what a station or a catalogue says. They are not a hazard assessment, a forecast, or a statement about any
cause: a count is of catalogued events inside a circle, a window and a floor, and a reading is a station's report, and neither says
anything else. The sections below on counts, states, privacy and references are about the earthquakes; the weather panel has its
own section, "Weather at a station", and the registry and its flags have theirs, "Station registry and quality flags".

## What is computed, and where

| Piece | Where | What it is |
|---|---|---|
| Reader | `server/frontend/src/environment/seismic.js` | `loadEarthquakes` (contract `environment-seismic-v1`), `parseSeismicRequest`, `windowOf`, `eventsUrl`, `parseEvents`, `summarise` |
| Words and drawing | `server/frontend/src/environment/seismicView.js` | The headline, the state note, spans of time, and the bar geometry, as pure functions |
| Panel | `server/frontend/src/components/environment/SeismicPanel.jsx`, `EnvironmentWorkspace.jsx` | The form, the result and the table; mounted lazily by `server/frontend/src/pages/AguaYLuz.jsx` as the `environment` tab |
| Form pieces | `server/frontend/src/components/environment/fields.jsx` | The labelled field, the input, the select and the button class. They are the Sky workspace's pieces written again on purpose (see "Bundle") |
| Raw report decoder (P7-B) | `server/frontend/src/environment/metar.js` | `decodeMetar`: the groups of a raw METAR the weather panel checks the service's fields against (wind with gust and variable, cloud layers, temperature and dew point, altimeter, sea-level pressure), and the groups it does not read, listed |
| Weather reader (P7-B) | `server/frontend/src/environment/weather.js` | `loadStations`, `loadObservation` (contract `environment-weather-v1`), `parseStations`, `parseObservation`, `assess` (each quantity beside the raw report), `TOLERANCE` |
| Weather words (P7-B) | `server/frontend/src/environment/weatherView.js` | The conversions (held to closed forms), the compass point, cloud amounts, quality flags, statuses and providers, as pure functions |
| Weather panel (P7-B) | `server/frontend/src/components/environment/WeatherPanel.jsx` | The station choice, the report, the raw report, the table of readings; mounted above the earthquakes by `EnvironmentWorkspace.jsx` |
| Quality flags (P7-C) | `server/frontend/src/environment/quality.js` | `qualityOf`: the six flags of one station's latest report, each with its state, the values its rule used as the report gave them, and its method, as a pure function of a read |
| Registry filters (P7-C) | `server/frontend/src/environment/stations.js` | `filterStations` (plain text and the provider's exact label), `providerOptions` (each provider with how many stations hold it), and the text for an instrument no source covers |
| Registry words (P7-C) | `server/frontend/src/environment/registryView.js` | A station as the list gives it (position, elevation as listed, time zone), the count shown, the availability word and each flag's words, as pure functions |
| Registry panel (P7-C) | `server/frontend/src/components/environment/StationRegistry.jsx` | The disclosure, the two filters, the table of stations and the checks; mounted inside `WeatherPanel.jsx` after the station-list sentence |
| Frozen answers (P7-B) | `server/frontend/src/environment/fixtures/nwsObservations.json` | Real answers of the National Weather Service on 2026-12-15 (public domain): the station list, the latest report of one station of each provider kind, a 404, and 30 reports of each of the five airports |
| Frozen answer | `server/frontend/src/environment/fixtures/usgsEarthquakes.json` | The four answers the service gave on 2026-12-15 (public domain), with the four addresses that produced them |

## What a count is

A count is of the catalogue's earthquakes **inside the radius**, **inside the window** and **at or above the magnitude floor**,
and it is always written with all three: "23 earthquakes of magnitude 2.5 or more within 300 km of 18.2, -66.5 in the last 7 days".
Three choices keep that sentence honest.

- **The radius and the floor are asked of the service, not applied afterwards.** They are query parameters (`maxradiuskm`,
  `minmagnitude`), so the service's own selection is the answer. The reader does not post-filter a larger list.
- **A lower floor gives more events, so the count at every magnitude is read beside it.** The panel asks the service a third
  question without the floor and prints both numbers ("At every magnitude the catalogue holds 40 for the same place and time"). A
  person who sees only the count above the floor cannot tell how much of the catalogue it leaves out.
- **The headline is the service's own count**, from its `count` endpoint, not the length of a list. The list is read beside it (the
  newest 2000 events, newest first) and has to agree with the count. If it does not, the state says so, with both numbers.

The window ends at the whole second of the moment of the read and starts a whole number of days (1 to 30) before it. Both ends
are written to the service in UTC, to the second, so the same read can be repeated and the page prints the window it asked for.
A 24-hour bin includes its first instant and not its last; the final bin also takes the instant the window ends. An event
the service lists outside the window is counted separately and is not drawn.

## States, and what is never shown

| State | When | What the page shows |
|---|---|---|
| `REFUSED` | A value in the form is not usable, before anything is asked | The reason, at the field, with focus on it. No request is made |
| `UNAVAILABLE` | A request failed, answered an HTTP error, was not JSON, had no count, or had no list | The reason. **No number at all.** "No count is shown: a read that failed is not '0 earthquakes'" |
| `OK` | The three answers are usable and the list agrees with the count | The numbers, the latest, the strongest, the 24-hour trend and the newest 25 events |
| `INCONSISTENT` | The list and the service's own count differ (the catalogue may change between the two requests) | The count as the service's, both numbers, and "read again to settle it". The strongest card is headed "Strongest of those retrieved" and says the list holds fewer or more events than the service counts, so a stronger event may be missing |
| `TRUNCATED` | The catalogue holds more events than the list can (more than 2000) | The count as the service's, the number the list holds, and a note that the chart covers only those. The strongest card is headed "Strongest of those retrieved" and says that only the newest N of the M events were retrieved and an older, stronger one may not be among them; with none retrieved it says "None among those retrieved", never "None in this window" |

A request that fails is **never zero**. "0 earthquakes" appears only when the service understood the request and answered 0, and
the page then says that this is an answer it gave. A missing magnitude or depth stays missing ("magnitude not given",
"depth not given"), never 0. An event with no time or no position is counted as not read and the page says how many, so it
is not dropped quietly.

### The radius of 0

The service answers a radius of 0 with HTTP 200 and a count of 0. A radius of 0 therefore reads as a clean "no earthquakes
here", which would be a false all-clear. The form refuses it, in words, before asking. The radius must be more than 0 and at most
20001.6 km, the largest the service takes (probed on 2026-12-15: it answers 20001.6 with a count and 20001.7 with HTTP 400, "Valid values are 0 <= maxradiuskm <= 20001.6"; it accepts 0, which is the trap).

More than 0 is not enough, because the address writes the radius to three decimals: 0.0001 km is above 0 as typed and would be asked as `maxradiuskm=0`, the same false
all-clear, under a headline that named a nonzero radius. The smallest radius taken is therefore 0.001 km, and a smaller one is refused in words. For the same reason the
request the panel holds carries exactly the numbers the address writes (the place to six decimals, the radius to three, the magnitude floor to two, a place a hair below zero
as 0 and not -0), so the headline never names a radius, place or floor that was not the one asked. This was found by the automated review of the pull request, not by the first tests.

## Privacy surface

Reading asks `earthquake.usgs.gov` with a plain GET (no cookie, no key, no custom header). The request carries the centre, the radius,
the window and the magnitude floor, so the Survey can tell which place the person is looking at, and nothing else. The panel
says what is sent in the paragraph above the form; the first read is made when the tab opens. The default centre is Puerto Rico and the nearby seas (18.2, -66.5,
300 km), the producer's own region. Nothing is stored in the browser.

A link to an event is shown only when it starts with `https://earthquake.usgs.gov/`, and opens in a new tab.

## How it is held to references

The reader is held to the service's real answers, frozen, and not to this code's idea of them.

- **A real, frozen answer.** `usgsEarthquakes.json` holds what the service returned on 2026-12-15 for the four questions the reader builds
  (count and list, with and without the floor): 23 earthquakes of magnitude 2.5 or more and 40 at every magnitude within 300 km of
  18.2, -66.5 in the seven days to 2026-12-15 17:30:33 UTC. The test builds the addresses and compares them, character for
  character, with the ones the answers were read from.
- **Distance by a method that is not the reader's.** Every event in the frozen answer is checked against the radius with the haversine formula, which the
  reader does not use.
- **The floor by hand.** The list at the floor is compared with the list at every magnitude with the smaller events removed by hand.
- **The count against the list.** The service's two endpoints (`count` and `query`) are checked to agree on the frozen answer at both floors.
- **The 24-hour bins by hand.** The trend is recomputed event by event against the bin edges and compared bin by bin.
- **Edges.** An event on a bin edge, on the first instant and on the last instant of the window is placed in the bin the rule says.

Mutation checks: the reader's 60 mutants (radius and window limits, each coordinate's check, the order and shape of the address, missing
magnitude or depth read as 0, bin edges, the count/list rule, the failure states, abort handling and the defaults) are all caught; so
are the view helpers' 30 and the panel's 32. Survivors were turned into tests: an event with no longitude, a link that is not
text, an id that is only a code, the latest read in the window and not in the list, a catalogue that holds exactly as many events as the list can, the
limits written as numbers, a day's length in minutes, an older read ending while a newer one is still out, a refusal taken away when another read is asked,
the browser's own form submission, each field's refusal, and a place that is not given. Three mutants were equivalent, not survivors: a clamp of a negative
span (which reads "less than a minute" either way) and a check in the failure branch (every newer read aborts the one before it) were removed as dead code,
and a list key that changes nothing a person or a test can observe was left.

The two corrections made after the automated review of the pull request (a radius that is written as 0, and the strongest card of a list that is not the whole answer) were
written test first, and the tests failed on the earlier code before the fix. They were mutation-checked in the same way: 32 mutants of the new code (the written precision of
each number, the refusal and its words, each state's heading, note and empty text, and the panel's use of them) are all caught. One survived, the longitude written to five
places instead of six (the table of values held only the latitude to six places), and became a test case.

## Weather at a station

The panel reads the National Weather Service's station API (`api.weather.gov`, public domain, keyless, `access-control-allow-origin: *`)
with two plain GETs when the tab opens: the stations of Puerto Rico (`/stations?state=PR&limit=500`) and the latest report of the station chosen
(`/stations/{id}/observations/latest`, San Juan airport, TJSJ, by default). The addresses carry the state code and a station identifier and nothing
else, and the panel says so above the form. A station is read again only when the person presses the button.

The sentence under the station choice says how many stations the list holds and, when there are any, how many entries of the service's list were left out: entries with no usable
identifier (not listed) and entries that repeat an identifier (listed once). A count of stations is therefore never quietly short. When the pages the panel reads run out before the
list does, the sentence says that instead ("The first N stations are listed; the service has more than this page limit reads"), with the same numbers. This was added after the
automated review of the earthquake panel, whose two findings (a request that is not the one that was validated, and a figure drawn from a partial list) were put to this panel too:
the first holds already, because the trimmed identifier is the one that is tested, sent and shown; the second did not hold for the station count.

### What the service does (probed on 2026-12-15; frozen in the fixture)

The service cannot be taken at face value. Each of these was found by reading its answers before any code was written, and each changed the reader.

| Finding | What the reader does about it |
|---|---|
| The station list is paged, and its `next` link is **always** present: the page after the last one is empty and names another cursor (offset 1000). The page size is 500 and Puerto Rico has 157 stations | A page is the last when it is shorter than the page size; a full page is followed, at most four times (`TRUNCATED` beyond), and only to an address of the service itself |
| The list of recent observations (`/observations?limit=`) answers a **different, emptier version** of an observation than the single-observation address does: the 16:56 UTC report of San Juan had no temperature and a gust of 44.64 km/h in the list, and a temperature of 30.6 °C and no gust at `/observations/latest` and at its own address | Only the single-observation address is read. The list is used for nothing but the frozen corpus of raw reports |
| The parsed fields **lose what the raw METAR says**. Of 139 frozen reports that have a raw message, the service's wind speed and temperature are empty in 113; of 65 raw reports that state a gust, 36 have no gust; of 119 that have cloud groups, 65 have no cloud layer; in 57 not one value is given. TJBQ's latest report has every field empty beside a complete raw report (`10008KT FEW050 SCT060 29/23 A3005`) | The raw report is decoded in the browser and each quantity is set beside it (below) |
| The raw message is often the report **twice** (50 of 139), once with the second copy glued to the first (`A3000TJPS 151055Z`, 4 times) | The first copy is read, the copies are counted and said to agree or differ, and a copy glued to the group before it is found |
| `textDescription` is often empty, and `cloudLayers` can be `null` for a station that is not a METAR station | Neither is read as a statement about the sky |
| The service's `barometricPressure` equals the **altimeter setting** in pascals (`A3003` is 101690 Pa), not the pressure at the station; its `seaLevelPressure` is the report's SLP group | The field is shown under its own name with a note, beside the sea-level pressure |
| It gives two elevations for one station (San Juan airport: 3.048 m in the station list, 19 m in its observation) | No elevation is shown; nothing here needs one |
| A station that has published nothing answers 404 with a problem document (`application/problem+json`), readable cross-origin | `NO_REPORT`, in the service's own words, **only** when the body is the service's own `NotFound` problem document (status 404 and the `/problems/NotFound` type): not a failure, and not zero. A 404 without that document (no body, not JSON, another status or type) is `UNAVAILABLE`: it is not read as the service saying the station has no report |
| A station's provider label changed between two reads of the list a few minutes apart (`NOS-NWLON` 6 then 5, `MARITIME` 1 then 2) | The provider is the service's label, shown as given, and explained only for the five identifiers this page is sure of |
| The automated station at Ponce (TJPS) reported a dew point of minus 31 to minus 36 °C beside a temperature of 25 to 32 °C. Of its 31 frozen reports 25 carry both values and all 25 show it (the other 6 carry neither). Every other pair (121 of the 146 reports that carry both values) is within 9.7 °C | The value is shown as the report states it, decoded and labelled, not corrected or dropped. The registry's check flags it by a stated rule (see "Station registry and quality flags"), as a rule's result and not as a finding about the instrument |

### What a reading is

Each quantity (temperature, dew point, wind direction, speed and gust, barometric pressure as the service names it, sea-level pressure) is set
beside what the raw report says, and has one of five statuses:

| Status | When | What the page shows |
|---|---|---|
| `AGREE` | The service gave a value and the report gives one, within the tolerance | The service's value, with its quality flag |
| `DISAGREE` | Both, and they differ by more than the tolerance | **Both**, side by side, with where the report's came from. Neither is chosen |
| `FIELD_ONLY` | The service gave a value and there is no raw report (a buoy, a tide, fire-weather or amateur radio station), or the report does not carry that group, or the report's own time is not the observation's (the report is not used, see below) | The service's value and its flag, and a line that there is nothing to check it against |
| `RAW_ONLY` | The service's field is empty and the report states it | The value **decoded from the report**, said to be, with the group it came from (for example "the remarks' T group (tenths of a degree)") |
| `NOT_REPORTED` | Neither | "not reported". Never 0 |

A raw report is used as the current reading only when its own day, hour and minute are the observation's. When they are not (an older report left in the message), the report is **not used**: none of its values and none of its cloud layers is compared or shown as current, what the service gave stays `FIELD_ONLY`, what it did not give is `NOT_REPORTED`, and the page says that the report's own time is not the observation's. An older report's values are never presented as the current ones.

Cloud cover is a list of **layers** (an amount in eighths of the sky and a base), not a percentage: a percentage would be a convention and is not given.
A gust the report does not state is not reported, not a gust of 0. A value the service gives in a unit this page does not read is withheld and the
unit named. The quality flag of each field is the service's, explained as the Meteorological Assimilation Data Ingest System defines it (Z preliminary, C coarse,
S screened, V verified, X rejected, Q questioned, G and B judged by a person, T virtual temperature); a decoded value has no flag of its own and the table says so.

The tolerances are set above the largest difference measured over the frozen reports and far below a real disagreement: wind 0.25 km/h (the service converts knots through
metres per second to one decimal; the worst measured is 0.196 km/h; a knot is 1.852), the altimeter 10 Pa (it rounds to 10 Pa; the worst is 5.15), sea-level pressure
6 Pa, temperature 0.06 °C against the T group and 0.5 °C against the whole degrees of the body, direction 0.5° and a cloud base 5 m (it rounds to 10 m).

### How it is held to references

- **Values read off real raw reports by hand.** The decoder tests state, for each of ten real reports (a gusting report written twice, a report with two layers and no remarks, an automatic report of a clear sky with a dew point written `M31`, variable
  wind, a report with spaces between its copies, a corrected report with three layers, a copy glued to the group before it, a typed `BNK060` and a `CLT` that are not read as layers, present weather and visibility
  that are listed and not read), the values decoded by eye from the string by the standard coding.
- **The service's own parsed fields, over all 164 real reports.** NWS derived those fields with another implementation. Wherever both gave a value they agree: wind gust 29 times, cloud layers 59, wind speed 26,
  wind direction 26, altimeter 26, temperature to the tenth 17 and to the whole degree 9, dew point 17, sea-level pressure 16, with no disagreement beyond the tolerance, and the report's own time group is the
  observation's time on every report that has one.
- **Closed forms** for the conversions: water freezes at 32 °F and boils at 212 °F, minus 40 is minus 40, a knot is 1.852 km/h, a standard atmosphere is 101325 Pa, 1013.25 hPa and 29.9213 inHg, a foot is 0.3048 m,
  and the compass sector edges (11.25° is the edge of north).
- **Every status, on observations built to reach it**, named SYNTHETIC in the tests, with each tolerance tested at its edge (just inside agrees, just outside disagrees), a calm wind, a variable wind, an altimeter in
  hectopascals, a clear sky, three copies of a report, copies that differ, a wind in another unit, and a report whose own time is not the observation's (its values and layers are withheld).
- **The failure states**: the network failing, an HTTP error, a body that is not JSON, an answer with no observation or no time, a recognised 404 with and without a `detail` (`NO_REPORT`) and an unrecognised one (no body, not JSON, a missing type, another status or type: `UNAVAILABLE`), a cancelled read that ends by itself, and an identifier that is not
  a station (refused before anything is asked).

Mutation checks: the decoder's 40 mutants (each conversion constant, each group's pattern and sign, the T group and SLP rules, the repeated and glued report, the refusals), the reader's 49 (page size and cap, the paging rule and the host check, the identifier rule, each tolerance, the unit and quantity tables, every status, the time check, the 404 and failure states), the view's 40 and the panel's 34 are all caught. Survivors were turned into tests: the tolerances written as numbers and tested at their edges (a test relative to the constant cannot notice the constant move), the rounding of a direction and of a cloud base, a visibility in metres that is not a wind, and a late answer from a cancelled list read. One mutant, cancelling an earlier list read inside the read, was removed as dead code: the list is read once and the cleanup already cancels it.

The station-list sentence (the entries left out) was written test first, the five new tests failing on the earlier code, and mutation-checked on its own: 19 mutants (each state's
sentence, the singular and plural of the entries and of their verbs, the order and joining of the sentences, the counts, and the panel's use of it) are all caught, with no survivor.

The two changes made after the pull request was opened (a raw report is used only when its own time is the observation's; a 404 is `NO_REPORT` only with the service's own `NotFound`
problem document) were mutation-checked in the same way: 15 mutants (the day, the hour and the minute of the time comparison, the use of the report's values and of its cloud layers,
the status and the type of the problem document and the address it is compared with, the service's own detail, the unrecognised 404 reading as an answer, and the panel's heading) are
all caught, with no survivor.

### Not built, in the weather panel

- **A history or a trend.** The only address that lists past reports answers an emptier version of each, so none is drawn. Reading a station again is how a later report is read.
- **Humidity, visibility and present weather.** The service computes humidity from other fields; visibility and present weather are listed as groups not read. None of the five rows asks for them.
- **A choice of station by place.** The station is chosen from the list; the address never carries a latitude and longitude, so the Service cannot learn where the person is.
- **A model forecast or reanalysis (TWIN-039, Open-Meteo).** It stays deferred: it would be a modelled value and would have to be labelled as computed and kept apart from a station's reading.
- **Outlier, stale and calibration flags in the panel's own table.** The table shows the age of the report and applies no threshold. The flags are in the registry's check ("Station registry and quality flags"), where calibration is stated as not covered.

### Blind spots, in the weather panel

- The probes and the frozen answers are one day's, from one network path. The service's behaviour with another station, another day or a heavy load is its own, and the paging, 404 and CORS behaviour is what was observed, not a published guarantee.
- The decoder reads the groups of the US METAR coding that the frozen reports contain, and the synthetic tests cover the rest named above. A group it does not know is listed as not read, and a report in another dialect (a wind in metres per second, a visibility in metres) has those groups left out, not converted by guess.
- Agreement of the decoder with the service's fields shows two implementations read the same string the same way where both read it. It does not show that the station's instruments are right: TJPS reports a dew point of minus 35 °C beside 31 °C, and the decoder, the service and the page agree about it (the registry's check flags it by a rule, which is still not a finding about the instrument).
- Why the service's parsed fields are often empty for a fresh report is not established here. The empty fields carry the flag Z (no quality control applied) and the older reports in the corpus have flags S and V, which suggests the parsed values arrive after quality control; that is a reading, not a fact.
- The first read when the tab opens asks for 157 stations (about 170 kB) to fill the station choice. A shorter list, or the default station alone, would ask less; it was not chosen so that every station can be read.
- English only: the weather panel's text, like the earthquake panel's, is not in the language catalogue.


## Station registry and quality flags

Inside the weather panel, after the sentence that says how many stations the service lists, is a disclosure called "Station registry (157 listed)" (when the pages the panel reads ran out
before the list did: "the first N listed"). It is **closed**: while it is closed nothing of it is on the page (the 157 rows are not rendered), it asks for nothing, and its count is in its button.
Opening it shows the stations the service lists for Puerto Rico, **as it lists them**, from the one list the weather panel has already read, so the registry asks for no more than the panel did.

| Column | What it shows |
|---|---|
| Station | The service's name and identifier |
| Provider | The service's own label for the station (`HADS`, `APRSWXNET`, `OTHER-MTR`, ...), or "no provider given". It is the label of the data network the service names, **not read as the operator** |
| Position, Elevation, Time zone | As the list gives them. An elevation is "as the list gives it" (the service gives another elevation in a station's report) and 0 is a value; a value the list does not give is said to be not given |
| Instrument | "not covered by any source read" for every station. No source this page reads says what a station measures with |
| Availability | "not read" until the station is checked; then "reading...", "report found", "no report" (the service's own Not Found), "read failed" or "refused". Whether a station is reporting is not in the list |
| Quality | The button of the check |

Two filters narrow the table, in the browser, and send nothing: **Find a station** (the identifier or the name, as plain text and not as a pattern, in any case) and **Provider** (the service's exact label, each with how many stations hold it, and "No provider
given" for those that have none). The count says "Showing X of N stations", and, when the list is the first of what the service has, "of the first N stations the service listed (it has more than this page limit reads)", and
each provider count then says "of those retrieved". These two sentences are the second lesson of the automated review of the earthquake panel (a figure drawn from a partial list says so) put to this panel before it was built.

### A check

Pressing **Check** on a station makes **one request**: the latest report of that station at `/stations/{id}/observations/latest`, through the same reader as the panel above (so the same refusal of a bad identifier, the same recognised
404 and the same failure states). The identifier is the list's own (the person types no address and no identifier; the first lesson of that review, that a value the request validates is the value it sends, holds because there is nothing to
validate). Nothing is polled and nothing is stored. A newer check of the same station cancels the older read and drops its late answer; **Clear the checks** and the registry going away (another tab is chosen, or the page is left) cancel every read still out, while closing and opening the registry again keeps the checks and cancels nothing; the button is never disabled while a read is
out, so a stalled request cannot leave a station with no way to ask again. A check is its own read: the report the weather panel shows and a check made later can differ if the service published in between.

The result is six **flags**, each with its state, what it found and a "How this is decided" text. A flag is a **screening rule of this page, not a finding about an instrument**, and one that is not raised is **not a verification**: the page says both under every check.

| Flag | What it says | States |
|---|---|---|
| The service's quality codes | The code the service itself gave to each value (Z, C, S, V, X, Q, G, B, T, as the Meteorological Assimilation Data Ingest System defines them), as given, with the quantities each covers. A value decoded from the raw report has no code of its own and is not counted | `given by the service`; `not checked` when the service gave no value with a code |
| Not reported | The quantities that neither the service's fields nor the raw report give (including the cloud layers). A listing, not a judgement: the page does not know what a station is meant to report (a gust is reported only when there is one) | `listed`, `none` |
| Age of the report | More than **3 hours** older than the moment it was read. The limit is this page's own: no source read gives a station's reporting schedule | `flagged`, `not flagged`; `not checked` when the age is unknown or the report is dated after the time of the read |
| Dew point above the temperature | The dew point more than **1 °C** above the temperature (in air a dew point is at most the temperature; two whole-degree values can differ by 1 °C by rounding alone) | `flagged`, `not flagged`, `not checked` |
| Dew point far below the temperature | The temperature minus the dew point more than **25 °C** | `flagged`, `not flagged`, `not checked` |
| Calibration | Whether a station's instruments are calibrated | `not covered by any source read`, always |

The two dew-point rules use the temperature and the dew point as the page shows them (the service's field, or decoded from the raw report and said to be), with the values they used and the difference
in the flag. They are `not checked` when either value is missing, or when the service and the raw report disagree about one of them, and the reason is given: **a flag that cannot be checked is never read as clear.**
Nothing is corrected, dropped or scored. A **not flagged** is "this rule did not raise it", which is all it ever says.

### What the rules do over the real reports

Over the 164 frozen reports (the 150 reports of the five airports and the latest report of each of 14 stations), with the page's clock at the moment the answers were read:

- **Dew point far below the temperature:** 25 flagged, 121 not flagged, 18 not checked (14 report neither value, 4 report no dew point). **All 25 flagged are Ponce (TJPS)**: a dew point of minus 31 to minus 36 °C beside 25 to 32 °C. Of TJPS's 31 reports, 25 carry both values and all 25 are flagged; 6 carry neither
  and are not checked. Every other pair (the 121 of the 146 reports that carry both values) is within 9.7 °C (a relative humidity above 50 % by the Magnus formula), and the flagged ones are more than 55 °C apart (under 2 %), so any limit
  between 10 and 55 °C flags the same reports: the 25 °C is a convention placed in a wide gap, not a threshold measured for the instrument.
- **Dew point above the temperature:** no real report is flagged. The rule is exercised by built series only.
- **Age of the report:** 135 reports are more than 3 hours older than the moment of the read and 29 are not. The corpus spans about 30 hours and was read at one moment, so this says nothing about how often any station reports.
- **The service's quality codes:** given for 64 reports; for the other 100 the service gave no value with a code.

The earlier statement in this document that TJPS reported a dew point of minus 31 to minus 36 °C beside 25 to 31 °C in 24 reports did not hold when the reports were counted again: it is 25 reports (24 of the corpus and the station's latest) and the temperatures run to 32 °C. It is corrected above, counted over all 164 reports against the raw report's own text.

### How the registry and the flags are held to references

- **The raw frozen answers, counted again by another method.** The number of reports that carry both a temperature and a dew point (146) is counted from the raw METAR text with its own pattern, independent of the page's decoder, and equals the flag's. The provider counts of the filter are the counts of the raw list
  (58, 53, 21, 10, 5, 4, 3, 1 and 2, the later of the two reads of the list), the airport filter finds the three names that contain the word, and the table's positions are the list's coordinates.
- **A closed form** for the humidity at the gap (Magnus), which is how the gap in the corpus was characterised.
- **Built series for every state and edge**, named SYNTHETIC: each limit exactly (not flagged) and just past it (flagged), a report dated after the read, a moment of the read that is not a number, a temperature or a dew point missing, the service and the raw report disagreeing about a value, a value taken from the raw report (it has no code of its own), the cloud layers listed with the other quantities, every quantity listed when there is nothing at all, and a result that is not a well-formed read (no assessment, a state this page does not know, or none at all), which is `UNAVAILABLE` with every flag `not checked`.
- **The browser.** The E2E test opens the registry, filters by the list's own names and providers without a request, presses Check on Ponce (31 over M31 in its METAR text: 62.0 °C apart, flagged, said to be decoded from the raw report), on San Juan (not flagged, not called verified), on a station the service has no report for
  (its own Not Found: no flag has a value) and with the service unreachable (read failed), and asserts every request made was a plain GET of one of the service's own addresses. Its screenshots were read on a desktop and a tablet viewport.

Mutation checks: the quality module's 34 mutants (each limit, each boundary, each state, the order of the flags, the freezing of the result, the malformed-read handling) are all caught. For the registry's logic, words and panel, 108 mutants were run: 99 were caught the first time and nine survived. Seven survivors became tests
(a provider matched by a part of another provider's label, an empty time zone, an availability the page does not know, a flag it has no words for, the order of the checks, a check of a station the list no longer holds, and the sentence that nothing is sent when filtering). One was removed as dead code: a cancelled read that fails was dropped by two guards that said the same thing (the check's run number and
the request's abort flag), and the run number is raised before every abort, so the second guard could never be the only one to act. One is equivalent: the state stored with a failed read, which the quality module ignores because a result with no assessment is `UNAVAILABLE` whatever its state. The mutants of the seven tests, of the cancellation code and of the read's call were run again on the final code: 17 of 17 caught.

### Not built, in the registry

- **USGS stream gauges, and the provisional-data flag.** They arrive with the hydrological part of this phase (P7-F); the registry lists the National Weather Service's stations only. This was the person's choice when the scope of this part was put to them.
- **An instrument, an operator or a calibration.** No source read gives them. The instrument column and the calibration flag say so, and the provider label is not read as an operator. **FDX-042 and FDX-044 are therefore recorded `PARTIAL_RUN_3`, not `IMPLEMENTED_RUN_3`**: what is delivered is the identity, the position, the availability on request and the quality distinctions the sources support, and what is not is named in each row.
- **A baseline or a deviation** (FDX-043), **a synchronisation of sources** (FDX-045) **and a context bundle** (FDX-041), which are later parts of this phase.
- **A map of the stations, a history of a station's availability, a station's reporting schedule, an export of the checks, and Spanish text.**

### Blind spots, in the registry

- The flags are screening rules. A station can pass every one and be wrong, and a flagged report can be a fault of the sensor, of the report or of its transmission: the page cannot tell, and says so.
- The three limits are this page's conventions. The 25 °C sits in a gap measured over one day's reports of one island's stations, and is not a validated threshold; the 3 hours is not a station's schedule (a station that reports every six hours is flagged by it, one that reports every ten minutes and then stops is not for three hours).
- A check is one report at one moment. It says nothing about how a station behaves over time.
- The frozen answers are one day's, served to the browser by the tests; the live service was reached from this sandbox only for the probes that preceded the build.
- All the stations of the list are rendered at once when the registry is opened (157 rows). A list at the page limit of four pages would render about as many as 2,000; that was not measured.
- Whether the service's parsed fields are empty for a fresh report because quality control has not yet run is a reading, not an established fact (see the weather blind spots).
- English only, like the rest of the panels.

## Not built

- **Radiation, and a radiation map, category or filter** (TWIN-079, TWIN-147, TWIN-188). The one EPA RadNet monitor in Puerto Rico publishes a CSV
  that is not readable cross-origin, and no Federation repository ingests radiation. They stay deferred.
- **A comparison with a baseline, or a deviation score.** A count is not compared with anything here (the panel's fourth note says so), and neither is a reading. That is a later part of this phase (FDX-043).
- **Aggregating the Federation's own earthquake rows.** The AguaYLuz producer keeps earthquakes of magnitude 2.5 or more inside a bounding box as
  free text in service-event rows, and its federation export has no observations stream; the Hub reads the catalogue itself.
- **Spanish text.** The tab's label and loading line are in both languages (`en` and `es-PR`). The panel's text is English only, as the Sky workspace's is.
- **Alerts, thresholds, or any assessment of hazard.** Nothing here says an earthquake is large or small for a place.

## Blind spots

- The catalogue is not equally complete at every magnitude or place. A low count is not evidence of low activity, and the page says so.
- Magnitudes are revised and an event marked automatic has not been reviewed. A read is a moment; two reads can differ.
- The reader was run against the service as it answered on 2026-12-15. The service's behaviour with a radius or a window outside what was tried is its own.
- The page was exercised in a real browser against a served copy of the frozen answers; the live service was reached from a sandbox only for the probes that preceded the build, not by the test suite.
- The frozen answer holds 40 events, so it does not exercise the truncation limit; that case is tested with generated lists.
- The count is of events with `eventtype=earthquake`. Other catalogue types (quarry blasts, explosions) are not counted, by design.
- In a `TRUNCATED` read the latest event is still the latest (the list is newest first), but in an `INCONSISTENT` read the latest event is also read from a list that may
  not be the whole answer, and its card does not say so (the note beside the headline does). The strongest card says it, since a missing older event can change it.

## Bundle

Measured with `vite build` of `main` at `14df2ad3` and of the same tree with this change (`0c67c06c`, before the commits that only edit documents and the contract pin): the tab is
its own lazy chunk, `EnvironmentWorkspace` (18,196 B), fetched when the tab is opened. The `AguaYLuz` chunk grows by 647 B (19,963 B to 20,610 B: the tab and its loading
line) and the main chunk by 254 B (695,888 B to 696,142 B: the two catalogue entries for the tab's label and loading line, in both languages, about 270 B of source). The
other 137 chunks are byte-for-byte the same size.

Adding the weather panel (P7-B, measured with `vite build` of `main` at `db2c1d50` and of the same tree with this change, `ca72f9de`, before the commits that only edit documents and the contract pin) changes one chunk:
`EnvironmentWorkspace` grows from 19,274 B to 41,821 B (+22,547 B: the decoder, the reader, the words and the panel). The 19,274 B is larger than the 18,196 B measured for the earthquake panel
alone because the corrections that followed that panel's review, which came after that measurement, added 1,078 B. The main chunk, the `AguaYLuz` chunk and every Sky chunk are the same size as before, and no
chunk is added: the other 139 chunks are byte-for-byte equal, and the 350 kB fixture of real answers is read by the tests and is not in the bundle.

Adding the station registry and the quality flags (P7-C, measured with `vite build` of `main` at `ad2a3c10` and of the same tree with this change, `bf472f3e`, before the commits that only edit documents and the contract pin) changes one chunk, again:
`EnvironmentWorkspace` grows from 41,999 B to 56,233 B (+14,234 B: the quality module, the registry's filters and words, and the panel). The other 158 chunks have the same size as on `main`, the main chunk and the `AguaYLuz` chunk among them, and
no chunk is added. The 41,999 B is what `main` measures now; it is 178 B more than the 41,821 B recorded above for the weather panel, which came with changes merged to that panel after it was measured, not with this change.

The first build of the tab did not look like that: the panel took its field, input, select and button from the Sky workspace, whose `format` module imports the
astronomy engine, and the build put a 63,106 B shared chunk (and a 4,584 B one beside it) behind the Environment tab. The panel now has its own form pieces
(`fields.jsx`), and `server/frontend/src/environment/boundary.test.js` reads the Environment sources and fails on an import of the Sky workspace, the astronomy engine,
the satellite model, the map engines or the Digital Twin, or of a package the workspace does not already use. Extracting form pieces that both workspaces share into a
neutral module is a lead, not done here: it would move Sky chunks that other changes are editing.

## Tests

| Kind | Files |
|---|---|
| Unit | `server/frontend/src/environment/seismic.test.js`, `server/frontend/src/environment/seismicView.test.js`, `server/frontend/src/components/environment/SeismicPanel.test.jsx`, `server/frontend/src/environment/metar.test.js`, `server/frontend/src/environment/weather.test.js`, `server/frontend/src/environment/weatherView.test.js`, `server/frontend/src/components/environment/WeatherPanel.test.jsx`, `server/frontend/src/environment/quality.test.js`, `server/frontend/src/environment/stations.test.js`, `server/frontend/src/environment/registryView.test.js`, `server/frontend/src/components/environment/StationRegistry.test.jsx`, `server/frontend/src/environment/boundary.test.js` (what the workspace may import), `server/frontend/src/pages/AguaYLuz.test.jsx` (the tab and the two hosts it may ask), `server/frontend/src/i18n/messages.test.js` |
| Frozen references | `server/frontend/src/environment/fixtures/usgsEarthquakes.json`, `server/frontend/src/environment/fixtures/nwsObservations.json` |
| E2E | `server/frontend/tests/visual/gui-parity.spec.js` ("aguayluz environment") |

The panel tests include an accessibility scan (axe), React StrictMode, a read that stalls and is read again, a read that finishes after a newer one was asked for,
and a read that finishes after the panel went away. The E2E serves the frozen answers with the cross-origin header the service sends, fixes the page's clock, and
asserts that nothing is requested before the tab is opened, that opening it asks three questions, a radius of 0 is refused without a request, and an aborted request shows no count. It reads the
screenshots on a desktop and a tablet viewport and checks the page does not scroll sideways.
