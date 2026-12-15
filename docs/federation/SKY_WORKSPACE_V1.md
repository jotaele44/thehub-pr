# Sky workspace v1 (candidate)

TheHub's Sky workspace is the `sky` view of the Skywatcher page, opened at `/skywatcher?view=sky`. It shows
what is above an observer at a chosen UTC instant (the Sun, the Moon and the five naked-eye planets, when they
rise and set, how dark it is, the Moon's phase), the International Space Station, Hubble and the Chinese space
station (where they are, and their passes in the next 24 hours), the latest space weather (Kp, solar-wind
speed, IMF Bz) and a "Rule out the ordinary" check: a reported sight line compared with all of that, with aircraft
tracks the person supplies and with the terrain.

Under ADR 0001 TheHub is the only product GUI, and under ADR 0006 the Hub, not Skywatcher, owns external
acquisition. So the sky is computed here, in the browser, and nothing is stored or sent to a producer. The page is
context for ruling out ordinary explanations. It is not an observation, a case or a finding: the principle is to
rule out the ordinary before promoting an unexplained result, and the absence of an identified ordinary
explanation is not evidence of an extraordinary one.

This document covers Phase 6, P6-A (the sky and space weather), P6-B (satellites), P6-C (the exclusion check,
horizon, the line-of-sight engine, field of view, the clock-alignment engine and the receipt) and P6-D (a standalone
line-of-sight tool, other sources on one timeline, and a time scrubber).

## What is computed, and where

| Piece | Where | What it is |
|---|---|---|
| Astronomical state | `server/frontend/src/sky/astronomy.js` | `skyState` (contract `sky-state-v1`): Sun, Moon and Mercury, Venus, Mars, Jupiter and Saturn for an instant and an observer, built on astronomy-engine 2.1.19 (MIT, no dependencies, exactly pinned, loaded only when the Sky tab opens) |
| Space weather | `server/frontend/src/sky/spaceWeather.js` | `loadSpaceWeather`: Kp, solar-wind speed and IMF Bz read directly from NOAA SWPC |
| Satellite model | `server/frontend/src/sky/satellites.js` | `parseGp`, `elementAge`, `stateAt`, `lookAt`, `findPasses`, `skyTrack` (contract `sky-satellites-v1`): SGP4 from CelesTrak GP elements, built on satellite.js 7.1.0 (MIT, no dependencies, exactly pinned, in the same lazy chunk as the sky engine) |
| Element loader | `server/frontend/src/sky/satelliteElements.js` | `loadSatelliteElements`: one GET per object to CelesTrak, per-object `LOADED` or `FAILED` |
| Satellite view | `server/frontend/src/sky/satelliteView.js` | `satelliteSnapshot`, `chartSatellites`, `upcomingPasses`, `passTrack`: what the panel and the chart show, as pure functions |
| Chart geometry | `server/frontend/src/sky/skyChart.js` | The all-sky chart's projection, satellites and pass tracks on it, and the Kp sparkline, as pure functions |
| View | `server/frontend/src/components/sky/SkyWorkspace.jsx`, `SatellitesPanel.jsx`, `format.js` | Controls, readout, chart, satellites, space weather; mounted by `server/frontend/src/pages/Skywatcher.jsx` |
| Exclusion engines | `server/frontend/src/sky/exclusion/` | The "Rule out the ordinary" check (P6-C), below: `observation.js`, `geometry.js`, `frustum.js`, `refraction.js`, `stars.js` with `starCatalog.json`, `celestialExclusion.js`, `satelliteExclusion.js`, `aircraftTracks.js`, `aircraftExclusion.js`, `terrain.js`, `horizon.js`, `lineOfSight.js`, `clockAlignment.js`, `reconstruction.js` |
| Exclusion view | `server/frontend/src/sky/exclusion/exclusionForm.js`, `exclusionView.js`, `runExclusion.js`; `server/frontend/src/components/sky/ExclusionPanel.jsx` | The form as data, the chart's geometry, the run end to end, and the panel; the panel is its own lazy chunk |
| Line of sight tool (P6-D) | `server/frontend/src/sky/exclusion/lineOfSightForm.js`, `lineOfSightView.js`, `runLineOfSight.js`, `terrain.js` (`terrainForLine`); `server/frontend/src/components/sky/LineOfSightPanel.jsx` | The two places as data, the engine's profile as chart geometry, one run end to end (terrain, engine, the `sky-line-of-sight-record-v1` record) and the panel |
| Other sources (P6-D) | `server/frontend/src/sky/exclusion/alignmentForm.js`, `alignmentView.js`; `server/frontend/src/components/sky/OtherSources.jsx`, `AlignmentResult.jsx` | The typed sources as data (checked before any network read), the timeline as chart geometry, and the form and the result inside the Rule-out panel |
| The sky at another instant (P6-D) | `server/frontend/src/sky/exclusion/scrub.js`; `server/frontend/src/components/sky/ScrubPanel.jsx` | The instants a person can move between, `reconstructAt`, a small cache and the words for an instant; and the slider, the step buttons, the way back and Play that use them inside the Rule-out result |
| The 3D view (TWIN-120) | `server/frontend/src/sky/exclusion/domeScene.js`, `domeView.js`, `domeRenderer.js`; `server/frontend/src/components/sky/SkyDome.jsx` | The check's sky as positions in space and the camera model with its controls (both pure), the Cesium drawing (the only one of these that imports Cesium) and the optional view in the Rule-out result; loaded only when the person opens it |
| Shared form pieces | `server/frontend/src/components/sky/fields.jsx` | The labelled field, input, text area and select the Sky panels share |

The workspace has no backend endpoint and writes nothing, so its capability `sky-workspace` is classified
`client_only` in `.federation/gui-capabilities.json`.

## Observer and time

- **Observer.** Latitude, longitude, elevation (metres) and a fixed UTC offset (hours). With no coordinates in
  the link the observer is the labelled default, San Juan (18.4663, −66.1057), UTC−4 (Atlantic Standard Time, no
  daylight-saving time). A link that gives one coordinate without the other is refused, so a typed latitude is
  never mixed with the default longitude. **The page never asks the browser for a location.**
- **Time.** A UTC instant. The link carries it as `t` (`?view=sky&lat&lon&elev&tz&t`). A time with no `Z` or
  offset is refused, because it would be read in the viewer's own zone. "Follow the clock" is opt-in, moves the
  time to now every 30 seconds, and puts no `t` in the link; turning it off keeps the moment it stopped on.
- **Refusals.** An observer or time the engine cannot compute for is shown as an error, with no readout and no
  fallback to the default: latitude outside ±90°, longitude outside ±180°, elevation outside −500 to 10000 m, a
  UTC offset outside −12 to +14 hours, a non-number, an invalid instant.
- **The day.** Rise, transit, set and twilight times are for the local calendar day at the stated fixed offset.
  No daylight-saving rule is applied and the offset is never guessed from the longitude.

## Conventions

Every state carries its conventions (`conventions`), and the page prints them.

- **Position.** Apparent topocentric, aberration included; azimuth from north through east.
- **Altitude and refraction.** Standard atmospheric refraction is applied to a body above the horizon or within
  1° below it. Deeper below the horizon there is no apparent position to lift, so the geometric altitude is shown.
  `altitudeAirless` is always the geometric altitude. This is deliberate and measured: JPL Horizons' "refracted"
  altitude extends its value at −1° to every depth, a constant +0.6466°, so a refracted altitude for a body 35°
  below the horizon is an artifact of that model, not a position. The engine's `jplhor` refraction reproduces
  Horizons exactly and is used only to check against it.
- **Rise and set.** The upper limb at the horizon with standard refraction and the body's semidiameter (the Sun's
  centre at −0.833°). A day can have only a rise, only a set, or neither; the readout says which, and for a day
  with neither whether the body stays above or below the horizon (decided from its apparent altitude at the start
  of the window).
- **Daylight class.** From the geometric Sun centre: daylight above −0.833°, civil twilight to −6°, nautical to
  −12°, astronomical to −18°, night below.
