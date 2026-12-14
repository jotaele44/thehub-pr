import React, { Suspense, lazy, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { federation } from '@/api/federationClient';
import { acquireOnlineSource } from '@/gis/acquisitionFacade';
import { PROPERTY_MAP_BASEMAPS } from '@/gis/basemaps';
import {
  MUNICIPIO_BOUNDARY_SOURCE_ID, PRECISION_STYLES, SPATIAL_CONTRACT, areaReferenceGroups, bboxAreaM2, boundaryProvenance,
  categoryColors, circleAreaM2, featurePaint, formatArea, joinAreaReferences, municipalityAt, objectTypesOf,
  parseBboxText, precisionStyle, visibleFeatures,
} from '@/gis/propertyMap';
import { getOnlineSourceDefinition, getProvider } from '@/gis/sourceRegistry';
import { useT } from '@/i18n/useT';
import { parseCoordinateQuery } from '@/lib/deepLinks';
import { cn } from '@/lib/utils';

// Property Map (TWIN-006/132..149, FDX-021/022/027; directive §10). Hub-held
// records are placed only where their producer declared a point precision and
// are styled by that precision; everything else is counted and listed, never
// drawn as a point. Municipality-level references (OVNIS cases, per the
// 2026-10-03 decision) are outlined on TIGERweb municipio boundaries by exact
// folded name; values that name no municipio are listed as recorded.
const PropertyMapCanvas = lazy(() => import('@/components/gis/PropertyMapCanvas'));

const RADII = [250, 500, 1000, 2000, 5000];
// Without a map link the Property Map opens fitted to Puerto Rico, Vieques and Culebra.
const PUERTO_RICO_EXTENT = Object.freeze([-67.3, 17.85, -65.2, 18.55]);
const DEFAULT_GROUP = 'ovnis-pr|observations|uap_case';
const LIST_LIMIT = 100;
const NEARBY_LIMIT = 25;
const POINT_PRECISIONS = ['OBSERVED_POINT', 'INTERPRETED_POINT', 'REPRESENTATIVE_POINT'];
const panel = 'space-y-2 rounded-xl border border-border bg-card p-4 text-sm';
const control = 'min-h-[44px] rounded-md border border-border bg-background px-2 text-sm';
const button = 'min-h-[44px] rounded-md border border-border px-3 text-sm font-medium hover:bg-muted disabled:opacity-50';

// Drawn on the map's dark backdrop so the legend and list show each marker as the map does.
export function PrecisionMarker({ marker, color = '#cbd5e1' }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" className="shrink-0">
      <rect width="18" height="18" rx="3" fill="#1e293b" />
      {marker === 'solid' ? <circle cx="9" cy="9" r="5" fill={color} stroke="#ffffff" strokeWidth="1" /> : null}
      {marker === 'ringed' ? <circle cx="9" cy="9" r="5" fill={color} fillOpacity="0.55" stroke="#ffffff" strokeWidth="3" /> : null}
      {marker === 'hollow' ? <circle cx="9" cy="9" r="6" fill="none" stroke={color} strokeWidth="2" /> : null}
      {marker === 'outline' ? <rect x="2" y="3" width="14" height="12" fill="#a78bfa" fillOpacity="0.18" stroke="#a78bfa" strokeWidth="1.5" strokeDasharray="3 2" /> : null}
    </svg>
  );
}

function plainAttribution(text) {
  return String(text || '').replace(/&copy;/g, '©');
}

function formatDistance(metres) {
  return metres >= 1000 ? `${(metres / 1000).toFixed(2)} km` : `${Math.round(metres)} m`;
}

function formatPoint(point) {
  return `${point.lat.toFixed(5)}, ${point.lon.toFixed(5)}`;
}

function groupLabel(group) {
  return `${group.producer} · ${group.category} ${group.stream}`;
}

