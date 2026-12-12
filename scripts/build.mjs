import { build } from "esbuild";
import { mkdir, writeFile, readFile } from "node:fs/promises";
await mkdir("editor", { recursive: true });
await build({
  entryPoints: ["editor/main.ts"],
  outfile: "editor/bundle.js",
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
  legalComments: "eof",
});
const pkgs = [
  "codemirror",
  "@codemirror/state",
  "@codemirror/view",
  "@codemirror/commands",
  "@codemirror/language",
  "@codemirror/lang-python",
  "@codemirror/autocomplete",
  "@codemirror/lint",
  "@codemirror/search",
  "@codemirror/lang-javascript",
  "@lezer/common",
  "@lezer/lr",
  "@lezer/highlight",
  "@lezer/python",
  "style-mod",
  "w3c-keyname",
  "crelt",
  "@marijn/find-cluster-break",
];
let notices = "Bundled third party license notices\n\n";
for (const name of pkgs) {
  try {
    const meta = JSON.parse(
      await readFile("node_modules/" + name + "/package.json", "utf8"),
    );
    notices +=
      name +
      " " +
      meta.version +
      "\n" +
      (await readFile("node_modules/" + name + "/LICENSE", "utf8")) +
      "\n\n";
  } catch {}
}
await writeFile("THIRD_PARTY_LICENSES.txt", notices);
