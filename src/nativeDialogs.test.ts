import { test, assert } from "orca/testing";
import { chooseProgramPath, programPickerCommand } from "./nativeDialogs";

test("native program-picker arguments keep titles and paths out of executable script text", () => {
  const malicious = "C:\\Tools\\`echo $(write-host bad)\\tool.exe";
  const launch = programPickerCommand("win32", "Choose a program", malicious, {
    SystemRoot: "C:\\Windows",
  });
  const script = Buffer.from(launch.command.args.at(-1)!, "base64").toString(
    "utf16le",
  );
  assert.ok(script.includes("$env:ORCA_PYTHON_PICK_INITIAL"));
  assert.ok(!script.includes(malicious));
  assert.equal(launch.env.ORCA_PYTHON_PICK_INITIAL, malicious);
  assert.equal(
    programPickerCommand("darwin", "Choose a program", "").command.executable,
    "/usr/bin/osascript",
  );
  assert.deepEqual(
    programPickerCommand("linux", "Choose a program", "/usr/bin/tool").command
      .args,
    [
      "--file-selection",
      "--title=Choose a program",
      "--filename=/usr/bin/tool",
    ],
  );
});

test("native chooser decodes real selections and distinguishes cancellation, errors and malformed output", async () => {
  const signal = new AbortController().signal;
  let timeout = 0;
  const run: Parameters<typeof chooseProgramPath>[3] = async (
    _command,
    options,
  ) => {
    timeout = options?.timeoutMs || 0;
    assert.equal(options?.signal, signal);
    return {
      code: 0,
      stdout: JSON.stringify("C:\\程序\\tool.exe"),
      stderr: "",
    };
  };
  assert.deepEqual(
    await chooseProgramPath("Choose", "", signal, run, "win32"),
    { path: "C:\\程序\\tool.exe" },
  );
  assert.ok(timeout > 0 && timeout < 120000);
  const result =
    (code: number, stdout: string, stderr = "") =>
    async () => ({ code, stdout, stderr });
  assert.deepEqual(
    await chooseProgramPath("Choose", "", signal, result(0, "null"), "win32"),
    { cancelled: true },
  );
  assert.deepEqual(
    await chooseProgramPath(
      "Choose",
      "",
      signal,
      result(1, "", "PowerShell failure"),
      "win32",
    ),
    { unavailable: true },
  );
  assert.deepEqual(
    await chooseProgramPath("Choose", "", signal, result(1, ""), "linux"),
    { cancelled: true },
  );
  assert.deepEqual(
    await chooseProgramPath(
      "Choose",
      "",
      signal,
      result(0, '"relative.exe"'),
      "win32",
    ),
    { unavailable: true },
  );
});
