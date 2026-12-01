use std::path::Path;

use image::RgbImage;
use windows::core::{Error as WinError, HSTRING};
use windows::Win32::Foundation::{E_POINTER, GENERIC_READ};
use windows::Win32::Graphics::Imaging::{
    CLSID_WICImagingFactory, GUID_WICPixelFormat24bppRGB, IWICBitmapFrameDecode,
    IWICFormatConverter, IWICImagingFactory, IWICStream, WICBitmapDitherTypeNone,
    WICBitmapPaletteTypeCustom, WICDecodeMetadataCacheOnDemand,
};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED,
};

pub fn decode(path: &Path) -> windows::core::Result<RgbImage> {
    let path = HSTRING::from(path.as_os_str());
    let init = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
    let owns_init = init.is_ok();
    let result = unsafe { decode_inner(&path) };
    if owns_init {
        unsafe { CoUninitialize() };
    }
    result
}

unsafe fn decode_inner(path: &HSTRING) -> windows::core::Result<RgbImage> {
    let factory: IWICImagingFactory =
        CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER)?;
    let stream: IWICStream = factory.CreateStream()?;
    stream.InitializeFromFilename(path, GENERIC_READ.0)?;
    let decoder = factory.CreateDecoderFromStream(
        &stream,
        std::ptr::null(),
        WICDecodeMetadataCacheOnDemand,
    )?;
    let frame: IWICBitmapFrameDecode = decoder.GetFrame(0)?;
    let mut width = 0u32;
    let mut height = 0u32;
    frame.GetSize(&mut width, &mut height)?;
    if width == 0 || height == 0 {
        return Err(WinError::from(E_POINTER));
    }
    let mut pixel_format = GUID_WICPixelFormat24bppRGB;
    let converter: IWICFormatConverter = factory.CreateFormatConverter()?;
    converter.Initialize(
        &frame,
        &mut pixel_format,
        WICBitmapDitherTypeNone,
        None,
        0.0,
        WICBitmapPaletteTypeCustom,
    )?;
    let stride = width
        .checked_mul(3)
        .ok_or_else(|| WinError::from(E_POINTER))?;
    let mut pixels = vec![0u8; stride as usize * height as usize];
    converter.CopyPixels(std::ptr::null(), stride, &mut pixels)?;
    RgbImage::from_raw(width, height, pixels).ok_or_else(|| WinError::from(E_POINTER))
}
