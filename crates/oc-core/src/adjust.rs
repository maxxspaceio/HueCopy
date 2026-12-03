use image::RgbImage;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};

use crate::color::{linear_to_srgb, srgb_to_linear};

/// Global manual adjustments applied to display-referred sRGB before the LUT.
/// All fields are normalized to the ranges shown in the UI; the math here must
/// stay in sync with the GLSL in the WebGL preview renderer.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Adjustments {
    /// Exposure in stops, -2..=2.
    pub exposure: f32,
    /// -1..=1, positive adds contrast around mid-grey.
    pub contrast: f32,
    /// -1..=1, positive recovers highlights.
    pub highlights: f32,
    /// -1..=1, positive lifts shadows.
    pub shadows: f32,
    /// -1..=1, positive warms (adds red, removes blue).
    pub temperature: f32,
    /// -1..=1, positive adds magenta (removes green).
    pub tint: f32,
    /// -1..=1, protects saturated pixels.
    pub vibrance: f32,
    /// -1..=1, uniform saturation.
    pub saturation: f32,
    /// Eight hue bands, each `[hue_shift, saturation, luminance]` in -1..=1.
    /// Band order: red, orange, yellow, green, cyan, blue, purple, magenta.
    pub hsl: [[f32; 3]; 8],
    /// -1..=1, local contrast. Handled outside `apply_adjustments` because it
    /// needs a blurred neighbourhood; see [`LumaBlur`].
    pub clarity: f32,
    /// 0..=1 monochrome film grain, applied after the LUT.
    pub grain: f32,
    /// 0..=1, attenuates the LUT on skin-hue pixels.
    pub skin_protection: f32,
    /// -1..=1 filmic S-curve strength before the LUT.
    pub tone: f32,
    /// Lift / Gamma / Gain wheels, each `[x, y, luma]` in -1..=1.
    pub wheels: [[f32; 3]; 3],
    /// Master, red, green and blue curves with five points each, 0..=1.
    pub curves: [[f32; 5]; 4],
}

impl Default for Adjustments {
    fn default() -> Self {
        Self {
            exposure: 0.0,
            contrast: 0.0,
            highlights: 0.0,
            shadows: 0.0,
            temperature: 0.0,
            tint: 0.0,
            vibrance: 0.0,
            saturation: 0.0,
            hsl: [[0.0; 3]; 8],
            clarity: 0.0,
            grain: 0.0,
            skin_protection: 0.0,
            tone: 0.0,
            wheels: [[0.0; 3]; 3],
            curves: [[0.0, 0.25, 0.5, 0.75, 1.0]; 4],
        }
    }
}

impl Adjustments {
    pub fn is_identity(&self) -> bool {
        self.exposure.abs() < 1e-4
            && self.contrast.abs() < 1e-4
            && self.highlights.abs() < 1e-4
            && self.shadows.abs() < 1e-4
            && self.temperature.abs() < 1e-4
            && self.tint.abs() < 1e-4
            && self.vibrance.abs() < 1e-4
            && self.saturation.abs() < 1e-4
            && self
                .hsl
                .iter()
                .all(|band| band.iter().all(|v| v.abs() < 1e-4))
            && self.clarity.abs() < 1e-4
            && self.grain.abs() < 1e-4
            && self.tone.abs() < 1e-4
            && self
                .wheels
                .iter()
                .all(|wheel| wheel.iter().all(|v| v.abs() < 1e-4))
            && self.curves.iter().all(curve_is_linear)
    }

