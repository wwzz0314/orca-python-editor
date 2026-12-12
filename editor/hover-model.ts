export type HoverBlock =
  | { kind: "text"; text: string }
  | { kind: "plaintext"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "rule" }
  | { kind: "code"; text: string; language: string };

// Preserve MarkupContent.kind across the worker/frame boundary. Legacy
// MarkedStrings are Markdown; language/value objects are literal code.
export function hoverContentBlocks(contents: unknown): HoverBlock[] {
  if (Array.isArray(contents)) return contents.flatMap(hoverContentBlocks);
  if (typeof contents === "string") return hoverBlocks(contents);
  if (!contents || typeof contents !== "object") return [];
  const content = contents as {
    kind?: string;
    language?: string;
    value?: unknown;
  };
  if (typeof content.value !== "string" || !content.value) return [];
  if (content.kind === "markdown") return hoverBlocks(content.value);
  if (!content.kind && typeof content.language === "string")
    return [
      {
        kind: "code",
        language: content.language.toLowerCase(),
        text: content.value,
      },
    ];
  return [{ kind: "plaintext", text: content.value }];
}

export function hoverBlocks(markdown: string): HoverBlock[] {
  const blocks: HoverBlock[] = [];
  const lines = markdown.split(/\r?\n/);
  let prose: string[] = [];
  const flush = () => {
    if (prose.length) blocks.push({ kind: "text", text: prose.join("\n") });
    prose = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const fence = /^ {0,3}(`{3,}|~{3,})\s*([^\s`~]*)[^\r\n]*$/.exec(lines[i]);
    if (!fence) {
      if (!lines[i].trim()) {
        flush();
        continue;
      }
      if (
        /^ {0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/.test(lines[i])
      ) {
        flush();
        blocks.push({ kind: "rule" });
        continue;
      }
      const item = /^ {0,3}[-+*]\s+(.+)$/.exec(lines[i]);
      if (item) {
        flush();
        const previous = blocks[blocks.length - 1];
        if (previous?.kind === "list") previous.items.push(item[1]);
        else blocks.push({ kind: "list", items: [item[1]] });
        continue;
      }
      prose.push(lines[i]);
      continue;
    }
    flush();
    const closing = new RegExp(
      "^ {0,3}" + fence[1][0] + "{" + fence[1].length + ",}\\s*$",
    );
    const code: string[] = [];
    while (++i < lines.length && !closing.test(lines[i])) code.push(lines[i]);
    blocks.push({
      kind: "code",
      language: fence[2].toLowerCase(),
      text: code.join("\n"),
    });
  }
  flush();
  return blocks;
}

export type HoverInline =
  | { kind: "text" | "code"; text: string }
  | { kind: "strong" | "em"; children: HoverInline[] };

// A deliberately small Markdown subset. Unsupported markup and HTML remain
// literal text; inline code is opaque to emphasis parsing.
export function hoverInline(text: string, depth = 0): HoverInline[] {
  if (depth >= 16) return [{ kind: "text", text }];
  const nodes: HoverInline[] = [];
  const token =
    /(`+)([^\n]*?)\1(?!`)|\*\*(?=\S)([^\n]*?\S)\*\*|__(?=\S)([^\n]*?\S)__(?!\w)|\*(?=\S)([^*\n]*?\S)\*|(?<!\w)_(?=\S)([^_\n]*?\S)_(?!\w)/g;
  let end = 0;
  for (const match of text.matchAll(token)) {
    if (match.index! > end)
      nodes.push({ kind: "text", text: text.slice(end, match.index) });
    if (match[1]) nodes.push({ kind: "code", text: match[2] });
    else
      nodes.push({
        kind:
          match[3] !== undefined || match[4] !== undefined ? "strong" : "em",
        children: hoverInline(
          match[3] ?? match[4] ?? match[5] ?? match[6],
          depth + 1,
        ),
      });
    end = match.index! + match[0].length;
  }
  if (end < text.length) nodes.push({ kind: "text", text: text.slice(end) });
  return nodes;
}

export const jumpableCacheKey = (docVersion: number, pos: number) =>
  `${docVersion}:${pos}`;

// wordAt may return a neighboring word at punctuation or the end of a word.
export function identifierRange(text: string, from: number, pos: number) {
  const to = from + text.length;
  return pos >= from &&
    pos < to &&
    /^[_\p{ID_Start}][_\p{ID_Continue}]*$/u.test(text)
    ? { from, to }
    : null;
}