- **Moon phase.** The elongation from the Sun and the illuminated fraction as seen from the Earth's centre. The
  four principal phases are named only within 1° of the exact phase; the next quarter is named with its UTC time.
- **Planets.** The five classical naked-eye planets. Uranus and Neptune are not shown.

## How it is held to independent references

The tests do not check the engine against itself. They check it against values frozen from two independent
services, retrieved 2026-10-18 and stored in `server/frontend/src/sky/referenceEphemerides.json` with their
parameters, conventions and the tolerances below. The tolerances were set from the differences measured when the
references were frozen, with margin.

**JPL Horizons** (84 cases: 7 bodies × 3 sites × 4 instants; San Juan, Cerro de Punta at 1322.7 m, and Santiago):

| Quantity | Largest difference | Tolerance |
|---|---|---|
| Apparent position, all bodies | 0.35 arcmin (Venus; mean 0.09) | 0.5 arcmin |
| Apparent magnitude (Moon and planets) | 0.13 (Mercury) | 0.2 |
| Moon illuminated fraction | 0.60 percentage points (geocentric here, topocentric in Horizons) | 1.0 |

By body, the largest position differences were Sun 0.035, Moon 0.043, Mercury 0.080, Venus 0.348, Mars 0.037,
Jupiter 0.071 and Saturn 0.198 arcmin.

**US Naval Observatory** (3 sites × 3 days):

| Quantity | Largest difference | Tolerance |
|---|---|---|
| Sun and Moon rise, upper transit and set; civil twilight begin and end (72 events) | 0.50 minute (USNO rounds to whole minutes) | 1 minute |
| Moon illuminated fraction against USNO's whole percent | 0.43 points | 1.0 |
| Moon quarter times | 1.32 minutes (First Quarter), 0.75 (Full Moon) | 2 minutes |
| Phase name against USNO's `curphase` | equal on all 9 site-days | exact |

The quarter-time difference is larger than USNO's rounding. It is a real difference between lunar theories worth
about 0.01° of lunar motion, so it has its own tolerance instead of loosening the event one.

**Days with no rise or set.** Tromsø (69.65°N), checked against Horizons' hourly Sun altitude: on 2026-06-21 the
Sun's altitude ranges from +3.1° to +43.7° (above the horizon all day), and on 2026-12-21 from −43.8° to −3.1°
(below the horizon all day, in civil twilight at noon).

**Live invariants.** `server/frontend/src/gis/liveProviders.test.js` repeats a subset against the real services
when `GIS_LIVE_PROVIDER_TESTS=1`. On 2026-10-18 the engine was within 0.034, 0.023 and 0.348 arcmin of Horizons for
the Sun, Moon and Venus and within 0.40 minute of USNO's rise, transit and set for San Juan. These public services
have no uptime guarantee, so a provider that cannot be reached is logged as unavailable; one that answers with data
the code cannot read, or outside the tolerance, fails.

## Space weather

All three products answer cross-origin reads, so the browser reads them directly (T1, 2026-10-15 and 2026-10-18).

| Product | URL (under `https://services.swpc.noaa.gov/products/`) | Shape |
|---|---|---|
| Planetary K-index | `noaa-planetary-k-index.json` | 3-hourly rows `{time_tag, Kp, a_running, station_count}`, 63 rows over 7.75 days when measured; the time tags carry no `Z` and are UTC |
| Solar-wind speed | `summary/solar-wind-speed.json` | one row `{proton_speed, time_tag}`, whole km/s, rounded by the provider |
| IMF | `summary/solar-wind-mag-field.json` | one row `{bt, bz_gsm, time_tag}`, whole nT, rounded by the provider |

What was **not** used, and why: the older `/products/solar-wind/*` files return 404 (retired); the 1-minute
`/json/rtsw/rtsw_wind_1m.json` (2.4 MB) and `rtsw_mag_1m.json` (1.4 MB) series mix three sources (ACE, IMAP,
SOLAR1) with an `active` flag and arrive **newest-first**, so reading the first or last row would pick a stale or
inactive source.

