# Environment workspace v1 (candidate)

TheHub's Environment workspace is the `environment` tab of the AguaYLuz page, opened at `/aguayluz?tab=environment`. It is
the Hub's home, under ADR 0001, for environmental context that the reference application shows on its live-operations
and data screens. This first delivery (Phase 7, P7-A) holds one panel: the earthquakes the U.S. Geological Survey's
catalogue lists around a place, in a window, at or above a magnitude.

Under ADR 0006 the Hub, not a producer repository, owns external acquisition. The U.S. Geological Survey's FDSN event service
is keyless and answers cross-origin reads, so the page reads it directly from the browser, once when the tab opens and again
only when the person presses the button. Nothing is polled, stored, or sent to a producer, so the capability
`aguayluz-environment` is classified `client_only` in `.federation/gui-capabilities.json`.

The panel reports what a catalogue lists. It is not a hazard assessment, a forecast, or a statement about any cause: a count
is of catalogued events inside a circle, a window and a floor, and says nothing else.

## What is computed, and where

| Piece | Where | What it is |
|---|---|---|
| Reader | `server/frontend/src/environment/seismic.js` | `loadEarthquakes` (contract `environment-seismic-v1`), `parseSeismicRequest`, `windowOf`, `eventsUrl`, `parseEvents`, `summarise` |
| Words and drawing | `server/frontend/src/environment/seismicView.js` | The headline, the state note, spans of time, and the bar geometry, as pure functions |
| Panel | `server/frontend/src/components/environment/SeismicPanel.jsx`, `EnvironmentWorkspace.jsx` | The form, the result and the table; mounted lazily by `server/frontend/src/pages/AguaYLuz.jsx` as the `environment` tab |
| Form pieces | `server/frontend/src/components/environment/fields.jsx` | The labelled field, the input, the select and the button class. They are the Sky workspace's pieces written again on purpose (see "Bundle") |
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

## Not built

- **Radiation, and a radiation map, category or filter** (TWIN-079, TWIN-147, TWIN-188). The one EPA RadNet monitor in Puerto Rico publishes a CSV
  that is not readable cross-origin, and no Federation repository ingests radiation. They stay deferred.
- **A comparison with a baseline, or a deviation score.** A count is not compared with anything here (the panel's fourth note says so). That is a later part of this phase.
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

The first build of the tab did not look like that: the panel took its field, input, select and button from the Sky workspace, whose `format` module imports the
astronomy engine, and the build put a 63,106 B shared chunk (and a 4,584 B one beside it) behind the Environment tab. The panel now has its own form pieces
(`fields.jsx`), and `server/frontend/src/environment/boundary.test.js` reads the Environment sources and fails on an import of the Sky workspace, the astronomy engine,
the satellite model, the map engines or the Digital Twin, or of a package the workspace does not already use. Extracting form pieces that both workspaces share into a
neutral module is a lead, not done here: it would move Sky chunks that other changes are editing.

## Tests

| Kind | Files |
|---|---|
| Unit | `server/frontend/src/environment/seismic.test.js`, `server/frontend/src/environment/seismicView.test.js`, `server/frontend/src/components/environment/SeismicPanel.test.jsx`, `server/frontend/src/environment/boundary.test.js` (what the workspace may import), `server/frontend/src/pages/AguaYLuz.test.jsx` (the tab), `server/frontend/src/i18n/messages.test.js` |
| Frozen reference | `server/frontend/src/environment/fixtures/usgsEarthquakes.json` |
| E2E | `server/frontend/tests/visual/gui-parity.spec.js` ("aguayluz environment") |

The panel tests include an accessibility scan (axe), React StrictMode, a read that stalls and is read again, a read that finishes after a newer one was asked for,
and a read that finishes after the panel went away. The E2E serves the frozen answers with the cross-origin header the service sends, fixes the page's clock, and
asserts that nothing is requested before the tab is opened, that opening it asks three questions, a radius of 0 is refused without a request, and an aborted request shows no count. It reads the
screenshots on a desktop and a tablet viewport and checks the page does not scroll sideways.
