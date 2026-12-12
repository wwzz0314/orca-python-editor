# Python Editor for Orca

A local Python editor with Pyright navigation, hover documentation, references, outline, completion with automatic imports and snippets, parameter hints, Problems and cross-file rename.

![Python Editor in dark mode](docs/screenshots/python-editor-dark.png)

## Requirements and installation

- Desktop Orca 1.4.285 or later, with plugins enabled.
- A local workspace and a local Pyright installation. Install `pyright-langserver` yourself; the plugin never downloads a language server or other runtime dependencies.
- Put the language server on `PATH`, or set `PYRIGHT_LANGSERVER` to its full executable path before starting Orca.

Discovery checks `PYRIGHT_LANGSERVER` first, then each `PATH` directory. On Windows it checks `pyright-langserver.cmd` and `pyright-langserver.exe`; on macOS and Linux it checks `pyright-langserver`. Windows command paths are quoted as a whole, including spaces. A missing server produces an actionable error on the first language action.

Install this plugin folder through Orca's plugin manager, or load a checkout for development:

```sh
orca plugin dev load . --json
```

Review the access Orca prints and run its returned approval command if required. Open a `.py`, `.pyi` or `.pyw` file and choose **Python Editor**.

### Optional Ruff formatter

Install Ruff yourself with `pip install ruff` or `uv tool install ruff`. Discovery checks `RUFF_BIN`, then `PATH` (`ruff.exe` on Windows, `ruff` elsewhere). Restart Orca after changing its environment. Missing Ruff produces the installation instructions when you choose Format document.

Formatting launches one `ruff format --stdin-filename <absolute-file> -` process with the current buffer on stdin. Ruff discovers the project's configuration using that filename; no temporary source file is written. The process stops after ten seconds and reports stderr on failure. The result replaces the draft in one undoable edit, retaining its line endings and BOM. No Ruff server stays running.

## Navigation and editing

| Action | Shortcut |
| --- | --- |
| Go to definition, including another file | Ctrl+Click / Cmd+Click, F12 |
| Show documentation | Hover over a symbol |
| Find references | Shift+F12 |
| Document outline | Ctrl+Shift+O / Cmd+Shift+O |
| Completion | Ctrl+Space, or type an identifier or dot |
| Preview and apply rename to disk | F2 |
| Parameter hints | Ctrl+Shift+Space, or type `(` / `,` |
| Format document with Ruff | Ctrl+Alt+F |
| Search | Ctrl+F / Cmd+F |
| Save | Orca's normal Save command |

The toolbar provides icon buttons with tooltips. Less frequent actions, including reconnect and format, live in the More menu. Narrow editors move toolbar actions into that menu. Click a reference, outline or problem row to navigate.

Cross-file definitions open the target in its local workspace, place the caret at the symbol and scroll it into view. Targets must belong to an imported local Orca workspace. If the host cannot identify the current file, choose from matching candidates or enter an absolute Python file path. Save a new file before connecting it.

The editor follows Orca's theme, editor font, font size, line height, ligatures and word wrap. Changes apply live without resetting the document, selection or undo history. UI text defaults to English and follows Orca's Chinese locale.

Rename previews list every affected file and line count. Apply writes all listed files to disk after checking paths, permissions, current disk contents and open Python Editor drafts. Save unsaved drafts first. The worker asks every affected Python Editor frame for its latest text and briefly disables editing during commit; a missing response refuses the operation. Files are staged beside the originals, then atomically replaced individually. A later failure rolls back earlier replacements; if external changes prevent rollback, the error lists retained backups. Preview expires after one minute. Transactions are bounded to 100 files and 8 MB of original text. Disk rename has no editor undo; use version control to revert.

Problems summarizes Pyright diagnostics from analyzed files across active roots, ordered by severity and showing relative paths. It is available in the toolbar and the Python Editor side panel. Selecting a row opens the target and reveals its location. Inline diagnostics remain. Summary and inline events are coalesced, bounded below the host's payload limit and sent at most every 750 ms. Pyright analyzes open files, so Problems is not a full workspace scan.

## Memory on 8 GB machines

Low-memory behavior is enabled by default:

- Opening an editor binds the document without starting a language server. Pyright starts on the first definition, hover, outline, references, completion or Problems action.
- One server is shared by all editors in the same workspace root. At most **two roots** have servers at once; using a third stops the least recently used server.
- Servers stop after **three minutes** without language actions. The next action restarts them and replays open drafts, including background documents.
- Files over **1 MB of UTF-8 text or 5,000 lines** use definition-only mode. Diagnostics, completion and other language features are paused, and Python syntax parsing is disabled in the frame.
- Result lists render in pages of 150 rows; only up to 1,000 inline diagnostics and 500 completion items are drawn.

Pyright memory depends on imports, project size, stubs and the Python environment. The two-server limit controls process count, rather than imposing a fixed RSS budget. Opening files alone does not start indexing. A cold language action takes longer after idle shutdown or eviction.

A small-project Windows probe measured about 125 MiB for one Pyright process tree and 251 MiB total after switching through three roots with two servers retained. Live editor JS heap samples were about 4 MiB. These are measurements of a small workload, not upper bounds for larger projects.

## Permissions and local access

The plugin declares `workspace:read` and `workspace:write`. It uses them to read workspace information and open target workspaces/files for navigation. It does not use them to rename workspaces, run terminals or download dependencies.

This is a **trusted worker** plugin: its Node worker runs with your local user account's access. It reads Python source to identify a document when the host does not provide its path, launches locally installed Pyright/Ruff, and writes rename transactions directly through Node filesystem APIs. Host capabilities do not sandbox Node filesystem access; the rename implementation itself enforces the selected workspace boundary. Normal typing, completion and formatting use Orca's document session.

## Limitations

- Local workspaces only; remote SSH/WSL language servers are not supported.
- Ruff is optional and must be installed locally. It is never downloaded by this plugin.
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
