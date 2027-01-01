import { describe, expect, it, vi } from "vitest";
import { ideaPhoto } from "@/registry/ouro/lib/ouro/idea-photo";

async function picture(width: number, height: number, color?: string): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  if (color) {
    context.fillStyle = color;
    context.fillRect(0, 0, width, height);
  }
  return new Promise<Blob>((resolve) => canvas.toBlob((result) => resolve(result!), "image/png"));
}

async function look(photo: Blob) {
  const image = await createImageBitmap(photo);
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d")!;
  context.drawImage(image, 0, 0);
  return { size: [image.width, image.height], middle: [...context.getImageData(image.width >> 1, image.height >> 1, 1, 1).data] };
}

describe("ideaPhoto", () => {
  it("draws a picture again as a JPEG, at most 1600 pixels on its long side", async () => {
    const wide = await ideaPhoto(await picture(3200, 1000, "blue"));
    expect(wide.type).toBe("image/jpeg");
    expect((await look(wide)).size).toEqual([1600, 500]);
    expect((await look(await ideaPhoto(await picture(1000, 3200, "blue")))).size).toEqual([500, 1600]);
  });

  it("never makes a small picture bigger, or a thin one vanish", async () => {
    expect((await look(await ideaPhoto(await picture(30, 20, "blue")))).size).toEqual([30, 20]);
    expect((await look(await ideaPhoto(await picture(4000, 1, "blue")))).size).toEqual([1600, 1]);
    expect((await look(await ideaPhoto(await picture(1, 4000, "blue")))).size).toEqual([1, 1600]);
  });

  it("keeps the colours, with white where the picture was clear", async () => {
    const { middle } = await look(await ideaPhoto(await picture(20, 20, "rgb(200, 30, 40)")));
    expect(middle[0]).toBeGreaterThan(180);
    expect(middle[2]).toBeLessThan(70);
    expect((await look(await ideaPhoto(await picture(20, 20)))).middle).toEqual([255, 255, 255, 255]);
  });

  it("leaves out everything the file says beside its pixels", async () => {
    const jpeg = new Uint8Array(await (await ideaPhoto(await picture(20, 20, "blue"))).arrayBuffer());
    // An APP1 segment with a place and a camera in it, as a phone writes one.
    const secret = new TextEncoder().encode("Exif\0\0GPS 51.5 Canon");
    const segment = [0xff, 0xe1, 0, secret.length + 2, ...secret];
    const photo = new Blob([new Uint8Array([...jpeg.slice(0, 2), ...segment, ...jpeg.slice(2)])], { type: "image/jpeg" });
    expect(await photo.text()).toContain("GPS 51.5");
    const clean = await (await ideaPhoto(photo)).text();
    expect(clean).not.toMatch(/Exif|GPS|Canon/);
  });

  it("lets go of the picture it opened", async () => {
    const closed = vi.spyOn(ImageBitmap.prototype, "close");
    try {
      await ideaPhoto(await picture(20, 20, "blue"));
      expect(closed).toHaveBeenCalledTimes(1);
    } finally {
      closed.mockRestore();
    }
  });

  it("rejects a file that is no picture", async () => {
    await expect(ideaPhoto(new Blob(["words"], { type: "image/png" }))).rejects.toThrow();
  });
});
