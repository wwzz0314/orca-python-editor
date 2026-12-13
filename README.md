# Python Editor for Orca

A local Python editor with basedpyright/Pyright navigation, hover, completion, cross-file rename, code actions, semantic highlighting and inlay hints.

![Python Editor in dark mode](docs/screenshots/python-editor-dark.png)

## Requirements and installation

- Desktop Orca 1.4.285 or later, with plugins enabled.
- A local workspace and a local language server. **basedpyright is required for semantic highlighting and inlay hints**; standard Pyright provides the core features. In the Python Editor sidebar, open **Services** and choose **Install basedpyright**. Review the exact command, then choose **Confirm and install**. Nothing is downloaded on startup or detection.
- The service row shows the installed name, version and status. **Update** previews an upgrade command; **Detect again** refreshes tool versions and server capabilities. Manual installation (`uv tool install basedpyright`), `PATH` and `BASEDPYRIGHT_LANGSERVER` / `PYRIGHT_LANGSERVER` remain supported. Executable overrides live in each service's collapsible **Program path** and take priority after Save.

The installer prefers `uv tool install basedpyright` / `uv tool install ruff`. Without uv it uses `python -m pip install --user <tool>` when pip is available; basedpyright can additionally fall back to `npm install --global basedpyright`. Updates use uv's or pip's `--upgrade`, or npm's global install. Every command is shown before a second confirmation, including upgrades. Only the two named packages are accepted; callers cannot supply commands or extra arguments. A failed command is reported rather than silently trying a different installer.

Only one installation runs at a time. Its stdout and stderr are retained up to the last 12,000 characters each, with an expandable output view. **Cancel installation**, or the five-minute deadline, terminates the installer process tree. Successful installs re-detect versions and paths, including uv's configured bin directory and pip's user script directory. Reconnect the Python editor to restart its language server; saved path overrides still win. Network, package-manager, Python/Node prerequisites and user-account permissions can cause installation failures; no elevation is attempted. The installer uses the existing trusted worker and adds no Orca capability.

侧栏「服务」中的「安装 basedpyright」和「安装 ruff」会先显示实际命令，二次确认后才执行；已安装时可预览更新命令。「重新检测」刷新版本、路径与状态。安装优先使用 uv，其次为 Python 的用户级 pip；basedpyright 还可使用全局 npm。安装期间只能运行一个任务，可取消，5 分钟后自动停止；结果与截断日志就地展示。完成后请重新连接 Python 编辑器以重启语言服务，手动程序路径仍优先生效。

The panel's path override has highest priority. Automatic discovery checks `BASEDPYRIGHT_LANGSERVER`, PATH's `basedpyright-langserver`, then `PYRIGHT_LANGSERVER` and PATH's `pyright-langserver`. Windows checks native `.exe` launchers and `.cmd` wrappers; macOS/Linux check the unsuffixed executable. Windows command paths are quoted as a whole. A missing server produces an actionable error on the first language action.

Install this plugin folder through Orca's plugin manager, or load a checkout for development:

```sh
orca plugin dev load . --json
```

Review the access Orca prints and run its returned approval command if required. Open a `.py`, `.pyi` or `.pyw` file and choose **Python Editor**.

### Optional Ruff formatter

Use **Services → Ruff → Install**, review the command, then confirm it. The service row shows Ruff's version and installed status, with Update and Detect again controls; expand Program path to view or customize its executable. Manual `pip install ruff` or `uv tool install ruff` remains supported. Discovery checks `RUFF_BIN`, then `PATH` (`ruff.exe` on Windows, `ruff` elsewhere), followed by known user tool locations. Restart Orca after externally changing its environment.

The side panel's Ruff path overrides discovery immediately. Paths must be empty or identify existing files; number fields require integers within their displayed ranges. Save and Restore defaults persist the `settings` storage key and reconfigure connected editors. All settings live in the plugin panel, with English and Chinese labels. Defaults: both paths empty, semantic highlighting/inlay hints/diagnostics/completion enabled, two roots and three idle minutes. Unsupported semantic/inlay switches stay disabled and explain the basedpyright requirement until an opened Python file confirms server capabilities.

Formatting launches one `ruff format --stdin-filename <absolute-file> -` process with the current buffer on stdin. Ruff discovers the project's configuration using that filename; no temporary source file is written. The process stops after ten seconds and reports stderr on failure. The result replaces the draft in one undoable edit, retaining its line endings and BOM. No Ruff server stays running.

The **Interface language / 界面语言** selector between Problems and Services offers Follow Orca, Simplified Chinese and English. The panel previews the chosen language immediately; Save persists it and updates open Python editors, including their context menus and search labels. The type inference switch is labeled **Type inference / 类型推断**.

## Navigation and editing

