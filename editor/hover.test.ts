import { assert, test } from "orca/testing";
import {
  hoverBlocks,
  hoverContentBlocks,
  hoverInline,
  identifierRange,
  jumpableCacheKey,
} from "./hover-model";

test("Pyright MarkupContent retains fences, the docstring paragraph and separator", () => {
  const response = {
    contents: {
      kind: "markdown",
      value:
        "```python\nclass Character(\n    name: str\n)\n```\n---\nA minimal game character.",
    },
  };
  assert.deepEqual(hoverContentBlocks(response.contents), [
    {
      kind: "code",
      language: "python",
      text: "class Character(\n    name: str\n)",
    },
    { kind: "rule" },
    { kind: "text", text: "A minimal game character." },
  ]);
});

test("plaintext hover never interprets Markdown or HTML and unknown kinds stay literal", () => {
  const value =
    "```python\nclass Character:\n```\n**literal** <img src=x onerror=alert(1)>";
  assert.deepEqual(hoverContentBlocks({ kind: "plaintext", value }), [
    { kind: "plaintext", text: value },
  ]);
  assert.deepEqual(hoverContentBlocks({ kind: "future", value }), [
    { kind: "plaintext", text: value },
  ]);
  assert.deepEqual(hoverContentBlocks(null), []);
  assert.deepEqual(hoverContentBlocks({ kind: "markdown", value: 42 }), []);
  assert.deepEqual(hoverContentBlocks({ kind: "markdown", value: "" }), []);
});

test("legacy MarkedString arrays retain language boundaries and literal code", () => {
  assert.deepEqual(
    hoverContentBlocks([
      "A **character**",
      { language: "Py", value: "class Character: ..." },
      { language: "sql", value: "SELECT '<img>'" },
    ]),
    [
      { kind: "text", text: "A **character**" },
      { kind: "code", language: "py", text: "class Character: ..." },
      { kind: "code", language: "sql", text: "SELECT '<img>'" },
    ],
  );
});

test("hover Markdown groups paragraphs and unordered lists and keeps unsupported markup", () => {
  assert.deepEqual(
    hoverBlocks(
      "First paragraph.\nStill here.\n\n- **Name**\n* `value`\n+ _description_\n\n[link](javascript:alert) <script>bad()</script>",
    ),
    [
      { kind: "text", text: "First paragraph.\nStill here." },
      { kind: "list", items: ["**Name**", "`value`", "_description_"] },
      { kind: "text", text: "[link](javascript:alert) <script>bad()</script>" },
    ],
  );
});

test("inline Markdown supports emphasis and opaque code without interpreting HTML", () => {
  assert.deepEqual(
    hoverInline("**bold** *italic* __strong__ _em_ `**literal**` snake_case"),
    [
      { kind: "strong", children: [{ kind: "text", text: "bold" }] },
      { kind: "text", text: " " },
      { kind: "em", children: [{ kind: "text", text: "italic" }] },
      { kind: "text", text: " " },
      { kind: "strong", children: [{ kind: "text", text: "strong" }] },
      { kind: "text", text: " " },
      { kind: "em", children: [{ kind: "text", text: "em" }] },
      { kind: "text", text: " " },
      { kind: "code", text: "**literal**" },
      { kind: "text", text: " snake_case" },
    ],
  );
  assert.deepEqual(
    hoverInline("<img src=x> [link](javascript:alert) **unclosed"),
    [{ kind: "text", text: "<img src=x> [link](javascript:alert) **unclosed" }],
  );
});

test("hover fences retain Python aliases, indentation and unknown languages", () => {
  assert.deepEqual(
    hoverBlocks(
      "Description\n```Py\ndef f():\n    return 1\n```\n~~~sql\nSELECT 1\n~~~",
    ),
    [
      { kind: "text", text: "Description" },
      { kind: "code", language: "py", text: "def f():\n    return 1" },
      { kind: "code", language: "sql", text: "SELECT 1" },
    ],
  );
});

test("hover unclosed fences retain literal HTML and shorter embedded fences", () => {
  assert.deepEqual(
    hoverBlocks("````python\n<img src=x onerror=alert(1)>\n```\n"),
    [
      {
        kind: "code",
        language: "python",
        text: "<img src=x onerror=alert(1)>\n```\n",
      },
    ],
  );
});

test("jumpable ranges accept Unicode identifiers and reject punctuation, whitespace and numbers", () => {
  assert.deepEqual(identifierRange("角色_1", 4, 5), { from: 4, to: 8 });
  assert.deepEqual(identifierRange("_name", 0, 0), { from: 0, to: 5 });
  for (const text of [".", " ", "+", "123", "1name", ""]) {
    assert.equal(identifierRange(text, 0, 0), null);
  }
  assert.equal(identifierRange("name", 4, 3), null);
  assert.equal(identifierRange("name", 4, 8), null);
});

test("jumpable cache keys separate versions and positions", () => {
  assert.equal(jumpableCacheKey(1, 3), jumpableCacheKey(1, 3));
  assert.ok(jumpableCacheKey(1, 23) !== jumpableCacheKey(12, 3));
  assert.ok(jumpableCacheKey(1, 3) !== jumpableCacheKey(2, 3));
});
