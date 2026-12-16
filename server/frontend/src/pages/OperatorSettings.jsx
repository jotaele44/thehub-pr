import React, { useCallback, useEffect, useMemo, useState } from "react";
import { federation, getWriteToken, setWriteToken } from "@/api/federationClient";
import PageHeader from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Bell, CheckCircle2, FileUp, KeyRound, Loader2, PlugZap, RefreshCw, Settings, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { enumLabel } from "@/i18n";
import { useT } from "@/i18n/useT";
import OfflineReceipts from '@/components/offline/OfflineReceipts';

export const OPERATOR_CONNECTORS = [
  { name: "Federation", label: "Federation" },
  { name: "GitHub", label: "GitHub" },
  { name: "CSVExport", label: "CSV export", labelKey: 'settings.connector.csv_export' },
  { name: "GeoJSONExport", label: "GeoJSON export", labelKey: 'settings.connector.geojson_export' },
  { name: "GoogleDrive", label: "Google Drive" },
  { name: "ManualImport", label: "Manual import", labelKey: 'settings.connector.manual_import' },
];

const fallbackPreference = { channels: [], timing: "asap" };
const normalizePreference = (value) => ({
  channels: Array.isArray(value?.channels) ? value.channels : [],
  timing: value?.timing || "asap",
});
// A service name (Federation, GitHub, Google Drive) is shown as it is; a
// description of a transfer has a catalogue key.
const connectorLabel = (connector, t) => (connector.labelKey ? t(connector.labelKey) : connector.label);
const CHANNEL_KEYS = {
  sms: 'settings.notify.channel.sms',
  push: 'settings.notify.channel.push',
  email: 'settings.notify.channel.email',
};
// A channel the preferences service adds later is shown by its own name.
const channelLabel = (channel, t) => (Object.hasOwn(CHANNEL_KEYS, channel)
  ? t(CHANNEL_KEYS[channel])
  : channel.charAt(0).toUpperCase() + channel.slice(1));
// Statuses a connection check reports. One of these is named in the language on
// screen; any other is shown as the service wrote it.
const CONNECTED_STATUSES = ["connected", "ready", "ok", "available"];
export const KNOWN_CONNECTION_STATUSES = [...CONNECTED_STATUSES, "not_connected", "unknown"];
const statusLabel = (status, t) => enumLabel(t, String(status || "unknown")).replaceAll("_", " ");
// A notice is either the Hub's own sentence (a catalogue key) or text a service
// returned, which is shown as written.
const noticeText = (notice, t) => notice.text || t(notice.key);

