import { Heading, Stack, Text, env } from "orca";
import { t, isChinese } from "./i18n";
export default function Panel() {
  return (
    <Stack gap="md">
      <Heading>
        {isChinese(env.locale) ? "Python 编辑器" : "Python Editor"}
      </Heading>
      <Text>{t(env.locale, "panelOpen")}</Text>
      <Text>{t(env.locale, "panelKeys")}</Text>
      <Text muted>{t(env.locale, "panelLocal")}</Text>
      <Text muted>{t(env.locale, "panelLimits")}</Text>
    </Stack>
  );
}
