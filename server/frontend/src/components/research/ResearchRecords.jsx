import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { federation } from '@/api/federationClient';
import IdCode from '@/components/shared/IdCode';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n/useT';

// Shared pieces for the OVNIS research views (Research Hub, case
// reconstruction, reports, show log). Every list reads one research kind from
// /api/research/records/{kind}; an empty ledger says so instead of rendering a
// silent empty list, because OVNIS records research only through curators.

export const chip = 'inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold';

export const FALSIFICATION_LABELS = {
  identity_errors: 'Identity errors',
  duplicate_manifestations: 'Duplicate manifestations',
  ordinary_explanations: 'Ordinary explanations',
  background_prevalence: 'Background prevalence',
  missing_data: 'Missing data',
  source_dependence: 'Source dependence',
  temporal_mismatch: 'Temporal mismatch',
  geometry_uncertainty: 'Geometry uncertainty',
  contradictions: 'Contradictions',
};

// The same nine checks as catalogue keys, for the language on screen.
const FALSIFICATION_KEY = {
  identity_errors: 'research.falsification.identity_errors',
  duplicate_manifestations: 'research.falsification.duplicate_manifestations',
  ordinary_explanations: 'research.falsification.ordinary_explanations',
  background_prevalence: 'research.falsification.background_prevalence',
  missing_data: 'research.falsification.missing_data',
  source_dependence: 'research.falsification.source_dependence',
  temporal_mismatch: 'research.falsification.temporal_mismatch',
  geometry_uncertainty: 'research.falsification.geometry_uncertainty',
  contradictions: 'research.falsification.contradictions',
};

// What a status means. The status itself is the recorded value and is shown as recorded.
const STATUS_NOTE_KEY = {
  CANDIDATE: 'research.status.candidate_note',
  ACCEPTED: 'research.status.accepted_note',
};

export function StatusBadge({ status, origin }) {
  const { t } = useT();
  if (!status) return null;
  const noteKey = origin === 'COMPUTED' && status === 'CANDIDATE' ? 'research.status.computed_note' : STATUS_NOTE_KEY[status];
  const note = noteKey ? t(noteKey) : undefined;
  return (
    <span className={cn(chip, 'border-border text-foreground')} data-record-status={status} title={note}>
      {status}{note ? <span className="ml-1 font-normal text-muted-foreground">· {note}</span> : null}
    </span>
  );
}

export function CaseLink({ caseId }) {
  return (
    <Link className="text-primary underline" to={`/research/case/${encodeURIComponent(caseId)}`} data-case-link={caseId}>
      <IdCode>{caseId}</IdCode>
    </Link>
  );
}

export function CaseLinks({ caseIds }) {
  const { t } = useT();
  if (!caseIds?.length) return <span className="text-muted-foreground">{t('research.no_case')}</span>;
  return (
    <span className="inline-flex flex-wrap gap-2">
      {caseIds.map((caseId) => <CaseLink key={caseId} caseId={caseId} />)}
    </span>
  );
}

export function SourceRefs({ refs }) {
  const { t } = useT();
  if (!refs?.length) return <span className="text-muted-foreground">{t('research.no_source')}</span>;
  return (
    <ul className="space-y-1">
      {refs.map((ref, index) => (
        <li key={`${ref.case_id || ref.source_id}-${index}`} className="text-xs">
          {ref.case_id ? <>{t('research.ref.case')} <CaseLink caseId={ref.case_id} /></> : <>{t('research.ref.registry')} <IdCode>{ref.source_id}</IdCode></>}
          {' · '}{ref.locator}
          {ref.quote ? <q className="ml-1 text-muted-foreground">{ref.quote}</q> : null}
        </li>
      ))}
    </ul>
  );
}

export function EmptyLedger({ children }) {
  return (
    <p role="status" className="rounded-xl border border-border bg-card shadow-sm p-4 text-sm text-muted-foreground" data-empty-ledger>
      {children}
    </p>
  );
}

/** One research kind, page by page. `children(record)` renders a record. */
export function ResearchRecordList({ kind, emptyText, params = {}, children }) {
  const { t } = useT();
  const [cursor, setCursor] = useState(undefined);
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['research-records', kind, params, cursor],
    queryFn: () => federation.research.records(kind, { ...params, cursor }),
  });
  if (isLoading) return <p role="status" className="text-sm text-muted-foreground">{t('shared.loading')}</p>;
  if (isError) {
    return (
      <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
        {t('research.records.unavailable', { message: String(error?.message || error) })}
      </div>
    );
  }
  if (data.kind_status === 'NONE_RECORDED') return <EmptyLedger>{emptyText}</EmptyLedger>;
  return (
    <div className="space-y-3" data-research-kind={kind}>
      <p className="text-xs text-muted-foreground" data-research-summary>
        {t('research.records.summary', { matched: data.matched, total: data.total })}
      </p>
      <ul className="space-y-3">
        {data.records.map((record) => (
          <li key={record.record_id} className="rounded-xl border border-border bg-card shadow-sm p-4" data-research-record={record.record_id}>
            {children(record)}
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        {cursor ? (
          <button type="button" className="min-h-[44px] rounded-md border border-border px-3 text-sm" onClick={() => setCursor(undefined)}>
            {t('research.first_page')}
          </button>
        ) : null}
        {data.next_cursor ? (
          <button type="button" className="min-h-[44px] rounded-md border border-border px-3 text-sm" onClick={() => setCursor(data.next_cursor)}>
            {t('research.more')}
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function FalsificationChecklist({ checks }) {
  const { t } = useT();
  return (
    <table className="mt-2 w-full text-left text-xs">
      <caption className="sr-only">{t('research.falsification.caption')}</caption>
      <thead>
        <tr className="text-muted-foreground">
          <th scope="col" className="py-1 pr-3 font-medium">{t('research.falsification.check')}</th>
          <th scope="col" className="py-1 pr-3 font-medium">{t('field.status')}</th>
          <th scope="col" className="py-1 font-medium">{t('research.falsification.note')}</th>
        </tr>
      </thead>
      <tbody>
        {Object.keys(FALSIFICATION_LABELS).map((key) => {
          const check = checks?.[key] || {};
          return (
            <tr key={key} className="border-t border-border" data-falsification-check={key}>
              <th scope="row" className="py-1 pr-3 font-normal">{t(FALSIFICATION_KEY[key])}</th>
              <td className="py-1 pr-3 font-mono">{check.status || 'NOT_RUN'}</td>
              <td className="py-1">{check.note || ''}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function CandidateSignals({ signals }) {
  const { t } = useT();
  if (!signals) return null;
  return (
    <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4" data-candidate-signals>
      <div><dt className="text-muted-foreground">{t('research.signal.dates')}</dt><dd>{signals.date_relation === 'IDENTICAL_RECORDED_DATE' ? t('research.signal.dates.identical') : t('research.signal.dates.coarser')}</dd></div>
      <div><dt className="text-muted-foreground">{t('research.signal.place')}</dt><dd>{signals.place_basis === 'MUNICIPALITY' ? t('research.signal.place.municipality') : t('research.signal.place.text')}</dd></div>
      <div><dt className="text-muted-foreground">{t('research.signal.similarity')}</dt><dd>{Math.round((signals.narrative_similarity || 0) * 100)}%</dd></div>
      <div><dt className="text-muted-foreground">{t('research.signal.same_source')}</dt><dd>{signals.same_source ? t('research.signal.yes') : t('research.signal.no')}</dd></div>
    </dl>
  );
}
