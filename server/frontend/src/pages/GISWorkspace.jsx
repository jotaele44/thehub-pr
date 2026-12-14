import React, { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Database, Globe2, HardDrive, Image as ImageIcon, Layers, Map as MapIcon, RefreshCw, ShieldCheck, Upload } from 'lucide-react';
import { ingestGeoJSONFile } from '@/gis/ingestGeoJSON';
import { acquireOnlineSource, acquireRasterAsset } from '@/gis/acquisitionFacade';
import { BASEMAPS } from '@/gis/basemaps';
import { compareRendererEquivalence, createCanonicalMapState, switchRenderMode } from '@/gis/contracts';
import { initialMapState } from '@/gis/deepLinkView';
import GisViewSwitch, { gisViewFrom } from '@/components/gis/GisViewSwitch';
import DigitalTwin from '@/components/gis/DigitalTwin';
import AoiComparison from '@/components/gis/AoiComparison';
import InterpretiveLayers from '@/components/gis/InterpretiveLayers';
import PropertyMap from '@/components/gis/PropertyMap';
import { buildRasterPreview } from '@/gis/rasterPreview';
import RendererSurface from '@/gis/renderers/RendererSurface';
import { canonicalViewToMapLibre } from '@/gis/rendererView';
import { GEOSPATIAL_PROVIDERS, GIS_RUNTIME_RESPONSIBILITIES, ONLINE_SOURCE_CATALOG, listOnlineSourceDefinitions } from '@/gis/sourceRegistry';
import { parseMapView } from '@/lib/deepLinks';
import { useT } from '@/i18n/useT';

const INITIAL_STATE = createCanonicalMapState({ mode: '2d', view: { center: { lon: -66.4, lat: 18.22 }, groundResolutionM: 1000, bearing: 0, requestedPitch: 0 } });
const DEFAULT_PROVIDER_ID = 'pr-sige';
const DEFAULT_SOURCE_ID = 'pr-sige-municipios';

const VIEW_BLURB = {
  'aoi-comparison': 'gis.ws.blurb.aoi',
  'interpretive-layers': 'gis.ws.blurb.interpretive',
  'digital-twin': 'gis.ws.blurb.twin',
  'property-map': 'gis.ws.blurb.property',
  workbench: 'gis.ws.blurb.workbench',
};

function statusLabel(source, t) {
  if (source.runtimeStatus === 'IMPLEMENTED') return t('gis.ws.status.implemented', { detail: source.certification });
  if (source.runtimeStatus.startsWith('SUPERSEDED')) return t('gis.ws.status.superseded', { detail: source.runtimeStatus });
  return t('gis.ws.status.registry', { detail: source.runtimeStatus });
}

function firstRasterAsset(candidate) {
  const entries = Object.entries(candidate.assets || {});
  return entries.find(([, asset]) => asset?.href && (/tiff?/i.test(asset.type || '') || /\.tiff?(?:$|\?)/i.test(asset.href))) || entries.find(([, asset]) => asset?.href) || null;
}

