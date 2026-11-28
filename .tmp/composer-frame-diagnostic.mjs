import { readFileSync, writeFileSync } from "node:fs";

const file = "/tmp/ouro-app/e2e/ouro/composer.spec.ts";
let source = readFileSync(file, "utf8");
function replaceOnce(before, after) {
  const first = source.indexOf(before);
  if (first < 0 || source.indexOf(before, first + before.length) >= 0) throw new Error(`expected exactly one occurrence of ${before}`);
  source = source.replace(before, after);
}
replaceOnce(
  'const take = () => shots.splice(0).sort((a, b) => a.at - b.at).map((shot) => shot.data);',
  'const take = () => shots.splice(0).sort((a, b) => a.at - b.at);',
);
replaceOnce('const shots: { data: string; at: number }[] = [];', 'const shots: { data: string; at: number; received: number }[] = [];');
replaceOnce('shots.push({ data: event.data, at: event.metadata.timestamp ?? 0 });', 'shots.push({ data: event.data, at: event.metadata.timestamp ?? 0, received: Date.now() });');
replaceOnce('images: string[],', 'images: { data: string; at: number; received: number }[],');
replaceOnce('const rows: { top: number; height: number; runs: number }[] = [];', 'const rows: { top: number; height: number; runs: number; at: number; received: number }[] = [];');
replaceOnce('for (const data of images) {', 'for (const { data, at, received } of images) {');
replaceOnce('rows.push({ top, height: last - top + 1, runs: real.length });', 'rows.push({ top, height: last - top + 1, runs: real.length, at, received });');
replaceOnce(
  'recording = true;\n  try {',
  `recording = true;
  await page.evaluate(() => {
    const records: unknown[] = [];
    (window as typeof window & { __composerTrace: unknown[] }).__composerTrace = records;
    const record = () => {
      const element = document.querySelector<HTMLElement>('[data-ouro-part="frame"]');
      if (!element) return;
      const style = getComputedStyle(element);
      records.push({
        at: Date.now(), rect: element.getBoundingClientRect().toJSON(),
        moving: element.getAttribute("data-ouro-moving"), clip: style.clipPath,
        radius: style.borderTopLeftRadius, color: style.borderTopColor,
        gap: style.getPropertyValue("--ouro-composer-gap"), inset: style.getPropertyValue("--ouro-composer-inset"),
      });
      requestAnimationFrame(record);
    };
    requestAnimationFrame(record);
  });
  try {`,
);
replaceOnce(
  'check(shrink, tall, shortBox.height);\n    check(grow, shortBox.height, tall);',
  `try {
      check(shrink, tall, shortBox.height);
      check(grow, shortBox.height, tall);
    } catch (problem) {
      const { writeFile } = await import("node:fs/promises");
      const trace = await page.evaluate(() => (window as typeof window & { __composerTrace: unknown[] }).__composerTrace);
      await writeFile(test.info().outputPath("painted-frame-measures.json"),
        JSON.stringify({ box, shortBox, radius, shrinkBorder, growBorder, shrink, grow, trace }));
      for (const [direction, images] of [["shrink", shrinkImages], ["grow", growImages]] as const) {
        for (const [index, image] of images.entries()) {
          await writeFile(test.info().outputPath(\`\${direction}-\${index}.png\`), Buffer.from(image.data, "base64"));
        }
      }
      throw problem;
    }`,
);
writeFileSync(file, source);
