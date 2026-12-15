import React, { useState } from "react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { BRIEF_TEMPLATE_LIST, DEFAULT_TEMPLATE_ID } from "@/lib/case-brief-templates";
import { generateCaseBriefPdf } from "@/lib/case-brief-pdf";
import { FileDown, Check } from "lucide-react";
import { useT } from "@/i18n/useT";

// A template's name and note on screen. The PDF it produces keeps its own English headings.
const TEMPLATE_KEY = {
  standard: ['cases.brief.standard', 'cases.brief.standard.note'],
  executive: ['cases.brief.executive', 'cases.brief.executive.note'],
  evidence: ['cases.brief.evidence', 'cases.brief.evidence.note'],
};

// Lets leadership pick an output style before generating a case-brief PDF.
export default function BriefTemplateDialog({ open, onOpenChange, caseRow, sources, anomalies }) {
  const { t: tr } = useT();
  const [selected, setSelected] = useState(DEFAULT_TEMPLATE_ID);

  const handleGenerate = () => {
    if (!caseRow) return;
    generateCaseBriefPdf(caseRow, sources, anomalies, selected);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tr('cases.brief.title')}</DialogTitle>
          <DialogDescription>
            {tr('cases.brief.description', { name: caseRow?.case_code || caseRow?.title || tr('cases.brief.this_case') })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 py-1">
          {BRIEF_TEMPLATE_LIST.map((t) => {
            const active = selected === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelected(t.id)}
                className={`w-full text-left rounded-lg border p-3 transition-colors ${
                  active ? "border-sky-500/60 bg-sky-500/10" : "border-border bg-secondary/40 hover:bg-secondary"
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">{TEMPLATE_KEY[t.id] ? tr(TEMPLATE_KEY[t.id][0]) : t.label}</span>
                  {active && <Check className="h-4 w-4 text-sky-300 ml-auto" />}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">{TEMPLATE_KEY[t.id] ? tr(TEMPLATE_KEY[t.id][1]) : t.description}</p>
              </button>
            );
          })}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{tr('shared.cancel')}</Button>
          <Button onClick={handleGenerate}>
            <FileDown className="h-4 w-4 mr-2" />{tr('cases.brief.generate')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}