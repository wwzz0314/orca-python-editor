type HoverBlock =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string; language: string };

// Keep prose as text, including lists/links, just as the original hover did.
export function hoverBlocks(markdown: string): HoverBlock[] {
  const blocks: HoverBlock[] = [];
  const lines = markdown.split(/\r?\n/);
  let prose: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const fence = /^ {0,3}(`{3,}|~{3,})\s*([^\s`~]*)[^\r\n]*$/.exec(lines[i]);
    if (!fence) {
      prose.push(lines[i]);
      continue;
    }
    if (prose.length) blocks.push({ kind: "text", text: prose.join("\n") });
    prose = [];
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
  if (prose.length) blocks.push({ kind: "text", text: prose.join("\n") });
  return blocks;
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
