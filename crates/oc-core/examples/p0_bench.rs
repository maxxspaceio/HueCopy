use std::path::Path;
use std::time::Instant;

use base64::{engine::general_purpose::STANDARD, Engine};
use oc_core::export::apply_lut_to_image;
use oc_core::image_io::{encode_jpeg, load_rgb_image, resize_to_max, save_image};
use oc_core::lut::build_match_lut;
use oc_core::stats::compute_stats;
use oc_core::DEFAULT_LUT_SIZE;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let target_path = args
        .get(1)
        .map(String::as_str)
        .unwrap_or("samples/target-45mp.jpg");
    let reference_path = args
        .get(2)
        .map(String::as_str)
        .unwrap_or("samples/reference-warm.jpg");
    let output_path = args
        .get(3)
        .map(String::as_str)
        .unwrap_or("samples/out-p0.jpg");

    let t0 = Instant::now();
    let target = load_rgb_image(Path::new(target_path)).expect("load target");
    let decode_ms = t0.elapsed().as_secs_f64() * 1000.0;

    let mp = target.width() as f64 * target.height() as f64 / 1_000_000.0;

    let t_resize = Instant::now();
    let preview_img = resize_to_max(&target, 2400);
    let resize_ms = t_resize.elapsed().as_secs_f64() * 1000.0;

    let t_preview_encode = Instant::now();
    let preview_bytes = encode_jpeg(&preview_img, 84).expect("preview encode");
    let preview_encode_ms = t_preview_encode.elapsed().as_secs_f64() * 1000.0;

    let t_b64 = Instant::now();
    let preview_b64 = STANDARD.encode(&preview_bytes);
    let b64_ms = t_b64.elapsed().as_secs_f64() * 1000.0;
    let preview_ms = resize_ms + preview_encode_ms + b64_ms;

    let t_thumb = Instant::now();
    let longest = target.width().max(target.height());
    let scale = 2400.0 / longest as f64;
    let thumb = image::imageops::thumbnail(
        &target,
        ((target.width() as f64 * scale).round() as u32).max(1),
        ((target.height() as f64 * scale).round() as u32).max(1),
    );
    let thumb_ms = t_thumb.elapsed().as_secs_f64() * 1000.0;
    let t_thumb_encode = Instant::now();
    let thumb_bytes = encode_jpeg(&thumb, 84).expect("thumb encode");
    let thumb_encode_ms = t_thumb_encode.elapsed().as_secs_f64() * 1000.0;

    let t_two_stage = Instant::now();
    let half = image::imageops::thumbnail(
        &target,
        (target.width() / 2).max(1),
        (target.height() / 2).max(1),
    );
    let two_stage_img =
        image::imageops::resize(&half, 2400, 1371, image::imageops::FilterType::Triangle);
    let two_stage_ms = t_two_stage.elapsed().as_secs_f64() * 1000.0;
    let t_two_encode = Instant::now();
    let two_stage_bytes = encode_jpeg(&two_stage_img, 84).expect("two stage encode");
    let two_stage_encode_ms = t_two_encode.elapsed().as_secs_f64() * 1000.0;
    std::fs::write("samples/preview-two-stage.jpg", &two_stage_bytes).ok();
    std::fs::write("samples/preview-area.jpg", &preview_bytes).ok();
    std::fs::write("samples/preview-thumbnail.jpg", &thumb_bytes).ok();

    let t_export_decode = Instant::now();
    let export_source = load_rgb_image(Path::new(target_path)).expect("reload target");
    let export_decode_ms = t_export_decode.elapsed().as_secs_f64() * 1000.0;

    let reference = load_rgb_image(Path::new(reference_path)).expect("load reference");

    let t2 = Instant::now();
    let target_stats = compute_stats(&target);
    let reference_stats = compute_stats(&reference);
    let stats_ms = t2.elapsed().as_secs_f64() * 1000.0;

    let t3 = Instant::now();
    let lut = build_match_lut(&reference_stats, &target_stats, DEFAULT_LUT_SIZE);
    let lut_ms = t3.elapsed().as_secs_f64() * 1000.0;

    let t4 = Instant::now();
    let graded =
        apply_lut_to_image(export_source, &lut, DEFAULT_LUT_SIZE, 0.75).expect("apply lut");
    let apply_ms = t4.elapsed().as_secs_f64() * 1000.0;

    let t5 = Instant::now();
    let bytes = encode_jpeg(&graded, 92).expect("encode jpeg");
    let encode_ms = t5.elapsed().as_secs_f64() * 1000.0;

    let t_q90 = Instant::now();
    let bytes90 = encode_jpeg(&graded, 90).expect("encode jpeg 90");
    let encode90_ms = t_q90.elapsed().as_secs_f64() * 1000.0;

    let t6 = Instant::now();
    save_image(&graded, Path::new(output_path), 92).expect("save");
    let save_ms = t6.elapsed().as_secs_f64() * 1000.0;

    println!("source            {target_path}");
    println!("reference         {reference_path}");
    println!("megapixels        {mp:.1} MP");
    println!(
        "preview           {}x{} ({} b64 chars)",
        preview_img.width(),
        preview_img.height(),
        preview_b64.len()
    );
    println!("decode            {decode_ms:.1} ms");
    println!("resize area       {resize_ms:.1} ms");
    println!("preview encode    {preview_encode_ms:.1} ms");
    println!("preview base64    {b64_ms:.1} ms");
    println!("preview total     {preview_ms:.1} ms");
    println!(
        "thumbnail total   {:.1} ms ({} bytes)",
        thumb_ms + thumb_encode_ms,
        thumb_bytes.len()
    );
    println!(
        "two-stage total   {:.1} ms (resize {:.1} + encode {:.1}, {} bytes)",
        two_stage_ms + two_stage_encode_ms,
        two_stage_ms,
        two_stage_encode_ms,
        two_stage_bytes.len()
    );
    println!("stats both        {stats_ms:.1} ms");
    println!("build 33^3 LUT    {lut_ms:.1} ms");
    println!("export decode     {export_decode_ms:.1} ms");
    println!("apply LUT         {apply_ms:.1} ms");
    println!(
        "encode JPEG       {encode_ms:.1} ms ({} bytes)",
        bytes.len()
    );
    println!(
        "encode JPEG q90   {encode90_ms:.1} ms ({} bytes)",
        bytes90.len()
    );
    println!("save file         {save_ms:.1} ms");
    println!(
        "first preview     {:.1} ms",
        decode_ms + preview_ms + stats_ms * 0.0
    );
    println!(
        "native export     {:.1} ms",
        export_decode_ms + apply_ms + encode_ms
    );
    println!("export total      {:.1} ms", apply_ms + encode_ms);

    let t_cached_apply = Instant::now();
    let cached_graded =
        apply_lut_to_image(target, &lut, DEFAULT_LUT_SIZE, 0.75).expect("cached apply");
    let cached_apply_ms = t_cached_apply.elapsed().as_secs_f64() * 1000.0;
    let t_cached_encode = Instant::now();
    let cached_bytes = encode_jpeg(&cached_graded, 92).expect("cached encode");
    let cached_encode_ms = t_cached_encode.elapsed().as_secs_f64() * 1000.0;
    println!("cached apply      {cached_apply_ms:.1} ms");
    println!("cached encode     {cached_encode_ms:.1} ms");
    println!(
        "export via cache  {:.1} ms ({} bytes)",
        cached_apply_ms + cached_encode_ms,
        cached_bytes.len()
    );
}
