export function start() {
  if (!orca.document) throw new Error("Custom editor only");
  return orca.document.session<string>();
}