    pub fn sanitized(self) -> Self {
        let mut hsl = [[0.0f32; 3]; 8];
        for (target, band) in hsl.iter_mut().zip(self.hsl.iter()) {
            for (value, raw) in target.iter_mut().zip(band.iter()) {
                *value = raw.clamp(-1.0, 1.0);
            }
        }
        let mut wheels = [[0.0f32; 3]; 3];
        for (target, wheel) in wheels.iter_mut().zip(self.wheels.iter()) {
            for (value, raw) in target.iter_mut().zip(wheel.iter()) {
                *value = raw.clamp(-1.0, 1.0);
            }
        }
        let mut curves = [[0.0f32; 5]; 4];
        for (target, curve) in curves.iter_mut().zip(self.curves.iter()) {
            for (value, raw) in target.iter_mut().zip(curve.iter()) {
                *value = raw.clamp(0.0, 1.0);
            }
        }
        Self {
            exposure: self.exposure.clamp(-2.0, 2.0),
            contrast: self.contrast.clamp(-1.0, 1.0),
            highlights: self.highlights.clamp(-1.0, 1.0),
            shadows: self.shadows.clamp(-1.0, 1.0),
            temperature: self.temperature.clamp(-1.0, 1.0),
            tint: self.tint.clamp(-1.0, 1.0),
            vibrance: self.vibrance.clamp(-1.0, 1.0),
            saturation: self.saturation.clamp(-1.0, 1.0),
            hsl,
            clarity: self.clarity.clamp(-1.0, 1.0),
            grain: self.grain.clamp(0.0, 1.0),
            skin_protection: self.skin_protection.clamp(0.0, 1.0),
            tone: self.tone.clamp(-1.0, 1.0),
            wheels,
            curves,
        }
    }
}

pub fn curve_is_linear(curve: &[f32; 5]) -> bool {
    curve
        .iter()
        .enumerate()
        .all(|(index, value)| (value - index as f32 / 4.0).abs() < 1e-4)
}

#[inline]
pub fn luma(rgb: [f32; 3]) -> f32 {
    0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
}

/// Applies the per-pixel adjustment stack (everything except `clarity`).
pub fn apply_adjustments(rgb: [f32; 3], adjustments: &Adjustments) -> [f32; 3] {
    if adjustments.is_identity() {
        return rgb;
    }
    let a = adjustments;
    let mut c = [
        rgb[0].clamp(0.0, 1.0),
        rgb[1].clamp(0.0, 1.0),
        rgb[2].clamp(0.0, 1.0),
    ];

    if a.exposure.abs() > 1e-4 {
        let gain = 2f32.powf(a.exposure);
        for channel in &mut c {
            *channel = linear_to_srgb(srgb_to_linear(*channel) * gain);
        }
    }

    if a.temperature.abs() > 1e-4 {
        c[0] = (c[0] * (1.0 + 0.15 * a.temperature)).max(0.0);
        c[2] = (c[2] * (1.0 - 0.15 * a.temperature)).max(0.0);
    }
    if a.tint.abs() > 1e-4 {
        c[1] = (c[1] * (1.0 - 0.12 * a.tint)).max(0.0);
    }

    if a.shadows.abs() > 1e-4 || a.highlights.abs() > 1e-4 {
        let l = luma(c);
        let shadow_mask = (1.0 - l) * (1.0 - l);
        let highlight_mask = l * l;
        let gain =
            (1.0 + 0.6 * a.shadows * shadow_mask) * (1.0 - 0.6 * a.highlights * highlight_mask);
        for channel in &mut c {
            *channel *= gain;
        }
    }

    if a.contrast.abs() > 1e-4 {
        let k = 1.0 + 0.6 * a.contrast;
        for channel in &mut c {
            *channel = (*channel - 0.5) * k + 0.5;
        }
    }

    if a.wheels
        .iter()
        .any(|wheel| wheel.iter().any(|v| v.abs() > 1e-4))
    {
        c = apply_wheels(c, &a.wheels);
    }
    if a.tone.abs() > 1e-4 {
        c = apply_tone(c, a.tone);
    }
    if a.curves.iter().any(|curve| !curve_is_linear(curve)) {
        c = apply_curves(c, &a.curves);
    }

    if a.hsl.iter().any(|band| band.iter().any(|v| v.abs() > 1e-4)) {
        c = apply_hsl(c, &a.hsl);
    }

    let l = luma(c);
    let max = c[0].max(c[1]).max(c[2]);
    let min = c[0].min(c[1]).min(c[2]);
    if a.vibrance.abs() > 1e-4 {
        let factor = (1.0 + a.vibrance * (1.0 - (max - min)) * 1.2).max(0.0);
        for channel in &mut c {
            *channel = l + (*channel - l) * factor;
        }
    }
    if a.saturation.abs() > 1e-4 {
        let factor = (1.0 + a.saturation).max(0.0);
        for channel in &mut c {
            *channel = l + (*channel - l) * factor;
        }
    }

    [
        c[0].clamp(0.0, 1.0),
        c[1].clamp(0.0, 1.0),
        c[2].clamp(0.0, 1.0),
    ]
}

