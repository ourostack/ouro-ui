export { checkPicture, MOST_PICTURE_SIDE };

/** The widest and tallest a picture from an app's files may be, in pixels. */
const MOST_PICTURE_SIDE = 1024;

type Kind = { type: "image/png" | "image/jpeg" | "image/webp"; animated: boolean };
type Found = Kind & { width: number; height: number };

const word = (data: DataView, at: number): string => String.fromCharCode(data.getUint8(at), data.getUint8(at + 1), data.getUint8(at + 2), data.getUint8(at + 3));
const uint24 = (data: DataView, at: number): number => data.getUint16(at, true) + data.getUint8(at + 2) * 0x10000;

/** https://www.w3.org/TR/png-3/#D-CRCAppendix */
function checksum(data: DataView, from: number, to: number): number {
  let sum = 0xffffffff;
  for (let at = from; at < to; at += 1) {
    sum ^= data.getUint8(at);
    for (let bit = 0; bit < 8; bit += 1) sum = sum & 1 ? (sum >>> 1) ^ 0xedb88320 : sum >>> 1;
  }
  return ~sum >>> 0;
}

/**
 * Browsers can draw a damaged or empty PNG, so this refuses both.
 *
 * https://www.w3.org/TR/png-3/#5Chunk-layout
 */
function readPng(data: DataView): Found | null {
  let animated = false;
  let drawn = false;
  for (let at = 8; ; ) {
    const length = data.getUint32(at);
    const name = word(data, at + 4);
    // The chunk's checksum is its last four bytes. Reading it first says the chunk is all here.
    if (data.getUint32(at + 8 + length) !== checksum(data, at + 4, at + 8 + length)) return null;
    if (name === "IDAT") drawn = true;
    if (name === "acTL") animated = true;
    if (name === "IEND") return drawn ? { type: "image/png", animated, width: data.getUint32(16), height: data.getUint32(20) } : null;
    at += length + 12;
  }
}

/**
 * Goes from segment to segment, so the end of a thumbnail kept inside one isn't taken for the picture's own.
 *
 * https://www.w3.org/Graphics/JPEG/itu-t81.pdf, annex B
 */
function readJpeg(data: DataView): Found | null {
  let size: { width: number; height: number } | null = null;
  let drawn = false;
  for (let at = 2; ; ) {
    if (data.getUint8(at) !== 0xff) return null;
    const marker = data.getUint8(at + 1);
    // Any number of these may come before a marker.
    if (marker === 0xff) { at += 1; continue; }
    if (marker === 0xd9) return drawn && size ? { type: "image/jpeg", animated: false, ...size } : null;
    // C0 to CF start a frame, except the three that hold tables.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      // Browsers draw the first frame, so a second one could only give a false size.
      if (size) return null;
      size = { height: data.getUint16(at + 5), width: data.getUint16(at + 7) };
    }
    at += 2 + data.getUint16(at + 2);
    if (marker !== 0xda) continue;
    drawn = true;
    // In a scan, a 0 after FF means a plain FF, and D0 to D7 only restart the decoder.
    while (data.getUint8(at) !== 0xff || data.getUint8(at + 1) === 0 || (data.getUint8(at + 1) >= 0xd0 && data.getUint8(at + 1) <= 0xd7)) at += 1;
  }
}

/** https://developers.google.com/speed/webp/docs/riff_container */
function readWebp(data: DataView): Found | null {
  if (data.byteLength < data.getUint32(4, true) + 8) return null;
  const type = "image/webp";
  switch (word(data, 12)) {
    case "VP8 ": return { type, animated: false, width: data.getUint16(26, true) & 0x3fff, height: data.getUint16(28, true) & 0x3fff };
    case "VP8L": {
      const bits = data.getUint32(21, true);
      return { type, animated: false, width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    case "VP8X": return { type, animated: (data.getUint8(20) & 2) !== 0, width: uint24(data, 24) + 1, height: uint24(data, 27) + 1 };
    default: return null;
  }
}

/**
 * What kind of picture these bytes are, from the bytes alone. Null when they aren't a PNG, JPEG or WebP, when some of the
 * picture is missing, when a PNG's checksums are wrong, or when a side is over
 * `MOST_PICTURE_SIDE`. Whatever comes after the picture's end is ignored.
 *
 * @internal
 */
function checkPicture(bytes: Uint8Array): Kind | null {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    const found = data.getUint32(0) === 0x89504e47 && data.getUint32(4) === 0x0d0a1a0a ? readPng(data)
      : data.getUint16(0) === 0xffd8 ? readJpeg(data)
      : word(data, 0) === "RIFF" && word(data, 8) === "WEBP" ? readWebp(data)
      : null;
    return found && found.width <= MOST_PICTURE_SIDE && found.height <= MOST_PICTURE_SIDE ? { type: found.type, animated: found.animated } : null;
  } catch {
    // It read past the end, so the file is cut short.
    return null;
  }
}
