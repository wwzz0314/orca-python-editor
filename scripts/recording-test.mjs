import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
await mkdir(".orca/tests", { recursive: true });
await build({
  entryPoints: ["editor/recording.ts"],
  outfile: ".orca/tests/recording.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
});
const { recordShortcut } = await import("../.orca/tests/recording.mjs");
const { default: assert } = await import("node:assert/strict");
class Element extends EventTarget {
  children = [];
  attributes = {};
  parentElement = null;
  textContent = "";
  setAttribute(key, value) {
    this.attributes[key] = value;
  }
  append(...children) {
    for (const child of children) {
      this.children.push(child);
      child.parentElement = this;
    }
  }
  remove() {
    if (this.parentElement)
      this.parentElement.children = this.parentElement.children.filter(
        (child) => child !== this,
      );
    this.parentElement = null;
  }
  focus() {
    document.activeElement = this;
    this.dispatchEvent(new Event("focus"));
  }
}
globalThis.document = {
  createElement: () => new Element(),
  activeElement: null,
};
// Node's EventTarget needs the object form when removing capture listeners.
globalThis.window = new (class extends EventTarget {
  removeEventListener(type, listener, options) {
    super.removeEventListener(
      type,
      listener,
      typeof options === "boolean" ? { capture: options } : options,
    );
  }
})();
window.focus = () => {};
globalThis.orca = { locale: "en" };
const parent = new Element(),
  editor = new Element();
parent.append(editor);
const saved = [],
  cancelled = [],
  ready = [];
let editorActions = 0;
const key = (value, options = {}) => {
  const event = new Event("keydown", { cancelable: true });
  Object.assign(event, {
    key: value,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    isComposing: false,
    ...options,
  });
  window.dispatchEvent(event);
  return event;
};
const start = () =>
  recordShortcut(
    editor,
    () => editor.focus(),
    (binding) => saved.push(binding),
    () => cancelled.push(true),
    () => ready.push(true),
  );
const tick = () => new Promise(setImmediate);
let recorder = start();
await tick();
assert.deepEqual(ready, [true]);
assert.equal(document.activeElement, parent.children[1].children[0]);
assert.equal(editor.children.length, 0);
const downstream = () => editorActions++;
window.addEventListener("keydown", downstream);
assert.equal(key("Control", { ctrlKey: true }).defaultPrevented, true);
key("k", { ctrlKey: true, shiftKey: true, repeat: true });
assert.deepEqual(saved, []);
key("k", { ctrlKey: true, shiftKey: true });
await tick();
assert.deepEqual(saved, ["Mod+Shift+K"]);
assert.equal(editorActions, 0);
assert.equal(parent.children.length, 1);
window.removeEventListener("keydown", downstream);
recorder = start();
window.addEventListener("keydown", downstream);
key("Escape");
await tick();
assert.equal(cancelled.length, 1);
assert.equal(document.activeElement, editor);
assert.equal(editorActions, 0);
window.removeEventListener("keydown", downstream);
recorder = start();
recorder.dispose();
assert.equal(parent.children.length, 1);
key("F9");
await tick();
assert.equal(saved.length, 1);
console.log("PASS: focused recorder, chord isolation, Escape and disposal");
