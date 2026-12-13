import React, { useMemo, useRef, useState } from 'react';
import { EMPTY_LINE_DRAFT, HEIGHT_BASES } from '@/sky/exclusion/lineOfSightForm';
import {
  areaPath, downsampleProfile, polylinePath, profileGeometry,
} from '@/sky/exclusion/lineOfSightView';
import { lineOfSightRecordFileName, lineOfSightRecordJson, runLineOfSight } from '@/sky/exclusion/runLineOfSight';
import {
  Field, Input, Mono, Select,
} from './fields';
import { button } from './format';

// Line of sight over terrain (Phase 6, P6-D; FDX-032): is the straight line between two places clear of the ground, with
// the Earth's curve and a declared refraction coefficient. The terrain is NOAA CUDEM (Puerto Rico), read in this browser.
// Whatever is typed and the result live in this page's memory only: nothing is stored, sent or made a case. The answer is
// the engine's own, over a bare-earth height model, so CLEAR is not "visible". The record is NOT_CERTIFIED.
const metres = (value) => String(Number(value.toFixed(1)));
const km = (value) => `${(value / 1000).toFixed(1)} km`;

function headlineOf(result) {
  if (result.state === 'OBSTRUCTED') {
    const b = result.blockedAt;
    return `The ground rises into the line ${km(b.distanceMetres)} from the first place: there the terrain surface is ${metres(b.terrainMetres)} m and the line, allowing for the Earth's curve, is ${metres(-b.clearanceMetres)} m too low.`;
  }
  if (result.state === 'UNKNOWN') {
    return `No sample with data rose into the line, but ${result.samplesWithoutData} of ${result.samples} samples have no terrain data (the first ${km(result.firstMissingDistanceMetres)} from the first place). That is not clear: the ground there is unknown.`;
  }
  const where = result.closestApproach ? ` at ${km(result.closestApproach.distanceMetres)} from the first place` : '';
  return `No sample of the ground rose into the line. The smallest clearance was ${metres(result.minClearanceMetres)} m${where}. CLEAR is a statement about a bare-earth height model and is not the same as visible: buildings, trees and haze are not in it.`;
}

