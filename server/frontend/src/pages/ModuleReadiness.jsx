import React, { useState } from "react";
import { useT } from "@/i18n/useT";
import { federation } from "@/api/federationClient";
import PageHeader from "@/components/shared/PageHeader";
import EmptyState from "@/components/shared/EmptyState";
import IssueRow from "@/components/github/IssueRow";
import NewIssueDialog from "@/components/github/NewIssueDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Github, RefreshCw, Plus, Loader2, AlertCircle } from "lucide-react";
import { MODULES, HUB_REPO } from "@/lib/federation";
import { toast } from "@/components/ui/use-toast";

const REPOS = [
  { name: "INTSYS-PR", repo: HUB_REPO },
  ...MODULES.map((m) => ({ name: m.name, repo: m.repo_name })),
];

export default function ModuleReadiness() {
  const { t } = useT();
  const [owner, setOwner] = useState("");
  const [repo, setRepo] = useState(REPOS[0].repo);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [data, setData] = useState(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyNum, setBusyNum] = useState(null);

  const call = (payload) => federation.functions.invoke("githubModuleReadiness", payload);

  const load = async () => {
    if (!owner.trim()) { toast({ title: t("readiness.owner_required"), variant: "destructive" }); return; }
    setLoading(true); setError(null);
    try {
      const res = await call({ action: "list", owner: owner.trim(), repo });
      setData(res.data);
    } catch (e) {
      setError(e?.response?.data?.error || e.message);
      setData(null);
    }
    setLoading(false);
  };

  const createIssue = async ({ title, body }) => {
    setSaving(true);
    try {
      await call({ action: "createIssue", owner: owner.trim(), repo, title, body });
      toast({ title: t("readiness.issue_created") });
      setDialogOpen(false);
      await load();
    } catch (e) {
      toast({ title: e?.response?.data?.error || e.message, variant: "destructive" });
    }
    setSaving(false);
  };

  const toggleIssue = async (item) => {
    setBusyNum(item.number);
    try {
      await call({ action: item.state === "open" ? "closeIssue" : "reopenIssue", owner: owner.trim(), repo, issue_number: item.number });
      await load();
    } catch (e) {
      toast({ title: e?.response?.data?.error || e.message, variant: "destructive" });
    }
    setBusyNum(null);
  };

  return (
    <div>
      <PageHeader title={t("readiness.title")} icon={Github}
        description={t("readiness.description")}
        actions={data && <Button onClick={() => setDialogOpen(true)}><Plus className="h-4 w-4 mr-2" aria-hidden="true" />{t("readiness.new_issue")}</Button>}
      />

      <div className="rounded-xl border border-border bg-card shadow-sm p-4 mb-5 flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="space-y-1.5 flex-1">
          <Label htmlFor="readiness-owner" className="text-xs">{t("readiness.owner")}</Label>
          <Input id="readiness-owner" value={owner} onChange={(e) => setOwner(e.target.value)} placeholder={t("readiness.owner_placeholder")} className="bg-background border-border" onKeyDown={(e) => e.key === "Enter" && load()} />
        </div>
        <div className="space-y-1.5 w-full sm:w-64">
          <span className="text-xs font-medium leading-none" aria-hidden="true">{t("readiness.repository")}</span>
          <Select value={repo} onValueChange={setRepo}>
            <SelectTrigger aria-label={t("readiness.repository")} className="bg-background border-border"><SelectValue /></SelectTrigger>
            <SelectContent>
              {REPOS.map((r) => <SelectItem key={r.repo} value={r.repo}>{r.name} <span className="text-muted-foreground">({r.repo})</span></SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <Button onClick={load} disabled={loading} className="shrink-0">
          {loading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4 mr-2" aria-hidden="true" />}{t("readiness.load")}
        </Button>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-status-danger/30 bg-status-danger/10 px-4 py-3 text-sm text-status-danger-fg flex items-center gap-2 mb-5">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" /> {error}
        </div>
      )}

      {!data && !error && (
        <div className="rounded-xl border border-border bg-card shadow-sm">
          <EmptyState title={t("readiness.empty")} description={t("readiness.empty_body")} />
        </div>
      )}

      {data && (
        <Tabs defaultValue="issues">
          <TabsList className="mb-4">
            <TabsTrigger value="issues">{t("readiness.tab.issues", { count: data.issues.length })}</TabsTrigger>
            <TabsTrigger value="pulls">{t("readiness.tab.pulls", { count: data.pulls.length })}</TabsTrigger>
          </TabsList>
          <TabsContent value="issues">
            <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
              {data.issues.length === 0
                ? <EmptyState title={t("readiness.no_issues")} description={t("readiness.no_issues_body")} />
                : data.issues.map((it) => <IssueRow key={it.number} item={it} isPull={false} onToggle={toggleIssue} busy={busyNum === it.number} />)}
            </div>
          </TabsContent>
          <TabsContent value="pulls">
            <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
              {data.pulls.length === 0
                ? <EmptyState title={t("readiness.no_pulls")} description={t("readiness.no_pulls_body")} />
                : data.pulls.map((it) => <IssueRow key={it.number} item={it} isPull onToggle={toggleIssue} busy={false} />)}
            </div>
          </TabsContent>
        </Tabs>
      )}

      <NewIssueDialog open={dialogOpen} onOpenChange={setDialogOpen} onCreate={createIssue} saving={saving} />
    </div>
  );
}