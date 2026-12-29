import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { useTableFilter } from "@/hooks/useTableFilter";

const ROWS = [
  { id: 1, name: "AARO Case Archive", tier: "T1" },
  { id: 2, name: "NWPS river gauges", tier: "T2" },
];
const SEARCH_KEYS = ["name"];
const FILTERS = [{ key: "tier", label: "Tier", options: ["T1", "T2"] }];
const KEY = "test:table-filter:v1";

const ids = (result) => result.current.filtered.map((r) => r.id);

describe("useTableFilter", () => {
  beforeEach(() => sessionStorage.clear());

  it("starts unfiltered and writes nothing to sessionStorage without a storage key", () => {
    const { result } = renderHook(() => useTableFilter(ROWS, SEARCH_KEYS, FILTERS));
    expect(ids(result)).toEqual([1, 2]);
    act(() => result.current.filterBarProps.onSearch("nwps"));
    expect(ids(result)).toEqual([2]);
    expect(sessionStorage.length).toBe(0);
  });

  it("keeps the search and filters for the session under the storage key", () => {
    const first = renderHook(() => useTableFilter(ROWS, SEARCH_KEYS, FILTERS, KEY));
    act(() => {
      first.result.current.filterBarProps.onSearch("a");
      first.result.current.filterBarProps.onFilterChange("tier", "T1");
    });
    expect(ids(first.result)).toEqual([1]);
    expect(JSON.parse(sessionStorage.getItem(KEY))).toEqual({ search: "a", filters: { tier: "T1" } });
    first.unmount();

    // Coming back to the page: a fresh mount restores what was saved.
    const second = renderHook(() => useTableFilter(ROWS, SEARCH_KEYS, FILTERS, KEY));
    expect(second.result.current.filterBarProps.search).toBe("a");
    expect(second.result.current.filterBarProps.filters[0].value).toBe("T1");
    expect(ids(second.result)).toEqual([1]);
  });

  it("falls back to the defaults when the saved value is unreadable or the wrong shape", () => {
    sessionStorage.setItem(KEY, "{not json");
    const broken = renderHook(() => useTableFilter(ROWS, SEARCH_KEYS, FILTERS, KEY));
    expect(ids(broken.result)).toEqual([1, 2]);
    broken.unmount();

    sessionStorage.setItem(KEY, JSON.stringify({ search: 7, filters: { tier: null, gone: "x" } }));
    const wrong = renderHook(() => useTableFilter(ROWS, SEARCH_KEYS, FILTERS, KEY));
    expect(wrong.result.current.filterBarProps.search).toBe("");
    expect(wrong.result.current.filterBarProps.filters[0].value).toBe("all");
    expect(ids(wrong.result)).toEqual([1, 2]);
  });
});
