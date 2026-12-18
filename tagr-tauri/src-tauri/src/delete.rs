use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::media;

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct StashedClip {
    /// Where the clip lived in the footage folder.
    pub path: String,
    /// Private folder holding the clip until undo puts it back or the session ends.
    pub stash: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteOutcome {
    pub deleted: Vec<StashedClip>,
    pub error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreOutcome {
    pub restored: Vec<String>,
    pub error: Option<String>,
}

#[derive(Serialize, Deserialize)]
struct UndoManifest {
    path: String,
    caches: Vec<PathBuf>,
}

fn file_label(path: &Path) -> String {
    path.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

fn stash_id() -> String {
    static SEQ: AtomicU64 = AtomicU64::new(1);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let n = SEQ.fetch_add(1, Ordering::Relaxed);
    format!("{nanos:x}-{n}")
}

fn relocate(from: &Path, to: &Path) -> Result<(), String> {
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Couldn't prepare undo storage: {e}"))?;
    }
    match fs::rename(from, to) {
        Ok(()) => Ok(()),
        Err(_) => {
            fs::copy(from, to)
                .map_err(|e| format!("Couldn't keep a copy of {}: {e}", file_label(from)))?;
            fs::remove_file(from).map_err(|e| {
                let _ = fs::remove_file(to);
                format!("Couldn't delete {}: {e}", file_label(from))
            })
        }
    }
}

fn cache_paths(thumbnail_dir: &Path, preview_dir: &Path, clip: &Path) -> Vec<PathBuf> {
    let mut paths = Vec::new();
    if let Some(thumb) = media::cache_file(thumbnail_dir, clip, "jpg") {
        paths.push(thumb);
    }
    if let Some(preview) = media::cache_file(preview_dir, clip, "mp4") {
        paths.push(preview.with_extension("part.mp4"));
        paths.push(preview.with_extension("fast.mp4"));
        paths.push(preview);
    }
    paths
}

/// Moves the clip out of the footage folder so undo can put it back.
/// Thumbnails and proxies stay until the delete is discarded.
fn stash_clip(
    path: &Path,
    undo_dir: &Path,
    thumbnail_dir: &Path,
    preview_dir: &Path,
) -> Result<StashedClip, String> {
    if !path.is_file() {
        return Err(format!("Couldn't find {}.", file_label(path)));
    }
    let name = path
        .file_name()
        .ok_or_else(|| format!("Couldn't delete {}.", file_label(path)))?;
    let caches = cache_paths(thumbnail_dir, preview_dir, path);
    let dir = undo_dir.join(stash_id());
    fs::create_dir_all(&dir).map_err(|e| format!("Couldn't prepare undo storage: {e}"))?;
    let dest = dir.join(name);
    if let Err(message) = relocate(path, &dest) {
        let _ = fs::remove_dir_all(&dir);
        return Err(message);
    }
    if let Some(file_name) = path.file_name() {
        let sidecar = path.with_file_name(format!("._{}", file_name.to_string_lossy()));
        if sidecar.is_file() {
            let sidecar_dest = dir.join(sidecar.file_name().unwrap_or_default());
            let _ = relocate(&sidecar, &sidecar_dest);
        }
    }
    let manifest = UndoManifest {
        path: path.to_string_lossy().into_owned(),
        caches,
    };
    let manifest_path = dir.join("manifest.json");
    match fs::write(
        &manifest_path,
        serde_json::to_vec(&manifest).unwrap_or_default(),
    ) {
        Ok(()) => Ok(StashedClip {
            path: manifest.path,
            stash: dir.to_string_lossy().into_owned(),
        }),
        Err(e) => {
            let _ = relocate(&dest, path);
            let _ = fs::remove_dir_all(&dir);
            Err(format!("Couldn't keep {} for undo: {e}", file_label(path)))
        }
    }
}

fn read_manifest(dir: &Path) -> Option<UndoManifest> {
    let bytes = fs::read(dir.join("manifest.json")).ok()?;
    serde_json::from_slice(&bytes).ok()
}

fn discard_dir(dir: &Path) {
    if let Some(manifest) = read_manifest(dir) {
        for cache in manifest.caches {
            let _ = fs::remove_file(cache);
        }
    }
    let _ = fs::remove_dir_all(dir);
}

fn restore_dir(dir: &Path, original: &Path) -> Result<(), String> {
    let label = file_label(original);
    if original.exists() {
        return Err(format!(
            "Couldn't restore {label} because a file with that name is already in the folder."
        ));
    }
    let name = original
        .file_name()
        .ok_or_else(|| format!("Couldn't restore {label}."))?;
    let stashed = dir.join(name);
    if !stashed.is_file() {
        return Err(format!("Couldn't restore {label}."));
    }
    if let Some(parent) = original.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Couldn't restore {label}: {e}"))?;
    }
    relocate(&stashed, original)?;
    let sidecar_name = format!("._{}", name.to_string_lossy());
    let sidecar = dir.join(&sidecar_name);
    if sidecar.is_file() {
        let _ = relocate(&sidecar, &original.with_file_name(sidecar_name));
    }
    let _ = fs::remove_dir_all(dir);
    Ok(())
}

fn inside(root: &Path, path: &Path) -> bool {
    let Ok(root) = root.canonicalize() else {
        return false;
    };
    let Ok(path) = path.canonicalize() else {
        return false;
    };
    path.starts_with(root)
}

fn undo_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = media::cache_dir(app, "undo")?;
    fs::create_dir_all(&dir).map_err(|e| format!("Couldn't prepare undo storage: {e}"))?;
    Ok(dir)
}

