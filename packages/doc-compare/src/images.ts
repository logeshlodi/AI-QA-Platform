/**
 * Images (PNG), compared two ways:
 *   - pixels: how many pixels differ beyond pixelmatch's colour threshold, as a share of the picture,
 *     with a picture of the differences to attach to the report;
 *   - perception: structural similarity (SSIM) of the grey-scale pictures, 1 for the same picture.
 *     It forgives what a person does not notice (anti-aliasing, a one-pixel shift of a gradient) and
 *     catches what they do (a missing word, a moved block), so it suits charts and rendered pages.
 */
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

export interface ImageOptions {
  /** pixelmatch's per-pixel colour threshold, 0 to 1 (default 0.1). */
  threshold?: number;
  /** Largest share of differing pixels that still counts as equal (default 0: none). */
  maxDiffRatio?: number;
  /**
   * When set, the pictures are judged by perception instead of pixels: they must be at least this
   * similar (SSIM, 0 to 1), and maxDiffRatio is not used. The pixel figures are still reported.
   */
  minSimilarity?: number;
}

export interface ImageComparison {
  differences: string[];
  diffPixels: number;
  diffRatio: number;
  similarity: number;
  /** A PNG with the differing pixels in red, when the sizes match. */
  diffImage?: Buffer;
}

const decode = (png: Buffer | Uint8Array) => PNG.sync.read(Buffer.from(png));

/** Grey level of each pixel (Rec. 601 luma), 0 to 255. */
function grey(image: PNG): Float64Array {
  const out = new Float64Array(image.width * image.height);
  for (let i = 0; i < out.length; i++) {
    const p = i * 4;
    out[i] = 0.299 * image.data[p]! + 0.587 * image.data[p + 1]! + 0.114 * image.data[p + 2]!;
  }
  return out;
}

/**
 * Mean SSIM over 8 × 8 windows (Wang et al. 2004, without the Gaussian weighting): 1 when the
 * pictures are the same, lower as their structure departs. Both pictures must have the same size.
 */
export function similarity(a: PNG, b: PNG): number {
  const ga = grey(a);
  const gb = grey(b);
  const c1 = (0.01 * 255) ** 2;
  const c2 = (0.03 * 255) ** 2;
  const size = 8;
  let total = 0;
  let windows = 0;
  for (let y = 0; y + size <= a.height; y += size) {
    for (let x = 0; x + size <= a.width; x += size) {
      let ma = 0;
      let mb = 0;
      for (let j = 0; j < size; j++)
        for (let i = 0; i < size; i++) {
          const k = (y + j) * a.width + x + i;
          ma += ga[k]!;
          mb += gb[k]!;
        }
      const n = size * size;
      ma /= n;
      mb /= n;
      let va = 0;
      let vb = 0;
      let cov = 0;
      for (let j = 0; j < size; j++)
        for (let i = 0; i < size; i++) {
          const k = (y + j) * a.width + x + i;
          const da = ga[k]! - ma;
          const db = gb[k]! - mb;
          va += da * da;
          vb += db * db;
          cov += da * db;
        }
      va /= n - 1;
      vb /= n - 1;
      cov /= n - 1;
      total += ((2 * ma * mb + c1) * (2 * cov + c2)) / ((ma * ma + mb * mb + c1) * (va + vb + c2));
      windows++;
    }
  }
  // A picture smaller than one window: equal pixels or not.
  return windows === 0 ? (Buffer.compare(a.data, b.data) === 0 ? 1 : 0) : total / windows;
}

/** Two PNGs compared by pixels and, when asked, by perception; differences as sentences. */
export function compareImages(
  expected: Buffer | Uint8Array,
  actual: Buffer | Uint8Array,
  options: ImageOptions = {},
  name = 'the image',
): ImageComparison {
  const a = decode(expected);
  const b = decode(actual);
  if (a.width !== b.width || a.height !== b.height) {
    return {
      differences: [`${name}: expected ${a.width} × ${a.height} pixels, got ${b.width} × ${b.height}`],
      diffPixels: Math.max(a.width * a.height, b.width * b.height),
      diffRatio: 1,
      similarity: 0,
    };
  }
  const diff = new PNG({ width: a.width, height: a.height });
  const diffPixels = pixelmatch(a.data, b.data, diff.data, a.width, a.height, {
    threshold: options.threshold ?? 0.1,
  });
  const diffRatio = diffPixels / (a.width * a.height);
  const score = similarity(a, b);
  const differences: string[] = [];
  const allowed = options.maxDiffRatio ?? 0;
  if (diffRatio > allowed && options.minSimilarity === undefined)
    differences.push(
      `${name}: ${diffPixels} pixels differ (${(diffRatio * 100).toFixed(2)} %, at most ${(allowed * 100).toFixed(2)} % allowed)`,
    );
  if (options.minSimilarity !== undefined && score < options.minSimilarity)
    differences.push(`${name}: similarity ${score.toFixed(4)}, at least ${options.minSimilarity} needed`);
  return { differences, diffPixels, diffRatio, similarity: score, diffImage: PNG.sync.write(diff) };
}
