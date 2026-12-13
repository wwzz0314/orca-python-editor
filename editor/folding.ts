import type { EditorState, StateEffect } from "@codemirror/state";
import { foldedRanges, unfoldEffect } from "@codemirror/language";

/** Definition/problem jumps should reveal their destination even inside nested folds. */
export function unfoldForPosition(
  state: EditorState,
  position: number,
): StateEffect<unknown>[] {
  const effects: StateEffect<unknown>[] = [];
  foldedRanges(state).between(position, position, (from, to) => {
    if (from < position && position < to)
      effects.push(unfoldEffect.of({ from, to }));
  });
  return effects;
}
