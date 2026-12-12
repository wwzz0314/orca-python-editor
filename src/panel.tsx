import {
  Heading,
  Stack,
  Row,
  Text,
  Button,
  IconButton,
  Badge,
  Card,
  List,
  ListItem,
  Input,
  Switch,
  Select,
  Separator,
  EmptyState,
  Field,
  Tabs,
  Tab,
  Collapsible,
  Toolbar,
  Callout,
  CodeView,
  Spinner,
  Box,
  env,
  atom,
  read,
  set,
  plugin,
  type PanelContext,
  type Tone,
} from "orca";
import { t, resolveUiLocale, isUiLanguage, type MessageKey } from "./i18n";
import {
  shortcutActions,
  defaultKeybindings,
  keybindingErrors,
  browserPlatform,
  possibleGlobalConflict,
  parseKeybinding,
  type ShortcutAction,
} from "./keybindings";
import type { EditorActionsState } from "./editorActions";
import type { Problem, ProblemSummary } from "./problems";
import {
  defaults,
  normalizeSettings,
  type Settings,
  type SettingsErrors,
  type LanguageServerStatus,
} from "./settings";
import type {
  ToolName,
  ToolInfo,
  ToolInventory,
  InstallPlan,
  Installation,
} from "./tools";

type Draft = Omit<Settings, "maxRoots" | "idleMinutes"> & {
  maxRoots: string;
  idleMinutes: string;
};
type Service = LanguageServerStatus & { codeActions?: boolean };
const asDraft = (settings: Settings): Draft => ({
  ...settings,
  maxRoots: String(settings.maxRoots),
  idleMinutes: String(settings.idleMinutes),
});
const draft = atom(asDraft(defaults));
const baseline = atom(asDraft(defaults));
const validation = atom<SettingsErrors>({});
const saving = atom(true);
const saved = atom(false);
const refreshing = atom(false);
// First visit opens settings when there are no diagnostics; a person's selection always wins.
const activeTab = atom("");
const serverPathOpen = atom(false);
const ruffPathOpen = atom(false);
const server = atom<Service>({
  name: "",
  executable: "",
  ready: false,
  semanticHighlighting: false,
  inlayHints: false,
});
const summary = atom<ProblemSummary>({ items: [], total: 0, truncated: false });
const limit = atom(150);
const error = atom("");
const editor = atom<EditorActionsState>({ active: false, unavailable: {} });
const keyMessages = atom<Partial<Record<ShortcutAction, string>>>({});
const recordingTarget = atom<ShortcutAction | null>(null);
const keybindingWarnings = atom<ShortcutAction[]>([]);
const shortcutsOpen = atom(false);
const tools = atom<ToolInventory | null>(null);
const plan = atom<InstallPlan | null>(null);
const installation = atom<Installation | null>(null);
const preparing = atom(false);
let generation = 0,
  statusGeneration = 0;
let savedTimer: ReturnType<typeof setTimeout> | undefined;
let signal: AbortSignal | undefined;
const panelLocale = () => resolveUiLocale(read(draft).uiLanguage, env.locale);
const tr = (key: MessageKey, values: Record<string, string | number> = {}) =>
  t(panelLocale(), key, values);
const isDirty = () =>
  JSON.stringify(read(draft)) !== JSON.stringify(read(baseline));

