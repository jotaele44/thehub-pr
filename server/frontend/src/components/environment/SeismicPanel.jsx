import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  DEFAULT_REQUEST, MAGNITUDE_FLOORS, SEISMIC_NOTES, USGS_EVENT_BASE, loadEarthquakes,
} from '@/environment/seismic';
import {
  barGeometry, depthText, headline, magnitudeText, spanText, stateNote, strongestScope, trendLabel, utcText,
} from '@/environment/seismicView';
import { Field, Input, Select, button } from './fields';

// P7-A (TWIN-026, 027, 103, 104, 105, 110): the earthquakes around a place, read once from the U.S. Geological Survey when the tab opens and again only when
// the person asks (never polled). Every number carries its floor, radius and window; a read that fails shows no number at all, because a failed read is not zero.
const SHOWN_EVENTS = 25;
const FLOORS = MAGNITUDE_FLOORS.map((floor) => [floor === null ? '' : String(floor), floor === null ? 'Every magnitude' : `Magnitude ${floor} or more`]);
const asForm = (request) => ({
  latitude: String(request.latitude), longitude: String(request.longitude), radiusKm: String(request.radiusKm), days: String(request.days),
  minMagnitude: request.minMagnitude === null ? '' : String(request.minMagnitude),
});
// A link to an event page is shown only when it really is the U.S. Geological Survey's own.
const usgsPage = (url) => (typeof url === 'string' && url.startsWith('https://earthquake.usgs.gov/') ? url : null);

function Trend({ summary }) {
  const g = barGeometry(summary.bins);
  return (
    <div data-seismic-trend className="space-y-1">
      <h4 className="text-sm font-semibold">Each 24 hours of the window</h4>
      <svg viewBox={`0 0 ${g.width} ${g.height + 4}`} role="img" aria-label={trendLabel(summary.bins)} className="h-auto w-full max-w-[24rem] text-foreground">
        {g.bars.map((b) => <rect key={b.from} x={b.x} y={b.y} width={b.width} height={Math.max(b.height, 0)} className="fill-current opacity-70" />)}
        <line x1="0" y1={g.height + 1} x2={g.width} y2={g.height + 1} stroke="currentColor" strokeWidth="1" />
      </svg>
      <table data-seismic-trend-table className="w-full max-w-[24rem] text-left text-xs">
        <caption className="sr-only">Earthquakes in each 24 hours, oldest first</caption>
        <thead><tr className="border-b border-border"><th className="pr-2">24 hours ending (UTC)</th><th>Earthquakes</th></tr></thead>
        <tbody>
          {summary.bins.map((b) => <tr key={b.from} className="border-b border-border"><td className="pr-2">{utcText(b.to)}</td><td>{b.count}</td></tr>)}
        </tbody>
      </table>
    </div>
  );
}

