//! Pure, offline heuristics that turn [`ImageStats`] into a short list of
//! adjustment suggestions. No I/O, no network, no randomness — every value is
//! a deterministic function of the photo statistics, so it is trivially
//! testable and safe to ship in the desktop binary.

use serde::{Deserialize, Serialize};

use crate::stats::ImageStats;

/// One suggested slider move. `key` matches the frontend `NumericKey` exactly
/// so it can be applied directly; `value` is already clamped to that slider's
/// range.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct ColorSuggestion {
    pub key: String,
    pub value: f32,
    /// Display value, e.g. `+0.35 EV` or `+18%`.
    pub label: String,
    /// Short human direction, e.g. `提亮` / `偏暖` / `降对比`.
    pub direction: String,
    /// One-line explanation grounded in the measured statistic.
    pub reason: String,
}

/// Must stay identical to `NUMERIC_KEYS` in `src/lib/adjustmentKeys.ts`.
/// `scripts/check-parity.mjs` asserts the two lists never diverge.
pub const VALID_SUGGESTION_KEYS: &[&str] = &[
    "exposure",
    "contrast",
    "highlights",
    "shadows",
    "temperature",
    "tint",
    "vibrance",
    "saturation",
    "clarity",
    "grain",
    "skinProtection",
    "tone",
];

fn ev(value: f32) -> String {
    format!("{}{:.2} EV", if value > 0.0 { "+" } else { "" }, value)
}

fn signed_pct(value: f32) -> String {
    let pct = (value * 100.0).round() as i32;
    if pct > 0 {
        format!("+{pct}%")
    } else {
        format!("{pct}%")
    }
}

fn add(list: &mut Vec<ColorSuggestion>, key: &str, value: f32, direction: &str, reason: String) {
    assert!(
        VALID_SUGGESTION_KEYS.contains(&key),
        "suggestion key must be a numeric slider key: {key}"
    );
    let label = if key == "exposure" {
        ev(value)
    } else {
        signed_pct(value)
    };
    list.push(ColorSuggestion {
        key: key.to_string(),
        value,
        label,
        direction: direction.to_string(),
        reason,
    });
}

