import {
  Stack,
  Row,
  Text,
  Link,
  Button,
  IconButton,
  Code,
  List,
  ListItem,
  Input,
  Switch,
  Select,
  Separator,
  EmptyState,
  Field,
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
const problemsOpen = atom(true);
const severityFilters = atom([true, true, true]);
const expandedFiles = atom<Record<string, boolean>>({});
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
const problemPageSize = 150;
const error = atom("");
const editor = atom<EditorActionsState>({ active: false, unavailable: {} });
const keyMessages = atom<Partial<Record<ShortcutAction, string>>>({});
const recordingTarget = atom<ShortcutAction | null>(null);
const keybindingWarnings = atom<ShortcutAction[]>([]);
const shortcutEditor = atom<ShortcutAction | null>(null);
const suggestedPaths = atom<Partial<Record<ToolName, string>>>({});
const detectingPaths = atom<Partial<Record<ToolName, boolean>>>({});
const pathMessages = atom<Partial<Record<ToolName, string>>>({});
const pickingPath = atom<ToolName | null>(null);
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
      locale: panelLocale(),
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
    locale: panelLocale(),
  });
  if (result.tools) set(tools, result.tools);
  if (result.installation) set(installation, result.installation);
  if (result.languageServer && current === statusGeneration)
    set(server, result.languageServer);
  return result.tools as ToolInventory | undefined;
}
async function refresh() {
  if (read(refreshing)) return;
  set(refreshing, true);
  const current = generation,
    status = statusGeneration;
  try {
    await Promise.all([
      plugin
        .request("python.request", {
          action: "problems",
          locale: panelLocale(),
        })
        .then((result) => {
          if (result?.summary && current === generation) {
            set(summary, result.summary);
          }
        }),
      plugin
        .request("python.request", {
          action: "settingsGet",
          locale: panelLocale(),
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
      locale: panelLocale(),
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
      locale: panelLocale(),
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
      locale: panelLocale(),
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
      locale: panelLocale(),
    });
  } catch (e: any) {
    set(error, e.message);
  }
}
export function setup(ctx: PanelContext) {
  signal = ctx.signal;
  set(pickingPath, null);
  set(detectingPaths, {});
  set(saved, false);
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
    .request("python.request", { action: "settingsGet", locale: panelLocale() })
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
      locale: panelLocale(),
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
        locale: panelLocale(),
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
    <Stack gap="sm">
      {read(keybindingWarnings).length > 0 && (
        <Callout
          tone="warning"
          icon="warning"
          title={tr("keyRecovered", {
            actions: read(keybindingWarnings)
              .map((id) => tr(id))
              .join(", "),
          })}
        />
      )}
      {!read(editor).active && (
        <Text muted size="xs">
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
            <Row gap="sm" align="center" justify="between">
              <Box grow minWidth={0}>
                <Text size="sm">{tr(id)}</Text>
              </Box>
              <Button
                key={"record-" + id}
                tooltip={tr(
                  !read(editor).active ? "recordNeedsEditor" : "recordShortcut",
                  { action: tr(id) },
                )}
                size="sm"
                variant="outline"
                disabled={!read(editor).active || read(saving)}
                onPress={() => record(id)}
              >
                {parseKeybinding(bindings[id], browserPlatform())?.label ||
                  bindings[id] ||
                  tr("keyUnset")}
              </Button>
              <IconButton
                icon="edit"
                label={tr("editShortcut", { action: tr(id) })}
                size="sm"
                variant="ghost"
                disabled={read(saving)}
                onPress={() =>
                  set(shortcutEditor, read(shortcutEditor) === id ? null : id)
                }
              />
            </Row>
            {read(shortcutEditor) === id && (
              <Field
                label={tr("shortcutBinding", { action: tr(id) })}
                error={message}
              >
                <Input
                  label={tr("shortcutBinding", { action: tr(id) })}
                  labelHidden
                  value={bindings[id]}
                  invalid={!!issue}
                  disabled={read(saving)}
                  onChange={(value) => update(id, value)}
                />
              </Field>
            )}
            {message && read(shortcutEditor) !== id && (
              <Text size="xs" tone="danger">
                {message}
              </Text>
            )}
            {possibleGlobalConflict(bindings[id], browserPlatform()) && (
              <Text tone="warning" size="xs">
                {tr("keyGlobalWarning")}
              </Text>
            )}
            {read(keyMessages)[id] && (
              <Text size="xs">{read(keyMessages)[id]}</Text>
            )}
          </Stack>
        );
      })}
      <Row justify="end">
        <Button
          key="reset-shortcuts"
          size="sm"
          variant="ghost"
          disabled={read(saving)}
          onPress={() => {
            change("keybindings", { ...defaultKeybindings });
            set(keyMessages, {});
          }}
        >
          {tr("restoreDefault")}
        </Button>
      </Row>
      {read(shortcutEditor) && (
        <Text muted size="xs">
          {tr("keyFormatHelp")}
        </Text>
      )}
      <Text muted size="xs">
        {tr("completionSwitch")}: {tr("completionKeys")} · {tr("signature")}:{" "}
        {tr("signatureKeys")}
      </Text>
    </Stack>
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
    <Box direction="row" gap="xs" align="center" minHeight={32}>
      <Box grow minWidth={0}>
        <Switch
          label={tr(label)}
          checked={checked}
          disabled={disabled}
          onChange={onChange}
        />
      </Box>
      <IconButton
        icon="info"
        label={tr("featureHelp", { feature: tr(label) })}
        tooltip={reason ? tr(description) + " " + tr(reason) : tr(description)}
        variant="ghost"
        tone="neutral"
        size="xs"
      />
    </Box>
  );
}

