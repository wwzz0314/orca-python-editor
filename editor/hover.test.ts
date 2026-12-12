import { assert, test } from "orca/testing";
import { hoverBlocks, identifierRange, jumpableCacheKey } from "./hover-model";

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
