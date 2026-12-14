import React from 'react';
import { useT } from '@/i18n/useT';

// `/gis?view=property-map` opens the Property Map, `/gis?view=digital-twin` the
// Digital Twin, `/gis?view=interpretive-layers` the subsurface and interpretive
// layers and `/gis?view=aoi-comparison` the negative-control comparison (Phase 5);
// the workbench stays the default view, so existing /gis links keep working.
export const GIS_VIEWS = Object.freeze([
  Object.freeze({ id: 'workbench', label: 'Workbench', labelKey: 'gis.view.workbench' }),
  Object.freeze({ id: 'property-map', label: 'Property Map', labelKey: 'gis.view.property_map' }),
  Object.freeze({ id: 'digital-twin', label: 'Digital Twin', labelKey: 'gis.view.digital_twin' }),
  Object.freeze({ id: 'interpretive-layers', label: 'Subsurface & interpretive', labelKey: 'gis.view.interpretive' }),
  Object.freeze({ id: 'aoi-comparison', label: 'AOI comparison', labelKey: 'gis.view.aoi' }),
]);

export function gisViewFrom(searchParams) {
  const view = searchParams.get('view');
  return GIS_VIEWS.some((item) => item.id === view) ? view : 'workbench';
}

export default function GisViewSwitch({ view, setSearchParams }) {
  const { t } = useT();
  return (
    <div role="group" aria-label={t('gis.view.label')} className="inline-flex max-w-full flex-wrap gap-1 rounded-md border border-border bg-muted/30 p-1">
      {GIS_VIEWS.map((item) => (
        <button
          key={item.id} type="button" aria-pressed={view === item.id}
          className={`min-h-[44px] rounded px-3 text-sm ${view === item.id ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground'}`}
          onClick={() => setSearchParams((previous) => {
            const next = new URLSearchParams(previous);
            if (item.id === 'workbench') next.delete('view'); else next.set('view', item.id);
            next.delete('panel');
            return next;
          })}
        >{t(item.labelKey)}</button>
      ))}
    </div>
  );
}
