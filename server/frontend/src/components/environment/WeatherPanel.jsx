import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  DEFAULT_STATION, NWS_BASE, WEATHER_NOTES, loadObservation, loadStations,
} from '@/environment/weather';
import {
  directionText, layerText, observedText, pressureText, providerText, qcText, rawStateText, statusText, stationLabel, temperatureText, windSpeedText,
} from '@/environment/weatherView';
import { utcText } from '@/environment/seismicView';
import { Field, Select, button } from './fields';

// P7-B (TWIN-034, 035, 036, 037, 038): the latest report of a weather station, read once from the National Weather Service when the tab opens and again only when the
// person asks (never polled). A value the service leaves empty is "not reported", never 0; one it leaves empty but the raw report states is decoded from the report and
// said to be; where the two differ both are shown. A station with no report, and a read that failed, show no value at all.
const FORMAT = {
  temperature: temperatureText, dewpoint: temperatureText, windDirection: directionText, windSpeed: windSpeedText, windGust: windSpeedText,
  barometricPressure: pressureText, seaLevelPressure: pressureText,
};
const SOURCE_NOTE = {
  barometricPressure: 'For airport reports this is the altimeter setting (what the pressure would read at sea level in a standard atmosphere), not the pressure at the station.',
};

function Reading({ q }) {
  const format = FORMAT[q.key];
  let value;
  if (q.status === 'DISAGREE') value = <>Service: {format(q.field.value)}. Raw report: {format(q.raw.value)}.</>;
  else if (q.shown) value = format(q.shown.value);
  else value = <span>not reported</span>;
  return (
    <tr data-weather-quantity={q.key} data-weather-status={q.status} className="border-b border-border align-top">
      <th scope="row" className="pr-2 text-left font-normal">{q.label}</th>
      <td className="pr-2">{value}</td>
      <td className="pr-2">
        {statusText(q.status)}
        {q.shown?.source === 'RAW' || q.status === 'DISAGREE' ? <> ({q.raw.from})</> : null}
        {SOURCE_NOTE[q.key] && q.shown ? <span className="block text-muted-foreground">{SOURCE_NOTE[q.key]}</span> : null}
      </td>
      <td>{q.field ? qcText(q.qc) : '—'}</td>
    </tr>
  );
}

function Clouds({ clouds }) {
  const layers = (list) => (
    <ul className="list-disc pl-4">{list.map((l, i) => <li key={`${l.amount}-${i}`}>{layerText(l)}</li>)}</ul>
  );
  let value;
  if (clouds.status === 'DISAGREE') value = <>Service:{layers(clouds.field)}Raw report:{layers(clouds.raw)}</>;
  else if (clouds.shown) value = layers(clouds.shown.value);
  else value = <span>not reported</span>;
  return (
    <tr data-weather-quantity="clouds" data-weather-status={clouds.status} className="border-b border-border align-top">
      <th scope="row" className="pr-2 text-left font-normal">Cloud layers</th>
      <td className="pr-2">{value}</td>
      <td className="pr-2">{statusText(clouds.status)}{clouds.shown?.source === 'RAW' ? ' (the cloud groups)' : ''}<span className="block text-muted-foreground">Layers, not a percentage of the sky.</span></td>
      <td>—</td>
    </tr>
  );
}

