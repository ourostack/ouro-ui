/** The compiled stylesheet `text` as an engine without corner-shape reads it: its no-corner-shape branch, and round corners. */
export function fallbackCss(text: string): string {
  return `${text.replace(/\(corner-shape:\s*squircle\)/g, "(ouro-native-corner-shape: squircle)")}\n*, *::before, *::after { corner-shape: round !important; }`;
}

/** Makes the compiled stylesheet take its no-corner-shape branch until the returned cleanup runs. */
export function forceSquircleFallback(): () => void {
  const styles = [...document.querySelectorAll("style")]
    .map((element) => ({ element, text: element.textContent ?? "" }))
    .filter(({ text }) => /\(corner-shape:\s*squircle\)/.test(text));
  if (styles.length === 0) throw new Error("The compiled squircle fallback stylesheet is missing.");
  for (const { element, text } of styles) {
    element.textContent = text.replace(/\(corner-shape:\s*squircle\)/g, "(ouro-native-corner-shape: squircle)");
  }
  const override = document.createElement("style");
  override.textContent = "*, *::before, *::after { corner-shape: round !important; }";
  document.head.append(override);
  let restored = false;
  return () => {
    if (restored) return;
    restored = true;
    override.remove();
    for (const { element, text } of styles) element.textContent = text;
  };
}