- **State.** Each product is `LIVE`, `STALE` (with its age) or `FAILED` (with the reason). A Kp row is stamped
  with the start of its 3-hour interval, and the next interval's value appears some time after that interval
  begins: on 2026-10-18 the 21:00 row was still missing at 21:20, although the file had been rewritten a minute
  earlier. So Kp is `LIVE` while its latest interval is the one in progress or the one just ended (up to 6 hours
  from that interval's start), and once the interval has ended the card says the next one has not been published
  yet. It is `STALE` after that. The one-minute summaries are `LIVE` within 15 minutes. These are policy
  constants, not physics. A reading timestamped more than 5 minutes in the future is `STALE` with a note.
- **Never zero.** A product that cannot be read (network, HTTP error, timeout after 10 seconds, bad JSON, no
  usable row, a value that is not a number) is `FAILED` with no value. Malformed Kp rows are dropped and counted.
  The three products fail independently.
- **Storm scale.** Kp 5 and above is shown with the NOAA geomagnetic storm scale, G1 at Kp 5 up to G5 at Kp 9, by
  whole Kp (5− is 4.67, below G1; 9− is still G4), in words and not only colour. Bz is labelled northward or
  southward; southward is the geoeffective direction.
- **Not tied to the time.** Space weather is the latest NOAA reading. It does not change with the time above and
  is not computed for other times. It refreshes every 5 minutes and on a button.
- **Sparkline.** Kp over the span the data holds (7.75 days when measured; the reference showed about 3.5), with
  time on the x axis so a gap is a gap, and the Kp 5 line marked.

## Satellites (P6-B)

Three objects are checked, and the page says so: the International Space Station (NORAD 25544), the Hubble Space
Telescope (20580) and the Chinese space station, represented by the Tianhe core module (48274, 2021-035A; docked
modules are separate catalogue objects). It is not "all satellites". Space-Track is not used: it needs credentials.

- **Elements.** CelesTrak's GP element sets, in JSON, from
  `https://celestrak.org/NORAD/elements/gp.php?CATNR=<id>&FORMAT=json` (CORS-open, no key). The loader sends one
  GET per object with an `Accept` header and nothing else, no retry and a 10 second limit, and accepts only an
  answer that holds exactly one record carrying the requested NORAD number. CelesTrak resets connections after a
  few requests a minute, so the elements are read once, kept for two hours, never polled, and a reload inside a
  minute of the last read is refused in words. Each object is `LOADED` or `FAILED`, independently: one that failed
  is listed with the reason and is never placed, defaulted or assumed.
- **Validation of an element set.** Required numbers, value ranges (eccentricity below 1, mean motion above 0 up to
  20 rev/day, angles in degrees), SGP4 theory only, the epoch read as UTC (CelesTrak's epoch carries no zone), and a
  state at the epoch. A set that fails is refused with the field named. The NORAD number, international designator,
  name and epoch are kept and shown, and the record as CelesTrak sent it is kept beside the parsed element set.
- **Age policy** (a labelled policy, not physics: SGP4 error grows by kilometres a day for a low orbit). Within 3
  days of the element epoch, either side, confidence is normal; to 7 days, lower; to 14 days, low; beyond 14 days
  nothing is predicted and the page says why. The elements are current ones, so **a past event cannot be
  reproduced**: that needs element sets from its own time.
- **Where it is.** SGP4 gives a state in the TEME frame; azimuth (from north through east), geometric elevation (no
  refraction) and range come from the observer's geodetic position, with Earth rotation from GMST (UT1−UTC
  ignored).
- **Sunlit or in shadow.** The Sun's vector comes from astronomy-engine in J2000, rotated to the equator of date
  (about 0.375° of precession by 2026) so it can be compared with TEME; the two frames differ by the equation of the
  equinoxes, about 0.005°, which is stated as an approximation. A satellite is sunlit unless it is behind the Earth
  and inside a cylinder of the Earth's equatorial radius (6378.137 km) along the Sun direction: umbra only, no
  penumbra, no atmosphere.
- **Passes.** The passes above 10° in the 24 hours from the chosen instant (a pass already under way, or still going
  at the end, is followed to its ends), each with rise, culmination and set found to about 0.1 s, maximum
  elevation, the three azimuths, duration and the confidence of its element age. The search samples the elevation every 20
  seconds, so a pass that clears the minimum for less than one step could fall between two samples; the sampled peaks that sit
  just below the minimum are refined, so a pass is found even when it clears the minimum by a few thousandths of a degree
  (found by the automated review of #407 and reproduced: before the fix, a minimum 0.02° below a pass's peak lost the pass). The track of a pass can be drawn
  on the chart, from 30 seconds before it rises above 10° to 30 seconds after it falls below.
- **Visible-pass candidate.** A pass is labelled "Visible-pass candidate (geometry only; brightness not
  estimated)" when, at some moment of it, the satellite is above 10°, sunlit, and the observer's geometric Sun
  centre is at or below −6°. Otherwise the panel says which condition failed ("in the Earth's shadow for the whole
  pass", "the sky is too bright"). **It does not estimate brightness, weather or obstructions, and is not a
  prediction that anything will be seen.**

### How the satellite model is held to references

Two independent references, and what they prove:

**The Vallado verification set.** `SGP4-VER.TLE` and `tcppver.out` from Vallado, Crawford, Hujsak and Kelso,
"Revisiting Spacetrack Report #3" (AIAA 2006-6753), unmodified, in `server/frontend/src/sky/fixtures/vallado/`
with their sha256. They were taken from the `sgp4` Python package 2.27 (Brandon Rhodes, MIT), which ships them as
test data, not from CelesTrak (unreachable when captured), so byte-for-byte agreement with CelesTrak's copy is not
established here. 33 cases, 710 compared states: the largest difference from Vallado's C++ output is 1.2e-7 km
(0.12 mm) in position and 8.5e-10 km/s in velocity; the tests hold it to 1e-6 km and 1e-8 km/s. One case
(satellite 33334, a deliberately degenerate orbit) is refused by SGP4 with error code 3, and the test asserts that
the wrapper fails closed with that code instead of showing a state.

**An independent implementation.** `server/frontend/src/sky/fixtures/satelliteReference.json` holds values computed
from the frozen element sets of all three objects by Rhodes' `sgp4` 2.27 and Skyfield 1.55 with JPL DE421 (sha256
recorded; Skyfield's built-in timescale, no IERS download), for San Juan and Sydney over a two-day window that starts a
day after each element epoch, with the sha256 of the elements fixture it was computed from (the test checks it). The
tolerances were set from the differences measured when it was frozen, with margin:

| Quantity | Largest difference measured | Tolerance |
|---|---|---|
| SGP4 position and velocity (18 states) | 0.2 m (2.1e-4 km); 2.3e-7 km/s | 5 m; 1e-5 km/s |
| Look angles (174 instants) | azimuth 0.026°, elevation 0.003°, range 0.039 km | 0.1°, 0.02°, 0.2 km |
| Sunlit or in shadow at each look | 0 mismatches of 174 | exact |
| Pass rise, culmination, set (58 passes) | 0.22 s | 1 s |
| Pass maximum elevation, azimuths at rise and set | 0.003°, 0.05° | 0.02°, 0.1° |
| Azimuth at culmination | 0.48° (a near-zenith pass, where azimuth changes fast) | 1° |
| Range at culmination, Sun altitude | 0.031 km, 0.001° | 0.2 km, 0.02° |
| Sunlit seconds in a pass | 5 s (the 5-second sampling step) | 10 s |
| Shadow entry and exit (186 transitions) | 0.13 s | 1 s |

**What this does not prove.** Both references run the same SGP4 model, so they show that this implementation
agrees with two others, **not** that a forecast matches what anyone sees: no keyless source of real sightings exists
(Heavens-Above has no API, N2YO needs a key, Space-Track needs credentials). Historical element sets are
unavailable, so no past pass has been reproduced.

**Real element sets frozen.** All three are real CelesTrak answers, in `fixtures/satellite-elements.json`, and no test
uses a synthetic one except to build a wrong answer. The ISS's is the response as CelesTrak sent it (retrieved
2026-11-03T07:19:14Z, epoch 2026-11-02T18:09:49Z; the sha256 and byte count are of the raw response). Hubble's (epoch
2026-11-03T19:01:49Z) and the Chinese space station's (epoch 2026-11-03T18:08:45Z) were read by `loadSatelliteElements`
itself, in the live test's receipt, on 2026-11-04T01:33:00Z; the raw response bytes were not kept, so their
`record_sha256` is the hash of the record's JSON text as the loader read it (number formatting may differ from
CelesTrak's own text, for example `5.437e-5` against `0.00005437`), and a test checks that hash. Hubble's period on
that day was 93.98 minutes, the Chinese space station's 92.23 and the ISS's 92.95.

**Live invariant.** `server/frontend/src/gis/liveProviders.test.js` asks CelesTrak for all three, one request
each, when `GIS_LIVE_PROVIDER_TESTS=1`, and checks each answer is the object asked for, with the inclination that
object has (the three are told apart by it) and the period of a low Earth orbit (90 to 98 minutes: the first version
of this test asserted 94 to 97 for Hubble from memory and failed on the real 93.98, so no band tighter than the
physics is asserted), and a usable position now. It prints each record with the hash of its text, so a real answer
can be frozen as a fixture. Throttling or an outage is logged as unavailable; an answer that arrives but cannot be
read, or is the wrong object, fails.

**Build note.** satellite.js 7 can load an optional WebAssembly bulk-propagation runtime. This page uses only the
plain JavaScript SGP4, so `vite.config.js` resolves the two specifiers that runtime is loaded through
(`#wasm-single-thread`, `#wasm-multi-thread`) to `server/frontend/src/sky/wasmNotUsed.js`, which throws if ever
called. Without that alias the build emits a 309 KB Emscripten module nothing loads. With it the main bundle is
unchanged (326,344 B) and the lazy Sky chunk grows from 85,180 B to 130,077 B; the E2E asserts no `.wasm` request.

## Rule out the ordinary (P6-C)

The section "Rule out the ordinary" takes a reported sight line and says which ordinary things were in it. It is a
check, not a finding: it lists geometric coincidences, never identifications, and ends in one of three plain
statements.

**What is entered.** A UTC time with an uncertainty (left blank it is recorded as undeclared, and the check is for
that instant only), an observer (latitude, longitude, and a height above the WGS84 ellipsoid, blank recorded as
undeclared, 0 m used), a direction (an azimuth with a declared reference, true or magnetic with the declination, never
assumed, and an elevation), and how close counts: a tolerance in degrees, or a camera field of view (horizontal and
vertical field, roll), optionally moving along a great circle between a start and an end direction. The window checked
is the time plus or minus the uncertainty, up to six hours. Everything entered is held in the page: it is not stored,
not put in the link, not sent anywhere and not made a case. The page never asks the browser for a location, and the
"start from the observer and time above" button copies the time, latitude and longitude only: the workspace's
elevation is a height above sea level and the check takes a height above the ellipsoid (about 43 m lower in Puerto
Rico), so it is not copied.

**What is checked.**

| Check | What it compares | What it states about itself |
|---|---|---|
| Celestial (`celestialExclusion.js`) | The Sun, Moon, five naked-eye planets and 288 stars brighter than V 3.5 (d3-celestial, from Hipparcos, BSD-3-Clause, notice kept; J2000 with no proper motion, parallax or aberration) over the whole window, as an observer sees them (apparent, with standard refraction) | Not every star; not Uranus, Neptune, comets or asteroids; visibility against the sky is not judged (the daylight class is given) |
| Satellites (`satelliteExclusion.js`) | The ISS, Hubble and the Chinese space station from the current element sets, closest approach to 0.1 s, the moments inside the sight line, whether the Sun lit it and whether the sky was dark | Three objects, not all satellites; brightness is not estimated; an object whose elements did not load, or that is more than 14 days from an element epoch (so any past observation), is NOT_CHECKED with the reason |
| Aircraft (`aircraftTracks.js`, `aircraftExclusion.js`) | Tracks the person loads (CSV, a provider playback export as it is, or GeoJSON, read in the browser, never uploaded) against the sight line over the whole window | See below |
| Terrain (`terrain.js`, `horizon.js`) | NOAA CUDEM (Puerto Rico, 1/9 arc-second, PRVD02 heights, bare earth) read from NOAA's public tiles when the option is on: a horizon per azimuth, with the Earth's curvature and a declared refraction coefficient (0.13 by default). The point-to-point line of sight (`lineOfSight.js`) is a separate tool, described below, and is not part of this check | Puerto Rico only; buildings and trees are not in it; a direction with no data is UNKNOWN, not clear |

