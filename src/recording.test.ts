import { test, assert } from "orca/testing";
import * as worker from "./worker";
import { t } from "./i18n";
import { execFileSync } from "node:child_process";

test("the editor recorder focuses its receiver, captures a chord without running editor keys, cancels and disposes", () => {
  const output = execFileSync(
    process.execPath,
    ["scripts/recording-test.mjs"],
    { encoding: "utf8" },
  );
  assert.ok(
    output.includes(
      "PASS: focused recorder, chord isolation, Escape and disposal",
    ),
  );
});

function harness(
  open?: (request: ReturnType<typeof harness>["request"]) => Promise<void>,
) {
  let dispatch: any;
  const posts: any[] = [],
    calls: any[] = [];
  let markActivated!: () => void;
  const activated = new Promise<void>((resolve) => {
    markActivated = resolve;
  });
  const signal = new AbortController();
  const request = (
    id: string,
    surface: string,
    input: any,
    abort = signal.signal,
  ) =>
    dispatch(
      { locale: "en", ...input },
      {
        panel: { id, surface, contributionId: "python" },
        signal: abort,
      },
    );
  worker.default({
    commands: { register() {} },
    storage: { get: async () => null, set: async () => {}, onDidChange() {} },
    panels: {
      handle: (_: string, fn: any) => {
        dispatch = fn;
      },
      post: (event: string, payload: any, options: any) =>
        posts.push({ event, payload, ...options }),
    },
    events: { on() {} },
    host: {
      call: async (method: string, params: any) => {
        calls.push({ method, params });
        if (method === "workspace.list")
          return {
            workspaces: [
              { id: "workspace", path: process.cwd(), hostId: "local" },
            ],
          };
        if (method === "editor.open") {
          await open?.(request);
          markActivated();
        }
        return {};
      },
    },
    log() {},
  } as any);
  const bind = (id: string) =>
    request(id, "editor", {
      action: "bind",
      path: process.cwd() + "/docs/fixtures/editor-actions.py",
      text: "",
      readOnly: false,
    });
  return { request, posts, calls, signal, bind, activated };
}

test("recording selects the workspace and follows a replacement editor guest, then waits for its acknowledgement", async () => {
  const h = harness(async (request) => {
    await request("old", "editor", { action: "close" });
    await request("replacement", "editor", {
      action: "bind",
      path: process.cwd() + "/docs/fixtures/editor-actions.py",
      text: "",
      readOnly: false,
    });
  });
  try {
    await h.bind("old");
    const result = h.request("sidebar", "panel", {
      action: "recordShortcut",
      target: "definition",
    });
    await h.activated;
    assert.deepEqual(
      h.calls
        .filter((call) => call.method.endsWith(".open"))
        .map((call) => call.method),
      ["workspace.open", "editor.open"],
    );
    const commands = h.posts.filter(
      (post) =>
        post.event === "python.command" && post.payload.action === "recordKey",
    );
    assert.ok(commands.length > 0);
    assert.ok(commands.every((post) => post.panel === "replacement"));
    assert.equal(
      h.posts.some((post) => post.payload.state === "started"),
      false,
    );
    const token = commands.at(-1).payload.token;
    assert.equal(
      (
        await h.request("old", "editor", {
          action: "shortcutRecorderReady",
          token,
        })
      ).ok,
      false,
    );
    assert.equal(
      (
        await h.request("sidebar", "panel", {
          action: "shortcutRecorderReady",
          token,
        })
      ).ok,
      false,
    );
    assert.equal(
      (
        await h.request("replacement", "editor", {
          action: "shortcutRecorderReady",
          token,
        })
      ).ok,
      true,
    );
    assert.equal((await result).recording, true);
    await h.request("replacement", "editor", {
      action: "cancelShortcutRecording",
      token,
    });
  } finally {
    worker.deactivate();
  }
});

test("an aborted recording startup clears the guest and reports failure instead of claiming it started", async () => {
  const h = harness();
  try {
    await h.request("editor", "editor", { action: "editorFocus" });
    const result = h.request("sidebar", "panel", {
      action: "recordShortcut",
      target: "definition",
    });
    await new Promise(setImmediate);
    h.signal.abort();
    assert.deepEqual(await result, {
      recording: false,
      message: t("en", "recordUnavailable"),
    });
    assert.ok(h.posts.some((post) => post.payload.action === "cancelRecord"));
    assert.equal(
      h.posts.some((post) => post.payload.state === "started"),
      false,
    );
  } finally {
    worker.deactivate();
  }
});

test("a failed editor activation produces an actionable recording message without a request exception", async () => {
  const h = harness(async () => {
    throw new Error("closed workspace");
  });
  try {
    await h.bind("editor");
    assert.deepEqual(
      await h.request("sidebar", "panel", {
        action: "recordShortcut",
        target: "definition",
        locale: "zh-CN",
      }),
      {
        recording: false,
        message: t("zh-CN", "recordUnavailable"),
      },
    );
    assert.equal(
      h.posts.some((post) => post.payload.action === "recordKey"),
      false,
    );
  } finally {
    worker.deactivate();
  }
});

test("a stale guest times out with a retry hint and does not leave a recording listener pending", async () => {
  const h = harness();
  try {
    await h.request("editor", "editor", { action: "editorFocus" });
    const result = await h.request("sidebar", "panel", {
      action: "recordShortcut",
      target: "definition",
    });
    assert.deepEqual(result, {
      recording: false,
      message: t("en", "recordUnavailable"),
    });
    const command = h.posts.find((post) => post.payload.action === "recordKey");
    assert.ok(h.posts.some((post) => post.payload.action === "cancelRecord"));
    assert.equal(
      (
        await h.request("editor", "editor", {
          action: "shortcutRecorderReady",
          token: command.payload.token,
        })
      ).ok,
      false,
    );
  } finally {
    worker.deactivate();
  }
});
