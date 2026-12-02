use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use oc_core::adjust::Adjustments;
use oc_core::stats::ImageStats;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use tauri::State;

static LOOK_ID_SEQUENCE: AtomicU64 = AtomicU64::new(0);

pub struct Library {
    conn: Arc<Mutex<Connection>>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LookDto {
    pub id: String,
    pub name: String,
    pub ref_path: String,
    pub ref_stats: String,
    pub cover: Option<String>,
    pub album: String,
    pub strength: f32,
    pub adjustments: Adjustments,
    pub created_at: u64,
    pub updated_at: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveLookRequest {
    pub name: String,
    pub ref_path: String,
    pub ref_stats: String,
    pub cover: Option<String>,
    #[serde(default)]
    pub album: String,
    pub strength: f32,
    #[serde(default)]
    pub adjustments: Adjustments,
}

impl Library {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|error| format!("无法创建数据目录: {error}"))?;
        }
        let conn = Connection::open(path).map_err(|error| format!("无法打开 Look 库: {error}"))?;
        conn.execute_batch(
            "PRAGMA journal_mode=WAL;
             CREATE TABLE IF NOT EXISTS looks (
                 id TEXT PRIMARY KEY,
                 name TEXT NOT NULL,
                 ref_path TEXT NOT NULL,
                 ref_stats TEXT NOT NULL,
                 params TEXT NOT NULL,
                 cover TEXT,
                 created_at INTEGER NOT NULL,
                 updated_at INTEGER NOT NULL
             );
             CREATE INDEX IF NOT EXISTS idx_looks_updated ON looks(updated_at DESC);",
        )
        .map_err(|error| format!("无法初始化 Look 库: {error}"))?;
        let has_album = {
            let mut statement = conn
                .prepare("PRAGMA table_info(looks)")
                .map_err(|error| format!("无法读取 Look 表结构: {error}"))?;
            let mut found = false;
            let columns = statement
                .query_map([], |row| row.get::<_, String>(1))
                .map_err(|error| format!("无法读取 Look 表结构: {error}"))?;
            for name in columns.flatten() {
                if name == "album" {
                    found = true;
                }
            }
            found
        };
        if !has_album {
            conn.execute_batch("ALTER TABLE looks ADD COLUMN album TEXT NOT NULL DEFAULT '';")
                .map_err(|error| format!("无法迁移 Look 表: {error}"))?;
        }
        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    fn lock(&self) -> Result<MutexGuard<'_, Connection>, String> {
        self.conn
            .lock()
            .map_err(|_| "Look 库被占用，请重试".to_string())
    }

    pub fn list(&self) -> Result<Vec<LookDto>, String> {
        let conn = self.lock()?;
        let mut statement = conn
            .prepare(
                "SELECT id, name, ref_path, ref_stats, params, cover, album, created_at, updated_at
                 FROM looks ORDER BY updated_at DESC, created_at DESC",
            )
            .map_err(|error| error.to_string())?;
        let looks = statement
            .query_map([], row_to_look)
            .map_err(|error| error.to_string())?
            .filter_map(|row| row.ok())
            .collect();
        Ok(looks)
    }

    pub fn save(&self, request: SaveLookRequest) -> Result<LookDto, String> {
        let stats: ImageStats = serde_json::from_str(&request.ref_stats)
            .map_err(|error| format!("参考图统计无效: {error}"))?;
        let stats_json =
            serde_json::to_string(&stats).map_err(|error| format!("无法序列化统计: {error}"))?;
        let ref_path = request.ref_path.trim();
        if ref_path.is_empty() {
            return Err("参考图路径不能为空".into());
        }
        validate_cover(&request.cover)?;
        let album = normalized_album(&request.album)?;

        let conn = self.lock()?;
        let existing: u64 = conn
            .query_row("SELECT COUNT(*) FROM looks", [], |row| row.get(0))
            .map_err(|error| error.to_string())?;
        let name = normalized_name(&request.name, existing + 1)?;
        let now = now_millis();
        let id = format!(
            "{:x}-{:x}",
            now,
            LOOK_ID_SEQUENCE.fetch_add(1, Ordering::Relaxed)
        );
        let params = serde_json::json!({
            "strength": request.strength.clamp(0.0, 1.0),
            "adjustments": request.adjustments.sanitized(),
        })
        .to_string();

        conn.execute(
            "INSERT INTO looks (id, name, ref_path, ref_stats, params, cover, album, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                id,
                name,
                ref_path,
                stats_json,
                params,
                request.cover,
                album,
                now as i64,
                now as i64
            ],
        )
        .map_err(|error| format!("无法保存 Look: {error}"))?;

        conn.query_row(
            "SELECT id, name, ref_path, ref_stats, params, cover, album, created_at, updated_at
             FROM looks WHERE id = ?1",
            params![id],
            row_to_look,
        )
        .map_err(|error| format!("无法读取刚保存的 Look: {error}"))
    }

    pub fn get(&self, id: &str) -> Result<LookDto, String> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT id, name, ref_path, ref_stats, params, cover, album, created_at, updated_at
             FROM looks WHERE id = ?1",
            params![id],
            row_to_look,
        )
        .map_err(|error| match error {
            rusqlite::Error::QueryReturnedNoRows => "Look 不存在".to_string(),
            other => other.to_string(),
        })
    }

    pub fn rename(&self, id: &str, name: &str) -> Result<LookDto, String> {
        let name = normalized_name(name, 1)?;
        let conn = self.lock()?;
        let changed = conn
            .execute(
                "UPDATE looks SET name = ?1, updated_at = ?2 WHERE id = ?3",
                params![name, now_millis() as i64, id],
            )
            .map_err(|error| error.to_string())?;
        if changed == 0 {
            return Err("Look 不存在".into());
        }
        conn.query_row(
            "SELECT id, name, ref_path, ref_stats, params, cover, album, created_at, updated_at
             FROM looks WHERE id = ?1",
            params![id],
            row_to_look,
        )
        .map_err(|error| error.to_string())
    }

    pub fn set_album(&self, id: &str, album: &str) -> Result<LookDto, String> {
        let album = normalized_album(album)?;
        let conn = self.lock()?;
        let changed = conn
            .execute(
                "UPDATE looks SET album = ?1, updated_at = ?2 WHERE id = ?3",
                params![album, now_millis() as i64, id],
            )
            .map_err(|error| error.to_string())?;
        if changed == 0 {
            return Err("Look 不存在".into());
        }
        conn.query_row(
            "SELECT id, name, ref_path, ref_stats, params, cover, album, created_at, updated_at
             FROM looks WHERE id = ?1",
            params![id],
            row_to_look,
        )
        .map_err(|error| error.to_string())
    }

    pub fn set_cover(&self, id: &str, cover: Option<String>) -> Result<LookDto, String> {
        validate_cover(&cover)?;
        let conn = self.lock()?;
        let changed = conn
            .execute(
                "UPDATE looks SET cover = ?1, updated_at = ?2 WHERE id = ?3",
                params![cover, now_millis() as i64, id],
            )
            .map_err(|error| error.to_string())?;
        if changed == 0 {
            return Err("Look 不存在".into());
        }
        conn.query_row(
            "SELECT id, name, ref_path, ref_stats, params, cover, album, created_at, updated_at
             FROM looks WHERE id = ?1",
            params![id],
            row_to_look,
        )
        .map_err(|error| error.to_string())
    }

    pub fn delete(&self, id: &str) -> Result<bool, String> {
        let conn = self.lock()?;
        let changed = conn
            .execute("DELETE FROM looks WHERE id = ?1", params![id])
            .map_err(|error| error.to_string())?;
        Ok(changed > 0)
    }
}

