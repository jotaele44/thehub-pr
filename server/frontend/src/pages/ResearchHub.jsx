import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { FlaskConical } from 'lucide-react';
import { federation } from '@/api/federationClient';
import PageHeader from '@/components/shared/PageHeader';
import IdCode from '@/components/shared/IdCode';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import ResearchAssistant from '@/pages/ResearchAssistant';
import {
  CandidateSignals, CaseLink, CaseLinks, EmptyLedger, FalsificationChecklist, ResearchRecordList, SourceRefs,
  StatusBadge, chip,
} from '@/components/research/ResearchRecords';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n/useT';

// Research Hub (TWIN-004, TWIN-164..175; FDX-013..017). OVNIS owns the
// research record and curators write it; this page renders what the Hub store
// holds. Empty ledgers say so, computed duplicate pairs stay candidates, and
// the LLM research assistant keeps its own tab, unchanged.
export const RESEARCH_TABS = [
  { value: 'topics', label: 'Topics' },
  { value: 'hypotheses', label: 'Hypotheses' },
  { value: 'contradictions', label: 'Contradictions' },
  { value: 'candidates', label: 'Duplicate candidates' },
  { value: 'queue', label: 'Queue' },
  { value: 'assistant', label: 'Assistant' },
];
// The same tab names as catalogue keys, for the language on screen.
const TAB_KEY = {
  topics: 'research.tab.topics',
  hypotheses: 'research.tab.hypotheses',
  contradictions: 'research.tab.contradictions',
  candidates: 'research.tab.candidates',
  queue: 'research.tab.queue',
  assistant: 'research.tab.assistant',
};

function TopicFindings({ findingIds }) {
  const { t } = useT();
  const { data, isLoading } = useQuery({
    queryKey: ['research-records', 'findings', 'all'],
    queryFn: () => federation.research.records('findings', { limit: 200 }),
  });
  if (isLoading) return <p role="status" className="text-xs text-muted-foreground">{t('research.findings.loading')}</p>;
  const findings = (data?.records || []).filter((f) => findingIds.includes(f.record_id));
  if (!findings.length) return <p className="text-xs text-muted-foreground">{t('research.findings.none')}</p>;
  return (
    <ul className="mt-3 space-y-3 border-l-2 border-border pl-4" data-topic-findings>
      {findings.map((finding) => (
        <li key={finding.record_id} data-finding={finding.record_id}>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <IdCode>{finding.record_id}</IdCode>
            <StatusBadge status={finding.status} />
            <span className={cn(chip, 'border-border text-muted-foreground')}>{finding.attributes.epistemic_class}</span>
          </div>
          <p className="mt-1 text-sm text-foreground">{finding.attributes.statement}</p>
          {finding.attributes.interpretation_basis ? (
            <p className="text-xs text-muted-foreground">{t('research.interpretation_basis', { basis: finding.attributes.interpretation_basis })}</p>
          ) : null}
          <div className="mt-1"><SourceRefs refs={finding.attributes.source_refs} /></div>
        </li>
      ))}
    </ul>
  );
}

function TopicCard({ topic }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  return (
    <li className="rounded-xl border border-border bg-card shadow-sm p-4" data-topic-card={topic.record_id}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <IdCode>{topic.record_id}</IdCode>
        <StatusBadge status={topic.status} />
        {(topic.attributes.tags || []).map((tag) => (
          <span key={tag} className={cn(chip, 'border-border text-muted-foreground')}>{tag}</span>
        ))}
      </div>
      <h2 className="mt-1 text-base font-semibold text-foreground">{topic.attributes.title}</h2>
      <p className="text-sm text-muted-foreground">{topic.attributes.scope}</p>
      <p className="mt-2 text-xs text-foreground" data-topic-counts>
        {t(topic.finding_count === 1 ? 'research.topic.findings.one' : 'research.topic.findings.other', { n: topic.finding_count })} ·{' '}
        <span title={topic.source_count_basis}>{t(topic.source_count === 1 ? 'research.topic.sources.one' : 'research.topic.sources.other', { n: topic.source_count })}</span>
      </p>
      <button
        type="button"
        className="mt-2 min-h-[44px] rounded-md border border-border px-3 text-sm"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? t('research.topic.hide') : t('research.topic.view')}
      </button>
      {open ? <TopicFindings findingIds={topic.finding_ids} /> : null}
    </li>
  );
}

function TopicsTab({ overview }) {
  const { t } = useT();
  if (!overview.topics.length) {
    return <EmptyLedger>{t('research.empty.topics')}</EmptyLedger>;
  }
  return <ul className="space-y-3">{overview.topics.map((topic) => <TopicCard key={topic.record_id} topic={topic} />)}</ul>;
}