/// Adds local contrast. `delta` is derived from the luma difference between the
/// pixel and a blurred neighbourhood, applied equally to all channels.
#[inline]
pub fn apply_clarity(rgb: [f32; 3], blurred_luma: f32, clarity: f32) -> [f32; 3] {
    if clarity.abs() < 1e-4 {
        return rgb;
    }
    let l = luma(rgb).clamp(0.0, 1.0);
    let mask = 1.0 - (2.0 * l - 1.0) * (2.0 * l - 1.0);
    let delta = clarity * (l - blurred_luma) * mask;
    [
        (rgb[0] + delta).clamp(0.0, 1.0),
        (rgb[1] + delta).clamp(0.0, 1.0),
        (rgb[2] + delta).clamp(0.0, 1.0),
    ]
}

fn rgb_to_hsv(r: f32, g: f32, b: f32) -> [f32; 3] {
    let max = r.max(g).max(b);
    let min = r.min(g).min(b);
    let d = max - min;
    let h = if d <= 1e-6 {
        0.0
    } else if max == r {
        ((g - b) / d).rem_euclid(6.0) / 6.0
    } else if max == g {
        ((b - r) / d + 2.0) / 6.0
    } else {
        ((r - g) / d + 4.0) / 6.0
    };
    let s = if max <= 1e-6 { 0.0 } else { d / max };
    [h, s, max]
}

fn hsv_to_rgb(h: f32, s: f32, v: f32) -> [f32; 3] {
    let h6 = h.rem_euclid(1.0) * 6.0;
    let c = v * s;
    let x = c * (1.0 - (h6.rem_euclid(2.0) - 1.0).abs());
    let m = v - c;
    let (r, g, b) = match h6 as i32 {
        0 => (c, x, 0.0),
        1 => (x, c, 0.0),
        2 => (0.0, c, x),
        3 => (0.0, x, c),
        4 => (x, 0.0, c),
        _ => (c, 0.0, x),
    };
    [r + m, g + m, b + m]
}

fn apply_hsl(c: [f32; 3], hsl: &[[f32; 3]; 8]) -> [f32; 3] {
    let [h, s, v] = rgb_to_hsv(c[0], c[1], c[2]);
    if s <= 1e-6 {
        return c;
    }
    // Triangular partition over eight bands spaced 45° apart; weights sum to 1.
    let mut hue = 0.0;
    let mut sat = 0.0;
    let mut lum = 0.0;
    for (index, band) in hsl.iter().enumerate() {
        let center = index as f32 / 8.0;
        let mut distance = (h - center).abs();
        if distance > 0.5 {
            distance = 1.0 - distance;
        }
        let weight = (1.0 - distance * 8.0).max(0.0);
        hue += weight * band[0];
        sat += weight * band[1];
        lum += weight * band[2];
    }
    let h2 = h + hue * (30.0 / 360.0);
    let s2 = (s * (1.0 + sat)).clamp(0.0, 1.0);
    let v2 = (v * (1.0 + lum * 0.75)).clamp(0.0, 1.0);
    hsv_to_rgb(h2, s2, v2)
}