function change<K extends keyof Draft>(key: K, value: Draft[K]) {
  clearTimeout(savedTimer);
  set(draft, { ...read(draft), [key]: value });
  set(saved, false);
  set(validation, { ...read(validation), [key]: undefined });
}
function applySettings(value: Settings) {
  const next = asDraft(normalizeSettings(value, browserPlatform()));
  set(draft, next);
  set(baseline, next);
}
async function save(reset = false) {
  if (read(saving)) return;
  const keyErrors = keybindingErrors(
    read(draft).keybindings,
    browserPlatform(),
  );
  if (!reset && Object.keys(keyErrors).length) {
    set(validation, { ...read(validation), keybindings: keyErrors });
    return;
  }
  clearTimeout(savedTimer);
  set(saving, true);
  set(saved, false);
  set(error, "");
  try {
    const result = await plugin.request("python.request", {
      action: reset ? "settingsReset" : "settingsSave",
      settings: read(draft),
      locale: env.locale,
    });
    set(validation, result.errors || {});
    if (result.settings) {
      applySettings(result.settings);
      set(keybindingWarnings, result.keybindingWarnings || []);
      set(saved, true);
      savedTimer = setTimeout(() => {
        if (!signal?.aborted) set(saved, false);
      }, 3500);
    }
    if (result.languageServer) {
      statusGeneration++;
      set(server, result.languageServer);
    }
    if (result.settings)
      void refreshTools().catch((e: any) => set(error, e.message));
  } catch (e: any) {
    set(error, e.message);
  } finally {
    set(saving, false);
  }
}
async function refreshTools() {
  const current = statusGeneration;
  const result = await plugin.request("python.request", {
    action: "toolsStatus",
    locale: env.locale,
  });
  if (result.tools) set(tools, result.tools);
  if (result.installation) set(installation, result.installation);
  if (result.languageServer && current === statusGeneration)
    set(server, result.languageServer);
}
async function refresh() {
  if (read(refreshing)) return;
  set(refreshing, true);
  const current = generation,
    status = statusGeneration;
  try {
    await Promise.all([
      plugin
        .request("python.request", { action: "problems", locale: env.locale })
        .then((result) => {
          if (result?.summary && current === generation) {
            set(summary, result.summary);
            if (!read(activeTab))
              set(
                activeTab,
                result.summary.items.length ? "problems" : "settings",
              );
          }
        }),
      plugin
        .request("python.request", {
          action: "settingsGet",
          locale: env.locale,
        })
        .then((result) => {
          if (result.languageServer && status === statusGeneration)
            set(server, result.languageServer);
        }),
      refreshTools(),
    ]);
    set(error, "");
  } catch (e: any) {
    set(error, e.message);
  } finally {
    set(refreshing, false);
  }
}
async function open(problem: Problem) {
  try {
    await plugin.request("python.request", {
      action: "open",
      uri: problem.uri,
      position: problem.range.start,
      locale: env.locale,
    });
  } catch (e: any) {
    set(error, e.message);
  }
}
async function previewInstall(tool: ToolName, update: boolean) {
  if (read(preparing) || read(installation)?.state === "running") return;
  set(preparing, true);
  set(error, "");
  set(plan, null);
  try {
    const result = await plugin.request("python.request", {
      action: "prepareInstall",
      tool,
      update,
      locale: env.locale,
    });
    if (result.plan) set(plan, result.plan);
  } catch (e: any) {
    set(error, e.message);
  } finally {
    set(preparing, false);
  }
}
async function confirmInstall() {
  const preview = read(plan);
  if (!preview || read(preparing)) return;
  set(preparing, true);
  set(error, "");
  try {
    const result = await plugin.request("python.request", {
      action: "installTool",
      tool: preview.tool,
      token: preview.token,
      locale: env.locale,
    });
    if (result.installation) set(installation, result.installation);
    set(plan, null);
  } catch (e: any) {
    set(error, e.message);
  } finally {
    set(preparing, false);
  }
}
async function cancelInstallation() {
  try {
    await plugin.request("python.request", {
      action: "cancelInstall",
      id: read(installation)?.id,
      locale: env.locale,
    });
  } catch (e: any) {
    set(error, e.message);
  }
}
export function setup(ctx: PanelContext) {
  signal = ctx.signal;
  ctx.subscriptions.push(
    plugin.on("python.editorActionsState", (value) => set(editor, value)),
    plugin.on("python.settings", (value) => {
      if (!isDirty()) applySettings(value.settings);
      set(keybindingWarnings, value.keybindingWarnings || []);
    }),
    plugin.on("python.keyRecording", (value) => {
      set(recordingTarget, value.state === "started" ? value.target : null);
      set(keyMessages, {
        ...read(keyMessages),
        [value.target]:
          value.message ||
          tr(
            value.state === "started"
              ? "recordGuide"
              : value.state === "saved"
                ? "recordSaved"
                : "recordCancelled",
          ),
      });
      if (value.state === "saved" && value.binding) {
        set(draft, {
          ...read(draft),
          keybindings: {
            ...read(draft).keybindings,
            [value.target]: value.binding,
          },
        });
        set(baseline, {
          ...read(baseline),
          keybindings: {
            ...read(baseline).keybindings,
            [value.target]: value.binding,
          },
        });
        set(validation, { ...read(validation), keybindings: undefined });
      }
    }),
    plugin.on("python.problems", (value) => {
      generation++;
      set(summary, value);
    }),
    plugin.on("python.languageServer", (value) => {
      statusGeneration++;
      set(server, value);
    }),
    plugin.on("python.tools", (value) => set(tools, value)),
    plugin.on("python.installation", (value) => {
      set(installation, value);
      if (value.state !== "running")
        void refreshTools().catch((e: any) => set(error, e.message));
    }),
  );
  void plugin
    .request("python.request", { action: "settingsGet", locale: env.locale })
    .then((result) => {
      applySettings(normalizeSettings(result.settings));
      set(keybindingWarnings, result.keybindingWarnings || []);
      if (result.languageServer) set(server, result.languageServer);
    })
    .catch((e: any) => set(error, e.message))
    .finally(() => set(saving, false));
  void refresh();
  void plugin
    .request("python.request", {
      action: "editorActionsState",
      locale: env.locale,
    })
    .then((result) => {
      if (result.editor) set(editor, result.editor);
    })
    .catch((e: any) => set(error, e.message));
  return () => clearTimeout(savedTimer);
}