| Action | Default shortcut |
| --- | --- |
| Go to definition, including another file | Ctrl+Click / Cmd+Click, F12 |
| Show documentation | Hover over a symbol |
| Find references | Shift+F12 |
| Document outline | Ctrl+Shift+O / Cmd+Shift+O |
| Completion | Ctrl+Space, or type an identifier or dot |
| Preview and apply rename to disk | F2 |
| Parameter hints | Ctrl+Shift+Space, or type `(` / `,` |
| Quick fixes / code actions | Alt+Enter or Ctrl/Cmd+. |
| Format document with Ruff | Ctrl+Alt+F / Cmd+Alt+F |
| Search | Ctrl+F / Cmd+F |
| Save | Orca's normal Save command |

The editor has no persistent top toolbar. Right-click inside the code for definition, references, outline, rename, formatting and code actions; each item shows its current shortcut and explains why it is disabled. If disconnected, choose **Connect / choose file** in this menu. Arrow keys navigate, Enter runs an available item, and Escape returns focus to the editor. Menus stay within the viewport. Click a reference, outline or problem row to navigate.

Orca's command palette also provides seven workspace commands: Format document, Rename, Go to definition, References, Code actions, Outline and Problems. They target the most recently active Python editor and explain when no editor is open. Titles are static English/Chinese strings. The plugin contributes no global keybindings or status bar item.

Customize the six editor actions in the always-visible **Shortcuts / 快捷键** section below Resource limits. Click a keycap to record, or its edit icon to enter a chord such as `Mod+Shift+K`; `Mod` means Ctrl on Windows/Linux and Cmd on macOS, and explicit `Ctrl+` is accepted. Invalid, empty, modifier-only and duplicate plugin bindings show inline errors and prevent saving. Invalid or legacy stored bindings recover their defaults with a visible explanation. Save broadcasts the settings to every open Python editor and immediately rebuilds its CodeMirror keymap, preserving its document and selection.

With a Python editor open, clicking a keycap opens a small recording overlay there: press the desired chord, or Escape to cancel. The captured key is consumed before editor actions or text input, validated, saved and reflected in the settings and right-click menu. If keyboard focus stays in the sidebar, click the editor overlay first. Recording requires an open editor; the edit icon and text entry always work. **Restore default** below the list restores all six default bindings to the draft; Save applies them. Orca and the operating system can intercept global shortcuts such as Mod+W or Mod+Shift+P; potential conflicts warn without blocking a valid binding. The command palette intentionally displays no shortcut hint, since these bindings belong to the editor.

Cross-file definitions open the target in its local workspace, place the caret at the symbol and scroll it into view. Targets must belong to an imported local Orca workspace. If the host cannot identify the current file, choose from matching candidates or enter an absolute Python file path. Save a new file before connecting it.

The editor follows Orca's theme, editor font, font size, line height, ligatures and word wrap. Changes apply live without resetting the document, selection or undo history. UI text defaults to English and follows Orca's Chinese locale.

Rename previews list every affected file and line count. Apply writes all listed files to disk after checking paths, permissions, current disk contents and open Python Editor drafts. Save unsaved drafts first. The worker asks every affected Python Editor frame for its latest text and briefly disables editing during commit; a missing response refuses the operation. Files are staged beside the originals, then atomically replaced individually. A later failure rolls back earlier replacements; if external changes prevent rollback, the error lists retained backups. Preview expires after one minute. Transactions are bounded to 100 files and 8 MB of original text. Disk rename has no editor undo; use version control to revert.

Code actions use the cursor or selection and cached diagnostics. Their popover lists the server's titles and kinds; choosing an action previews its files, then Apply uses the same WorkspaceEdit normalization, draft checks, atomic writes and rollback as rename. Save affected drafts first. Only commands advertised by the current server can execute; unsupported commands report an error. Cold analysis can initially return no actions; request again after diagnostics arrive. basedpyright can suggest imports for workspace classes, while standard Pyright offers fewer actions.

Syntax colors follow VS Code's default Light+ / Dark+ token colors, chosen to read like the editor most Python users already know; semantic tokens use the server's own legend, and type and argument widgets use Orca's muted foreground. Changes debounce for 250 ms, with stale results discarded and superseded LSP requests cancelled. Inlay hints show inferred variable/return types and `param=` labels. Neither feature modifies the source. Turning a feature off clears its decorations immediately; large documents skip both requests.

Problems summarizes Pyright diagnostics from analyzed files across active roots, ordered by severity and showing relative paths. It is available through the command palette and the Python Editor side panel. Selecting a row opens the target and reveals its location. Inline diagnostics remain. Summary and inline events are coalesced, bounded below the host's payload limit and sent at most every 750 ms. Pyright analyzes open files, so Problems is not a full workspace scan.