function SectionState({ kind, children }) {
  const Icon = kind === "error" ? TriangleAlert : kind === "success" ? CheckCircle2 : Loader2;
  return (
    <div
      role={kind === "error" ? "alert" : "status"}
      className={cn(
        "flex items-center gap-2 rounded-md border px-3 py-2 text-sm",
        kind === "error" && "border-destructive/40 bg-destructive/10 text-destructive",
        kind === "success" && "border-status-success/40 bg-status-success/10 text-status-success-fg",
        kind === "loading" && "bg-secondary text-muted-foreground",
      )}
    >
      <Icon className={cn("h-4 w-4 shrink-0", kind === "loading" && "animate-spin")} aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

function WriteTokenPanel() {
  const { t } = useT();
  const [configured, setConfigured] = useState(() => Boolean(getWriteToken()));
  const [value, setValue] = useState("");
  const [state, setState] = useState(null);

  const save = (event) => {
    event.preventDefault();
    const token = value.trim();
    if (!token) {
      setState({ kind: "error", key: 'settings.token.error.empty' });
      return;
    }
    try {
      setWriteToken(token);
      setConfigured(true);
      setValue("");
      setState({ kind: "success", key: 'settings.token.saved' });
    } catch (error) {
      setState({ kind: "error", text: error?.message, key: 'settings.token.error.store' });
    }
  };

  const clear = () => {
    try {
      setWriteToken(null);
      setConfigured(false);
      setValue("");
      setState({ kind: "success", key: 'settings.token.removed' });
    } catch (error) {
      setState({ kind: "error", text: error?.message, key: 'settings.token.error.remove' });
    }
  };

  return (
    <Card className="xl:col-span-2">
      <CardHeader>
        <div className="flex items-center gap-2">
          <KeyRound className="h-5 w-5" aria-hidden="true" />
          <CardTitle>{t('settings.token.title')}</CardTitle>
        </div>
        <CardDescription>
          {t('settings.token.description')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={save} className="space-y-3">
          <div className="space-y-2">
            <Label htmlFor="operator-write-token">{t('settings.token.label')}</Label>
            <Input
              id="operator-write-token"
              type="password"
              autoComplete="new-password"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder={t('settings.token.placeholder')}
              aria-describedby="operator-write-token-storage-note"
            />
            <p id="operator-write-token-storage-note" className="text-xs text-muted-foreground">
              {t('settings.token.storage_note')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={!value.trim()}>{t('settings.token.save')}</Button>
            <Button type="button" variant="outline" onClick={clear} disabled={!configured}>{t('settings.token.clear')}</Button>
            {configured && !state && <SectionState kind="success">{t('settings.token.stored')}</SectionState>}
            {state && <SectionState kind={state.kind}>{noticeText(state, t)}</SectionState>}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function UploadPanel({ api }) {
  const { t } = useT();
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const upload = async (event) => {
    event.preventDefault();
    if (!file) {
      setError({ key: 'settings.upload.error.none' });
      return;
    }
    setUploading(true);
    setError(null);
    setResult(null);
    try {
      setResult(await api.uploadFile({ file }));
    } catch (err) {
      setError({ text: err?.message, key: 'settings.upload.error.failed' });
    } finally {
      setUploading(false);
    }
  };

  const reference = result?.file_url || result?.url || result?.file_id || result?.id;
  const unavailable = result?.available === false || result?.implemented === false || !reference;

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <FileUp className="h-5 w-5" aria-hidden="true" />
          <CardTitle>{t('settings.upload.title')}</CardTitle>
        </div>
        <CardDescription>{t('settings.upload.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={upload} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="operator-file">{t('settings.upload.file')}</Label>
            <Input
              id="operator-file"
              type="file"
              onChange={(event) => {
                setFile(event.target.files?.[0] || null);
                setError(null);
                setResult(null);
              }}
              disabled={uploading}
            />
            <p className="text-xs text-muted-foreground">
              {t('settings.upload.note')}
            </p>
          </div>
          <Button type="submit" disabled={!file || uploading}>
            {uploading && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
            {uploading ? t('settings.upload.uploading') : t('settings.upload.submit')}
          </Button>
          {error && <SectionState kind="error">{noticeText(error, t)}</SectionState>}
          {result && (
            <SectionState kind={unavailable ? "error" : "success"}>
              {unavailable
                ? result.reason || result.message || t('settings.upload.unusable')
                : t('settings.upload.done', { name: file?.name || t('settings.upload.file_fallback'), reference })}
            </SectionState>
          )}
        </form>
      </CardContent>
    </Card>
  );
}

function ConnectionsPanel({ api }) {
  const { t } = useT();
  const [states, setStates] = useState({});
  const [checkingAll, setCheckingAll] = useState(true);

  const check = useCallback(async (connector) => {
    setStates((current) => ({ ...current, [connector.name]: { loading: true } }));
    try {
      const data = await api.getConnection(connector.name);
      setStates((current) => ({ ...current, [connector.name]: { data, loading: false } }));
    } catch (error) {
      setStates((current) => ({ ...current, [connector.name]: { error: error?.message || true, loading: false } }));
    }
  }, [api]);

  const checkAll = useCallback(async () => {
    setCheckingAll(true);
    await Promise.all(OPERATOR_CONNECTORS.map(check));
    setCheckingAll(false);
  }, [check]);

  useEffect(() => {
    checkAll();
  }, [checkAll]);

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <PlugZap className="h-5 w-5" aria-hidden="true" />
              <CardTitle>{t('settings.connections.title')}</CardTitle>
            </div>
            <CardDescription className="mt-1.5">{t('settings.connections.description')}</CardDescription>
          </div>
          <Button type="button" variant="secondary" onClick={checkAll} disabled={checkingAll}>
            <RefreshCw className={cn("mr-2 h-4 w-4", checkingAll && "animate-spin")} aria-hidden="true" />
            {checkingAll ? t('settings.connections.checking_all') : t('settings.connections.check_all')}
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {OPERATOR_CONNECTORS.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('settings.connections.none')}</p>
        ) : (
          <ul className="divide-y divide-border" aria-label={t('settings.connections.list')}>
            {OPERATOR_CONNECTORS.map((connector) => {
              const state = states[connector.name] || {};
              const status = state.data?.status;
              const connected = CONNECTED_STATUSES.includes(String(status).toLowerCase());
              return (
                <li key={connector.name} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{connectorLabel(connector, t)}</p>
                    {state.loading ? (
                      <p role="status" className="mt-1 text-xs text-muted-foreground">{t('settings.connections.checking')}</p>
                    ) : state.error ? (
                      <p role="alert" className="mt-1 text-xs text-destructive">{state.error === true ? t('settings.connections.failed') : state.error}</p>
                    ) : state.data ? (
                      <p className={cn("mt-1 text-xs", connected ? "text-status-success-fg" : "text-muted-foreground")}>
                        {/* Only the status takes a capital; a service's message is shown as written. */}
                        <span className="inline-block first-letter:uppercase">{statusLabel(status, t)}</span>
                        {state.data.message ? ` · ${state.data.message}` : ""}
                      </p>
                    ) : (
                      <p className="mt-1 text-xs text-muted-foreground">{t('settings.connections.not_checked')}</p>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={t('settings.connections.check_one', { name: connectorLabel(connector, t) })}
                    onClick={() => check(connector)}
                    disabled={state.loading}
                  >
                    {t('settings.connections.check')}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function PreferenceControls({ scope, value, channels, timing, onChange, disabled = false }) {
  const { t } = useT();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <fieldset disabled={disabled}>
        <legend className="mb-2 text-sm font-medium">{t('settings.notify.channels')}</legend>
        <div className="flex flex-wrap gap-4">
          {channels.map((channel) => {
            const id = `${scope}-${channel}`;
            return (
              <label key={channel} htmlFor={id} className="flex items-center gap-2 text-sm">
                <input
                  id={id}
                  type="checkbox"
                  checked={value.channels.includes(channel)}
                  onChange={(event) => {
                    const next = event.target.checked
                      ? [...value.channels, channel]
                      : value.channels.filter((item) => item !== channel);
                    onChange({ ...value, channels: next });
                  }}
                  className="h-4 w-4 rounded border-input accent-primary"
                />
                {channelLabel(channel, t)}
              </label>
            );
          })}
        </div>
        {!channels.length && <p className="text-xs text-muted-foreground">{t('settings.notify.channels.none')}</p>}
      </fieldset>
      <div className="space-y-2">
        <Label htmlFor={`${scope}-timing`}>{t('settings.notify.timing')}</Label>
        <select
          id={`${scope}-timing`}
          value={value.timing}
          disabled={disabled}
          onChange={(event) => onChange({ ...value, timing: event.target.value })}
          className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50"
        >
          {timing.map((item) => (
            <option key={item} value={item}>{item === "brief" ? t('settings.notify.timing.brief') : t('settings.notify.timing.asap')}</option>
          ))}
        </select>
      </div>
    </div>
  );
}

function NotificationsPanel({ api }) {
  const { t } = useT();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveState, setSaveState] = useState(null);
  const [model, setModel] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await api.getPreferences();
      setModel({
        prefs: data?.prefs || {},
        targets: data?.targets || {},
        domains: Array.isArray(data?.domains) ? data.domains : [],
        channels: Array.isArray(data?.channels) ? data.channels : [],
        timing: Array.isArray(data?.timing) && data.timing.length ? data.timing : ["asap", "brief"],
      });
    } catch (error) {
      setLoadError({ text: error?.message, key: 'settings.notify.error.load' });
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  const globalPreference = normalizePreference(model?.prefs?.all || fallbackPreference);
  const setPreference = (key, value) => {
    setSaveState(null);
    setModel((current) => ({ ...current, prefs: { ...current.prefs, [key]: value } }));
  };
  const removePreference = (key) => {
    setSaveState(null);
    setModel((current) => {
      const prefs = { ...current.prefs };
      delete prefs[key];
      return { ...current, prefs };
    });
  };
  const setTarget = (channel, value) => {
    setSaveState(null);
    setModel((current) => ({ ...current, targets: { ...current.targets, [channel]: value } }));
  };

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    setSaveState(null);
    try {
      const prefs = { ...model.prefs, all: globalPreference };
      await api.setPreferences(prefs, model.targets);
      setModel((current) => ({ ...current, prefs }));
      setSaveState({ kind: "success", key: 'settings.notify.saved' });
    } catch (error) {
      setSaveState({ kind: "error", text: error?.message, key: 'settings.notify.error.save' });
    } finally {
      setSaving(false);
    }
  };

  const targetChannels = useMemo(
    () => (model?.channels || []).filter((channel) => channel === "push" || channel === "sms"),
    [model?.channels],
  );

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Bell className="h-5 w-5" aria-hidden="true" />
          <CardTitle>{t('settings.notify.title')}</CardTitle>
        </div>
        <CardDescription>{t('settings.notify.description')}</CardDescription>
      </CardHeader>
      <CardContent>
        {loading ? (
          <SectionState kind="loading">{t('settings.notify.loading')}</SectionState>
        ) : loadError ? (
          <div className="space-y-3">
            <SectionState kind="error">{noticeText(loadError, t)}</SectionState>
            <Button type="button" variant="secondary" onClick={load}>{t('settings.notify.retry')}</Button>
          </div>
        ) : !model ? (
          <p className="text-sm text-muted-foreground">{t('settings.notify.no_data')}</p>
        ) : (
          <form onSubmit={save} className="space-y-6">
            <section aria-labelledby="global-delivery-heading" className="space-y-3">
              <div>
                <h2 id="global-delivery-heading" className="text-sm font-semibold">{t('settings.notify.default.title')}</h2>
                <p className="text-xs text-muted-foreground">{t('settings.notify.default.note')}</p>
              </div>
              <PreferenceControls
                scope="all"
                value={globalPreference}
                channels={model.channels}
                timing={model.timing}
                onChange={(value) => setPreference("all", value)}
              />
            </section>

            <section aria-labelledby="delivery-targets-heading" className="space-y-3">
              <div>
                <h2 id="delivery-targets-heading" className="text-sm font-semibold">{t('settings.notify.targets.title')}</h2>
                <p className="text-xs text-muted-foreground">{t('settings.notify.targets.note')}</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {targetChannels.map((channel) => (
                  <div key={channel} className="space-y-2">
                    <Label htmlFor={`target-${channel}`}>{channel === "sms" ? t('settings.notify.targets.sms') : t('settings.notify.targets.push')}</Label>
                    <Input
                      id={`target-${channel}`}
                      type={channel === "sms" ? "tel" : "url"}
                      value={model.targets[channel] || ""}
                      onChange={(event) => setTarget(channel, event.target.value)}
                      placeholder={channel === "sms" ? "+1 787 555 0123" : "https://push.example/subscription"}
                    />
                  </div>
                ))}
              </div>
              {!targetChannels.length && <p className="text-sm text-muted-foreground">{t('settings.notify.targets.none')}</p>}
            </section>

            <section aria-labelledby="domain-overrides-heading" className="space-y-3">
              <div>
                <h2 id="domain-overrides-heading" className="text-sm font-semibold">{t('settings.notify.overrides.title')}</h2>
                <p className="text-xs text-muted-foreground">{t('settings.notify.overrides.note')}</p>
              </div>
              {!model.domains.length ? (
                <p className="text-sm text-muted-foreground">{t('settings.notify.overrides.none')}</p>
              ) : (
                <div className="space-y-4">
                  {model.domains.map((domain) => {
                    const custom = Object.hasOwn(model.prefs, domain);
                    const value = normalizePreference(model.prefs[domain] || globalPreference);
                    return (
                      <div key={domain} className="rounded-lg border border-border p-4">
                        <label className="mb-4 flex items-center gap-2 text-sm font-medium">
                          <input
                            type="checkbox"
                            checked={custom}
                            onChange={(event) => event.target.checked
                              ? setPreference(domain, { channels: [...value.channels], timing: value.timing })
                              : removePreference(domain)}
                            className="h-4 w-4 rounded border-input accent-primary"
                          />
                          {t('settings.notify.overrides.custom', { domain })}
                        </label>
                        <PreferenceControls
                          scope={domain}
                          value={value}
                          channels={model.channels}
                          timing={model.timing}
                          disabled={!custom}
                          onChange={(next) => setPreference(domain, next)}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
                {saving ? t('settings.notify.saving') : t('settings.notify.save')}
              </Button>
              {saveState && <SectionState kind={saveState.kind}>{noticeText(saveState, t)}</SectionState>}
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

const defaultApi = {
  uploadFile: (payload) => federation.integrations.Core.UploadFile(payload),
  getConnection: (name) => federation.connectors.getConnection(name),
  getPreferences: () => federation.notifications.getPreferences(),
  setPreferences: (prefs, targets) => federation.notifications.setPreferences(prefs, targets),
};

export default function OperatorSettings({ api = defaultApi }) {
  const { t } = useT();
  return (
    <div>
      <PageHeader
        icon={Settings}
        title={t('settings.title')}
        description={t('settings.description')}
      />
      <div className="grid gap-5 xl:grid-cols-2">
        <OfflineReceipts />
        <WriteTokenPanel />
        <UploadPanel api={api} />
        <ConnectionsPanel api={api} />
        <div className="xl:col-span-2">
          <NotificationsPanel api={api} />
        </div>
      </div>
    </div>
  );
}
