// The start screen's sample pictures (M10-24): each sample's reviewed golden image (M1-24), the
// 960 x 600 canvas it was shot on, reduced to 320 x 200 (the card's 160 x 100 at twice the pixel
// density) by averaging each 3 x 3 block, and written as an RGB PNG at full compression. A
// golden is about 100 KB; its thumbnail is well under the 40 KB a cold start screen can wait
// for (M10-24's acceptance).
import { PNG } from 'pngjs';

/** How many golden pixels make one thumbnail pixel each way. */
export const THUMBNAIL_FACTOR = 3;

export function thumbnail(golden: Uint8Array): Buffer {
  const src = PNG.sync.read(Buffer.from(golden));
  const k = THUMBNAIL_FACTOR;
  const width = Math.floor(src.width / k);
  const height = Math.floor(src.height / k);
  const out = new PNG({ width, height, colorType: 2, inputHasAlpha: false });
  const data = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let dy = 0; dy < k; dy++)
          for (let dx = 0; dx < k; dx++)
            sum += src.data[((y * k + dy) * src.width + x * k + dx) * 4 + c]!;
        data[(y * width + x) * 3 + c] = Math.round(sum / (k * k));
      }
    }
  }
  out.data = data;
  return PNG.sync.write(out, { colorType: 2, inputHasAlpha: false, deflateLevel: 9 });
}