export default function GISWorkspace() {
  const { t } = useT();
  const [layer, setLayer] = useState(null);
  const [discovery, setDiscovery] = useState(null);
  const [error, setError] = useState(null);
  const [renderNotice, setRenderNotice] = useState(null);
  const [rasterPreview, setRasterPreview] = useState(null);
  const [basemapId, setBasemapId] = useState('cartoDark');
  const [searchParams, setSearchParams] = useSearchParams();
  const view = gisViewFrom(searchParams);
  const [deepLink] = useState(() => initialMapState(searchParams, INITIAL_STATE));
  const [linkedPoint] = useState(() => {
    const linked = parseMapView(searchParams);
    return linked ? { lat: linked.lat, lon: linked.lon } : null;
  });
  const [mapState, setMapState] = useState(deepLink.state);
  const [lastEquivalence, setLastEquivalence] = useState(null);
  const [acquisitionMode, setAcquisitionMode] = useState('device');
  const [onlineProviderId, setOnlineProviderId] = useState(DEFAULT_PROVIDER_ID);
  const [onlineSourceId, setOnlineSourceId] = useState(DEFAULT_SOURCE_ID);
  const [fetching, setFetching] = useState(false);
  const [bboxText, setBboxText] = useState('-67.4,17.8,-65.2,18.6');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const basemap = BASEMAPS[basemapId];
  const providerSources = useMemo(() => listOnlineSourceDefinitions(onlineProviderId), [onlineProviderId]);
  const selectedOnlineSource = ONLINE_SOURCE_CATALOG.find((item) => item.sourceId === onlineSourceId) || providerSources[0] || null;

  const canonicalState = useMemo(() => {
    const provenanceRefs = [];
    if (layer?.manifest?.byteSha256) provenanceRefs.push(`layer-sha256:${layer.manifest.byteSha256}`);
    if (layer?.snapshotSha256) provenanceRefs.push(`source-snapshot-sha256:${layer.snapshotSha256}`);
    if (layer?.queryReceiptSha256) provenanceRefs.push(`query-receipt-sha256:${layer.queryReceiptSha256}`);
    if (discovery?.snapshotSha256) provenanceRefs.push(`discovery-snapshot-sha256:${discovery.snapshotSha256}`);
    const rendered = Boolean(layer?.geojson || rasterPreview);
    const activeLayerIds = rendered && layer?.manifest?.layerId ? [layer.manifest.layerId] : [];
    return createCanonicalMapState({
      ...mapState,
      activeLayerIds,
      layerState: rendered ? { [layer.manifest.layerId]: { visible: true, opacity: rasterPreview ? 0.72 : 1 } } : {},
      provenanceRefs,
    });
  }, [layer, discovery, rasterPreview, mapState]);

  function clearRenderedData() {
    setLayer(null);
    setRasterPreview(null);
    setRenderNotice(null);
  }

  async function onUpload(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);
    setDiscovery(null);
    setRasterPreview(null);
    setRenderNotice(null);
    try {
      setLayer(await ingestGeoJSONFile(file));
    } catch (ingestError) {
      setLayer(null);
      setError(ingestError.message);
    } finally {
      event.target.value = '';
    }
  }

  function onProviderChange(event) {
    const nextProviderId = event.target.value;
    const nextSources = listOnlineSourceDefinitions(nextProviderId);
    setOnlineProviderId(nextProviderId);
    setOnlineSourceId(nextSources[0]?.sourceId || '');
    setDiscovery(null);
  }

  function parsedBbox() {
    const values = bboxText.split(',').map((value) => Number(value.trim()));
    if (values.length !== 4 || values.some((value) => !Number.isFinite(value)) || values[0] >= values[2] || values[1] >= values[3]) throw new Error(t('gis.ws.bbox_error'));
    return values;
  }

  async function onFetchOnline() {
    if (!selectedOnlineSource) return;
    setFetching(true);
    setError(null);
    clearRenderedData();
    setDiscovery(null);
    try {
      const options = selectedOnlineSource.protocol.includes('stac') ? { bbox: parsedBbox(), start: startDate || null, end: endDate || null } : {};
      const result = await acquireOnlineSource(selectedOnlineSource.sourceId, options);
      if (result.candidates) setDiscovery(result); else setLayer(result);
    } catch (fetchError) {
      setError(fetchError.message);
    } finally {
      setFetching(false);
    }
  }

  async function onAcquireAsset(candidate) {
    const pair = firstRasterAsset(candidate);
    if (!pair || !selectedOnlineSource) return;
    setFetching(true);
    setError(null);
    setRasterPreview(null);
    setRenderNotice(null);
    try {
      const [assetKey] = pair;
      const acquired = await acquireRasterAsset(selectedOnlineSource.sourceId, candidate, assetKey);
      setLayer(acquired);
      try {
        const preview = await buildRasterPreview(acquired);
        setRasterPreview(preview);
        setRenderNotice(t('gis.ws.preview_done', { status: preview.alignmentStatus }));
      } catch (previewError) {
        setRenderNotice(t('gis.ws.preview_open', { message: previewError.message }));
      }
    } catch (fetchError) {
      setError(fetchError.message);
    } finally {
      setFetching(false);
    }
  }

  function onRendererViewChange(view) {
    setMapState((previous) => createCanonicalMapState({
      ...previous,
      view: { ...previous.view, ...view },
    }));
  }

  function switchMode(nextMode) {
    if (nextMode === canonicalState.mode) return;
    const next = switchRenderMode(canonicalState, nextMode);
    const report = compareRendererEquivalence(canonicalState, next);
    setLastEquivalence(report);
    if (report.status !== 'PASS') {
      setError(t('gis.ws.switch_blocked', { failures: report.failures.join(', ') }));
      return;
    }
    setError(null);
    setMapState(next);
  }

  const sourceIsDiscovery = selectedOnlineSource && ['stac', 'static-stac-item-collection'].includes(selectedOnlineSource.protocol);

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2"><Layers className="h-5 w-5" /><h1 className="text-xl font-semibold">{t('gis.ws.title')}</h1></div>
          <p className="mt-1 text-sm text-muted-foreground">{t(VIEW_BLURB[view])}</p>
          {deepLink.notice ? <p role="status" className="mt-1 text-xs text-muted-foreground" data-map-deep-link>{deepLink.notice}</p> : null}
        </div>
        <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs">
          <div className="flex items-center gap-1.5 font-medium"><ShieldCheck className="h-3.5 w-3.5" />{t('gis.ws.renderer_state')}</div>
          <div className="mt-1 text-muted-foreground">MapLibre: {GIS_RUNTIME_RESPONSIBILITIES.maplibre.status} · Cesium: {GIS_RUNTIME_RESPONSIBILITIES.cesium.status}</div>
        </div>
      </header>

      <GisViewSwitch view={view} setSearchParams={setSearchParams} />

      {view === 'digital-twin' ? <DigitalTwin /> : null}
      {view === 'interpretive-layers' ? <InterpretiveLayers /> : null}
      {view === 'aoi-comparison' ? <AoiComparison /> : null}
      {view === 'property-map' ? (
        <PropertyMap initialView={canonicalViewToMapLibre(mapState.view)} initialPoint={linkedPoint} />
      ) : null}
      {view === 'workbench' ? (
      <section className="grid gap-4 xl:grid-cols-[390px_minmax(0,1fr)]">
        <aside className="space-y-4 rounded-xl border border-border bg-card p-4">
          <div>
            <div className="text-xs font-medium">{t('gis.ws.view')}</div>
            <div className="mt-1 grid grid-cols-2 gap-1 rounded-md border border-border bg-muted/30 p-1">
              <button type="button" className={`flex items-center justify-center gap-1.5 rounded px-2 py-1.5 text-xs ${canonicalState.mode === '2d' ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground'}`} onClick={() => switchMode('2d')}><MapIcon className="h-3.5 w-3.5" />2D MapLibre</button>
              <button type="button" className={`flex items-center justify-center gap-1.5 rounded px-2 py-1.5 text-xs ${canonicalState.mode === '3d' ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground'}`} onClick={() => switchMode('3d')}><Globe2 className="h-3.5 w-3.5" />3D Cesium</button>
            </div>
            {lastEquivalence ? <div className="mt-1 text-[11px] text-muted-foreground">{t('gis.ws.last_gate', { status: lastEquivalence.status })}</div> : null}
          </div>

          <div><label className="text-xs font-medium" htmlFor="gis-basemap">{t('gis.ws.basemap')}</label><select id="gis-basemap" className="mt-1 w-full rounded-md border border-border bg-background px-2 py-2 text-sm" value={basemapId} onChange={(event) => setBasemapId(event.target.value)}>{Object.entries(BASEMAPS).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}</select></div>

          <div><div className="text-xs font-medium">{t('gis.ws.add_data')}</div><div className="mt-1 grid grid-cols-2 gap-1 rounded-md border border-border bg-muted/30 p-1">
            <button type="button" className={`flex items-center justify-center gap-1.5 rounded px-2 py-1.5 text-xs ${acquisitionMode === 'device' ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground'}`} onClick={() => setAcquisitionMode('device')}><HardDrive className="h-3.5 w-3.5" /> {t('gis.ws.device')}</button>
            <button type="button" className={`flex items-center justify-center gap-1.5 rounded px-2 py-1.5 text-xs ${acquisitionMode === 'online' ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground'}`} onClick={() => setAcquisitionMode('online')}><Database className="h-3.5 w-3.5" /> {t('gis.ws.online')}</button>
          </div></div>

          {acquisitionMode === 'device' ? (
            <div><label className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-border px-3 py-2 text-sm hover:bg-muted/50"><Upload className="h-4 w-4" /> {t('gis.ws.choose_file')}<input className="sr-only" type="file" accept=".geojson,.json,application/geo+json,application/json" onChange={onUpload} /></label><p className="mt-1.5 text-[11px] text-muted-foreground">{t('gis.ws.file_note')}</p></div>
          ) : (
            <div className="space-y-3">
              <div><label className="text-xs font-medium" htmlFor="gis-provider">{t('gis.ws.provider')}</label><select id="gis-provider" className="mt-1 w-full rounded-md border border-border bg-background px-2 py-2 text-sm" value={onlineProviderId} onChange={onProviderChange}>{GEOSPATIAL_PROVIDERS.map((provider) => <option key={provider.providerId} value={provider.providerId}>{provider.label}</option>)}</select></div>
              <div><label className="text-xs font-medium" htmlFor="gis-online-source">{t('gis.ws.dataset')}</label><select id="gis-online-source" className="mt-1 w-full rounded-md border border-border bg-background px-2 py-2 text-sm" value={selectedOnlineSource?.sourceId || ''} onChange={(event) => { setOnlineSourceId(event.target.value); setDiscovery(null); }}>{providerSources.map((source) => <option key={source.sourceId} value={source.sourceId}>{source.label}</option>)}</select></div>
              {sourceIsDiscovery ? <div className="space-y-2 rounded-md border border-border p-2"><label className="block text-[11px] font-medium" htmlFor="gis-bbox">{t('gis.ws.bbox')}</label><input id="gis-bbox" value={bboxText} onChange={(event) => setBboxText(event.target.value)} className="w-full rounded border border-border bg-background px-2 py-1.5 font-mono text-[11px]"/><div className="grid grid-cols-2 gap-2"><input aria-label={t('gis.ws.start_date')} type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className="rounded border border-border bg-background px-2 py-1 text-xs"/><input aria-label={t('gis.ws.end_date')} type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} className="rounded border border-border bg-background px-2 py-1 text-xs"/></div></div> : null}
              {selectedOnlineSource ? <div className="rounded-md border border-border bg-muted/20 p-2 text-[11px] text-muted-foreground"><div>{statusLabel(selectedOnlineSource, t)}</div><div>{t('gis.ws.transport', { value: selectedOnlineSource.transport })}</div><div className="mt-1 break-all font-mono text-[10px]">{selectedOnlineSource.endpoint}</div></div> : null}
              <button type="button" className="flex min-h-10 w-full items-center justify-center gap-2 rounded-md border border-border bg-background px-3 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50" disabled={!selectedOnlineSource || selectedOnlineSource.runtimeStatus !== 'IMPLEMENTED' || fetching} onClick={onFetchOnline}><RefreshCw className={`h-4 w-4 ${fetching ? 'animate-spin' : ''}`} /> {fetching ? t('gis.ws.fetching') : sourceIsDiscovery ? t('gis.ws.discover') : t('gis.ws.fetch')}</button>
            </div>
          )}

          {error ? <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive">{error}</div> : null}
          {renderNotice ? <div className="rounded-md border border-border bg-muted/20 p-2 text-[11px] text-muted-foreground">{renderNotice}</div> : null}

          <div className="space-y-1 border-t border-border pt-3 text-xs"><div className="font-medium">{t('gis.ws.canonical')}</div><div className="text-muted-foreground">{t('gis.ws.mode', { value: canonicalState.mode })}</div><div className="text-muted-foreground">{t('gis.ws.crs', { value: canonicalState.displayCrs })}</div><div className="text-muted-foreground">{t('gis.ws.resolution', { value: canonicalState.view.groundResolutionM.toFixed(2) })}</div><div className="text-muted-foreground">{t('gis.ws.active_layers', { n: canonicalState.activeLayerIds.length })}</div><div className="text-muted-foreground">{t('gis.ws.provenance_refs', { n: canonicalState.provenanceRefs.length })}</div></div>

          {discovery ? <div className="space-y-2 border-t border-border pt-3 text-xs"><div className="font-medium">{t('gis.ws.candidates', { n: discovery.candidates.length })}</div><div className="text-muted-foreground">{t('gis.ws.discovery_gates', { status: discovery.certification.status })}</div><div className="break-all font-mono text-[10px] text-muted-foreground">{t('gis.ws.snapshot', { hash: discovery.snapshotSha256 })}</div>{discovery.candidates.slice(0, 12).map((candidate) => { const asset = firstRasterAsset(candidate); return <div key={candidate.itemId} className="rounded border border-border p-2"><div className="break-words font-medium">{candidate.itemId}</div><div className="text-muted-foreground">{candidate.datetime || t('gis.ws.datetime_missing')}</div><div className="text-muted-foreground">{t('gis.ws.assets', { n: Object.keys(candidate.assets || {}).length })}</div>{asset ? <button type="button" className="mt-1 flex items-center gap-1 rounded border border-border px-2 py-1 text-[11px]" disabled={fetching} onClick={() => onAcquireAsset(candidate)}><ImageIcon className="h-3 w-3"/>{t('gis.ws.acquire', { asset: asset[0] })}</button> : null}</div>; })}{discovery.candidates.length > 12 ? <div className="text-muted-foreground">{t('gis.ws.first_12')}</div> : null}</div> : null}

          {layer ? <div className="space-y-1 border-t border-border pt-3 text-xs"><div className="font-medium break-words">{layer.manifest.titleRaw}</div><div className="text-muted-foreground">{t('gis.ws.layer.acquisition', { value: layer.acquisitionMethod || 'device' })}</div>{layer.manifest.featureCount !== null ? <div className="text-muted-foreground">{t('gis.ws.layer.features', { n: layer.manifest.featureCount })}</div> : null}<div className="text-muted-foreground">{t('gis.ws.layer.format', { value: layer.manifest.rawFormat })}</div><div className="text-muted-foreground">{t('gis.ws.layer.validation', { value: layer.manifest.validationStatus })}</div>{layer.assetClassification ? <div className="text-muted-foreground">{t('gis.ws.layer.raster_class', { value: layer.assetClassification })}</div> : null}{rasterPreview ? <div className="text-muted-foreground">{t('gis.ws.layer.raster_align', { value: rasterPreview.alignmentStatus })}</div> : null}{layer.certification ? <div className="text-muted-foreground">{t('gis.ws.layer.bounded', { value: layer.certification.status })}{layer.certification.residue ? ` · ${t('gis.ws.layer.residue', { value: layer.certification.residue })}` : ''}</div> : null}{layer.sourceManifest ? <div className="text-muted-foreground">{t('gis.ws.layer.identity', { value: layer.sourceManifest.canonicalIdentityStatus })}</div> : null}<div className="break-all font-mono text-[10px] text-muted-foreground">{t('gis.ws.layer.sha', { hash: layer.manifest.byteSha256 || t('gis.ws.layer.not_hashed') })}</div>{layer.snapshotSha256 ? <div className="break-all font-mono text-[10px] text-muted-foreground">{t('gis.ws.layer.snapshot_sha', { hash: layer.snapshotSha256 })}</div> : null}{layer.queryReceiptSha256 ? <div className="break-all font-mono text-[10px] text-muted-foreground">{t('gis.ws.layer.receipt_sha', { hash: layer.queryReceiptSha256 })}</div> : null}</div> : null}
        </aside>

        <div className="relative h-[640px] overflow-hidden rounded-xl border border-border bg-card">
          <RendererSurface canonicalState={canonicalState} layer={layer} basemap={basemap} rasterPreview={rasterPreview} onCanonicalViewChange={onRendererViewChange} />
          {rasterPreview ? <div className="pointer-events-none absolute bottom-3 left-3 max-w-[70%] rounded bg-background/90 px-2 py-1 text-[10px] text-muted-foreground">{t('gis.ws.raster_note')}</div> : null}
        </div>
      </section>
      ) : null}
    </div>
  );
}
