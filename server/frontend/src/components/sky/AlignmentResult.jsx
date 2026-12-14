import React, { useEffect, useMemo, useRef } from 'react';
import { timelineGeometry } from '@/sky/exclusion/alignmentView';
import { Mono } from './fields';

// The other sources on one UTC timeline with the reported window (P6-D, FDX-038): a strip chart, and the same facts as
// tables. A tick is one report, a dashed box a gap the source declared, the shaded band the reported window. Nothing
// is drawn between reports and nothing in a gap: a source with no report in the window is missing data, not a quiet period.
const utc = (text) => String(text).replace('.000Z', 'Z');
const STATE_TEXT = {
  HAS_EVENTS: 'Has reports in the window',
  NO_EVENTS_IN_WINDOW: 'No report in the window: missing data, not a quiet period',
};

function Timeline({ geometry, window }) {
  const { chart, rows, windowBand, xTicks, plotTop, plotBottom } = geometry;
  const right = chart.width - chart.right;
  // On a narrow screen the chart scrolls inside its own region; it opens on the reported window, which is what it is for.
  const scroller = useRef(null);
  useEffect(() => {
    const el = scroller.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    el.scrollLeft = Math.max(0, (((windowBand.x0 + windowBand.x1) / 2) / chart.width) * el.scrollWidth - el.clientWidth / 2);
  }, [windowBand.x0, windowBand.x1, chart.width]);
  const label = `Timeline of ${rows.length} ${rows.length === 1 ? 'source' : 'sources'} on one UTC axis, from ${utc(new Date(geometry.axis.startMs).toISOString())} to ${utc(new Date(geometry.axis.endMs).toISOString())}. `
    + `The shaded band is the reported window, ${utc(window.start.toISOString())} to ${utc(window.end.toISOString())}. Each tick is one report; a dashed box is a gap the source declared. The tables below give the same facts as text.`;
  return (
    <div ref={scroller} className="overflow-x-auto" role="region" aria-label="Timeline of the sources" tabIndex={0}>
      <svg viewBox={geometry.viewBox} role="img" aria-label={label} data-alignment-timeline className="h-auto w-full min-w-[36rem] text-foreground">
        <rect data-alignment-window x={windowBand.x0} y={plotTop} width={windowBand.x1 - windowBand.x0} height={plotBottom - plotTop} fill="currentColor" fillOpacity="0.1" stroke="currentColor" strokeWidth="0.8" strokeDasharray="3 2" />
        <text x={windowBand.x0} y={plotTop - 4} fontSize="8" fill="currentColor">reported window</text>
        {rows.map((row) => {
          const plain = row.ticks.filter((t) => !t.inDeclaredGap);
          const contradicted = row.ticks.filter((t) => t.inDeclaredGap);
          return (
            <g key={row.sourceId} data-alignment-row={row.sourceId}>
              <text x={chart.left - 6} y={row.y} textAnchor="end" dominantBaseline="central" fontSize="9" fill="currentColor"><title>{row.title}</title>{row.label}</text>
              <line x1={chart.left} x2={right} y1={row.y} y2={row.y} stroke="currentColor" strokeWidth="0.3" opacity="0.5" />
              {row.gaps.map((g) => (
                <rect key={`${g.startMs}-${g.endMs}`} data-alignment-gap x={g.x0} y={row.y - 9} width={g.x1 - g.x0} height="18" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1" strokeDasharray="3 2"><title>{`Declared gap: ${g.reason}`}</title></rect>
              ))}
              {plain.length ? <path d={plain.map((t) => `M${t.x} ${row.y - 7}V${row.y + 7}`).join('')} stroke="currentColor" strokeWidth="1.2" fill="none" /> : null}
              {contradicted.length ? <path data-alignment-contradiction d={contradicted.map((t) => `M${t.x} ${row.y - 7}V${row.y + 7}`).join('')} stroke="currentColor" strokeWidth="1.2" fill="none" /> : null}
              {contradicted.map((t) => <circle key={t.ms} cx={t.x} cy={row.y - 10} r="2.2" fill="none" stroke="currentColor" strokeWidth="1" />)}
            </g>
          );
        })}
        <line x1={chart.left} x2={right} y1={plotBottom + 2} y2={plotBottom + 2} stroke="currentColor" strokeWidth="0.8" />
        {xTicks.map((t) => (
          <g key={t.ms}>
            <line x1={t.x} x2={t.x} y1={plotBottom + 2} y2={plotBottom + 6} stroke="currentColor" strokeWidth="0.8" />
            <text x={t.x} y={plotBottom + 17} textAnchor="middle" fontSize="8" fill="currentColor">{t.label}</text>
          </g>
        ))}
        <text x={right} y={plotBottom + 30} textAnchor="end" fontSize="8" fill="currentColor">UTC</text>
      </svg>
    </div>
  );
}

