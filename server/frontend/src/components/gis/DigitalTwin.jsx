import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { federation } from '@/api/federationClient';
import { PrecisionMarker, SelectedRecord } from '@/components/gis/PropertyMap';
import { terrainSource } from '@/gis/advanced3dSourceRegistry';
import { BASEMAPS, IMAGERY_BASEMAPS } from '@/gis/basemaps';
import { CUDEM_PR, covers, elevationAt, formatElevation } from '@/gis/cudem';
import { GEOID18_PR, GEOID_NOT_APPLIED, formatHeight, geoidBinding, geoidHeight, openGeoid } from '@/gis/geoid';
import {
  TIME_WINDOWS, filterByTime, findingFeatures, geojsonExport, liveCounts,
  panelFrom, timeBounds, timeWindow, usdaExport,
} from '@/gis/digitalTwin';
import { categoryColors, featurePaint, precisionStyle } from '@/gis/propertyMap';
import { useT } from '@/i18n/useT';
import { downloadText } from '@/lib/download';
import { cn } from '@/lib/utils';
import { FederationScrollRegion } from '@pr-federation/react';

// Digital Twin (TWIN-005/150..163, FDX-023/030/031; directive §11). One shared
// state drives four panels: perspective (Cesium on the uniform-datum CUDEM
// terrain), ortho, overhead imagery and details. Selection, camera and the time
// cursor are synchronized; every count says what it counts.
const DigitalTwinPerspective = lazy(() => import('@/components/gis/DigitalTwinPerspective'));
const PropertyMapCanvas = lazy(() => import('@/components/gis/PropertyMapCanvas'));

const INITIAL_VIEW = Object.freeze({ center: [-66.25, 18.2], zoom: 8.6, bearing: 0 });
const PLAY_STEP_DAYS = 30;
const PLAY_INTERVAL_MS = 400;
const LIST_LIMIT = 50;
const button = 'min-h-[36px] rounded-md border border-border px-2 text-xs font-medium hover:bg-muted disabled:opacity-50';
const control = 'min-h-[36px] rounded-md border border-border bg-background px-2 text-xs';

function dateText(ms) {
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : '—';
}

const PANEL_KEY = Object.freeze({
  perspective: 'gis.twin.panel.perspective', ortho: 'gis.twin.panel.ortho', overhead: 'gis.twin.panel.overhead', details: 'gis.twin.panel.details',
});
const WINDOW_KEY = Object.freeze({
  cumulative: 'gis.twin.window.cumulative', year: 'gis.twin.window.year', month: 'gis.twin.window.month',
});

function Panel({ id, maximized, onMaximize, children }) {
  const { t } = useT();
  const label = t(PANEL_KEY[id]);
  const ref = useRef(null);
  const isMax = maximized === id;
  const fullscreenAvailable = typeof document !== 'undefined' && document.fullscreenEnabled;
  return (
    <section
      ref={ref} aria-label={label} data-dt-panel={id} data-maximized={isMax ? 'true' : 'false'}
      className={cn('flex min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-card',
        maximized && !isMax && 'hidden', isMax ? 'col-span-2 h-[720px]' : 'h-[420px]')}
    >
      <header className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <h3 className="text-sm font-semibold">{label}</h3>
        <div className="flex gap-1">
          <button type="button" className={button} aria-pressed={isMax} onClick={() => onMaximize(isMax ? null : id)}>
            {isMax ? t('gis.twin.restore', { label }) : t('gis.twin.maximize', { label })}
          </button>
          {fullscreenAvailable ? (
            <button type="button" className={button} onClick={() => ref.current?.requestFullscreen?.()}>{t('gis.twin.fullscreen')}</button>
          ) : null}
        </div>
      </header>
      <div className="relative min-h-0 flex-1">{children}</div>
    </section>
  );
}

// A REPRESENTATIVE_POINT is a stand-in (a centroid, for example), not where the record is, so a
// height read there says whose position it is.
const STAND_IN_POINT = 'gis.twin.stand_in.point';
const STAND_IN_TERRAIN = 'gis.twin.stand_in.terrain';

