import { Compartment } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  HighlightStyle,
  LanguageSupport,
  syntaxHighlighting,
} from "@codemirror/language";
import { python, pythonLanguage } from "@codemirror/lang-python";
import { styleTags, tags } from "@lezer/highlight";
import type { Typography } from "../src/typography";
export const theme = new Compartment();
export const typography = new Compartment();
// Orca uses 0 for automatic line height; emitting 0px collapses all lines.
export const cssLineHeight = (value: number) =>
  value > 0 ? value + "px" : "1.4";
// Syntax follows VS Code's default Light+ / Dark+ token colors so Python
// reads like the editor most people already use.
const lightSyntax = {
  keyword: "#0000ff",
  control: "#af00db",
  string: "#a31515",
  number: "#098658",
  comment: "#008000",
  function: "#795e26",
  type: "#267f99",
  variable: "#001080",
  escape: "#a31515",
  self: "#0000ff",
  invalid: "#cd3131",
};
const darkSyntax = {
  keyword: "#569cd6",
  control: "#c586c0",
  string: "#ce9178",
  number: "#b5cea8",
  comment: "#6a9955",
  function: "#dcdcaa",
  type: "#4ec9b0",
  variable: "#9cdcfe",
  escape: "#d7ba7d",
  self: "#569cd6",
  invalid: "#f44747",
};

// The Python parser tags only the decorator's @ and treats docstrings as
// ordinary strings. Add contextual tags while retaining its language support.
const styledPython = pythonLanguage.configure({
  props: [
    styleTags({
      "Decorator/VariableName Decorator/PropertyName": tags.annotation,
      "ExpressionStatement/String": tags.docString,
      "TypeDef/VariableName TypeDef/MemberExpression/PropertyName":
        tags.typeName,
      "⚠": tags.invalid,
    }),
  ],
});
export function pythonWithHighlighting() {
  return new LanguageSupport(styledPython, python().support);
}

export function colors(dark: boolean) {
  const palette = dark ? darkSyntax : lightSyntax;
  const highlight = HighlightStyle.define([
    {
      tag: [
        tags.keyword,
        tags.definitionKeyword,
        tags.moduleKeyword,
        tags.operatorKeyword,
        tags.modifier,
      ],
      color: palette.keyword,
    },
    { tag: tags.controlKeyword, color: palette.control },
    {
      tag: [tags.string, tags.special(tags.string), tags.regexp],
      color: palette.string,
    },
    { tag: tags.docString, color: palette.string },
    { tag: tags.escape, color: palette.escape },
    { tag: tags.number, color: palette.number },
    { tag: [tags.bool, tags.null], color: palette.keyword },
    {
      tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment],
      color: palette.comment,
    },
    {
      tag: [tags.typeName, tags.className, tags.namespace],
      color: palette.type,
    },
    {
      tag: [
        tags.variableName,
        tags.definition(tags.variableName),
        tags.local(tags.variableName),
        tags.propertyName,
      ],
      color: palette.variable,
    },
    {
      tag: [
        tags.function(tags.variableName),
        tags.function(tags.definition(tags.variableName)),
        tags.function(tags.propertyName),
      ],
      color: palette.function,
    },
    {
      tag: [tags.operator, tags.punctuation, tags.bracket],
      color: "var(--orca-foreground)",
    },
    { tag: [tags.meta, tags.annotation], color: palette.function },
    { tag: tags.self, color: palette.self },
    { tag: tags.invalid, color: palette.invalid },
  ]);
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
        ".cm-nonmatchingBracket": { color: palette.invalid },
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
        ".cm-line .sem-tok.sem-parameter, .cm-line .sem-tok.sem-variable, .cm-line .sem-tok.sem-property":
          { color: palette.variable },
        ".cm-line .sem-tok.sem-function, .cm-line .sem-tok.sem-method, .cm-line .sem-tok.sem-decorator":
          { color: palette.function },
        ".cm-line .sem-tok.sem-namespace, .cm-line .sem-tok.sem-module, .cm-line .sem-tok.sem-type, .cm-line .sem-tok.sem-class, .cm-line .sem-tok.sem-interface, .cm-line .sem-tok.sem-enum, .cm-line .sem-tok.sem-typeParameter":
          { color: palette.type },
        ".cm-line .sem-tok.sem-keyword, .cm-line .sem-tok.sem-modifier": {
          color: palette.keyword,
        },
        ".cm-line .sem-tok.sem-comment": { color: palette.comment },
        ".cm-line .sem-tok.sem-string, .cm-line .sem-tok.sem-regexp": {
          color: palette.string,
        },
        ".cm-line .sem-tok.sem-number, .cm-line .sem-tok.sem-enumMember": {
          color: palette.number,
        },
        ".cm-line .sem-tok.sem-mod-defaultLibrary, .cm-line .sem-tok.sem-mod-builtin":
          { color: palette.self },
        ".cm-line .sem-tok.sem-selfParameter, .cm-line .sem-tok.sem-clsParameter":
          { color: palette.self },
        ".cm-line .sem-tok.sem-mod-readonly": { fontStyle: "italic" },
        ".py-inlay-hint": {
          fontSize: "12px",
          color: "var(--orca-muted-foreground)",
          pointerEvents: "none",
          userSelect: "none",
        },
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
