export { inputModalityScript };

const script =
  `(function(w,d){if(w.__ouroInputModalityScript)return;w.__ouroInputModalityScript=true;` +
  `var k="|Tab|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Home|End|PageUp|PageDown|";` +
  `d.addEventListener("keydown",function(e){if(k.indexOf("|"+e.key+"|")!==-1)d.documentElement.toggleAttribute("data-ouro-input-seen",true)},true);` +
  `d.addEventListener("pointerdown",function(){if(!d.documentElement.hasAttribute("data-ouro-modality"))d.documentElement.removeAttribute("data-ouro-input-seen")},true)})` +
  `(window,document)`;

/**
 * The parser-run inline script that makes the first keyboard focus ring visible on server-rendered Ouro controls before
 * the app's scripts load. It writes only `data-ouro-input-seen` on `<html>`, setting it after a key that can move focus
 * and clearing it after a pointer press until the runtime takes over. Put it in `<head>` before the page markup as a
 * classic, blocking script; focus set by a script or `autoFocus` stays quiet until keyboard input.
 *
 * @group App setup
 * @see https://ui.ouroboros.bot/docs/guides/installing
 * @example
 * <html lang="en" suppressHydrationWarning>
 *   <head><script dangerouslySetInnerHTML={{ __html: inputModalityScript() }} /></head>
 *   <body>{children}</body>
 * </html>
 * @claim "the first keyboard focus ring visible on server-rendered Ouro controls before the app's scripts load" registry/ouro/lib/ouro/input-modality-script.test.tsx verify:testExists(registry/ouro/lib/ouro/input-modality-script.test.tsx::shows keyboard focus from server markup before hydration, keeps it through hydration, and leaves startup focus quiet)
 * @claim "It writes only `data-ouro-input-seen` on `<html>`" registry/ouro/lib/ouro/input-modality-script.test.tsx verify:testExists(registry/ouro/lib/ouro/input-modality-script.test.tsx::shows keyboard focus from server markup before hydration, keeps it through hydration, and leaves startup focus quiet)
 */
function inputModalityScript(): string {
  return script;
}
