export { lazyImport, moduleLoadFailed };

/** Whether a browser failed to fetch a module, as when navigation cut off the request. */
function moduleLoadFailed(error: unknown): boolean {
  return error instanceof TypeError &&
    /^(Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module)\b/.test(error.message);
}

/**
 * Shares a background import and forgets a failed fetch so the next request can try again.
 * A caller can preload without a callback. Only a successful load runs `ready`.
 *
 * @internal
 * @example
 * const load = lazyImport(() => import("./parts"), (module) => module.Menu);
 * void load(openMenu);
 */
function lazyImport<Module, Part>(start: () => Promise<Module>, select: (module: Module) => Part) {
  let loading: Promise<Part | undefined> | undefined;
  return (ready?: (part: Part) => void) => {
    // A catch after select would also swallow a failure in the loaded code.
    const pending = loading ??= start().then(select, (error: unknown) => {
      loading = undefined;
      if (!moduleLoadFailed(error)) throw error;
      return undefined;
    });
    if (!ready) return pending;
    return pending.then((part) => {
      if (part !== undefined) ready(part);
      return part;
    });
  };
}
