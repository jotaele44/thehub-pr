import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ScanSearch } from 'lucide-react';
import { federation } from '@/api/federationClient';
import PageHeader from '@/components/shared/PageHeader';
import ProvenanceInspector from '@/components/evidence/ProvenanceInspector';
import { entityHref } from '@/lib/deepLinks';
import { useT } from '@/i18n/useT';

// Deep-linkable provenance inspector: /evidence/:collection/:id renders the
// FEDERATION_EVIDENCE_OBJECT_V1 view of one Hub store record.
export default function EvidenceInspector() {
  const { collection, id } = useParams();
  const { t } = useT();
  const { data, isLoading, error } = useQuery({
    queryKey: ['evidence', collection, id],
    queryFn: () => federation.evidence.get(collection, id),
    retry: false,
  });

  return (
    <div>
      <PageHeader
        icon={ScanSearch}
        title={t('evidence.page.title')}
        description={t('evidence.page.description')}
      />
      {isLoading ? (
        <p role="status" className="text-sm text-muted-foreground">{t('evidence.page.loading')}</p>
      ) : error ? (
        <div role="alert" className="rounded-xl border border-border bg-card shadow-sm p-4 text-sm">
          {error.status === 404
            ? t('evidence.page.not_found', { collection, id })
            : t('evidence.page.error', { message: error.message })}
        </div>
      ) : data ? (
        <>
          <h2 className="mb-1 text-lg font-semibold text-foreground">{data.title}</h2>
          <p className="mb-4 text-xs text-muted-foreground">
            {data.canonical_type} · {data.producer_repo} · <span className="font-mono-id">{data.id}</span>
            {data.stream === 'entities' ? (
              <> · <Link className="text-primary underline" to={entityHref(data.producer_record_id)}>{t('evidence.entity_composition')}</Link></>
            ) : null}
          </p>
          <ProvenanceInspector evidence={data} />
        </>
      ) : null}
    </div>
  );
}