function Report({ result, station }) {
  if (result.state === 'UNAVAILABLE') {
    return (
      <div data-weather-unavailable role="alert" className="space-y-1 rounded-md border border-border bg-muted/40 p-3 text-sm">
        <p className="font-semibold">The report could not be read.</p>
        <p>{result.reason}</p>
        <p>No value is shown: a read that failed is not a reading of zero. Attempted {utcText(Date.parse(result.retrievedAt))}; read again to retry.</p>
      </div>
    );
  }
  if (result.state === 'NO_REPORT') {
    return (
      <div data-weather-no-report role="status" className="space-y-1 rounded-md border border-border bg-muted/40 p-3 text-sm">
        <p className="font-semibold">The service holds no report for this station.</p>
        <p>It answered "{result.reason}". That is its answer, not a failure of the read and not a reading of zero.</p>
      </div>
    );
  }
  const { observation, assessment } = result;
  return (
    <div data-weather-result data-weather-state={result.state} className="space-y-3">
      <div role="status" className="space-y-1 rounded-md border border-border bg-muted/40 p-3">
        <p data-weather-station className="text-base font-bold">{stationLabel(station ?? { id: observation.stationId ?? result.stationId, name: observation.stationName })}</p>
        {/* no elevation: the service gives two for one station (San Juan airport is 3.048 m in its station list and 19 m in its observation), and nothing here needs one */}
        {station ? <p className="text-sm">{providerText(station.provider)}</p> : null}
        <p data-weather-observed className="text-sm">{observedText(observation, assessment.ageMs)}.</p>
        <p data-weather-rawstate className="text-xs text-muted-foreground">{rawStateText(assessment)}</p>
        {observation.unexpectedUnits.length ? <p data-weather-units className="text-xs">Withheld, because the service gave them in a unit this page does not read: {observation.unexpectedUnits.join(', ')}.</p> : null}
      </div>
      {observation.rawMessage ? (
        <div className="space-y-1">
          <h4 className="text-sm font-semibold">The station's raw report</h4>
          <pre data-weather-raw className="overflow-x-auto whitespace-pre-wrap break-words rounded-md border border-border p-2 text-xs">{observation.rawMessage}</pre>
        </div>
      ) : null}
      <div className="overflow-x-auto">
        <table data-weather-table className="w-full text-left text-xs">
          <caption className="sr-only">The latest report: each quantity, where it comes from, and its quality flag</caption>
          <thead><tr className="border-b border-border"><th className="pr-2">Quantity</th><th className="pr-2">Reading</th><th className="pr-2">Where it comes from</th><th>Quality flag of the service's field</th></tr></thead>
          <tbody>
            {assessment.quantities.map((q) => <Reading key={q.key} q={q} />)}
            <Clouds clouds={assessment.clouds} />
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function WeatherPanel({ loadReport = loadObservation, loadList = loadStations, clock = () => new Date() }) {
  const id = useId();
  const [stationId, setStationId] = useState(DEFAULT_STATION);
  const [list, setList] = useState(null);
  const [result, setResult] = useState(null);
  const [reading, setReading] = useState(false);
  const reportRun = useRef(0);
  const reportController = useRef(null);
  const listRun = useRef(0);
  const listController = useRef(null);

  // Each read takes a number; an answer that arrives after a newer read was asked for, or after the panel went away, is dropped, and the older request is cancelled.
  const readReport = useCallback(async (station) => {
    const mine = reportRun.current + 1;
    reportRun.current = mine;
    reportController.current?.abort();
    const controller = new AbortController();
    reportController.current = controller;
    setReading(true);
    try {
      const answer = await loadReport(station, { signal: controller.signal, now: clock() });
      if (mine !== reportRun.current) return;
      setResult(answer);
    } catch (error) {
      if (controller.signal.aborted) return;
      setResult({ state: 'UNAVAILABLE', reason: error?.message ?? 'The report could not be read.', retrievedAt: clock().toISOString() });
    } finally {
      if (mine === reportRun.current) setReading(false);
    }
  }, [loadReport, clock]);

  const readList = useCallback(async () => {
    const mine = listRun.current + 1;
    listRun.current = mine;
    const controller = new AbortController(); // the list is read once, when the panel opens, and the cleanup below cancels it (a second read in StrictMode is the first's replacement)
    listController.current = controller;
    try {
      const answer = await loadList({ signal: controller.signal });
      if (mine !== listRun.current) return;
      setList(answer);
    } catch (error) {
      if (controller.signal.aborted) return;
      setList({ state: 'UNAVAILABLE', reason: error?.message ?? 'The stations could not be read.', stations: null });
    }
  }, [loadList]);

  useEffect(() => {
    readList();
    readReport(DEFAULT_STATION);
    return () => { reportRun.current += 1; listRun.current += 1; reportController.current?.abort(); listController.current?.abort(); };
    // read once when the panel opens; the form's own button reads the report again
  }, []);

  const stations = list?.stations ?? null;
  const options = stations
    ? stations.map((s) => [s.id, `${stationLabel(s)} · ${s.provider ?? 'no provider'}`])
    : [[DEFAULT_STATION, `${DEFAULT_STATION} (the list of stations has not been read)`]];
  const station = stations?.find((s) => s.id === (result?.stationId ?? stationId)) ?? null;
  const submit = (event) => { event.preventDefault(); readReport(stationId); };
  return (
    <section data-weather className="space-y-3" aria-labelledby={`${id}-heading`}>
      <h3 id={`${id}-heading`} className="text-lg font-semibold">Weather at a station</h3>
      <p data-weather-source className="text-xs text-muted-foreground">
        The National Weather Service's station observations (public domain), read in this browser. Reading asks {new URL(NWS_BASE).host} for the stations of Puerto Rico and for the
        latest report of the one chosen: it sends the state code and the station's identifier, so the Service can tell which station you are looking at, and nothing else.
        Nothing is stored.
      </p>
      <form className="grid gap-2" onSubmit={submit} aria-label="The weather station to read" noValidate>
        <Field id={`${id}-station`} label="Station">
          <Select id={`${id}-station`} value={stationId} onChange={(event) => setStationId(event.target.value)} options={options} />
        </Field>
        <div className="flex flex-wrap items-end gap-2">
          {/* never disabled while a read is out: a stalled request must not leave the panel with no way to ask again (the new read cancels the old) */}
          <button type="submit" className={button}>{reading ? 'Reading… (read again)' : 'Read the report'}</button>
        </div>
      </form>
      <div data-weather-list className="text-xs text-muted-foreground">
        {list === null ? 'Reading the list of stations…' : null}
        {list?.state === 'OK' ? `${list.stations.length} stations in Puerto Rico, of different kinds: the provider of each is shown beside its name.` : null}
        {list?.state === 'TRUNCATED' ? `The first ${list.stations.length} stations are listed; the service has more than this page limit reads.` : null}
        {list?.state === 'UNAVAILABLE' ? `The list of stations could not be read (${list.reason}); the default station is offered.` : null}
      </div>
      <div aria-live="polite" data-weather-live>
        {reading && !result ? <p className="text-sm">Reading the report…</p> : null}
        {result ? <Report result={result} station={station} /> : null}
      </div>
      <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted-foreground" data-weather-notes>
        {WEATHER_NOTES.map((note) => <li key={note}>{note}</li>)}
      </ul>
    </section>
  );
}
