//! Measures 16-bit PNG cost at 24MP and the precision lost by the current
//! 8-bit import path (`load_rgb_image` -> `to_rgb8`). Run from the workspace
//! root: `cargo run --release -p oc-core --example bit_depth`

use std::fs::File;
use std::io::BufWriter;
use std::path::Path;
use std::time::Instant;

use image::ImageEncoder;
use image::{codecs::jpeg::JpegEncoder, codecs::png::PngEncoder, ExtendedColorType};

const W: u32 = 6000;
const H: u32 = 4000;

fn synth(x: u32, y: u32, channel: u32) -> u16 {
    let mut state = x
        .wrapping_mul(1973)
        .wrapping_add(y.wrapping_mul(9277))
        .wrapping_add(channel.wrapping_mul(26699))
        .wrapping_mul(1664525)
        .wrapping_add(1013904223);
    state ^= state >> 13;
    let noise = ((state >> 16) & 0x3ff) as i32 - 512;
    let base = match channel {
        0 => x * 65535 / (W - 1),
        1 => y * 65535 / (H - 1),
        _ => (65535 - (x + y) * 65535 / (W + H - 2)),
    };
    (base as i32 + noise).clamp(0, 65535) as u16
}

fn main() {
    let out_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../target/eval");
    std::fs::create_dir_all(&out_dir).expect("create target/eval");

    let started = Instant::now();
    let mut raw16 = Vec::with_capacity(W as usize * H as usize * 6);
    for y in 0..H {
        for x in 0..W {
            for c in 0..3 {
                // image's PNG encoder expects native-endian 16-bit samples.
                raw16.extend_from_slice(&synth(x, y, c).to_ne_bytes());
            }
        }
    }
    println!("SYNTH_MS={}", started.elapsed().as_millis());

    let png_path = out_dir.join("24mp-16bit.png");
    let started = Instant::now();
    {
        let file = File::create(&png_path).expect("create png");
        let mut writer = BufWriter::new(file);
        let encoder = PngEncoder::new_with_quality(
            &mut writer,
            image::codecs::png::CompressionType::Fast,
            image::codecs::png::FilterType::Adaptive,
        );
        encoder
            .write_image(&raw16, W, H, ExtendedColorType::Rgb16)
            .expect("encode png16");
    }
    let png_bytes = std::fs::metadata(&png_path).expect("png metadata").len();
    println!("PNG16_ENCODE_MS={}", started.elapsed().as_millis());
    println!("PNG16_BYTES={png_bytes}");

    let started = Instant::now();
    let loaded = oc_core::image_io::load_rgb_image(&png_path).expect("decode png16");
    println!("PNG16_LOAD_MS={}", started.elapsed().as_millis());
    assert_eq!(loaded.dimensions(), (W, H));

    let mut match_round = 0u64;
    let mut match_trunc = 0u64;
    let mut err_round = 0f64;
    let mut err_trunc = 0f64;
    let mut peak_round = 0u8;
    let total = (W as u64) * (H as u64) * 3;
    for y in 0..H {
        for x in 0..W {
            let pixel = loaded.get_pixel(x, y);
            for c in 0..3usize {
                let v = synth(x, y, c as u32);
                let rounded = ((v as u32 * 255 + 32767) / 65535) as u8;
                let truncated = (v >> 8) as u8;
                let actual = pixel[c];
                if actual == rounded {
                    match_round += 1;
                }
                if actual == truncated {
                    match_trunc += 1;
                }
                let dr = actual.abs_diff(rounded);
                let dt = actual.abs_diff(truncated);
                err_round += dr as f64;
                err_trunc += dt as f64;
                peak_round = peak_round.max(dr);
            }
        }
    }
    println!("Q_MATCH_ROUND={match_round}/{total}");
    println!("Q_MATCH_TRUNC={match_trunc}/{total}");
    println!("Q_MEAN_ERR_ROUND={:.4}", err_round / total as f64);
    println!("Q_MEAN_ERR_TRUNC={:.4}", err_trunc / total as f64);
    println!("Q_PEAK_ERR_ROUND={peak_round}");

    let jpeg_path = out_dir.join("24mp-q95.jpg");
    let started = Instant::now();
    {
        let file = File::create(&jpeg_path).expect("create jpeg");
        let mut writer = BufWriter::new(file);
        let mut encoder = JpegEncoder::new_with_quality(&mut writer, 95);
        encoder
            .encode(
                loaded.as_raw(),
                loaded.width(),
                loaded.height(),
                ExtendedColorType::Rgb8,
            )
            .expect("encode jpeg");
    }
    let jpeg_bytes = std::fs::metadata(&jpeg_path).expect("jpeg metadata").len();
    println!("JPEG95_ENCODE_MS={}", started.elapsed().as_millis());
    println!("JPEG95_BYTES={jpeg_bytes}");
    println!(
        "JPEG95_SIZE_RATIO={:.2}",
        jpeg_bytes as f64 / png_bytes as f64
    );
}
