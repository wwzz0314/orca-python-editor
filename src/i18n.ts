const messages = {
  connecting: ["Connecting to Pyright…", "正在连接 Pyright…"],
  connected: ["Pyright ready", "Pyright 已就绪"],
  readyOnDemand: ["Ready · Pyright on demand", "已就绪 · 按需启动 Pyright"],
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
  noProblems: ["No problems in this file", "此文件没有问题"],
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
    "Pyright runs on your machine. Install pyright-langserver locally before connecting. No runtime downloads.",
    "Pyright 在本机运行。连接前请在本机安装 pyright-langserver，插件不会在运行时下载依赖。",
  ],
  panelLimits: [
    "Local workspaces only. Cross-file rename is preview only. Formatting needs a separate formatter.",
    "仅支持本机工作区。跨文件重命名仅供预览；格式化需使用独立工具。",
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