function ToolCard({ tool, info }: { tool: ToolName; info?: ToolInfo }) {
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
  const current = read(draft)[field];
  const suggested = read(suggestedPaths)[tool] || "";
  const detecting = !!read(detectingPaths)[tool];
  const togglePath = async (value: boolean) => {
    set(open, value);
    if (!value) return;
    set(detectingPaths, { ...read(detectingPaths), [tool]: true });
    set(pathMessages, { ...read(pathMessages), [tool]: "" });
    try {
      const inventory = await refreshTools();
      const detected =
        tool === "ruff" ? inventory?.ruff : inventory?.languageServer;
      if (!signal?.aborted && read(open))
        set(suggestedPaths, {
          ...read(suggestedPaths),
          [tool]: detected?.installed ? detected.path : "",
        });
    } catch (e: any) {
      set(pathMessages, { ...read(pathMessages), [tool]: e.message });
    } finally {
      if (!signal?.aborted)
        set(detectingPaths, { ...read(detectingPaths), [tool]: false });
    }
  };
  const choose = async () => {
    if (read(pickingPath)) return;
    set(pickingPath, tool);
    set(pathMessages, { ...read(pathMessages), [tool]: "" });
    try {
      const result = await plugin.request(
        "python.request",
        {
          action: "chooseProgram",
          tool,
          initialPath: read(draft)[field] || read(suggestedPaths)[tool] || "",
          locale: panelLocale(),
        },
        { timeoutMs: 120000 },
      );
      if (typeof result.path === "string") change(field, result.path);
      if (result.message)
        set(pathMessages, { ...read(pathMessages), [tool]: result.message });
    } catch (e: any) {
      set(pathMessages, { ...read(pathMessages), [tool]: e.message });
    } finally {
      if (!signal?.aborted) set(pickingPath, null);
    }
  };
  return (
    <Stack gap="sm">
      <Row gap="sm" align="center" justify="between">
        <Box grow minWidth={0} gap="xs">
          <Row gap="sm" align="center">
            <StatusDot tone={installed ? "success" : "warning"} />
            <Text size="sm" weight="medium">
              {tool === "ruff" ? "Ruff" : info?.name || "basedpyright"}
            </Text>
          </Row>
          <Text muted size="xs">
            {installed
              ? info?.version?.replace(
                  /^(?:basedpyright|pyright|ruff)\s+/i,
                  "",
                ) || tr("versionUnknown")
              : tr("notDetected")}
          </Text>
        </Box>
        <Row gap="xs" align="center">
          <Button
            key={(update ? "update-" : "install-") + tool}
            tooltip={tr(
              update
                ? "updateTool"
                : tool === "ruff"
                  ? "installRuff"
                  : "installBasedpyright",
              { tool },
            )}
            size="sm"
            variant={update ? "ghost" : "solid"}
            tone="accent"
            disabled={busy}
            onPress={() => previewInstall(tool, update)}
          >
            {tr(update ? "update" : "install")}
          </Button>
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
      <Row justify="between" align="center" gap="sm">
        <Text size="sm" weight="medium">
          {tr("pathOverride")}
        </Text>
        <IconButton
          key={"path-" + tool}
          icon={read(open) || issue ? "collapse" : "expand"}
          label={tr(
            read(open) || issue ? "collapseProgramPath" : "expandProgramPath",
            { tool },
          )}
          variant="ghost"
          size="sm"
          onPress={() => togglePath(!(read(open) || !!issue))}
        />
      </Row>
      {(read(open) || !!issue) && (
        <Box paddingX="md" gap="xs">
          <Field
            label={tr(field)}
            error={issue ? tr("settingsPath") : undefined}
          >
            <Row gap="sm" align="center">
              <Box grow minWidth={0}>
                <Input
                  label={tr(field)}
                  labelHidden
                  value={current || suggested}
                  placeholder={tr("autoDetect")}
                  disabled={read(saving) || detecting}
                  invalid={!!issue}
                  onChange={(value) => {
                    set(suggestedPaths, {
                      ...read(suggestedPaths),
                      [tool]: "",
                    });
                    change(field, value);
                  }}
                />
              </Box>
              <Button
                key={"choose-" + tool}
                size="sm"
                variant="outline"
                disabled={read(saving) || !!read(pickingPath)}
                onPress={choose}
              >
                {tr("chooseProgram")}
              </Button>
            </Row>
          </Field>
          <Text muted size="xs">
            {detecting
              ? tr("detectingProgram")
              : read(pathMessages)[tool] ||
                (!installed
                  ? tr("programNotInstalled")
                  : current
                    ? tr("customProgram")
                    : suggested
                      ? tr("detectedPath", { path: suggested })
                      : tr("autoDetect"))}
          </Text>
        </Box>
      )}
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
function SectionTitle({ label }: { label: MessageKey }) {
  return (
    <Text muted size="sm" weight="semibold">
      {tr(label)}
    </Text>
  );
}

function StatusDot({
  tone,
  square = false,
}: {
  tone: "danger" | "warning" | "neutral" | "success" | "accent";
  square?: boolean;
}) {
  return (
    <Text tone={tone} size="xs">
      {square ? "■" : "●"}
    </Text>
  );
}

function ProblemsSection() {
  const value = read(summary),
    filters = read(severityFilters);
  const counts = value.items.reduce(
    (counts, problem) => {
      counts[problem.severity === 1 ? 0 : problem.severity === 2 ? 1 : 2]++;
      return counts;
    },
    [0, 0, 0],
  );
  const filtered = value.items.filter(
    (problem) =>
      filters[problem.severity === 1 ? 0 : problem.severity === 2 ? 1 : 2],
  );
  const pageEnd = Math.min(
    read(limit),
    Math.max(
      problemPageSize,
      Math.ceil(filtered.length / problemPageSize) * problemPageSize,
    ),
  );
  const pageStart = pageEnd - problemPageSize;
  const shown = filtered.slice(pageStart, pageEnd);
  const files = new Map<string, Problem[]>();
  for (const problem of shown) {
    const items = files.get(problem.uri);
    if (items) items.push(problem);
    else files.set(problem.uri, [problem]);
  }
  const tones = ["danger", "warning", "neutral"] as const;
  const countLabels = ["errorsCount", "warningsCount", "infoCount"] as const;
  return (
    <Stack gap="sm">
      <Row gap="sm" align="center" wrap>
        <SectionTitle label="diagnostics" />
        <Row gap="xs" align="center" wrap>
          {counts.map((count, index) => (
            <Box
              key={"severity-pill-" + index}
              direction="row"
              align="center"
              gap="xs"
              paddingX="sm"
              height={20}
              radius="full"
              border={filters[index] ? "accent" : true}
              background={filters[index] ? "accent" : "none"}
            >
              <StatusDot tone={tones[index]} square />
              <Text size="xs" tone={filters[index] ? "accent" : "neutral"}>
                <Link onPress={() => {
                  set(
                    severityFilters,
                    read(severityFilters).map((active, i) =>
                      i === index ? !active : active,
                    ),
                  );
                  set(limit, problemPageSize);
                }}>
                  {tr(countLabels[index], { count })}
                </Link>
              </Text>
            </Box>
          ))}
        </Row>
        <Box grow />
        <IconButton
          icon={read(problemsOpen) ? "collapse" : "expand"}
          label={tr(
            read(problemsOpen) ? "collapseProblems" : "expandProblems",
          )}
          variant="ghost"
          size="sm"
          onPress={() => set(problemsOpen, !read(problemsOpen))}
        />
      </Row>
      {read(problemsOpen) && (
        <Box paddingX="md" gap="sm" minWidth={0}>
          {read(refreshing) && <Spinner label={tr("refreshingProblems")} />}
          {!filtered.length ? (
            <EmptyState
              title={tr(value.items.length ? "noMatchingProblems" : "allClear")}
              description={tr(
                value.items.length ? "problemFiltersHelp" : "panelOpen",
              )}
              icon={value.items.length ? "filter" : "check"}
            >
              {!value.items.length && (
                <Text muted size="xs">
                  {tr("noProblems")}
                </Text>
              )}
            </EmptyState>
          ) : (
            [...files].map(([uri, problems], index) => {
              const expanded = read(expandedFiles)[uri] ?? index === 0;
              return (
                <Box key={uri} border radius="lg" gap="none" minWidth={0}>
                  <Box
                    background="muted"
                    minWidth={0}
                    direction="row"
                    align="center"
                    gap="xs"
                    paddingX="md"
                    paddingY="xs"
                  >
                    <Box grow minWidth={0}>
                      <Text truncate size="xs">
                        <Code>{problems[0].relativePath}</Code>
                      </Text>
                    </Box>
                    <Box shrink={false} maxWidth="48%">
                      <Text muted size="xs">
                        {tr("fileProblemsCount", { count: problems.length }) +
                          " · " +
                          [
                            ...new Set(
                              problems.map((problem) => problem.source),
                            ),
                          ].join(", ")}
                      </Text>
                    </Box>
                    <IconButton
                      key={"problem-file-" + uri}
                      variant="ghost"
                      size="xs"
                      icon={expanded ? "collapse" : "expand"}
                      label={tr(
                        expanded ? "collapseProblemFile" : "expandProblemFile",
                        { file: problems[0].relativePath },
                      )}
                      onPress={() =>
                        set(expandedFiles, {
                          ...read(expandedFiles),
                          [uri]: !expanded,
                        })
                      }
                    />
                  </Box>
                  {expanded && (
                    <List label={problems[0].relativePath}>
                      {problems.map((problem, i) => {
                        const severity =
                          problem.severity === 1
                            ? 0
                            : problem.severity === 2
                              ? 1
                              : 2;
                        return (
                          <ListItem
                            key={"problem-" + uri + ":" + i}
                            onPress={() => open(problem)}
                          >
                            {i > 0 && <Separator />}
                            <Box
                              direction="row"
                              align="start"
                              gap="sm"
                              width="100%"
                              minWidth={0}
                              paddingX="xs"
                              paddingY="xs"
                            >
                              <Box height={20} justify="center" shrink={false}>
                                <StatusDot tone={tones[severity]} />
                              </Box>
                              <Box grow minWidth={0} gap="none" align="start">
                                <Text size="sm">{problem.message}</Text>
                                <Text muted size="xs">
                                  {tr("problemLine", {
                                    line: problem.range.start.line + 1,
                                  })}
                                </Text>
                              </Box>
                            </Box>
                          </ListItem>
                        );
                      })}
                    </List>
                  )}
                </Box>
              );
            })
          )}
          {(shown.length < filtered.length || value.truncated) &&
            filtered.length > 0 && (
              <Text muted size="xs">
                {tr("problemsShowing", {
                  from: pageStart + 1,
                  to: pageStart + shown.length,
                  total: filtered.length,
                })}
              </Text>
            )}
          {value.truncated && (
            <Text muted size="xs">
              {tr("receivedProblems", {
                count: value.items.length,
                total: value.total,
              })}
            </Text>
          )}
          {(pageStart > 0 || pageEnd < filtered.length) && (
            <Row gap="sm" justify="between">
              <Button
                size="sm"
                variant="ghost"
                disabled={pageStart === 0}
                onPress={() => set(limit, pageEnd - problemPageSize)}
              >
                {tr("previousProblems")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={pageEnd >= filtered.length}
                onPress={() => set(limit, pageEnd + problemPageSize)}
              >
                {tr("nextProblems")}
              </Button>
            </Row>
          )}
        </Box>
      )}
    </Stack>
  );
}

export default function Panel() {
  const d = read(draft),
    errors = read(validation),
    busy = read(saving),
    service = read(server),
    inventory = read(tools);
  const dirty = isDirty(),
    hasErrors = Object.values(errors).some(Boolean);
  return (
    <Stack gap="md">
      <Row justify="between" align="center" gap="sm">
        <Text size="sm" weight="semibold">
          {tr("pluginName")}
        </Text>
        <IconButton
          icon="refresh"
          label={tr("refreshPanel")}
          variant="ghost"
          size="sm"
          disabled={read(refreshing)}
          onPress={refresh}
        />
      </Row>
      {dirty && (
        <Callout tone="warning" icon="info" title={tr("unsavedSettings")} />
      )}
      {read(error) && (
        <Callout tone="danger" title={tr("failed")} icon="error">
          <Text size="sm">{read(error)}</Text>
        </Callout>
      )}
      <ProblemsSection />
      <Separator />
      <Row gap="md" align="center" justify="between">
        <SectionTitle label="interfaceLanguage" />
        <Box minWidth={128}>
          <Select
            label={tr("interfaceLanguage")}
            labelHidden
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
        </Box>
      </Row>
      <Separator />
      <Stack gap="sm">
        <SectionTitle label="services" />
        <Box paddingX="md" gap="md" minWidth={0}>
          <InstallationStatus />
          <ToolCard tool="basedpyright" info={inventory?.languageServer} />
          <Separator />
          <ToolCard tool="ruff" info={inventory?.ruff} />
        </Box>
      </Stack>
      <Separator />
      <Stack gap="sm">
        <SectionTitle label="editorBehavior" />
        <Box paddingX="md" gap="xs">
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
        </Box>
      </Stack>
      <Separator />
      <Stack gap="sm">
        <SectionTitle label="resourceLimits" />
        <Box paddingX="md" gap="sm">
          <Row gap="sm" align="center" justify="between">
            <Text size="sm">{tr("maxRoots")}</Text>
            <Box width={88} shrink={false}>
              <Select
                label={tr("maxRoots")}
                labelHidden
                value={d.maxRoots}
                options={[1, 2, 3].map((value) => ({
                  value: String(value),
                  label: String(value),
                }))}
                disabled={busy}
                onChange={(value) => change("maxRoots", value)}
              />
            </Box>
          </Row>
          {errors.maxRoots && (
            <Text size="xs" tone="danger">
              {tr("settingsNumber")}
            </Text>
          )}
          <Row gap="sm" align="center" justify="between">
            <Text size="sm">{tr("idleMinutes")}</Text>
            <Box width={88} shrink={false}>
              <Input
                label={tr("idleMinutes")}
                labelHidden
                value={d.idleMinutes}
                disabled={busy}
                invalid={!!errors.idleMinutes}
                maxLength={2}
                onChange={(value) => change("idleMinutes", value)}
              />
            </Box>
          </Row>
          {errors.idleMinutes && (
            <Text size="xs" tone="danger">
              {tr("settingsNumber")}
            </Text>
          )}
        </Box>
      </Stack>
      <Separator />
      <Stack gap="sm">
        <SectionTitle label="shortcuts" />
        <Box paddingX="md" minWidth={0}>
          <ShortcutSettings />
        </Box>
      </Stack>
      {hasErrors && (
        <Callout tone="danger" title={tr("settingsInvalid")} icon="error">
          <Text size="sm">{tr("settingsInvalidHint")}</Text>
        </Callout>
      )}
      <Separator />
      <Toolbar label={tr("settingsActions")} gap="sm">
        <Box direction="row" align="center" gap="sm" grow minWidth={0}>
          <StatusDot tone={dirty ? "warning" : "success"} />
          <Text size="xs" muted>
            {tr(
              read(saved)
                ? "settingsSaved"
                : dirty
                  ? "unsavedSettings"
                  : "settingsUpToDate",
            )}
          </Text>
        </Box>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onPress={() => save(true)}
        >
          {tr("resetSettings")}
        </Button>
        <Button
          tone="accent"
          icon="check"
          size="sm"
          disabled={
            busy ||
            Object.keys(keybindingErrors(d.keybindings, browserPlatform()))
              .length > 0
          }
          onPress={() => save()}
        >
          {tr("saveSettings")}
        </Button>
      </Toolbar>
    </Stack>
  );
}
