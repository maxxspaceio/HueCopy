use std::fs::File;
use std::io::{BufReader, BufWriter, Cursor, Write};
use std::path::Path;

use base64::{engine::general_purpose::STANDARD, Engine};
use image::{
    codecs::{jpeg::JpegEncoder, png::PngEncoder, tiff::TiffEncoder},
    DynamicImage, ExtendedColorType, ImageDecoder, ImageEncoder, RgbImage,
};
use moxcms::{ColorProfile, DataColorSpace, Layout, TransformOptions};
use rayon::prelude::*;
use serde::Serialize;

#[derive(Debug, thiserror::Error)]
pub enum ImageIoError {
    #[error("failed to read image file: {0}")]
    Io(#[from] std::io::Error),
    #[error("failed to decode image: {0}")]
    Decode(#[from] image::ImageError),
    #[error("failed to encode image: {0}")]
    Encode(String),
    #[error("unsupported output format: {0}")]
    UnsupportedFormat(String),
    #[error("invalid ICC profile: {0}")]
    InvalidIccProfile(String),
    #[error("invalid export option: {0}")]
    InvalidOption(String),
}

#[derive(Debug, Clone)]
pub struct Preview {
    pub width: u32,
    pub height: u32,
    pub data_url: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum OutputColorSpace {
    #[default]
    Srgb,
    DisplayP3,
}

impl OutputColorSpace {
    pub fn parse(value: &str) -> Result<Self, ImageIoError> {
        match value.trim().to_ascii_lowercase().as_str() {
            "srgb" => Ok(Self::Srgb),
            "display-p3" => Ok(Self::DisplayP3),
            other => Err(ImageIoError::InvalidOption(format!(
                "不支持的输出色彩空间: {other}"
            ))),
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Srgb => "srgb",
            Self::DisplayP3 => "display-p3",
        }
    }

    fn profile(self) -> ColorProfile {
        match self {
            Self::Srgb => ColorProfile::new_srgb(),
            Self::DisplayP3 => ColorProfile::new_display_p3(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OutputFormat {
    Png,
    Jpeg,
    Tiff,
}

impl OutputFormat {
    pub fn parse(value: &str) -> Result<Self, ImageIoError> {
        match value.trim().to_ascii_lowercase().as_str() {
            "png" => Ok(Self::Png),
            "jpg" | "jpeg" => Ok(Self::Jpeg),
            "tif" | "tiff" => Ok(Self::Tiff),
            other => Err(ImageIoError::UnsupportedFormat(other.to_string())),
        }
    }
}

/// EXIF fields are omitted from JSON when absent in the source file.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExifMetadata {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub camera_make: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub camera_model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lens_model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub captured_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub iso: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub aperture: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shutter_speed: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub focal_length: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub orientation: Option<u32>,
}

#[derive(Debug, Clone)]
pub struct LoadedImage {
    /// Canonical working pixels: oriented, RGB and converted to sRGB.
    pub image: RgbImage,
    pub source_color_space: String,
    pub has_icc_profile: bool,
    pub exif: ExifMetadata,
}

fn profile_color_space(profile: &ColorProfile) -> String {
    if profile.color_space != DataColorSpace::Rgb {
        return format!("{:?}", profile.color_space);
    }
    let srgb = ColorProfile::new_srgb();
    let p3 = ColorProfile::new_display_p3();
    let adobe = ColorProfile::new_adobe_rgb();
    let primaries_close = |a: &ColorProfile, b: &ColorProfile| {
        [a.red_colorant, a.green_colorant, a.blue_colorant]
            .iter()
            .zip([b.red_colorant, b.green_colorant, b.blue_colorant].iter())
            .all(|(x, y)| {
                (x.x - y.x).abs() < 0.002 && (x.y - y.y).abs() < 0.002 && (x.z - y.z).abs() < 0.002
            })
    };
    if primaries_close(profile, &p3) {
        "Display P3".into()
    } else if primaries_close(profile, &adobe) {
        "Adobe RGB".into()
    } else if primaries_close(profile, &srgb) {
        "sRGB".into()
    } else {
        "RGB (other profile)".into()
    }
}

pub fn load_rgb_image_info(path: &Path) -> Result<LoadedImage, ImageIoError> {
    #[cfg(windows)]
    if uses_wic_decoder(path) {
        let image = crate::wic_decode::decode(path).map_err(|error| {
            ImageIoError::Decode(image::ImageError::IoError(std::io::Error::other(format!(
                "WIC 无法解码此 HEIC/RAW 文件，请安装对应的 Windows 编解码器: {error}"
            ))))
        })?;
        let exif = read_exif_metadata_from_file(path);
        // WIC returns the stored pixel grid, so honour the EXIF orientation
        // exactly like the standard decoder path does.
        let image = apply_orientation(
            DynamicImage::ImageRgb8(image),
            exif.orientation.unwrap_or(1),
        )
        .to_rgb8();
        return Ok(LoadedImage {
            image,
            source_color_space: "sRGB (WIC decoded; source profile not verified)".into(),
            has_icc_profile: false,
            exif,
        });
    }
    let file = File::open(path)?;
    let mut decoder = image::ImageReader::new(BufReader::new(file))
        .with_guessed_format()?
        .into_decoder()?;
    let icc_profile = decoder.icc_profile()?;
    let exif_bytes = decoder.exif_metadata()?;
    let exif = match &exif_bytes {
        Some(bytes) => read_exif_metadata(bytes),
        None => read_exif_metadata_from_file(path),
    };
    let orientation = exif
        .orientation
        .or_else(|| {
            decoder
                .orientation()
                .ok()
                .map(|value| u32::from(value.to_exif()))
        })
        .unwrap_or(1);
    let decoded = image::DynamicImage::from_decoder(decoder)?;
    let oriented = apply_orientation(decoded, orientation);
    let mut image = oriented.to_rgb8();

    let has_icc_profile = icc_profile.is_some();
    let source_color_space = match &icc_profile {
        Some(bytes) => {
            let profile = ColorProfile::new_from_slice(bytes)
                .map_err(|error| ImageIoError::InvalidIccProfile(error.to_string()))?;
            let label = profile_color_space(&profile);
            if profile.color_space == DataColorSpace::Rgb {
                convert_rgb(&mut image, &profile, &ColorProfile::new_srgb())?;
            } else if profile.color_space == DataColorSpace::Cmyk {
                return Err(ImageIoError::InvalidIccProfile(
                    "CMYK ICC 转换暂不支持；请先转换为 RGB TIFF/JPEG".into(),
                ));
            }
            label
        }
        None => match oriented.color() {
            image::ColorType::L8 | image::ColorType::La8 => "Grayscale (assumed sRGB)".into(),
            _ => "sRGB (assumed; no ICC profile)".into(),
        },
    };
    Ok(LoadedImage {
        image,
        source_color_space,
        has_icc_profile,
        exif,
    })
}

pub fn load_rgb_image(path: &Path) -> Result<RgbImage, ImageIoError> {
    Ok(load_rgb_image_info(path)?.image)
}

#[cfg(windows)]
fn uses_wic_decoder(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|value| value.to_str())
            .map(|value| value.to_ascii_lowercase())
            .as_deref(),
        Some(
            "heic" | "heif" | "raw" | "dng" | "cr2" | "cr3" | "nef" | "arw" | "raf" | "orf" | "rw2"
        )
    )
}

fn convert_rgb(
    image: &mut RgbImage,
    source: &ColorProfile,
    destination: &ColorProfile,
) -> Result<(), ImageIoError> {
    let transform = source
        .create_transform_8bit(
            Layout::Rgb,
            destination,
            Layout::Rgb,
            TransformOptions {
                // ICC TRC tags are authoritative; some CICP transfer codes are
                // interpreted differently by the fast CICP path.
                allow_use_cicp_transfer: false,
                ..TransformOptions::default()
            },
        )
        .map_err(|error| ImageIoError::InvalidIccProfile(error.to_string()))?;
    let mut transformed = vec![0u8; image.as_raw().len()];
    transform
        .transform(image.as_raw(), &mut transformed)
        .map_err(|error| ImageIoError::InvalidIccProfile(error.to_string()))?;
    *image = RgbImage::from_raw(image.width(), image.height(), transformed)
        .ok_or_else(|| ImageIoError::InvalidIccProfile("转换缓冲区尺寸无效".into()))?;
    Ok(())
}

pub fn make_preview(
    img: &RgbImage,
    max_edge: u32,
    jpeg_quality: u8,
) -> Result<Preview, ImageIoError> {
    let small = resize_to_max(img, max_edge);
    let bytes = encode_jpeg(&small, jpeg_quality)?;
    Ok(Preview {
        width: small.width(),
        height: small.height(),
        data_url: format!("data:image/jpeg;base64,{}", STANDARD.encode(bytes)),
    })
}

pub fn resize_to_max(img: &RgbImage, max_edge: u32) -> RgbImage {
    let (width, height) = img.dimensions();
    let longest = width.max(height);
    if max_edge == 0 || longest <= max_edge {
        return img.clone();
    }

    let scale = max_edge as f64 / longest as f64;
    let new_width = ((width as f64 * scale).round() as u32).max(1);
    let new_height = ((height as f64 * scale).round() as u32).max(1);
    downscale_area(img, new_width, new_height)
}

/// Box-filter downscale that averages every source pixel exactly once. For big
/// camera JPEGs this is 5-8x faster than `imageops::resize` while matching its
/// quality for the 6-8x reduction used by previews.
fn downscale_area(img: &RgbImage, new_width: u32, new_height: u32) -> RgbImage {
    let (src_width, src_height) = img.dimensions();
    if src_width == 0 || src_height == 0 || new_width == 0 || new_height == 0 {
        return RgbImage::new(new_width.max(1), new_height.max(1));
    }
    if src_width == new_width && src_height == new_height {
        return img.clone();
    }

    let src = img.as_raw();
    let src_stride = src_width as usize * 3;

    let mut x_start = vec![0usize; new_width as usize];
    let mut x_end = vec![0usize; new_width as usize];
    let mut x_area = vec![0u64; new_width as usize];
    for dest_x in 0..new_width as usize {
        let start = (dest_x as u64 * src_width as u64 / new_width as u64) as usize;
        let end = ((dest_x as u64 + 1) * src_width as u64 / new_width as u64) as usize;
        let end = end.max(start + 1).min(src_width as usize);
        let start = start.min(src_width as usize - 1);
        x_start[dest_x] = start;
        x_end[dest_x] = end;
        x_area[dest_x] = (end - start) as u64;
    }

    let dest_stride = new_width as usize * 3;
    let mut out = vec![0u8; dest_stride * new_height as usize];

    out.par_chunks_mut(dest_stride)
        .enumerate()
        .for_each(|(dest_y, row)| {
            let src_y0 = (dest_y as u64 * src_height as u64 / new_height as u64) as usize;
            let src_y1 = (((dest_y as u64 + 1) * src_height as u64 / new_height as u64) as usize)
                .max(src_y0 + 1)
                .min(src_height as usize);
            let rows = (src_y1 - src_y0) as u64;

            for (dest_x, pixel) in row.chunks_exact_mut(3).enumerate() {
                let start = x_start[dest_x];
                let end = x_end[dest_x];
                let mut sum = [0u64; 3];
                for src_y in src_y0..src_y1 {
                    let src_row = &src[src_y * src_stride..(src_y + 1) * src_stride];
                    for source in src_row[start * 3..end * 3].chunks_exact(3) {
                        sum[0] += source[0] as u64;
                        sum[1] += source[1] as u64;
                        sum[2] += source[2] as u64;
                    }
                }
                let area = rows * x_area[dest_x];
                let half = area / 2;
                pixel[0] = ((sum[0] + half) / area) as u8;
                pixel[1] = ((sum[1] + half) / area) as u8;
                pixel[2] = ((sum[2] + half) / area) as u8;
            }
        });

    RgbImage::from_raw(new_width, new_height, out)
        .expect("downscale_area allocated a buffer matching its dimensions")
}

pub fn encode_jpeg(img: &RgbImage, quality: u8) -> Result<Vec<u8>, ImageIoError> {
    let mut buffer = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(&mut buffer, quality.clamp(1, 100));
    encoder
        .encode(
            img.as_raw(),
            img.width(),
            img.height(),
            image::ExtendedColorType::Rgb8,
        )
        .map_err(|error| ImageIoError::Encode(error.to_string()))?;
    Ok(buffer)
}

pub fn save_image(img: &RgbImage, path: &Path, jpeg_quality: u8) -> Result<(), ImageIoError> {
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    if extension == "webp" {
        return img
            .save_with_format(path, image::ImageFormat::WebP)
            .map_err(|error| ImageIoError::Encode(error.to_string()));
    }
    let format = OutputFormat::parse(&extension)?;
    save_color_managed_image(img, path, format, OutputColorSpace::Srgb, 8, jpeg_quality)
}

/// Converts canonical 8-bit sRGB working pixels into the requested output space
/// and embeds that space's ICC profile. TIFF 16-bit stores each 8-bit sample in
/// both bytes (value << 8); it is a 16-bit container, not a 16-bit processing pipeline.
pub fn save_color_managed_image(
    img: &RgbImage,
    path: &Path,
    format: OutputFormat,
    color_space: OutputColorSpace,
    bit_depth: u8,
    quality: u8,
) -> Result<(), ImageIoError> {
    if !matches!(bit_depth, 8 | 16) {
        return Err(ImageIoError::InvalidOption("位深度必须为 8 或 16".into()));
    }
    // 16-bit is a TIFF-only container option. Other formats silently fall back
    // to 8-bit instead of failing the whole export: the grading pipeline is
    // 8-bit regardless, so writing 16-bit would not add precision anyway.
    let effective_bit_depth = if format == OutputFormat::Tiff {
        bit_depth
    } else {
        8
    };
    if img.width() == 0 || img.height() == 0 {
        return Err(ImageIoError::InvalidOption("图像尺寸不能为零".into()));
    }
    let profile = color_space.profile();
    let icc = profile
        .encode()
        .map_err(|error| ImageIoError::InvalidIccProfile(error.to_string()))?;
    let mut image = img.clone();
    if color_space != OutputColorSpace::Srgb {
        convert_rgb(&mut image, &ColorProfile::new_srgb(), &profile)?;
    }
    let file = File::create(path)?;
    let mut writer = BufWriter::new(file);
    let result = match (format, effective_bit_depth) {
        (OutputFormat::Png, 8) => encode_png(&image, &icc, &mut writer),
        (OutputFormat::Jpeg, 8) => encode_jpeg_with_icc(&image, quality, &icc, &mut writer),
        (OutputFormat::Tiff, 8) => encode_tiff(&image, 8, &icc, &mut writer),
        (OutputFormat::Tiff, 16) => encode_tiff(&image, 16, &icc, &mut writer),
        _ => unreachable!("validated format and bit-depth combination"),
    };
    result?;
    writer.flush()?;
    Ok(())
}

fn encode_png(image: &RgbImage, icc: &[u8], writer: &mut impl Write) -> Result<(), ImageIoError> {
    let mut encoder = PngEncoder::new_with_quality(
        writer,
        image::codecs::png::CompressionType::Default,
        image::codecs::png::FilterType::Adaptive,
    );
    encoder
        .set_icc_profile(icc.to_vec())
        .map_err(|error| ImageIoError::Encode(error.to_string()))?;
    encoder
        .write_image(
            image.as_raw(),
            image.width(),
            image.height(),
            ExtendedColorType::Rgb8,
        )
        .map_err(|error| ImageIoError::Encode(error.to_string()))
}

fn encode_jpeg_with_icc(
    image: &RgbImage,
    quality: u8,
    icc: &[u8],
    writer: &mut impl Write,
) -> Result<(), ImageIoError> {
    let mut encoder = JpegEncoder::new_with_quality(writer, quality.clamp(1, 100));
    encoder
        .set_icc_profile(icc.to_vec())
        .map_err(|error| ImageIoError::Encode(error.to_string()))?;
    encoder
        .encode(
            image.as_raw(),
            image.width(),
            image.height(),
            ExtendedColorType::Rgb8,
        )
        .map_err(|error| ImageIoError::Encode(error.to_string()))
}

fn encode_tiff(
    image: &RgbImage,
    bit_depth: u8,
    icc: &[u8],
    writer: &mut impl Write,
) -> Result<(), ImageIoError> {
    let mut output = Cursor::new(Vec::new());
    let mut encoder = TiffEncoder::new(&mut output);
    encoder
        .set_icc_profile(icc.to_vec())
        .map_err(|error| ImageIoError::Encode(error.to_string()))?;
    let (width, height) = image.dimensions();
    let result = if bit_depth == 16 {
        let raw: Vec<u8> = image
            .as_raw()
            .iter()
            .flat_map(|sample| [*sample, *sample])
            .collect();
        encoder.write_image(&raw, width, height, ExtendedColorType::Rgb16)
    } else {
        encoder.write_image(image.as_raw(), width, height, ExtendedColorType::Rgb8)
    };
    result.map_err(|error| ImageIoError::Encode(error.to_string()))?;
    writer
        .write_all(output.get_ref())
        .map_err(|error| ImageIoError::Encode(error.to_string()))
}

/// Rough preflight estimate, not a prediction of encoded size. JPEG assumes
/// 4:2:2 and quality-dependent bits/pixel; PNG assumes typical photographic
/// entropy; TIFF uses uncompressed sample storage plus a small metadata margin.
pub fn estimate_output_bytes(
    width: u32,
    height: u32,
    format: &str,
    quality: u8,
    bit_depth: u8,
) -> Result<u64, ImageIoError> {
    let format = OutputFormat::parse(format)?;
    let pixels = u64::from(width)
        .checked_mul(u64::from(height))
        .filter(|_| width > 0 && height > 0)
        .ok_or_else(|| ImageIoError::InvalidOption("图像尺寸无效或溢出".into()))?;
    let quality = quality.clamp(1, 100) as f64 / 100.0;
    // Non-TIFF formats are always 8-bit; do not reject an otherwise valid
    // estimate just because a stale 16-bit preference was passed through.
    let effective_bit_depth = if format == OutputFormat::Tiff {
        bit_depth
    } else {
        8
    };
    let bytes_per_pixel = match (format, effective_bit_depth) {
        (OutputFormat::Png, 8) => 1.5,
        (OutputFormat::Jpeg, 8) => 0.18 + 1.7 * quality * quality,
        (OutputFormat::Tiff, 8 | 16) => 3.0 * f64::from(effective_bit_depth) / 8.0,
        _ => {
            return Err(ImageIoError::InvalidOption(
                "位深度必须为 8 或 16".into(),
            ))
        }
    };
    let raw_bytes = pixels
        .checked_mul((bytes_per_pixel * 3.0).ceil() as u64)
        .ok_or_else(|| ImageIoError::InvalidOption("图像尺寸溢出".into()))?;
    usize::try_from(raw_bytes).map_err(|_| ImageIoError::InvalidOption("图像尺寸溢出".into()))?;
    Ok((pixels as f64 * bytes_per_pixel + 4096.0).ceil() as u64)
}

fn exif_field<T>(
    exif: &exif::Exif,
    tag: exif::Tag,
    context: exif::In,
    get: impl Fn(&exif::Value) -> Option<T>,
) -> Option<T> {
    let field = exif
        .get_field(tag, context)
        .or_else(|| exif.fields().find(|field| field.tag == tag))?;
    get(&field.value)
}

fn exif_text(exif: &exif::Exif, tag: exif::Tag) -> Option<String> {
    exif_field(exif, tag, exif::In::PRIMARY, |value| match value {
        exif::Value::Ascii(parts) => parts
            .first()
            .map(|part| String::from_utf8_lossy(part).trim().to_string())
            .filter(|text| !text.is_empty()),
        _ => None,
    })
}

fn read_exif_metadata(bytes: &[u8]) -> ExifMetadata {
    let mut cursor = Cursor::new(bytes);
    let reader = exif::Reader::new();
    let exif = match reader.read_from_container(&mut cursor) {
        // Decoder-provided EXIF is a raw TIFF block, not a JPEG APP1 container.
        Ok(value) => value,
        Err(_) => match reader.read_raw(bytes.to_vec()) {
            Ok(value) => value,
            Err(_) => return ExifMetadata::default(),
        },
    };
    metadata_from_exif(&exif)
}

fn read_exif_metadata_from_file(path: &Path) -> ExifMetadata {
    let Ok(file) = File::open(path) else {
        return ExifMetadata::default();
    };
    let mut reader = BufReader::new(file);
    let Ok(exif) = exif::Reader::new().read_from_container(&mut reader) else {
        return ExifMetadata::default();
    };
    metadata_from_exif(&exif)
}

fn metadata_from_exif(exif: &exif::Exif) -> ExifMetadata {
    let number = |tag| {
        exif_field(exif, tag, exif::In::PRIMARY, |value| value.get_uint(0)).map(|value| value)
    };
    let rational = |tag| {
        exif_field(exif, tag, exif::In::PRIMARY, |value| {
            let (num, denom) = match value {
                exif::Value::Rational(items) => {
                    let item = items.first()?;
                    (f64::from(item.num), f64::from(item.denom))
                }
                exif::Value::SRational(items) => {
                    let item = items.first()?;
                    (f64::from(item.num), f64::from(item.denom))
                }
                _ => return None,
            };
            if denom == 0.0 {
                return None;
            }
            let ratio = num / denom;
            ratio.is_finite().then_some(ratio as f32)
        })
    };
    ExifMetadata {
        camera_make: exif_text(exif, exif::Tag::Make),
        camera_model: exif_text(exif, exif::Tag::Model),
        lens_model: exif_text(exif, exif::Tag::LensModel),
        captured_at: exif_field(
            exif,
            exif::Tag::DateTimeOriginal,
            exif::In::PRIMARY,
            |value| match value {
                exif::Value::Ascii(parts) => parts
                    .first()
                    .map(|part| String::from_utf8_lossy(part).trim().to_string())
                    .filter(|text| !text.is_empty()),
                _ => None,
            },
        ),
        iso: number(exif::Tag::PhotographicSensitivity).or_else(|| number(exif::Tag::ISOSpeed)),
        aperture: rational(exif::Tag::FNumber),
        shutter_speed: rational(exif::Tag::ExposureTime),
        focal_length: rational(exif::Tag::FocalLength),
        orientation: number(exif::Tag::Orientation),
    }
}

fn apply_orientation(image: DynamicImage, orientation: u32) -> DynamicImage {
    match orientation {
        2 => image.fliph(),
        3 => image.rotate180(),
        4 => image.flipv(),
        5 => image.rotate90().fliph(),
        6 => image.rotate90(),
        7 => image.rotate270().fliph(),
        8 => image.rotate270(),
        _ => image,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgb;

    #[test]
    fn resize_preserves_aspect_ratio() {
        let img = RgbImage::from_pixel(400, 200, Rgb([1, 2, 3]));
        let resized = resize_to_max(&img, 100);
        assert_eq!(resized.dimensions(), (100, 50));
    }

    #[test]
    fn small_images_are_not_upscaled() {
        let img = RgbImage::from_pixel(40, 20, Rgb([1, 2, 3]));
        let resized = resize_to_max(&img, 100);
        assert_eq!(resized.dimensions(), (40, 20));
    }

    #[test]
    fn downscale_averages_every_source_pixel() {
        let img = RgbImage::from_raw(
            3,
            2,
            vec![
                0, 0, 0, 30, 30, 30, 60, 60, 60, 90, 90, 90, 120, 120, 120, 150, 150, 150,
            ],
        )
        .unwrap();
        let resized = resize_to_max(&img, 2);
        assert_eq!(resized.dimensions(), (2, 1));
        assert_eq!(resized.get_pixel(0, 0)[0], 45);
        assert_eq!(resized.get_pixel(1, 0)[0], 90);
    }

    #[test]
    fn preview_is_a_jpeg_data_url() {
        let img = RgbImage::from_pixel(64, 32, Rgb([120, 80, 40]));
        let preview = make_preview(&img, 32, 80).unwrap();
        assert_eq!((preview.width, preview.height), (32, 16));
        assert!(preview.data_url.starts_with("data:image/jpeg;base64,"));
    }

    fn test_dir(label: &str) -> std::path::PathBuf {
        let path = std::env::temp_dir().join(format!("oc-image-io-{label}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&path);
        std::fs::create_dir_all(&path).unwrap();
        path
    }

    fn file_contains(path: &Path, needle: &[u8]) -> bool {
        std::fs::read(path)
            .unwrap()
            .windows(needle.len())
            .any(|window| window == needle)
    }

    fn embedded_icc(path: &Path) -> Vec<u8> {
        let mut decoder = image::ImageReader::open(path)
            .unwrap()
            .with_guessed_format()
            .unwrap()
            .into_decoder()
            .unwrap();
        decoder.icc_profile().unwrap().unwrap()
    }

    #[test]
    fn import_converts_display_p3_to_srgb_and_reports_source_profile() {
        let dir = test_dir("p3-import");
        let path = dir.join("source.png");
        let profile = ColorProfile::new_display_p3();
        let pixels = RgbImage::from_pixel(4, 3, Rgb([200, 100, 50]));
        let file = File::create(&path).unwrap();
        let mut encoder = PngEncoder::new(file);
        encoder.set_icc_profile(profile.encode().unwrap()).unwrap();
        encoder
            .write_image(pixels.as_raw(), 4, 3, ExtendedColorType::Rgb8)
            .unwrap();

        let loaded = load_rgb_image_info(&path).unwrap();
        assert_eq!(loaded.source_color_space, "Display P3");
        assert!(loaded.has_icc_profile);
        let embedded_profile = ColorProfile::new_from_slice(&embedded_icc(&path)).unwrap();
        let transform = embedded_profile
            .create_transform_8bit(
                Layout::Rgb,
                &ColorProfile::new_srgb(),
                Layout::Rgb,
                TransformOptions {
                    allow_use_cicp_transfer: false,
                    ..TransformOptions::default()
                },
            )
            .unwrap();
        let mut expected = [200u8, 100, 50];
        transform
            .transform(&[200u8, 100, 50], &mut expected)
            .unwrap();
        assert_eq!(&expected, &[215, 93, 31]);
        let actual = loaded.image.get_pixel(0, 0);
        for channel in 0..3 {
            assert!(
                (actual[channel] as i16 - expected[channel] as i16).abs() <= 1,
                "channel {channel}: actual {:?}, expected {:?}",
                actual,
                expected
            );
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn untagged_import_is_reported_as_assumed_srgb() {
        let dir = test_dir("untagged");
        let path = dir.join("source.png");
        RgbImage::from_pixel(2, 2, Rgb([1, 2, 3]))
            .save(&path)
            .unwrap();
        let loaded = load_rgb_image_info(&path).unwrap();
        assert!(!loaded.has_icc_profile);
        assert!(loaded.source_color_space.contains("no ICC"));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn malformed_icc_fails_clearly() {
        let dir = test_dir("bad-icc");
        let path = dir.join("source.png");
        let file = File::create(&path).unwrap();
        let mut encoder = PngEncoder::new(file);
        encoder
            .set_icc_profile(b"not an ICC profile".to_vec())
            .unwrap();
        encoder
            .write_image(&[0, 0, 0], 1, 1, ExtendedColorType::Rgb8)
            .unwrap();
        let error = load_rgb_image(&path).unwrap_err().to_string();
        assert!(error.contains("ICC"), "{error}");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn exif_metadata_is_read_and_orientation_is_applied() {
        let dir = test_dir("exif");
        let path = dir.join("source.png");
        let exif = exif::experimental::Writer::new();
        let field = |tag, value| exif::Field {
            tag,
            ifd_num: exif::In::PRIMARY,
            value,
        };
        let fields = [
            field(
                exif::Tag::Make,
                exif::Value::Ascii(vec![b"Test Cam".to_vec()]),
            ),
            field(
                exif::Tag::Model,
                exif::Value::Ascii(vec![b"Model 1".to_vec()]),
            ),
            field(
                exif::Tag::LensModel,
                exif::Value::Ascii(vec![b"Lens 2".to_vec()]),
            ),
            field(
                exif::Tag::DateTimeOriginal,
                exif::Value::Ascii(vec![b"2026:12:01 10:20:30".to_vec()]),
            ),
            field(
                exif::Tag::PhotographicSensitivity,
                exif::Value::Long(vec![200]),
            ),
            field(
                exif::Tag::FNumber,
                exif::Value::Rational(vec![exif::Rational { num: 28, denom: 10 }]),
            ),
            field(
                exif::Tag::ExposureTime,
                exif::Value::Rational(vec![exif::Rational { num: 1, denom: 250 }]),
            ),
            field(
                exif::Tag::FocalLength,
                exif::Value::Rational(vec![exif::Rational { num: 50, denom: 1 }]),
            ),
            field(exif::Tag::Orientation, exif::Value::Long(vec![6])),
        ];
        let mut writer = exif;
        for field in &fields {
            writer.push_field(field);
        }
        let mut raw = Vec::new();
        writer.write(&mut Cursor::new(&mut raw), true).unwrap();
        let file = File::create(&path).unwrap();
        let mut encoder = PngEncoder::new(file);
        encoder.set_exif_metadata(raw).unwrap();
        encoder
            .write_image(&[1, 2, 3, 4, 5, 6], 2, 1, ExtendedColorType::Rgb8)
            .unwrap();

        let loaded = load_rgb_image_info(&path).unwrap();
        assert_eq!(loaded.image.dimensions(), (1, 2));
        assert_eq!(loaded.image.get_pixel(0, 0), &Rgb([1, 2, 3]));
        assert_eq!(loaded.image.get_pixel(0, 1), &Rgb([4, 5, 6]));
        let exif = loaded.exif;
        assert_eq!(exif.camera_make.as_deref(), Some("Test Cam"));
        assert_eq!(exif.camera_model.as_deref(), Some("Model 1"));
        assert_eq!(exif.lens_model.as_deref(), Some("Lens 2"));
        assert_eq!(exif.captured_at.as_deref(), Some("2026:12:01 10:20:30"));
        assert_eq!(exif.iso, Some(200));
        assert!((exif.aperture.unwrap() - 2.8).abs() < 1e-5);
        assert!((exif.shutter_speed.unwrap() - 0.004).abs() < 1e-5);
        assert_eq!(exif.focal_length, Some(50.0));
        assert_eq!(exif.orientation, Some(6));
        let empty = ExifMetadata::default();
        assert!(empty.camera_make.is_none() && empty.orientation.is_none());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn png_and_jpeg_exports_embed_target_icc() {
        let dir = test_dir("export-icc");
        let image = RgbImage::from_fn(16, 8, |x, y| Rgb([(x * 12) as u8, (y * 24) as u8, 100]));
        for (format, extension) in [(OutputFormat::Png, "png"), (OutputFormat::Jpeg, "jpg")] {
            for color_space in [OutputColorSpace::Srgb, OutputColorSpace::DisplayP3] {
                let path = dir.join(format!("out-{}.{extension}", color_space.as_str()));
                save_color_managed_image(&image, &path, format, color_space, 8, 90).unwrap();
                let profile = ColorProfile::new_from_slice(&embedded_icc(&path)).unwrap();
                assert_eq!(
                    profile_color_space(&profile),
                    match color_space {
                        OutputColorSpace::Srgb => "sRGB",
                        OutputColorSpace::DisplayP3 => "Display P3",
                    }
                );
            }
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn tiff_16_writes_real_16_bit_samples_and_icc() {
        let dir = test_dir("tiff16");
        let path = dir.join("out.tiff");
        let image = RgbImage::from_pixel(2, 2, Rgb([128, 64, 255]));
        save_color_managed_image(
            &image,
            &path,
            OutputFormat::Tiff,
            OutputColorSpace::Srgb,
            16,
            90,
        )
        .unwrap();
        let decoded = image::open(&path).unwrap();
        assert_eq!(decoded.color(), image::ColorType::Rgb16);
        assert_eq!(
            decoded.to_rgb16().into_raw(),
            vec![
                0x8080, 0x4040, 0xffff, 0x8080, 0x4040, 0xffff, 0x8080, 0x4040, 0xffff, 0x8080,
                0x4040, 0xffff
            ]
        );
        let profile = ColorProfile::new_srgb().encode().unwrap();
        assert!(
            file_contains(&path, &profile),
            "sRGB ICC profile must be embedded in TIFF"
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn non_tiff_16_bit_preference_falls_back_to_8_bit() {
        // A stale 16-bit preference must not break JPG/PNG export: only TIFF
        // has a 16-bit container, and the grading pipeline is 8-bit anyway.
        let dir = test_dir("non-tiff-16-bit");
        let image = RgbImage::new(2, 2);
        let path = dir.join("fallback.png");
        save_color_managed_image(
            &image,
            &path,
            OutputFormat::Png,
            OutputColorSpace::Srgb,
            16,
            90,
        )
        .unwrap();
        assert_eq!(image::open(&path).unwrap().color(), image::ColorType::Rgb8);
        assert_eq!(
            estimate_output_bytes(100, 100, "jpeg", 90, 16).unwrap(),
            estimate_output_bytes(100, 100, "jpeg", 90, 8).unwrap()
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn export_options_and_size_estimate_are_validated() {
        let low = estimate_output_bytes(1000, 500, "jpeg", 30, 8).unwrap();
        let high = estimate_output_bytes(1000, 500, "jpeg", 95, 8).unwrap();
        assert!(high > low);
        assert_eq!(
            estimate_output_bytes(100, 100, "tiff", 90, 16).unwrap(),
            64096
        );
        assert!(estimate_output_bytes(u32::MAX, u32::MAX, "png", 90, 8).is_err());
        assert!(estimate_output_bytes(100, 100, "tiff", 90, 24).is_err());
    }
}
