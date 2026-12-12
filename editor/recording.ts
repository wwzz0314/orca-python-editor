import { browserPlatform, keybindingFromEvent } from "../src/keybindings";
import { tr, run } from "./ui";

export function recordShortcut(
  editor: HTMLElement,
  focus: () => void,
  save: (binding: string) => unknown,
  cancel: () => unknown,
) {
  const overlay = document.createElement("div");
  overlay.className = "shortcut-recorder";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-label", tr("recordOverlay"));
  const label = document.createElement("span");
  label.textContent = tr("recordOverlay");
  label.setAttribute("role", "status");
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = tr("cancel");
  overlay.append(label, close);
  editor.append(overlay);
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    window.removeEventListener("keydown", capture, true);
    overlay.remove();
  }
  function cancelled() {
    dispose();
    run(cancel);
    focus();
  }
  function capture(event: KeyboardEvent) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.key === "Escape") {
      cancelled();
      return;
    }
    if (["Control", "Alt", "Shift", "Meta", "AltGraph"].includes(event.key))
      return;
    const parsed =
      !event.isComposing && keybindingFromEvent(event, browserPlatform());
    if (!parsed) {
      label.textContent = tr("keyInvalid");
      return;
    }
    dispose();
    run(() => save(parsed.value));
  }
  close.onclick = cancelled;
  window.addEventListener("keydown", capture, true);
  focus();
  return { dispose };
}
