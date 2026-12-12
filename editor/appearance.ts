import { Compartment } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import type { Typography } from "../src/typography";
export const theme = new Compartment();
export const typography = new Compartment();
// Orca uses 0 for automatic line height; emitting 0px collapses all lines.
export const cssLineHeight = (value: number) =>
  value > 0 ? value + "px" : "1.4";
const highlight = HighlightStyle.define([
  { tag: tags.keyword, color: "var(--orca-primary)", fontWeight: "600" },
  { tag: [tags.string, tags.regexp], color: "var(--orca-foreground)" },
  { tag: [tags.number, tags.bool, tags.null], color: "var(--orca-primary)" },
  {
    tag: tags.comment,
    color: "var(--orca-muted-foreground)",
    fontStyle: "italic",
  },
  {
    tag: [tags.typeName, tags.className, tags.function(tags.variableName)],
    color: "var(--orca-foreground)",
    fontWeight: "600",
  },
  {
    tag: [
      tags.variableName,
      tags.propertyName,
      tags.operator,
      tags.punctuation,
      tags.meta,
    ],
    color: "var(--orca-foreground)",
  },
]);
export function colors(dark: boolean) {
  return [
    EditorView.theme(
      {
        "&": {
          color: "var(--orca-foreground)",
          backgroundColor: "var(--orca-editor-surface, var(--orca-background))",
        },
        "&.cm-focused": {
          outline: "none",
          boxShadow: "inset 0 0 0 1px var(--orca-ring)",
        },
        ".cm-gutters": {
          backgroundColor: "var(--orca-editor-surface, var(--orca-background))",
          color: "var(--orca-muted-foreground)",
          borderRight: "1px solid var(--orca-border)",
        },
        ".cm-activeLine, .cm-activeLineGutter": {
          backgroundColor:
            "color-mix(in srgb, var(--orca-accent) 55%, transparent)",
        },
        ".cm-cursor, .cm-dropCursor": {
          borderLeftColor: "var(--orca-foreground)",
        },
        "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
          { backgroundColor: "var(--orca-accent)" },
        ".cm-tooltip": {
          backgroundColor: "var(--orca-popover)",
          color: "var(--orca-popover-foreground)",
          border: "1px solid var(--orca-floating-border, var(--orca-border))",
        },
        ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
          backgroundColor: "var(--orca-accent)",
          color: "var(--orca-accent-foreground)",
        },
        ".cm-panels": {
          backgroundColor: "var(--orca-card)",
          color: "var(--orca-card-foreground)",
        },
        ".cm-panels-top": { borderBottom: "1px solid var(--orca-border)" },
        ".cm-panels-bottom": { borderTop: "1px solid var(--orca-border)" },
        ".cm-searchMatch": {
          backgroundColor: "var(--orca-accent)",
          outline: "1px solid var(--orca-border)",
        },
        ".cm-searchMatch.cm-searchMatch-selected": {
          backgroundColor: "var(--orca-accent)",
          outline: "1px solid var(--orca-ring)",
        },
        ".cm-selectionMatch": {
          backgroundColor:
            "color-mix(in srgb, var(--orca-accent) 70%, transparent)",
        },
        ".cm-matchingBracket": {
          backgroundColor: "var(--orca-accent)",
          outline: "1px solid var(--orca-border)",
        },
        ".cm-nonmatchingBracket": { color: "var(--orca-primary)" },
        ".cm-foldPlaceholder": {
          backgroundColor: "var(--orca-muted)",
          color: "var(--orca-muted-foreground)",
          borderColor: "var(--orca-border)",
        },
        ".cm-textfield, .cm-button": {
          background: "var(--orca-background)",
          color: "var(--orca-foreground)",
          border: "1px solid var(--orca-input)",
        },
        ".cm-button:active, .cm-button:hover": {
          background: "var(--orca-accent)",
          color: "var(--orca-accent-foreground)",
        },
        ".cm-diagnostic": { borderLeftColor: "var(--orca-primary)" },
        ".cm-lintRange": {
          backgroundImage: "none",
          textDecoration: "underline wavy var(--orca-primary)",
          textUnderlineOffset: "3px",
        },
        ".cm-lintPoint:after": { borderBottomColor: "var(--orca-primary)" },
        ".cm-tooltip-lint, .cm-completionInfo": {
          backgroundColor: "var(--orca-popover)",
          color: "var(--orca-popover-foreground)",
          borderColor: "var(--orca-border)",
        },
        ".cm-specialChar": { color: "var(--orca-primary)" },
      },
      { dark },
    ),
    syntaxHighlighting(highlight),
  ];
}
export function fontExtensions(value: Typography) {
  return [
    EditorView.theme({
      ".cm-scroller": {
        fontFamily: value.cssFontFamily || value.fontFamily,
        fontSize: value.fontSize + "px",
        fontWeight: value.fontWeight,
        lineHeight: cssLineHeight(value.lineHeight),
        fontVariantLigatures: value.fontLigatures ? "normal" : "none",
        fontFeatureSettings: value.fontLigatures
          ? '"liga" 1, "calt" 1'
          : '"liga" 0, "calt" 0',
      },
    }),
    ...(value.wordWrap === "on" ? [EditorView.lineWrapping] : []),
  ];
}
