use serde::Serialize;
use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ClipFile {
    pub path: String,
    pub name: String,
    pub size_bytes: u64,
    pub created_ms: Option<u64>,
}

const VIDEO_SUFFIXES: &[&str] = &["mp4", "mov", "m4v", "avi", "mkv", "webm"];

#[tauri::command]
pub fn scan_video_folder(folder: String) -> Result<Vec<ClipFile>, String> {
    let dir = Path::new(&folder);
    if !dir.is_dir() {
        return Err("Path is not a folder.".into());
    }

    let entries = fs::read_dir(dir).map_err(|e| format!("Could not read folder: {e}"))?;
    let mut out = Vec::new();

    for entry in entries {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let ext = path
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase();
        if !VIDEO_SUFFIXES.contains(&ext.as_str()) {
            continue;
        }
        let name = path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_string();
        let meta = entry.metadata().ok();
        let size_bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
        let created_ms = meta.as_ref().and_then(|item| {
            item.created()
                .ok()
                .or_else(|| item.modified().ok())
                .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
                .map(|duration| duration.as_millis() as u64)
        });
        out.push(ClipFile {
            path: path.to_string_lossy().into_owned(),
            name,
            size_bytes,
            created_ms,
        });
    }

    Ok(out)
}