**Aircraft tracks.** The source, the altitude reference (the WGS84 ellipsoid; mean sea level with a declared geoid
separation; or barometric with a declared uncertainty, because a pressure altitude is not a geometric height) and the
unit must be declared, and a row with no altitude is rejected, not read as ground level. A report is OBSERVED. A
position between two reports no more than the gap length apart (30 s by default) is INTERPOLATED on a straight line.
A longer interval, or one that would need more than 1,000 m/s, is a GAP and is never filled in, and nothing is
extrapolated before the first report or after the last. A track that has no data in the window is NOT_CHECKED
("no data is not the same as no aircraft"). Each track gets a quality in the vocabulary of the Skywatcher flight
session schema (`continuous`, `gapped`, `sparse_evidence`, `single_point`, with `gap_count`) and the Skywatcher
eligibility rule of at least two valid observations; Skywatcher assigns `track_quality` from the source and the point
count, so the gap length and the speed bound are this workspace's own declared policy, recorded in every result. The
quality is coverage and never a judgement of the flight. Optional position and altitude uncertainties are carried
through: an aircraft outside the sight line that could be inside it given the declared uncertainty is listed
separately and is not counted as a candidate; an undeclared uncertainty is not zero. A callsign is a label the file
carries, not an identity, and a track in a sight line is a geometric coincidence, not targeting. Terrain hides an
aircraft only if the terrain is nearer than the aircraft.

