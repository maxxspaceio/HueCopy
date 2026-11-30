use image::RgbImage;
use rayon::prelude::*;

use crate::adjust::{
    apply_adjustments, apply_clarity, apply_grain, skin_weight, Adjustments, LumaBlur,
};
use crate::color::quantize;
use crate::lut::{validate_lut, LutError};

#[derive(Debug, thiserror::Error)]
pub enum ExportError {
    #[error(transparent)]
    Lut(#[from] LutError),
    #[error("image buffer length does not match its dimensions")]
    Buffer,
}

/// Applies a display-referred sRGB LUT to every pixel. Rows are processed in
/// parallel, and the source buffer is reused to keep 45MP exports memory-light.
pub fn apply_lut_to_image(
    img: RgbImage,
    lut: &[u8],
    size: u32,
    strength: f32,
) -> Result<RgbImage, ExportError> {
    apply_lut_to_image_adjusted(img, lut, size, strength, &Adjustments::default())
}

/// Same as [`apply_lut_to_image`], with manual adjustments applied to each
/// source pixel before the LUT is sampled (matching the WebGL preview order).
pub fn apply_lut_to_image_adjusted(
    img: RgbImage,
    lut: &[u8],
    size: u32,
    strength: f32,
    adjustments: &Adjustments,
) -> Result<RgbImage, ExportError> {
    validate_lut(lut, size)?;

    let (width, height) = img.dimensions();
    if width == 0 || height == 0 {
        return Ok(img);
    }

    let strength = strength.clamp(0.0, 1.0);
    if strength <= 0.0 && adjustments.is_identity() {
        return Ok(img);
    }
    let adjustments = adjustments.sanitized();
    let clarity_blur = if adjustments.clarity.abs() > 1e-4 {
        Some(LumaBlur::from_rgb(&img))
    } else {
        None
    };

    let n = size as usize;
    let stride = width as usize * 3;
    let mut raw = img.into_raw();
    if raw.len() != stride * height as usize {
        return Err(ExportError::Buffer);
    }

    raw.par_chunks_mut(stride)
        .enumerate()
        .for_each(|(row_index, row)| {
            let v = (row_index as f32 + 0.5) / height as f32;
            for (column, pixel) in row.chunks_exact_mut(3).enumerate() {
                let mut input = [
                    pixel[0] as f32 / 255.0,
                    pixel[1] as f32 / 255.0,
                    pixel[2] as f32 / 255.0,
                ];
                if let Some(blur) = &clarity_blur {
                    let u = (column as f32 + 0.5) / width as f32;
                    input = apply_clarity(input, blur.sample(u, v), adjustments.clarity);
                }
                let adjusted = apply_adjustments(input, &adjustments);
                let output = if strength <= 0.0 {
                    adjusted
                } else {
                    let protection =
                        1.0 - adjustments.skin_protection * skin_weight(adjusted);
                    let effective = (strength * protection).clamp(0.0, 1.0);
                    let graded = sample_lut(lut, n, adjusted[0], adjusted[1], adjusted[2]);
                    [
                        adjusted[0] + (graded[0] - adjusted[0]) * effective,
                        adjusted[1] + (graded[1] - adjusted[1]) * effective,
                        adjusted[2] + (graded[2] - adjusted[2]) * effective,
                    ]
                };
                let output = apply_grain(output, adjustments.grain, column, row_index);
                pixel[0] = quantize(output[0]);
                pixel[1] = quantize(output[1]);
                pixel[2] = quantize(output[2]);
            }
        });

    RgbImage::from_raw(width, height, raw).ok_or(ExportError::Buffer)
}

#[inline]
fn sample_lut(lut: &[u8], n: usize, r: f32, g: f32, b: f32) -> [f32; 3] {
    let scale = (n - 1) as f32;
    let x = r.clamp(0.0, 1.0) * scale;
    let y = g.clamp(0.0, 1.0) * scale;
    let z = b.clamp(0.0, 1.0) * scale;

    let x0 = x.floor() as usize;
    let y0 = y.floor() as usize;
    let z0 = z.floor() as usize;
    let x1 = (x0 + 1).min(n - 1);
    let y1 = (y0 + 1).min(n - 1);
    let z1 = (z0 + 1).min(n - 1);

    let fx = x - x0 as f32;
    let fy = y - y0 as f32;
    let fz = z - z0 as f32;
    let ix = 1.0 - fx;
    let iy = 1.0 - fy;
    let iz = 1.0 - fz;

    let index = |xi: usize, yi: usize, zi: usize| ((zi * n + yi) * n + xi) * 3;
    let c000 = index(x0, y0, z0);
    let c100 = index(x1, y0, z0);
    let c010 = index(x0, y1, z0);
    let c110 = index(x1, y1, z0);
    let c001 = index(x0, y0, z1);
    let c101 = index(x1, y0, z1);
    let c011 = index(x0, y1, z1);
    let c111 = index(x1, y1, z1);

    let w000 = ix * iy * iz;
    let w100 = fx * iy * iz;
    let w010 = ix * fy * iz;
    let w110 = fx * fy * iz;
    let w001 = ix * iy * fz;
    let w101 = fx * iy * fz;
    let w011 = ix * fy * fz;
    let w111 = fx * fy * fz;

    let mut out = [0.0f32; 3];
    for channel in 0..3 {
        out[channel] = (lut[c000 + channel] as f32 * w000
            + lut[c100 + channel] as f32 * w100
            + lut[c010 + channel] as f32 * w010
            + lut[c110 + channel] as f32 * w110
            + lut[c001 + channel] as f32 * w001
            + lut[c101 + channel] as f32 * w101
            + lut[c011 + channel] as f32 * w011
            + lut[c111 + channel] as f32 * w111)
            / 255.0;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::lut::identity_lut;
    use image::Rgb;

    #[test]
    fn identity_lut_preserves_pixels() {
        let img = RgbImage::from_fn(8, 8, |x, y| {
            Rgb([
                (x * 31) as u8,
                (y * 31) as u8,
                ((x + y) * 15) as u8,
            ])
        });
        let original = img.clone();
        let out = apply_lut_to_image(img, &identity_lut(33), 33, 1.0).unwrap();
        for (a, b) in original.pixels().zip(out.pixels()) {
            for c in 0..3 {
                assert!(
                    (a[c] as i32 - b[c] as i32).abs() <= 1,
                    "{:?} -> {:?}",
                    a,
                    b
                );
            }
        }
    }

    #[test]
    fn zero_strength_is_a_noop() {
        let img = RgbImage::from_pixel(2, 2, Rgb([12, 34, 56]));
        let out = apply_lut_to_image(img.clone(), &identity_lut(5), 5, 0.0).unwrap();
        assert_eq!(out.into_raw(), img.into_raw());
    }

    #[test]
    fn rejects_wrong_lut_size() {
        let img = RgbImage::new(2, 2);
        assert!(apply_lut_to_image(img, &[0u8; 24], 5, 1.0).is_err());
    }

    #[test]
    fn adjustments_apply_even_at_zero_strength() {
        let img = RgbImage::from_pixel(4, 4, Rgb([64, 64, 64]));
        let warmed = Adjustments {
            exposure: 0.5,
            ..Adjustments::default()
        };
        let out = apply_lut_to_image_adjusted(img.clone(), &identity_lut(5), 5, 0.0, &warmed)
            .unwrap();
        assert!(out.get_pixel(0, 0)[0] > 64);

        let identity = apply_lut_to_image_adjusted(
            img.clone(),
            &identity_lut(5),
            5,
            0.0,
            &Adjustments::default(),
        )
        .unwrap();
        assert_eq!(identity.into_raw(), img.into_raw());
    }

    #[test]
    fn clarity_changes_detail_but_keeps_mean() {
        let img = RgbImage::from_fn(64, 64, |x, _| {
            let v = (x * 4).min(255) as u8;
            Rgb([v, v, v])
        });
        let adjusted = apply_lut_to_image_adjusted(
            img.clone(),
            &identity_lut(5),
            5,
            0.0,
            &Adjustments {
                clarity: 1.0,
                ..Adjustments::default()
            },
        )
        .unwrap();
        assert_ne!(adjusted.as_raw(), img.as_raw());

        let mean = |buffer: &RgbImage| {
            buffer.as_raw().iter().map(|v| *v as f64).sum::<f64>()
                / buffer.as_raw().len() as f64
        };
        assert!((mean(&adjusted) - mean(&img)).abs() < 2.0);
    }
}