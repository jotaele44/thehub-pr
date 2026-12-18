import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { INSTRUMENT_TEXT, filterStations, providerOptions } from '@/environment/stations';
import { qualityOf } from '@/environment/quality';
import {
  availabilityText, availabilityWord, elevationText, flagText, positionText, stationCountText, timeZoneText,
} from '@/environment/registryView';
import { providerText, stationLabel } from '@/environment/weatherView';
import { Field, Input, Select, button } from './fields';

// P7-C (FDX-042 and FDX-044): the stations the National Weather Service lists for Puerto Rico, as it lists them, and an on-demand check of one station's latest report.
// The list is the one the weather panel has already read, so the registry asks for nothing. A filter is applied here and sends nothing. A check is one request, made when its
// button is pressed (never polled, nothing stored), and shows flags that are screening rules of this page: what the service itself says, what neither source gives, how old
// the report is, and a dew point that cannot be right, each with how it was decided. What no source says (a station's instruments, whether its sensors are calibrated) is
// said not to be covered, never left blank.
const FIND_HINT = 'By identifier or name. Nothing is sent: the list is filtered in this browser.';
const NOT_A_VERIFICATION = 'Flags are screening rules of this page, not findings about an instrument, and a flag that is not raised is not a verification.';

function Flags({ check }) {
  return (
    <ul className="space-y-2">
      {check.quality.flags.map((f) => {
        const w = flagText(f);
        return (
          <li key={f.key} data-registry-flag={f.key} data-flag-status={f.status} className="rounded-md border border-border p-2 text-sm">
            <p><span className="font-semibold">{w.title}</span>: {w.state}.</p>
            <p>{w.text}</p>
            <details className="text-xs text-muted-foreground">
              <summary className="cursor-pointer">How this is decided</summary>
              <p className="mt-1">{w.method}</p>
            </details>
          </li>
        );
      })}
    </ul>
  );
}

function Check({ id, station, check }) {
  return (
    <section data-registry-check={id} className="space-y-2 rounded-md border border-border p-3" aria-label={`Check of ${stationLabel(station)}`}>
      <h4 className="text-sm font-semibold">Check of {stationLabel(station)}</h4>
      {check.status === 'reading' ? <p className="text-sm">Reading the latest report…</p> : (
        <>
          <p className="text-sm">{availabilityText(check.quality, check.result)}</p>
          <Flags check={check} />
          <p className="text-xs text-muted-foreground">{NOT_A_VERIFICATION}</p>
        </>
      )}
    </section>
  );
}