**The provider playback layout (`aircraftTracks.js`).** A CSV whose header has `UTC`, `Position` and `Altitude` (the
playback export of a flight-tracking provider: `Timestamp, UTC, Callsign, Position, Altitude, Speed, Direction`, the layout
Skywatcher's FR24 tools read) is read as it is, with no column renamed first. The time is the `UTC` column and must be ISO 8601
with a zone designator; `Position` must read `latitude, longitude` (optionally inside `()` or `[]`); the callsign is a
label; `Speed` and `Direction` are not used; the file is one track. `Timestamp` is only a check: when it is an epoch time in
seconds and is more than one second from `UTC`, the row is rejected, not corrected. The file does not say whether its
altitude is in feet or metres or what it is measured from, so the person declares both, as for any other file, and a
barometric altitude still needs its uncertainty. A file that has the plain columns time, lat, lon and altitude is read as
the plain layout. When this layout was read, or when any row of any CSV or GeoJSON file was not read, the result and the receipt say how: a `tracksFile` section
with the layout, how many rows the file held (positions, for GeoJSON: a Point is one and each coordinate of a LineString is one), and
every row that was not read, up to the first 50, with its number and its reason. A CSV row is named by its place in the FILE, as a
spreadsheet counts it: the first line is row 1 and a blank line is a row, so the row after a blank one is not renumbered (a line break
inside a quoted cell does not start another row). A GeoJSON entry is named by feature and coordinate (2.3 is the third coordinate of the
second feature; 2 alone is the whole feature, and a whole feature set aside, as a LineString whose times do not match its coordinates,
counts once whatever its coordinates). Until then the rows a reader refused were not shown on the page or in the
receipt. A plain file read without a refused row adds nothing, so its receipt is byte-identical to what it was. No provider
rows are in this repository: every file used to hold the layout to a reference is invented and labelled SYNTHETIC. This is
a file the person loads, not a live feed, and Skywatcher's own export is still not consumed (TWIN-117 stays partial).

**The terrain horizon.** For every 0.5 degrees of azimuth the ground is walked outward (20 to 100 m steps, to 40 km by
default in the page) and the highest elevation angle is kept, with a running maximum by distance so that a target with a distance
is hidden only by terrain nearer than it. Heights stay in CUDEM's own datum (PRVD02), so no ellipsoidal conversion is
needed for the horizon; water is the water surface, not the sea floor. A ray that meets a cell with no data is
incomplete, and a body above its terrain angle is then UNKNOWN: only terrain that is there can make a body OBSTRUCTED.
The horizon is drawn on the chart as a shaded band, with a dotted arc outside the rim where the data runs out.

**Other sources on one timeline (`clockAlignment.js`, `alignmentForm.js`; P6-D).** An optional section of the same form puts
the times a person reads off a camera, a witness account or a sensor on one UTC timeline with the reported window, as
`skywatcher-multisensor-replay-v1` does: the union of the timestamps, no interpolation, gaps declared with a reason,
overlapping gaps refused. These are times typed or pasted in, one per line, with a zone and an optional label after a comma
(a line that starts with `#` is ignored); the page reads no video, image or sensor file, and stores and sends nothing. Each
source has a name (unique; "Tracks file" is reserved), what it is (a witness or report, a camera, a sensor; it is not
assumed), an optional clock offset in seconds (within a day) that must say how it is known when it is not zero, and optional
declared gaps (`start, end, reason`; a gap with no reason is refused). A clock offset is declared and never inferred, and a
source with nothing at a timestamp is NO_REPORT, which is missing data and not zero. Up to 19 sources can be added. The tracks
file loaded above joins as one more source (`Tracks file`, `aircraft_track`) at the times it was aligned when it was read
(its own declared clock offset is applied once, there, and not again), or is left off the timeline, with the reason in the
receipt's not-checked list, when the other sources leave it no room (100,000 reports in all). The result draws one row per
source on one UTC axis with the reported window as a band, a tick for each report (at most 2,000 per row; the chart's key says
how many it shows of how many), a dashed box for each declared gap and a circle over a report that falls inside a gap its own
source declared (one of the two is wrong, and it is also listed as a warning). The same facts are given as tables: which
sources have reports in the window, the nearest report on each side, the declared gaps in it, each source's clock offset
with its basis, and the gaps with their reasons. A source with no report in the window is shown as "missing data, not a quiet
period". The alignment's digest is its own and is not a Skywatcher replay digest.

**The receipt (`reconstruction.js`).** Contract `sky-exclusion-v1`, `NOT_CERTIFIED`. It holds the observation as entered,
the candidates (each with its basis: MODELLED for a body or satellite computed from an ephemeris or elements, OBSERVED
or INTERPOLATED for an aircraft), everything that was not checked or only partly (including terrain, when no horizon was
used), eight ordinary explanations this kind of check can never rule in or out (aircraft not in the data, other
satellites, balloons and drones, meteors and atmospheric light, optical effects, birds and insects, objects beyond the
checked sets, and error in the report), the terrain horizon, the other sources aligned with the window when any were added (an `alignment` section: the sources, their
clocks, the gaps, which sources cover the window and a digest of the alignment; it is null when none was added, and a receipt made
with no other source is byte-identical to what it was before this section existed), how the tracks file was read when it was a provider playback export or when
any row was not read (a `tracksFile` section, absent otherwise, with the same property), and a reconstruction of the sky at
the reported instant. The conclusion is one of: `NO_ORDINARY_CANDIDATE_IDENTIFIED` (the sentence "NO ORDINARY CANDIDATE
IDENTIFIED among the sets that were checked", the sets, and the reminder that the absence of an identified ordinary
explanation is not evidence of an extraordinary one); `ORDINARY_CANDIDATES_LISTED` (each a geometric coincidence, not an
identification, with nothing said about intent); or `NOT_ASSESSED` (nothing could be checked, so nothing is ruled out). No
text in it claims an anomaly or says what was seen. It is downloaded as JSON under a name carrying the time and the first
12 hex digits of its SHA-256, which is of the body as stable JSON (sorted keys, compact) without `generatedAt`, so the same
inputs give the same digest and anyone can recompute it from the file; where the browser offers no SHA-256 the digest is
null and says so.

### How the exclusion engines are held to references

| Piece | Held to | Measured |
|---|---|---|
| Geodetic to look angles (`geometry.js`) | Skyfield 1.55's WGS84 model, 40 cases at five observers and heights from -100 m to 15 km | 9e-12 degrees, 1e-9 m; asserted to 1e-9 degrees and 1e-6 m |
| Stars (`stars.js`) | The US Naval Observatory celestial navigation service, 12 site-instants and 336 star observations | Altitude and direction within 0.04 degrees, largest 0.026 (Alpha Centauri's proper motion, which the catalogue does not apply), mean 0.0036 |
| Aircraft look angles and passes | Skyfield for reports and for straight-line positions between them (to 9e-12 degrees), and a dense 1 ms scan for the closest approach and the moments inside the sight line | Minimum separation within 6e-7 degrees (the scan's own resolution), entry and exit within 1 ms; asserted to 2e-6 degrees and 3 ms |
| Satellites in a sight line | The independent Skyfield reference for the ISS look at San Juan | The station is found within 0.05 degrees of where the reference puts it |
| Sea horizon, ridge | Closed forms: minus acos(R_eff / (R_eff + h)) for the sea; the elevation of a ridge's near edge over the curve | Within 0.003 degrees (sea) and the sampling step (ridge) |
| Horizon | A second algorithm that scans every cell of a height grid instead of walking rays | Within 0.1 degrees everywhere, mean under 0.02 |
| Line of sight | The sea-horizon sum of two eyes, a ridge over the curve, and the horizon engine on 600 random targets over synthetic hills | The threshold within half a percent; no disagreement with the horizon on 600 targets |
| Live CUDEM (outage tolerant, `GIS_LIVE_PROVIDER_TESTS=1`) | Real tiles at San Juan and at Puerto Rico's highest point | See below |
| Other sources on one timeline (`clockAlignment.js`, `alignmentForm.js`) | Skywatcher's `skywatcher-multisensor-replay-v1` (`build_replay_receipt`) run on 259 seeded scenarios and frozen with its answers, Skywatcher's commit (`82495f5`), the file's git blob and its SHA-256 | 257 agree (209 accepted and 48 refused alike, with the same union timeline and the same gaps, times to within half a millisecond); in 2 the Hub refuses what Skywatcher accepts, on purpose (a declared gap with no reason; a zone offset above 14 h 59 min). The script that ran Skywatcher is not kept in the repository: the fixture holds the cases and Skywatcher's answers |
| The provider playback layout (`aircraftTracks.js`) | Skywatcher's own reader of that layout (`load_fr24_csv` in the `flight_corpus_correlation_v1` module of `skywatcher-pr`, at `b51c39c`) run on 28 SYNTHETIC CSVs (spacing in `Position`, `()` and `[]`, a byte-order mark, line endings, zone designators, forms of `Timestamp`, values out of range, missing altitudes) and frozen with its answers in `providerPlaybackReference.json` | 19 read the same reports (the same time, latitude, longitude and altitude); in 8 the Hub reads fewer, on purpose (a `UTC` with no zone designator; a `Timestamp` more than a second from `UTC`; an empty `UTC`; an altitude that is empty or not a number, which is not read as ground level; a position with three parts; two reports at one instant; an altitude of 2,000,000 ft); in 1 the Hub reads more (a header with spaces after its commas, which Skywatcher reads as no points). The script that ran Skywatcher is not kept in the repository: the fixture holds the CSVs and Skywatcher's answers |
| Line of sight between two places (`lineOfSight.js`, `runLineOfSight.js`) | The closed forms and the horizon engine above, and real CUDEM in the live test | Looking back gives the same state; a height above the ground and the same height above the datum are one line; CLEAR means every sample had data and UNKNOWN that some had none; the distance is on a sphere of the local radius of curvature and differs from the WGS84 geodesic by at most 2.47 m over 20,000 pairs of places up to 100 km apart in Puerto Rico |
| The 3D scene (`domeScene.js`) | Skyfield's looks at the reference aircraft (the frozen `aircraftReference.json`: reports and points between them) and Cesium's own WGS84 arithmetic, which reads each position of the scene back as a direction and range from the observer | Over 25 instants the direction agrees with Skyfield's, and with the chart's, to 8.6e-8 degrees (asserted to 1e-7) and the range to 2.1e-9 m (asserted to 1 mm); the observer to 5e-10 m; the cone's rim is the tolerance from the sight line to 9e-8 degrees; every object of the chart is drawn or listed exactly once |
| The sky at another instant (`scrub.js`, `reconstruction.js`) | Skyfield (aircraft at reports and on the straight line between them; the ISS, Hubble and the Chinese space station), JPL Horizons (the Sun, Moon and planets) and the star catalogue itself, all at instants that are not the reported one; and the whole-window check's own candidates | Aircraft asserted to 1e-9 degrees; satellites to 0.1 degree in azimuth, 0.02 in elevation and 0.2 km (the references' own tolerances); bodies above 5 degrees within 0.348 arcmin, asserted to 0.5 (below the horizon the two refraction models differ by up to 33 arcmin, so only "not above the horizon" is asserted there); every candidate of the whole-window check (aircraft scenarios, a moving sight line, the ISS, bodies above 20 degrees) is reachable at its closest approach with the receipt's separation to 6.3e-7 degrees, asserted to 2e-6 |

Every one of these was also checked the other way: a change that fills a gap, drops the interpolation, ignores the
curvature, treats missing data as clear, or lets a nearer ridge hide nothing makes a test fail. The P6-D pieces were checked
the same way, one deliberately wrong change at a time (applying an offset twice, inferring one, judging an instant at the
reported time, reading no data as clear, drawing a gap as a line at zero, and so on): every one made a test fail, and each
one that first did not became a test (other sources: 87 changes; the scrubber's engine: 43 and its page: 36; the line-of-sight tool's as
well; the provider layout's reader: 21 and the section that says how a file was read, on the page and in the receipt: 23; the 3D view's scene: 32 changes, its camera model: 31 and its page: 38).

What the live CUDEM check showed, on 2026-11-04. At San Juan (18.4663, -66.1057) CUDEM puts the ground at 7.4 m
(PRVD02). Due north is the open Atlantic, but the horizon there is +1.24 degrees, not near zero: the terrain within 100 m
of that coastal point rises above the 9.4 m eye (shoreline relief; the highest horizon in any direction is 3.05 degrees,
0.22 km away). Beyond about 4 km offshore CUDEM has no data, so the rays over the sea are incomplete and a body above them
is UNKNOWN, not clear. At the island's summit (CUDEM ground 1,330.7 m) the horizon is below the horizontal in every
direction that has data (at most -0.56 degrees). The profile-based line of sight and the horizon engine disagreed on 6 of 1,572 real-terrain targets with data in a
probe of 2,000 while this was written, all within 3.1 m (0.008 degrees) of the boundary and the same at 0.25 and 0.5
degree azimuth steps: the profile is sampled every 25 m, the horizon every 20 to 100 m, and 3 m terrain changes by metres
between samples. The live test over 400 targets allows a band of 0.02 degrees around the boundary, counts what falls in
it, and requires no disagreement outside it. No keyless independent horizon exists to hold this to: PVGIS's horizon service was tried
and reports 3.4 to 4.2 degrees over open sea, which is not physical, so it is not used.

Bundle, measured with `vite build` on the commits before and after P6-D (`5f3743e` and `2870fc8`): the main chunk is
358,959 B in both, so the Sky tools add nothing to it; the exclusion panel and its engines are their own lazy chunk, 110,533 B
before and 133,423 B after (the other-sources form, the timeline and the scrubber's engine), and, with the scrubber's page, 140,154 B against 133,182 B for the
same tree without it (`vite build` of `main` at `fe12961` with and without the change; the main chunk is 493,663 B in both); the line-of-sight tool is its own
lazy chunk of 24,674 B. Both load when the Sky tab opens. The CUDEM reader and the GeoTIFF library come only when the terrain
option or the line-of-sight tool is used (a 4,839 B terrain chunk, 3,052 B before, over the 58,685 B `cudem` chunk).

The provider layout and the section that says how a file was read, measured with `vite build` of `main` at `7a9caaa` and of the same tree with the change: the exclusion
panel's lazy chunk is 144,123 B against 140,349 B, and the main chunk (653,651 B), the Sky workspace chunk (132,200 B) and the line-of-sight chunk (24,476 B) are
byte-for-byte the same size.

The 3D view, measured with `vite build` of `main` at `a559d5a` and of the same tree with the change: the exclusion panel's lazy chunk grows from 144,123 B to
150,578 B (the scene builder, the camera model and the section that offers the view); the view itself is three more lazy chunks that load only when it is
opened (the page 11,791 B, the Cesium drawing 6,594 B, the terrain provider 2,538 B), on top of the Cesium engine chunk the Digital Twin already loads
(4,108,684 B before, 4,108,721 B after). The main chunk grows by 50 B, 665,402 B to 665,452 B, and the Sky workspace chunk (132,200 B) and the line-of-sight
chunk (24,476 B) do not change: the 50 B is one more entry in the main chunk's preload map, for a module (`advanced3dSourceRegistry`, 5,228 B) that the Digital Twin
and the 3D view now both import, which the build splits into a chunk of its own. That split also moves code out of two Digital Twin chunks (the GIS workspace,
143,407 B to 138,455 B, and the Digital Twin view, 6,546 B to 4,285 B, whose terrain provider is now the shared 2,538 B chunk), so the Digital Twin loads two more
files for about 0.3 kB more in all. No Sky or Cesium code is in the main chunk.

## Line of sight between two places (P6-D)

A tool in the Sky tab, in its own lazy panel, answers one question: is the straight line between two places clear of the
ground, with the Earth's curvature and a declared refraction coefficient. It is not the exclusion check and it is not part of
it: the check uses the horizon (above), and this is the point-to-point engine, `lineOfSight.js`, which had no caller in the
page before this tool.

**What is entered.** Two places (latitude and longitude), each with a height and what the height is measured from, either
above the ground there or above the vertical datum (PRVD02, orthometric); both are required and nothing is assumed, because
they decide the answer. A refraction coefficient (0.13 by default) and a sampling step (50 m by default). The places are at
least 10 m and at most 100 km apart. A button starts a place from the observer above, copying latitude and longitude only. A
height above the ground is turned into a height above the datum with the terrain at that place; water is read as its surface.

**The terrain.** NOAA CUDEM (Puerto Rico, bare earth, PRVD02), read in the browser: a fine grid (0.0003 degrees, about 33 m)
within 3 km of each end, where a nearby obstruction matters most, and a coarse grid (0.002 degrees, about 223 m) across the
span and 2 km either side of it, in at most 4,000,000 cells. Outside CUDEM, or beyond the limits, the tool says so and gives
no verdict.

**The answer** is the engine's own: OBSTRUCTED (with where), CLEAR (every sample had data and none blocked the line) or
UNKNOWN (some samples had no data and none of those that had blocked it: not clear), with the distance, the azimuth, the
tightest clearance and the number of samples with no data. A profile chart shows the ground, the sight line and the Earth's
curve, with a text alternative; ground with no data is a gap in the drawing, never a line at zero. The engine's own limits are
printed with the answer: bare earth (so CLEAR is not "visible"), the sampling step, what UNKNOWN means, and that the distance
is on a sphere of the local radius of curvature, within 2.5 m of the WGS84 geodesic over 20,000 pairs of places in Puerto Rico.

**The record.** `sky-line-of-sight-record-v1`, `NOT_CERTIFIED`: what was entered, how the heights were resolved, the terrain
read, the answer and the rules it was run under, downloaded as JSON under a name carrying the time and the first 12 hex digits of its
SHA-256 (the body as stable JSON, without `generatedAt`). Nothing typed is stored, sent or put in the link.

## Move through the window (P6-D)

`reconstructSky` takes an optional instant and puts the sky there, with the sight line where it points then; without one it is
the reported instant, exactly as before (the receipt's digest is unchanged). `scrub.js` is the pure layer over it: the
instants a person can move between (a grid of at most 600 positions across the window, one second apart for a window of ten
minutes or less, the reported instant, and the closest approach of each candidate, because the engines sample at different
steps and a plain grid could miss one), `reconstructAt` (it refuses an instant outside the window), a cache of the last 64
instants, and the words for an instant ("12:02:07 UTC, +3 s from the reported time"). An instant that is not the reported one
says so in the reconstruction's conventions, the age of a satellite's element set is judged at the instant shown, and
`overlayGeometry` draws the sight line where it points at the instant it is given.

In the page, a Rule-out result has a "Move through the window" panel (`ScrubPanel.jsx`) above its chart. It says first what it
is: **a view, not a result.** The receipt, the candidates and the conclusion cover the whole window and are the same wherever the
panel is set (a test asserts the digest and the text of each); only the chart changes, and its label and key say which instant
it is drawn at and how far that is from the reported time. At the reported position the chart is exactly the picture the check
has always drawn.

- **A slider** over the positions, a native range input, so it is a slider to every assistive technology and answers the arrow,
  Home, End, Page Up and Page Down keys without code of ours (a browser test presses them). Its spoken value is the instant and
  its distance from the reported time.
- **Step earlier, Step later and Back to the reported time**, and, on each candidate, **Show at closest approach**, which says
  whether that is the instant now shown. A closest approach is a position of its own, not a rounding to the grid.
- **Play**, which never starts by itself. It takes one tick every 250 ms and at most 80 ticks, so the whole window plays in at
  most twenty seconds however many positions it has (a window of 601 positions moves 8 at a time), stops at the end, and stops
  when any other control is used, when the result goes away and when a new check is run. It is off, with the reason written next
  to it, for someone whose device asks for less motion; the slider and the buttons still work.
- **A readout** of the instant, of what is inside the sight line then with the label of each (MODELLED, OBSERVED or INTERPOLATED),
  and of what has no place at that instant and why (a track in a declared gap, elements too old). Beside it is a copy for screen
  readers that changes at most once in half a second and always ends on the last value, so dragging the slider does not flood
  them.
- A report of one instant (no uncertainty in the time and a sight line that does not move) shows a note and no slider. A new
  check starts the scrubber again at the reported time. Nothing the scrubber does is stored, sent or put in the link.

Where this differs from the plan it was built to: positions are cached per instant (the last 64), not per second; the slider's
positions are the grid, the reported instant and each candidate's closest approach, not the grid alone; and there is one chart,
so a second picture does not appear beside it.

What was measured. The panel's tests (`ExclusionPanelScrub.test.jsx`: 24, with an automated accessibility check at three
states) and two browser tests (above) hold its behaviour; 36 deliberately wrong changes to the panel and its wiring were each
caught by a test (two first survived, a Play that always takes one step however long the window and a result that was not
shown at all, and each became a test or a corrected check). Its cost was measured in headless Chromium on a window of 601
positions, 120 moves to positions not seen before: from the input to the page showing the new instant and the next animation
frame, the median was 16 ms (the wait for the frame is most of it), the slowest 25 ms, and with the processor slowed fourfold
the median was 42 ms and the slowest 65 ms. That is a stand-in for a slow phone and not a phone.

## The chart

The all-sky chart (`svg[data-sky-chart]`) is the sky as seen looking up: north at the top, east at the left, the
zenith at the centre, the horizon at the rim, rings at 30° and 60° of altitude. Each body has its own shape and a
label, so meaning never rests on colour alone. A satellite has a shape of its own (a body with two panels), filled when
the Sun lights it and hollow when it is in the Earth's shadow, and a pass track can be drawn as a dashed line with a
hollow dot at the rise and a filled one at the set; the symbol is not a brightness. Labels sit beside their glyphs (on the inner side when the outer side would run off the chart, as the Moon on the
western rim did) and are nudged so that no label overlaps another label or another body's glyph, even when bodies crowd together (the Sun, Mercury and Venus a few
degrees apart low in the west is the case that prompted it). Bodies and satellites below the horizon are not drawn and are named
under the chart, so all seven bodies and every satellite with a position are always accounted for. The chart is a 2D view; the optional 3D view of a check is described next.

## The 3D view (TWIN-120)

The result of a Rule-out check offers a **3D view (optional)** (`[data-exclusion-3d]`) that draws the check's own sky in space, over the
terrain around the observer, with Cesium. It is the same sky the chart shows, with real positions, at the instant the scrubber has
moved to; it is a view, and changes neither the receipt nor the candidates.

**What is drawn.** The observer at their height above the ellipsoid. The sight line as a ray, with its tolerance cone (a rim and four
edges) or the camera's field of view; the ray is 1.2 times the range of the farthest candidate aircraft (of the farthest aircraft placed
when there is no candidate), from 5 km to 200 km, and 20 km when there is no aircraft. Each aircraft at its reported position, or on the
straight line between two reports, at its real height and distance, with its track: the line joins the reports inside the observation
window and is cut wherever the engine's own gap rule says the track has a gap, so a gap is never joined. A track that has no position at
the instant keeps its trail and gets no marker. A satellite along the direction the chart shows (its apparent direction, with standard
refraction) at its modelled range, so it is where it would be seen. The Sun, Moon, planets and the stars inside the sight line as
**directions only**: they have no range here, so they sit on one sphere about the observer at the length of the sight line, labelled "direction
only", which is a direction and not a distance. An aircraft below the observer's horizontal plane is drawn (it is a real position in space,
which the chart can only list).

