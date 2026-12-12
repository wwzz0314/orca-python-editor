import {
  Heading,
  Stack,
  Text,
  Button,
  Input,
  Switch,
  Select,
  Separator,
  env,
  atom,
  read,
  set,
  plugin,
  type PanelContext,
} from "orca";
import { t, isChinese } from "./i18n";
import type { ProblemSummary } from "./problems";
import {
  defaults,
  normalizeSettings,
  type Settings,
  type SettingsErrors,
  type LanguageServerStatus,
} from "./settings";
import type { MessageKey } from "./i18n";
type Draft = Omit<Settings, "maxRoots" | "idleMinutes"> & {
  maxRoots: string;
  idleMinutes: string;
};
const asDraft = (s: Settings): Draft => ({
  ...s,
  maxRoots: String(s.maxRoots),
  idleMinutes: String(s.idleMinutes),
});
const draft = atom(asDraft(defaults));
const validation = atom<SettingsErrors>({});
const saving = atom(true);
const saved = atom(false);
const server = atom<LanguageServerStatus>({
  name: "",
  executable: "",
  ready: false,
  semanticHighlighting: false,
  inlayHints: false,
});
function change<K extends keyof Draft>(key: K, value: Draft[K]) {
  set(draft, { ...read(draft), [key]: value });
  set(saved, false);
  set(validation, { ...read(validation), [key]: undefined });
}
async function save(reset = false) {
  if (read(saving)) return;
  set(saving, true);
  set(saved, false);
  set(error, "");
  try {
    const r = await plugin.request("python.request", {
      action: reset ? "settingsReset" : "settingsSave",
      settings: read(draft),
      locale: env.locale,
    });
    set(validation, r.errors || {});
    if (r.settings) {
      set(draft, asDraft(normalizeSettings(r.settings)));
      set(saved, true);
    }
    if (r.languageServer) set(server, r.languageServer);
  } catch (e: any) {
    set(error, e.message);
  } finally {
    set(saving, false);
  }
}
const summary = atom<ProblemSummary>({ items: [], total: 0, truncated: false });
const limit = atom(150);
const error = atom("");
let generation = 0;
async function refresh() {
  const current = generation;
  try {
    const r = await plugin.request("python.request", {
      action: "problems",
      locale: env.locale,
    });
    if (r?.summary && current === generation) {
      set(summary, r.summary);
      set(error, "");
    }
  } catch (e: any) {
    set(error, e.message);
  }
}
export function setup(ctx: PanelContext) {
  ctx.subscriptions.push(
    plugin.on("python.problems", (value) => {
      generation++;
      set(summary, value);
    }),
  );
  void plugin
    .request("python.request", { action: "settingsGet", locale: env.locale })
    .then((r) => {
      set(draft, asDraft(normalizeSettings(r.settings)));
      if (r.languageServer) set(server, r.languageServer);
    })
    .catch((e: any) => set(error, e.message))
    .finally(() => set(saving, false));
  ctx.subscriptions.push(
    plugin.on("python.languageServer", (value) => set(server, value)),
  );
  void refresh();
}
export default function Panel() {
  const value = read(summary),
    visible = read(limit);
  const d = read(draft),
    errors = read(validation),
    busy = read(saving);
  const service = read(server);
  const tr = (key: MessageKey) => t(env.locale, key);
  return (
    <Stack gap="md">
      <Heading>
        {isChinese(env.locale) ? "Python 编辑器" : "Python Editor"}
      </Heading>
      <Text>{t(env.locale, "panelOpen")}</Text>
      <Text>{t(env.locale, "panelKeys")}</Text>
      <Text muted>{t(env.locale, "panelLocal")}</Text>
      <Text muted>{t(env.locale, "panelLimits")}</Text>
      <Separator />
      <Heading>{tr("settings")}</Heading>
      <Heading level={3}>{tr("languageService")}</Heading>
      <Text>
        {tr("languageServer")}：{service.name || tr("notDetected")}
        {!service.ready && " · " + tr("readyOnDemand")}
      </Text>
      {service.executable && (
        <Text muted size="sm">
          {service.executable}
        </Text>
      )}
      <Input
        label={tr("pyrightPath")}
        value={d.pyrightPath}
        placeholder={tr("autoDetect")}
        disabled={busy}
        invalid={!!errors.pyrightPath}
        onChange={(v) => change("pyrightPath", v)}
      />
      {errors.pyrightPath && <Text tone="danger">{tr("settingsPath")}</Text>}
      <Input
        label={tr("ruffPath")}
        value={d.ruffPath}
        placeholder={tr("autoDetect")}
        disabled={busy}
        invalid={!!errors.ruffPath}
        onChange={(v) => change("ruffPath", v)}
      />
      {errors.ruffPath && <Text tone="danger">{tr("settingsPath")}</Text>}
      <Heading level={3}>{tr("featureSwitches")}</Heading>
      <Switch
        label={tr("semanticHighlighting")}
        checked={d.semanticHighlighting}
        disabled={busy || !service.semanticHighlighting}
        onChange={(v) => change("semanticHighlighting", v)}
      />
      <Switch
        label={tr("inlayHints")}
        checked={d.inlayHints}
        disabled={busy || !service.inlayHints}
        onChange={(v) => change("inlayHints", v)}
      />
      <Switch
        label={tr("diagnosticSwitch")}
        checked={d.diagnostics}
        disabled={busy}
        onChange={(v) => change("diagnostics", v)}
      />
      <Switch
        label={tr("completionSwitch")}
        checked={d.completion}
        disabled={busy}
        onChange={(v) => change("completion", v)}
      />
      {(!service.semanticHighlighting || !service.inlayHints) && (
        <Text muted>{tr("serviceSupport")}</Text>
      )}
      <Heading level={3}>{tr("memory")}</Heading>
      <Select
        label={tr("maxRoots")}
        value={d.maxRoots}
        options={[1, 2, 3].map((n) => ({ value: String(n), label: String(n) }))}
        disabled={busy}
        onChange={(v) => change("maxRoots", v)}
      />
      {errors.maxRoots && <Text tone="danger">{tr("settingsNumber")}</Text>}
      <Input
        label={tr("idleMinutes")}
        value={d.idleMinutes}
        disabled={busy}
        invalid={!!errors.idleMinutes}
        maxLength={2}
        onChange={(v) => change("idleMinutes", v)}
      />
      {errors.idleMinutes && <Text tone="danger">{tr("settingsNumber")}</Text>}
      <Button onPress={() => save()} disabled={busy}>
        {tr("saveSettings")}
      </Button>
      <Button onPress={() => save(true)} disabled={busy}>
        {tr("resetSettings")}
      </Button>
      {read(saved) && <Text>{tr("settingsSaved")}</Text>}
      <Separator />
      <Heading>
        {t(env.locale, "diagnostics")} ({value.total})
      </Heading>
      {read(error) && <Text>{read(error)}</Text>}
      {!value.items.length && <Text muted>{t(env.locale, "noProblems")}</Text>}
      {value.truncated && <Text muted>{t(env.locale, "problemsCapped")}</Text>}
      {value.items.slice(0, visible).map((d) => (
        <Button
          onPress={async () => {
            try {
              await plugin.request("python.request", {
                action: "open",
                uri: d.uri,
                position: d.range.start,
                locale: env.locale,
              });
            } catch (e: any) {
              set(error, e.message);
            }
          }}
        >
          {d.relativePath}:{d.range.start.line + 1} · {d.message}
        </Button>
      ))}
      {visible < value.items.length && (
        <Button onPress={() => set(limit, visible + 150)}>
          {t(env.locale, "moreResults")}
        </Button>
      )}
      <Button onPress={refresh}>{t(env.locale, "retry")}</Button>
    </Stack>
  );
}