function Overview({ overview }) {
  const { t } = useT();
  const kinds = overview.kinds;
  const items = [
    ['research.overview.topics', kinds.topics.total], ['research.overview.findings', kinds.findings.total],
    ['research.overview.hypotheses', kinds.hypotheses.total], ['research.overview.contradictions', kinds.contradictions.total],
    ['research.overview.candidates', kinds.adjudications.computed_candidates],
    ['research.overview.adjudications', kinds.adjudications.curated_decisions], ['research.overview.queue', kinds.queue.total],
    ['research.overview.reports', kinds.reports.total],
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-research-overview>
      {items.map(([label, value]) => (
        <div key={label} className="rounded-xl border border-border bg-card shadow-sm p-3">
          <dt className="text-xs text-muted-foreground">{t(label)}</dt>
          <dd className="text-xl font-semibold text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function ResearchHub() {
  const { t } = useT();
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const tab = RESEARCH_TABS.some((item) => item.value === requested) ? requested : 'topics';
  const { data: overview, isLoading, isError, error } = useQuery({
    queryKey: ['research-overview'],
    queryFn: () => federation.research.overview(),
  });

  const selectTab = (value) => {
    const next = new URLSearchParams(params);
    next.set('tab', value);
    setParams(next);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        icon={FlaskConical}
        title={t('research.hub.title')}
        description={t('research.hub.description')}
      />
      {isLoading ? <p role="status" className="text-sm text-muted-foreground">{t('research.loading')}</p> : null}
      {isError ? (
        <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          {t('research.unavailable', { message: String(error?.message || error) })}
        </div>
      ) : null}
      {overview?.producer_status === 'NO_DATA' ? (
        <EmptyLedger>{t('research.no_data')}</EmptyLedger>
      ) : null}
      {overview ? <Overview overview={overview} /> : null}

      <Tabs value={tab} onValueChange={selectTab} className="w-full">
        <TabsList className="mb-4 h-auto flex-wrap">
          {RESEARCH_TABS.map((item) => <TabsTrigger key={item.value} value={item.value}>{t(TAB_KEY[item.value])}</TabsTrigger>)}
        </TabsList>

        <TabsContent value="topics">{overview ? <TopicsTab overview={overview} /> : null}</TabsContent>

        <TabsContent value="hypotheses">
          <ResearchRecordList kind="hypotheses" emptyText={t('research.empty.hypotheses')}>
            {(hypothesis) => (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <IdCode>{hypothesis.record_id}</IdCode><StatusBadge status={hypothesis.status} />
                </div>
                <p className="mt-1 text-sm text-foreground">{hypothesis.attributes.statement}</p>
                <p className="mt-1 text-xs">{t('research.cases')} <CaseLinks caseIds={hypothesis.case_ids} /></p>
                <FalsificationChecklist checks={hypothesis.attributes.falsification} />
              </>
            )}
          </ResearchRecordList>
        </TabsContent>

        <TabsContent value="contradictions">
          <ResearchRecordList kind="contradictions" emptyText={t('research.empty.contradictions')}>
            {(contradiction) => (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <IdCode>{contradiction.record_id}</IdCode><StatusBadge status={contradiction.status} />
                </div>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  {['claim_a', 'claim_b'].map((side) => (
                    <blockquote key={side} className="rounded-md border border-border p-3 text-sm">
                      <p>{contradiction.attributes[side]?.text}</p>
                      <SourceRefs refs={contradiction.attributes[side]?.source_ref ? [contradiction.attributes[side].source_ref] : []} />
                    </blockquote>
                  ))}
                </div>
                {contradiction.attributes.adjudication ? (
                  <p className="mt-2 text-xs">{t('research.adjudication', { adjudication: contradiction.attributes.adjudication, rationale: contradiction.attributes.rationale })}</p>
                ) : null}
              </>
            )}
          </ResearchRecordList>
        </TabsContent>

        <TabsContent value="candidates">
          <p className="mb-3 text-xs text-muted-foreground">
            {t('research.candidates.note')}
          </p>
          <ResearchRecordList kind="adjudications" emptyText={t('research.candidates.empty')}>
            {(pair) => (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <IdCode>{pair.record_id}</IdCode><StatusBadge status={pair.status} origin={pair.origin} />
                </div>
                <p className="mt-1 text-sm">
                  <CaseLink caseId={pair.attributes.case_a} /> {t('research.pair.and')} <CaseLink caseId={pair.attributes.case_b} />
                </p>
                <CandidateSignals signals={pair.attributes.signals} />
                {pair.origin === 'CURATED' ? (
                  <p className="mt-1 text-xs">{t('research.reviewed_by', { name: pair.attributes.reviewed_by, rationale: pair.attributes.rationale })}</p>
                ) : null}
              </>
            )}
          </ResearchRecordList>
        </TabsContent>

        <TabsContent value="queue">
          <ResearchRecordList kind="queue" emptyText={t('research.empty.queue')}>
            {(item) => (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <IdCode>{item.record_id}</IdCode><StatusBadge status={item.status} />
                  <span className={cn(chip, 'border-border text-muted-foreground')}>{item.attributes.kind}</span>
                </div>
                <p className="mt-1 text-sm text-foreground">{item.attributes.question}</p>
                <p className="mt-1 text-xs">{t('research.cases')} <CaseLinks caseIds={item.case_ids} /></p>
              </>
            )}
          </ResearchRecordList>
        </TabsContent>

        <TabsContent value="assistant">
          <ResearchAssistant />
        </TabsContent>
      </Tabs>
    </div>
  );
}