**What is not drawn, and is listed with the reason.** Anything below the horizon, anything with no range, a track with no report in the
window or no position at the instant, and a star outside the sight line (counted; the list under the chart has them). Nothing is placed at
zero, on the ground or at the observer for want of data. Beside the view a table lists every object with its azimuth, elevation, range, height
and what the view does with it, so the view has a text alternative that says the same things, and so does the page when the browser has no
WebGL or the engine fails to start.

**Terrain and its datum.** The terrain is the Hub's uniform-datum NOAA CUDEM, bound only when the 3D source registry certifies it for runtime
binding **and** the GEOID18 grid has been read, so that its orthometric heights (PRVD02) are put on the ellipsoid (h = H + N) where the aircraft's
heights are. Without the geoid no terrain is drawn, and the page says why: terrain left in its own datum would sit about 43 m from the ground the
aircraft are over. Where CUDEM has no data the ground is drawn flat at sea level, which is not a reading. The relief is lit from the camera, not by
the Sun (the Sun is drawn as a direction), so it shows at any hour. Terrain hides what is behind it: the depth test runs against the terrain.

**What opening it asks, and of whom.** Nothing is loaded or requested until the person opens the view, and what opening it asks is written
above the button before they do: NOAA's public terrain tiles (`noaa-nos-coastal-lidar-pds.s3.amazonaws.com`) and the GEOID18 height grid (`cdn.proj.org`),
for data around the observer's position, so those hosts can tell roughly where the observer is. Nothing else about the report, the tracks or the notes is
sent, and **no map imagery is requested** (an imagery host would learn the place too). The engine's own files are served by the Hub.

