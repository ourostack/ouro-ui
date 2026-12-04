// Where the "Ouro Text" face could not load (Chromium cannot adjust a system font), its metrics are unadjusted and
// an input's text sits half a pixel low, so the page pulls it up with a bottom padding. Added once the fonts settle, so hydration is untouched.
const addNudge = (): void => {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync('@layer base { input:not([type="checkbox"], [type="radio"], [type="range"], [type="file"], [type="color"]) { padding-bottom: 1px; } }');
  document.adoptedStyleSheets.push(sheet);
};
const detectFace = (): void => {
  if (!getComputedStyle(document.body).fontFamily.includes("Ouro Text")) return;
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return;
  context.font = '40px "Ouro Text", monospace';
  const adjusted = context.measureText("mmmmiiii").width;
  context.font = "40px monospace";
  if (adjusted === context.measureText("mmmmiiii").width) addNudge();
};
const settle = (): void => void document.fonts?.load('14px "Ouro Text"').then(detectFace, detectFace);
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", settle, { once: true });
else settle();
export {};
