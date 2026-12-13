import { assert, test, mount, mockHost, type TestPanel } from "orca/testing";
import * as panel from "./panel";
import { defaults } from "./settings";
import type { Problem, ProblemSummary } from "./problems";

const fileGroups = (view: TestPanel) =>
  view
    .findAll({ type: "IconButton" })
    .filter((node) => node.key?.startsWith("problem-file-"));

function problem(file: string, line: number, severity = 1): Problem {
  return {
    uri: `file:///workspace/${file}`,
    path: `/workspace/${file}`,
    relativePath: file,
    range: { start: { line, character: 3 }, end: { line, character: 8 } },
    message: `Diagnostic ${file}:${line}\nAdditional explanation`,
    severity,
    source: "basedpyright",
  };
}

function hostFor(items: Problem[], language: "en" | "zh-CN" = "en") {
  const calls: any[] = [];
  const host = mockHost({
    requests: {
      "python.request": (input) => {
        calls.push(input);
        if (input.action === "problems")
          return { summary: { items, total: items.length, truncated: false } };
        return { settings: { ...defaults, uiLanguage: language } };
      },
    },
  });
  return { host, calls };
}

test("problems group nonadjacent diagnostics by file with distinct severity rows and exact navigation", async () => {
  const items = [
    problem("src/models.py", 8),
    problem("main.py", 2),
    problem("src/models.py", 15, 2),
    problem("main.py", 7, 3),
  ];
  const { host, calls } = hostFor(items);
  const view = await mount(panel, { host });
  try {
    assert.equal(fileGroups(view).length, 2);
    assert.equal(
      view.findAll({ testId: "problem-file-file:///workspace/src/models.py" })
        .length,
      1,
    );
    assert.equal(
      view.findAll({ type: "Text", text: "2 problems · basedpyright" }).length,
      2,
    );
    assert.deepEqual(
      fileGroups(view).map((node) => node.props?.icon),
      ["collapse", "expand"],
    );
    assert.ok(view.find({ text: items[2].message }));
    assert.equal(view.find({ text: items[1].message }), null);
    await view.press({
      type: "ListItem",
      text: /Diagnostic src\/models.py:15/,
    });
    assert.deepEqual(calls.at(-1), {
      action: "open",
      uri: items[2].uri,
      position: items[2].range.start,
      locale: "en",
    });
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
  } finally {
    await view.unmount();
  }
});

test("problems location and file counts follow interface language and cleared diagnostics remove the cards", async () => {
  const { host, calls } = hostFor([problem("models.py", 8)], "zh-CN");
  const view = await mount(panel, { host });
  try {
    assert.equal(
      !!view.find({ type: "Text", text: "1 条 · basedpyright" }),
      true,
    );
    await view.press({ type: "ListItem", text: /Diagnostic models.py:8/ });
    assert.equal(calls.at(-1).locale, "zh-CN");
    await view.post("python.problems", {
      items: [],
      total: 0,
      truncated: false,
    });
    assert.equal(fileGroups(view).length, 0);
    assert.ok(view.find({ type: "EmptyState" }));
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
  } finally {
    await view.unmount();
  }
});

test("large problem summaries stay within render limits on every page and recover after a smaller update", async () => {
  const items = Array.from({ length: 500 }, (_, index) =>
    problem(`file-${index}.py`, index),
  );
  const { host } = hostFor(items);
  const view = await mount(panel, { host });
  try {
    assert.equal(fileGroups(view).length, 150);
    assert.ok(view.find({ text: "Showing 1–150 of 500 problems" }));
    assert.equal(
      view.find({ text: "Previous page", type: "Button" })?.disabled,
      true,
    );
    for (let page = 1; page < 4; page++) {
      await view.press({ type: "Button", text: "Next page" });
      assert.deepEqual(view.errors, []);
      assert.deepEqual(view.warnings, []);
    }
    assert.equal(fileGroups(view).length, 50);
    assert.ok(view.find({ text: "Showing 451–500 of 500 problems" }));
    assert.equal(
      view.find({ text: "Next page", type: "Button" })?.disabled,
      true,
    );
    await view.press({ type: "Button", text: "Previous page" });
    assert.ok(view.find({ text: "Showing 301–450 of 500 problems" }));
    const update: ProblemSummary = {
      items: items.slice(0, 1),
      total: 1,
      truncated: false,
    };
    await view.post("python.problems", update);
    assert.ok(
      view.find({ testId: "problem-file-file:///workspace/file-0.py" }),
    );
    assert.equal(fileGroups(view).length, 1);
    assert.equal(view.find({ text: "Previous page", type: "Button" }), null);
    assert.deepEqual(view.errors, []);
    assert.deepEqual(view.warnings, []);
  } finally {
    await view.unmount();
  }
});