// PRVD02 height from CUDEM, and beside it the ellipsoidal height (H + N) when the
// geoid is applied. The two are never mixed: each carries its own datum.
function Elevation({ point, geoid, standIn }) {
  const { t } = useT();
  const standInNote = standIn ? ` ${t(STAND_IN_TERRAIN)}` : '';
  const inside = point && covers([point.lon, point.lat, point.lon, point.lat]);
  const query = useQuery({
    queryKey: ['cudem-elevation', point?.lon, point?.lat],
    queryFn: () => elevationAt(point.lon, point.lat),
    enabled: Boolean(inside),
    staleTime: Infinity,
  });
  let text = t('gis.twin.elevation.select');
  if (point && !inside) text = t('gis.twin.elevation.outside');
  else if (query.isLoading) text = t('gis.twin.elevation.reading');
  else if (query.isError) text = t('gis.interp.error.cudem', { message: query.error?.message });
  else if (point && query.data === null) text = t('gis.twin.elevation.none');
  else if (query.data) text = `${formatElevation(query.data)}${standInNote}`;

  let ellipsoidal = '—';
  if (point && geoid.status === 'loading') ellipsoidal = t('gis.twin.geoid.reading_short');
  else if (point && geoid.status !== 'applied') ellipsoidal = `${GEOID_NOT_APPLIED.ellipsoidal} (${geoid.reason})`;
  else if (point && query.data) {
    const n = geoidHeight(geoid.grid, point.lon, point.lat);
    ellipsoidal = n === null
      ? t('gis.twin.geoid.no_height', { model: GEOID18_PR.model })
      : `${t('gis.twin.geoid.n', { n: n.toFixed(1), model: GEOID18_PR.model, height: formatHeight({ value: query.data.metres + n, datum: 'NAD83(2011) ellipsoidal', source: 'H + N' }) })}${standInNote}`;
  }
  return (
    <>
      <dd data-dt-elevation>{text}</dd>
      <dt className="text-muted-foreground">{t('gis.twin.ellipsoidal')}</dt>
      <dd data-dt-ellipsoidal>{ellipsoidal}</dd>
    </>
  );
}

function GeoidStatus({ geoid }) {
  const { t } = useT();
  const [west, south, east, north] = GEOID18_PR.extent;
  if (geoid.status === 'applied') {
    return (
      <p data-dt-geoid>
        {t('gis.twin.geoid.applied', {
          model: GEOID18_PR.model, provider: GEOID18_PR.provider, resolution: GEOID18_PR.resolution, datum: GEOID18_PR.ellipsoidalDatum, west, east, south, north,
        })} {GEOID18_PR.caveat}
      </p>
    );
  }
  if (geoid.status === 'loading') return <p data-dt-geoid>{t('gis.twin.geoid.reading', { model: GEOID18_PR.model })}</p>;
  if (geoid.status === 'failed') {
    return (
      <p data-dt-geoid role="alert" className="text-destructive">
        {t('gis.twin.geoid.failed', { model: GEOID18_PR.model, reason: geoid.reason })} {GEOID_NOT_APPLIED.caveat}
      </p>
    );
  }
  return <p data-dt-geoid>{t('gis.twin.geoid.not_applied', { reason: geoid.reason })} {GEOID_NOT_APPLIED.caveat}</p>;
}