function ShortcutSettings() {
  const bindings = read(draft).keybindings;
  const issues = keybindingErrors(bindings, browserPlatform());
  const update = (target: ShortcutAction, value: string) => {
    change("keybindings", { ...read(draft).keybindings, [target]: value });
    set(keyMessages, { ...read(keyMessages), [target]: "" });
  };
  const record = async (target: ShortcutAction) => {
    try {
      const result = await plugin.request("python.request", {
        action: "recordShortcut",
        target,
        locale: env.locale,
      });
      if (result.recording) set(recordingTarget, target);
      set(keyMessages, {
        ...read(keyMessages),
        [target]: result.message || "",
      });
    } catch (e: any) {
      set(keyMessages, { ...read(keyMessages), [target]: e.message });
    }
  };
  return (
    <Collapsible
      title={tr("shortcuts")}
      open={read(shortcutsOpen)}
      onChange={(value) => set(shortcutsOpen, value)}
    >
      <Stack gap="sm">
        <Text muted size="sm">
          {tr("keyFormatHelp")}
        </Text>
        <Text muted size="xs">
          {tr("keyGlobalWarning")}
        </Text>
        {read(keybindingWarnings).length > 0 && (
          <Callout
            tone="warning"
            title={tr("keyRecovered", {
              actions: read(keybindingWarnings)
                .map((id) => tr(id))
                .join(", "),
            })}
          />
        )}
        {!read(editor).active && (
          <Text muted size="sm">
            {tr("recordNeedsEditor")}
          </Text>
        )}
        {shortcutActions.map(({ id }) => {
          const issue = issues[id];
          const message = issue
            ? issue.conflict
              ? tr("keyDuplicate", { action: tr(issue.conflict) })
              : tr("keyInvalid")
            : undefined;
          return (
            <Stack key={id} gap="xs">
              <Row gap="sm" align="end" wrap>
                <Box grow minWidth={160}>
                  <Field label={tr(id)} error={message}>
                    <Input
                      label={tr("shortcutBinding", { action: tr(id) })}
                      labelHidden
                      value={bindings[id]}
                      invalid={!!issue}
                      onChange={(value) => update(id, value)}
                    />
                  </Field>
                </Box>
                <Button
                  tooltip={tr(
                    !read(editor).active
                      ? "recordNeedsEditor"
                      : "recordShortcut",
                    { action: tr(id) },
                  )}
                  size="sm"
                  variant="ghost"
                  disabled={!read(editor).active || read(saving)}
                  onPress={() => record(id)}
                >
                  {tr("record")}
                </Button>
                <Button
                  tooltip={tr("resetShortcut", { action: tr(id) })}
                  size="sm"
                  variant="ghost"
                  onPress={() => update(id, defaultKeybindings[id])}
                >
                  {tr("restoreDefault")}
                </Button>
              </Row>
              <Text muted size="xs">
                {parseKeybinding(bindings[id], browserPlatform())?.label || "—"}
              </Text>
              {possibleGlobalConflict(bindings[id], browserPlatform()) && (
                <Text tone="warning" size="xs">
                  {tr("keyGlobalWarning")}
                </Text>
              )}
              {read(keyMessages)[id] && (
                <Text size="sm">{read(keyMessages)[id]}</Text>
              )}
              {read(recordingTarget) === id && (
                <Text tone="accent" size="sm">
                  {tr("recordGuide")}
                </Text>
              )}
            </Stack>
          );
        })}
        <Text muted size="xs">
          {tr("completionSwitch")}: {tr("completionKeys")} · {tr("signature")}:{" "}
          {tr("signatureKeys")}
        </Text>
      </Stack>
    </Collapsible>
  );
}

