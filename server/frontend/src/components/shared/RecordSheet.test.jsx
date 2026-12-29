import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import RecordSheet from "./RecordSheet";

const FIELDS = [
  { key: "title", label: "Title", required: true },
  { key: "tier", label: "Tier", type: "select", options: ["T1", "T2"] },
  { key: "count", label: "Count", type: "number" },
  { key: "summary", label: "Summary", type: "textarea" },
];
const RECORD = { title: "AARO Case Archive", tier: "T1", count: 0, summary: "" };

function renderSheet(props = {}) {
  const onSave = vi.fn();
  const onOpenChange = vi.fn();
  render(
    <MemoryRouter>
      <RecordSheet open onOpenChange={onOpenChange} title="Source" fields={FIELDS} initial={RECORD} onSave={onSave} saving={false} {...props} />
    </MemoryRouter>,
  );
  return { onSave, onOpenChange };
}

describe("RecordSheet", () => {
  it("edits and saves by default", () => {
    const { onSave } = renderSheet();
    expect(screen.getByDisplayValue("AARO Case Archive")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ title: "AARO Case Archive", count: 0 }));
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });

  it("read-only shows the values as text, with Close and no way to save", () => {
    const { onSave, onOpenChange } = renderSheet({ readOnly: true });
    expect(screen.getByText("AARO Case Archive")).toBeInTheDocument();
    expect(screen.getByText("T1")).toBeInTheDocument();
    // Zero is a value; only a missing or empty one shows the dash.
    expect(screen.getByText("0")).toBeInTheDocument();
    expect(screen.getAllByText("—")).toHaveLength(1);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("spinbutton")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    // The sheet's own corner control is also named Close; the footer button is last.
    fireEvent.click(screen.getAllByRole("button", { name: "Close" }).at(-1));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onSave).not.toHaveBeenCalled();
  });
});
