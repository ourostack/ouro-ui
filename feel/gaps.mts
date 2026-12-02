/** A picture's pixels, four channels each, row by row. */
export interface Pixels {
  data: Uint8Array;
  width: number;
  height: number;
}
/** A box of device pixels. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Counts the pixels of `crop` in `a` that `b` cannot explain, and the pixels of `cropB` in `b` that `a` cannot. A pixel is
 * explained when each of its channels lies, within `tolerance` out of 255, between the lowest and highest of that channel among
 * the other picture's pixel at the same place and its eight neighbours. An edge that sits up to one device pixel off, and the
 * antialiased band along a curve, are explained; background showing inside the other's edge, a line one pixel wide across a fill,
 * or an edge two pixels off are not, so what is counted is what a person can see.
 */
export function gaps(a: Pixels, b: Pixels, crop: Box, cropB: Box, tolerance: number): number {
  return unexplained(a, b, crop, cropB, tolerance) + unexplained(b, a, cropB, crop, tolerance);
}

function unexplained(a: Pixels, b: Pixels, crop: Box, cropB: Box, tolerance: number): number {
  let count = 0;
  const dx = cropB.x - crop.x, dy = cropB.y - crop.y;
  for (let y = crop.y; y < crop.y + crop.height; y++) {
    for (let x = crop.x; x < crop.x + crop.width; x++) {
      const bx = x + dx, by = y + dy;
      if (x < 0 || y < 0 || x >= a.width || y >= a.height) continue;
      if (bx < 0 || by < 0 || bx >= b.width || by >= b.height) {
        count++;
        continue;
      }
      const i = (y * a.width + x) * 4;
      const low = [255, 255, 255], high = [0, 0, 0];
      for (let ny = Math.max(0, by - 1); ny <= Math.min(b.height - 1, by + 1); ny++) {
        for (let nx = Math.max(0, bx - 1); nx <= Math.min(b.width - 1, bx + 1); nx++) {
          const j = (ny * b.width + nx) * 4;
          for (let c = 0; c < 3; c++) {
            low[c] = Math.min(low[c]!, b.data[j + c]!);
            high[c] = Math.max(high[c]!, b.data[j + c]!);
          }
        }
      }
      for (let c = 0; c < 3; c++) {
        if (a.data[i + c]! < low[c]! - tolerance || a.data[i + c]! > high[c]! + tolerance) {
          count++;
          break;
        }
      }
    }
  }
  return count;
}
