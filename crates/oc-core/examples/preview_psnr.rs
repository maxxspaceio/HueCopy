//! Measures preview-vs-export consistency on the real pipeline: the preview is
//! modeled as the app shows it (2400px q84 JPEG, trilinear LUT sampling), and
//! the export side is either a real exported JPEG (WIC) or a modeled q95 export.

use std::path::PathBuf;

use image::RgbImage;
use oc_core::export::apply_lut_to_image;
use oc_core::image_io::{encode_jpeg, load_rgb_image, resize_to_max};
use oc_core::lut::build_match_lut;
use oc_core::stats::compute_stats;

fn main() {
    let mut args = std::env::args().skip(1);
    let target = PathBuf::from(
        args.next()
            .expect("usage: preview_psnr <target> <reference> [strength] [exported.jpg]"),
    );
    let reference = PathBuf::from(
        args.next()
            .expect("usage: preview_psnr <target> <reference> [strength] [exported.jpg]"),
    );
    let strength: f32 = args
        .next()
        .map(|value| value.parse().expect("strength is a number"))
        .unwrap_or(1.0);
    let exported = args.next().map(PathBuf::from);

    let target_image = load_rgb_image(&target).expect("decode target");
    let reference_image = load_rgb_image(&reference).expect("decode reference");
    let reference_stats = compute_stats(&reference_image);
    let target_stats = compute_stats(&target_image);
    let lut_size = oc_core::lut::DEFAULT_LUT_SIZE;
    let lut = build_match_lut(&reference_stats, &target_stats, lut_size);

    // Preview: what WebView shows - box downscale, q84 JPEG, then LUT in WebGL.
    let small = resize_to_max(&target_image, 2400);
    let preview_jpeg = encode_jpeg(&small, 84).expect("encode preview");
    let preview_decoded = image::load_from_memory(&preview_jpeg)
        .expect("decode preview")
        .to_rgb8();
    let preview =
        apply_lut_to_image(preview_decoded, &lut, lut_size, strength).expect("preview lut");
    let preview_clean =
        apply_lut_to_image(small.clone(), &lut, lut_size, strength).expect("preview lut clean");

    // Export side: prefer the real exported JPEG from the app run.
    let export_small = match &exported {
        Some(path) => {
            let file = image::open(path).expect("decode exported jpeg").to_rgb8();
            println!(
                "export source: {} ({}x{})",
                path.display(),
                file.width(),
                file.height()
            );
            resize_to_max(&file, 2400)
        }
        None => {
            let styled = apply_lut_to_image(target_image.clone(), &lut, lut_size, strength)
                .expect("export lut");
            let bytes = encode_jpeg(&styled, 95).expect("encode export");
            let decoded = image::load_from_memory(&bytes)
                .expect("decode export")
                .to_rgb8();
            resize_to_max(&decoded, 2400)
        }
    };

    assert_eq!(
        preview.dimensions(),
        export_small.dimensions(),
        "preview and export sizes differ"
    );

    let styled_full =
        apply_lut_to_image(target_image, &lut, lut_size, strength).expect("order lut");
    let order_only = resize_to_max(&styled_full, 2400);
    println!(
        "diag: scale-order only      {:.2} dB",
        psnr(&preview_clean, &order_only)
    );
    println!(
        "diag: preview q84 jpeg       {:.2} dB",
        psnr(&preview, &preview_clean)
    );
    for quality in [90u8, 92, 95] {
        let bytes = encode_jpeg(&small, quality).expect("encode preview probe");
        let decoded = image::load_from_memory(&bytes)
            .expect("decode preview probe")
            .to_rgb8();
        let styled =
            apply_lut_to_image(decoded, &lut, lut_size, strength).expect("preview probe lut");
        println!(
            "diag: preview q{quality} jpeg       {:.2} dB (vs clean {:.2} dB)",
            psnr(&styled, &preview_clean),
            psnr(&styled, &export_small)
        );
    }

    let psnr = psnr(&preview, &export_small);
    println!(
        "size {}x{} strength {:.2} psnr {:.2} dB",
        preview.width(),
        preview.height(),
        strength,
        psnr
    );
    if psnr < 45.0 {
        eprintln!("PSNR below the 45 dB acceptance line");
        std::process::exit(1);
    }
}

fn psnr(a: &RgbImage, b: &RgbImage) -> f64 {
    let mut squared = 0.0f64;
    let mut samples = 0u64;
    for (pa, pb) in a.pixels().zip(b.pixels()) {
        for channel in 0..3 {
            let diff = pa[channel] as f64 - pb[channel] as f64;
            squared += diff * diff;
            samples += 1;
        }
    }
    let mse = squared / samples as f64;
    if mse <= 1e-9 {
        return f64::INFINITY;
    }
    10.0 * (255.0f64 * 255.0 / mse).log10()
}
