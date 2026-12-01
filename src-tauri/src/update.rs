use std::path::PathBuf;
use std::process::Command;

use serde::{Deserialize, Serialize};
use tauri::Manager;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    pub configured: bool,
    pub current_version: String,
    pub latest_version: Option<String>,
    pub update_available: bool,
    pub notes: Option<String>,
    pub url: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateConfig {
    manifest_url: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    version: String,
    #[serde(default)]
    notes: Option<String>,
    #[serde(default)]
    url: Option<String>,
}

fn config_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位数据目录: {error}"))?;
    Ok(dir.join("update.json"))
}

fn allowed_manifest_url(url: &str) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    lower.starts_with("https://")
        || lower.starts_with("http://127.0.0.1")
        || lower.starts_with("http://localhost")
}

fn fetch_manifest(url: &str) -> Result<String, String> {
    if !allowed_manifest_url(url) {
        return Err("更新源必须是 https 或本机 http 地址".into());
    }
    let output = Command::new("curl.exe")
        .args(["-fsSL", "--max-time", "15", url])
        .output()
        .map_err(|error| format!("无法调用系统 curl: {error}"))?;
    if !output.status.success() {
        return Err(format!(
            "获取更新清单失败（curl 退出码 {}）",
            output.status.code().unwrap_or(-1)
        ));
    }
    String::from_utf8(output.stdout).map_err(|_| "更新清单不是 UTF-8 文本".to_string())
}

fn version_gt(latest: &str, current: &str) -> bool {
    let parse = |value: &str| -> Vec<u64> {
        value
            .trim()
            .trim_start_matches(|c: char| c == 'v' || c == 'V')
            .split(['.', '-', '+'])
            .map(|part| part.parse::<u64>().unwrap_or(0))
            .collect()
    };
    let latest_parts = parse(latest);
    let current_parts = parse(current);
    let len = latest_parts.len().max(current_parts.len()).max(3);
    for index in 0..len {
        let left = latest_parts.get(index).copied().unwrap_or(0);
        let right = current_parts.get(index).copied().unwrap_or(0);
        if left != right {
            return left > right;
        }
    }
    false
}

#[tauri::command]
pub fn check_update(app: tauri::AppHandle) -> Result<UpdateStatus, String> {
    let current_version = app.package_info().version.to_string();
    let path = config_path(&app)?;
    let config = match std::fs::read_to_string(&path) {
        Ok(text) => Some(
            serde_json::from_str::<UpdateConfig>(&text)
                .map_err(|error| format!("update.json 格式无效: {error}"))?,
        ),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
        Err(error) => return Err(format!("无法读取 update.json: {error}")),
    };
    let manifest_url = config
        .and_then(|config| config.manifest_url)
        .map(|url| url.trim().to_string())
        .filter(|url| !url.is_empty());
    let Some(manifest_url) = manifest_url else {
        return Ok(UpdateStatus {
            configured: false,
            current_version,
            latest_version: None,
            update_available: false,
            notes: None,
            url: None,
        });
    };

    let body = fetch_manifest(&manifest_url)?;
    let manifest: Manifest =
        serde_json::from_str(&body).map_err(|error| format!("更新清单格式无效: {error}"))?;
    let latest = manifest.version.trim().to_string();
    if latest.is_empty() {
        return Err("更新清单缺少 version 字段".into());
    }

    Ok(UpdateStatus {
        configured: true,
        update_available: version_gt(&latest, &current_version),
        current_version,
        latest_version: Some(latest),
        notes: manifest.notes,
        url: manifest.url,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_compare_orders_numerically() {
        assert!(version_gt("0.2.0", "0.1.0"));
        assert!(version_gt("v1.0.0", "0.9.9"));
        assert!(version_gt("0.1.1", "0.1.0"));
        assert!(!version_gt("0.1.0", "0.1.0"));
        assert!(!version_gt("0.0.9", "0.1.0"));
        assert!(!version_gt("1.0.0-beta", "1.0.0"));
        assert!(version_gt("1.10.0", "1.9.0"));
    }

    #[test]
    fn manifest_urls_are_restricted() {
        assert!(allowed_manifest_url(
            "https://releases.example.com/oc/manifest.json"
        ));
        assert!(allowed_manifest_url("http://127.0.0.1:8931/manifest.json"));
        assert!(allowed_manifest_url("http://localhost:8931/manifest.json"));
        assert!(!allowed_manifest_url("http://example.com/manifest.json"));
        assert!(!allowed_manifest_url("ftp://example.com/manifest.json"));
        assert!(!allowed_manifest_url("file:///C:/manifest.json"));
    }
}
