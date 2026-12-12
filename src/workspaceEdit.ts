import path from "node:path";
import {
  access,
  lstat,
  readFile,
  realpath,
  open,
  rename,
  unlink,
} from "node:fs/promises";
import { constants } from "node:fs";
import { randomUUID } from "node:crypto";
import { contains, fromUri, key } from "./paths";
import { t, type MessageKey } from "./i18n";
import type { Position, Range } from "./protocol";
import { largeDocument } from "./limits";

export type TextEdit = { range: Range; newText: string };
export type EditGroup = {
  path: string;
  edits: TextEdit[];
  version?: number | null;
};
export type PreparedFile = EditGroup & {
  before: Buffer;
  after: Buffer;
  mode: number;
  mtimeMs: number;
  ino: number;
  dev: number;
};
export const canonicalText = (text: string) =>
  text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
export function editError(locale: string, name: MessageKey, file = ""): never {
  throw new Error(t(locale, name) + (file ? " " + file : ""));
}
export function normalizeWorkspaceEdit(edit: any, locale = "en"): EditGroup[] {
  const groups = new Map<string, EditGroup>();
  const add = (value: string, edits: TextEdit[], version?: number | null) => {
    if (!Array.isArray(edits)) editError(locale, "invalidEdits");
    let file: string;
    try {
      file = fromUri(value);
    } catch {
      editError(locale, "outsideRename", value);
    }
    const id = key(file);
    let group = groups.get(id);
    if (!group) groups.set(id, (group = { path: file, edits: [], version }));
    if (version != null && group.version != null && version !== group.version)
      editError(locale, "changed", file);
    if (version != null) group.version = version;
    for (const e of edits) {
      if (group.edits.length >= 10_000) editError(locale, "renameLimit");
      if (!e?.range || typeof e.newText !== "string")
        editError(locale, "invalidEdits", file);
      if (
        !group.edits.some(
          (old) =>
            JSON.stringify(old.range) === JSON.stringify(e.range) &&
            old.newText === e.newText,
        )
      )
        group.edits.push(e);
    }
  };
  for (const [value, edits] of Object.entries(edit?.changes || {}))
    add(value, edits as TextEdit[]);
  for (const change of edit?.documentChanges || []) {
    if (!change.textDocument || change.kind)
      editError(locale, "fileOperations");
    add(change.textDocument.uri, change.edits, change.textDocument.version);
  }
  return [...groups.values()].filter((g) => g.edits.length);
}
export function textOffset(text: string, position: Position, locale = "en") {
  if (
    !position ||
    !Number.isInteger(position.line) ||
    !Number.isInteger(position.character) ||
    position.line < 0 ||
    position.character < 0
  )
    editError(locale, "invalidEdits");
  let start = 0;
  for (let line = 0; line < position.line; line++) {
    const end = text.indexOf("\n", start);
    if (end < 0) editError(locale, "invalidEdits");
    start = end + 1;
  }
  let end = text.indexOf("\n", start);
  if (end < 0) end = text.length;
  if (text[end - 1] === "\r") end--;
  if (position.character > end - start) editError(locale, "invalidEdits");
  const offset = start + position.character;
  if (
    offset > start &&
    /[\uD800-\uDBFF]/.test(text[offset - 1]!) &&
    /[\uDC00-\uDFFF]/.test(text[offset] || "")
  )
    editError(locale, "invalidEdits");
  return offset;
}
export function applyTextEdits(
  source: string,
  edits: TextEdit[],
  locale = "en",
) {
  const bom = source.startsWith("\uFEFF") ? "\uFEFF" : "";
  let text = source.slice(bom.length);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const spans = edits
    .map((e) => ({
      from: textOffset(text, e.range.start, locale),
      to: textOffset(text, e.range.end, locale),
      insert: e.newText.replace(/\r\n|\r|\n/g, eol),
    }))
    .sort((a, b) => a.from - b.from || a.to - b.to);
  for (let i = 0; i < spans.length; i++) {
    const e = spans[i]!,
      previous = spans[i - 1];
    if (
      e.to < e.from ||
      (previous && (e.from < previous.to || e.from === previous.from))
    )
      editError(locale, "overlapEdits");
  }
  for (const e of spans.reverse())
    text = text.slice(0, e.from) + e.insert + text.slice(e.to);
  return bom + text;
}
export function assertSaved(
  file: string,
  disk: string,
  drafts: Iterable<{ path: string; text: string; readOnly?: boolean }>,
  locale = "en",
) {
  for (const draft of drafts)
    if (key(draft.path) === key(file)) {
      if (draft.readOnly) editError(locale, "readOnly", file);
      if (canonicalText(draft.text) !== canonicalText(disk))
        editError(locale, "dirtyRename", file);
    }
}
async function checked(root: string, file: string, locale: string) {
  if (!contains(root, file) || key(root) === key(file))
    editError(locale, "outsideRename", file);
  const actualRoot = await realpath(root);
  let current = root;
  for (const part of path.relative(root, file).split(path.sep)) {
    current = path.join(current, part);
    if ((await lstat(current)).isSymbolicLink())
      editError(locale, "linkRename", file);
  }
  if (!contains(actualRoot, await realpath(file)))
    editError(locale, "outsideRename", file);
  const info = await lstat(file);
  if (!info.isFile() || info.nlink > 1) editError(locale, "linkRename", file);
  if ((info.mode & 0o222) === 0) editError(locale, "readOnly", file);
  await access(file, constants.W_OK);
  return info;
}
export async function prepareWorkspaceEdit(
  root: string,
  groups: EditGroup[],
  drafts: Iterable<{
    path: string;
    text: string;
    version?: number;
    readOnly?: boolean;
  }> = [],
  locale = "en",
): Promise<PreparedFile[]> {
  if (groups.length > 100) editError(locale, "renameLimit");
  const result: PreparedFile[] = [];
  let bytes = 0,
    outputBytes = 0;
  for (const group of groups) {
    const info = await checked(root, group.path, locale);
    bytes += info.size;
    if (bytes > 8_000_000) editError(locale, "renameLimit");
    const before = await readFile(group.path);
    const decoded = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(before);
    if (largeDocument(decoded)) editError(locale, "largeFile", group.path);
    assertSaved(group.path, decoded, drafts, locale);
    if (
      group.version != null &&
      ![...drafts].some(
        (d) => key(d.path) === key(group.path) && d.version === group.version,
      )
    )
      editError(locale, "changed", group.path);
    const after = Buffer.from(applyTextEdits(decoded, group.edits, locale));
    outputBytes += after.length;
    if (outputBytes + bytes > 16_000_000) editError(locale, "renameLimit");
    result.push({
      ...group,
      before,
      after,
      mode: info.mode,
      mtimeMs: info.mtimeMs,
      ino: info.ino,
      dev: info.dev,
    });
  }
  return result;
}
// Stage all files before replacing any. On failure restore only our own unchanged output.
export async function commitWorkspaceEdit(
  root: string,
  files: PreparedFile[],
  drafts: () => Iterable<{ path: string; text: string; readOnly?: boolean }>,
  locale = "en",
  replace = rename,
) {
  const staged: {
    file: PreparedFile;
    temp: string;
    backup: string;
    committed: boolean;
  }[] = [];
  const retained = new Set<string>();
  const write = async (name: string, data: Buffer, mode: number) => {
    const handle = await open(name, "wx", mode);
    try {
      await handle.writeFile(data);
      await handle.chmod(mode);
      await handle.sync();
    } finally {
      await handle.close();
    }
  };
  const verify = async (file: PreparedFile) => {
    const info = await checked(root, file.path, locale);
    if (
      info.mtimeMs !== file.mtimeMs ||
      info.ino !== file.ino ||
      info.dev !== file.dev
    )
      editError(locale, "changed", file.path);
    const current = await readFile(file.path);
    if (!current.equals(file.before)) editError(locale, "changed", file.path);
    assertSaved(file.path, current.toString("utf8"), drafts(), locale);
  };
  try {
    for (const file of files) {
      await verify(file);
      const prefix = path.join(
        path.dirname(file.path),
        ".python-rename-" + randomUUID(),
      );
      const item = {
        file,
        temp: prefix + ".tmp",
        backup: prefix + ".bak",
        committed: false,
      };
      staged.push(item);
      await write(item.temp, file.after, file.mode);
      await write(item.backup, file.before, file.mode);
    }
    for (const { file } of staged) await verify(file);
    for (const item of staged) {
      await verify(item.file);
      await replace(item.temp, item.file.path);
      item.committed = true;
    }
  } catch (error) {
    const recovery: string[] = [];
    for (const item of staged.slice().reverse())
      if (item.committed) {
        try {
          await checked(root, item.file.path, locale);
          if (!(await readFile(item.file.path)).equals(item.file.after))
            throw new Error(t(locale, "changed"));
          await rename(item.backup, item.file.path);
        } catch {
          recovery.push(item.backup);
          retained.add(item.backup);
        }
      }
    if (recovery.length)
      throw new Error(
        String(error) +
          "\n" +
          t(locale, "rollbackFailed") +
          " " +
          recovery.join(", "),
      );
    throw error;
  } finally {
    for (const item of staged) {
      await unlink(item.temp).catch(() => {});
      // Keep backups of outputs we failed to restore for manual recovery.
      if (!retained.has(item.backup)) {
        await unlink(item.backup).catch(() => {});
      }
    }
  }
}
