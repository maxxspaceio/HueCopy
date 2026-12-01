fn main() {
    tauri_build::build();

    // tauri-runtime-wry imports comctl32 v6 symbols (TaskDialogIndirect), but
    // tauri-build only embeds the resource archive into binaries. Unit-test
    // harnesses need it too or Windows fails them at load time with
    // STATUS_ENTRYPOINT_NOT_FOUND.
    let out_dir = std::env::var("OUT_DIR").expect("OUT_DIR is set by cargo");
    let resource = std::path::Path::new(&out_dir).join("libresource.a");
    if resource.exists() {
        println!("cargo:rustc-link-arg={}", resource.display());
    }
}
