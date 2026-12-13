import { t, isChinese, type MessageKey } from "../src/i18n";
import type { ShortcutAction } from "../src/keybindings";
import {
  editorActionItems,
  menuPosition,
  type EditorAction,
} from "../src/editorActions";
export const el = (id: string) => document.getElementById(id)!;
let currentLocale: string | undefined;
export const editorLocale = () => currentLocale ?? orca.locale;
export function setEditorLocale(locale?: string) {
  currentLocale = locale;
  document.documentElement.lang = isChinese(editorLocale()) ? "zh-CN" : "en";
  document.title = tr("editor");
}
export const tr = (key: MessageKey, values?: Record<string, string | number>) =>
  t(editorLocale(), key, values);
const paths: Record<string, string> = {
  connect:
    "M20 7v5h-5 M4 17v-5h5 M6.1 6.1A8 8 0 0 1 19 9 M5 15a8 8 0 0 0 12.9 2.9",
  definition: "M8 4H4v16h4 M14 8l4 4-4 4 M9 12h10",
  outline: "M8 5h12 M8 12h12 M8 19h12 M4 5h.01 M4 12h.01 M4 19h.01",
  references:
    "M10 13a5 5 0 0 0 7 .1l3-3a5 5 0 0 0-7-7l-1.8 1.8 M14 11a5 5 0 0 0-7-.1l-3 3a5 5 0 0 0 7 7l1.8-1.8",
  rename: "M12 20h8 M16 4l4 4 M4 20l4-1 12-12a2.8 2.8 0 0 0-4-4L4 16z",
  format: "M4 5h16 M4 12h10 M4 19h7 M18 10v10 M15 17l3 3 3-3",
  diagnostics:
    "M12 8v5 M12 16h.01 M10.3 3.9 2.7 17a2 2 0 0 0 1.7 3h15.2a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0",
  close: "M6 6l12 12 M6 18 18 6",
  more: "M4 12h.01 M12 12h.01 M20 12h.01",
  empty: "M4 6h16v14H4z M8 6V3h8v3 M8 12h8 M8 16h5",
  loading: "M20 12a8 8 0 1 1-5.5-7.6 M20 4v5h-5",
  file: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6",
};
export function icon(name: string) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.5");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(svg.namespaceURI, "path");
  p.setAttribute("d", paths[name] || paths.file);
  svg.append(p);
  return svg;
}
export function status(message: string, error = false) {
  // The bar only speaks up for errors; routine states stay quiet.
  const node = document.getElementById("status-message") || el("status");
  node.textContent = error ? message : "";
  el("status").title = error ? message : "";
  el("status").classList.toggle("error", error);
}
export function cursorStatus(line: number, column: number) {
  el("status-position").textContent = tr("cursor", { line, column });
}
export function runtimeStatus(pythonVersion: string | null) {
  el("status-environment").textContent =
    (pythonVersion || "Python") + " · UTF-8";
  el("status-environment").title = pythonVersion || tr("pythonVersionUnknown");
}
export function run(fn: () => unknown) {
  void Promise.resolve()
    .then(fn)
    .catch((e) => status(String(e.message || e), true));
}
export function iconButton(name: string, label: string, fn: () => unknown) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "icon-button";
  b.title = label;
  b.setAttribute("aria-label", label);
  b.append(icon(name));
  b.onclick = () => run(fn);
  return b;
}
let panelSequence = 0;
let currentTitle = "";
export function list(title: string, count?: number) {
  panelSequence++;
  currentTitle = title;
  const box = el("results");
  box.hidden = false;
  box.replaceChildren();
  box.setAttribute("aria-label", title);
  const head = document.createElement("div");
  head.className = "results-header";
  const label = document.createElement("span");
  label.className = "results-title";
  label.textContent = title;
  head.append(label);
  if (count !== undefined) {
    const n = document.createElement("span");
    n.className = "results-count";
    n.textContent = String(count);
    head.append(n);
  }
  head.append(
    iconButton("close", tr("close"), () => {
      box.hidden = true;
      currentTitle = "";
      panelSequence++;
    }),
  );
  const body = document.createElement("div");
  body.className = "results-body";
  box.append(head, body);
  return body;
}
export function panelIs(title: string) {
  return !el("results").hidden && currentTitle === title;
}
export function note(box: HTMLElement, message: string) {
  const p = document.createElement("p");
  p.className = "panel-note";
  p.textContent = message;
  box.append(p);
}
export function state(
  box: HTMLElement,
  kind: "empty" | "loading" | "error",
  message: string,
) {
  box.replaceChildren();
  box.setAttribute("aria-busy", String(kind === "loading"));
  const p = document.createElement("div");
  p.className = "state " + kind;
  p.setAttribute("role", kind === "error" ? "alert" : "status");
  const glyph = document.createElement("span");
  glyph.className = "state-icon";
  glyph.append(icon(kind === "error" ? "diagnostics" : kind));
  p.append(glyph, document.createTextNode(message));
  box.append(p);
}
export function row(
  box: HTMLElement,
  label: string,
  fn: () => unknown,
  detail = "",
  glyph = "file",
  depth = 0,
) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "result-row";
  b.title = label;
  b.style.paddingLeft = 8 + Math.min(depth, 12) * 12 + "px";
  const mark = document.createElement("span");
  mark.className = "result-icon";
  mark.append(icon(glyph));
  const text = document.createElement("span");
  text.className = "result-label";
  text.textContent = label;
  b.append(mark, text);
  if (detail) {
    const span = document.createElement("span");
    span.className = "result-detail";
    span.textContent = detail;
    b.append(span);
  }
  b.onclick = () => {
    box.querySelectorAll(".selected").forEach((v) => {
      v.classList.remove("selected");
      v.removeAttribute("aria-current");
    });
    b.classList.add("selected");
    b.setAttribute("aria-current", "true");
    run(fn);
  };
  box.append(b);
  return b;
}
export async function loadPanel<T>(
  title: string,
  load: () => Promise<T>,
  draw: (value: T) => void,
  retry: () => unknown,
) {
  const box = list(title);
  const sequence = panelSequence;
  state(box, "loading", tr("loading"));
  try {
    const value = await load();
    if (sequence === panelSequence) draw(value);
  } catch (e: any) {
    if (sequence !== panelSequence) return;
    state(box, "error", e.message || tr("failed"));
    row(box, tr("retry"), retry, "", "connect");
    status(e.message || tr("failed"), true);
  }
}
export function paged<T>(
  box: HTMLElement,
  items: T[],
  render: (item: T) => void,
) {
  let index = 0;
  function append() {
    const end = Math.min(index + 150, items.length);
    while (index < end) render(items[index++]);
    if (index < items.length) {
      const b = row(
        box,
        tr("moreResults"),
        () => {
          b.remove();
          append();
        },
        String(items.length - index),
        "more",
      );
    }
  }
  append();
}
export function form(
  box: HTMLElement,
  key: MessageKey,
  submitKey: MessageKey,
  submit: (value: string) => unknown,
) {
  const f = document.createElement("form");
  f.className = "path-form";
  const label = document.createElement("label");
  label.textContent = tr(key);
  const input = document.createElement("input");
  input.id = "python-input";
  input.placeholder = tr(key);
  input.autocomplete = "off";
  input.spellcheck = false;
  input.required = true;
  label.htmlFor = input.id;
  const button = document.createElement("button");
  button.className = "text-button";
  button.type = "submit";
  button.textContent = tr(submitKey);
  f.append(label, input, button);
  f.onsubmit = (e) => {
    e.preventDefault();
    run(() => submit(input.value.trim()));
  };
  box.append(f);
  return input;
}
export function editorActions(options: {
  actions: Record<EditorAction | "connect", () => unknown>;
  editor: HTMLElement;
  focus: () => void;
  moveCursor: (x: number, y: number) => void;
  connected: () => boolean;
  unavailable: (action: EditorAction) => MessageKey | undefined;
  shortcut?: (action: ShortcutAction) => string;
}) {
  setEditorLocale(currentLocale);
  const menu = document.createElement("div");
  menu.id = "editor-context-menu";
  menu.className = "editor-context-menu";
  menu.role = "menu";
  menu.setAttribute("aria-label", tr("editorActions"));
  menu.hidden = true;
  document.body.append(menu);
  let anchor = { x: 0, y: 0 };
  function close(restore = false) {
    menu.hidden = true;
    if (restore) options.focus();
  }
  function open(x: number, y: number) {
    anchor = { x, y };
    menu.replaceChildren();
    const items: { id: EditorAction | "connect"; shortcut: string }[] =
      editorActionItems.filter((item) => item.id !== "diagnostics");
    if (!options.connected()) items.push({ id: "connect", shortcut: "" });
    for (const { id, shortcut: defaultShortcut } of items) {
      const shortcut =
        id === "connect" || id === "diagnostics"
          ? ""
          : (options.shortcut?.(id) ?? defaultShortcut);
      const reason = id === "connect" ? undefined : options.unavailable(id);
      const button = document.createElement("button");
      button.type = "button";
      button.role = "menuitem";
      button.dataset.action = id;
      button.tabIndex = -1;
      button.setAttribute("aria-disabled", String(!!reason));
      const label = document.createElement("span");
      label.textContent = tr(id === "connect" ? "connectFile" : id);
      const key = document.createElement("kbd");
      key.textContent = shortcut;
      button.append(label, key);
      if (reason) {
        const detail = document.createElement("small");
        detail.id = "action-reason-" + id;
        detail.textContent = tr(reason);
        button.title = tr(reason);
        button.setAttribute("aria-describedby", detail.id);
        button.append(detail);
      }
      button.onclick = () => {
        if (reason) return;
        close(true);
        run(options.actions[id]);
      };
      menu.append(button);
    }
    menu.hidden = false;
    const position = menuPosition(
      x,
      y,
      menu.offsetWidth,
      menu.offsetHeight,
      innerWidth,
      innerHeight,
    );
    menu.style.left = position.left + "px";
    menu.style.top = position.top + "px";
    menu.querySelector<HTMLButtonElement>("button")?.focus();
  }
  options.editor.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    options.moveCursor(event.clientX, event.clientY);
    open(event.clientX, event.clientY);
  });
  // Native keyboard context-menu entry, without changing the six action shortcuts.
  options.editor.addEventListener("keydown", (event) => {
    if (
      event.key === "ContextMenu" ||
      (event.shiftKey && event.key === "F10")
    ) {
      event.preventDefault();
      const selection = document.getSelection();
      const rect = selection?.rangeCount
        ? selection.getRangeAt(0).getBoundingClientRect()
        : undefined;
      const fallback = options.editor.getBoundingClientRect();
      open(rect?.x || fallback.x + 20, rect?.bottom || fallback.y + 20);
    }
  });
  menu.addEventListener("keydown", (event) => {
    const items = [...menu.querySelectorAll<HTMLButtonElement>("button")];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Escape" || event.key === "Tab") close(true);
    else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? items.length - 1
            : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) %
              items.length;
      items[next]?.focus();
    } else if (event.key === "Enter" || event.key === " ")
      items[index]?.click();
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  document.addEventListener("pointerdown", (event) => {
    if (!menu.contains(event.target as Node)) close();
  });
  window.addEventListener("blur", () => close());
  window.addEventListener("resize", () => close());
  options.editor.addEventListener("scroll", () => close(), true);
  return {
    close,
    refresh() {
      menu.setAttribute("aria-label", tr("editorActions"));
      if (!menu.hidden) open(anchor.x, anchor.y);
    },
  };
}
