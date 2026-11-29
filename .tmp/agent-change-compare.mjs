import { mkdir } from "node:fs/promises";
import sharp from "sharp";

const output = process.argv[2];
if (!output) throw new Error("Pass the downloaded capture directory");
await mkdir(output, { recursive: true });

async function sideBySide(name, left, right, labels, dark = false) {
  const width = 700;
  const background = dark ? "#161616" : "#ffffff";
  const color = dark ? "#ffffff" : "#111111";
  const images = await Promise.all([left, right].map((path) =>
    sharp(path).resize({ width }).png().toBuffer(),
  ));
  const dimensions = await Promise.all(images.map((image) => sharp(image).metadata()));
  const height = Math.max(...dimensions.map((image) => image.height ?? 0));
  const text = Buffer.from(`<svg width="${width * 2 + 72}" height="40" xmlns="http://www.w3.org/2000/svg"><text x="24" y="28" font-family="sans-serif" font-size="20" fill="${color}">${labels[0]}</text><text x="${width + 48}" y="28" font-family="sans-serif" font-size="20" fill="${color}">${labels[1]}</text></svg>`);
  await sharp({ create: { width: width * 2 + 72, height: height + 64, channels: 4, background } })
    .composite([
      { input: text, left: 0, top: 0 },
      { input: images[0], left: 24, top: 40 },
      { input: images[1], left: width + 48, top: 40 },
    ])
    .png()
    .toFile(`${output}/${name}.png`);
}

await sideBySide("compare-phone-apple", `${output}/docs-phone-light-pane.png`, ".tmp/agent-change-proof/reference-apple-settings.png", ["Ouro UI settings pane", "Apple Settings reference"]);
const raycastSettings = await sharp(".tmp/agent-change-proof/reference-raycast-settings.png")
  .extract({ left: 750, top: 250, width: 1080, height: 800 })
  .png()
  .toBuffer();
await sideBySide("compare-desktop-raycast", `${output}/docs-desktop-dark-pane.png`, raycastSettings, ["Ouro UI settings pane", "Raycast controls (cropped)"], true);
await sideBySide("compare-last-journey", ".tmp/agent-change-capture-46305010577/journey-phone-light-open.png", `${output}/journey-phone-light-open.png`, ["Previous capture", "Current capture"]);
await sideBySide("compare-last-docs", ".tmp/agent-change-capture-46305010577/docs-phone-light-pane.png", `${output}/docs-phone-light-pane.png`, ["Previous docs pane", "Current docs pane"]);
await sideBySide("compare-last-docs-dark", ".tmp/agent-change-capture-46305010577/docs-phone-dark-pane.png", `${output}/docs-phone-dark-pane.png`, ["Previous docs pane", "Current docs pane"], true);
