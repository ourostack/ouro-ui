export function parentRoute(target: string, routes: ReadonlyMap<string, unknown>): string | undefined {
  const portal = target.lastIndexOf("⇢");
  let separator = target.lastIndexOf(">");
  while (separator > portal) {
    const parent = target.slice(0, separator);
    if (routes.has(parent)) return parent;
    separator = target.lastIndexOf(">", separator - 1);
  }
  return undefined;
}
