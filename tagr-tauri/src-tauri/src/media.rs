use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::UNIX_EPOCH;
use tauri::Manager;

/// GUI launches on macOS don't inherit the shell PATH, so check Homebrew locations first.
fn find_tool(name: &str) -> Option<PathBuf> {
    let known = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"];
    if let Some(found) = known
        .iter()
        .map(|dir| Path::new(dir).join(name))
        .find(|p| p.is_file())
    {
        return Some(found);
    }
    std::env::var_os("PATH").and_then(|paths| {
        std::env::split_paths(&paths)
            .map(|dir| dir.join(name))
            .find(|p| p.is_file())
    })
}

pub fn ffmpeg() -> Option<&'static Path> {
    static BINARY: OnceLock<Option<PathBuf>> = OnceLock::new();
    BINARY.get_or_init(|| find_tool("ffmpeg")).as_deref()
}

pub fn ffprobe() -> Option<&'static Path> {
    static BINARY: OnceLock<Option<PathBuf>> = OnceLock::new();
    BINARY.get_or_init(|| find_tool("ffprobe")).as_deref()
}

pub fn cache_dir(app: &tauri::AppHandle, kind: &str) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join(kind))
}

/// Cache file named after the clip's path, size, and modified time, so edits to the clip invalidate it.
pub fn cache_file(dir: &Path, clip: &Path, extension: &str) -> Option<PathBuf> {
    let meta = fs::metadata(clip).ok()?;
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let mut hasher = DefaultHasher::new();
    (clip, modified, meta.len()).hash(&mut hasher);
    Some(dir.join(format!("{:016x}.{extension}", hasher.finish())))
}

/// Bump this when the proxy recipe changes. Older files use a different name and are ignored.
pub const PROXY_VERSION: &str = "v2";

/// Versioned proxy name. A v1 file (16 hex digits, GOP 30, 1080p) does not match.
pub fn proxy_file(dir: &Path, clip: &Path) -> Option<PathBuf> {
    let meta = fs::metadata(clip).ok()?;
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let mut hasher = DefaultHasher::new();
    (PROXY_VERSION, clip, modified, meta.len()).hash(&mut hasher);
    Some(dir.join(format!("{PROXY_VERSION}_{:016x}.mp4", hasher.finish())))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn proxy_names_are_versioned_and_distinct_from_the_old_scheme() {
        let dir = std::env::temp_dir().join(format!("tagr-media-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let clip = dir.join("clip.mp4");
        fs::write(&clip, b"video").unwrap();
        let proxy = proxy_file(&dir, &clip).unwrap();
        let legacy = cache_file(&dir, &clip, "mp4").unwrap();
        let name = proxy.file_name().unwrap().to_string_lossy();
        assert!(name.starts_with(&format!("{PROXY_VERSION}_")));
        assert!(name.ends_with(".mp4"));
        assert_ne!(proxy, legacy);
        fs::remove_dir_all(dir).unwrap();
    }
}
