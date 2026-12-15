import React from 'react';
import { Link } from 'react-router-dom';
import IdCode from '@/components/shared/IdCode';
import { PRECISION_KEY } from '@/pages/Timeline';
import { useT } from '@/i18n/useT';
import { CaseLinks, ResearchRecordList, chip } from '@/components/research/ResearchRecords';
import { cn } from '@/lib/utils';

// OVNIS page tabs for the reports workspace (TWIN-013/222/223) and the show log
// (TWIN-009/208..210/218/221). Both read OVNIS's exported records; a report is
// a deterministic restatement of one case with its receipt, and the show log
// lists only episodes a curator recorded with their primary source.

export function ReportsWorkspace() {
  const { t } = useT();
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        {t('research.ovnis.reports.note')}
      </p>
      <ResearchRecordList kind="reports" emptyText={t('research.ovnis.reports.empty')}>
        {(row) => {
          const report = row.attributes.report || {};
          const recorded = report.case || {};
          const unresolved = (report.unresolved || []).length;
          const candidates = (report.linked?.manifestation_candidates || []).length;
          return (
            <div className="flex flex-wrap items-center justify-between gap-3" data-report-row={report.case_id}>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <IdCode>{row.record_id}</IdCode>
                  {recorded.object_type ? <span className={cn(chip, 'border-border text-muted-foreground')}>{recorded.object_type}</span> : null}
                </div>
                <p className="text-sm">
                  {recorded.date_local || t('case.undated')}{' '}
                  <span className="text-xs text-muted-foreground">({t(PRECISION_KEY[recorded.temporal_precision] || 'timeline.precision.undated')})</span>
                  {' · '}{recorded.municipality || recorded.location_name || t('case.place.none')}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t(unresolved === 1 ? 'research.ovnis.reports.unresolved.one' : 'research.ovnis.reports.unresolved.other', { n: unresolved })} ·
                  {' '}{t(candidates === 1 ? 'research.ovnis.reports.candidates.one' : 'research.ovnis.reports.candidates.other', { n: candidates })} ·
                  {' '}{t('research.ovnis.reports.receipt')} <span className="font-mono">{String(report.receipt?.report_sha256 || '').slice(0, 12)}</span>
                </p>
              </div>
              <Link className="text-sm text-primary underline" to={`/research/case/${encodeURIComponent(report.case_id)}`}>
                {t('research.ovnis.reports.open')}
              </Link>
            </div>
          );
        }}
      </ResearchRecordList>
    </div>
  );
}

export function ShowLog() {
  const { t } = useT();
  return (
    <ResearchRecordList
      kind="episodes"
      emptyText={t('research.ovnis.episodes.empty')}
    >
      {(episode) => {
        const a = episode.attributes;
        const code = [a.season != null ? `S${a.season}` : null, a.episode != null ? `E${a.episode}` : null].filter(Boolean).join(' ');
        return (
          <div className="space-y-1" data-episode={episode.record_id}>
            <p className="text-xs text-muted-foreground">{a.series}{code ? ` · ${code}` : ''}{a.air_date ? ` · ${t('research.ovnis.episodes.aired', { date: a.air_date })}` : ''}</p>
            <p className="text-sm font-semibold text-foreground">{a.title}</p>
            <p className="text-xs">
              {/^https?:\/\//i.test(a.primary_source_url || '') ? (
                <a className="text-primary underline" href={a.primary_source_url} target="_blank" rel="noreferrer noopener">{t('research.ovnis.episodes.primary_source')}</a>
              ) : null}
            </p>
            <p className="text-xs">{t('research.cases')} <CaseLinks caseIds={episode.case_ids} /></p>
          </div>
        );
      }}
    </ResearchRecordList>
  );
}
