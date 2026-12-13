export { themePresetScript, THEME_PRESET_DEFAULTS };
export type { ThemePresetOptions };

// Plain values with no hooks and no imports, so both Server Components (Next.js's root layout)
// and Vite's tsconfig.node.json (which has no @/ alias) can import themePresetScript directly;
// lib/ouro/theme-preset.ts holds the hook.

/** Where the chosen look is kept, and which looks there are. */
interface ThemePresetOptions {
  /** The `localStorage` key that keeps the choice. @default "ouro-theme-preset" */
  storageKey?: string | undefined;
  /** The look before a person chooses one; the first of `presets` unless set. */
  defaultPreset?: string | undefined;
}

/** @internal The key `useThemePreset` and `themePresetScript` share. */
const THEME_PRESET_DEFAULTS: { readonly storageKey: string } = { storageKey: "ouro-theme-preset" };

const THEME_COLOR_SNIPPET = `;(function(){function u(){var h=document.head;if(!h||typeof getComputedStyle!=="function")return;var c=getComputedStyle(document.documentElement).getPropertyValue("--background").trim();var g="";if(c){var p=document.createElement("span");p.style.backgroundColor="var(--background)";h.appendChild(p);g=getComputedStyle(p).backgroundColor;p.remove()}else if(document.body){g=getComputedStyle(document.body).backgroundColor}if(!g||g==="transparent"||g==="rgba(0, 0, 0, 0)"||g.indexOf("var(")>=0)return;try{var v=document.createElement("canvas");v.width=v.height=1;var x=v.getContext("2d");if(x){x.fillStyle="rgba(0,0,0,0)";x.fillStyle=g;x.fillRect(0,0,1,1);var d=x.getImageData(0,0,1,1).data;if(!d[3])return;g="#"+((1<<24)+(d[0]<<16)+(d[1]<<8)+d[2]).toString(16).slice(1)}}catch(e){}var m=h.querySelector('meta[name="theme-color"][data-ouro-theme-color]');if(!m){m=document.createElement("meta");m.name="theme-color";m.setAttribute("data-ouro-theme-color","");h.appendChild(m)}var a=h.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<a.length;i++)if(a[i]!==m)a[i].setAttribute("media","not all");m.content=g}u();if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",u,{once:true})})()`;

/**
 * The script that sets the page's look before it paints, so a reload does not flash the
 * default look first. It reads the choice `ThemePicker` keeps in `localStorage`, sets it as
 * `data-theme` on `<html>`, the attribute a preset's CSS keys on (`[data-theme="abyss"]`), and
 * syncs `<meta name="theme-color" data-ouro-theme-color>` to `--background` once styles resolve.
 * A stored name that is not in `presets` is ignored. Put it in `<head>` as an inline script,
 * with the same options as the picker, and add `suppressHydrationWarning` to `<html>`. It is
 * plain text, so a Server Component can call it.
 *
 * Use `colorSchemeScript` for light and dark, which this does not touch.
 *
 * @group App setup
 * @see https://ui.ouroboros.bot/docs/theme-picker
 * @example
 * <html lang="en" suppressHydrationWarning>
 *   <head>
 *     <script dangerouslySetInnerHTML={{ __html: themePresetScript(["pearl", "abyss"]) }} />
 *   </head>
 * </html>
 * @claim "A stored name that is not in" registry/ouro/lib/ouro/theme-preset-script.test.ts verify:testExists(registry/ouro/lib/ouro/theme-preset-script.test.ts::themePresetScript > ignores a kept name that is not one of the presets)
 */
function themePresetScript(presets: readonly string[], options: ThemePresetOptions = {}): string {
  const key = JSON.stringify(options.storageKey ?? THEME_PRESET_DEFAULTS.storageKey);
  const names = JSON.stringify(presets);
  const fallback = JSON.stringify(options.defaultPreset ?? presets[0] ?? "");
  return (
    `(function(){var s,n=${names};try{s=localStorage.getItem(${key})}catch(e){}` +
    `if(!s||n.indexOf(s)<0)s=${fallback};` +
    `if(s)document.documentElement.setAttribute("data-theme",s)})()` +
    THEME_COLOR_SNIPPET
  );
}