function Events({ result }) {
  const shown = result.events.slice(0, SHOWN_EVENTS);
  if (!shown.length) return <p data-seismic-no-events className="text-sm">The service listed no earthquake for this question. That is an answer it gave, not a missing one.</p>;
  return (
    <div className="space-y-1">
      <h4 className="text-sm font-semibold">Earthquakes, newest first</h4>
      <div className="overflow-x-auto">
        <table data-seismic-events className="w-full text-left text-xs">
          <thead><tr className="border-b border-border"><th className="pr-2">Time (UTC)</th><th className="pr-2">Magnitude</th><th className="pr-2">Depth</th><th className="pr-2">Place</th><th className="pr-2">Status</th><th>Record</th></tr></thead>
          <tbody>
            {shown.map((e) => {
              const page = usgsPage(e.url);
              return (
                <tr key={e.id} data-seismic-event={e.id} className="border-b border-border align-top">
                  <td className="pr-2">{utcText(e.time)}</td><td className="pr-2">{magnitudeText(e)}</td><td className="pr-2">{depthText(e)}</td>
                  <td className="pr-2">{e.place ?? 'place not given'}</td><td className="pr-2">{e.status ?? 'status not given'}</td>
                  <td>{page ? <a href={page} target="_blank" rel="noreferrer noopener" className="underline">USGS page<span className="sr-only"> for {e.place ?? e.id} (opens in a new tab)</span></a> : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {result.events.length > shown.length ? <p className="text-xs text-muted-foreground">The newest {shown.length} of {result.events.length} are listed; the count and the chart cover all {result.events.length}.</p> : null}
    </div>
  );
}

function Result({ result }) {
  if (result.state === 'UNAVAILABLE') {
    return (
      <div data-seismic-unavailable role="alert" className="space-y-1 rounded-md border border-border bg-muted/40 p-3 text-sm">
        <p className="font-semibold">The earthquake catalogue could not be read.</p>
        <p>{result.reason}</p>
        <p>No count is shown: a read that failed is not "0 earthquakes". Attempted {utcText(Date.parse(result.retrievedAt))}; read again to retry.</p>
      </div>
    );
  }
  const { summary, counts, request } = result;
  const note = stateNote(result);
  const scope = strongestScope(result);
  const readAt = Date.parse(result.retrievedAt);
  return (
    <div data-seismic-result data-seismic-state={result.state} className="space-y-3">
      <div role="status" className="space-y-1 rounded-md border border-border bg-muted/40 p-3">
        <p data-seismic-count className="text-base font-bold">{headline(result)}</p>
        <p data-seismic-all className="text-sm">{request.minMagnitude === null ? 'That is every magnitude the catalogue holds.' : `At every magnitude the catalogue holds ${counts.allMagnitudes} for the same place and time.`}</p>
        {note ? <p data-seismic-note className="text-sm font-medium">{note}</p> : null}
        <p data-seismic-read className="text-xs text-muted-foreground">
          Read from the U.S. Geological Survey at {utcText(readAt)}; the window is {utcText(Date.parse(result.window.start))} to {utcText(Date.parse(result.window.end))}.
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <div data-seismic-latest className="rounded-md border border-border p-2 text-sm">
          <h4 className="font-semibold">Latest</h4>
          {summary.latest ? (
            <p>{magnitudeText(summary.latest)}, {summary.latest.place ?? 'place not given'}, {depthText(summary.latest)}, {utcText(summary.latest.time)} ({spanText(readAt - summary.latest.time)} before it was read), {summary.latest.status ?? 'status not given'}.</p>
          ) : <p>None in this window.</p>}
        </div>
        <div data-seismic-strongest className="rounded-md border border-border p-2 text-sm">
          <h4 className="font-semibold">{scope.heading}</h4>
          {summary.strongest ? <p>{magnitudeText(summary.strongest)}, {summary.strongest.place ?? 'place not given'}, {utcText(summary.strongest.time)}.</p> : <p>{scope.none}</p>}
          {scope.note ? <p data-seismic-strongest-scope className="text-xs font-medium">{scope.note}</p> : null}
        </div>
      </div>
      <Trend summary={summary} />
      <Events result={result} />
      {result.rejectedEvents ? <p data-seismic-rejected className="text-xs">{result.rejectedEvents} {result.rejectedEvents === 1 ? 'event' : 'events'} in the answer had no time or no position and {result.rejectedEvents === 1 ? 'was' : 'were'} not read; they are counted in the service's own number.</p> : null}
    </div>
  );
}

export default function SeismicPanel({ load = loadEarthquakes, clock = () => new Date() }) {
  const id = useId();
  const [form, setForm] = useState(() => asForm(DEFAULT_REQUEST));
  const [result, setResult] = useState(null);
  const [refusal, setRefusal] = useState(null);
  const [reading, setReading] = useState(false);
  const runId = useRef(0);
  const controller = useRef(null);
  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));
  const fieldId = (name) => `${id}-${name}`;

  // Each read takes a number; an answer that arrives after a newer read was asked for, or after the panel went away, is dropped, and the older request is cancelled.
  const read = useCallback(async (values) => {
    const mine = runId.current + 1;
    runId.current = mine;
    controller.current?.abort();
    const mineController = new AbortController();
    controller.current = mineController;
    setReading(true);
    setRefusal(null);
    try {
      const answer = await load(values, { signal: mineController.signal, now: clock() });
      if (mine !== runId.current) return;
      if (answer.state === 'REFUSED') {
        setRefusal(answer);
        document.getElementById(`${id}-${answer.field}`)?.focus();
      } else {
        setResult(answer);
      }
    } catch (error) {
      // every newer read, and the panel going away, aborts the controller of the read before it: an aborted read is a read nobody is waiting for
      if (mineController.signal.aborted) return;
      setResult({ state: 'UNAVAILABLE', reason: error?.message ?? 'The earthquakes could not be read.', retrievedAt: clock().toISOString() });
    } finally {
      if (mine === runId.current) setReading(false);
    }
  }, [load, clock, id]);

  useEffect(() => {
    read(asForm(DEFAULT_REQUEST));
    return () => { runId.current += 1; controller.current?.abort(); };
    // read once when the panel opens; the form's own button reads again
  }, []);

  const submit = (event) => { event.preventDefault(); read(form); };
  const errorFor = (name) => (refusal?.field === name ? refusal.message : undefined);
  return (
    <section data-seismic className="space-y-3" aria-labelledby={`${id}-heading`}>
      <h3 id={`${id}-heading`} className="text-lg font-semibold">Earthquakes</h3>
      <p data-seismic-source className="text-xs text-muted-foreground">
        The U.S. Geological Survey earthquake catalogue (FDSN event service, public domain), read in this browser. Reading asks {new URL(USGS_EVENT_BASE).host} for the earthquakes inside
        the circle below: it sends the centre, radius, window and magnitude floor, so the Survey can tell which place you are looking at, and nothing else. Nothing is stored.
      </p>
      <form className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5" onSubmit={submit} aria-label="The earthquakes to read" noValidate>
        <Field id={fieldId('latitude')} label="Centre latitude (°)" error={errorFor('latitude')}>
          <Input id={fieldId('latitude')} inputMode="decimal" value={form.latitude} onChange={set('latitude')} error={errorFor('latitude')} />
        </Field>
        <Field id={fieldId('longitude')} label="Centre longitude (°)" error={errorFor('longitude')}>
          <Input id={fieldId('longitude')} inputMode="decimal" value={form.longitude} onChange={set('longitude')} error={errorFor('longitude')} />
        </Field>
        <Field id={fieldId('radiusKm')} label="Radius (km)" error={errorFor('radiusKm')}>
          <Input id={fieldId('radiusKm')} inputMode="decimal" value={form.radiusKm} onChange={set('radiusKm')} error={errorFor('radiusKm')} />
        </Field>
        <Field id={fieldId('days')} label="Window (days)" error={errorFor('days')}>
          <Input id={fieldId('days')} inputMode="numeric" value={form.days} onChange={set('days')} error={errorFor('days')} />
        </Field>
        <Field id={fieldId('minMagnitude')} label="Magnitude floor" error={errorFor('minMagnitude')}>
          <Select id={fieldId('minMagnitude')} value={form.minMagnitude} onChange={set('minMagnitude')} options={FLOORS} error={errorFor('minMagnitude')} />
        </Field>
        <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-5">
          {/* never disabled while a read is out: a stalled request must not leave the panel with no way to ask again (the new read cancels the old) */}
          <button type="submit" className={button}>{reading ? 'Reading… (read again)' : 'Read the catalogue'}</button>
          <button type="button" className={button} onClick={() => { const next = asForm(DEFAULT_REQUEST); setForm(next); read(next); }}>Puerto Rico and the nearby seas, 7 days, magnitude 2.5 or more</button>
        </div>
      </form>
      <div aria-live="polite" data-seismic-live>
        {reading && !result ? <p className="text-sm">Reading the catalogue…</p> : null}
        {result ? <Result result={result} /> : null}
      </div>
      <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted-foreground" data-seismic-notes>
        {SEISMIC_NOTES.map((note) => <li key={note}>{note}</li>)}
      </ul>
    </section>
  );
}
