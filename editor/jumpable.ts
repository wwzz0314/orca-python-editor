import { identifierRange, jumpableCacheKey } from "./hover-model";
import { StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";

type Range = { from: number; to: number };
export const jumpableEffect = StateEffect.define<Range | null>();
export const jumpableField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    // Never map an old result onto a different document.
    if (transaction.docChanged) return Decoration.none;
    for (const effect of transaction.effects) {
      if (effect.is(jumpableEffect)) {
        const range = effect.value;
        value = range
          ? Decoration.set([
              Decoration.mark({ class: "cm-jumpable" }).range(
                range.from,
                range.to,
              ),
            ])
          : Decoration.none;
      }
    }
    return value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

type Target = Range & { key: string; generation: number };
type Options = {
  enabled: () => boolean;
  definition: (pos: number) => Promise<boolean>;
};

export function jumpable(options: Options) {
  return [
    jumpableField,
    ViewPlugin.fromClass(
      class {
        private coords: { x: number; y: number } | null = null;
        private held = false;
        private generation = 0;
        private docVersion = 0;
        private timer: ReturnType<typeof setTimeout> | undefined;
        private pending: Target | null = null;
        private busy = false;
        private destroyed = false;
        private cache = new Map<string, boolean>();
        private readonly win: Window;
        private readonly mac = /Mac|iPhone|iPad/.test(navigator.platform);

        constructor(private view: EditorView) {
          this.win = view.dom.ownerDocument.defaultView!;
          view.contentDOM.addEventListener("mousemove", this.move);
          view.contentDOM.addEventListener("mouseleave", this.leave);
          view.scrollDOM.addEventListener("scroll", this.leave);
          this.win.addEventListener("keydown", this.key);
          this.win.addEventListener("keyup", this.key);
          this.win.addEventListener("blur", this.blur);
        }

        private modifier(event: MouseEvent | KeyboardEvent) {
          return this.mac ? event.metaKey : event.ctrlKey;
        }

        private clear(dispatch = true) {
          this.generation++;
          clearTimeout(this.timer);
          this.pending = null;
          if (dispatch && this.view.state.field(jumpableField).size) {
            this.view.dispatch({ effects: jumpableEffect.of(null) });
          }
        }

        private schedule() {
          this.clear();
          if (!this.held || !this.coords || !options.enabled()) return;
          this.timer = setTimeout(() => {
            if (!this.held || !this.coords || !options.enabled()) return;
            const pos = this.view.posAtCoords(this.coords);
            const word = pos === null ? null : this.view.state.wordAt(pos);
            const range =
              word && pos !== null
                ? identifierRange(
                    this.view.state.sliceDoc(word.from, word.to),
                    word.from,
                    pos,
                  )
                : null;
            if (!range) return;
            const target = {
              ...range,
              key: jumpableCacheKey(this.docVersion, range.from),
              generation: this.generation,
            };
            if (this.cache.has(target.key))
              this.show(target, this.cache.get(target.key)!);
            else {
              this.pending = target;
              void this.pump();
            }
          }, 150);
        }

        private show(target: Target, found: boolean) {
          if (
            !this.destroyed &&
            found &&
            this.held &&
            this.coords &&
            options.enabled() &&
            target.generation === this.generation
          ) {
            this.view.dispatch({ effects: jumpableEffect.of(target) });
          }
        }

        private async pump() {
          // Keep only the newest debounced target while one request is in flight.
          if (this.busy || !this.pending || this.destroyed) return;
          const target = this.pending;
          this.pending = null;
          this.busy = true;
          const docVersion = this.docVersion;
          try {
            const found = await options.definition(target.from);
            if (!this.destroyed && docVersion === this.docVersion) {
              if (this.cache.size >= 128)
                this.cache.delete(this.cache.keys().next().value!);
              this.cache.set(target.key, found);
              this.show(target, found);
            }
          } catch {
            // Hover probing must not surface errors or trigger navigation.
          } finally {
            this.busy = false;
            this.resume();
          }
        }

        private resume() {
          const pending = this.pending;
          if (!pending || pending.generation !== this.generation) return;
          if (this.cache.has(pending.key)) {
            this.pending = null;
            this.show(pending, this.cache.get(pending.key)!);
          } else void this.pump();
        }

        private move = (event: MouseEvent) => {
          this.coords = { x: event.clientX, y: event.clientY };
          this.held = this.modifier(event);
          this.schedule();
        };

        private leave = () => {
          this.coords = null;
          this.clear();
        };

        private blur = () => {
          this.held = false;
          this.leave();
        };

        private key = (event: KeyboardEvent) => {
          const held = this.modifier(event);
          if (!held) {
            this.held = false;
            this.clear();
          } else if (!this.held) {
            this.held = true;
            this.schedule();
          }
        };

        update(update: ViewUpdate) {
          if (update.docChanged) {
            this.docVersion++;
            this.cache.clear();
            this.clear(false);
          }
        }

        destroy() {
          this.destroyed = true;
          this.clear(false);
          this.view.contentDOM.removeEventListener("mousemove", this.move);
          this.view.contentDOM.removeEventListener("mouseleave", this.leave);
          this.view.scrollDOM.removeEventListener("scroll", this.leave);
          this.win.removeEventListener("keydown", this.key);
          this.win.removeEventListener("keyup", this.key);
          this.win.removeEventListener("blur", this.blur);
        }
      },
    ),
  ];
}
