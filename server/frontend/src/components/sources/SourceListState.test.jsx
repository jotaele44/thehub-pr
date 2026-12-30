import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { axe } from "vitest-axe";
import SourceListState from "./SourceListState";

const list = <ul><li>row</li></ul>;

describe("SourceListState", () => {
  it("renders the list once the query has an answer", () => {
    render(<SourceListState isError={false} isFetching={false} hasFetched refetch={vi.fn()}>{list}</SourceListState>);
    expect(screen.getByText("row")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("shows a loading line during the first request only", () => {
    const { rerender } = render(
      <SourceListState isError={false} isFetching hasFetched={false} refetch={vi.fn()}>{list}</SourceListState>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Loading…");
    expect(screen.queryByText("row")).not.toBeInTheDocument();
    // A background refetch keeps the list on screen.
    rerender(<SourceListState isError={false} isFetching hasFetched refetch={vi.fn()}>{list}</SourceListState>);
    expect(screen.getByText("row")).toBeInTheDocument();
  });

  it("replaces the list with an alert on failure, and Retry refetches", async () => {
    const refetch = vi.fn();
    const { container } = render(
      <SourceListState isError isFetching={false} hasFetched refetch={refetch}>{list}</SourceListState>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Source list is unavailable.");
    expect(screen.queryByText("row")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(await axe(container)).toHaveNoViolations();
  });
});
