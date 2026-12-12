import { test, assert } from "orca/testing";
import { editorActions } from "./ui";
import { recordShortcut } from "./recording";
import { defaultKeybindings, parseKeybinding } from "../src/keybindings";

// A small DOM contract probe exercises the actual builder and handlers without a browser dependency.
class Element {
  children: Element[] = [];
  parent?: Element;
  attributes: Record<string, string> = {};
  listeners: Record<string, ((event: any) => void)[]> = {};
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  hidden = false;
  id = "";
  role = "";
  textContent = "";
  title = "";
  offsetWidth = 340;
  offsetHeight = 250;
  onclick?: () => void;
  constructor(public tag: string) {}
  append(...children: Element[]) {
    children.forEach((child) => {
      child.parent = this;
      this.children.push(child);
    });
  }
  replaceChildren() {
    this.children = [];
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  addEventListener(name: string, listener: (event: any) => void) {
    (this.listeners[name] ||= []).push(listener);
  }
  removeEventListener(name: string, listener: (event: any) => void) {
    this.listeners[name] = (this.listeners[name] || []).filter(
      (fn) => fn !== listener,
    );
  }
  remove() {
    if (this.parent)
      this.parent.children = this.parent.children.filter(
        (child) => child !== this,
      );
  }
  emit(name: string, event: any = {}) {
    let prevented = false;
    for (const listener of this.listeners[name] || [])
      listener({
        preventDefault() {
          prevented = true;
        },
        stopPropagation() {},
        stopImmediatePropagation() {},
        ...event,
      });
    return prevented;
  }
  focus() {
    (globalThis.document as any).activeElement = this;
  }
  click() {
    this.onclick?.();
  }
  contains(node: Element): boolean {
    return node === this || this.children.some((child) => child.contains(node));
  }
  querySelectorAll(tag: string): Element[] {
    return this.children.flatMap((child) => [
      ...(child.tag === tag ? [child] : []),
      ...child.querySelectorAll(tag),
    ]);
  }
  querySelector(tag: string) {
    return this.querySelectorAll(tag)[0];
  }
  getBoundingClientRect() {
    return { x: 10, y: 10, bottom: 30 };
  }
}

test("real context-menu builder renders shortcuts, connection fallback and disabled reasons in both languages", async () => {
  const keys = [
    "document",
    "window",
    "orca",
    "innerWidth",
    "innerHeight",
  ] as const;
  const old = Object.fromEntries(
    keys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]),
  );
  try {
    for (const locale of ["en", "zh-CN"]) {
      const body = new Element("body"),
        editor = new Element("editor"),
        doc = new Element("document");
      Object.assign(doc, {
        body,
        documentElement: {},
        activeElement: null,
        title: "",
        createElement: (tag: string) => new Element(tag),
        getSelection: () => ({ rangeCount: 0 }),
      });
      const values = {
        document: doc,
        window: new Element("window"),
        orca: { locale },
        innerWidth: 800,
        innerHeight: 600,
      };
      for (const key of keys)
        Object.defineProperty(globalThis, key, {
          configurable: true,
          writable: true,
          value: values[key],
        });
      let focused = 0,
        moved: number[] = [],
        ran = 0;
      let displayed = "F12";
      const controller = editorActions({
        editor: editor as any,
        focus: () => {
          focused++;
        },
        connected: () => false,
        moveCursor: (x, y) => {
          moved = [x, y];
        },
        unavailable: () => "notConnected",
        shortcut: (id) =>
          id === "definition"
            ? displayed
            : parseKeybinding(defaultKeybindings[id])!.label,
        actions: {
          definition() {},
          references() {},
          outline() {},
          rename() {},
          format() {},
          codeActions() {},
          diagnostics() {},
          connect: () => {
            ran++;
          },
        },
      });
      assert.equal(
        editor.emit("contextmenu", { clientX: 790, clientY: 590 }),
        true,
      );
      assert.deepEqual(moved, [790, 590]);
      const menu = body.children[0]!,
        buttons = menu.querySelectorAll("button");
      assert.equal(menu.role, "menu");
      assert.equal(menu.hidden, false);
      assert.deepEqual(
        buttons.map((button) => button.dataset.action),
        [
          "definition",
          "references",
          "outline",
          "rename",
          "format",
          "codeActions",
          "connect",
        ],
      );
      assert.deepEqual(
        buttons.map((button) => button.children[1]?.textContent),
        [
          "F12",
          "Shift+F12",
          "Ctrl+Shift+O",
          "F2",
          "Ctrl+Alt+F",
          "Alt+Enter",
          "",
        ],
      );
      assert.equal(buttons[0]!.attributes["aria-disabled"], "true");
      assert.ok(
        buttons[0]!.children[2]!.textContent.includes(
          locale === "en" ? "disconnected" : "尚未连接",
        ),
      );
      assert.deepEqual(menu.style, { left: "450px", top: "340px" });
      menu.emit("keydown", { key: "Enter" });
      await Promise.resolve();
      assert.equal(ran, 0);
      assert.equal(menu.hidden, false);
      menu.emit("keydown", { key: "End" });
      assert.equal((doc as any).activeElement, buttons.at(-1));
      menu.emit("keydown", { key: "Enter" });
      await Promise.resolve();
      assert.equal(ran, 1);
      assert.equal(menu.hidden, true);
      assert.equal(focused, 1);
      editor.emit("contextmenu", { clientX: 30, clientY: 40 });
      menu.emit("keydown", { key: "ArrowUp" });
      assert.equal(
        (doc as any).activeElement,
        menu.querySelectorAll("button").at(-1),
      );
      menu.emit("keydown", { key: "ArrowDown" });
      assert.equal(
        (doc as any).activeElement,
        menu.querySelectorAll("button")[0],
      );
      menu.emit("keydown", { key: "Escape" });
      assert.equal(menu.hidden, true);
      assert.equal(focused, 2);
      editor.emit("keydown", { key: "F10", shiftKey: true });
      assert.equal(menu.hidden, false);
      doc.emit("pointerdown", { target: editor });
      assert.equal(menu.hidden, true);
      editor.emit("contextmenu", { clientX: 30, clientY: 40 });
      displayed = "Ctrl+Shift+K";
      controller.refresh();
      assert.equal(
        menu.querySelectorAll("button")[0]!.children[1]!.textContent,
        "Ctrl+Shift+K",
      );
      controller.close();
      let binding = "",
        cancelled = 0,
        prevented = false,
        stopped = false;
      const window = values.window;
      recordShortcut(
        editor as any,
        () => {},
        (value) => {
          binding = value;
        },
        () => {
          cancelled++;
        },
      );
      window.emit("keydown", { key: "Control", ctrlKey: true });
      assert.equal(binding, "");
      window.emit("keydown", {
        key: "K",
        ctrlKey: true,
        shiftKey: true,
        preventDefault() {
          prevented = true;
        },
        stopImmediatePropagation() {
          stopped = true;
        },
      });
      await Promise.resolve();
      assert.equal(binding, "Mod+Shift+K");
      assert.equal(prevented, true);
      assert.equal(stopped, true);
      assert.equal(window.listeners.keydown!.length, 0);
      recordShortcut(
        editor as any,
        () => {},
        () => {
          throw new Error("Escape must not save");
        },
        () => {
          cancelled++;
        },
      );
      window.emit("keydown", { key: "Escape" });
      await Promise.resolve();
      assert.equal(cancelled, 1);
      assert.equal(window.listeners.keydown!.length, 0);
    }
  } finally {
    for (const key of keys) {
      if (old[key]) Object.defineProperty(globalThis, key, old[key]!);
      else delete (globalThis as any)[key];
    }
  }
});
