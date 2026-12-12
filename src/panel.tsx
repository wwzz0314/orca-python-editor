import {
  Heading,
  Stack,
  Text,
  Button,
  env,
  atom,
  read,
  set,
  plugin,
  type PanelContext,
} from "orca";
import { t, isChinese } from "./i18n";
import type { ProblemSummary } from "./problems";
const summary = atom<ProblemSummary>({ items: [], total: 0, truncated: false });
const limit = atom(150);
const error = atom("");
let generation = 0;
async function refresh() {
  const current = generation;
  try {
    const r = await plugin.request("python.request", {
      action: "problems",
      locale: env.locale,
    });
    if (r?.summary && current === generation) {
      set(summary, r.summary);
      set(error, "");
    }
  } catch (e: any) {
    set(error, e.message);
  }
}
export function setup(ctx: PanelContext) {
  ctx.subscriptions.push(
    plugin.on("python.problems", (value) => {
      generation++;
      set(summary, value);
    }),
  );
  void refresh();
}
export default function Panel() {
  const value = read(summary),
    visible = read(limit);
  return (
    <Stack gap="md">
      <Heading>
        {isChinese(env.locale) ? "Python 编辑器" : "Python Editor"}
      </Heading>
      <Text>{t(env.locale, "panelOpen")}</Text>
      <Text>{t(env.locale, "panelKeys")}</Text>
      <Text muted>{t(env.locale, "panelLocal")}</Text>
      <Text muted>{t(env.locale, "panelLimits")}</Text>
      <Heading>
        {t(env.locale, "diagnostics")} ({value.total})
      </Heading>
      {read(error) && <Text>{read(error)}</Text>}
      {!value.items.length && <Text muted>{t(env.locale, "noProblems")}</Text>}
      {value.truncated && <Text muted>{t(env.locale, "problemsCapped")}</Text>}
      {value.items.slice(0, visible).map((d) => (
        <Button
          onPress={async () => {
            try {
              await plugin.request("python.request", {
                action: "open",
                uri: d.uri,
                position: d.range.start,
                locale: env.locale,
              });
            } catch (e: any) {
              set(error, e.message);
            }
          }}
        >
          {d.relativePath}:{d.range.start.line + 1} · {d.message}
        </Button>
      ))}
      {visible < value.items.length && (
        <Button onPress={() => set(limit, visible + 150)}>
          {t(env.locale, "moreResults")}
        </Button>
      )}
      <Button onPress={refresh}>{t(env.locale, "retry")}</Button>
    </Stack>
  );
}
