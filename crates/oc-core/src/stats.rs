use image::RgbImage;
use serde::{Deserialize, Serialize};

use crate::color::srgb8_to_oklab;

pub const QUANTILE_COUNT: usize = 17;
const STATS_MAX_EDGE: u32 = 512;

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ImageStats {
    pub l_quantiles: [f32; QUANTILE_COUNT],
    pub a_mean: f32,
    pub a_std: f32,
    pub b_mean: f32,
    pub b_std: f32,
    pub count: usize,
}

pub fn compute_stats(img: &RgbImage) -> ImageStats {
    let (width, height) = img.dimensions();
    let samples = sample_pixels(img, width, height);
    let pixel_count = samples.len();

    let mut l_values = Vec::with_capacity(pixel_count);
    let mut a_sum = 0.0f64;
    let mut b_sum = 0.0f64;
    let mut a_sq_sum = 0.0f64;
    let mut b_sq_sum = 0.0f64;
    let mut chroma_count = 0usize;

    for pixel in samples {
        let [l, a, b] = srgb8_to_oklab(pixel);
        l_values.push(l);

        // Black bars and clipped highlights should not skew the chroma statistics.
        if l > 0.01 && l < 0.995 {
            a_sum += a as f64;
            b_sum += b as f64;
            a_sq_sum += (a * a) as f64;
            b_sq_sum += (b * b) as f64;
            chroma_count += 1;
        }
    }

    if l_values.is_empty() {
        return neutral_stats();
    }

    l_values.sort_unstable_by(|x, y| x.partial_cmp(y).unwrap_or(std::cmp::Ordering::Equal));

    let mut l_quantiles = [0.0f32; QUANTILE_COUNT];
    for (i, slot) in l_quantiles.iter_mut().enumerate() {
        *slot = quantile(&l_values, i as f32 / (QUANTILE_COUNT - 1) as f32);
    }

    let (a_mean, a_std, b_mean, b_std) = if chroma_count == 0 {
        (0.0, 0.02, 0.0, 0.02)
    } else {
        let n = chroma_count as f64;
        let a_mean = a_sum / n;
        let b_mean = b_sum / n;
        let a_var = (a_sq_sum / n - a_mean * a_mean).max(0.0);
        let b_var = (b_sq_sum / n - b_mean * b_mean).max(0.0);
        (
            a_mean as f32,
            (a_var.sqrt() as f32).max(0.01),
            b_mean as f32,
            (b_var.sqrt() as f32).max(0.01),
        )
    };

    ImageStats {
        l_quantiles,
        a_mean,
        a_std,
        b_mean,
        b_std,
        count: pixel_count,
    }
}

fn sample_pixels(img: &RgbImage, width: u32, height: u32) -> Vec<[u8; 3]> {
    let longest = width.max(height);
    if longest <= STATS_MAX_EDGE {
        return img.pixels().map(|pixel| pixel.0).collect();
    }

    let scale = STATS_MAX_EDGE as f64 / longest as f64;
    let sample_width = ((width as f64 * scale).round() as u32).max(1);
    let sample_height = ((height as f64 * scale).round() as u32).max(1);
    let mut samples = Vec::with_capacity((sample_width * sample_height) as usize);

    for y in 0..sample_height {
        let source_y = (y as u64 * height as u64 / sample_height as u64) as u32;
        for x in 0..sample_width {
            let source_x = (x as u64 * width as u64 / sample_width as u64) as u32;
            let pixel = img.get_pixel(source_x, source_y);
            samples.push([pixel[0], pixel[1], pixel[2]]);
        }
    }
    samples
}

fn quantile(sorted: &[f32], p: f32) -> f32 {
    if sorted.is_empty() {
        return 0.0;
    }
    let pos = p.clamp(0.0, 1.0) * (sorted.len() - 1) as f32;
    let lo = pos.floor() as usize;
    let frac = pos - lo as f32;
    if lo + 1 < sorted.len() {
        sorted[lo] * (1.0 - frac) + sorted[lo + 1] * frac
    } else {
        sorted[sorted.len() - 1]
    }
}

fn neutral_stats() -> ImageStats {
    let mut l_quantiles = [0.0f32; QUANTILE_COUNT];
    for (i, slot) in l_quantiles.iter_mut().enumerate() {
        *slot = i as f32 / (QUANTILE_COUNT - 1) as f32;
    }
    ImageStats {
        l_quantiles,
        a_mean: 0.0,
        a_std: 0.02,
        b_mean: 0.0,
        b_std: 0.02,
        count: 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgb, RgbImage};

    #[test]
    fn gradient_quantiles_are_monotonic() {
        let img = RgbImage::from_fn(128, 64, |x, y| {
            let v = ((x as f32 / 127.0) * 255.0) as u8;
            let tint = (y as f32 / 63.0 * 20.0) as u8;
            Rgb([v, v.saturating_add(tint), v.saturating_sub(tint / 2)])
        });
        let stats = compute_stats(&img);
        for pair in stats.l_quantiles.windows(2) {
            assert!(pair[0] <= pair[1] + 1e-6);
        }
        assert!(stats.count > 0);
        assert!(stats.a_std >= 0.01);
        assert!(stats.b_std >= 0.01);
    }

    #[test]
    fn flat_image_produces_finite_stats() {
        let img = RgbImage::from_pixel(32, 32, Rgb([128, 128, 128]));
        let stats = compute_stats(&img);
        assert!(stats.l_quantiles.iter().all(|v| v.is_finite()));
        assert!(stats.a_mean.abs() < 0.01);
        assert!(stats.b_mean.abs() < 0.01);
        assert!(stats.a_std.is_finite() && stats.a_std > 0.0);
        assert!(stats.b_std.is_finite() && stats.b_std > 0.0);
    }
}
