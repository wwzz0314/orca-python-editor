const messages = {
  services: ["Services", "服务"],
  editorBehavior: ["Editor behavior", "编辑器行为"],
  resourceLimits: ["Resource limits", "资源限制"],
  featureHelp: ["About {feature}", "{feature}说明"],
  install: ["Install", "安装"],
  update: ["Update", "更新"],
  chooseProgram: ["Choose file…", "选择文件…"],
  detectingProgram: ["Detecting program…", "正在检测程序…"],
  programNotInstalled: [
    "Not installed; automatic detection is unavailable.",
    "未安装，无法自动检测。",
  ],
  customProgram: ["Custom program path", "自定义程序路径"],
  pickerUnavailable: [
    "The system file picker is unavailable. Enter the program path manually.",
    "系统文件选择器不可用，请手动输入程序路径。",
  ],
  pickerBusy: ["A file picker is already open.", "已有文件选择器打开。"],
  editShortcut: ["Edit {action} shortcut", "编辑{action}快捷键"],
  keyUnset: ["Unassigned", "未设置"],
  hideSeverity: ["Hide {severity} diagnostics", "隐藏{severity}诊断"],
  showSeverity: ["Show {severity} diagnostics", "显示{severity}诊断"],
  collapseProblems: ["Collapse problems", "收起问题"],
  expandProblems: ["Expand problems", "展开问题"],
  noMatchingProblems: [
    "No problems match these filters",
    "当前筛选条件下没有问题",
  ],
  problemFiltersHelp: [
    "Use the severity counts to include or hide diagnostics.",
    "点击严重程度计数以显示或隐藏诊断。",
  ],
  receivedProblems: [
    "Received {count} of {total} diagnostics; all severity counts describe this received summary.",
    "已接收 {count} 条，共 {total} 条诊断；严重程度计数均以已接收汇总为准。",
  ],
  collapseProblemFile: ["Collapse {file}", "收起 {file}"],
  expandProblemFile: ["Expand {file}", "展开 {file}"],
  problemLine: ["Line {line}", "第 {line} 行"],
  pythonVersionUnknown: [
    "Python interpreter version is unavailable.",
    "未检测到 Python 解释器版本。",
  ],
  interfaceLanguage: ["Interface language", "界面语言"],
  interfaceLanguageHint: [
    "Preview this panel immediately; save to apply to all Python editors.",
    "立即预览此面板；保存后应用于所有 Python 编辑器。",
  ],
  followOrca: ["Follow Orca", "跟随 Orca"],
  languageEnglish: ["English", "英语"],
  languageChinese: ["Simplified Chinese", "简体中文"],
  settingsLanguage: [
    "Choose a supported interface language.",
    "请选择支持的界面语言。",
  ],
  shortcutBinding: ["{action} shortcut", "{action}快捷键"],
  recordShortcut: ["Record {action}", "录制{action}"],
  resetShortcut: ["Restore {action} default", "恢复{action}默认键位"],
  record: ["Record", "录制"],
  restoreDefault: ["Restore default", "恢复默认"],
  recordNeedsEditor: [
    "Open a Python file before recording.",
    "先打开一个 Python 文件再录制。",
  ],
  recordGuide: [
    "Click the recording box in the editor, then press a shortcut. Escape cancels.",
    "点击编辑器中的录制框，再按下快捷键，Esc 取消。",
  ],
  recordOverlay: [
    "Click here, then press a shortcut · Escape to cancel",
    "点击此处，按下快捷键；Esc 取消",
  ],
  recordSaved: ["Shortcut saved and applied.", "快捷键已保存并生效。"],
  recordUnavailable: [
    "The editor did not start recording. Select the Python editor tab and try again.",
    "编辑器未能开始录制，请切换到 Python 编辑器标签后重试。",
  ],
  recordCancelled: ["Recording cancelled.", "已取消录制。"],
  keyInvalid: [
    "Use one key with optional Mod, Ctrl, Meta, Alt or Shift modifiers, for example Mod+Shift+K. A modifier alone is invalid.",
    "请输入一个按键及可选的 Mod、Ctrl、Meta、Alt、Shift 修饰键，例如 Mod+Shift+K；不能只输入修饰键。",
  ],
  keyDuplicate: ["Conflicts with {action}.", "与「{action}」的快捷键冲突。"],
  keyRecovered: [
    "Invalid or legacy shortcuts restored to defaults: {actions}. Review and save to keep them.",
    "无效或旧版键位已恢复默认：{actions}。请检查并保存。",
  ],
  keyGlobalWarning: [
    "Orca or the operating system may intercept this shortcut. Global conflicts cannot be reliably detected.",
    "此键位可能被 Orca 或操作系统优先处理；无法可靠检测全局冲突。",
  ],
  keyFormatHelp: [
    "Mod means Ctrl on Windows/Linux and Cmd on macOS. Ctrl is also accepted. Changes apply to all open Python editors after saving; recording saves the captured binding immediately.",
    "Mod 在 Windows/Linux 表示 Ctrl，在 macOS 表示 Cmd，也接受 Ctrl 写法。保存后所有已打开的 Python 编辑器立即生效；录制完成会立即保存该键位。",
  ],
  editorActions: ["Editor actions", "编辑器操作"],
  openPythonFirst: ["Open a Python file first.", "先打开一个 Python 文件。"],
  noLanguageService: [
    "No language service. Install or configure basedpyright / Pyright in the sidebar.",
    "无语言服务，请在侧边栏安装或配置 basedpyright / Pyright。",
  ],
  connectFile: ["Connect / choose file", "连接/选择文件"],
  commandSent: [
    "Sent to Python editor: {action}",
    "已发送到 Python 编辑器：{action}",
  ],
  pluginName: ["Python Editor", "Python 编辑器"],
  allClear: ["All clear", "一切就绪"],
  detectServer: ["Detect language server again", "重新检测语言服务"],
  detectRuff: ["Detect Ruff again", "重新检测 Ruff"],
  detectedPath: ["Detected: {path}", "已检测：{path}"],
  pathOverride: ["Program path", "程序路径"],
  basicServices: ["Basic services", "基础服务"],
  sidebarTabs: ["Python Editor sections", "Python 编辑器分区"],
  shortcuts: ["Shortcuts", "快捷键"],
  refreshPanel: ["Refresh status and problems", "刷新状态与问题"],
  refreshingProblems: ["Refreshing problems…", "正在刷新问题…"],
  localService: ["Local language intelligence", "本机语言服务"],
  serverOnDemand: [
    "Starts when a Python file needs it",
    "在 Python 文件需要时按需启动",
  ],
  serverMissing: [
    "Install a language server to get started",
    "安装语言服务器以开始使用",
  ],
  capabilityAvailable: ["{feature} ✓", "{feature} ✓"],
  capabilityUnavailable: ["{feature} —", "{feature} —"],
  capabilityUnknown: ["{feature} ?", "{feature} ?"],
  capabilityPending: [
    "Open a Python file to check server support.",
    "打开 Python 文件以检查服务端支持情况。",
  ],
  actionsUnknown: [
    "Code action support has not been reported by this server.",
    "此服务器尚未上报代码操作支持情况。",
  ],
  errorsCount: ["{count} errors", "{count} 错误"],
  warningsCount: ["{count} warnings", "{count} 警告"],
  infoCount: ["{count} info", "{count} 提示"],
  severityError: ["Error", "错误"],
  severityWarning: ["Warning", "警告"],
  severityInfo: ["Info", "提示"],
  fileProblemsCount: ["{count} problems", "{count} 条"],
  problemLocation: ["Ln {line}, Col {column}", "第 {line} 行，第 {column} 列"],
  previousProblems: ["Previous page", "上一页"],
  nextProblems: ["Next page", "下一页"],
  problemsShowing: [
    "Showing {from}–{to} of {total} problems",
    "显示第 {from}–{to} 条，共 {total} 条问题",
  ],
  countsPartial: [
    "Severity counts cover the received summary only.",
    "严重度计数仅包含已接收的问题汇总。",
  ],
  problemsGuide: [
    "Select a file location to open it in the editor.",
    "点击文件位置，在编辑器中定位。",
  ],
  semanticDescription: [
    "Color symbols using the language server's type information.",
    "根据语言服务器的类型信息为符号着色。",
  ],
  inlayDescription: [
    "Show inferred types and parameter names beside your code.",
    "在代码旁显示推断类型与参数名称。",
  ],
  diagnosticDescription: [
    "Report errors and warnings in analyzed Python files.",
    "报告已分析 Python 文件中的错误与警告。",
  ],
  completionDescription: [
    "Suggest symbols and members as you type.",
    "输入时建议符号与成员。",
  ],
  lowMemory: [
    "On 8 GB machines, use 1 root and a short idle timeout. Each root shares one server.",
    "8 GB 设备建议保留 1 个工作区根目录并缩短空闲时间。每个根目录共享一个服务进程。",
  ],
  unsavedSettings: ["Unsaved changes", "有未保存的更改"],
  settingsUpToDate: ["All changes saved", "更改已保存"],
  settingsActions: ["Settings actions", "设置操作"],
  settingsInvalid: ["Check the highlighted settings", "请检查标出的设置项"],
  settingsInvalidHint: [
    "Correct the highlighted fields and save again.",
    "修正标出的字段后重新保存。",
  ],
  navigationKeys: ["Navigation", "导航"],
  editingKeys: ["Editing", "编辑"],
  definitionKeys: ["Ctrl+Click / F12", "Ctrl+单击 / F12"],
  referencesKeys: ["Shift+F12", "Shift+F12"],
  outlineKeys: ["Ctrl+Shift+O", "Ctrl+Shift+O"],
  renameKeys: ["F2", "F2"],
  actionsKeys: ["Alt+Enter", "Alt+Enter"],
  formatKeys: ["Ctrl+Alt+F", "Ctrl+Alt+F"],
  completionKeys: ["Ctrl+Space", "Ctrl+Space"],
  signatureKeys: ["Ctrl+Shift+Space", "Ctrl+Shift+Space"],
  advanced: ["Paths and overrides", "路径与覆盖"],
  advancedHint: [
    "Override automatic discovery with an executable file path.",
    "使用可执行文件路径覆盖自动探测结果。",
  ],
  serverDifference: [
    "basedpyright adds semantic highlighting and inlay hints. Pyright supports navigation, completion and diagnostics.",
    "basedpyright 增加语义高亮与类型推断；Pyright 支持导航、补全和诊断。",
  ],
  ruffService: ["Ruff formatter", "Ruff 格式化工具"],
  ruffDescription: [
    "Optional fast formatting. No background Ruff server is kept running.",
    "可选的快速格式化工具，不常驻 Ruff 后台服务。",
  ],
  installed: ["Installed", "已安装"],
  versionUnknown: ["Version unavailable", "无法获取版本"],
  installBasedpyright: ["Install basedpyright", "安装 basedpyright"],
  installRuff: ["Install ruff", "安装 ruff"],
  updateTool: ["Update {tool}", "更新 {tool}"],
  detectTools: ["Detect again", "重新检测"],
  toolPath: ["Executable", "可执行文件"],
  toolVersion: ["Version", "版本"],
  installPreview: ["Review installation", "确认安装命令"],
  installConsent: [
    "This command downloads and installs {tool} on this computer. Confirm to run it. It stops after 5 minutes; you can cancel while it runs.",
    "此命令将在本机下载并安装 {tool}。确认后才会执行，5 分钟超时，执行期间可取消。",
  ],
  confirmInstall: ["Confirm and install", "确认并安装"],
  installPreparing: ["Preparing installation…", "正在准备安装…"],
  installRunning: ["Installing {tool}…", "正在安装 {tool}…"],
  installSucceeded: ["{tool} installed successfully", "{tool} 安装成功"],
  installFailed: ["{tool} installation failed", "{tool} 安装失败"],
  installCancelled: ["{tool} installation cancelled", "已取消安装 {tool}"],
  installTimedOut: [
    "{tool} installation timed out after 5 minutes",
    "{tool} 安装超过 5 分钟，已停止",
  ],
  cancelInstall: ["Cancel installation", "取消安装"],
  installOutput: [
    "Installation output (last 12,000 characters per stream)",
    "安装输出（每个输出流保留最后 12,000 字符）",
  ],
  standardOutput: ["Standard output", "标准输出"],
  standardError: ["Standard error", "标准错误"],
  reconnectAfterInstall: [
    "Tools were detected again. Reconnect the Python editor to restart its language server. A saved path override still takes priority.",
    "已重新检测工具。请重新连接 Python 编辑器以重启语言服务；已保存的路径覆盖仍优先生效。",
  ],
  installBusy: [
    "Another installation is running. Wait for it or cancel it first.",
    "已有安装任务运行中，请等待完成或先取消。",
  ],
  installExpired: [
    "The installation preview expired. Review the command again.",
    "安装命令预览已过期，请重新预览并确认。",
  ],
  invalidTool: [
    "Choose basedpyright or ruff.",
    "请选择 basedpyright 或 ruff。",
  ],
  noInstaller: [
    "No supported installer found. Install uv, Python with pip, or npm (basedpyright only), then detect again.",
    "未找到可用安装器。请先安装 uv、含 pip 的 Python 或 npm（仅 basedpyright），再重新检测。",
  ],
  installExplicit: [
    "Downloads run only after you review and confirm an install command.",
    "只有预览并确认安装命令后才会下载依赖。",
  ],
  settings: ["Settings", "设置"],
  languageService: ["Language services", "语言服务"],
  pyrightPath: ["Language server program path", "语言服务器程序路径"],
  expandProgramPath: ["Expand {tool} program path", "展开 {tool} 程序路径"],
  collapseProgramPath: ["Collapse {tool} program path", "收起 {tool} 程序路径"],
  languageServer: ["Language server", "语言服务器"],
  notDetected: ["Not detected", "未检测到"],
  ruffPath: ["Ruff path", "Ruff 路径"],
  autoDetect: ["Leave blank to auto-detect", "留空自动探测"],
  featureSwitches: ["Features", "功能开关"],
  semanticHighlighting: ["Semantic highlighting", "语义高亮"],
  inlayHints: ["Type inference", "类型推断"],
  diagnosticSwitch: ["Diagnostics", "诊断"],
  completionSwitch: ["Completion", "补全"],
  memory: ["Memory", "内存"],
  maxRoots: ["Maximum roots (1–3)", "最大 roots（1–3）"],
  idleMinutes: ["Idle exit minutes (1–60)", "空闲退出分钟（1–60）"],
  saveSettings: ["Save", "保存"],
  resetSettings: ["Restore defaults", "恢复默认"],
  settingsSaved: [
    "Settings saved and applied to connected editors.",
    "设置已保存，并已应用到已连接的编辑器。",
  ],
  settingsNumber: [
    "Enter an integer within the indicated range.",
    "请输入所示范围内的整数。",
  ],
  settingsPath: [
    "Leave blank or enter an existing executable file path.",
    "请留空或输入存在的可执行文件路径。",
  ],
  serviceSupport: [
    "Semantic highlighting and inlay hints require basedpyright. Open a Python file to check server capabilities; unsupported features stay disabled.",
    "语义高亮与类型推断需要 basedpyright。打开 Python 文件后检查服务端能力；不支持的功能保持禁用。",
  ],
  noSemantic: [
    "This language server does not provide semantic tokens.",
    "此语言服务未提供语义高亮。",
  ],
  noInlay: [
    "This language server does not provide inlay hints.",
    "此语言服务未提供类型推断。",
  ],
  codeActions: ["Code actions", "代码操作"],
  noActions: ["No available actions", "无可用操作"],
  actionChanged: [
    "The document or action changed. Request code actions again.",
    "文档或操作已更改，请重新请求代码操作。",
  ],
  applyAction: ["Apply action to disk", "应用操作并写入磁盘"],
  actionApplied: ["Code action saved to disk.", "代码操作已保存到磁盘。"],
  unsupportedCommand: [
    "The language server cannot execute this command: ",
    "语言服务无法执行此命令：",
  ],
  editAppliedCommandFailed: [
    "The edit was saved, but the following command failed: ",
    "编辑已保存，但后续命令失败：",
  ],
  noRuff: [
    "Ruff was not found. Install it with pip install ruff or uv tool install ruff, then add it to PATH or set RUFF_BIN.",
    "找不到 Ruff。请运行 pip install ruff 或 uv tool install ruff，并加入 PATH 或设置 RUFF_BIN。",
  ],
  ruffTimeout: [
    "Ruff formatting timed out after 10 seconds.",
    "Ruff 格式化超过 10 秒，已停止。",
  ],
  ruffFailed: ["Ruff formatting failed:", "Ruff 格式化失败："],
  invalidEdits: [
    "Invalid edit range or UTF-16 position.",
    "编辑范围或 UTF-16 位置无效。",
  ],
  overlapEdits: ["Overlapping edits were rejected.", "已拒绝重叠编辑。"],
  outsideRename: [
    "Rename cannot write outside this workspace:",
    "重命名不能写入当前工作区之外：",
  ],
  linkRename: [
    "Rename does not support symbolic links or hard links:",
    "重命名不支持符号链接或硬链接：",
  ],
  dirtyRename: [
    "Save or close the unsaved Python Editor draft before applying rename:",
    "应用重命名前请保存或关闭未保存的 Python 编辑器草稿：",
  ],
  renameLimit: [
    "Operation exceeds the file or memory safety limit.",
    "操作超过文件数量或内存安全上限。",
  ],
  rollbackFailed: [
    "Some files could not be restored. Original content is retained in these backup files:",
    "部分文件无法恢复，原始内容已保留在以下备份文件中：",
  ],
  draftUnavailable: [
    "An open Python Editor did not confirm its current draft. Focus or close that tab and retry.",
    "打开的 Python 编辑器未确认当前草稿。请聚焦或关闭该标签页后重试。",
  ],
  applyDisk: ["Apply rename to disk", "应用重命名并写入磁盘"],
  cancel: ["Cancel", "取消"],
  renameApplied: ["Rename saved to disk.", "重命名已保存到磁盘。"],
  renameWarning: [
    "This writes every listed file to disk. Save or close drafts in other editor types first: Orca cannot report their dirty state. Disk changes have no editor undo.",
    "此操作将所有列出的文件写入磁盘。请先保存或关闭其他类型编辑器中的草稿，Orca 无法查询其未保存状态。磁盘修改不能通过编辑器撤销。",
  ],
  affectedLines: ["{lines} lines", "{lines} 行"],
  problemsCapped: [
    "Showing a bounded Problems summary; more diagnostics may exist.",
    "问题汇总已达显示上限，可能还有更多诊断。",
  ],
  signature: ["Parameter hints", "参数提示"],
  connecting: ["Connecting to language server…", "正在连接语言服务器…"],
  connected: ["Language server ready", "语言服务器已就绪"],
  readyOnDemand: [
    "Ready · language server on demand",
    "已就绪 · 按需启动语言服务器",
  ],
  largeFile: [
    "Large file: definition navigation only; diagnostics and completion are paused.",
    "大文件：仅保留定义跳转，已暂停诊断和补全。",
  ],
  connect: ["Reconnect", "重新连接"],
  definition: ["Go to definition", "转到定义"],
  definitions: ["Definitions", "定义"],
  outline: ["Outline", "大纲"],
  references: ["References", "引用"],
  diagnostics: ["Problems", "问题"],
  rename: ["Rename", "重命名"],
  format: ["Format document", "格式化文档"],
  more: ["More actions", "更多操作"],
  moreResults: ["Show more results", "显示更多结果"],
  close: ["Close", "关闭"],
  loading: ["Loading…", "正在加载…"],
  empty: ["No results found", "没有找到结果"],
  noProblems: ["No problems in analyzed files", "已分析文件没有问题"],
  failed: ["Something went wrong", "操作失败"],
  retry: ["Try again", "重试"],
  selectFile: ["Connect Python file", "连接 Python 文件"],
  ambiguous: [
    "Several files have the same content. Choose this file below.",
    "多个文件内容相同，请选择当前文件。",
  ],
  noFile: [
    "Save this file first, then reconnect, or enter its absolute path.",
    "请先保存文件再重新连接，或输入文件的绝对路径。",
  ],
  absolutePath: ["Absolute Python file path", "Python 文件绝对路径"],
  connectPath: ["Connect file", "连接文件"],
  invalidPath: [
    "Enter an absolute path to a saved Python file.",
    "请输入已保存 Python 文件的绝对路径。",
  ],
  outsideWorkspace: [
    "Import this file's folder into a local Orca workspace first: ",
    "请先将此文件所在目录导入 Orca 本机工作区：",
  ],
  symlink: [
    "Links outside the workspace are not supported.",
    "不支持指向工作区外的符号链接。",
  ],
  pythonOnly: [
    "Choose a .py, .pyi or .pyw file.",
    "请选择 .py、.pyi 或 .pyw 文件。",
  ],
  notConnected: [
    "The editor is disconnected. Right-click and choose Connect / choose file.",
    "编辑器尚未连接，请右键选择「连接/选择文件」。",
  ],
  noPyright: [
    "pyright-langserver was not found. Install Pyright locally and add it to PATH, or set PYRIGHT_LANGSERVER to its executable. No dependencies are downloaded automatically.",
    "找不到 pyright-langserver。请在本机安装 Pyright 并加入 PATH，或设置 PYRIGHT_LANGSERVER 为其可执行文件路径。插件不会自动下载依赖。",
  ],
  pyrightStart: ["Could not start Pyright: ", "无法启动 Pyright："],
  pyrightExit: ["Pyright exited with code ", "Pyright 已退出，退出码："],
  pyrightStopped: [
    "Pyright stopped. Reconnect the editor.",
    "Pyright 已停止，请重新连接编辑器。",
  ],
  timeout: ["Pyright request timed out: ", "Pyright 请求超时："],
  noFormat: [
    "Pyright does not provide formatting. Use a separate Python formatter in Orca's Source view.",
    "Pyright 不提供格式化。请在 Orca 源码视图使用独立的 Python 格式化工具。",
  ],
  readOnly: ["This document is read-only.", "此文档为只读。"],
  newName: ["New Python identifier", "新的 Python 标识符"],
  preview: ["Preview rename", "预览重命名"],
  invalidName: [
    "Enter a valid Python identifier.",
    "请输入有效的 Python 标识符。",
  ],
  changed: [
    "The document changed. Start rename again.",
    "文档已更改，请重新发起重命名。",
  ],
  fileOperations: [
    "Rename file operations are not supported.",
    "不支持重命名文件操作。",
  ],
  renamePreview: ["Rename preview", "重命名预览"],
  editCount: [
    "{edits} edits in {files} files",
    "共 {files} 个文件、{edits} 处修改",
  ],
  crossRename: [
    "Cross-file rename is preview only. No changes will be applied. Open a file below to inspect it.",
    "跨文件重命名仅供预览，不会应用修改。可打开下方文件查看。",
  ],
  apply: ["Apply to this document", "应用到当前文档"],
  editor: ["Python editor", "Python 编辑器"],
  cursor: ["Ln {line}, Col {column}", "第 {line} 行，第 {column} 列"],
  panelOpen: [
    "Open a .py, .pyi or .pyw file in Python Editor.",
    "在 Python 编辑器中打开 .py、.pyi 或 .pyw 文件。",
  ],
  panelKeys: [
    "Ctrl+Click / F12: definition · Shift+F12: references · F2: rename · Ctrl+Space: completion · Ctrl+Shift+O: outline",
    "Ctrl+单击 / F12：定义 · Shift+F12：引用 · F2：重命名 · Ctrl+Space：补全 · Ctrl+Shift+O：大纲",
  ],
  panelLocal: [
    "Language services run locally. basedpyright enables semantic colors and inlay hints; Pyright supports the core features. Downloads require an explicitly confirmed installation.",
    "语言服务在本机运行。basedpyright 支持语义高亮与类型推断；Pyright 支持基础功能。只有明确确认安装后才会下载依赖。",
  ],
  panelLimits: [
    "Local workspaces only. Rename can write to disk after preview; Ruff is optional for formatting.",
    "仅支持本机工作区。重命名可在预览后写入磁盘；格式化可选安装 Ruff。",
  ],
} as const;
export type MessageKey = keyof typeof messages;
export type UiLanguage = "auto" | "en" | "zh-CN";
export function isUiLanguage(value: unknown): value is UiLanguage {
  return value === "auto" || value === "en" || value === "zh-CN";
}
export function resolveUiLocale(
  language: UiLanguage,
  hostLocale?: string,
): string {
  return language === "auto" ? hostLocale || "en" : language;
}
export function isChinese(locale?: string): boolean {
  return /^zh(?:-|$)/i.test(locale || "");
}
export function t(
  locale: string | undefined,
  key: MessageKey,
  values: Record<string, string | number> = {},
): string {
  return messages[key][isChinese(locale) ? 1 : 0].replace(
    /\{(\w+)\}/g,
    (_, name) => String(values[name] ?? `{${name}}`),
  );
}
