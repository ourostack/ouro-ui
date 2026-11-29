from pathlib import Path

from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parent.parent
CAPTURES = ROOT / ".tmp/agent-change-screen-final-v5"


def image(path):
    return Image.open(path).convert("RGB")


def contrast(a, b):
    def luminance(rgb):
        linear = []
        for value in rgb:
            value /= 255
            linear.append(
                value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4
            )
        return sum(weight * value for weight, value in zip((0.2126, 0.7152, 0.0722), linear))

    low, high = sorted((luminance(a), luminance(b)))
    return (high + 0.05) / (low + 0.05)


samples = [
    ("proposal light off", CAPTURES / "captures/proposal-phone-light.png", (630, 364), (670, 364)),
    ("proposal dark off", CAPTURES / "captures/proposal-desktop-dark.png", (1040, 320), (1080, 320)),
    ("undone light off", CAPTURES / "settled/story-phone-light-undone.png", (630, 212), (670, 212)),
    ("journey dark on", CAPTURES / "captures/journey-phone-dark-open.png", (665, 840), (625, 840)),
    ("docs dark on", CAPTURES / "captures/docs-desktop-dark-changed.png", (1390, 736), (1355, 736)),
    ("Raycast on", ROOT / ".tmp/agent-change-proof/reference-raycast-settings.png", (1760, 880), (1730, 880)),
]
for label, path, thumb, track in samples:
    capture = image(path)
    a, b = capture.getpixel(thumb), capture.getpixel(track)
    print(f"{label} thumb/track: {contrast(a, b):.2f}:1 ({a}, {b})")

for label, path, edge, track in [
    ("proposal light off", CAPTURES / "captures/proposal-phone-light.png", (654, 364), (670, 364)),
    ("journey dark on", CAPTURES / "captures/journey-phone-dark-open.png", (645, 840), (625, 840)),
]:
    capture = image(path)
    a, b = capture.getpixel(edge), capture.getpixel(track)
    print(f"{label} sampled thumb edge/track: {contrast(a, b):.2f}:1 ({a}, {b})")


def heading(path):
    mask = image(path).crop((60, 60, 410, 135)).convert("L").point(lambda p: 255 if p < 70 else 0)
    return mask.histogram()[255], mask.getbbox()


for label, path in [
    ("proposal", CAPTURES / "captures/proposal-phone-light.png"),
    ("accepted", CAPTURES / "settled/accepted-phone-light.png"),
]:
    count, bbox = heading(path)
    print(f"{label} heading: {count} dark pixels, ink width {bbox[2] - bbox[0]} pixels")

before = image(CAPTURES / "captures/journey-phone-light-before.png").crop((20, 285, 760, 405))
opened = image(CAPTURES / "captures/journey-phone-light-open.png").crop((20, 285, 760, 405))
print("before/open input pixels identical:", ImageChops.difference(before, opened).getbbox() is None)

capture = image(CAPTURES / "captures/journey-phone-light-open.png")
for label, text_box, track_box in [
    ("Search", (85, 690, 455, 735), (600, 680, 700, 745)),
    ("Task alerts", (85, 818, 455, 863), (600, 808, 700, 873)),
]:
    text = capture.crop(text_box).convert("L").point(lambda p: 255 if p < 70 else 0).getbbox()
    track = capture.crop(track_box)
    ys = [
        y
        for y in range(track.height)
        for x in range(track.width)
        if track.getpixel((x, y)) == (0, 102, 204)
    ]
    text_center = text_box[1] + (text[1] + text[3] - 1) / 2
    track_center = track_box[1] + (min(ys) + max(ys)) / 2
    print(f"{label} label/track center difference: {abs(text_center - track_center):.1f} capture pixels")

contact = image(CAPTURES / "video-frames/transition-contact.png")


def thumb_mask(anchor):
    x, y = anchor
    part = contact.crop((x + 149, y + 199, x + 177, y + 221))
    result = set()
    for y in range(part.height):
        for x in range(part.width):
            r, g, b = part.getpixel((x, y))
            if 140 < r < 225 and g > 170 and b > 220 and b - r > 25:
                result.add((x, y))
    return result


off, first_on, final_on = map(thumb_mask, [(613, 4), (4, 435), (613, 435)])
print(f"frame 4 blue-thumb pixels: {len(off)}; frame 5: {len(first_on)}; frame 8: {len(final_on)}")
for dx in range(-1, 2):
    shifted = {(x + dx, y) for x, y in first_on}
    print(f"frame 5 to 8 thumb-mask overlap at shift {dx}: {len(shifted & final_on) / len(shifted | final_on):.3f}")

proposal = image(CAPTURES / "captures/proposal-phone-light.png")
background = proposal.getpixel((0, 0))
edge = [
    x
    for x in range(proposal.width)
    if max(abs(a - b) for a, b in zip(proposal.getpixel((x, 0)), background)) >= 20
]
print(f"proposal top-edge fragment: x={min(edge)}..{max(edge)}, {len(edge)} pixels")


def ink_left(capture, box, is_blue):
    part = capture.crop(box)
    xs = []
    for y in range(part.height):
        for x in range(part.width):
            r, g, b = part.getpixel((x, y))
            if is_blue:
                match = b > r * 1.35 and b > g * 1.1 and b > 130 and r < 130
            else:
                match = max(r, g, b) < 180
            if match:
                xs.append(x + box[0])
    return min(xs)


for label, path, text_box, action_box in [
    (
        "proposal",
        CAPTURES / "captures/proposal-phone-light.png",
        (50, 160, 610, 205),
        (50, 245, 250, 290),
    ),
    (
        "accepted",
        CAPTURES / "settled/accepted-phone-light.png",
        (50, 165, 650, 210),
        (50, 210, 250, 255),
    ),
    (
        "docs",
        CAPTURES / "captures/docs-phone-light-changed.png",
        (60, 590, 520, 635),
        (60, 640, 250, 690),
    ),
]:
    capture = image(path)
    text_x = ink_left(capture, text_box, False)
    action_x = ink_left(capture, action_box, True)
    print(f"{label} wrapped Dismiss ink is {action_x - text_x} capture pixels inside receipt ink")
