import { t, isChinese, type MessageKey } from "../src/i18n";
export const el = (id: string) => document.getElementById(id)!;
export const tr = (key: MessageKey, values?: Record<string, string | number>) =>
  t(orca.locale, key, values);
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
  el("status").textContent = message;
  el("status").title = message;
  el("status").classList.toggle("error", error);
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
export function toolbar(actions: Record<string, () => unknown>) {
  document.documentElement.lang = isChinese(orca.locale) ? "zh-CN" : "en";
  document.title = tr("editor");
  el("toolbar").setAttribute("aria-label", tr("editor"));
  const definitions = [
    ["definition", "F12", "primary"],
    ["references", "Shift+F12", "primary"],
    ["outline", "Ctrl+Shift+O", "primary"],
    ["diagnostics", "", "secondary"],
    ["rename", "F2", "secondary"],
    ["format", "Ctrl+Alt+F", "menu"],
    ["codeActions", "Alt+Enter", "menu"],
    ["connect", "", "menu"],
  ];
  for (const [name, key, group] of definitions) {
    const label = tr(name as MessageKey);
    const action = () => {
      (el("more-menu") as HTMLDetailsElement).open = false;
      return actions[name]();
    };
    if (group !== "menu") {
      const button = iconButton(
        name,
        label + (key ? " (" + key + ")" : ""),
        action,
      );
      button.id = name;
      el(group + "-actions").append(button);
    }
    const item = document.createElement("button");
    item.type = "button";
    item.setAttribute("role", "menuitem");
    if (group !== "menu") item.className = "overflow-" + group;
    item.append(icon(name), document.createTextNode(label));
    const shortcut = document.createElement("span");
    shortcut.className = "shortcut";
    shortcut.textContent = key;
    item.append(shortcut);
    item.onclick = () => run(action);
    el("menu-items").append(item);
  }
  el("more").append(icon("more"));
  el("more").title = tr("more");
  el("more").setAttribute("aria-label", tr("more"));
  document.addEventListener("pointerdown", (e) => {
    if (!el("more-menu").contains(e.target as Node))
      (el("more-menu") as HTMLDetailsElement).open = false;
  });
  el("more-menu").addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      (el("more-menu") as HTMLDetailsElement).open = false;
      el("more").focus();
      e.preventDefault();
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const items = [
        ...el("menu-items").querySelectorAll<HTMLButtonElement>("button"),
      ].filter((b) => b.offsetHeight);
      if (!items.length) return;
      const current = items.indexOf(
        document.activeElement as HTMLButtonElement,
      );
      items[
        (current + (e.key === "ArrowDown" ? 1 : -1) + items.length) %
          items.length
      ].focus();
      e.preventDefault();
    }
  });
  status(tr("connecting"));
}
