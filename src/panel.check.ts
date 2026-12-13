import { defineCheck, type CheckScenario } from "orca/testing";
import { defaults } from "./settings";
import type { Problem } from "./problems";

const items: Problem[] = [
  {
    uri: "file:///workspace/src/models.py",
    path: "/workspace/src/models.py",
    relativePath: "src/models.py",
    range: {
      start: { line: 8, character: 6 },
      end: { line: 8, character: 12 },
    },
    message:
      'Argument of type "str" cannot be assigned to parameter "age" of type "int"',
    severity: 1,
    source: "basedpyright",
  },
  {
    uri: "file:///workspace/main.py",
    path: "/workspace/main.py",
    relativePath: "main.py",
    range: { start: { line: 2, character: 0 }, end: { line: 2, character: 6 } },
    message: '"load_user" is not defined',
    severity: 1,
    source: "basedpyright",
  },
  {
    uri: "file:///workspace/src/models.py",
    path: "/workspace/src/models.py",
    relativePath: "src/models.py",
    range: {
      start: { line: 15, character: 4 },
      end: { line: 15, character: 8 },
    },
    message: 'Variable "name" is not accessed',
    severity: 2,
    source: "basedpyright",
  },
  {
    uri: "file:///workspace/main.py",
    path: "/workspace/main.py",
    relativePath: "main.py",
    range: { start: { line: 7, character: 0 }, end: { line: 7, character: 5 } },
    message: "Type of result is partially unknown",
    severity: 3,
    source: "basedpyright",
  },
];

function problems(uiLanguage: "en" | "zh-CN"): CheckScenario {
  return {
    requests: {
      "python.request": (input) =>
        input.action === "problems"
          ? { summary: { items, total: items.length, truncated: false } }
          : { settings: { ...defaults, uiLanguage } },
    },
  };
}

export default defineCheck({
  default: {},
  "problems-english": problems("en"),
  "problems-chinese": problems("zh-CN"),
});