// The name and the explanation of a declared precision in the language on
// screen. The code itself is the producer's and is never changed.
const PRECISION_TEXT = Object.freeze({
  OBSERVED_POINT: Object.freeze({ label: 'gis.precision.observed.label', description: 'gis.precision.observed.description' }),
  INTERPRETED_POINT: Object.freeze({ label: 'gis.precision.interpreted.label', description: 'gis.precision.interpreted.description' }),
  REPRESENTATIVE_POINT: Object.freeze({ label: 'gis.precision.representative.label', description: 'gis.precision.representative.description' }),
  AREA_REFERENCE: Object.freeze({ label: 'gis.precision.area.label', description: 'gis.precision.area.description' }),
});
function precisionText(t, precision) {
  const keys = PRECISION_TEXT[precision];
  if (keys) return { label: t(keys.label), description: t(keys.description) };
  const style = precisionStyle(precision);
  return { label: style?.label, description: style?.description };
}

function UncertaintyLegend({ data, outlinedTotal }) {
  const { t } = useT();
  const unplaced = Object.entries(data.coordinates_without_point_precision || {});
  return (
    <section className={panel} aria-labelledby="pm-uncertainty" data-uncertainty-legend>
      <h3 id="pm-uncertainty" className="font-semibold">{t('gis.property.precision')}</h3>
      <ul className="space-y-2">
        {[...POINT_PRECISIONS, 'AREA_REFERENCE'].map((precision) => {
          const style = PRECISION_STYLES[precision];
          const text = precisionText(t, precision);
          const count = precision === 'AREA_REFERENCE' ? outlinedTotal : (data.precision_counts?.[precision] || 0);
          return (
            <li key={precision} className="flex gap-2" data-precision-legend={precision}>
              <PrecisionMarker marker={style.marker} />
              <div>
                <div className="font-medium">{text.label} <span className="text-muted-foreground">({count})</span></div>
                <div className="text-xs text-muted-foreground">{text.description}</div>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground" data-unplaced-coordinates>
        {unplaced.length
          ? t('gis.property.unplaced', { list: unplaced.map(([producer, n]) => `${n} ${producer}`).join(', ') })
          : t('gis.property.all_placed')}
      </p>
    </section>
  );
}

function CategoryLegend({ categories, colors, hidden, onToggle }) {
  const { t } = useT();
  const byCategory = new Map();
  for (const entry of categories) {
    const item = byCategory.get(entry.category) || { category: entry.category, count: 0, producers: new Set() };
    item.count += entry.count;
    item.producers.add(entry.producer);
    byCategory.set(entry.category, item);
  }
  return (
    <section className={panel} aria-labelledby="pm-categories" data-category-legend>
      <h3 id="pm-categories" className="font-semibold">{t('gis.property.categories')}</h3>
      <p className="text-xs text-muted-foreground">{t('gis.property.categories_note')}</p>
      {byCategory.size === 0 ? <p className="text-xs text-muted-foreground">{t('gis.property.categories_none')}</p> : null}
      <ul className="space-y-1">
        {[...byCategory.values()].sort((a, b) => a.category.localeCompare(b.category)).map((item) => (
          <li key={item.category}>
            <label className="flex min-h-[32px] items-center gap-2">
              <input type="checkbox" checked={!hidden.has(item.category)} onChange={() => onToggle(item.category)} />
              <span aria-hidden="true" className="inline-block h-3 w-3 rounded-full" style={{ background: colors[item.category] }} />
              <span className="font-medium">{item.category}</span>
              <span className="text-xs text-muted-foreground">{item.count} · {[...item.producers].join(', ')}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}

function AreaReferences({ data, boundary, onLoadBoundary, groupKey, onGroupChange, objectType, onObjectTypeChange, join }) {
  const { t } = useT();
  const groups = areaReferenceGroups(data.area_references);
  const group = groups.find((item) => item.key === groupKey);
  const account = group && (data.not_drawn || []).find((item) => (
    item.producer === group.producer && item.stream === group.stream && item.category === group.category));
  const recorded = group ? group.references.reduce((sum, ref) => sum + (objectType ? (ref.object_type_counts?.[objectType] || 0) : ref.count), 0) : 0;
  const total = account ? (objectType ? (account.object_type_counts?.[objectType] || 0) : account.count) : 0;
  const loaded = boundary.status === 'loaded';
  return (
    <section className={panel} aria-labelledby="pm-area-refs" data-area-references>
      <h3 id="pm-area-refs" className="font-semibold">{t('gis.property.area.heading')}</h3>
      <p className="text-xs text-muted-foreground">{t('gis.property.area.note')}</p>
      {groups.length === 0 ? <p className="text-xs text-muted-foreground">{t('gis.property.area.none')}</p> : (
        <>
          <label className="block text-xs font-medium" htmlFor="pm-area-group">{t('gis.property.area.records')}</label>
          <select id="pm-area-group" className={cn(control, 'w-full')} value={groupKey || ''} onChange={(event) => onGroupChange(event.target.value)}>
            {groups.map((item) => <option key={item.key} value={item.key}>{groupLabel(item)}</option>)}
          </select>
          {group && objectTypesOf(group.references).length ? (
            <>
              <label className="block text-xs font-medium" htmlFor="pm-object-type">{t('gis.property.area.object_type')}</label>
              <select id="pm-object-type" className={cn(control, 'w-full')} value={objectType || ''} onChange={(event) => onObjectTypeChange(event.target.value || null)}>
                <option value="">{t('gis.property.area.all_types')}</option>
                {objectTypesOf(group.references).map((type) => <option key={type} value={type}>{type}</option>)}
              </select>
            </>
          ) : null}
          {account ? (
            <p data-area-reference-counter className="text-xs">
              {t('gis.property.area.counter', { missing: total - recorded, total, recorded })}
            </p>
          ) : null}
          {loaded ? (
            <p className="text-xs" data-outlined-total>{t(join.matched.length === 1 ? 'gis.property.area.outlined.one' : 'gis.property.area.outlined.other', { n: join.matchedTotal, municipios: join.matched.length })}</p>
          ) : (
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground" data-boundary-needed>{t('gis.property.area.boundary_needed')}</p>
              <button type="button" className={button} onClick={onLoadBoundary} disabled={boundary.status === 'loading'}>
                {boundary.status === 'loading' ? t('gis.aoi.boundaries.loading') : t('gis.aoi.boundaries.load')}
              </button>
              {boundary.status === 'error' ? <p role="alert" className="text-xs text-destructive">{t('gis.aoi.boundaries.error', { message: boundary.error })}</p> : null}
            </div>
          )}
          {join.matched.length ? (
            <ul className="space-y-1 text-xs" aria-label={t('gis.property.area.outlined_list')}>
              {join.matched.map((row) => (
                <li key={row.name} data-outlined-municipio={row.name}>
                  <span className="font-medium">{row.name}</span>: {row.count} {t('gis.property.area.recorded_as', { values: [...new Set(row.recordedAs)].join(', ') })}
                </li>
              ))}
            </ul>
          ) : null}
          {join.unmatched.length ? (
            <div className="space-y-1 text-xs" data-unmatched-values>
              <div className="font-medium">
                {loaded ? t('gis.property.area.unmatched') : t('gis.property.area.not_joined')}
              </div>
              <ul className="space-y-0.5">
                {join.unmatched.map((row) => <li key={row.value}>“{row.value}”: {row.count}</li>)}
              </ul>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

function LayerProvenance({ data, basemap, boundary }) {
  const { t } = useT();
  const source = getOnlineSourceDefinition(MUNICIPIO_BOUNDARY_SOURCE_ID);
  const record = boundaryProvenance(boundary.layer, source, getProvider(source.providerId));
  return (
    <section className={panel} aria-labelledby="pm-provenance" data-layer-provenance>
      <h3 id="pm-provenance" className="font-semibold">{t('gis.property.prov.heading')}</h3>
      <dl className="space-y-2 text-xs">
        <div>
          <dt className="font-medium">{t('gis.property.prov.hub')}</dt>
          <dd className="text-muted-foreground">
            {SPATIAL_CONTRACT} · {t('gis.property.prov.hub_note')}{data ? ` ${t('gis.property.prov.loaded', { loaded: data.loaded, matched: data.matched })}` : ''}
          </dd>
        </div>
        <div>
          <dt className="font-medium">{t('gis.property.basemap')}</dt>
          <dd className="text-muted-foreground">
            {basemap.label} · {plainAttribution(basemap.attribution)}. {basemap.note || t('gis.property.prov.basemap_note')}
          </dd>
        </div>
        <div data-boundary-provenance>
          <dt className="font-medium">{t('gis.property.prov.boundaries')}</dt>
          {record ? (
            <dd className="space-y-0.5 text-muted-foreground">
              <div>{record.provider} ({record.authority}) · {record.sourceId}</div>
              <div>{t('gis.property.prov.certification', { certification: record.registryCertification, acquisition: record.acquisitionStatus || t('gis.property.prov.not_reported') })}</div>
              <div>{t('gis.property.prov.features', { n: record.featureCount, crs: record.crs, retrieved: record.retrievedAt || t('gis.property.prov.no_time') })}</div>
              <div className="break-all font-mono text-[10px]">{t('gis.property.prov.snapshot', { hash: record.snapshotSha256 })}</div>
              <div className="break-all font-mono text-[10px]">{t('gis.property.prov.receipt', { hash: record.queryReceiptSha256 })}</div>
            </dd>
          ) : <dd className="text-muted-foreground">{t('gis.property.prov.not_loaded', { label: source.label, certification: source.certification })}</dd>}
        </div>
        <div>
          <dt className="font-medium">{t('gis.property.prov.elevation')}</dt>
          <dd className="text-muted-foreground">{t('gis.property.prov.no_elevation')}</dd>
        </div>
      </dl>
    </section>
  );
}

export function SelectedRecord({ feature }) {
  const { t } = useT();
  if (!feature) return null;
  const props = feature.properties;
  const style = precisionText(t, props.geometry_precision);
  const [lon, lat] = feature.geometry.coordinates;
  return (
    <section className={panel} aria-labelledby="pm-selected" data-selected-record={props.evidence_id}>
      <h3 id="pm-selected" className="font-semibold">{props.title}</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-muted-foreground">{t('gis.property.record.category')}</dt><dd>{props.category}{props.object_type ? ` · ${props.object_type}` : ''}</dd>
        <dt className="text-muted-foreground">{t('gis.property.record.producer')}</dt><dd>{props.producer}</dd>
        <dt className="text-muted-foreground">{t('gis.property.record.precision')}</dt>
        <dd data-selected-precision={props.geometry_precision}>{style.label}{props.geometry_basis ? ` · ${t('gis.property.record.basis', { basis: props.geometry_basis })}` : ''}. {style.description}</dd>
        <dt className="text-muted-foreground">{t('gis.property.record.coordinates')}</dt><dd>{lat.toFixed(5)}, {lon.toFixed(5)} {t('gis.property.record.wgs84')}</dd>
        <dt className="text-muted-foreground">{t('field.municipality')}</dt><dd>{props.municipality || t('gis.property.record.not_recorded')}</dd>
        {props.synthetic ? <><dt className="text-muted-foreground">{t('gis.property.record.synthetic')}</dt><dd>{t('gis.property.record.synthetic_yes')}</dd></> : null}
      </dl>
      <div className="flex gap-3 text-xs">
        <Link className="underline" to={props.evidence_href}>{t('gis.property.record.provenance')}</Link>
        {props.entity_href ? <Link className="underline" to={props.entity_href}>{t('gis.property.record.entity')}</Link> : null}
      </div>
    </section>
  );
}

function LocationIntel({ point, radiusM, onRadiusChange, onSubmitPoint, municipio, boundaryLoaded, includeSynthetic }) {
  const { t } = useT();
  const [text, setText] = useState('');
  const [inputError, setInputError] = useState(null);
  const intel = useQuery({
    queryKey: ['spatial-intel', point?.lat, point?.lon, radiusM, municipio, includeSynthetic],
    queryFn: () => federation.spatial.intel({ lat: point.lat, lon: point.lon, radiusM, municipality: municipio || undefined, includeSynthetic }),
    enabled: Boolean(point),
  });
  function submit(event) {
    event.preventDefault();
    const parsed = parseCoordinateQuery(text);
    if (!parsed) {
      setInputError(t('gis.property.intel.input_error'));
      return;
    }
    setInputError(null);
    onSubmitPoint({ lat: parsed.lat, lon: parsed.lon });
  }
  const body = intel.data;
  return (
    <section className={panel} aria-labelledby="pm-intel" data-location-intel>
      <h3 id="pm-intel" className="font-semibold">{t('gis.property.intel.heading')}</h3>
      <form className="flex flex-wrap items-end gap-2" onSubmit={submit}>
        <div>
          <label className="block text-xs font-medium" htmlFor="pm-intel-point">{t('gis.property.intel.location')}</label>
          <input id="pm-intel-point" className={control} value={text} placeholder="18.2, -66.5" onChange={(event) => setText(event.target.value)} />
        </div>
        <div>
          <label className="block text-xs font-medium" htmlFor="pm-intel-radius">{t('gis.property.intel.radius')}</label>
          <select id="pm-intel-radius" className={control} value={radiusM} onChange={(event) => onRadiusChange(Number(event.target.value))}>
            {RADII.map((value) => <option key={value} value={value}>{formatDistance(value)}</option>)}
          </select>
        </div>
        <button type="submit" className={button}>{t('gis.property.intel.show')}</button>
      </form>
      {inputError ? <p role="alert" className="text-xs text-destructive">{inputError}</p> : null}
      {!point ? <p className="text-xs text-muted-foreground">{t('gis.property.intel.prompt')}</p> : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
          <dt className="text-muted-foreground">{t('gis.property.intel.point')}</dt><dd data-intel-point>{formatPoint(point)} (WGS84)</dd>
          <dt className="text-muted-foreground">{t('gis.property.intel.municipio')}</dt>
          <dd data-intel-municipio>
            {!boundaryLoaded ? t('gis.property.intel.municipio_unknown')
              : municipio ? t('gis.property.intel.municipio_found', { name: municipio })
                : t('gis.property.intel.municipio_outside')}
          </dd>
          <dt className="text-muted-foreground">{t('gis.property.intel.radius_area')}</dt><dd data-intel-area>{formatArea(circleAreaM2(radiusM))}</dd>
        </dl>
      )}
      {intel.isLoading && point ? <p role="status" className="text-xs text-muted-foreground">{t('gis.property.intel.reading')}</p> : null}
      {intel.isError ? <p role="alert" className="text-xs text-destructive">{t('gis.property.intel.failed', { message: intel.error?.message })}</p> : null}
      {body ? (
        <div className="space-y-2" data-intel-results>
          <p className="text-xs" data-intel-total>
            {t(body.nearby_total === 1 ? 'gis.property.intel.total.one' : 'gis.property.intel.total.other', { n: body.nearby_total, distance: formatDistance(body.radius_m) })}
            {body.nearby_total ? `: ${Object.entries(body.category_counts).map(([name, n]) => `${name} ${n}`).join(', ')}` : '.'}
          </p>
          <ul className="space-y-1 text-xs">
            {body.nearby.slice(0, NEARBY_LIMIT).map((row) => (
              <li key={row.evidence_id} data-intel-row={row.evidence_id}>
                <Link className="font-medium underline" to={row.evidence_href}>{row.title}</Link>
                {' '}· {row.category} · {formatDistance(row.distance_m)} · {precisionText(t, row.geometry_precision).label}
                {row.geometry_precision === 'REPRESENTATIVE_POINT' ? <span className="text-muted-foreground"> ({row.distance_basis})</span> : null}
              </li>
            ))}
          </ul>
          {body.nearby_total > NEARBY_LIMIT ? <p className="text-xs text-muted-foreground">{t('gis.property.intel.nearest', { shown: NEARBY_LIMIT, total: body.nearby_total })}</p> : null}
          {body.municipality_area_references?.length ? (
            <div className="text-xs" data-intel-area-references>
              <div className="font-medium">{t('gis.property.intel.named', { name: municipio })}</div>
              <ul>{body.municipality_area_references.map((ref) => (
                <li key={`${ref.producer}|${ref.stream}|${ref.category}|${ref.municipality_as_recorded}`}>
                  {ref.producer} · {ref.category}: {ref.count} {t('gis.property.area.recorded_as', { values: `“${ref.municipality_as_recorded}”` })}
                </li>
              ))}</ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export default function PropertyMap({ initialView, initialPoint = null }) {
  const { t } = useT();
  const [origin] = useState(() => (initialPoint ? initialView : {
    center: [(PUERTO_RICO_EXTENT[0] + PUERTO_RICO_EXTENT[2]) / 2, (PUERTO_RICO_EXTENT[1] + PUERTO_RICO_EXTENT[3]) / 2],
    bounds: PUERTO_RICO_EXTENT,
  }));
  const [basemapId, setBasemapId] = useState('cartoDark');
  const [includeSynthetic, setIncludeSynthetic] = useState(false);
  const [aoiText, setAoiText] = useState('');
  const [aoi, setAoi] = useState(null);
  const [aoiError, setAoiError] = useState(null);
  const [hidden, setHidden] = useState(() => new Set());
  const [selectedId, setSelectedId] = useState(null);
  const [intelPoint, setIntelPoint] = useState(initialPoint);
  const [focusPoint, setFocusPoint] = useState(null);
  const [radiusM, setRadiusM] = useState(1000);
  const [boundary, setBoundary] = useState({ status: 'idle', layer: null, error: null });
  const [groupChoice, setGroupChoice] = useState(null);
  const [objectType, setObjectType] = useState(null);
  const basemap = PROPERTY_MAP_BASEMAPS[basemapId];

  const query = useQuery({
    queryKey: ['spatial-features', includeSynthetic, aoi?.join(',') || null],
    queryFn: () => federation.spatial.features({ includeSynthetic, bbox: aoi }),
  });
  const data = query.data;
  const colors = useMemo(() => categoryColors(data?.categories || []), [data]);
  const paint = useMemo(() => featurePaint(colors), [colors]);
  const shown = useMemo(() => visibleFeatures(data?.features || [], hidden), [data, hidden]);
  const groups = useMemo(() => areaReferenceGroups(data?.area_references || []), [data]);
  const groupKey = groups.some((item) => item.key === groupChoice) ? groupChoice
    : (groups.find((item) => item.key === DEFAULT_GROUP) || groups[0])?.key || null;
  const group = groups.find((item) => item.key === groupKey);
  const boundaries = boundary.status === 'loaded' ? boundary.layer.geojson : null;
  const join = useMemo(() => joinAreaReferences(group?.references || [], boundaries, { objectType }), [group, boundaries, objectType]);
  const municipio = intelPoint && boundaries ? municipalityAt(boundaries, intelPoint.lon, intelPoint.lat) : null;
  const selected = shown.find((item) => item.id === selectedId) || null;

  function toggleCategory(name) {
    setHidden((previous) => {
      const next = new Set(previous);
      if (next.has(name)) next.delete(name); else next.add(name);
      return next;
    });
  }

  function selectFeature(evidenceId, { focus = false } = {}) {
    const item = (data?.features || []).find((candidate) => candidate.id === evidenceId);
    if (!item) return;
    const [lon, lat] = item.geometry.coordinates;
    setSelectedId(evidenceId);
    setIntelPoint({ lon, lat });
    if (focus) setFocusPoint({ lon, lat });
  }

  function pickPoint(point) {
    setSelectedId(null);
    setIntelPoint(point);
  }

  function applyAoi(event) {
    event.preventDefault();
    if (!aoiText.trim()) {
      setAoi(null);
      setAoiError(null);
      return;
    }
    try {
      setAoi(parseBboxText(aoiText));
      setAoiError(null);
    } catch (error) {
      setAoiError(error.message);
    }
  }

  async function loadBoundary() {
    setBoundary({ status: 'loading', layer: null, error: null });
    try {
      setBoundary({ status: 'loaded', layer: await acquireOnlineSource(MUNICIPIO_BOUNDARY_SOURCE_ID), error: null });
    } catch (error) {
      setBoundary({ status: 'error', layer: null, error: error.message });
    }
  }

  const notDrawn = (data?.not_drawn || []).reduce((sum, item) => sum + item.count, 0);
  return (
    <div className="space-y-4" data-property-map>
      <div>
        <h2 className="text-lg font-semibold">{t('gis.property.heading')}</h2>
        <p className="text-sm text-muted-foreground">{t('gis.property.blurb')}</p>
      </div>
      {query.isLoading ? <p role="status" className="text-sm text-muted-foreground">{t('gis.property.loading')}</p> : null}
      {query.isError ? (
        <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          {t('gis.records.error', { message: query.error?.message })}
        </div>
      ) : null}
      {data ? (
        <p role="status" className="text-sm" data-property-map-summary>
          {[
            t('gis.property.summary.drawn', { matched: data.matched, loaded: data.loaded }),
            t('gis.property.summary.not_drawn', { n: notDrawn }),
            t('gis.property.summary.synthetic', { n: data.excluded_synthetic }),
            aoi ? t('gis.property.summary.outside', { n: data.outside_bbox }) : null,
            data.truncated ? t('gis.property.summary.truncated', { n: data.features.length }) : null,
          ].filter(Boolean).join(' · ')}
        </p>
      ) : null}
      <section className="grid gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
        <aside className="space-y-4">
          <section className={panel} aria-labelledby="pm-view">
            <h3 id="pm-view" className="font-semibold">{t('gis.property.view')}</h3>
            <label className="block text-xs font-medium" htmlFor="pm-basemap">{t('gis.property.basemap')}</label>
            <select id="pm-basemap" className={cn(control, 'w-full')} value={basemapId} onChange={(event) => setBasemapId(event.target.value)}>
              {Object.entries(PROPERTY_MAP_BASEMAPS).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
            </select>
            <button type="button" aria-pressed={includeSynthetic} className={cn(button, includeSynthetic && 'border-primary')} onClick={() => setIncludeSynthetic((value) => !value)}>
              {includeSynthetic ? t('gis.property.synthetic.included') : t('gis.property.synthetic.include')}
            </button>
            <form className="space-y-1" onSubmit={applyAoi}>
              <label className="block text-xs font-medium" htmlFor="pm-aoi">{t('gis.property.aoi')}</label>
              <div className="flex gap-2">
                <input id="pm-aoi" className={cn(control, 'w-full')} value={aoiText} placeholder="-66.6,18.1,-66.3,18.3" onChange={(event) => setAoiText(event.target.value)} />
                <button type="submit" className={button}>{t('gis.property.apply')}</button>
              </div>
              {aoiError ? <p role="alert" className="text-xs text-destructive">{aoiError}</p> : null}
              {aoi ? <p className="text-xs" data-aoi-area>{t('gis.property.aoi_area', { area: formatArea(bboxAreaM2(aoi)) })}</p> : null}
            </form>
          </section>
          {data ? <UncertaintyLegend data={data} outlinedTotal={join.matchedTotal} /> : null}
          {data ? <CategoryLegend categories={data.categories} colors={colors} hidden={hidden} onToggle={toggleCategory} /> : null}
          {data ? (
            <AreaReferences
              data={data} boundary={boundary} onLoadBoundary={loadBoundary} groupKey={groupKey}
              onGroupChange={(key) => { setGroupChoice(key); setObjectType(null); }}
              objectType={objectType} onObjectTypeChange={setObjectType} join={join}
            />
          ) : null}
          <LayerProvenance data={data} basemap={basemap} boundary={boundary} />
        </aside>
        <div className="space-y-4">
          <div className="text-xs text-muted-foreground" data-map-origin>
            {t('gis.property.origin', { lat: origin.center[1].toFixed(4), lon: origin.center[0].toFixed(4) })}
            {' · '}{origin.bounds ? t('gis.property.origin.fitted') : t('gis.property.origin.link', { zoom: origin.zoom.toFixed(1) })}
          </div>
          <div className="relative h-[560px] overflow-hidden rounded-xl border border-border bg-card">
            <Suspense fallback={<div className="flex h-full items-center justify-center text-sm text-muted-foreground">{t('gis.map.loading')}</div>}>
              <PropertyMapCanvas
                key={basemapId}
                basemap={basemap} initialView={origin} features={shown} paint={paint}
                outline={boundaries ? join.outline : null} selectedId={selectedId}
                intelPoint={intelPoint} radiusM={radiusM} focusPoint={focusPoint}
                onSelectFeature={(id) => selectFeature(id)} onPickPoint={pickPoint}
              />
            </Suspense>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-4">
              <SelectedRecord feature={selected} />
              <LocationIntel
                point={intelPoint} radiusM={radiusM} onRadiusChange={setRadiusM}
                onSubmitPoint={(point) => { pickPoint(point); setFocusPoint(point); }}
                municipio={municipio} boundaryLoaded={Boolean(boundaries)} includeSynthetic={includeSynthetic}
              />
            </div>
            <section className={panel} aria-labelledby="pm-records" data-mapped-records>
              <h3 id="pm-records" className="font-semibold">{t('gis.property.records')}</h3>
              {data && shown.length === 0 ? <p className="text-xs text-muted-foreground">{t('gis.property.records_none')}</p> : null}
              <ul className="max-h-[520px] space-y-1 overflow-y-auto">
                {shown.slice(0, LIST_LIMIT).map((item) => {
                  const props = item.properties;
                  return (
                    <li key={item.id}>
                      <button
                        type="button" aria-pressed={item.id === selectedId} data-record-button={item.id}
                        className={cn('flex min-h-[44px] w-full items-center gap-2 rounded-md px-2 text-left text-xs hover:bg-muted', item.id === selectedId && 'bg-muted')}
                        onClick={() => selectFeature(item.id, { focus: true })}
                      >
                        <PrecisionMarker marker={precisionStyle(props.geometry_precision)?.marker} color={colors[props.category]} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{props.title}</span>
                          <span className="block text-muted-foreground">
                            {props.category} · {precisionText(t, props.geometry_precision).label}
                            {props.municipality ? ` · ${props.municipality}` : ''}{props.synthetic ? ` · ${t('gis.property.synthetic_tag')}` : ''}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {shown.length > LIST_LIMIT ? <p className="text-xs text-muted-foreground">{t('gis.property.records_limit', { shown: LIST_LIMIT, total: shown.length })}</p> : null}
            </section>
          </div>
        </div>
      </section>
    </div>
  );
}