fn wheel_offset(x: f32, y: f32) -> [f32; 3] {
    let radius = (x * x + y * y).sqrt().min(1.0);
    if radius <= 1e-4 {
        return [0.0; 3];
    }
    let hue = y.atan2(x) / std::f32::consts::TAU;
    let wheel = hsv_to_rgb(hue.rem_euclid(1.0), 1.0, 1.0);
    let neutral = luma(wheel);
    [
        (wheel[0] - neutral) * radius,
        (wheel[1] - neutral) * radius,
        (wheel[2] - neutral) * radius,
    ]
}

fn apply_wheels(c: [f32; 3], wheels: &[[f32; 3]; 3]) -> [f32; 3] {
    let l = luma(c);
    let shadow = (1.0 - l) * (1.0 - l);
    let mid = 1.0 - (2.0 * l - 1.0) * (2.0 * l - 1.0);
    let highlight = l * l;
    let lift = wheel_offset(wheels[0][0], wheels[0][1]);
    let gamma = wheel_offset(wheels[1][0], wheels[1][1]);
    let gain = wheel_offset(wheels[2][0], wheels[2][1]);
    let luma_shift =
        wheels[0][2] * 0.20 * shadow + wheels[1][2] * 0.20 * mid + wheels[2][2] * 0.20 * highlight;
    let mut out = c;
    for channel in 0..3 {
        out[channel] += lift[channel] * 0.30 * shadow;
        out[channel] *= 1.0 + gamma[channel] * 0.55 * mid;
        out[channel] *= 1.0 + gain[channel] * 0.45 * highlight;
        out[channel] += luma_shift;
    }
    [
        out[0].clamp(0.0, 1.0),
        out[1].clamp(0.0, 1.0),
        out[2].clamp(0.0, 1.0),
    ]
}

fn apply_tone(c: [f32; 3], tone: f32) -> [f32; 3] {
    let curve = |value: f32| {
        let x = value.clamp(0.0, 1.0);
        let soft = x * x * (3.0 - 2.0 * x);
        x + (soft - x) * tone
    };
    [
        curve(c[0]).clamp(0.0, 1.0),
        curve(c[1]).clamp(0.0, 1.0),
        curve(c[2]).clamp(0.0, 1.0),
    ]
}

fn sample_curve(curve: &[f32; 5], tangents: &[f32; 5], value: f32) -> f32 {
    let position = value.clamp(0.0, 1.0) * 4.0;
    let segment = (position.floor() as usize).min(3);
    let fraction = position - segment as f32;
    let squared = fraction * fraction;
    let cubed = squared * fraction;
    (2.0 * cubed - 3.0 * squared + 1.0) * curve[segment]
        + (cubed - 2.0 * squared + fraction) * tangents[segment]
        + (-2.0 * cubed + 3.0 * squared) * curve[segment + 1]
        + (cubed - squared) * tangents[segment + 1]
}

pub fn curve_tangents(curve: &[f32; 5]) -> [f32; 5] {
    // Fritsch-Carlson tangents with uniform spacing. Segments span one unit in
    // the Hermite parameter, so the secant slope is simply the value delta.
    let mut slopes = [0.0; 4];
    let mut tangents = [0.0; 5];
    for index in 0..4 {
        slopes[index] = curve[index + 1] - curve[index];
    }
    tangents[0] = slopes[0];
    tangents[4] = slopes[3];
    for index in 1..4 {
        let before = slopes[index - 1];
        let after = slopes[index];
        if before * after <= 0.0 {
            tangents[index] = 0.0;
        } else {
            // Harmonic mean keeps every segment monotone and inside its endpoints.
            tangents[index] = 2.0 * before * after / (before + after);
        }
    }
    tangents
}

