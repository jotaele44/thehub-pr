import { useState, useMemo, useEffect } from "react";

// Generic client-side search + select filtering.
// searchKeys: array of row keys to match against the search string.
// filterDefs: [{ key, label, options }]
// storageKey (optional): keep the search and filters in sessionStorage under this
// key, so they survive leaving the page and coming back within the browser session.
export function useTableFilter(rows, searchKeys, filterDefs = [], storageKey) {
  const [saved] = useState(() => {
    if (!storageKey) return null;
    try { return JSON.parse(sessionStorage.getItem(storageKey)); } catch { return null; }
  });
  const [search, setSearch] = useState(typeof saved?.search === "string" ? saved.search : "");
  const [filters, setFilters] = useState(() => Object.fromEntries(
    filterDefs.map((f) => [f.key, typeof saved?.filters?.[f.key] === "string" ? saved.filters[f.key] : "all"])
  ));
  useEffect(() => {
    if (!storageKey) return;
    try { sessionStorage.setItem(storageKey, JSON.stringify({ search, filters })); } catch { /* storage unavailable */ }
  }, [storageKey, search, filters]);

  const onFilterChange = (key, value) => setFilters((f) => ({ ...f, [key]: value }));

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      const matchSearch = !q || searchKeys.some((k) => String(row[k] ?? "").toLowerCase().includes(q));
      const matchFilters = filterDefs.every((f) => filters[f.key] === "all" || String(row[f.key]) === filters[f.key]);
      return matchSearch && matchFilters;
    });
  }, [rows, search, filters, searchKeys, filterDefs]);

  const filterBarProps = {
    search,
    onSearch: setSearch,
    filters: filterDefs.map((f) => ({ ...f, value: filters[f.key] })),
    onFilterChange,
  };

  return { filtered, filterBarProps };
}