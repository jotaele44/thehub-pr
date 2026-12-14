import React, { Suspense, lazy, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { federation } from '@/api/federationClient';
import { acquireOnlineSource } from '@/gis/acquisitionFacade';
import {
  MIN_COMBINED_RECORDS, aoiFromBbox, aoiFromMunicipio, compareAois, comparisonReceipt, formatP,
} from '@/gis/aoiComparison';
import { PROPERTY_MAP_BASEMAPS } from '@/gis/basemaps';
import { MUNICIPIO_BOUNDARY_SOURCE_ID, boundaryName, categoryColors, featureCollection, featurePaint } from '@/gis/propertyMap';
import { storeBasisText } from '@/gis/storeBasis';
import { useT } from '@/i18n/useT';
import { downloadText } from '@/lib/download';

// AOI comparison with negative controls (FDX-028/029; directive §32 and §46).
// A study AOI is compared with disjoint control AOIs by records per km², per
// (producer, stream, category). Every result is a BACKGROUND COMPARISON, not a
// finding, and is read against the store's sampling basis. Only points whose
// producer declared a placed point count; stand-ins are counted apart.
const PropertyMapCanvas = lazy(() => import('@/components/gis/PropertyMapCanvas'));

const INITIAL_VIEW = Object.freeze({ bounds: [[-67.3, 17.85], [-65.2, 18.55]] });
const ROLE_OUTLINE = Object.freeze({
  color: '#94a3b8', dashed: false, byProperty: Object.freeze({ name: 'role', colors: Object.freeze({ study: '#f59e0b', control: '#38bdf8' }) }),
});
const button = 'min-h-[44px] rounded-md border border-border px-3 text-sm font-medium hover:bg-muted disabled:opacity-50';
const field = 'min-h-[44px] w-full rounded-md border border-border bg-background px-2 text-sm';

let nextId = 0;
const newRow = (role) => ({ id: `aoi-${nextId += 1}`, role, kind: 'bbox', text: '', name: '' });

// "Study AOI" or "Control n", numbered by position among the controls.
function titleOf(row, controls, t) {
  return row.role === 'study' ? t('gis.aoi.title.study') : t('gis.aoi.title.control', { n: controls.indexOf(row) + 1 });
}

// The name a typed box carries into the result and the receipt. It stays
// English there, so two receipts of the same comparison are the same bytes.
function receiptLabel(row, controls) {
  return row.role === 'study' ? 'Study (bbox)' : `Control ${controls.indexOf(row) + 1} (bbox)`;
}

// The same name as shown in the results table. A municipio keeps its recorded name.
function shownLabel(item, index, t) {
  if (item.kind !== 'bbox') return item.label;
  return index === 0 ? t('gis.aoi.label.study_bbox') : t('gis.aoi.label.control_bbox', { n: index });
}

function formatRatio(row, t) {
  if (row.status === 'TOO_FEW') return t('gis.aoi.ratio.too_few', { min: MIN_COMBINED_RECORDS });
  const number = (value) => (value === Infinity ? '∞' : value.toFixed(2));
  const interval = { low: number(row.ci[0]), high: number(row.ci[1]) };
  if (row.ratio === Infinity) return t('gis.aoi.ratio.infinite', interval);
  return t('gis.aoi.ratio.value', { ratio: number(row.ratio), ...interval });
}

function AoiRow({ row, title, boundaries, removable, onChange, onRemove }) {
  const { t } = useT();
  const municipios = boundaries?.features ? [...new Set(boundaries.features.map((item) => boundaryName(item.properties)).filter(Boolean))].sort() : [];
  return (
    <li className="grid gap-2 rounded-md border border-border p-2 sm:grid-cols-[10rem_1fr_auto]" data-aoi-row={row.role}>
      <label className="text-xs">
        {t('gis.aoi.kind', { title })}
        <select aria-label={t('gis.aoi.kind', { title })} className={field} value={row.kind} onChange={(event) => onChange({ kind: event.target.value })}>
          <option value="bbox">{t('gis.aoi.kind.bbox')}</option>
          <option value="municipio">{t('gis.aoi.kind.municipio')}</option>
        </select>
      </label>
      {row.kind === 'bbox' ? (
        <label className="text-xs">
          {t('gis.aoi.bbox', { title })}
          <input
            aria-label={t('gis.aoi.bbox', { title })} className={field} value={row.text} placeholder="minLon,minLat,maxLon,maxLat"
            onChange={(event) => onChange({ text: event.target.value })}
          />
        </label>
      ) : (
        <label className="text-xs">
          {t('gis.aoi.municipio', { title })}
          <select
            aria-label={t('gis.aoi.municipio', { title })} className={field} value={row.name} disabled={!municipios.length}
            onChange={(event) => onChange({ name: event.target.value })}
          >
            <option value="">{municipios.length ? t('gis.aoi.choose_municipio') : t('gis.aoi.load_first')}</option>
            {municipios.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
      )}
      {removable ? <button type="button" className={`${button} self-end`} aria-label={t('gis.aoi.remove_named', { title })} onClick={onRemove}>{t('gis.aoi.remove')}</button> : <span />}
    </li>
  );
}

function Results({ comparison, store, onDownload }) {
  const { t } = useT();
  const { result } = comparison;
  const standIns = (n) => t(n === 1 ? 'gis.aoi.stand_ins.one' : 'gis.aoi.stand_ins.other', { n });
  const outside = result.outside;
  return (
    <section aria-labelledby="ac-results" className="space-y-3 rounded-xl border border-border bg-card p-3">
      <h3 id="ac-results" className="font-semibold">{t('gis.aoi.results')}</h3>
      <p data-not-a-finding className="inline-block rounded-md border border-amber-500/60 bg-amber-500/10 px-2 py-1 text-sm font-semibold">{t('gis.aoi.not_a_finding')}</p>
      <div data-aoi-summary className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <caption className="sr-only">{t('gis.aoi.caption.areas')}</caption>
          <thead><tr><th scope="col">{t('gis.aoi.col.aoi')}</th><th scope="col">{t('gis.aoi.col.role')}</th><th scope="col">{t('gis.aoi.col.basis')}</th><th scope="col">{t('gis.aoi.col.area')}</th></tr></thead>
          <tbody>
            {result.aois.map((item, index) => (
              <tr key={item.id}>
                <th scope="row">{shownLabel(item, index, t)}</th>
                <td>{index === 0 ? t('gis.aoi.role.study') : t('gis.aoi.role.control')}</td>
                <td>{item.source}; {item.areaMethod}</td>
                <td>{(item.areaM2 / 1e6).toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <caption className="sr-only">{t('gis.aoi.caption.rates')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('gis.aoi.col.category')}</th>
              <th scope="col">{t('gis.aoi.col.study_records')}</th><th scope="col">{t('gis.aoi.col.study_rate')}</th>
              <th scope="col">{t('gis.aoi.col.control_records')}</th><th scope="col">{t('gis.aoi.col.control_rate')}</th>
              <th scope="col">{t('gis.aoi.col.ratio')}</th><th scope="col">{t('gis.aoi.col.p')}</th>
            </tr>
          </thead>
          <tbody>
            {result.rows.map((row) => (
              <tr key={row.key} data-comparison-row={row.key}>
                <th scope="row">{row.producer} · {row.stream} · {row.category}</th>
                <td>
                  <span data-study-count>{row.study.count}</span>
                  {row.study.undetermined ? <span data-study-stand-ins className="block text-muted-foreground">{standIns(row.study.undetermined)}</span> : null}
                </td>
                <td>{row.study.perKm2.toFixed(4)}</td>
                <td>
                  <span data-control-count>{row.controls.count}</span>
                  {row.controls.undetermined ? <span className="block text-muted-foreground">{standIns(row.controls.undetermined)}</span> : null}
                </td>
                <td>{row.controls.perKm2.toFixed(4)}</td>
                <td data-ratio>{formatRatio(row, t)}</td>
                <td data-p>{row.p === null ? '—' : formatP(row.p)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs" data-multiplicity>{t(result.multiplicityMessage.key, result.multiplicityMessage.values)}</p>
      <p className="text-xs" data-outside>{t(outside === 1 ? 'gis.aoi.outside.one' : 'gis.aoi.outside.other', { n: outside })}</p>
      <p className="text-xs text-muted-foreground" data-results-store>{storeBasisText(t, store)}</p>
      <button type="button" className={button} onClick={onDownload}>{t('gis.aoi.download')}</button>
    </section>
  );
}

export default function AoiComparison() {
  const { t } = useT();
  const query = useQuery({ queryKey: ['spatial-features', false, null], queryFn: () => federation.spatial.features({}) });
  const data = query.data;
  const colors = useMemo(() => categoryColors(data?.categories || []), [data]);
  const paint = useMemo(() => featurePaint(colors), [colors]);
  const [rows, setRows] = useState(() => [newRow('study'), newRow('control')]);
  const [boundary, setBoundary] = useState({ status: 'idle', layer: null, error: null });
  const [comparison, setComparison] = useState(null);
  const [errors, setErrors] = useState([]);

  const update = (id, patch) => setRows((previous) => previous.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  const controlsOnly = rows.filter((row) => row.role === 'control');

  async function loadBoundary() {
    setBoundary({ status: 'loading', layer: null, error: null });
    try {
      setBoundary({ status: 'loaded', layer: await acquireOnlineSource(MUNICIPIO_BOUNDARY_SOURCE_ID), error: null });
    } catch (error) {
      setBoundary({ status: 'error', layer: null, error: error.message });
    }
  }

  function compare() {
    const boundaries = boundary.layer?.geojson || null;
    const built = [];
    const problems = [];
    rows.forEach((row) => {
      const title = titleOf(row, controlsOnly, t);
      try {
        built.push(row.kind === 'municipio'
          ? aoiFromMunicipio(row.id, row.name, boundaries)
          : aoiFromBbox(row.id, receiptLabel(row, controlsOnly), row.text));
      } catch (error) {
        problems.push(`${title}: ${error.i18n ? t(error.i18n.key, error.i18n.values) : error.message}`);
      }
    });
    if (problems.length) {
      setErrors(problems);
      setComparison(null);
      return;
    }
    const result = compareAois({ features: data.features, study: built[0], controls: built.slice(1) });
    if (result.errors) {
      // The AOIs an error names are shown as the results table would name them.
      setErrors(result.errorMessages.map(({ key, aois }) => t(key, Object.fromEntries(
        Object.entries(aois).map(([name, item]) => [name, shownLabel(item, built.indexOf(item), t)])))));
      setComparison(null);
      return;
    }
    setErrors([]);
    setComparison({ result, generatedAt: new Date().toISOString() });
  }

  const outline = useMemo(() => featureCollection((comparison?.result.aois || []).map((item, index) => (
    { type: 'Feature', geometry: item.geometry, properties: { role: index === 0 ? 'study' : 'control', label: item.label } }))), [comparison]);

  return (
    <div className="space-y-4" data-aoi-comparison>
      <div>
        <h2 className="text-lg font-semibold">{t('gis.aoi.heading')}</h2>
        <p className="text-sm text-muted-foreground">{t('gis.aoi.blurb')}</p>
      </div>
      {query.isLoading ? <p role="status" className="text-sm text-muted-foreground">{t('gis.records.loading')}</p> : null}
      {query.isError ? (
        <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          {t('gis.records.error', { message: query.error?.message })}
        </div>
      ) : null}
      {data ? (
        <>
          <p role="note" data-store-basis className="rounded-md border border-amber-500/60 bg-amber-500/10 p-2 text-sm">{storeBasisText(t, data.store)}</p>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,32rem)]">
            <div className="h-[380px] overflow-hidden rounded-xl border border-border">
              <Suspense fallback={<div className="flex h-full items-center justify-center text-sm text-muted-foreground">{t('gis.map.loading')}</div>}>
                <PropertyMapCanvas
                  testId="aoi-map" label={t('gis.aoi.map_label')}
                  basemap={PROPERTY_MAP_BASEMAPS.cartoDark} initialView={INITIAL_VIEW} features={data.features} paint={paint}
                  outline={outline} outlineStyle={ROLE_OUTLINE} selectedId={null} intelPoint={null} radiusM={0} focusPoint={null}
                  onSelectFeature={() => {}} onPickPoint={() => {}}
                />
              </Suspense>
            </div>
            <section aria-labelledby="ac-aois" className="space-y-2 rounded-xl border border-border bg-card p-3">
              <h3 id="ac-aois" className="font-semibold">{t('gis.aoi.areas')}</h3>
              <p className="text-xs text-muted-foreground">{t('gis.aoi.areas_note')}</p>
              <ul className="space-y-2">
                {rows.map((row) => (
                  <AoiRow
                    key={row.id} row={row} title={titleOf(row, controlsOnly, t)}
                    boundaries={boundary.layer?.geojson} removable={row.role === 'control' && controlsOnly.length > 1}
                    onChange={(patch) => update(row.id, patch)} onRemove={() => setRows((previous) => previous.filter((item) => item.id !== row.id))}
                  />
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={button} onClick={() => setRows((previous) => [...previous, newRow('control')])}>{t('gis.aoi.add_control')}</button>
                <button type="button" className={button} onClick={loadBoundary} disabled={boundary.status === 'loading'}>
                  {boundary.status === 'loading' ? t('gis.aoi.boundaries.loading') : t('gis.aoi.boundaries.load')}
                </button>
                <button type="button" className={button} onClick={compare}>{t('gis.aoi.compare')}</button>
              </div>
              {boundary.status === 'error' ? <p role="alert" className="text-xs text-destructive">{t('gis.aoi.boundaries.error', { message: boundary.error })}</p> : null}
              {errors.length ? (
                <ul role="alert" className="list-disc pl-4 text-sm text-destructive">{errors.map((message) => <li key={message}>{message}</li>)}</ul>
              ) : null}
            </section>
          </div>
          {comparison ? (
            <Results
              comparison={comparison} store={data.store}
              onDownload={() => downloadText('aoi-comparison.json', JSON.stringify(comparisonReceipt({
                result: comparison.result, store: data.store, generatedAt: comparison.generatedAt,
              }), null, 2), 'application/json')}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
