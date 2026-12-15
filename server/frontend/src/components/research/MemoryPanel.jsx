import React from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import ReactMarkdown from "react-markdown";
import { useT } from "@/i18n/useT";
import { formatDateTime } from "@/lib/format";
import { Brain, RefreshCw, Loader2, X } from "lucide-react";

// Displays the distilled "Important Information (Memory)" for a module session:
// a cleaned, organized summary of the transcript with the filler removed.
export default function MemoryPanel({ memory, distilling, onRegenerate, onClose, disabled }) {
  const { t, locale } = useT();
  return (
    <Card className="border-blue-500/30 bg-blue-500/5">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-4 py-2.5 border-b border-border">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-blue-200">
          <Brain className="h-3.5 w-3.5" />
          <span>{t('research.memory.title')}</span>
          {memory?.distilled_at && (
            <span className="text-muted-foreground font-normal">
              · {formatDateTime(memory.distilled_at, locale)}
              {typeof memory.message_count === "number" ? ` · ${t(memory.message_count === 1 ? 'research.memory.messages.one' : 'research.memory.messages.other', { n: memory.message_count })}` : ""}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={onRegenerate}
            disabled={distilling || disabled}
            className="h-7 text-xs"
          >
            {distilling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            {memory ? t('research.memory.refresh') : t('research.memory.distill')}
          </Button>
          {onClose && (
            <Button variant="ghost" size="icon" onClick={onClose} className="h-7 w-7" aria-label={t('research.memory.close')}>
              <X className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>
      <div className="px-4 py-3 max-h-64 overflow-y-auto">
        {distilling && !memory ? (
          <p className="text-sm text-muted-foreground flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" /> {t('research.memory.distilling')}
          </p>
        ) : memory?.content ? (
          <div className="prose prose-sm prose-invert max-w-none [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_a]:text-blue-300">
                  <ReactMarkdown>{memory.content}</ReactMarkdown>
                </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t('research.memory.empty')}
          </p>
        )}
      </div>
    </Card>
  );
}