**The camera.** From the observer it starts looking along the sight line, with a field of view of 60 degrees; two more views frame the aircraft, or
everything the scene draws (satellites too), from outside. Left, Right, Up, Down, Closer and Farther are buttons; the same are the arrow keys, `+` and `-`
while the view has focus (a key chord is left alone, and so is a key the view does not use), and a drag turns the head from the eye or moves the camera
round what is framed from outside. The page keeps the camera in a pure model (`domeView.js`) and the engine only applies it, so the controls are tested
without WebGL and the engine's own input is off. Nothing animates (a view change is immediate), so a request for less motion is met.

**How it is held to references.** The scene (`domeScene.js`) is held to Skyfield's looks at the reference aircraft (the frozen
`aircraftReference.json`, reports and points between them) and to **Cesium's own WGS84 arithmetic** (`Cartesian3.fromDegrees`,
`Transforms.eastNorthUpToFixedFrame`), which reads each position of the scene back as an azimuth, elevation and range from the observer. Over 25
instants the worst difference from Skyfield, and from the chart's direction, is 8.6e-8 degrees (asserted to 1e-7) and 2.1e-9 m in range (asserted to 1 mm); the
observer is where Cesium puts the same latitude, longitude and height (5e-10 m); every point of the cone's rim is the tolerance from the sight line as
Cesium reads it (9e-8 degrees, 2e-9 m). Every object of the chart is drawn or listed exactly once. The page is tested with a stand-in for the drawing
(what is requested and when, the fallback, the keys and buttons, the scrubber, the clean-up), and in a real browser with the real engine (software WebGL,
the CUDEM and geoid mocks): nothing is requested before the view is opened; once open the terrain is bound with the geoid and entities are drawn; the keys,
buttons and a drag move the engine's own camera (its heading and pitch read back match the model's); the scrubber changes the list and leaves the camera where
it was; closing it leaves no request but the terrain and the geoid, no map imagery and nothing about the check.

**What it does not claim.** It does not say that this is what the original Twin's 3D dome tab showed: the manifest records only the tab's name. A
screenshot of software WebGL is read by eye and not pinned to pixels. The relief of a synthetic test terrain says nothing about the ground, and the real
terrain is bare earth, not buildings or trees. A satellite has no trail (only the instant shown), and a body with no range cannot be shown to be near or far.

## Not built

- **More of the 3D view** (TWIN-120 is partial): no map imagery over the terrain (an imagery host would learn the place), no satellite trails (only the instant shown), no terrain outside Puerto Rico, and no claim that it matches the original Twin's 3D dome tab, which the manifest records only by name.
- **A live camera** (TWIN-121 stays blocked: no authoritative Puerto Rico sky-camera source has been identified).
- **Satellite brightness**, and any prediction that a satellite will be seen: a visible-pass candidate is geometry
  only. **All satellites**, other than the three named; **past passes** (no historical element sets).
- **Live aircraft and Skywatcher's tracks.** The aircraft check takes tracks the person loads, including a provider playback CSV as it is (TWIN-117 is partial). OpenSky
  answers cross-origin reads only for its own origin (asked with a foreign `Origin` it replies
  `access-control-allow-origin: https://opensky-network.org`), and the Hub does not proxy it by decision. Skywatcher's
  federation export is not consumed: in the repository as read for this change it holds three observations, each one point
  at a single instant, georeferenced from a screenshot icon with a 7 km uncertainty, which is not a trajectory. An ADS-B
  contact census (TWIN-041, TWIN-107) needs the live feed and a stated coverage denominator. Skywatcher's real production
  export (its SK-05) waits on licensed captures that only its operator can supply, and nothing here stands in for them.
- **Satellite brightness and past passes** (FDX-035 is partial). The scrubber moves the 2D chart through the window the
  person reported; it does not replay a past event from historical element sets, which would need a source this repository does not use.
- **Camera, image or sensor files.** Other sources are times a person types; the page reads no video, image or sensor file.
- **Terrain outside Puerto Rico**, and anything above bare earth.
- **Space weather history or a time machine.** Only the latest reading is shown.
- **Daylight-saving or named time zones.** A fixed offset only.

## Blind spots

- No real reported observation exists in the Federation, so nothing here has been run on a real case: the engine is
  held to frozen reference values, not to an event.
- The reference set covers 2026-10-15, 2026-10-16 and 2026-12-21 and four instants; agreement far from those dates
  is not measured here.
- astronomy-engine's own accuracy statement (about 1 arcminute) is the author's claim; the measured numbers above
  are what this repository relies on.