function Feature({
  label,
  description,
  checked,
  disabled,
  reason,
  onChange,
}: {
  label: MessageKey;
  description: MessageKey;
  checked: boolean;
  disabled: boolean;
  reason?: MessageKey;
  onChange: (value: boolean) => void;
}) {
  return (
    <Stack gap="xs">
      <Switch
        label={tr(label)}
        checked={checked}
        disabled={disabled}
        onChange={onChange}
      />
      <Text muted size="sm">
        {tr(reason || description)}
      </Text>
    </Stack>
  );
}
function ToolCard({
  title,
  tool,
  info,
}: {
  title: MessageKey;
  tool: ToolName;
  info?: ToolInfo;
}) {
  const busy =
    read(preparing) ||
    read(installation)?.state === "running" ||
    read(saving) ||
    read(refreshing);
  const installed = !!info?.installed;
  const update =
    installed && (tool === "ruff" || info?.name === "basedpyright");
  const field = tool === "ruff" ? "ruffPath" : "pyrightPath";
  const open = tool === "ruff" ? ruffPathOpen : serverPathOpen;
  const issue = read(validation)[field];
  return (
    <Stack gap="sm">
      <Row gap="sm" align="center" justify="between" wrap>
        <Box grow minWidth={0} gap="xs">
          <Row gap="sm" align="center" wrap>
            <Text weight="medium">{tr(title)}</Text>
            <Badge tone={installed ? "success" : "warning"}>
              {tr(installed ? "installed" : "notDetected")}
            </Badge>
          </Row>
          {installed && (
            <Text muted size="sm">
              {info?.version || info?.name || tr("versionUnknown")}
            </Text>
          )}
        </Box>
        <Row gap="xs" align="center">
          {update ? (
            <IconButton
              icon="download"
              label={tr("updateTool", { tool })}
              tone="accent"
              variant="outline"
              size="sm"
              disabled={busy}
              onPress={() => previewInstall(tool, true)}
            />
          ) : (
            <Button
              size="sm"
              tone="accent"
              icon="download"
              disabled={busy}
              onPress={() => previewInstall(tool, false)}
            >
              {tr(tool === "ruff" ? "installRuff" : "installBasedpyright")}
            </Button>
          )}
          <IconButton
            icon="refresh"
            label={tr(tool === "ruff" ? "detectRuff" : "detectServer")}
            size="sm"
            variant="ghost"
            disabled={busy}
            onPress={refresh}
          />
        </Row>
      </Row>
      <Collapsible
        title={tr("pathOverride")}
        open={read(open) || !!issue}
        onChange={(value) => set(open, value)}
      >
        <Stack gap="sm">
          <Field
            label={tr(field)}
            description={tr("autoDetect")}
            error={issue ? tr("settingsPath") : undefined}
          >
            <Input
              label={tr(field)}
              labelHidden
              value={read(draft)[field]}
              placeholder={tr("autoDetect")}
              disabled={read(saving)}
              invalid={!!issue}
              onChange={(value) => change(field, value)}
            />
          </Field>
          <Text muted size="xs">
            {tr("detectedPath", { path: info?.path || tr("notDetected") })}
          </Text>
          <Text muted size="sm">
            {tr(tool === "ruff" ? "ruffDescription" : "serverDifference")}
          </Text>
        </Stack>
      </Collapsible>
    </Stack>
  );
}
function InstallationStatus() {
  const preview = read(plan),
    job = read(installation);
  const stateKeys = {
    running: "installRunning",
    succeeded: "installSucceeded",
    failed: "installFailed",
    cancelled: "installCancelled",
    timedOut: "installTimedOut",
  } as const;
  return (
    <Stack gap="sm">
      {read(preparing) && <Spinner label={tr("installPreparing")} />}
      {preview && (
        <Callout tone="warning" title={tr("installPreview")} icon="download">
          <Stack gap="sm">
            <Text size="sm">
              {tr("installConsent", { tool: preview.tool })}
            </Text>
            <CodeView
              code={preview.command}
              label={tr("installPreview")}
              wrap
              maxHeight="sm"
            />
            <Row gap="sm" wrap>
              <Button
                size="sm"
                tone="accent"
                disabled={read(preparing)}
                onPress={confirmInstall}
              >
                {tr("confirmInstall")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={read(preparing)}
                onPress={() => set(plan, null)}
              >
                {tr("cancel")}
              </Button>
            </Row>
          </Stack>
        </Callout>
      )}
      {job && (
        <Callout
          tone={
            job.state === "succeeded"
              ? "success"
              : job.state === "running"
                ? "accent"
                : "warning"
          }
          title={tr(stateKeys[job.state], { tool: job.tool })}
          icon={job.state === "succeeded" ? "check" : "download"}
        >
          <Stack gap="sm">
            {job.state === "running" && (
              <Row gap="sm" wrap>
                <Spinner label={tr("installRunning", { tool: job.tool })} />
                <Button
                  size="sm"
                  variant="outline"
                  onPress={cancelInstallation}
                >
                  {tr("cancelInstall")}
                </Button>
              </Row>
            )}
            {job.state === "succeeded" && (
              <Text size="sm">{tr("reconnectAfterInstall")}</Text>
            )}
            <Collapsible
              key={`${job.id}:${job.state}`}
              title={tr("installOutput")}
              defaultOpen={job.state === "failed" || job.state === "timedOut"}
            >
              <Stack gap="sm">
                <CodeView
                  code={job.command}
                  label={tr("installPreview")}
                  wrap
                  maxHeight="sm"
                />
                {job.stdout && (
                  <CodeView
                    code={job.stdout}
                    label={tr("standardOutput")}
                    wrap
                    maxHeight="sm"
                  />
                )}
                {job.stderr && (
                  <CodeView
                    code={job.stderr}
                    label={tr("standardError")}
                    wrap
                    maxHeight="sm"
                  />
                )}
              </Stack>
            </Collapsible>
          </Stack>
        </Callout>
      )}
    </Stack>
  );
}
export default function Panel() {
  const value = read(summary),
    visible = read(limit),
    d = read(draft),
    errors = read(validation),
    busy = read(saving),
    service = read(server),
    inventory = read(tools);
  const dirty = isDirty(),
    hasErrors = Object.values(errors).some(Boolean),
    shown = value.items.slice(0, visible);
  const counts = value.items.reduce(
    (counts, problem) => {
      counts[problem.severity === 1 ? 0 : problem.severity === 2 ? 1 : 2]++;
      return counts;
    },
    [0, 0, 0],
  );
  const tone = (severity: number): Tone =>
    severity === 1 ? "danger" : severity === 2 ? "warning" : "accent";
  return (
    <Stack gap="md">
      <Row justify="between" align="center" gap="sm">
        <Heading level={2}>{tr("pluginName")}</Heading>
        <IconButton
          icon="refresh"
          label={tr("refreshPanel")}
          variant="ghost"
          size="sm"
          disabled={read(refreshing)}
          onPress={refresh}
        />
      </Row>
      <Stack gap="xs">
        <Select
          label={tr("interfaceLanguage")}
          value={d.uiLanguage}
          options={[
            { value: "auto", label: tr("followOrca") },
            { value: "zh-CN", label: tr("languageChinese") },
            { value: "en", label: tr("languageEnglish") },
          ]}
          disabled={busy}
          onChange={(value) => {
            if (isUiLanguage(value)) change("uiLanguage", value);
          }}
        />
        <Text muted size="xs">{tr("interfaceLanguageHint")}</Text>
      </Stack>
      <Separator />
      {read(error) && (
        <Callout tone="danger" title={tr("failed")} icon="error">
          <Text size="sm">{read(error)}</Text>
        </Callout>
      )}
      <Tabs
        label={tr("sidebarTabs")}
        value={read(activeTab) || "settings"}
        onChange={(value) => set(activeTab, value)}
      >
        <Tab value="problems" label={tr("diagnostics")} icon="warning">
          <Stack gap="md">
            <Stack gap="sm">
              <Row justify="between" align="center" gap="sm">
                <Heading level={3}>{tr("diagnostics")}</Heading>
                <Badge>{value.total}</Badge>
              </Row>
              <Row gap="xs" wrap>
                <Badge tone="danger">
                  {tr("errorsCount", { count: counts[0] })}
                </Badge>
                <Badge tone="warning">
                  {tr("warningsCount", { count: counts[1] })}
                </Badge>
                <Badge tone="accent">
                  {tr("infoCount", { count: counts[2] })}
                </Badge>
              </Row>
              {value.truncated && (
                <Text muted size="sm">
                  {tr("countsPartial")}
                </Text>
              )}
            </Stack>
            {read(refreshing) && <Spinner label={tr("refreshingProblems")} />}
            {!value.items.length ? (
              <EmptyState
                title={tr("allClear")}
                description={tr("panelOpen")}
                icon="check"
              >
                <Text muted size="sm">
                  {tr("noProblems")}
                </Text>
              </EmptyState>
            ) : (
              <Stack gap="sm">
                <Text muted size="sm">
                  {tr("problemsGuide")}
                </Text>
                <List label={tr("diagnostics")}>
                  {shown.map((problem, index) => (
                    <ListItem
                      key={`${problem.uri}:${problem.range.start.line}:${index}`}
                    >
                      <Stack gap="xs">
                        <Row gap="sm" align="center" wrap>
                          <Badge tone={tone(problem.severity)}>
                            {tr(
                              problem.severity === 1
                                ? "severityError"
                                : problem.severity === 2
                                  ? "severityWarning"
                                  : "severityInfo",
                            )}
                          </Badge>
                          <Text muted size="xs">
                            {problem.source}
                          </Text>
                        </Row>
                        <Button
                          variant="ghost"
                          size="sm"
                          icon="file-text"
                          onPress={() => open(problem)}
                        >
                          {problem.relativePath}:{problem.range.start.line + 1}
                        </Button>
                        <Text size="sm">{problem.message}</Text>
                      </Stack>
                    </ListItem>
                  ))}
                </List>
              </Stack>
            )}
            {(value.truncated || shown.length < value.items.length) && (
              <Text muted size="sm">
                {tr("problemsShowing", {
                  count: shown.length,
                  total: value.total,
                })}
              </Text>
            )}
            {value.truncated && (
              <Text muted size="sm">
                {tr("problemsCapped")}
              </Text>
            )}
            {visible < value.items.length && (
              <Button
                size="sm"
                variant="outline"
                onPress={() => set(limit, visible + 150)}
              >
                {tr("moreResults")}
              </Button>
            )}
          </Stack>
        </Tab>
        <Tab value="settings" label={tr("settings")} icon="settings">
          <Stack gap="md">
            {read(keybindingWarnings).length > 0 && (
              <Callout
                tone="warning"
                title={tr("keyRecovered", {
                  actions: read(keybindingWarnings)
                    .map((id) => tr(id))
                    .join(", "),
                })}
              />
            )}
            <InstallationStatus />
            <Card title={tr("basicServices")}>
              <Stack gap="md">
                <ToolCard
                  title="languageService"
                  tool="basedpyright"
                  info={inventory?.languageServer}
                />
                <Separator />
                <ToolCard
                  title="ruffService"
                  tool="ruff"
                  info={inventory?.ruff}
                />
              </Stack>
            </Card>
            <Card title={tr("featureSwitches")}>
              <Stack gap="md">
                <Feature
                  label="semanticHighlighting"
                  description="semanticDescription"
                  checked={d.semanticHighlighting}
                  disabled={busy || !service.semanticHighlighting}
                  reason={
                    !service.semanticHighlighting
                      ? service.ready
                        ? "noSemantic"
                        : "capabilityPending"
                      : undefined
                  }
                  onChange={(value) => change("semanticHighlighting", value)}
                />
                <Feature
                  label="inlayHints"
                  description="inlayDescription"
                  checked={d.inlayHints}
                  disabled={busy || !service.inlayHints}
                  reason={
                    !service.inlayHints
                      ? service.ready
                        ? "noInlay"
                        : "capabilityPending"
                      : undefined
                  }
                  onChange={(value) => change("inlayHints", value)}
                />
                <Feature
                  label="diagnosticSwitch"
                  description="diagnosticDescription"
                  checked={d.diagnostics}
                  disabled={busy}
                  onChange={(value) => change("diagnostics", value)}
                />
                <Feature
                  label="completionSwitch"
                  description="completionDescription"
                  checked={d.completion}
                  disabled={busy}
                  onChange={(value) => change("completion", value)}
                />
                {(!service.semanticHighlighting || !service.inlayHints) && (
                  <Text muted size="sm">
                    {tr("serviceSupport")}
                  </Text>
                )}
                {service.codeActions === undefined && (
                  <Text muted size="sm">
                    {tr("actionsUnknown")}
                  </Text>
                )}
              </Stack>
            </Card>
            <Card title={tr("memory")}>
              <Stack gap="sm">
                <Select
                  label={tr("maxRoots")}
                  value={d.maxRoots}
                  options={[1, 2, 3].map((value) => ({
                    value: String(value),
                    label: String(value),
                  }))}
                  disabled={busy}
                  onChange={(value) => change("maxRoots", value)}
                />
                {errors.maxRoots && (
                  <Text size="sm" tone="danger">
                    {tr("settingsNumber")}
                  </Text>
                )}
                <Field
                  label={tr("idleMinutes")}
                  error={errors.idleMinutes ? tr("settingsNumber") : undefined}
                >
                  <Input
                    label={tr("idleMinutes")}
                    labelHidden
                    value={d.idleMinutes}
                    disabled={busy}
                    invalid={!!errors.idleMinutes}
                    maxLength={2}
                    onChange={(value) => change("idleMinutes", value)}
                  />
                </Field>
                <Text muted size="sm">
                  {tr("lowMemory")}
                </Text>
              </Stack>
            </Card>
            <Card>
              <ShortcutSettings />
            </Card>
            {hasErrors && (
              <Callout tone="danger" title={tr("settingsInvalid")} icon="error">
                <Text size="sm">{tr("settingsInvalidHint")}</Text>
              </Callout>
            )}
            <Stack gap="sm">
              <Toolbar label={tr("settingsActions")} gap="sm">
                <Button
                  tone="accent"
                  icon="check"
                  size="sm"
                  disabled={
                    busy ||
                    Object.keys(
                      keybindingErrors(d.keybindings, browserPlatform()),
                    ).length > 0
                  }
                  onPress={() => save()}
                >
                  {tr("saveSettings")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onPress={() => save(true)}
                >
                  {tr("resetSettings")}
                </Button>
              </Toolbar>
              {read(saved) ? (
                <Text size="sm" tone="success">
                  {tr("settingsSaved")}
                </Text>
              ) : (
                <Text
                  size="sm"
                  muted={!dirty}
                  tone={dirty ? "warning" : "neutral"}
                >
                  {tr(dirty ? "unsavedSettings" : "settingsUpToDate")}
                </Text>
              )}
            </Stack>
            <Text muted size="xs">
              {tr("installExplicit")}
            </Text>
          </Stack>
        </Tab>
      </Tabs>
    </Stack>
  );
}
