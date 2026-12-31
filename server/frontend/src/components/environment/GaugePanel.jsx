import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { DAILY_DAYS, GAUGE_NOTES, OGC_BASE, PARAMETERS, REPORTING_HOURS, loadGauges } from '@/environment/gauges';
import {
  PARAMETER_OPTIONS, SORT_OPTIONS, STATE_OPTIONS, approvalNote, approvalText, countText, dailyParts, filterCountText, filterRows, gaugeName, otherSeriesText, positionText, readingParts,
  readsNotes, sortRows, stateWord, unavailableText,
} from '@/environment/gaugesView';
import { utcText } from '@/environment/seismicView';
import { Field, Input, Select, button } from './fields';

// P7-F (FDX-046, in part): the stream and lake gauges the U.S. Geological Survey lists for Puerto Rico, read when the person presses the button (never on opening, never polled).
// Each row is one gauge and one parameter, with its latest reading and the newest daily mean it has, which are different statistics and are never combined into one number. Every
// value carries the Survey's own approval label and qualifier codes, a value the service leaves empty is "no value" and never 0, and a read that fails shows no row and no
// count, because a failed read is not "0 gauges reporting". "Reporting" and "silent" are a screening rule of this page, not a finding about a gauge.
const FIND_HINT = 'By name or identifier. Nothing is sent: the rows are filtered in this browser.';
const badge = 'rounded border border-border px-1 text-xs font-medium';

// The service's own label, on every value. An approval the page does not know says so, and says it is not treated as approved.
function Approval({ item }) {
  return (
    <>
      <span data-gauge-approval data-approval={item.approval} className={badge}>{approvalText(item)}</span>
      {item.approval === 'UNKNOWN' ? <span className="ml-1 text-xs text-muted-foreground">{approvalNote(item)}</span> : null}
    </>
  );
}

function Latest({ row }) {
  const parts = readingParts(row);
  if (!parts) return <p>no latest reading</p>;
  const r = row.instantaneous;
  const others = otherSeriesText(row);
  return (
    <div className="space-y-0.5">
      <p className="font-semibold">{parts.value}</p>
      <p>{parts.time}</p>
      <p><Approval item={r} /> <span className="text-muted-foreground">{parts.qualifier}</span></p>
      {others.length ? (
        <div data-gauge-other-series className="text-xs text-muted-foreground">
          <p>{others.length === 1 ? 'Another series of this gauge and parameter:' : 'Other series of this gauge and parameter:'}</p>
          <ul className="list-disc pl-4">{others.map((text) => <li key={text}>{text}</li>)}</ul>
        </div>
      ) : null}
    </div>
  );
}

function Daily({ row, dailyRead }) {
  const parts = dailyParts(row, dailyRead);
  if (parts.note) return <p>{parts.note}</p>;
  return (
    <div className="space-y-0.5">
      <p className="font-semibold">{parts.value}</p>
      <p>{parts.date}</p>
      <p><Approval item={row.daily} /> <span className="text-muted-foreground">{parts.qualifier}</span></p>
    </div>
  );
}

