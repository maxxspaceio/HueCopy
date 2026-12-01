use std::fmt::Write as FmtWrite;
use std::fs;
use std::path::Path;

use crate::color::{
    linear_rgb_to_oklab, linear_to_srgb, oklab_to_linear_rgb, quantize, srgb_to_linear,
};
use crate::stats::{ImageStats, QUANTILE_COUNT};

pub const DEFAULT_LUT_SIZE: u32 = 33;

const TONE_AMOUNT: f32 = 0.90;
const CHROMA_AMOUNT: f32 = 0.82;
const CHROMA_RATIO_MIN: f32 = 0.55;
const CHROMA_RATIO_MAX: f32 = 1.80;
const CHROMA_LIMIT: f32 = 0.35;

#[derive(Debug, thiserror::Error)]
pub enum LutError {
    #[error("LUT size must be at least 2, got {0}")]
    InvalidSize(u32),
    #[error("LUT data length mismatch for size {size}: expected {expected} bytes, got {actual}")]
    InvalidLength {
        size: u32,
        expected: usize,
        actual: usize,
    },
    #[error("failed to write LUT: {0}")]
    Io(#[from] std::io::Error),
    #[error("invalid .cube file: {0}")]
    Parse(String),
}

pub fn validate_lut(lut: &[u8], size: u32) -> Result<(), LutError> {
    if size < 2 {
        return Err(LutError::InvalidSize(size));
    }
    let expected = (size as usize)
        .checked_mul(size as usize)
        .and_then(|v| v.checked_mul(size as usize))
        .and_then(|v| v.checked_mul(3))
        .ok_or(LutError::InvalidSize(size))?;
    if lut.len() != expected {
        return Err(LutError::InvalidLength {
            size,
            expected,
            actual: lut.len(),
        });
    }
    Ok(())
}

pub fn identity_lut(size: u32) -> Vec<u8> {
    assert!(size >= 2);
    let n = size as usize;
    let inv = 1.0 / (n - 1) as f32;
    let mut lut = vec![0u8; n * n * n * 3];
    for b in 0..n {
        for g in 0..n {
            for r in 0..n {
                let i = ((b * n + g) * n + r) * 3;
                lut[i] = quantize(r as f32 * inv);
                lut[i + 1] = quantize(g as f32 * inv);
                lut[i + 2] = quantize(b as f32 * inv);
            }
        }
    }
    lut
}

/// Builds a display-referred sRGB 3D LUT that maps the target image's color
/// distribution toward the reference image's distribution.
///
/// The grid is stored with red varying fastest, matching WebGL's 3D texture
/// layout and the .cube specification.
pub fn build_match_lut(reference: &ImageStats, target: &ImageStats, size: u32) -> Vec<u8> {
    assert!(size >= 2, "LUT size must be at least 2");
    let n = size as usize;
    let inv = 1.0 / (n - 1) as f32;

    let a_ratio =
        (reference.a_std / target.a_std.max(1e-4)).clamp(CHROMA_RATIO_MIN, CHROMA_RATIO_MAX);
    let b_ratio =
        (reference.b_std / target.b_std.max(1e-4)).clamp(CHROMA_RATIO_MIN, CHROMA_RATIO_MAX);

    let mut lut = vec![0u8; n * n * n * 3];

    for bi in 0..n {
        let blue = bi as f32 * inv;
        let blue_linear = srgb_to_linear(blue);
        for gi in 0..n {
            let green = gi as f32 * inv;
            let green_linear = srgb_to_linear(green);
            for ri in 0..n {
                let red = ri as f32 * inv;
                let red_linear = srgb_to_linear(red);

                let lab = linear_rgb_to_oklab([red_linear, green_linear, blue_linear]);

                let mapped_l =
                    map_distribution(lab[0], &target.l_quantiles, &reference.l_quantiles);
                let mapped_a = reference.a_mean + (lab[1] - target.a_mean) * a_ratio;
                let mapped_b = reference.b_mean + (lab[2] - target.b_mean) * b_ratio;

                let l = (lab[0] + (mapped_l - lab[0]) * TONE_AMOUNT).clamp(0.0, 1.0);
                let a = (lab[1] + (mapped_a - lab[1]) * CHROMA_AMOUNT)
                    .clamp(-CHROMA_LIMIT, CHROMA_LIMIT);
                let b = (lab[2] + (mapped_b - lab[2]) * CHROMA_AMOUNT)
                    .clamp(-CHROMA_LIMIT, CHROMA_LIMIT);

                let linear = oklab_to_linear_rgb([l, a, b]);
                let srgb = [
                    linear_to_srgb(linear[0]),
                    linear_to_srgb(linear[1]),
                    linear_to_srgb(linear[2]),
                ];

                let index = ((bi * n + gi) * n + ri) * 3;
                lut[index] = quantize(srgb[0]);
                lut[index + 1] = quantize(srgb[1]);
                lut[index + 2] = quantize(srgb[2]);
            }
        }
    }

    lut
}

fn map_distribution(x: f32, source: &[f32; QUANTILE_COUNT], dest: &[f32; QUANTILE_COUNT]) -> f32 {
    let percentile = percentile_of(x, source);
    value_at_percentile(percentile, dest)
}

fn percentile_of(x: f32, sorted: &[f32; QUANTILE_COUNT]) -> f32 {
    if x <= sorted[0] {
        return 0.0;
    }
    if x >= sorted[QUANTILE_COUNT - 1] {
        return 1.0;
    }

    let mut lo = 0usize;
    let mut hi = QUANTILE_COUNT - 1;
    while lo + 1 < hi {
        let mid = (lo + hi) / 2;
        if sorted[mid] <= x {
            lo = mid;
        } else {
            hi = mid;
        }
    }

    let span = sorted[hi] - sorted[lo];
    let t = if span > 1e-8 {
        ((x - sorted[lo]) / span).clamp(0.0, 1.0)
    } else {
        0.5
    };
    ((lo as f32 + t) / (QUANTILE_COUNT - 1) as f32).clamp(0.0, 1.0)
}

fn value_at_percentile(p: f32, values: &[f32; QUANTILE_COUNT]) -> f32 {
    let pos = p.clamp(0.0, 1.0) * (QUANTILE_COUNT - 1) as f32;
    let lo = pos.floor() as usize;
    let frac = pos - lo as f32;
    if lo + 1 < QUANTILE_COUNT {
        values[lo] * (1.0 - frac) + values[lo + 1] * frac
    } else {
        values[QUANTILE_COUNT - 1]
    }
}

pub fn cube_string(lut: &[u8], size: u32) -> Result<String, LutError> {
    validate_lut(lut, size)?;
    let n = size as usize;
    let mut out = String::with_capacity(64 + n * n * n * 24);
    writeln!(out, "TITLE \"HueCopy Look\"").ok();
    writeln!(out, "LUT_3D_SIZE {size}").ok();
    writeln!(out, "DOMAIN_MIN 0.000000 0.000000 0.000000").ok();
    writeln!(out, "DOMAIN_MAX 1.000000 1.000000 1.000000").ok();

    for b in 0..n {
        for g in 0..n {
            for r in 0..n {
                let i = ((b * n + g) * n + r) * 3;
                writeln!(
                    out,
                    "{:.6} {:.6} {:.6}",
                    lut[i] as f32 / 255.0,
                    lut[i + 1] as f32 / 255.0,
                    lut[i + 2] as f32 / 255.0
                )
                .ok();
            }
        }
    }

    Ok(out)
}

pub fn write_cube(lut: &[u8], size: u32, path: &Path) -> Result<u64, LutError> {
    let contents = cube_string(lut, size)?;
    fs::write(path, contents.as_bytes())?;
    Ok(contents.len() as u64)
}

/// Parses a `.cube` file (3D LUT) into the flat RGB byte layout used by the
/// rest of the pipeline. Supports TITLE/comments, DOMAIN_MIN/MAX remapping and
/// sizes from 2 to 128; 1D LUTs are rejected.
pub fn parse_cube(contents: &str) -> Result<(Vec<u8>, u32), LutError> {
    let mut size: Option<u32> = None;
    let mut domain_min = [0.0f32; 3];
    let mut domain_max = [1.0f32; 3];
    let mut entries = Vec::new();

    for (index, raw) in contents.lines().enumerate() {
        let line_number = index + 1;
        let line = raw.split('#').next().unwrap_or("").trim();
        if line.is_empty() {
            continue;
        }
        let mut parts = line.split_whitespace();
        let head = parts.next().unwrap_or_default();
        match head {
            "TITLE" => {}
            "LUT_1D_SIZE" => {
                return Err(LutError::Parse("1D LUTs are not supported".to_string()));
            }
            "LUT_3D_SIZE" => {
                let value = parts.next().ok_or_else(|| {
                    LutError::Parse(format!("line {line_number}: LUT_3D_SIZE without value"))
                })?;
                let parsed: u32 = value.parse().map_err(|_| {
                    LutError::Parse(format!("line {line_number}: invalid LUT_3D_SIZE {value}"))
                })?;
                if !(2..=128).contains(&parsed) {
                    return Err(LutError::InvalidSize(parsed));
                }
                size = Some(parsed);
            }
            "DOMAIN_MIN" | "DOMAIN_MAX" => {
                let mut values = [0.0f32; 3];
                for channel in &mut values {
                    let value = parts.next().ok_or_else(|| {
                        LutError::Parse(format!("line {line_number}: {head} needs 3 values"))
                    })?;
                    *channel = value.parse().map_err(|_| {
                        LutError::Parse(format!("line {line_number}: invalid number {value}"))
                    })?;
                }
                if head == "DOMAIN_MIN" {
                    domain_min = values;
                } else {
                    domain_max = values;
                }
            }
            _ => {
                let red: f32 = head.parse().map_err(|_| {
                    LutError::Parse(format!("line {line_number}: unexpected token {head}"))
                })?;
                let mut row = [red, 0.0, 0.0];
                for channel in row.iter_mut().skip(1) {
                    let value = parts.next().ok_or_else(|| {
                        LutError::Parse(format!("line {line_number}: incomplete triplet"))
                    })?;
                    *channel = value.parse().map_err(|_| {
                        LutError::Parse(format!("line {line_number}: invalid number {value}"))
                    })?;
                }
                entries.push(row);
            }
        }
    }

    let size = size.ok_or_else(|| LutError::Parse("missing LUT_3D_SIZE header".to_string()))?;
    let expected = (size as usize)
        .checked_mul(size as usize)
        .and_then(|value| value.checked_mul(size as usize))
        .ok_or(LutError::InvalidSize(size))?;
    if entries.len() != expected {
        return Err(LutError::InvalidLength {
            size,
            expected: expected * 3,
            actual: entries.len() * 3,
        });
    }

    let mut lut = vec![0u8; expected * 3];
    for (i, entry) in entries.iter().enumerate() {
        for channel in 0..3 {
            let span = domain_max[channel] - domain_min[channel];
            let normalized = if span.abs() > 1e-8 {
                (entry[channel] - domain_min[channel]) / span
            } else {
                0.0
            };
            lut[i * 3 + channel] = quantize(normalized);
        }
    }

    Ok((lut, size))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn neutral_stats() -> ImageStats {
        let mut l_quantiles = [0.0f32; QUANTILE_COUNT];
        for (i, slot) in l_quantiles.iter_mut().enumerate() {
            *slot = i as f32 / (QUANTILE_COUNT - 1) as f32;
        }
        ImageStats {
            l_quantiles,
            a_mean: 0.0,
            a_std: 0.05,
            b_mean: 0.0,
            b_std: 0.05,
            count: 1024,
        }
    }

    #[test]
    fn identical_stats_produce_identity() {
        let stats = neutral_stats();
        let lut = build_match_lut(&stats, &stats, 17);
        let identity = identity_lut(17);
        let mut max_diff = 0i32;
        for (a, b) in lut.iter().zip(identity.iter()) {
            max_diff = max_diff.max((*a as i32 - *b as i32).abs());
        }
        assert!(max_diff <= 2, "max channel difference was {max_diff}");
    }

    #[test]
    fn identity_lut_has_expected_length() {
        let lut = identity_lut(33);
        assert_eq!(lut.len(), 33 * 33 * 33 * 3);
        assert!(validate_lut(&lut, 33).is_ok());
    }

    #[test]
    fn cube_has_header_and_all_entries() {
        let size = 5;
        let lut = identity_lut(size);
        let cube = cube_string(&lut, size).unwrap();
        let lines: Vec<&str> = cube.lines().collect();
        assert_eq!(lines[0], "TITLE \"HueCopy Look\"");
        assert_eq!(lines[1], "LUT_3D_SIZE 5");
        assert_eq!(lines.len(), 4 + (size * size * size) as usize);
    }

    #[test]
    fn rejects_bad_lut_length() {
        assert!(validate_lut(&[0u8; 10], 2).is_err());
        assert!(validate_lut(&[], 1).is_err());
    }

    #[test]
    fn cube_round_trip() {
        let size = 5;
        let lut = identity_lut(size);
        let parsed = parse_cube(&cube_string(&lut, size).unwrap()).unwrap();
        assert_eq!(parsed.1, size);
        let mut max_diff = 0i32;
        for (a, b) in lut.iter().zip(parsed.0.iter()) {
            max_diff = max_diff.max((*a as i32 - *b as i32).abs());
        }
        assert!(max_diff <= 1, "round-trip drifted by {max_diff}");
    }

    #[test]
    fn cube_rejects_1d_and_bad_count() {
        let one_d = "LUT_1D_SIZE 16\n0.0 0.0 0.0\n";
        assert!(parse_cube(one_d).is_err());

        let short = "LUT_3D_SIZE 2\n0.0 0.0 0.0\n1.0 1.0 1.0\n";
        assert!(parse_cube(short).is_err());

        let no_size = "0.0 0.0 0.0\n";
        assert!(parse_cube(no_size).is_err());
    }

    #[test]
    fn cube_domain_remap() {
        let content = "LUT_3D_SIZE 2\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 2 2 2\n\
                       0 0 0\n1 1 1\n0 0 0\n1 1 1\n0 0 0\n1 1 1\n0 0 0\n2 2 2\n";
        let (lut, size) = parse_cube(content).unwrap();
        assert_eq!(size, 2);
        assert_eq!(lut[lut.len() - 3..], [255, 255, 255]);
        assert_eq!(lut[3..6], [128, 128, 128]);
    }
}
