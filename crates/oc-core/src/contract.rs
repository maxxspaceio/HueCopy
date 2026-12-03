//! Shared color-pipeline constants.
//!
//! `pipeline-contract.json` at the repository root is the single source of
//! truth: the WebGL2 preview imports it in `src/gpu/contract.ts`, and this
//! module embeds the very same bytes at compile time. Keeping the two renderers
//! on identical numbers is what makes "what you see is what you export" true.

const CONTRACT: &str = include_str!("../../../pipeline-contract.json");

/// Tiny compile-time JSON number reader. Only integer values are needed, so
/// `oc-core` does not have to depend on a JSON crate just to share constants.
const fn number_after(text: &[u8], key: &[u8]) -> u32 {
    let mut i = 0;
    while i + key.len() <= text.len() {
        let mut j = 0;
        while j < key.len() && text[i + j] == key[j] {
            j += 1;
        }
        if j == key.len() {
            let mut k = i + key.len();
            while k < text.len() && text[k] != b':' {
                k += 1;
            }
            k += 1;
            while k < text.len()
                && (text[k] == b' ' || text[k] == b'\n' || text[k] == b'\r' || text[k] == b'\t')
            {
                k += 1;
            }
            let mut value = 0u32;
            while k < text.len() && text[k] >= b'0' && text[k] <= b'9' {
                value = value * 10 + (text[k] - b'0') as u32;
                k += 1;
            }
            return value;
        }
        i += 1;
    }
    0
}

pub const PIPELINE_VERSION: u32 = number_after(CONTRACT.as_bytes(), b"version");

/// Grain is sampled on a normalized grid so preview and full-resolution export
/// produce the same pattern at the same relative position.
pub const GRAIN_GRID: u32 = number_after(CONTRACT.as_bytes(), b"grid");
/// Grain amplitude scaled by 1000 (120 -> 0.12).
pub const GRAIN_AMPLITUDE_MILLI: u32 =
    number_after(CONTRACT.as_bytes(), b"amplitudeMilli");

/// Clarity blur is built from a luma map downscaled to at most this long edge;
/// the preview uses the same relative radius.
pub const CLARITY_BLUR_MAX_EDGE: u32 =
    number_after(CONTRACT.as_bytes(), b"blurMaxEdge");
/// Box-blur radius on the downscaled luma map, in cells.
pub const CLARITY_BLUR_RADIUS_CELLS: u32 =
    number_after(CONTRACT.as_bytes(), b"blurRadiusCells");

pub const DEFAULT_LUT_SIZE: u32 = number_after(CONTRACT.as_bytes(), b"defaultSize");
pub const PREVIEW_MAX_EDGE: u32 = number_after(CONTRACT.as_bytes(), b"maxEdge");
pub const PREVIEW_QUALITY: u32 = number_after(CONTRACT.as_bytes(), b"quality");

pub fn grain_amplitude() -> f32 {
    GRAIN_AMPLITUDE_MILLI as f32 / 1000.0
}

/// Relative blur radius shared by the Rust box blur and the GLSL tap offset.
pub fn clarity_blur_ratio() -> f32 {
    CLARITY_BLUR_RADIUS_CELLS as f32 / CLARITY_BLUR_MAX_EDGE as f32
}

/// Golden (gx, gy, low-16-bit hash) triples. `scripts/check-parity.mjs`
/// verifies these against the JSON samples and the JavaScript implementation.
pub const GRAIN_HASH_SAMPLES: &[(u32, u32, u32)] = &[
    (0, 0, 21539),
    (1, 0, 15056),
    (0, 1, 39404),
    (512, 512, 63305),
    (1023, 1023, 49598),
    (123, 456, 7474),
];

/// The canonical order. Both renderers must apply adjustments in this order.
pub const PIPELINE_ORDER: &[&str] = &[
    "clarity", "exposure", "temperature", "tint", "highlights", "shadows",
    "contrast", "wheels", "tone", "curves", "hsl", "vibrance", "saturation",
    "lut", "grain",
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn constants_match_the_shared_json() {
        assert_eq!(PIPELINE_VERSION, 1);
        assert_eq!(GRAIN_GRID, 1024);
        assert_eq!(GRAIN_AMPLITUDE_MILLI, 120);
        assert!((grain_amplitude() - 0.12).abs() < 1e-6);
        assert_eq!(CLARITY_BLUR_MAX_EDGE, 512);
        assert_eq!(CLARITY_BLUR_RADIUS_CELLS, 3);
        assert!((clarity_blur_ratio() - 3.0 / 512.0).abs() < 1e-9);
        assert_eq!(DEFAULT_LUT_SIZE, 33);
        assert_eq!(PREVIEW_MAX_EDGE, 2400);
        assert_eq!(PREVIEW_QUALITY, 84);
    }

    #[test]
    fn pipeline_order_matches_the_shared_json() {
        let mut cursor = 0;
        for step in PIPELINE_ORDER {
            let needle = format!("\"{step}\"");
            let offset = CONTRACT[cursor..]
                .find(&needle)
                .unwrap_or_else(|| panic!("missing pipeline step {step} in contract"));
            cursor += offset + needle.len();
        }
    }
}
