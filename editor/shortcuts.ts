import { keymap, type KeyBinding } from "@codemirror/view";
import {
  shortcutActions,
  parseKeybinding,
  type Keybindings,
  type ShortcutAction,
} from "../src/keybindings";
export function shortcutKeymap(
  bindings: Keybindings,
  execute: (action: ShortcutAction) => void,
  platform: string,
) {
  return keymap.of(
    shortcutActions.map(({ id }): KeyBinding => ({
      key: parseKeybinding(bindings[id], platform)!.codeMirror,
      run: () => {
        execute(id);
        return true;
      },
      preventDefault: true,
    })),
  );
}