The sidebar is one continuous page of Orca components: title and refresh, Problems, Interface language, Services, Editor behavior, Resource limits, Shortcuts, then Save and Restore defaults. Problems severity counts filter independently of section expansion, groups diagnostics by file, shows each source once in its file header, and keeps pages of 150. Only the first file starts expanded. Each service shows its installation state and detected version with install/update and re-detection controls. Expand **Program path / 程序路径** to re-detect and populate its input; Choose file opens a temporary native file dialog. Suggested automatic paths are displayed without becoming saved overrides. Feature explanations and unsupported-capability reasons appear in info-button tooltips. Resource limits and shortcuts stay visible; a top Callout identifies unsaved edits. All labels support English and Chinese; the panel has no tabs or editor action toolbar.

The editor footer shows line/column on the left and the detected Python interpreter version with UTF-8 on the right. Detection checks the workspace's `.venv` before PATH; an unknown version stays labeled Python without a fabricated version number. CodeMirror's fold gutter supports closing and reopening blocks, and navigation unfolds its destination. LSP hover and type inference remain enabled under their existing settings.

## Memory on 8 GB machines

Low-memory behavior is enabled by default:

- Binding alone does not start a server. Enabled semantic/inlay/diagnostic features request analysis when a Python editor opens; otherwise the first language action starts it. Opening the settings panel alone starts no server.
- One server is shared per workspace root. The default limit is **two roots**, configurable from **one to three**; using an additional root stops the least recently used server before creating its replacement.
- Servers stop after **three minutes** without language actions, configurable from **one to sixty minutes**. The next action restarts them and replays eligible open drafts.
- Files over **1 MB of UTF-8 text or 5,000 lines** use definition-only mode. Diagnostics, completion and other language features are paused, and Python syntax parsing is disabled in the frame.
- Result lists render in pages of 150 rows; only up to 1,000 inline diagnostics and 500 completion items are drawn.

Language server memory depends on imports, project size, stubs and the Python environment. The root limit controls process count rather than imposing a fixed RSS budget. A cold language action takes longer after idle shutdown or eviction. New semantic/inlay/action requests have a global six-request limit, cancellation and bounded IPC/results.

A small-project Windows probe measured about 125 MiB for one Pyright process tree and 251 MiB total after switching through three roots with two servers retained. Live editor JS heap samples were about 4 MiB. These are measurements of a small workload, not upper bounds for larger projects.

## Permissions and local access

The plugin declares `workspace:read`, `workspace:write` and `storage:own`. Storage keeps its panel settings. The workspace capabilities read workspace information and open navigation targets. Adding storage requires Orca's renewed approval; no other capability or Orca Settings contribution is added.

This is a **trusted worker** plugin: its Node worker runs with your local user account's access. It reads Python source to identify a document when the host does not provide its path, launches locally installed Pyright/Ruff, and writes rename transactions directly through Node filesystem APIs. Host capabilities do not sandbox Node filesystem access; the rename implementation itself enforces the selected workspace boundary. Normal typing, completion and formatting use Orca's document session.

## Screenshots

| Sidebar, 380 px | Sidebar, 580 px |
| --- | --- |
| ![Sidebar at 380 px](docs/screenshots/sidebar-380.png) | ![Sidebar at 580 px](docs/screenshots/sidebar-580.png) |

![Problems with diagnostics from the language server](docs/screenshots/sidebar-problems.png)

![Right-click actions with their current shortcuts](docs/screenshots/context-menu.png)

![Recording a shortcut in the editor](docs/screenshots/shortcut-recording.png)

## Limitations

- Local workspaces only; remote SSH/WSL language servers are not supported.
- Ruff is optional and must be installed locally, either manually or through a reviewed and confirmed sidebar installation. Startup and detection never download packages.
- Orca exposes no global list of editor drafts. Unsaved **Python Editor** tabs are checked live; drafts in other editor types cannot be inspected. Save or close those tabs before Apply; this limitation is also shown in the preview.
- Rename rejects symbolic links, hard links, read-only files, overlapping edits, outside-workspace paths and stale disk content. Multi-file replacement is rollback based, not a filesystem-wide atomic transaction. Crash recovery uses any retained `.python-rename-*.bak` files.
- Snippets support numbered tab stops, placeholders and the first choice; advanced TextMate variable substitutions and transforms are not implemented.
- Content matching scans at most 18,000 directory entries per root and skips environments, Git, dependencies and generated directories. Use an absolute path if discovery cannot find the file.
- Shell-sensitive percent or exclamation marks in a Windows `.cmd` launcher path require another installation path or a native executable launcher.

## Development

Runtime editor dependencies are bundled in `editor/bundle.js`. Build dependencies are needed only for development:

```sh
npm ci
orca plugin types . --json
npm run build
npm run typecheck
orca plugin validate . --json
orca plugin check . --json
orca plugin test . --json
```

MIT license. Bundled CodeMirror and related library licenses are in [THIRD_PARTY_LICENSES.txt](THIRD_PARTY_LICENSES.txt).