function DetailsPanel({ selected, point, visible, onSelect, selectedId, tilesRead, terrainError, terrain, geoid, counts, timeRange }) {
  const { t } = useT();
  const standIn = selected?.properties.geometry_precision === 'REPRESENTATIVE_POINT';
  return (
    <FederationScrollRegion label={t('gis.twin.details.label')} axis="y" role="group" className="h-full space-y-3 p-3 text-xs">
      {selected ? <SelectedRecord feature={selected} /> : <p className="text-muted-foreground">{t('gis.twin.details.none')}</p>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted-foreground">{t('gis.property.intel.point')}</dt>
        <dd data-dt-point>{point ? `${point.lat.toFixed(5)}, ${point.lon.toFixed(5)} (WGS84)${standIn ? ` · ${t(STAND_IN_POINT)}` : ''}` : '—'}</dd>
        <dt className="text-muted-foreground">{t('gis.property.prov.elevation')}</dt>
        <Elevation point={point} geoid={geoid} standIn={standIn} />
        <dt className="text-muted-foreground">{t('gis.twin.details.window')}</dt>
        <dd data-dt-window>{timeRange ? t('gis.twin.details.range', { from: dateText(timeRange[0]), to: dateText(timeRange[1]) }) : t('gis.twin.details.no_dated')}</dd>
        <dt className="text-muted-foreground">{t('gis.property.area.records')}</dt>
        <dd data-dt-counts>{t('gis.twin.details.counts', { visible: counts.visible, outside: counts.outside, undated: counts.undated })}</dd>
      </dl>
      <section aria-labelledby="dt-records" data-dt-records>
        <h4 id="dt-records" className="font-semibold">{t('gis.twin.details.shown')}</h4>
        <ul className="max-h-48 space-y-0.5 overflow-y-auto">
          {visible.slice(0, LIST_LIMIT).map((item) => (
            <li key={item.id}>
              <button
                type="button" aria-pressed={item.id === selectedId} data-dt-record={item.id}
                className={cn('flex min-h-[32px] w-full items-center gap-2 rounded px-1 text-left hover:bg-muted', item.id === selectedId && 'bg-muted')}
                onClick={() => onSelect(item.id)}
              >
                <PrecisionMarker marker={precisionStyle(item.properties.geometry_precision)?.marker} />
                <span className="truncate">{item.properties.title} · {item.properties.category}</span>
              </button>
            </li>
          ))}
        </ul>
        {visible.length > LIST_LIMIT ? <p className="text-muted-foreground">{t('gis.twin.details.limit', { shown: LIST_LIMIT, total: visible.length })}</p> : null}
      </section>
      <section aria-labelledby="dt-dem" data-dt-dem-provenance>
        <h4 id="dt-dem" className="font-semibold">{t('gis.twin.dem.heading')}</h4>
        <p>{t('gis.twin.dem.source', { label: CUDEM_PR.label, provider: CUDEM_PR.provider, dataset: CUDEM_PR.datasetId, created: CUDEM_PR.created, published: CUDEM_PR.published, citation: CUDEM_PR.citation })}</p>
        <p>{t('gis.twin.dem.datum', { vertical: CUDEM_PR.verticalDatum, units: CUDEM_PR.verticalUnits, horizontal: CUDEM_PR.horizontalDatum, resolution: CUDEM_PR.resolution })}</p>
        <p data-dt-terrain-status>{terrain?.status === 'READY_FOR_RUNTIME_BINDING' ? t('gis.twin.dem.bound') : t('gis.twin.dem.not_bound', { status: terrain?.status || t('gis.twin.dem.no_source') })}</p>
        <ul className="list-disc pl-4 text-muted-foreground">{CUDEM_PR.heightCaveats.map((line) => <li key={line}>{line}</li>)}</ul>
        <GeoidStatus geoid={geoid} />
        <p data-dt-terrain-tiles>{tilesRead.length ? t('gis.twin.dem.tiles', { tiles: tilesRead.join(', ') }) : t('gis.twin.dem.no_tiles')}</p>
        {terrainError ? <p role="alert" className="text-destructive">{t('gis.twin.dem.error', { message: terrainError })}</p> : null}
      </section>
      <section aria-labelledby="dt-imagery">
        <h4 id="dt-imagery" className="font-semibold">{t('gis.twin.imagery')}</h4>
        <p>{IMAGERY_BASEMAPS.usgsImagery.attribution}. {IMAGERY_BASEMAPS.usgsImagery.note}</p>
      </section>
    </FederationScrollRegion>
  );
}

export default function DigitalTwin() {
  const { t } = useT();
  const [searchParams, setSearchParams] = useSearchParams();
  const maximized = panelFrom(searchParams);
  const [view, setView] = useState(INITIAL_VIEW);
  const [selectedId, setSelectedId] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [windowId, setWindowId] = useState('cumulative');
  const [playing, setPlaying] = useState(false);
  const [showUndated, setShowUndated] = useState(true);
  const [showFindings, setShowFindings] = useState(true);
  const [liveOnly, setLiveOnly] = useState(false);
  const [tilesRead, setTilesRead] = useState([]);
  const [terrainError, setTerrainError] = useState(null);
  const [terrain] = useState(() => terrainSource(CUDEM_PR.sourceId));
  // GEOID18 corrects the 3D heights only when the terrain's datum is the one it relates (geoid.js).
  const binding = useMemo(() => geoidBinding(terrain), [terrain]);
  const geoidQuery = useQuery({
    queryKey: ['geoid18', GEOID18_PR.sourceId], queryFn: () => openGeoid(), enabled: binding.status === 'BOUND', staleTime: Infinity, retry: false,
  });
  let geoid = { status: 'loading', grid: null, reason: null };
  if (binding.status !== 'BOUND') geoid = { status: 'not-bound', grid: null, reason: binding.reason };
  else if (geoidQuery.isError) geoid = { status: 'failed', grid: null, reason: geoidQuery.error?.message || 'unknown error' };
  else if (geoidQuery.data) geoid = { status: 'applied', grid: geoidQuery.data, reason: null };

  const query = useQuery({ queryKey: ['spatial-features', false, null], queryFn: () => federation.spatial.features({}) });
  const data = query.data;
  const all = useMemo(() => data?.features || [], [data]);
  const bounds = useMemo(() => timeBounds(data?.time_extent), [data]);
  const at = cursor ?? bounds?.end ?? null;
  const timeRange = useMemo(() => timeWindow(at, windowId, bounds), [at, windowId, bounds]);
  const findings = useMemo(() => findingFeatures(all), [all]);
  const live = useMemo(() => liveCounts(all), [all]);
  const pool = useMemo(() => all.filter((item) => (showFindings || item.properties.category !== 'finding')
    && (!liveOnly || ['LIVE', 'CURRENT'].includes(item.properties.temporal_state))), [all, showFindings, liveOnly]);
  const timed = useMemo(() => filterByTime(pool, timeRange, { showUndated }), [pool, timeRange, showUndated]);
  const colors = useMemo(() => categoryColors(data?.categories || []), [data]);
  const paint = useMemo(() => featurePaint(colors), [colors]);
  const selected = all.find((item) => item.id === selectedId) || null;
  // Elevation is read for the selected record only, so panning never fetches terrain blocks for a readout.
  const point = selected ? { lon: selected.geometry.coordinates[0], lat: selected.geometry.coordinates[1] } : null;

  useEffect(() => {
    if (!playing || !bounds) return undefined;
    const timer = setInterval(() => {
      setCursor((previous) => {
        const next = (previous ?? bounds.start) + PLAY_STEP_DAYS * 86_400_000;
        if (next >= bounds.end) { setPlaying(false); return bounds.end; }
        return next;
      });
    }, PLAY_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [playing, bounds]);

  function maximize(id) {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (id) next.set('panel', id); else next.delete('panel');
      return next;
    });
  }

  function addTiles(names) {
    setTilesRead((previous) => (names.every((name) => previous.includes(name)) ? previous : [...new Set([...previous, ...names])].sort()));
  }

  function exportContext() {
    return {
      generatedAt: new Date().toISOString(),
      window: timeRange,
      filters: { show_undated: showUndated, show_findings: showFindings, live_or_current_only: liveOnly },
      counts: { visible: timed.visible.length, outside_time_window: timed.outside, undated: timed.undated, loaded: data?.loaded ?? null },
      layers: {
        records: 'Hub store (federation-spatial-features-v1)',
        terrain: terrain?.status === 'READY_FOR_RUNTIME_BINDING' ? CUDEM_PR.sourceId : null,
        geoid: geoid.status === 'applied' ? GEOID18_PR.sourceId : null,
      },
    };
  }

  let findingNote = t('gis.twin.findings.none');
  if (findings.length) findingNote = t(findings.length === 1 ? 'gis.twin.findings.one' : 'gis.twin.findings.other', { n: findings.length });
  let liveNote = t('gis.twin.live.none');
  if (live.LIVE) liveNote = t('gis.twin.live.live', { n: live.LIVE });
  else if (live.CURRENT) liveNote = t('gis.twin.live.current', { n: live.CURRENT });

  const mapPanel = (testId, basemap, label) => (
    <Suspense fallback={<div className="flex h-full items-center justify-center text-sm text-muted-foreground">{t('shared.loading')}</div>}>
      <PropertyMapCanvas
        testId={testId} label={label} basemap={basemap} initialView={INITIAL_VIEW} features={timed.visible} paint={paint}
        outline={null} selectedId={selectedId} intelPoint={null} radiusM={0} focusPoint={null}
        view={view} onViewChange={setView} onSelectFeature={setSelectedId}
      />
    </Suspense>
  );

  return (
    <div className="space-y-3" data-digital-twin>
      <div>
        <h2 className="text-lg font-semibold">{t('gis.twin.heading')}</h2>
        <p className="text-sm text-muted-foreground">{t('gis.twin.blurb')}</p>
      </div>
      {query.isLoading ? <p role="status" className="text-sm text-muted-foreground">{t('gis.twin.loading')}</p> : null}
      {query.isError ? <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{t('gis.records.error', { message: query.error?.message })}</div> : null}
      {data ? (
        <section aria-label={t('gis.twin.controls')} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3 text-xs">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={showFindings} onChange={() => setShowFindings((value) => !value)} />
            {t('gis.twin.findings')} <span data-dt-findings-count className="font-semibold">({findings.length})</span>
          </label>
          <span data-dt-findings-status className="text-muted-foreground">{findingNote}</span>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={liveOnly} onChange={() => setLiveOnly((value) => !value)} />
            {t('gis.twin.live_only')} <span data-dt-live-count className="font-semibold">({live.LIVE + live.CURRENT})</span>
          </label>
          <span data-dt-live-status className="text-muted-foreground">{liveNote}</span>
          {bounds ? (
            <div className="flex flex-wrap items-center gap-2" data-dt-time>
              <button type="button" className={button} onClick={() => setPlaying((value) => !value)} aria-pressed={playing}>{playing ? t('gis.twin.pause') : t('gis.twin.play')}</button>
              <label className="flex items-center gap-1.5">
                {t('gis.twin.time')}
                <input
                  type="range" min={bounds.start} max={bounds.end} step={86_400_000} value={at}
                  aria-valuetext={dateText(at)} onChange={(event) => { setPlaying(false); setCursor(Number(event.target.value)); }}
                />
              </label>
              <span data-dt-cursor>{dateText(at)}</span>
              <label className="flex items-center gap-1.5">
                {t('gis.twin.window')}
                <select className={control} value={windowId} onChange={(event) => setWindowId(event.target.value)}>
                  {TIME_WINDOWS.map((item) => <option key={item.id} value={item.id}>{WINDOW_KEY[item.id] ? t(WINDOW_KEY[item.id]) : item.label}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={showUndated} onChange={() => setShowUndated((value) => !value)} />
                {t('gis.twin.show_undated', { n: timed.undated })}
              </label>
            </div>
          ) : <span className="text-muted-foreground">{t('gis.twin.no_time')}</span>}
          <button type="button" className={button} onClick={() => downloadText('digital-twin.geojson', JSON.stringify(geojsonExport(timed.visible, exportContext()), null, 2), 'application/geo+json')}>{t('gis.twin.export.geojson')}</button>
          <button type="button" className={button} onClick={() => downloadText('digital-twin.usda', usdaExport(timed.visible, { ...exportContext(), origin: { lon: view.center[0], lat: view.center[1] } }), 'model/vnd.usda')}>{t('gis.twin.export.usd')}</button>
        </section>
      ) : null}
      <div className="grid gap-3 lg:grid-cols-2" data-dt-layout={maximized || 'grid'}>
        <Panel id="perspective" maximized={maximized} onMaximize={maximize}>
          {geoid.status === 'loading' ? (
            <div role="status" className="flex h-full items-center justify-center text-sm text-muted-foreground">{t('gis.twin.geoid.before_terrain', { model: GEOID18_PR.model })}</div>
          ) : (
            <Suspense fallback={<div className="flex h-full items-center justify-center text-sm text-muted-foreground">{t('gis.twin.loading_3d')}</div>}>
              <DigitalTwinPerspective
                features={timed.visible} colors={colors} selectedId={selectedId} view={view} onViewChange={setView}
                geoid={geoid.grid} onSelectFeature={setSelectedId} onTerrainTiles={addTiles}
                onTerrainError={(error) => setTerrainError(String(error?.message || error))}
              />
            </Suspense>
          )}
        </Panel>
        <Panel id="ortho" maximized={maximized} onMaximize={maximize}>
          {mapPanel('digital-twin-ortho', BASEMAPS.cartoDark, t('gis.twin.ortho_label'))}
        </Panel>
        <Panel id="overhead" maximized={maximized} onMaximize={maximize}>
          {mapPanel('digital-twin-overhead', IMAGERY_BASEMAPS.usgsImagery, t('gis.twin.overhead_label'))}
        </Panel>
        <Panel id="details" maximized={maximized} onMaximize={maximize}>
          <DetailsPanel
            selected={selected} point={point} visible={timed.visible} onSelect={setSelectedId} selectedId={selectedId}
            tilesRead={tilesRead} terrainError={terrainError} terrain={terrain} geoid={geoid}
            counts={{ visible: timed.visible.length, outside: timed.outside, undated: timed.undated }} timeRange={timeRange}
          />
        </Panel>
      </div>
    </div>
  );
}
