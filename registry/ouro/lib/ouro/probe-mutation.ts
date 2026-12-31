/** @internal A probe for issue 1873; never merged. */
export function caught(n: number): number {
  return n + 1;
}

/** @internal */
export function missed(n: number): string {
  return n > 100 ? "large" : "small";
}

/** @internal */
export function hangs(n: number): number {
  let at = 0;
  while (at < n) {
    at = at + 1;
  }
  return at;
}

/** @internal */
export function late(n: number): number {
  if (n > 5) {
    setTimeout(() => {
      throw new Error("probe 1873: an error with no failed test");
    }, 0);
  }
  return n;
}

/** @internal */
export function leaves(n: number): number {
  if (n > 5) {
    window.top?.close();
  }
  return n;
}
