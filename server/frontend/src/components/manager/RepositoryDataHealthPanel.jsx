import React from "react";
import { Button } from "@/components/ui/button";
import { enumLabel } from "@/i18n";
import { useT } from "@/i18n/useT";

const ACTIONS = [
  ["fetch", 'ops.repo.action.fetch'],
  ["export", 'ops.repo.action.export'],
  ["audit", 'ops.repo.action.audit'],
  ["repair", 'ops.repo.action.repair'],
];

function stateLabel(state, t) {
  switch (state) {
    case "ACTIVE_ARTIFACT":
      return t('ops.repo.state.active');
    case "CONNECTED_NO_ACTIVE_ARTIFACT":
      return t('ops.repo.state.connected_none');
    case "ARTIFACT_ERROR":
      return t('ops.repo.state.artifact_error');
    case "UNAVAILABLE":
      return t('ops.repo.state.unavailable');
    default:
      return state || t('ops.repo.state.unknown');
  }
}

export default function RepositoryDataHealthPanel({ repositories = [], operations = [], onSelect }) {
  const { t } = useT();
  const byId = new Map(operations.map((operation) => [operation.operationId, operation]));

  if (!repositories.length) {
    return (
      <p className="text-sm text-muted-foreground">
        {t('ops.repo.none')}
      </p>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
      {repositories.map((repo) => (
        <div key={repo.repo} className="rounded-lg border border-border p-3 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
            <div className="min-w-0">
              <p className="font-mono text-sm truncate">{repo.repo}</p>
              <p className="text-xs text-muted-foreground truncate">
                {repo.repositoryFullName || repo.bindingError || t('ops.repo.identity_unavailable')}
              </p>
            </div>
            <span className="text-[11px] font-medium text-muted-foreground">
              {stateLabel(repo.state, t)}
            </span>
          </div>

          <div className="text-xs text-muted-foreground space-y-1">
            <p>
              {t('ops.repo.operations', { enabled: repo.enabledOperations, declared: repo.declaredOperations })}
            </p>
            {repo.activeArtifact ? (
              <p className="font-mono truncate">
                {t('ops.repo.active_artifact', { id: repo.activeArtifact.artifact_id, digest: repo.activeArtifact.sha256?.slice(0, 12) ?? '' })}
              </p>
            ) : (
              <p>{t('ops.repo.no_active_artifact')}</p>
            )}
            {repo.lastReceipt && (
              <p className="truncate">
                {t('ops.repo.last_run', { operation: repo.lastReceipt.operationId, status: enumLabel(t, repo.lastReceipt.status) })}
              </p>
            )}
          </div>

          {(repo.bindingError || repo.artifactError) && (
            <p className="text-xs text-status-warning-fg">
              {repo.bindingError || repo.artifactError}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            {ACTIONS.map(([key, labelKey]) => {
              const label = t(labelKey);
              const operationId = repo.quickActions?.[key];
              const operation = operationId ? byId.get(operationId) : null;
              const disabled = !operation || !operation.enabled;
              const reason = !operation
                ? t('ops.repo.no_action', { action: label.toLowerCase() })
                : operation.enablementReason || t('ops.repo.policy_disabled');
              return (
                <Button
                  key={key}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={disabled}
                  title={disabled ? reason : operation.operationId}
                  onClick={() => operation && !disabled && onSelect(operation)}
                >
                  {label}
                </Button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
