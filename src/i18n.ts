const messages = {
  settings: ["Settings", "设置"],
  languageService: ["Language services", "语言服务"],
  pyrightPath: ["Language server path override", "语言服务器路径覆盖"],
  languageServer: ["Language server", "语言服务器"],
  notDetected: ["Not detected", "未检测到"],
  ruffPath: ["Ruff path", "Ruff 路径"],
  autoDetect: ["Leave blank to auto-detect", "留空自动探测"],
  featureSwitches: ["Features", "功能开关"],
  semanticHighlighting: ["Semantic highlighting", "语义高亮"],
  inlayHints: ["Inlay hints", "Inlay hints"],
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
    "语义高亮与 Inlay hints 需要 basedpyright。打开 Python 文件后检查服务端能力；不支持的功能保持禁用。",
  ],
  noSemantic: [
    "This language server does not provide semantic tokens.",
    "此语言服务未提供语义高亮。",
  ],
  noInlay: [
    "This language server does not provide inlay hints.",
    "此语言服务未提供 Inlay hints。",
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
    "The editor is disconnected. Use Reconnect to try again.",
    "编辑器尚未连接，请点击重新连接。",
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
    "Language services run locally. basedpyright enables semantic colors and inlay hints; Pyright supports the core features. No runtime downloads.",
    "语言服务在本机运行。basedpyright 支持语义高亮与 Inlay hints；Pyright 支持基础功能。插件不会在运行时下载依赖。",
  ],
  panelLimits: [
    "Local workspaces only. Rename can write to disk after preview; Ruff is optional for formatting.",
    "仅支持本机工作区。重命名可在预览后写入磁盘；格式化可选安装 Ruff。",
  ],
} as const;
export type MessageKey = keyof typeof messages;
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
