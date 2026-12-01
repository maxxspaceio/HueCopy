//! Probes whether `load_rgb_image` honours embedded ICC profiles.
//!
//! `samples/eval/icc-adobe-tagged.jpg` stores the same code values as
//! `icc-source.png` but carries an Adobe RGB (1998) profile;
//! `icc-managed-srgb.png` is the lcms-converted reference a colour-managed
//! decoder should produce. Run from the workspace root:
//! `cargo run --release -p oc-core --example icc_probe`

use std::path::PathBuf;

use image::RgbImage;
use oc_core::image_io::load_rgb_image;

fn sample_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../samples/eval")
}

fn diff(a: &RgbImage, b: &RgbImage) -> (f64, u8) {
    assert_eq!(a.dimensions(), b.dimensions());
    let mut sum = 0f64;
    let mut peak = 0u8;
    for (pa, pb) in a.pixels().zip(b.pixels()) {
        for c in 0..3 {
            let d = pa[c].abs_diff(pb[c]);
            sum += d as f64;
            peak = peak.max(d);
        }
    }
    let mean = sum / (a.width() as f64 * a.height() as f64 * 3.0);
    (mean, peak)
}

fn main() {
    let dir = sample_dir();
    let adobe = load_rgb_image(&dir.join("icc-adobe-tagged.jpg")).expect("adobe jpeg");
    let srgb = load_rgb_image(&dir.join("icc-srgb-tagged.jpg")).expect("srgb jpeg");
    let source = load_rgb_image(&dir.join("icc-source.png")).expect("source png");
    let managed = load_rgb_image(&dir.join("icc-managed-srgb.png")).expect("managed png");

    let (raw_mean, raw_peak) = diff(&adobe, &source);
    let (managed_mean, managed_peak) = diff(&adobe, &managed);
    let identical = adobe.as_raw() == srgb.as_raw();

    println!("adobe_vs_srgb_decode_identical={identical}");
    println!("adobe_vs_source_mean={raw_mean:.3} peak={raw_peak}");
    println!("adobe_vs_managed_mean={managed_mean:.3} peak={managed_peak}");
    if identical && managed_mean > 10.0 {
        println!("ICC_IGNORED: decode keeps the stored Adobe RGB code values");
    } else {
        println!("ICC_HONOURED_OR_UNEXPECTED: inspect numbers above");
    }
}
