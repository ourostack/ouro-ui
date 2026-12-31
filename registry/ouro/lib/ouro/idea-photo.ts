export { ideaPhoto };

const longest = 1600;

/**
 * A picture drawn again as a plain JPEG, at most 1600 pixels on its long side. Only the pixels are kept, so the place,
 * date and camera a phone writes into a photo don't go with it. It rejects when the file isn't a picture this browser
 * can open.
 *
 * Internal: `IdeasBoard` uses it; apps don't need to.
 *
 * @example
 * ideas.setPhoto(await ideaPhoto(file));
 * @claim "at most 1600 pixels on its long side" registry/ouro/lib/ouro/idea-photo.test.ts verify:testExists(registry/ouro/lib/ouro/idea-photo.test.ts::ideaPhoto > draws a picture again as a JPEG, at most 1600 pixels on its long side)
 */
async function ideaPhoto(file: Blob): Promise<Blob> {
  const picture = await createImageBitmap(file);
  const scale = Math.min(1, longest / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const context = canvas.getContext("2d")!;
  // A JPEG has no clear pixels, and they would come out black.
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return new Promise((resolve, reject) => {
    const done = (photo: Blob | null) =>
      // Stryker disable next-line StringLiteral: a canvas this size always encodes, so nobody meets this error.
      photo ? resolve(photo) : /* istanbul ignore next @preserve -- a canvas this size always encodes */ reject(new Error("The picture didn't encode."));
    canvas.toBlob(done, "image/jpeg", 0.8);
  });
}
