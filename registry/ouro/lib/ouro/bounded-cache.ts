export { boundedCache };

/**
 * A memo of at most `limit` entries: `get(key, make)` returns what `make` gave the last time for `key`, and once the
 * memo holds `limit` entries the next new key starts it again from empty.
 *
 * Internal: Ouro UI components use it; apps don't need to.
 *
 * @example
 * const words = boundedCache<string>(100);
 * words("a", () => "A");
 */
function boundedCache<T>(limit: number): (key: string, make: () => T) => T {
  const entries = new Map<string, T>();
  return (key, make) => {
    if (entries.has(key)) return entries.get(key) as T;
    if (entries.size >= limit) entries.clear();
    const made = make();
    entries.set(key, made);
    return made;
  };
}
