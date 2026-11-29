from io import BytesIO
import json
from pathlib import Path
import struct
import subprocess

from PIL import Image, ImageChops, ImageStat


ROOT = Path(__file__).resolve().parent.parent
PROOF = ROOT / ".tmp/agent-change-proof-final"


def screenshot(name):
    return Image.open(PROOF / name).convert("RGB")


normal = screenshot("journey-phone-light-open.png")
reduced = screenshot("journey-phone-light-reduced.png")
print("Completed normal and reduced captures are identical:", ImageChops.difference(normal, reduced).getbbox() is None)

desktop = screenshot("journey-desktop-light-open.png")
label = [
    x for y in range(898, 940) for x in range(1320, 2000)
    if max(desktop.getpixel((x, y))) < 125
]
toggle = [
    x for y in range(898, 940) for x in range(2200, 2460)
    if (lambda p: p[0] < 50 and 65 < p[1] < 180 and p[2] > 175)(desktop.getpixel((x, y)))
]
print("Desktop target label-to-toggle gap, CSS pixels:", (min(toggle) - max(label)) / 2)

reference = screenshot("compare-last-journey.png")
for name, x_range in [("Previous", (520, 650)), ("Current", (1240, 1380))]:
    spans = []
    start = None
    for y in range(600, 1500):
        blue = sum(
            1 for x in range(*x_range)
            if (lambda p: p[0] < 50 and 65 < p[1] < 180 and p[2] > 175)(reference.getpixel((x, y)))
        )
        if blue >= 5 and start is None:
            start = y
        elif blue < 5 and start is not None:
            if y - start >= 15:
                spans.append((start, y))
            start = None
    print(f"{name} reference, visible blue switches:", len(spans))

trace = json.loads((PROOF / "journey-motion.json").read_text())
first_visible = next(row["time"] for row in trace if row["visible"])
first_checked = next(row["time"] for row in trace if row["checked"] == "true")
print("Separate trace, first visible to checked, milliseconds:", round(first_checked - first_visible, 1))

ffmpeg = Path.home() / "Library/Caches/ms-playwright/ffmpeg-1013/ffmpeg-mac"
if ffmpeg.exists():
    movie = next(PROOF.glob("*.webm"))
    data = subprocess.run(
        [str(ffmpeg), "-v", "error", "-i", str(movie), "-t", "2.44", "-f", "image2", "-vcodec", "png", "-update", "1", "pipe:1"],
        capture_output=True,
        check=True,
    ).stdout
    position = 0
    frame = 0
    previous = None
    settled = None
    changed = None
    while position < len(data):
        start = position
        assert data[position:position + 8] == b"\x89PNG\r\n\x1a\n"
        position += 8
        while True:
            size = struct.unpack(">I", data[position:position + 4])[0]
            kind = data[position + 4:position + 8]
            position += size + 12
            if kind == b"IEND":
                break
        image = Image.open(BytesIO(data[start:position])).convert("RGB")
        region = image.crop((40, 340, 348, 748))
        difference = None if previous is None else sum(ImageStat.Stat(ImageChops.difference(region, previous)).mean) / 3
        previous = region
        dark = sum(1 for pixel in image.crop((52, 525, 140, 540)).get_flattened_data() if max(pixel) < 110)
        blue = sum(
            1 for r, g, b in image.crop((291, 519, 331, 544)).get_flattened_data()
            if r < 45 and 70 < g < 180 and b > 175
        )
        time = frame / 25
        if settled is None and time >= 1.2 and dark >= 190 and difference is not None and difference < 1:
            settled = time
        if settled is not None and dark >= 190 and blue > 200:
            changed = time
            break
        frame += 1
    print("Natural recording at 25 fps, settled and changed, seconds:", settled, changed)
    print("Natural recording, settled to changed, milliseconds:", round((changed - settled) * 1000))
else:
    print("Natural recording measurement skipped: Playwright ffmpeg is unavailable.")

for path in sorted(Path(__file__).parent.glob("*.png")):
    data = path.read_bytes()
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    position = 8
    chunks = []
    while position < len(data):
        size = struct.unpack(">I", data[position:position + 4])[0]
        kind = data[position + 4:position + 8].decode("ascii")
        chunks.append(kind)
        position += size + 12
        if kind == "IEND":
            break
    assert all(kind in {"IHDR", "IDAT", "IEND"} for kind in chunks), (path, chunks)
print("All review crops contain only PNG image data; no metadata chunks.")
