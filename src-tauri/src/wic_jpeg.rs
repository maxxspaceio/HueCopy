use std::path::Path;

use image::RgbImage;
use windows::core::{Error as WinError, HSTRING, PWSTR};
use windows::Win32::Foundation::{E_POINTER, GENERIC_WRITE};
use windows::Win32::Graphics::Imaging::{
    CLSID_WICImagingFactory, GUID_ContainerFormatJpeg, GUID_WICPixelFormat24bppBGR,
    IWICBitmapEncoder, IWICBitmapFrameEncode, IWICImagingFactory, IWICStream,
    WICBitmapEncoderNoCache,
};
use windows::Win32::System::Com::StructuredStorage::{IPropertyBag2, PROPBAG2};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED,
};
use windows::Win32::System::Variant::{VARIANT, VT_R4};

const WIC_JPEG_QUALITY: f32 = 0.95;

/// Encodes with the Windows Imaging Component JPEG codec (~5x faster than the
/// pure-Rust encoder on 45MP frames). Converts RGB to BGR in place.
pub fn save_jpeg(image: &mut RgbImage, output: &Path) -> Result<(), String> {
    save_jpeg_with_quality(image, output, WIC_JPEG_QUALITY)
}

fn save_jpeg_with_quality(image: &mut RgbImage, output: &Path, quality: f32) -> Result<(), String> {
    std::fs::File::create(output).map_err(|error| format!("无法创建导出文件: {error}"))?;
    let path = HSTRING::from(output.as_os_str());

    let init = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
    let owns_init = init.is_ok();
    let result = unsafe { encode(image, &path, quality) };
    if owns_init {
        unsafe { CoUninitialize() };
    }
    result.map_err(|error| format!("无法写入 JPEG: {error}"))
}

unsafe fn encode(
    image: &mut RgbImage,
    path: &HSTRING,
    quality: f32,
) -> windows::core::Result<()> {
    let factory: IWICImagingFactory =
        CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER)?;
    let stream: IWICStream = factory.CreateStream()?;
    stream.InitializeFromFilename(path, GENERIC_WRITE.0)?;
    let encoder: IWICBitmapEncoder =
        factory.CreateEncoder(&GUID_ContainerFormatJpeg, std::ptr::null())?;
    encoder.Initialize(&stream, WICBitmapEncoderNoCache)?;

    let mut frame: Option<IWICBitmapFrameEncode> = None;
    let mut options: Option<IPropertyBag2> = None;
    encoder.CreateNewFrame(&mut frame, &mut options)?;
    let frame = frame.ok_or_else(|| WinError::from(E_POINTER))?;
    if let Some(options) = &options {
        set_quality(options, quality)?;
    }
    frame.Initialize(options.as_ref())?;

    let (width, height) = image.dimensions();
    frame.SetSize(width, height)?;
    frame.SetResolution(96.0, 96.0)?;
    let mut pixel_format = GUID_WICPixelFormat24bppBGR;
    frame.SetPixelFormat(&mut pixel_format)?;

    let pixels = image.as_mut();
    for pixel in pixels.chunks_exact_mut(3) {
        pixel.swap(0, 2);
    }
    frame.WritePixels(height, width * 3, pixels)?;
    frame.Commit()?;
    encoder.Commit()?;
    Ok(())
}

unsafe fn set_quality(options: &IPropertyBag2, quality: f32) -> windows::core::Result<()> {
    let mut name: Vec<u16> = "ImageQuality\0".encode_utf16().collect();
    let property = PROPBAG2 {
        vt: VT_R4,
        pstrName: PWSTR(name.as_mut_ptr()),
        ..Default::default()
    };
    let mut value = VARIANT::default();
    let inner = &mut *value.Anonymous.Anonymous;
    inner.vt = VT_R4;
    inner.Anonymous.fltVal = quality;
    options.Write(1, &property, &value)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wic_jpeg_roundtrip_keeps_channels() {
        let path = std::env::temp_dir().join(format!("oc-wic-{}.jpg", std::process::id()));
        let mut image = RgbImage::from_pixel(32, 24, image::Rgb([220, 30, 40]));

        save_jpeg(&mut image, &path).unwrap();
        let bytes = std::fs::metadata(&path).unwrap().len();
        assert!(bytes > 200, "suspiciously small jpeg: {bytes}");

        let decoded = image::open(&path).unwrap().to_rgb8();
        assert_eq!((decoded.width(), decoded.height()), (32, 24));
        let pixel = decoded.get_pixel(16, 12);
        assert!(pixel[0] > 180 && pixel[1] < 70 && pixel[2] < 90, "channels: {pixel:?}");

        std::fs::remove_file(&path).unwrap();
    }

    #[test]
    fn wic_quality_option_changes_output_size() {
        let low_path = std::env::temp_dir().join(format!("oc-wic-q50-{}.jpg", std::process::id()));
        let high_path = std::env::temp_dir().join(format!("oc-wic-q95-{}.jpg", std::process::id()));
        let mut image = RgbImage::new(256, 256);
        let mut seed = 0x1234_5678u32;
        for pixel in image.pixels_mut() {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let red = (seed >> 24) as u8;
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let green = (seed >> 24) as u8;
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let blue = (seed >> 24) as u8;
            *pixel = image::Rgb([red, green, blue]);
        }

        let mut low = image.clone();
        let mut high = image;
        save_jpeg_with_quality(&mut low, &low_path, 0.5).unwrap();
        save_jpeg_with_quality(&mut high, &high_path, 0.95).unwrap();
        let low_bytes = std::fs::metadata(&low_path).unwrap().len();
        let high_bytes = std::fs::metadata(&high_path).unwrap().len();
        assert!(
            high_bytes > low_bytes * 2,
            "quality ignored: q50={low_bytes} q95={high_bytes}"
        );

        std::fs::remove_file(&low_path).unwrap();
        std::fs::remove_file(&high_path).unwrap();
    }
}