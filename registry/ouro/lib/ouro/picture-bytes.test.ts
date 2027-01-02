import { describe, expect, it } from "vitest";
import { pictures, plainPng } from "@/registry/ouro/lib/ouro/testing/pictures";
import { checkPicture, MOST_PICTURE_SIDE } from "./picture-bytes";

const joined = (...parts: Uint8Array[]): Uint8Array => new Uint8Array(parts.flatMap((part) => [...part]));
const text = (value: string): Uint8Array => new TextEncoder().encode(value);

describe("checkPicture", () => {
  it("knows each kind by its bytes, and which ones move", async () => {
    expect(checkPicture(await plainPng("red"))).toEqual({ type: "image/png", animated: false });
    expect(Object.fromEntries(Object.entries(pictures).map(([name, bytes]) => [name, checkPicture(bytes)]))).toEqual({
      turnedJpeg: { type: "image/jpeg", animated: false },
      thumbnailJpeg: { type: "image/jpeg", animated: false },
      progressiveJpeg: { type: "image/jpeg", animated: false },
      lossyWebp: { type: "image/webp", animated: false },
      losslessWebp: { type: "image/webp", animated: false },
      wideWebp: null,
      tallLossyWebp: null,
      movingWebp: { type: "image/webp", animated: true },
      movingPng: { type: "image/png", animated: true },
    });
  });

  it("refuses a picture cut short anywhere, and ignores what comes after its end", async () => {
    const whole = { png: await plainPng("red"), movingPng: pictures.movingPng, jpeg: pictures.turnedJpeg, thumbnail: pictures.thumbnailJpeg, progressive: pictures.progressiveJpeg, lossy: pictures.lossyWebp, lossless: pictures.losslessWebp, movingWebp: pictures.movingWebp };
    for (const [name, bytes] of Object.entries(whole)) {
      const taken = Array.from({ length: bytes.length }, (_, length) => length).filter((length) => checkPicture(bytes.slice(0, length)) !== null);
      expect(taken, name).toEqual([]);
      expect(checkPicture(joined(bytes, text("more"))), name).toEqual(checkPicture(bytes));
      expect(checkPicture(bytes), name).not.toBeNull();
    }
  });

  it("takes a side of 1024 pixels and refuses one of 1025", async () => {
    expect(MOST_PICTURE_SIDE).toBe(1024);
    const still = { type: "image/png", animated: false };
    expect(checkPicture(await plainPng("red", 1024, 1))).toEqual(still);
    expect(checkPicture(await plainPng("red", 1, 1024))).toEqual(still);
    expect(checkPicture(await plainPng("red", 1025, 1))).toBeNull();
    expect(checkPicture(await plainPng("red", 1, 1025))).toBeNull();
    // Each kind keeps its size in its own place, so set the size in each one's own bytes.
    const sized = (bytes: Uint8Array, at: number, ...size: number[]) => {
      const changed = bytes.slice();
      changed.set(size, at);
      return checkPicture(changed) !== null;
    };
    const frame = pictures.turnedJpeg.findIndex((byte, at, all) => byte === 0xff && all[at + 1] === 0xc0) + 5;
    expect([sized(pictures.turnedJpeg, frame, 4, 0, 4, 0), sized(pictures.turnedJpeg, frame, 4, 1, 0, 9), sized(pictures.turnedJpeg, frame, 0, 9, 4, 1)]).toEqual([true, false, false]);
    expect([sized(pictures.lossyWebp, 26, 0, 4, 0, 4), sized(pictures.lossyWebp, 26, 1, 4, 9, 0), sized(pictures.lossyWebp, 26, 9, 0, 1, 4), sized(pictures.lossyWebp, 26, 9, 0x40, 9, 0x80)]).toEqual([true, false, false, true]);
    // Sizes are kept less one: 14 bits each in a lossless file, 24 in an extended one.
    const bits = (width: number, height: number) => [...new Uint8Array(new Uint32Array([(width - 1) | ((height - 1) << 14)]).buffer)];
    expect([sized(pictures.losslessWebp, 21, ...bits(1024, 1024)), sized(pictures.losslessWebp, 21, ...bits(1025, 9)), sized(pictures.losslessWebp, 21, ...bits(9, 1025))]).toEqual([true, false, false]);
    expect([sized(pictures.movingWebp, 24, 255, 3, 0, 255, 3, 0), sized(pictures.movingWebp, 24, 0, 4, 0, 9, 0, 0), sized(pictures.movingWebp, 24, 9, 0, 0, 0, 4, 0), sized(pictures.movingWebp, 24, 9, 0, 1, 9, 0, 0)]).toEqual([true, false, false, false]);
  });

  it("refuses a PNG with a changed byte, a wrong checksum or no picture in it", async () => {
    const png = await plainPng("red");
    const start = new TextDecoder("latin1").decode(png).indexOf("IDAT") - 4;
    const length = new DataView(png.buffer).getUint32(start);
    for (const at of [20, start + 12, start + 8 + length]) {
      const changed = png.slice();
      changed[at]! ^= 1;
      expect(checkPicture(changed), `byte ${at}`).toBeNull();
    }
    const end = new TextDecoder("latin1").decode(png).lastIndexOf("IEND") - 4;
    expect(checkPicture(joined(png.slice(0, start), png.slice(end)))).toBeNull();
  });

  it("refuses a JPEG that gives a second size after its picture, since browsers draw the first", () => {
    const second = [0xff, 0xc0, 0, 7, 8, 0, 10, 0, 10];
    for (const jpeg of [pictures.turnedJpeg, pictures.progressiveJpeg]) {
      expect(checkPicture(joined(jpeg.slice(0, -2), new Uint8Array([...second, 0xff, 0xd9])))).toBeNull();
    }
  });

  it("knows an extended WebP that doesn't move from one that does", () => {
    const still = pictures.movingWebp.slice();
    still[20]! &= ~2;
    expect(checkPicture(still)).toEqual({ type: "image/webp", animated: false });
  });

  it("refuses anything else, whatever the file is called", () => {
    const riff = pictures.losslessWebp.slice();
    riff.set(text("WAVE"), 8);
    const unknown = pictures.movingWebp.slice();
    unknown.set(text("ABCD"), 12);
    const notRiff = pictures.movingWebp.slice();
    notRiff.set(text("ABCD"), 0);
    const halfPng = pictures.movingPng.slice();
    halfPng[7] = 0;
    const otherHalfPng = pictures.movingPng.slice();
    otherHalfPng[0] = 0;
    // A whole JPEG has to draw something, and every part of it starts with FF.
    const empty = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const unsized = new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2, 1, 0xff, 0xd9]);
    const undrawn = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 7, 8, 0, 1, 0, 1, 0xff, 0xd9]);
    const stray = pictures.turnedJpeg.slice();
    stray[2] = 0;
    for (const bytes of [new Uint8Array(), text("<svg xmlns='http://www.w3.org/2000/svg'/>"), text("GIF89a and the rest of it"), riff, unknown, notRiff, halfPng, otherHalfPng, empty, unsized, undrawn, stray]) {
      expect(checkPicture(bytes)).toBeNull();
    }
  });

  it("reads a JPEG with padding before a marker, a plain FF and a restart in its scan, and a view into a larger buffer", () => {
    const frame = [0xff, 0xff, 0xff, 0xc2, 0, 7, 8, 0, 1, 0, 1];
    const jpeg = (...scan: number[]) => new Uint8Array([0xff, 0xd8, ...frame, 0xff, 0xda, 0, 2, ...scan, 0xff, 0xd9]);
    const still = { type: "image/jpeg", animated: false };
    expect(checkPicture(jpeg(1, 0xff, 0, 0xff, 0xd0, 2, 0xff, 0xd7, 3))).toEqual(still);
    // A table between scans is no size, though its marker is next to the frames'.
    for (const table of [0xc4, 0xc8, 0xcc]) expect(checkPicture(jpeg(1, 0xff, table, 0, 7, 8, 9, 9, 9, 9, 0xff, 0xda, 0, 2, 1))).toEqual(still);
    expect(checkPicture(joined(text("abc"), jpeg(1)).subarray(3))).toEqual(still);
  });
});
