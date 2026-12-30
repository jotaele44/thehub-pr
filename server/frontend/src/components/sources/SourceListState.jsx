import React from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/useT";

// Wraps a list that reads one useEntityData query; spread that query in as props.
// A failed request shows an alert with Retry in place of the list, so a failure
// is not mistaken for an empty collection. The first request shows a loading
// line. Otherwise the list (children) renders as it is.
export default function SourceListState({ isError, isFetching, hasFetched, refetch, failureKey = "sources.list_unavailable", children }) {
  const { t } = useT();
  if (isError) {
    return (
      <div role="alert" className="rounded-md border border-border p-4">
        <p>{t(failureKey)}</p>
        <Button className="mt-3" variant="outline" onClick={() => refetch()}>{t("sources.list_retry")}</Button>
      </div>
    );
  }
  if (!hasFetched && isFetching) return <p role="status">{t("shared.loading")}</p>;
  return children;
}