- The frozen references are what the services returned on 2026-10-18 and could be revised.
- Satellites: the real element sets are those of 2026-11-02 and 2026-11-03, so agreement was measured for orbits at
  those epochs and windows, not for other dates or for a degraded orbit; Hubble's and the Chinese space station's raw
  response bytes were not kept (see above). Skyfield and the model under test both implement SGP4, so
  their agreement is not a check of the SGP4 model against reality. The shadow is a cylinder (no penumbra), and the
  Sun is rotated to the equator of date rather than to TEME exactly. The Chinese space station is the Tianhe core
  module's element set, used for the station.
- The exclusion check has not been run on a real reported observation, because none exists in the Federation: its
  scenarios are built from computed positions and held to independent references, not to an event. Both Skyfield and the
  engines implement the same straight-line interpolation and SGP4 model, so agreement shows the arithmetic and the
  scanning are right, not that an aircraft flies straight between reports or that SGP4 matches reality.
- The checked sets are small next to what can be in a sky (see the eight blind spots in every receipt), and a body in a
  sight line is a coincidence: the check cannot say what was seen.
- Terrain: bare earth, a 3 m DEM read as a 33 m grid within 5 km of the observer and a 223 m grid beyond, no keyless independent horizon to hold it to, and CUDEM's
  bathymetry ends a few kilometres offshore. The refraction coefficient (0.13) is the standard value; real air varies from
  about 0 to 0.25 and more over water.
- The star catalogue has no proper motion (up to 0.026 degrees for the worst case), and its names come from the catalogue's
  own name table.
- Element sets are retrieved when the page opens and are two hours old at most before a reload; the age policy is a
  stated policy, and a pass near the 14-day limit is low confidence, not wrong or right.
- Other sources are times a person types. A wrong time or a wrong clock offset gives a wrong timeline, and the Skywatcher
  comparison shows that the two implementations mean the same thing, not that the times are right. It is only as independent
  as the implementation it mirrors, and the script that ran Skywatcher is not kept in the repository (the fixture records
  the commit, the file's blob and its SHA-256, and the cases and answers are frozen in it).
- The line-of-sight answer is for bare earth over a model sampled at the step stated: a ridge narrower than the step can be
  missed, a building or a tree is not there, CUDEM covers Puerto Rico only and ends a few kilometres offshore, and the
  distance is on a sphere (within 2.5 m of the geodesic over 100 km). CLEAR says the line is above the modelled ground, not
  that anything can be seen.
- The picture at another instant of the window is as modelled as the picture at the reported one: an aircraft between two
  reports is a straight line, a satellite is SGP4 from elements whose age is judged at that instant, and the Skyfield
  references' aircraft looks are 50 s apart, so agreement at instants between them rests on the straight-line model both
  implement.
- The 3D view puts a body that has no range on a sphere, and a satellite along its apparent direction: where either looks near or far is the drawing's
  convention, not a measurement. Its terrain is bare earth read from tiles the person's browser fetches, so a tile outage leaves flat ground (said on the page),
  and the geoid it needs is one more file that can fail, in which case no terrain is drawn at all. It shows whether terrain is between the observer and an
  aircraft only as far as CUDEM resolves it; the horizon engine's answer is the one in the receipt.

## Tests

| Kind | Files |
|---|---|
| Unit | `server/frontend/src/sky/astronomy.test.js`, `server/frontend/src/sky/spaceWeather.test.js`, `server/frontend/src/sky/skyChart.test.js`, `server/frontend/src/sky/satellites.test.js`, `server/frontend/src/sky/satelliteElements.test.js`, `server/frontend/src/sky/satelliteView.test.js`, `server/frontend/src/components/sky/SkyWorkspace.test.jsx`, `server/frontend/src/components/sky/SkyWorkspaceSatellites.test.jsx`, `server/frontend/src/components/sky/ExclusionPanel.test.jsx`, and one test file for each engine in `server/frontend/src/sky/exclusion/` (`observation`, `geometry`, `frustum`, `refraction`, `stars`, `celestialExclusion`, `satelliteExclusion`, `aircraftTracks`, `providerPlaybackReference`, `aircraftExclusion`, `terrain`, `horizon`, `lineOfSight`, `terrainIntegration`, `clockAlignment`, `reconstruction`, `exclusionForm`, `exclusionView`, `runExclusion`), and for P6-D `server/frontend/src/components/sky/LineOfSightPanel.test.jsx`, `server/frontend/src/components/sky/ExclusionPanelSources.test.jsx`, `server/frontend/src/components/sky/ExclusionPanelScrub.test.jsx`, for the 3D view `server/frontend/src/components/sky/SkyDome.test.jsx` and `server/frontend/src/components/sky/ExclusionPanelDome.test.jsx` and, in `server/frontend/src/sky/exclusion/`, `alignmentForm`, `alignmentView`, `clockAlignment.reference`, `clockAlignmentNote`, `exclusionAlignment`, `lineOfSightForm`, `lineOfSightProfile`, `lineOfSightView`, `runLineOfSight`, `scrub`, `scrub.reference`, `terrainForLine`, and for the 3D view `domeScene` and `domeView` |
| Frozen references | `server/frontend/src/sky/referenceEphemerides.json`, `server/frontend/src/sky/fixtures/swpc-samples.json` (real NOAA payloads), `server/frontend/src/sky/fixtures/satellite-elements.json` (a real CelesTrak answer), `server/frontend/src/sky/fixtures/satelliteReference.json` (Skyfield and sgp4), `server/frontend/src/sky/fixtures/vallado/` (the Vallado verification set), `server/frontend/src/sky/exclusion/fixtures/` (Skyfield geometry, USNO celestial navigation, Skyfield and a dense scan for aircraft, Skywatcher's replay receipts for 259 scenarios in `skywatcherReplayReference.json`, and Skywatcher's reading of 28 SYNTHETIC provider-layout files in `providerPlaybackReference.json`), `server/frontend/src/sky/exclusion/starCatalog.json` (d3-celestial, BSD-3-Clause, with its notice) |
| Live | `server/frontend/src/gis/liveProviders.test.js` (NOAA SWPC, JPL Horizons, USNO, CelesTrak and NOAA CUDEM, behind `GIS_LIVE_PROVIDER_TESTS=1`) |
| E2E | `server/frontend/tests/visual/gui-parity.spec.js` ("sky workspace") |

The E2E also aims a sight line at the station and at a supplied track, refuses a tracks file with no declaration, downloads the
receipt and asserts that nothing typed or loaded left the browser. It serves the real SWPC payloads and the CelesTrak element sets with the CORS header the providers send, fixes
the page's clock, holds the Sun's altitude to the frozen Horizons value, holds the station's passes to the Skyfield
reference, and asserts one request per satellite and no WebAssembly request. The sandbox Chromium used in CI cannot
reach NOAA or CelesTrak. Four more E2E tests cover P6-D: one checks a line of sight over mocked CUDEM tiles (a form with a gap
is refused, CLEAR and OBSTRUCTED say which ground they read, terrain that cannot be read is refused, and the downloaded
record sends nothing), and one puts other sources on one timeline (an offset with no basis is refused at its field, the
coverage, a declared gap and the tracks file are shown, and the receipt carries the alignment and sends nothing), and two move through the window (a slider that answers Home, End, the arrow
and Page keys in a real browser, the step buttons and the way back, a candidate at its closest approach, Play on the page's own clock
reaching the end and stopping, a result that does not change and nothing sent; and, for someone who asks for less motion, no Play
while the slider still moves the chart). One more reads a provider playback file picked in the real file
input: the layout note, the one row that was not read with its row number and reason, the same section in the receipt, the same result as the same
rows in the plain layout, and nothing sent. Two more cover the 3D view with the real engine (software WebGL, the CUDEM and geoid mocks the Digital Twin
test uses): that nothing is requested from the terrain hosts until it is opened, that the terrain is bound with the geoid and entities are drawn, that the keys,
buttons and a drag move the engine's own camera, that the scrubber leaves the camera where it was, and that closing it leaves no request but the terrain and
the geoid; and that a browser with no WebGL is told so and still gets the list.