export default function StationRegistry({ list, loadReport, clock = () => new Date() }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [provider, setProvider] = useState('');
  const [checks, setChecks] = useState({});
  const [order, setOrder] = useState([]);
  const runs = useRef({});
  const controllers = useRef({});

  // Each check of a station takes a number; an answer that arrives after a newer check of that station, after the checks were cleared or after the registry went away is
  // dropped (a read that was cancelled fails, and that failure is dropped the same way), and the older request is cancelled.
  const cancelAll = useCallback(() => {
    for (const key of Object.keys(runs.current)) runs.current[key] += 1;
    for (const controller of Object.values(controllers.current)) controller.abort();
    controllers.current = {};
  }, []);
  useEffect(() => cancelAll, [cancelAll]);

  const check = useCallback(async (stationId) => {
    const mine = (runs.current[stationId] ?? 0) + 1;
    runs.current[stationId] = mine;
    controllers.current[stationId]?.abort();
    const controller = new AbortController();
    controllers.current[stationId] = controller;
    setChecks((c) => ({ ...c, [stationId]: { status: 'reading' } }));
    setOrder((o) => (o.includes(stationId) ? o : [...o, stationId]));
    let result;
    try {
      result = await loadReport(stationId, { signal: controller.signal, now: clock() });
    } catch (error) {
      result = { state: 'UNAVAILABLE', reason: error?.message ?? 'The report could not be read.', observation: null, assessment: null };
    }
    if (mine !== runs.current[stationId]) return;
    setChecks((c) => ({ ...c, [stationId]: { status: 'done', result, quality: qualityOf(result) } }));
  }, [loadReport, clock]);

  const clear = () => { cancelAll(); setChecks({}); setOrder([]); };

  const stations = list?.stations ?? null;
  const shown = useMemo(() => filterStations(stations, { text, provider }), [stations, text, provider]);
  const options = useMemo(() => providerOptions(stations), [stations]);
  if (!stations) return null;
  const partial = list.state !== 'OK';
  const optionLabel = (o) => `${o.label} (${o.count}${partial ? ' of those retrieved' : ''})`;
  const byId = new Map(stations.map((s) => [s.id, s]));

  return (
    <section data-station-registry className="rounded-md border border-border p-2" aria-labelledby={`${id}-toggle`}>
      <h4 className="text-sm font-semibold">
        <button
          type="button" id={`${id}-toggle`} data-registry-toggle aria-expanded={open} aria-controls={`${id}-body`}
          className="min-h-[44px] w-full text-left hover:underline" onClick={() => setOpen((o) => !o)}
        >
          Station registry ({partial ? `the first ${stations.length} listed` : `${stations.length} listed`})
        </button>
      </h4>
      <div id={`${id}-body`} hidden={!open}>
        {open ? (
          <div className="mt-2 space-y-3">
            <p data-registry-about className="text-xs text-muted-foreground">
              These are the stations the National Weather Service lists for Puerto Rico, as it lists them: the list is the one read above, so the registry asks for nothing more.
              Instruments are not covered by any source read, and whether a station is reporting is not in the list. A check reads the latest report of one station: one request,
              made when you press its button, and it shows the flags below. Nothing is polled and nothing is stored. {NOT_A_VERIFICATION}
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Field id={`${id}-text`} label="Find a station" hint={FIND_HINT}>
                <Input id={`${id}-text`} type="search" value={text} onChange={(event) => setText(event.target.value)} hint={FIND_HINT} />
              </Field>
              <Field id={`${id}-provider`} label="Provider">
                <Select id={`${id}-provider`} value={provider} onChange={(event) => setProvider(event.target.value)} options={options.map((o) => [o.value, optionLabel(o)])} />
              </Field>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <p data-registry-count aria-live="polite" className="text-sm">{stationCountText(list, shown.length)}</p>
              {order.length ? <button type="button" className={button} onClick={clear}>Clear the checks</button> : null}
            </div>
            {shown.length === 0 ? <p data-registry-none className="text-sm">No station matches.</p> : null}
            <div className="overflow-x-auto">
              <table data-registry-table className="w-full text-left text-xs">
                <caption className="pb-1 text-left text-xs text-muted-foreground">Stations of Puerto Rico as the Weather Service lists them</caption>
                <thead>
                  <tr className="border-b border-border">
                    {['Station', 'Provider', 'Position', 'Elevation', 'Time zone', 'Instrument', 'Availability', 'Quality'].map((h) => <th key={h} scope="col" className="pr-2 font-semibold">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((s) => (
                    <tr key={s.id} data-registry-row={s.id} className="border-b border-border align-top">
                      <th scope="row" className="pr-2 text-left font-normal">{stationLabel(s)}</th>
                      <td className="pr-2">{providerText(s.provider)}</td>
                      <td className="pr-2">{positionText(s)}</td>
                      <td className="pr-2">{elevationText(s)}</td>
                      <td className="pr-2">{timeZoneText(s)}</td>
                      <td data-registry-instrument className="pr-2">{INSTRUMENT_TEXT}</td>
                      <td data-registry-availability className="pr-2">{availabilityWord(checks[s.id])}</td>
                      <td>
                        {/* never disabled while a read is out: a stalled request must not leave the station with no way to ask again (the new check cancels the old) */}
                        <button type="button" className={button} aria-label={`Check ${s.id}`} onClick={() => check(s.id)}>Check</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div data-registry-checks aria-live="polite" className="space-y-3">
              {order.map((stationId) => (checks[stationId] && byId.get(stationId) ? <Check key={stationId} id={stationId} station={byId.get(stationId)} check={checks[stationId]} /> : null))}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
