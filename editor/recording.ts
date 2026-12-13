import { browserPlatform, keybindingFromEvent } from "../src/keybindings";
import { tr, run } from "./ui";

export function recordShortcut(
  editor: HTMLElement,
  focus: () => void,
  save: (binding: string) => unknown,
  cancel: () => unknown,
  ready: () => unknown = () => {},
) {
  const overlay = document.createElement("div");
  overlay.className = "shortcut-recorder";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-label", tr("recordOverlay"));
  const label = document.createElement("button");
  label.type = "button";
  label.className = "shortcut-receiver";
  label.textContent = tr("recordOverlay");
  label.setAttribute("aria-label", tr("recordOverlay"));
  label.onclick = () => label.focus({ preventScroll: true });
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = tr("cancel");
  overlay.append(label, close);
  (editor.parentElement || editor).append(overlay);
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
    if (event.repeat) return;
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
  // A dedicated receiver prevents CodeMirror from reclaiming the sidebar's
  // key press while its isolated guest is becoming active.
  window.focus();
  label.focus({ preventScroll: true });
  // The host may retain native keyboard focus in the sidebar. The visible
  // receiver also accepts an explicit click; ready acknowledges delivery.
  run(ready);
  return { dispose };
}