function Table({ shown, dailyRead }) {
  return (
    <div className="overflow-x-auto">
      <table data-gauges-table className="w-full text-left text-xs">
        <caption className="pb-1 text-left text-xs text-muted-foreground">Gauges of Puerto Rico as the Survey lists them, one row for each gauge and parameter</caption>
        <thead>
          <tr className="border-b border-border">
            {['Gauge', 'Parameter', 'Latest reading', 'Daily mean (a different statistic)', 'State'].map((h) => <th key={h} scope="col" className="pr-2 font-semibold">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr
              key={`${r.id}-${r.code}`} data-gauge-row={`${r.id}-${r.code}`} data-gauge-state={r.state}
              data-gauge-time={r.instantaneous ? new Date(r.instantaneous.timeMs).toISOString() : undefined} className="border-b border-border align-top"
            >
              <th scope="row" data-gauge-cell="gauge" className="pr-2 text-left font-normal">
                <span className="block font-medium">{gaugeName(r)}</span>
                <span className="block text-muted-foreground">{r.id} · {r.siteType ?? 'type not given'} · {positionText(r)}</span>
              </th>
              <td data-gauge-cell="parameter" className="pr-2">{r.label} ({r.shortUnit})</td>
              <td data-gauge-cell="latest" className="pr-2"><Latest row={r} /></td>
              <td data-gauge-cell="daily" className="pr-2"><Daily row={r} dailyRead={dailyRead} /></td>
              <td data-gauge-cell="state">{stateWord(r.state)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Result({ result, id }) {
  const [text, setText] = useState('');
  const [code, setCode] = useState('');
  const [state, setState] = useState('');
  const [order, setOrder] = useState('name');
  const fieldId = (name) => `${id}-${name}`;
  const shown = useMemo(() => (result.rows ? sortRows(filterRows(result.rows, { text, code, state }), order) : []), [result.rows, text, code, state, order]);

  if (result.state === 'UNAVAILABLE') {
    const t = unavailableText(result);
    return (
      <div data-gauges-unavailable role="alert" className="space-y-1 rounded-md border border-border bg-muted/40 p-3 text-sm">
        <p className="font-semibold">{t.title}</p>
        <p>{t.reason}</p>
        <p>{t.note} Attempted {utcText(Date.parse(result.retrievedAt))}.</p>
      </div>
    );
  }
  const count = countText(result);
  const notes = readsNotes(result);
  return (
    <div data-gauges-result data-gauges-state={result.state} className="space-y-3">
      <div role="status" className="space-y-1 rounded-md border border-border bg-muted/40 p-3">
        <p data-gauges-count className="text-base font-bold">{count.headline}</p>
        {count.detail ? <p data-gauges-detail className="text-sm">{count.detail}</p> : null}
        <p data-gauges-read className="text-xs text-muted-foreground">
          Read from the U.S. Geological Survey at {utcText(Date.parse(result.retrievedAt))}; the daily means are those of the last {DAILY_DAYS} days. A value from the last {REPORTING_HOURS} h
          is a screening rule of this page, not a finding about a gauge.
        </p>
        {notes.length ? (
          <ul data-gauges-read-notes className="list-disc space-y-0.5 pl-4 text-sm font-medium">
            {notes.map((n) => <li key={n.key} data-gauges-read-note={n.key}>{n.text}</li>)}
          </ul>
        ) : null}
      </div>
      {result.rows.length ? (
        <>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <Field id={fieldId('text')} label="Find a gauge" hint={FIND_HINT}>
              <Input id={fieldId('text')} type="search" value={text} onChange={(event) => setText(event.target.value)} hint={FIND_HINT} />
            </Field>
            <Field id={fieldId('code')} label="Parameter">
              <Select id={fieldId('code')} value={code} onChange={(event) => setCode(event.target.value)} options={PARAMETER_OPTIONS} />
            </Field>
            <Field id={fieldId('state')} label="State">
              <Select id={fieldId('state')} value={state} onChange={(event) => setState(event.target.value)} options={STATE_OPTIONS} />
            </Field>
            <Field id={fieldId('order')} label="Order">
              <Select id={fieldId('order')} value={order} onChange={(event) => setOrder(event.target.value)} options={SORT_OPTIONS} />
            </Field>
          </div>
          <p data-gauges-shown aria-live="polite" className="text-sm">{filterCountText(shown.length, result.rows.length)}</p>
          {shown.length ? <Table shown={shown} dailyRead={result.reads.daily} /> : null}
        </>
      ) : null}
    </div>
  );
}

export default function GaugePanel({ load = loadGauges, clock = () => new Date() }) {
  const id = useId();
  const [result, setResult] = useState(null);
  const [reading, setReading] = useState(false);
  const runId = useRef(0);
  const controller = useRef(null);

  // Each read takes a number; an answer that arrives after a newer read was asked for, or after the panel went away, is dropped, and the older request is cancelled.
  const read = useCallback(async () => {
    const mine = runId.current + 1;
    runId.current = mine;
    controller.current?.abort();
    const mineController = new AbortController();
    controller.current = mineController;
    setReading(true);
    try {
      const answer = await load({ now: clock(), signal: mineController.signal });
      if (mine !== runId.current) return;
      setResult(answer);
    } catch (error) {
      // every newer read, and the panel going away, aborts the controller of the read before it: an aborted read is a read nobody is waiting for
      if (mineController.signal.aborted) return;
      const reason = error?.message || 'The gauges could not be read.';
      setResult({ state: 'UNAVAILABLE', reason, retrievedAt: clock().toISOString(), rows: null, counts: null, reads: { latest: { state: 'UNAVAILABLE', reason } } });
    } finally {
      if (mine === runId.current) setReading(false);
    }
  }, [load, clock]);

  useEffect(() => () => { runId.current += 1; controller.current?.abort(); }, []);

  return (
    <section data-gauges className="space-y-3" aria-labelledby={`${id}-heading`}>
      <h3 id={`${id}-heading`} className="text-lg font-semibold">Stream and lake gauges</h3>
      <p data-gauges-source className="text-xs text-muted-foreground">
        The U.S. Geological Survey Water Data API (public domain), read in this browser. Pressing the button makes three requests to {new URL(OGC_BASE).host}: the latest readings of
        the gauges in a fixed box around Puerto Rico, their daily means for the last {DAILY_DAYS} days, and their names. It sends the box, the two parameter codes
        ({PARAMETERS.map((p) => `${p.code}, ${p.label.toLowerCase()}`).join(', and ')}), the first day of the window and the identifiers of the gauges the first answer listed, and nothing else. No key, account or cookie is used. As with any
        web request, the Survey’s servers see your network address. Nothing is stored, and nothing is read again until you press the button.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {/* never disabled while a read is out: a stalled request must not leave the panel with no way to ask again (the new read cancels the old) */}
        <button type="button" className={button} onClick={read}>{reading ? 'Reading… (read again)' : 'Read the gauges'}</button>
      </div>
      <div aria-live="polite" data-gauges-live>
        {reading && !result ? <p className="text-sm">Reading the gauges…</p> : null}
        {result ? <Result result={result} id={id} /> : null}
      </div>
      <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted-foreground" data-gauges-notes>
        {GAUGE_NOTES.map((note) => <li key={note}>{note}</li>)}
      </ul>
    </section>
  );
}