function clockText(source) {
  // The tracks file is the only aircraft_track source (a typed source cannot be one): its own declared offset was applied when the file was read.
  if (source.sensorType === 'aircraft_track') return 'Already on UTC when the file was read: its own declared clock offset is applied there, not again here';
  if (!source.clockOffsetDeclared) return '0 s (not declared: the times are taken as UTC as written)';
  return `${source.clockOffsetSeconds} s, declared${source.clockOffsetBasis ? `: ${source.clockOffsetBasis}` : ' with no basis (an offset of 0)'}`;
}

export default function AlignmentResult({ alignment, coverage, window }) {
  const geometry = useMemo(() => timelineGeometry({ alignment, window }), [alignment, window]);
  const contradictions = geometry.rows.reduce((n, r) => n + r.ticks.filter((t) => t.inDeclaredGap).length, 0);
  return (
    <section data-exclusion-alignment className="space-y-2" aria-labelledby="exclusion-alignment-heading">
      <h5 id="exclusion-alignment-heading" className="text-sm font-semibold">Other sources on one timeline</h5>
      <p className="text-xs text-muted-foreground">
        {alignment.counts.sources} {alignment.counts.sources === 1 ? 'source' : 'sources'}, {alignment.counts.events} reports, {alignment.counts.gaps} declared {alignment.counts.gaps === 1 ? 'gap' : 'gaps'}, all in UTC.
        Reports are placed at their time, not joined: nothing is drawn between them and nothing is estimated in a gap.
      </p>
      <Timeline geometry={geometry} window={window} />
      <p className="text-xs text-muted-foreground" data-alignment-key>
        Shaded band: the reported window. Tick: one report. Dashed box: a gap the source declared.{contradictions ? ` Circle above a tick: a report inside a gap the same source declared (${contradictions}); one of the two is wrong.` : ''}
        {geometry.truncated.length ? ` Not every report is drawn: ${geometry.truncated.map((t) => `${t.sourceId} shows ${t.shown} of ${t.total}`).join('; ')}. The tables and the digest cover all of them.` : ''}
      </p>
      <div className="overflow-x-auto">
        <table data-testid="alignment-coverage" className="w-full min-w-[40rem] border-collapse text-left text-xs">
          <caption className="mb-1 text-left text-xs text-muted-foreground">Which sources have anything to say about the reported window.</caption>
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className="py-1 pr-2 font-semibold">Source</th>
              <th scope="col" className="py-1 pr-2 font-semibold">Reports in the window</th>
              <th scope="col" className="py-1 pr-2 font-semibold">Nearest before</th>
              <th scope="col" className="py-1 pr-2 font-semibold">Nearest after</th>
              <th scope="col" className="py-1 pr-2 font-semibold">Declared gaps in the window</th>
              <th scope="col" className="py-1 font-semibold">State</th>
            </tr>
          </thead>
          <tbody>
            {coverage.map((c) => (
              <tr key={c.sourceId} data-alignment-source={c.sourceId} className="border-b border-border align-top">
                <th scope="row" className="py-1 pr-2 text-left font-semibold">{c.sourceId}</th>
                <td className="py-1 pr-2">{c.eventsInWindow}</td>
                <td className="py-1 pr-2">{c.nearestBefore ? <Mono>{utc(c.nearestBefore)}</Mono> : '—'}</td>
                <td className="py-1 pr-2">{c.nearestAfter ? <Mono>{utc(c.nearestAfter)}</Mono> : '—'}</td>
                <td className="py-1 pr-2">{c.declaredGapsOverlapping.length ? c.declaredGapsOverlapping.map((g) => `${utc(g.startUtc)} to ${utc(g.endUtc)} (${g.reason})`).join('; ') : 'none'}</td>
                <td className="py-1" data-testid="alignment-state">{STATE_TEXT[c.state] ?? c.state}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="overflow-x-auto">
        <table data-testid="alignment-sources" className="w-full min-w-[40rem] border-collapse text-left text-xs">
          <caption className="mb-1 text-left text-xs text-muted-foreground">The sources and their clocks. An offset is what the person declared; it is never worked out from the reports.</caption>
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className="py-1 pr-2 font-semibold">Source</th>
              <th scope="col" className="py-1 pr-2 font-semibold">Reports</th>
              <th scope="col" className="py-1 pr-2 font-semibold">First</th>
              <th scope="col" className="py-1 pr-2 font-semibold">Last</th>
              <th scope="col" className="py-1 font-semibold">Clock offset</th>
            </tr>
          </thead>
          <tbody>
            {alignment.sources.map((s) => (
              <tr key={s.sourceId} className="border-b border-border align-top">
                <th scope="row" className="py-1 pr-2 text-left font-semibold">{s.sourceId}<br /><span className="font-normal text-muted-foreground">{s.sensorType}</span></th>
                <td className="py-1 pr-2">{s.events}</td>
                <td className="py-1 pr-2">{s.first ? <Mono>{utc(s.first)}</Mono> : '—'}</td>
                <td className="py-1 pr-2">{s.last ? <Mono>{utc(s.last)}</Mono> : '—'}</td>
                <td className="py-1">{clockText(s)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {alignment.gaps.length ? (
        <div className="overflow-x-auto">
          <table data-testid="alignment-gaps" className="w-full min-w-[36rem] border-collapse text-left text-xs">
            <caption className="mb-1 text-left text-xs text-muted-foreground">Gaps the sources declared (true UTC; a clock offset does not move them).</caption>
            <thead>
              <tr className="border-b border-border">
                <th scope="col" className="py-1 pr-2 font-semibold">Source</th>
                <th scope="col" className="py-1 pr-2 font-semibold">From</th>
                <th scope="col" className="py-1 pr-2 font-semibold">To</th>
                <th scope="col" className="py-1 font-semibold">Why there is nothing</th>
              </tr>
            </thead>
            <tbody>
              {alignment.gaps.map((g) => (
                <tr key={`${g.sourceId}-${g.startUtc}`} className="border-b border-border align-top">
                  <th scope="row" className="py-1 pr-2 text-left font-semibold">{g.sourceId}</th>
                  <td className="py-1 pr-2"><Mono>{utc(g.startUtc)}</Mono></td>
                  <td className="py-1 pr-2"><Mono>{utc(g.endUtc)}</Mono></td>
                  <td className="py-1">{g.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {alignment.warnings.length ? (
        <div data-alignment-warnings className="rounded-md border border-border p-2 text-xs">
          <p className="font-semibold">Check these ({alignment.warnings.length})</p>
          <ul className="list-disc pl-4">{alignment.warnings.map((w) => <li key={`${w.sourceId}-${w.eventId}`}>{w.message}</li>)}</ul>
        </div>
      ) : null}
      <details data-alignment-notes className="rounded-md border border-border p-2 text-xs">
        <summary className="cursor-pointer text-sm font-semibold">How the sources were aligned</summary>
        {alignment.notes.length ? <ul className="mt-1 list-disc space-y-0.5 pl-4">{alignment.notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
        <ul className="mt-1 list-disc space-y-0.5 pl-4">{alignment.limits.map((l) => <li key={l}>{l}</li>)}</ul>
        <p className="mt-1">The receipt records the sources, their clocks, the gaps, which sources cover the window and a digest of the whole alignment; it does not list every report.</p>
      </details>
    </section>
  );
}
