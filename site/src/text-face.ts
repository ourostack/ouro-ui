// Where the "Ouro Text" face could not load (Chromium cannot adjust a system font), its metrics are unadjusted and
// ouro-base nudges inputs' text up half a pixel; the mark says so. Written once the fonts settle, so hydration is untouched.
const detectFace = (): void => {
  const root = document.documentElement;
  if (!getComputedStyle(document.body).fontFamily.includes("Ouro Text")) return;
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return;
  context.font = '40px "Ouro Text", monospace';
  const adjusted = context.measureText("mmmmiiii").width;
  context.font = "40px monospace";
  if (adjusted === context.measureText("mmmmiiii").width) root.setAttribute("data-ouro-text-face", "fallback");
};
const settle = (): void => void document.fonts?.load('14px "Ouro Text"').then(detectFace, detectFace);
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", settle, { once: true });
else settle();
export {};