function Profile({ run }) {
  const geometry = useMemo(() => profileGeometry({ profile: run.profile, result: run.result, resolved: run.resolved }), [run]);
  const { result } = run;
  const label = `Profile of the line between the two places, ${km(result.distanceMetres)}: the line is ${metres(run.resolved.from.heightAboveDatumMetres)} m above the datum at the first place and ${metres(run.resolved.to.heightAboveDatumMetres)} m at the second. Answer: ${result.state}${geometry.blocked ? `, blocked ${km(geometry.blocked.distanceMetres)} from the first place` : ''}.`;
  const rows = useMemo(() => downsampleProfile(run.profile, 60), [run]);
  const g = geometry;
  return (
    <div data-los-chart className="space-y-2">
      <svg viewBox={g.viewBox} role="img" aria-label={label} className="h-auto w-full max-w-[40rem] text-foreground">
        <defs>
          <pattern id="los-nodata-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" stroke="currentColor" strokeWidth="1" opacity="0.5" />
          </pattern>
        </defs>
        <rect x={g.chart.left} y={g.plotTop} width={g.chart.width - g.chart.left - g.chart.right} height={g.plotBottom - g.plotTop} fill="none" stroke="currentColor" strokeWidth="0.6" opacity="0.5" />
        {g.yTicks.map((t) => (
          <g key={`y${t.metres}`}>
            <line x1={g.chart.left} x2={g.chart.width - g.chart.right} y1={t.y} y2={t.y} stroke="currentColor" strokeWidth="0.3" opacity="0.4" strokeDasharray="2 3" />
            <text x={g.chart.left - 6} y={t.y} textAnchor="end" dominantBaseline="central" fontSize="10" fill="currentColor">{t.label}</text>
          </g>
        ))}
        {g.xTicks.map((t) => (
          <g key={`x${t.label}`}>
            <line x1={t.x} x2={t.x} y1={g.plotBottom} y2={g.plotBottom + 4} stroke="currentColor" strokeWidth="0.8" />
            <text x={t.x} y={g.plotBottom + 16} textAnchor="middle" fontSize="10" fill="currentColor">{t.label}</text>
          </g>
        ))}
        <text x={g.chart.left + (g.chart.width - g.chart.left - g.chart.right) / 2} y={g.chart.height - 4} textAnchor="middle" fontSize="10" fill="currentColor">distance from the first place (km)</text>
        <text transform={`translate(11 ${(g.plotTop + g.plotBottom) / 2}) rotate(-90)`} textAnchor="middle" fontSize="10" fill="currentColor">metres above the datum</text>
        {g.noData.map((n) => (
          <rect key={`n${n.x0}`} data-los-nodata x={n.x0} y={g.plotTop} width={Math.max(1, n.x1 - n.x0)} height={g.plotBottom - g.plotTop} fill="url(#los-nodata-hatch)" />
        ))}
        {g.terrainSegments.length ? <path d={areaPath(g.terrainSegments, g.plotBottom)} fill="currentColor" fillOpacity="0.2" stroke="none" /> : null}
        {g.terrainSegments.length ? <path d={polylinePath(g.terrainSegments)} fill="none" stroke="currentColor" strokeWidth="1.2" /> : null}
        {g.obstacleSegments.length ? <path d={polylinePath(g.obstacleSegments)} fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="4 3" /> : null}
        <path d={`M${g.lineXY[0].x} ${g.lineXY[0].y} L${g.lineXY[1].x} ${g.lineXY[1].y}`} fill="none" stroke="currentColor" strokeWidth="2" />
        {g.lineXY.map((p, i) => <circle key={`e${i === 0 ? 'a' : 'b'}`} cx={p.x} cy={p.y} r="3.5" fill="currentColor" />)}
        {g.blocked ? (
          <g data-los-blocked>
            <path d={`M${g.blocked.x - 6} ${g.blocked.y - 6} L${g.blocked.x + 6} ${g.blocked.y + 6} M${g.blocked.x + 6} ${g.blocked.y - 6} L${g.blocked.x - 6} ${g.blocked.y + 6}`} stroke="currentColor" strokeWidth="2.2" fill="none" />
          </g>
        ) : null}
      </svg>
      <p className="text-xs text-muted-foreground">
        Solid line: the straight sight line, a dot at each place. Shaded: the ground. Dashed: the ground raised by the Earth&apos;s curve (refraction allowed for), which is what the line must clear.
        {g.noData.length ? ' Hatched: no terrain data, which is unknown and not clear.' : ''}{g.blocked ? ' A cross marks where the ground rises into the line.' : ''}
      </p>
      <details data-los-table className="rounded-md border border-border p-2 text-xs">
        <summary className="cursor-pointer text-sm font-semibold">The profile as a table ({rows.length} of {run.profile.length} samples)</summary>
        <div className="overflow-x-auto">
          <table className="mt-1 w-full min-w-[30rem] border-collapse text-left">
            <caption className="mb-1 text-left text-muted-foreground">Heights in metres above the datum ({run.terrain.datum}). The sight line, the ground, and the ground raised by the Earth&apos;s curve; clearance is the sight line minus the raised ground.</caption>
            <thead>
              <tr className="border-b border-border">
                <th scope="col" className="py-1 pr-2 font-semibold">From the first place (km)</th>
                <th scope="col" className="py-1 pr-2 font-semibold">Ground (m)</th>
                <th scope="col" className="py-1 pr-2 font-semibold">Ground + curve (m)</th>
                <th scope="col" className="py-1 pr-2 font-semibold">Sight line (m)</th>
                <th scope="col" className="py-1 font-semibold">Clearance (m)</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.distanceMetres} className="border-b border-border">
                  <td className="py-1 pr-2">{(r.distanceMetres / 1000).toFixed(2)}</td>
                  <td className="py-1 pr-2">{r.terrainMetres === null ? 'no data' : r.terrainMetres.toFixed(1)}</td>
                  <td className="py-1 pr-2">{r.terrainMetres === null ? 'no data' : (r.terrainMetres + r.bulgeMetres).toFixed(1)}</td>
                  <td className="py-1 pr-2">{r.lineMetres.toFixed(1)}</td>
                  <td className="py-1">{r.clearanceMetres === null ? 'unknown' : r.clearanceMetres.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

function Places({ run }) {
  const describe = (name, p) => {
    const ground = p.groundMetres === null ? 'no terrain data' : `ground ${metres(p.groundMetres)} m`;
    const height = p.basis === 'AGL'
      ? `height ${metres(p.heightAboveGroundMetres)} m above the ground, which is ${metres(p.heightAboveDatumMetres)} m above the datum`
      : `${metres(p.heightAboveDatumMetres)} m above the datum, as given`;
    return <li key={name}><strong>{name}</strong> {p.lat}, {p.lon}: {ground}; {height}.</li>;
  };
  return (
    <ul data-testid="los-places" className="list-disc space-y-0.5 pl-4 text-xs">
      {describe('First place', run.resolved.from)}
      {describe('Second place', run.resolved.to)}
    </ul>
  );
}

function Result({ run, onDownload }) {
  const { result } = run;
  return (
    <section data-los-result className="space-y-3" aria-labelledby="los-result-heading">
      <h4 id="los-result-heading" className="text-base font-semibold">Result</h4>
      <div role="status" data-los-answer={result.state} className="space-y-1 rounded-md border border-border bg-muted/40 p-3 text-sm">
        <p className="text-base font-bold" data-testid="los-state">{result.state}</p>
        <p data-testid="los-headline">{headlineOf(result)}</p>
      </div>
      <dl data-testid="los-facts" className="grid grid-cols-[max-content_1fr] gap-x-3 gap-y-0.5 text-xs">
        <dt className="font-semibold">Distance</dt><dd>{km(result.distanceMetres)}</dd>
        <dt className="font-semibold">Azimuth from the first place</dt><dd>{result.azimuth.toFixed(1)}° from true north</dd>
        <dt className="font-semibold">Smallest clearance</dt>
        <dd>{result.minClearanceMetres === null ? 'none: no sample had terrain data' : `${metres(result.minClearanceMetres)} m at ${km(result.closestApproach.distanceMetres)}`}</dd>
        <dt className="font-semibold">Samples</dt><dd>{result.samples} along the line, every {metres(result.parameters.stepMetres)} m or so ({result.samplesWithoutData} without terrain data)</dd>
        <dt className="font-semibold">Refraction coefficient</dt><dd>{result.parameters.refractionK}</dd>
      </dl>
      <Places run={run} />
      <p data-testid="los-terrain" className="text-xs text-muted-foreground">Terrain: {run.terrain.label}; datum {run.terrain.datum}{run.terrain.tilesRead.length ? `; ${run.terrain.tilesRead.length} tiles read` : ''}.</p>
      <Profile run={run} />
      {run.notes.length ? <ul className="list-disc pl-4 text-xs">{run.notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
      <div className="space-y-1 text-xs">
        <h5 className="text-sm font-semibold">What this check cannot say</h5>
        <ul data-testid="los-limits" className="list-disc space-y-0.5 pl-4">
          {run.record.limits.map((l) => <li key={l}>{l}</li>)}
        </ul>
      </div>
      <div className="space-y-1 rounded-md border border-border p-3 text-xs">
        <button type="button" className={button} onClick={onDownload}>Download the record (JSON)</button>
        <p>File <Mono>{lineOfSightRecordFileName(run.record)}</Mono>. SHA-256 of the record body: <Mono data-testid="los-digest">{run.record.contentDigest ?? 'not computed (no secure context)'}</Mono>.</p>
        <p className="text-muted-foreground">{run.record.certification.status}: {run.record.certification.meaning} {run.record.privacy}</p>
      </div>
    </section>
  );
}

export default function LineOfSightPanel({ observer }) {
  const [draft, setDraft] = useState(EMPTY_LINE_DRAFT);
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState(null);
  const [run, setRun] = useState(null);
  // A run is a network read that can finish after the form was cleared or another run was started. Each run takes a number;
  // clearing or starting another run moves the counter on, and a run whose number is no longer current is dropped.
  const runId = useRef(0);

  const set = (key) => (event) => setDraft((previous) => ({ ...previous, [key]: event.target.value }));
  const errorFor = (key) => (error && error.field === key ? error.message : undefined);

  const onRun = async (event) => {
    event.preventDefault();
    const mine = ++runId.current;
    setStatus('running');
    setError(null);
    try {
      const result = await runLineOfSight({ draft });
      if (mine !== runId.current) return;
      if (!result.ok) {
        setError({ field: result.field, message: result.message });
        setRun(null);
        setStatus('idle');
        if (result.field) setTimeout(() => document.getElementById(`los-${result.field}`)?.focus(), 0);
        return;
      }
      setRun(result);
      setStatus('done');
    } catch (e) {
      if (mine !== runId.current) return;
      setError({ field: null, message: `The check could not be completed: ${e.message}` });
      setRun(null);
      setStatus('idle');
    }
  };

  const download = () => {
    const blob = new Blob([lineOfSightRecordJson(run.record)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = lineOfSightRecordFileName(run.record);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const clear = () => {
    runId.current += 1;
    setDraft(EMPTY_LINE_DRAFT);
    setError(null);
    setRun(null);
    setStatus('idle');
  };

  const place = (prefix, title) => (
    <fieldset className="space-y-2 rounded-xl border border-border p-3">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field id={`los-${prefix}Lat`} label={`${title}: latitude (° north)`} error={errorFor(`${prefix}Lat`)}><Input id={`los-${prefix}Lat`} inputMode="decimal" value={draft[`${prefix}Lat`]} onChange={set(`${prefix}Lat`)} error={errorFor(`${prefix}Lat`)} /></Field>
        <Field id={`los-${prefix}Lon`} label={`${title}: longitude (° east)`} error={errorFor(`${prefix}Lon`)}><Input id={`los-${prefix}Lon`} inputMode="decimal" value={draft[`${prefix}Lon`]} onChange={set(`${prefix}Lon`)} error={errorFor(`${prefix}Lon`)} /></Field>
        <Field id={`los-${prefix}Height`} label={`${title}: height (m)`} error={errorFor(`${prefix}Height`)} hint="Of the eye, the camera or the object, whichever is at this place"><Input id={`los-${prefix}Height`} inputMode="decimal" value={draft[`${prefix}Height`]} onChange={set(`${prefix}Height`)} error={errorFor(`${prefix}Height`)} hint /></Field>
        <Field id={`los-${prefix}Basis`} label={`${title}: height measured from`} error={errorFor(`${prefix}Basis`)}><Select id={`los-${prefix}Basis`} options={HEIGHT_BASES} value={draft[`${prefix}Basis`]} onChange={set(`${prefix}Basis`)} error={errorFor(`${prefix}Basis`)} /></Field>
      </div>
    </fieldset>
  );

  return (
    <section className="space-y-3" aria-labelledby="sky-los" data-sky-los>
      <h3 id="sky-los" className="text-base font-semibold">Line of sight over terrain</h3>
      <p data-los-note className="text-xs text-muted-foreground">
        Is the straight line between two places clear of the ground? This reads NOAA CUDEM elevation (Puerto Rico only) in this browser and checks the line with the Earth&apos;s
        curve and a refraction coefficient you can change. Bare earth: buildings and trees are not in it, so CLEAR here is not the same as visible, and a place with no data is
        UNKNOWN, never clear. Nothing you type here is stored, sent anywhere or made a case: it stays in this page until you leave it. The result is not certified.
      </p>
      <form className="space-y-4" onSubmit={onRun} aria-label="Line of sight" noValidate>
        <button type="button" className={button} onClick={() => setDraft((d) => ({ ...d, fromLat: String(observer.lat), fromLon: String(observer.lon) }))}>Start the first place from the observer above</button>
        <p className="text-xs text-muted-foreground">Fills the latitude and longitude only. The height is not copied: say what it is measured from.</p>
        {place('from', 'First place')}
        {place('to', 'Second place')}
        <fieldset className="space-y-2 rounded-xl border border-border p-3">
          <legend className="px-1 text-sm font-semibold">Settings</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <Field id="los-refractionK" label="Refraction coefficient" error={errorFor('refractionK')} hint="0.13 is the standard; 0 is no refraction"><Input id="los-refractionK" inputMode="decimal" value={draft.refractionK} onChange={set('refractionK')} error={errorFor('refractionK')} hint /></Field>
            <Field id="los-stepMetres" label="Step along the line (m)" error={errorFor('stepMetres')} hint="A ridge narrower than the step can be missed"><Input id="los-stepMetres" inputMode="decimal" value={draft.stepMetres} onChange={set('stepMetres')} error={errorFor('stepMetres')} hint /></Field>
          </div>
        </fieldset>
        {error && !error.field ? <p role="alert" data-los-error className="rounded-md border border-destructive/40 bg-destructive/5 p-2 text-sm text-destructive">{error.message}</p> : null}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={button} disabled={status === 'running'}>{status === 'running' ? 'Checking…' : 'Check the line'}</button>
          <button type="button" className={button} onClick={clear}>Clear everything</button>
        </div>
      </form>
      {run ? <Result run={run} onDownload={download} /> : null}
    </section>
  );
}
