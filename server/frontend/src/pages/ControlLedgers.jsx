import React from "react";
import { useNavigate, useLocation } from "react-router-dom";
import PageHeader from "@/components/shared/PageHeader";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Boxes } from "lucide-react";
import Programs from "@/pages/Programs";
import Cases from "@/pages/Cases";
import Sources from "@/pages/Sources";
import Dictionary from "@/pages/Dictionary";
import Tasks from "@/pages/Tasks";
import Gates from "@/pages/Gates";
import Integrations from "@/pages/Integrations";
import ExportsPage from "@/pages/Exports";
import ModuleReadiness from "@/pages/ModuleReadiness";
import Manifest from "@/pages/Manifest";
import { useT } from "@/i18n/useT";

const TABS = [
  { value: "programs", labelKey: "programs.title", Component: Programs },
  { value: "cases", labelKey: "cases.title", Component: Cases },
  { value: "sources", labelKey: "sources.title", Component: Sources },
  { value: "dictionary", labelKey: "nav.dictionary", Component: Dictionary },
  { value: "tasks", labelKey: "tasks.title", Component: Tasks },
  { value: "gates", labelKey: "gates.title", Component: Gates },
  { value: "integrations", labelKey: "nav.integrations", Component: Integrations },
  { value: "exports", labelKey: "exports.title", Component: ExportsPage },
  { value: "readiness", labelKey: "readiness.title", Component: ModuleReadiness },
  { value: "manifest", labelKey: "nav.manifest", Component: Manifest },
];

export default function ControlLedgers() {
  const navigate = useNavigate();
  const { t } = useT();
  const { search } = useLocation();
  const tabParam = new URLSearchParams(search).get("tab");
  const active = TABS.some((tab) => tab.value === tabParam) ? tabParam : "programs";
  const Active = TABS.find((tab) => tab.value === active).Component;

  const onTabChange = (v) => navigate(`/control?tab=${v}`);

  return (
    <div>
      <PageHeader
        icon={Boxes}
        title={t("control.title")}
        description={t("control.description")}
      />
      <Tabs value={active} onValueChange={onTabChange} className="mb-6">
        <TabsList className="flex-wrap h-auto justify-start">
          {TABS.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value}>{t(tab.labelKey)}</TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <Active />
    </div>
  );
}