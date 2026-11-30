/** Flat RGB order used by the Rust engine and the `.cube` writer. */
export function identityLut(size = 33): Uint8Array {
  const n = Math.max(2, Math.min(65, Math.round(size)));
  const data = new Uint8Array(n * n * n * 3);
  const scale = n - 1;
  let offset = 0;
  for (let b = 0; b < n; b += 1) {
    for (let g = 0; g < n; g += 1) {
      for (let r = 0; r < n; r += 1) {
        data[offset] = Math.round((r / scale) * 255);
        data[offset + 1] = Math.round((g / scale) * 255);
        data[offset + 2] = Math.round((b / scale) * 255);
        offset += 3;
      }
    }
  }
  return data;
}