#[tauri::command]
pub fn delete_clips(app: tauri::AppHandle, paths: Vec<String>) -> Result<DeleteOutcome, String> {
    let undo_dir = undo_dir(&app)?;
    let thumbnail_dir = media::cache_dir(&app, "thumbnails")?;
    let preview_dir = media::cache_dir(&app, "previews")?;
    let mut deleted = Vec::new();
    let mut error = None;

    for path in paths {
        let source = PathBuf::from(&path);
        match stash_clip(&source, &undo_dir, &thumbnail_dir, &preview_dir) {
            Ok(stashed) => deleted.push(stashed),
            Err(message) => {
                error = Some(message);
                break;
            }
        }
    }

    Ok(DeleteOutcome { deleted, error })
}

#[tauri::command]
pub fn restore_deleted(
    app: tauri::AppHandle,
    items: Vec<StashedClip>,
) -> Result<RestoreOutcome, String> {
    let root = undo_dir(&app)?;
    let mut restored = Vec::new();
    let mut error = None;
    for item in items {
        let dir = PathBuf::from(&item.stash);
        let original = PathBuf::from(&item.path);
        if !inside(&root, &dir) {
            error = Some(format!("Couldn't restore {}.", file_label(&original)));
            break;
        }
        match restore_dir(&dir, &original) {
            Ok(()) => restored.push(item.path),
            Err(message) => {
                error = Some(message);
                break;
            }
        }
    }
    Ok(RestoreOutcome { restored, error })
}

#[tauri::command]
pub fn discard_deleted(app: tauri::AppHandle, stashes: Vec<String>) -> Result<(), String> {
    let root = undo_dir(&app)?;
    for stash in stashes {
        let dir = PathBuf::from(&stash);
        if inside(&root, &dir) {
            discard_dir(&dir);
        }
    }
    Ok(())
}

/// Drops every clip still held for undo. Called when a session ends or the folder changes.
#[tauri::command]
pub fn purge_undo_stash(app: tauri::AppHandle) -> Result<(), String> {
    let root = undo_dir(&app)?;
    let entries = fs::read_dir(&root).map_err(|e| format!("Couldn't clear undo storage: {e}"))?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            discard_dir(&path);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("tagr-delete-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn undo_puts_the_clip_and_sidecar_back() {
        let dir = scratch("restore");
        let clip = dir.join("C0001.MP4");
        fs::write(&clip, b"video").unwrap();
        fs::write(dir.join("._C0001.MP4"), b"sidecar").unwrap();
        let thumbs = dir.join("thumbs");
        let previews = dir.join("previews");
        let undo = dir.join("undo");
        fs::create_dir_all(&thumbs).unwrap();
        fs::create_dir_all(&previews).unwrap();
        let thumb = media::cache_file(&thumbs, &clip, "jpg").unwrap();
        let preview = media::cache_file(&previews, &clip, "mp4").unwrap();
        fs::write(&thumb, b"jpg").unwrap();
        fs::write(&preview, b"mp4").unwrap();

        let stashed = stash_clip(&clip, &undo, &thumbs, &previews).unwrap();
        assert!(!clip.exists());
        assert!(!dir.join("._C0001.MP4").exists());
        assert!(
            thumb.exists(),
            "thumbnail stays until the delete is discarded"
        );
        assert!(preview.exists());

        restore_dir(Path::new(&stashed.stash), Path::new(&stashed.path)).unwrap();
        assert_eq!(fs::read(&clip).unwrap(), b"video");
        assert_eq!(fs::read(dir.join("._C0001.MP4")).unwrap(), b"sidecar");
        assert!(!Path::new(&stashed.stash).exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn discarding_a_delete_removes_the_clip_and_its_cache() {
        let dir = scratch("discard");
        let clip = dir.join("C0002.MP4");
        fs::write(&clip, b"video").unwrap();
        let thumbs = dir.join("thumbs");
        let previews = dir.join("previews");
        let undo = dir.join("undo");
        fs::create_dir_all(&thumbs).unwrap();
        fs::create_dir_all(&previews).unwrap();
        let thumb = media::cache_file(&thumbs, &clip, "jpg").unwrap();
        let preview = media::cache_file(&previews, &clip, "mp4").unwrap();
        fs::write(&thumb, b"jpg").unwrap();
        fs::write(&preview, b"mp4").unwrap();
        fs::write(preview.with_extension("part.mp4"), b"part").unwrap();

        let stashed = stash_clip(&clip, &undo, &thumbs, &previews).unwrap();
        discard_dir(Path::new(&stashed.stash));

        assert!(!clip.exists());
        assert!(!Path::new(&stashed.stash).exists());
        assert!(!thumb.exists());
        assert!(!preview.exists());
        assert!(!preview.with_extension("part.mp4").exists());
        fs::remove_dir_all(dir).unwrap();
    }
}