fn normalized_name(name: &str, fallback_index: u64) -> Result<String, String> {
    let trimmed = name.trim();
    let resolved = if trimmed.is_empty() {
        format!("Look {fallback_index}")
    } else {
        trimmed.to_string()
    };
    if resolved.chars().count() > 80 {
        return Err("Look 名称不能超过 80 个字符".into());
    }
    Ok(resolved)
}

fn normalized_album(album: &str) -> Result<String, String> {
    let trimmed = album.trim();
    if trimmed.chars().count() > 40 {
        return Err("专辑名称不能超过 40 个字符".into());
    }
    Ok(trimmed.to_string())
}

fn validate_cover(cover: &Option<String>) -> Result<(), String> {
    if let Some(cover) = cover {
        if !cover.starts_with("data:image/") || cover.len() > 2_000_000 {
            return Err("Look 封面不是有效的图片数据".into());
        }
    }
    Ok(())
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn row_to_look(row: &rusqlite::Row<'_>) -> rusqlite::Result<LookDto> {
    let params: String = row.get(4)?;
    let parsed = serde_json::from_str::<serde_json::Value>(&params).ok();
    let strength = parsed
        .as_ref()
        .and_then(|value| value.get("strength").and_then(|item| item.as_f64()))
        .unwrap_or(0.75) as f32;
    let adjustments = parsed
        .as_ref()
        .and_then(|value| value.get("adjustments"))
        .and_then(|value| serde_json::from_value::<Adjustments>(value.clone()).ok())
        .unwrap_or_default();

    Ok(LookDto {
        id: row.get(0)?,
        name: row.get(1)?,
        ref_path: row.get(2)?,
        ref_stats: row.get(3)?,
        cover: row.get(5)?,
        album: row.get(6)?,
        strength,
        adjustments,
        created_at: row.get::<_, i64>(7)? as u64,
        updated_at: row.get::<_, i64>(8)? as u64,
    })
}

#[tauri::command]
pub fn list_looks(library: State<'_, Library>) -> Result<Vec<LookDto>, String> {
    library.list()
}

#[tauri::command]
pub fn save_look(library: State<'_, Library>, request: SaveLookRequest) -> Result<LookDto, String> {
    library.save(request)
}

#[tauri::command]
pub fn rename_look(
    library: State<'_, Library>,
    id: String,
    name: String,
) -> Result<LookDto, String> {
    library.rename(&id, &name)
}

#[tauri::command]
pub fn set_look_album(
    library: State<'_, Library>,
    id: String,
    album: String,
) -> Result<LookDto, String> {
    library.set_album(&id, &album)
}

#[tauri::command]
pub fn set_look_cover(
    library: State<'_, Library>,
    id: String,
    cover: Option<String>,
) -> Result<LookDto, String> {
    library.set_cover(&id, cover)
}

#[tauri::command]
pub fn delete_look(library: State<'_, Library>, id: String) -> Result<(), String> {
    if library.delete(&id)? {
        Ok(())
    } else {
        Err("Look 不存在".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stats() -> ImageStats {
        ImageStats {
            l_quantiles: [0.5; oc_core::stats::QUANTILE_COUNT],
            a_mean: 0.01,
            a_std: 0.02,
            b_mean: -0.01,
            b_std: 0.02,
            count: 16,
        }
    }

    fn library(name: &str) -> (Library, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(format!("oc-library-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let library = Library::open(&dir.join("looks.sqlite3")).unwrap();
        (library, dir)
    }

    #[test]
    fn look_lifecycle_persists_and_sorts() {
        let (library, dir) = library("lifecycle");
        let first = library
            .save(SaveLookRequest {
                name: "  ".into(),
                ref_path: "C:/photos/ref.jpg".into(),
                ref_stats: serde_json::to_string(&stats()).unwrap(),
                cover: Some("data:image/jpeg;base64,AAAA".into()),
                album: " 旅行 ".into(),
                strength: 0.6,
                adjustments: Adjustments {
                    exposure: 0.4,
                    ..Adjustments::default()
                },
            })
            .unwrap();
        assert_eq!(first.name, "Look 1");
        assert_eq!(first.album, "旅行");
        assert!((first.strength - 0.6).abs() < 1e-6);
        assert!((first.adjustments.exposure - 0.4).abs() < 1e-6);

        let second = library
            .save(SaveLookRequest {
                name: "Warm dusk".into(),
                ref_path: "C:/photos/warm.jpg".into(),
                ref_stats: serde_json::to_string(&stats()).unwrap(),
                cover: None,
                album: String::new(),
                strength: 0.8,
                adjustments: Adjustments::default(),
            })
            .unwrap();
        assert_eq!(second.album, "");

        let looks = library.list().unwrap();
        assert_eq!(looks.len(), 2);
        assert_eq!(looks[0].id, second.id);

        let folder = library.set_album(&second.id, " Portraits ").unwrap();
        assert_eq!(folder.album, "Portraits");
        let covered = library
            .set_cover(&second.id, Some("data:image/jpeg;base64,BBBB".into()))
            .unwrap();
        assert_eq!(
            covered.cover.as_deref(),
            Some("data:image/jpeg;base64,BBBB")
        );
        let cleared = library.set_cover(&second.id, None).unwrap();
        assert!(cleared.cover.is_none());
        assert!(library
            .set_cover(&second.id, Some("not-an-image".into()))
            .is_err());

        let renamed = library.rename(&first.id, "Portrait").unwrap();
        assert_eq!(renamed.name, "Portrait");

        assert!(library.delete(&second.id).unwrap());
        assert_eq!(library.list().unwrap().len(), 1);

        drop(library);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn old_schema_rows_gain_album_column() {
        let dir = std::env::temp_dir().join(format!("oc-library-migrate-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("looks.sqlite3");
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(
                "CREATE TABLE looks (
                     id TEXT PRIMARY KEY,
                     name TEXT NOT NULL,
                     ref_path TEXT NOT NULL,
                     ref_stats TEXT NOT NULL,
                     params TEXT NOT NULL,
                     cover TEXT,
                     created_at INTEGER NOT NULL,
                     updated_at INTEGER NOT NULL
                 );
                 INSERT INTO looks (id, name, ref_path, ref_stats, params, cover, created_at, updated_at)
                 VALUES ('legacy-1', 'Legacy', 'C:/ref.jpg', '{}', '{}', NULL, 1, 1);",
            )
            .unwrap();
        }

        let library = Library::open(&path).unwrap();
        let looks = library.list().unwrap();
        assert_eq!(looks.len(), 1);
        assert_eq!(looks[0].album, "");
        assert!((looks[0].strength - 0.75).abs() < 1e-6);
        let updated = library.set_album("legacy-1", " 归档 ").unwrap();
        assert_eq!(updated.album, "归档");

        drop(library);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn invalid_stats_are_rejected() {
        let (library, dir) = library("invalid");
        let result = library.save(SaveLookRequest {
            name: "Bad".into(),
            ref_path: "C:/ref.jpg".into(),
            ref_stats: "{}".into(),
            cover: None,
            album: String::new(),
            strength: 0.5,
            adjustments: Adjustments::default(),
        });
        assert!(result.is_err());
        drop(library);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
