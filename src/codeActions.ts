/** LSP returns a mixture of CodeAction and Command. Disabled/malformed entries never run. */
export function filterCodeActions(value: unknown): any[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (a) =>
        a &&
        typeof a.title === "string" &&
        a.title.trim() &&
        !a.disabled &&
        (a.edit ||
          a.data !== undefined ||
          typeof a.command === "string" ||
          typeof a.command?.command === "string") &&
        (a.kind === undefined || typeof a.kind === "string"),
    )
    .slice(0, 100);
}
export function actionCommand(
  action: any,
): { title?: string; command: string; arguments?: any[] } | undefined {
  return typeof action?.command === "string"
    ? {
        title: action.title,
        command: action.command,
        arguments: action.arguments,
      }
    : action?.command;
}
