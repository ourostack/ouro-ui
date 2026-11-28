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
replaceOnce('images: string[],', 'images: { data: string; at: number }[],');
replaceOnce('const rows: { top: number; height: number; runs: number }[] = [];', 'const rows: { top: number; height: number; runs: number; at: number }[] = [];');
replaceOnce('for (const data of images) {', 'for (const { data, at } of images) {');
replaceOnce('rows.push({ top, height: last - top + 1, runs: real.length });', 'rows.push({ top, height: last - top + 1, runs: real.length, at });');
replaceOnce(
  'check(shrink, tall, shortBox.height);\n    check(grow, shortBox.height, tall);',
  `try {
      check(shrink, tall, shortBox.height);
      check(grow, shortBox.height, tall);
    } catch (problem) {
      await test.info().attach("painted-frame-measures", {
        body: JSON.stringify({ box, shortBox, radius, shrinkBorder, growBorder, shrink, grow }),
        contentType: "application/json",
      });
      for (const [direction, images] of [["shrink", shrinkImages], ["grow", growImages]] as const) {
        for (const [index, image] of images.entries()) {
          await test.info().attach(\`\${direction}-\${index}-\${image.at}\`, {
            body: Buffer.from(image.data, "base64"),
            contentType: "image/png",
          });
        }
      }
      throw problem;
    }`,
);
writeFileSync(file, source);