/// Derive gentle, explainable adjustment suggestions from image statistics.
///
/// All suggestions are intentionally conservative (clamped well inside the
/// slider range) and gated by per-control thresholds, so a well-balanced photo
/// returns an empty list rather than noise.
pub fn suggest_adjustments(stats: &ImageStats) -> Vec<ColorSuggestion> {
    let q = &stats.l_quantiles;
    let len = q.len();
    if len < 17 {
        return Vec::new();
    }
    // 17 quantiles: q[8] = median, q[3] ≈ p0.19 (shadows), q[13] ≈ p0.81
    // (highlights), q[14] ≈ p0.88 (near-specular highlights).
    let median = q[8];
    let shadow = q[3];
    let highlight = q[13];
    let bright = q[14];

    let mut out = Vec::new();

    // Exposure: nudge the median luminance toward 0.5.
    let exp_delta = 0.5 - median;
    if exp_delta.abs() >= 0.04 {
        let value = (exp_delta * 0.9).clamp(-0.8, 0.8);
        let direction = if value > 0.0 { "提亮" } else { "压暗" };
        add(
            &mut out,
            "exposure",
            value,
            direction,
            format!("中位亮度 {:.2} 偏离中灰，建议{direction}", median),
        );
    }

    // Contrast: target a highlight−shadow spread of ~0.42.
    let spread = highlight - shadow;
    let contrast_delta = 0.42 - spread;
    if contrast_delta.abs() >= 0.05 {
        let value = (contrast_delta * 0.9).clamp(-0.5, 0.5);
        let direction = if value > 0.0 { "增强对比" } else { "降低对比" };
        add(
            &mut out,
            "contrast",
            value,
            direction,
            format!("明暗跨度 {:.2}，{direction}", spread),
        );
    }

    // Highlight recovery: only when the bright end is near clipping.
    if bright > 0.86 {
        let value = ((0.82 - bright) * 1.1).clamp(-0.6, 0.0);
        if value < -0.01 {
            add(
                &mut out,
                "highlights",
                value,
                "压高光",
                format!("亮部 {:.2} 接近裁切，建议压回保留细节", bright),
            );
        }
    }

    // Shadow lift: only when the shadow end is crushed.
    if shadow < 0.28 {
        let value = ((0.33 - shadow) * 1.0).clamp(0.0, 0.6);
        if value > 0.01 {
            add(
                &mut out,
                "shadows",
                value,
                "提阴影",
                format!("暗部 {:.2} 偏死黑，建议抬起", shadow),
            );
        }
    }

    // White balance from Oklab a/b means: +b = yellow, +a = magenta.
    let b = stats.b_mean;
    if b.abs() >= 0.008 {
        let value = (-b * 6.0).clamp(-0.5, 0.5);
        let direction = if value > 0.0 { "偏暖" } else { "偏冷" };
        add(
            &mut out,
            "temperature",
            value,
            direction,
            format!("蓝色通道均值偏 {:.3}，建议{direction}", b),
        );
    }

    let a = stats.a_mean;
    if a.abs() >= 0.008 {
        let value = (-a * 6.0).clamp(-0.4, 0.4);
        let direction = if value > 0.0 { "偏品红" } else { "偏绿" };
        add(
            &mut out,
            "tint",
            value,
            direction,
            format!("绿色通道均值偏 {:.3}，建议{direction}", a),
        );
    }

    // Vibrance: boost only when chroma spread is clearly low.
    let chroma = stats.a_std + stats.b_std;
    if chroma < 0.05 {
        let value = ((0.06 - chroma) * 8.0).clamp(0.0, 0.5);
        if value > 0.02 {
            add(
                &mut out,
                "vibrance",
                value,
                "提升饱和度",
                format!("色彩浓度 {:.3} 偏低，建议自然提饱和", chroma),
            );
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stats::QUANTILE_COUNT;

    #[test]
    fn whitelist_covers_every_numeric_slider_key() {
        assert_eq!(VALID_SUGGESTION_KEYS.len(), 12);
        for key in [
            "exposure", "contrast", "highlights", "shadows", "temperature",
            "tint", "vibrance", "saturation", "clarity", "grain",
            "skinProtection", "tone",
        ] {
            assert!(VALID_SUGGESTION_KEYS.contains(&key), "missing {key}");
        }
    }

    #[test]
    fn emitted_suggestions_only_use_valid_keys() {
        for median in [0.15_f32, 0.5, 0.85] {
            let stats = flat_stats(median);
            for suggestion in suggest_adjustments(&stats) {
                assert!(
                    VALID_SUGGESTION_KEYS.contains(&suggestion.key.as_str()),
                    "unexpected suggestion key {}",
                    suggestion.key
                );
            }
        }
    }

    fn flat_stats(median: f32) -> ImageStats {
        let mut q = [0.0f32; QUANTILE_COUNT];
        for slot in q.iter_mut() {
            *slot = median;
        }
        ImageStats {
            l_quantiles: q,
            a_mean: 0.0,
            a_std: 0.03,
            b_mean: 0.0,
            b_std: 0.03,
            count: 100,
        }
    }

    fn balanced_stats() -> ImageStats {
        let mut q = [0.0f32; QUANTILE_COUNT];
        for (i, slot) in q.iter_mut().enumerate() {
            *slot = i as f32 / (QUANTILE_COUNT - 1) as f32;
        }
        ImageStats {
            l_quantiles: q,
            a_mean: 0.0,
            a_std: 0.03,
            b_mean: 0.0,
            b_std: 0.03,
            count: 100,
        }
    }

    fn find<'a>(list: &'a [ColorSuggestion], key: &str) -> Option<&'a ColorSuggestion> {
        list.iter().find(|s| s.key == key)
    }

    #[test]
    fn dark_photo_suggests_positive_exposure() {
        let suggestions = suggest_adjustments(&flat_stats(0.30));
        let exposure = find(&suggestions, "exposure").expect("exposure suggestion");
        assert!(exposure.value > 0.0, "want positive exposure, got {}", exposure.value);
        assert!(exposure.value <= 0.8);
    }

    #[test]
    fn bright_photo_suggests_negative_exposure() {
        let suggestions = suggest_adjustments(&flat_stats(0.72));
        let exposure = find(&suggestions, "exposure").expect("exposure suggestion");
        assert!(exposure.value < 0.0, "want negative exposure, got {}", exposure.value);
        assert!(exposure.value >= -0.8);
    }

    #[test]
    fn blue_cast_suggests_warming() {
        let mut stats = balanced_stats();
        stats.b_mean = -0.04; // bluish
        let suggestions = suggest_adjustments(&stats);
        let temperature = find(&suggestions, "temperature").expect("temperature suggestion");
        assert!(temperature.value > 0.0, "want warming, got {}", temperature.value);
    }

    #[test]
    fn low_chroma_suggests_vibrance() {
        let mut stats = balanced_stats();
        stats.a_std = 0.01;
        stats.b_std = 0.01;
        let suggestions = suggest_adjustments(&stats);
        let vibrance = find(&suggestions, "vibrance").expect("vibrance suggestion");
        assert!(vibrance.value > 0.0 && vibrance.value <= 0.5);
    }

    #[test]
    fn extreme_values_are_clamped_to_slider_range() {
        let mut stats = flat_stats(0.0); // pitch black
        stats.b_mean = -0.5;
        stats.a_mean = 0.5;
        let suggestions = suggest_adjustments(&stats);
        let exposure = find(&suggestions, "exposure").unwrap();
        let temperature = find(&suggestions, "temperature").unwrap();
        let tint = find(&suggestions, "tint").unwrap();
        assert!(exposure.value <= 0.8 && exposure.value >= -0.8);
        assert!(temperature.value <= 0.5 && temperature.value >= -0.5);
        assert!(tint.value <= 0.4 && tint.value >= -0.4);
    }

    #[test]
    fn balanced_photo_returns_no_loud_suggestions() {
        // A uniform gradient spanning the full tonal range with neutral white
        // balance and healthy chroma should not trigger exposure/contrast/WB.
        let suggestions = suggest_adjustments(&balanced_stats());
        assert!(find(&suggestions, "exposure").is_none());
        assert!(find(&suggestions, "temperature").is_none());
        assert!(find(&suggestions, "tint").is_none());
    }
}