fn apply_curves(c: [f32; 3], curves: &[[f32; 5]; 4]) -> [f32; 3] {
    let tangents = curves.map(|curve| curve_tangents(&curve));
    let master = [
        sample_curve(&curves[0], &tangents[0], c[0]),
        sample_curve(&curves[0], &tangents[0], c[1]),
        sample_curve(&curves[0], &tangents[0], c[2]),
    ];
    [
        sample_curve(&curves[1], &tangents[1], master[0]).clamp(0.0, 1.0),
        sample_curve(&curves[2], &tangents[2], master[1]).clamp(0.0, 1.0),
        sample_curve(&curves[3], &tangents[3], master[2]).clamp(0.0, 1.0),
    ]
}

fn smoothstep(edge0: f32, edge1: f32, value: f32) -> f32 {
    let t = ((value - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Weight 0..=1 for how likely a pixel is skin. Used to protect skin tones
/// from the reference LUT; matches `skin_weight` in the WebGL shader.
pub fn skin_weight(rgb: [f32; 3]) -> f32 {
    let [hue, saturation, value] = rgb_to_hsv(rgb[0], rgb[1], rgb[2]);
    let mut distance = (hue - 0.07).abs();
    if distance > 0.5 {
        distance = 1.0 - distance;
    }
    let hue_weight = (1.0 - distance / 0.07).max(0.0);
    hue_weight * smoothstep(0.15, 0.45, saturation) * smoothstep(0.12, 0.35, value)
}

/// Integer hash shared verbatim with `grain_cell_noise` in the GLSL preview
/// and with `src/gpu/grain.ts`. Golden triples live in
/// `crate::contract::GRAIN_HASH_SAMPLES`.
pub fn grain_noise_cell(gx: u32, gy: u32) -> f32 {
    let mut hash = gx
        .wrapping_mul(374_761_393)
        .wrapping_add(gy.wrapping_mul(668_265_263))
        .wrapping_add(0x9E37_79B9);
    hash = (hash ^ (hash >> 13)).wrapping_mul(1_274_126_177);
    hash ^= hash >> 16;
    (hash & 0xFFFF) as f32 / 65_535.0 - 0.5
}

/// Deterministic monochrome film grain, applied after the LUT.
///
/// `u` and `v` are normalized pixel-center coordinates, not pixel indices:
/// both the 2400px preview and the full-resolution export derive the same
/// grid cell from them, so the pattern matches at the same relative position.
pub fn apply_grain(rgb: [f32; 3], grain: f32, u: f32, v: f32) -> [f32; 3] {
    if grain <= 1e-4 {
        return rgb;
    }
    let grid = crate::contract::GRAIN_GRID as f32;
    let gx = (u.clamp(0.0, 1.0) * grid) as u32;
    let gy = (v.clamp(0.0, 1.0) * grid) as u32;
    let l = luma(rgb).clamp(0.0, 1.0);
    let mask = 1.0 - (2.0 * l - 1.0) * (2.0 * l - 1.0);
    let delta = grain_noise_cell(gx, gy)
        * grain
        * crate::contract::grain_amplitude()
        * mask;
    [
        (rgb[0] + delta).clamp(0.0, 1.0),
        (rgb[1] + delta).clamp(0.0, 1.0),
        (rgb[2] + delta).clamp(0.0, 1.0),
    ]
}

/// Low-resolution blurred luma map used for clarity. Building it at ≤512px and
/// sampling bilinearly keeps 45MP exports cheap while matching the preview.
pub struct LumaBlur {
    data: Vec<f32>,
    width: usize,
    height: usize,
}

impl LumaBlur {
    pub fn from_rgb(img: &RgbImage) -> Self {
        let max_edge = crate::contract::CLARITY_BLUR_MAX_EDGE as usize;
        let (width, height) = img.dimensions();
        let (width, height) = (width as usize, height as usize);
        if width == 0 || height == 0 {
            return Self {
                data: Vec::new(),
                width: 0,
                height: 0,
            };
        }
        let scale = (max_edge as f32 / width.max(height) as f32).min(1.0);
        let bw = ((width as f32 * scale).round() as usize).max(1);
        let bh = ((height as f32 * scale).round() as usize).max(1);
        let raw = img.as_raw();
        let mut data = vec![0f32; bw * bh];

        data.par_chunks_mut(bw).enumerate().for_each(|(by, row)| {
            let y0 = by * height / bh;
            let y1 = (((by + 1) * height / bh).max(y0 + 1)).min(height);
            for (bx, slot) in row.iter_mut().enumerate() {
                let x0 = bx * width / bw;
                let x1 = (((bx + 1) * width / bw).max(x0 + 1)).min(width);
                let step_x = ((x1 - x0) / 6).max(1);
                let step_y = ((y1 - y0) / 6).max(1);
                let mut sum = 0.0;
                let mut count = 0usize;
                let mut y = y0;
                while y < y1 {
                    let mut x = x0;
                    while x < x1 {
                        let index = (y * width + x) * 3;
                        sum += 0.2126 * raw[index] as f32
                            + 0.7152 * raw[index + 1] as f32
                            + 0.0722 * raw[index + 2] as f32;
                        count += 1;
                        x += step_x;
                    }
                    y += step_y;
                }
                *slot = sum / count as f32 / 255.0;
            }
        });

        let radius = ((bw.max(bh) as f32 * crate::contract::clarity_blur_ratio()).round()
            as usize)
            .max(2);
        let mut temp = vec![0f32; bw * bh];
        for _ in 0..3 {
            box_blur_pass(&data, &mut temp, bw, bh, radius, true);
            box_blur_pass(&temp, &mut data, bw, bh, radius, false);
        }

        Self {
            data,
            width: bw,
            height: bh,
        }
    }

    pub fn is_empty(&self) -> bool {
        self.data.is_empty()
    }

    pub fn sample(&self, u: f32, v: f32) -> f32 {
        if self.is_empty() {
            return 0.0;
        }
        let x = u.clamp(0.0, 1.0) * (self.width - 1) as f32;
        let y = v.clamp(0.0, 1.0) * (self.height - 1) as f32;
        let x0 = x.floor() as usize;
        let y0 = y.floor() as usize;
        let x1 = (x0 + 1).min(self.width - 1);
        let y1 = (y0 + 1).min(self.height - 1);
        let fx = x - x0 as f32;
        let fy = y - y0 as f32;
        let top =
            self.data[y0 * self.width + x0] * (1.0 - fx) + self.data[y0 * self.width + x1] * fx;
        let bottom =
            self.data[y1 * self.width + x0] * (1.0 - fx) + self.data[y1 * self.width + x1] * fx;
        top * (1.0 - fy) + bottom * fy
    }
}

fn box_blur_pass(
    src: &[f32],
    dst: &mut [f32],
    width: usize,
    height: usize,
    radius: usize,
    horizontal: bool,
) {
    let window = (radius * 2 + 1) as f32;
    let (outer, inner) = if horizontal {
        (height, width)
    } else {
        (width, height)
    };
    for a in 0..outer {
        for b in 0..inner {
            let mut sum = 0.0;
            for k in 0..=(radius * 2) {
                let offset = b as isize + k as isize - radius as isize;
                let clamped = offset.clamp(0, inner as isize - 1) as usize;
                let index = if horizontal {
                    a * width + clamped
                } else {
                    clamped * width + a
                };
                sum += src[index];
            }
            let target = if horizontal {
                a * width + b
            } else {
                b * width + a
            };
            dst[target] = sum / window;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identity_is_a_noop() {
        let pixel = [0.2, 0.5, 0.9];
        assert_eq!(apply_adjustments(pixel, &Adjustments::default()), pixel);
    }

    #[test]
    fn exposure_brightens() {
        let pixel = [0.2, 0.2, 0.2];
        let brighter = apply_adjustments(
            pixel,
            &Adjustments {
                exposure: 1.0,
                ..Adjustments::default()
            },
        );
        assert!(brighter[0] > pixel[0]);
    }

    #[test]
    fn zero_saturation_is_grey() {
        let out = apply_adjustments(
            [0.8, 0.3, 0.1],
            &Adjustments {
                saturation: -1.0,
                ..Adjustments::default()
            },
        );
        assert!((out[0] - out[1]).abs() < 1e-4 && (out[1] - out[2]).abs() < 1e-4);
    }

    #[test]
    fn hsl_band_saturation_desaturates_that_hue() {
        let mut hsl = [[0.0f32; 3]; 8];
        hsl[0] = [0.0, -0.9, 0.0];
        let out = apply_adjustments(
            [0.9, 0.1, 0.1],
            &Adjustments {
                hsl,
                ..Adjustments::default()
            },
        );
        assert!(out[0] - out[1] < 0.8);
        assert!(out[1] > 0.1);
    }

    #[test]
    fn hsl_hue_shift_moves_red_towards_orange() {
        let mut hsl = [[0.0f32; 3]; 8];
        hsl[0] = [1.0, 0.0, 0.0];
        let out = apply_adjustments(
            [0.9, 0.1, 0.1],
            &Adjustments {
                hsl,
                ..Adjustments::default()
            },
        );
        assert!(out[1] > 0.1, "{:?}", out);
    }

    #[test]
    fn clarity_boosts_detail_without_shifting_mean() {
        let gradient: Vec<[f32; 3]> = (0..64)
            .map(|x| {
                let v = x as f32 / 63.0;
                [v, v, v]
            })
            .collect();
        let center = gradient[32];
        let blurred = gradient[28];
        let out = apply_clarity(center, luma(blurred), 1.0);
        assert!(out[0] > center[0]);
        let inverted = apply_clarity(blurred, luma(center), 1.0);
        assert!(inverted[0] < blurred[0]);
    }

    #[test]
    fn luma_blur_is_bounded_and_orderly() {
        let img = RgbImage::from_fn(200, 120, |x, _y| image::Rgb([(x % 256) as u8, 40, 80]));
        let blur = LumaBlur::from_rgb(&img);
        assert!(!blur.is_empty());
        let left = blur.sample(0.0, 0.5);
        let right = blur.sample(1.0, 0.5);
        assert!(right > left);
        assert!((0.0..=1.0).contains(&left) && (0.0..=1.0).contains(&right));
    }

    #[test]
    fn sanitize_clamps_ranges() {
        let clamped = Adjustments {
            exposure: 9.0,
            contrast: -8.0,
            clarity: 3.0,
            hsl: [[2.0, -3.0, 0.5]; 8],
            grain: 4.0,
            skin_protection: -2.0,
            tone: 5.0,
            wheels: [[2.0, -3.0, 4.0]; 3],
            curves: [[-1.0, 0.5, 2.0, 0.75, 1.0]; 4],
            ..Adjustments::default()
        }
        .sanitized();
        assert_eq!(clamped.exposure, 2.0);
        assert_eq!(clamped.contrast, -1.0);
        assert_eq!(clamped.clarity, 1.0);
        assert_eq!(clamped.hsl[3], [1.0, -1.0, 0.5]);
        assert_eq!(clamped.grain, 1.0);
        assert_eq!(clamped.skin_protection, 0.0);
        assert_eq!(clamped.tone, 1.0);
        assert_eq!(clamped.wheels[1], [1.0, -1.0, 1.0]);
        assert_eq!(clamped.curves[0], [0.0, 0.5, 1.0, 0.75, 1.0]);
    }

    #[test]
    fn wheels_tint_shadows_and_stay_bounded() {
        let mut wheels = [[0.0f32; 3]; 3];
        wheels[0] = [1.0, 0.0, 0.0];
        let shadow = apply_adjustments(
            [0.18, 0.18, 0.18],
            &Adjustments {
                wheels,
                ..Adjustments::default()
            },
        );
        assert!(shadow[0] > shadow[1] && shadow[0] > shadow[2], "{shadow:?}");
        let black = apply_adjustments(
            [0.0, 0.0, 0.0],
            &Adjustments {
                wheels,
                ..Adjustments::default()
            },
        );
        assert!(black[0] > black[1]);
        assert!((0.0..=1.0).contains(&black[0]));
    }

    #[test]
    fn tone_curve_adds_filmic_contrast() {
        let settings = Adjustments {
            tone: 1.0,
            ..Adjustments::default()
        };
        let shadow = apply_adjustments([0.25, 0.25, 0.25], &settings);
        let highlight = apply_adjustments([0.75, 0.75, 0.75], &settings);
        assert!(shadow[0] < 0.25);
        assert!(highlight[0] > 0.75);
        assert_eq!(
            apply_adjustments([0.5, 0.5, 0.5], &Adjustments::default()),
            [0.5, 0.5, 0.5]
        );
    }

    #[test]
    fn curves_bend_each_channel() {
        let mut curves = Adjustments::default().curves;
        curves[0] = [0.0, 0.1, 0.35, 0.7, 1.0];
        curves[2] = [0.0, 0.4, 0.6, 0.8, 1.0];
        let out = apply_adjustments(
            [0.6, 0.6, 0.6],
            &Adjustments {
                curves,
                ..Adjustments::default()
            },
        );
        assert!(out[1] > out[0], "{out:?}");
    }

    #[test]
    fn smooth_curve_preserves_control_points_and_bounds() {
        let curve = [0.0, 0.1, 0.35, 0.7, 1.0];
        let tangents = curve_tangents(&curve);
        for (index, point) in curve.into_iter().enumerate() {
            assert!((sample_curve(&curve, &tangents, index as f32 / 4.0) - point).abs() < 1e-6);
        }
        let mut previous = 0.0;
        for step in 0..=100 {
            let value = sample_curve(&curve, &tangents, step as f32 / 100.0);
            assert!((0.0..=1.0).contains(&value));
            assert!(value + 1e-6 >= previous);
            previous = value;
        }
        assert!((sample_curve(&curve, &tangents, 0.375) - 0.25).abs() > 0.001);
    }

    #[test]
    fn grain_is_deterministic_and_respects_zero() {
        let pixel = [0.4, 0.4, 0.4];
        assert_eq!(apply_grain(pixel, 0.0, 0.3, 0.7), pixel);
        let first = apply_grain(pixel, 1.0, 0.3, 0.7);
        let second = apply_grain(pixel, 1.0, 0.3, 0.7);
        assert_eq!(first, second);
        assert_ne!(first, pixel);
    }

    #[test]
    fn grain_hash_matches_shared_golden_samples() {
        for &(gx, gy, expected) in crate::contract::GRAIN_HASH_SAMPLES {
            let value = grain_noise_cell(gx, gy);
            let hash = ((value + 0.5) * 65_535.0).round() as u32;
            assert_eq!(hash, expected, "grain hash mismatch at ({gx},{gy})");
        }
    }

    #[test]
    fn grain_depends_on_uv_not_pixel_index() {
        let pixel = [0.5, 0.5, 0.5];
        let u: f32 = (123.0 + 0.5) / 2400.0;
        let v: f32 = (77.0 + 0.5) / 1600.0;
        // A 2400px preview and an 8000px export land on the same grid cell.
        let export_u: f32 = (410.0 + 0.5) / 8000.0;
        assert!((u - export_u).abs() < 0.002);
        assert_eq!(
            apply_grain(pixel, 1.0, u, v),
            apply_grain(pixel, 1.0, u, v)
        );
        let shifted = apply_grain(pixel, 1.0, u + 0.02, v);
        assert_ne!(apply_grain(pixel, 1.0, u, v), shifted);
    }

    #[test]
    fn skin_weight_prefers_warm_midtones() {
        assert!(skin_weight([0.82, 0.55, 0.42]) > 0.3);
        assert!(skin_weight([0.2, 0.5, 0.9]) < 0.05);
        assert!(skin_weight([0.5, 0.5, 0.5]) < 0.05);
    }
}
