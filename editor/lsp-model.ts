import type { Position, Range } from "../src/protocol";
export type Legend = { tokenTypes: string[]; tokenModifiers: string[] };
export type SemanticSpan = {
  from: number;
  to: number;
  type: string;
  modifiers: string[];
};
// CodeMirror documents use LF internally; LSP positions count UTF-16 code units.
function lines(text: string) {
  const starts = [0];
  for (let i = 0; i < text.length; i++)
    if (text[i] === "\n") starts.push(i + 1);
  return starts;
}
function position(text: string, starts: number[], p: Position): number | null {
  if (
    !p ||
    !Number.isInteger(p.line) ||
    !Number.isInteger(p.character) ||
    p.line < 0 ||
    p.character < 0 ||
    p.line >= starts.length
  )
    return null;
  const start = starts[p.line]!,
    end = p.line + 1 < starts.length ? starts[p.line + 1]! - 1 : text.length;
  const pos = start + p.character;
  if (
    pos > end ||
    (pos > start &&
      /[\uD800-\uDBFF]/.test(text[pos - 1]!) &&
      /[\uDC00-\uDFFF]/.test(text[pos] || ""))
  )
    return null;
  return pos;
}
const safeClass = (s: unknown) =>
  typeof s === "string" && /^[a-zA-Z][\w-]{0,63}$/.test(s);
export function decodeSemanticTokens(
  text: string,
  data: unknown,
  legend: Legend,
  baseLine = 0,
): SemanticSpan[] {
  if (!Array.isArray(data) || data.length % 5 || data.length > 250_000)
    return [];
  const starts = lines(text),
    spans: SemanticSpan[] = [];
  let line = baseLine,
    start = 0,
    previous = -1;
  for (let i = 0; i < data.length; i += 5) {
    const [dl, ds, length, index, bits] = data.slice(i, i + 5) as number[];
    if (
      ![dl, ds, length, index, bits].every(
        (n) => Number.isSafeInteger(n) && n! >= 0,
      )
    )
      return [];
    line += dl!;
    start = dl ? ds! : start + ds!;
    const type = legend.tokenTypes[index!];
    const from = position(text, starts, { line, character: start });
    const to = position(text, starts, { line, character: start + length! });
    if (
      !length ||
      from === null ||
      to === null ||
      from < previous ||
      !safeClass(type)
    )
      continue;
    const modifiers = legend.tokenModifiers
      .slice(0, 31)
      .filter((m, bit) => safeClass(m) && (bits! & (1 << bit)) !== 0);
    spans.push({ from, to, type: type!, modifiers });
    previous = to;
  }
  return spans;
}
export type Inlay = {
  pos: number;
  text: string;
  paddingLeft: boolean;
  paddingRight: boolean;
  kind: number;
};
export function mapInlayHints(text: string, hints: unknown): Inlay[] {
  if (!Array.isArray(hints)) return [];
  const starts = lines(text),
    result: Inlay[] = [];
  for (const hint of hints.slice(0, 2000)) {
    if (!hint || ![1, 2].includes(hint.kind)) continue;
    const pos = position(text, starts, hint.position);
    let label =
      typeof hint.label === "string"
        ? hint.label
        : Array.isArray(hint.label)
          ? hint.label
              .map((p: any) => (typeof p?.value === "string" ? p.value : ""))
              .join("")
          : "";
    label = label
      .replace(/[\r\n\t]/g, " ")
      .trim()
      .slice(0, 160);
    if (pos === null || !label) continue;
    if (hint.kind === 1 && !/^(?::|→|->)/.test(label)) label = ": " + label;
    if (hint.kind === 2) label = label.replace(/[:=]\s*$/, "") + "=";
    result.push({
      pos,
      text: label,
      kind: hint.kind,
      paddingLeft: !!hint.paddingLeft,
      paddingRight: !!hint.paddingRight,
    });
  }
  return result.sort((a, b) => a.pos - b.pos);
}
export function diagnosticsInRange(diagnostics: any[], range: Range): any[] {
  const compare = (a: Position, b: Position) =>
    a.line - b.line || a.character - b.character;
  return diagnostics
    .filter(
      (d) =>
        d?.range &&
        compare(d.range.start, range.end) <= 0 &&
        compare(d.range.end, range.start) >= 0,
    )
    .slice(0, 200);
}
