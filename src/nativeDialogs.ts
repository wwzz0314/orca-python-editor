import path from "node:path";
import { runTool } from "./tools";

// The public Orca API has no open-file picker. This short-lived native dialog is
// launched only from the panel's Choose file button, never on load or detection.
export function programPickerCommand(
  platform: string,
  title: string,
  initialPath: string,
  env: NodeJS.ProcessEnv = process.env,
) {
  if (platform === "win32") {
    const script = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Windows.Forms
$picker = New-Object System.Windows.Forms.OpenFileDialog
$picker.Title = $env:ORCA_PYTHON_PICK_TITLE
$picker.CheckFileExists = $true
$picker.Multiselect = $false
if ([System.IO.File]::Exists($env:ORCA_PYTHON_PICK_INITIAL)) { $picker.FileName = $env:ORCA_PYTHON_PICK_INITIAL }
try {
  $value = $null
  if ($picker.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { $value = $picker.FileName }
  [Console]::Out.Write((ConvertTo-Json -InputObject $value -Compress))
} finally { $picker.Dispose() }
`;
    return {
      command: {
        executable: path.win32.join(
          env.SystemRoot || "C:\\Windows",
          "System32",
          "WindowsPowerShell",
          "v1.0",
          "powershell.exe",
        ),
        args: [
          "-NoProfile",
          "-STA",
          "-NonInteractive",
          "-EncodedCommand",
          Buffer.from(script, "utf16le").toString("base64"),
        ],
      },
      env: {
        ...env,
        ORCA_PYTHON_PICK_TITLE: title,
        ORCA_PYTHON_PICK_INITIAL: initialPath,
      },
    };
  }
  if (platform === "darwin")
    return {
      command: {
        executable: "/usr/bin/osascript",
        args: [
          "-e",
          "on run argv\nreturn POSIX path of (choose file with prompt (item 1 of argv))\nend run",
          title,
        ],
      },
      env,
    };
  return {
    command: {
      executable: "zenity",
      args: [
        "--file-selection",
        "--title=" + title,
        ...(initialPath ? ["--filename=" + initialPath] : []),
      ],
    },
    env,
  };
}

export async function chooseProgramPath(
  title: string,
  initialPath: string,
  signal?: AbortSignal,
  run = runTool,
  platform = process.platform,
) {
  const launch = programPickerCommand(platform, title, initialPath);
  const result = await run(launch.command, {
    env: launch.env,
    signal,
    timeoutMs: 110_000,
  });
  if (result.stopped) return { cancelled: true };
  if (result.code !== 0) {
    if (
      (platform === "linux" && result.code === 1) ||
      /cancel(?:led|ed)|-128/i.test(result.stderr)
    )
      return { cancelled: true };
    return { unavailable: true };
  }
  try {
    const selected: unknown =
      platform === "win32"
        ? JSON.parse(result.stdout.trim())
        : result.stdout.trim();
    if (!selected) return { cancelled: true };
    if (
      typeof selected !== "string" ||
      selected.length > 4096 ||
      !path[platform === "win32" ? "win32" : "posix"].isAbsolute(selected)
    )
      return { unavailable: true };
    return { path: selected };
  } catch {
    return { unavailable: true };
  }
}
