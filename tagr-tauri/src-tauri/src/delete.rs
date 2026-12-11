use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::media;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteOutcome {
    pub deleted: Vec<String>,
    pub error: Option<String>,
}

fn file_label(path: &Path) -> String {
    path.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

/// Removes the clip, its cached thumbnail and proxy, and a macOS AppleDouble sidecar
/// (`._clip.mp4`) so nothing by that name is left in the folder.
fn remove_clip(path: &Path, thumbnail_dir: &Path, preview_dir: &Path) -> Result<(), String> {
    if !path.is_file() {
        return Err(format!("Couldn't find {}.", file_label(path)));
    }

    if let Some(thumb) = media::cache_file(thumbnail_dir, path, "jpg") {
        let _ = fs::remove_file(thumb);
    }
    if let Some(preview) = media::cache_file(preview_dir, path, "mp4") {
        let partial = preview.with_extension("part.mp4");
        let _ = fs::remove_file(&preview);
        let _ = fs::remove_file(partial);
    }
    if let Some(name) = path.file_name() {
        let sidecar = path.with_file_name(format!("._{}", name.to_string_lossy()));
        let _ = fs::remove_file(sidecar);
    }

    fs::remove_file(path).map_err(|e| format!("Couldn't delete {}: {e}", file_label(path)))
}

#[tauri::command]
pub fn delete_clips(app: tauri::AppHandle, paths: Vec<String>) -> Result<DeleteOutcome, String> {
    let thumbnail_dir = media::cache_dir(&app, "thumbnails")?;
    let preview_dir = media::cache_dir(&app, "previews")?;
    let mut deleted = Vec::new();
    let mut error = None;

    for path in paths {
        let source = PathBuf::from(&path);
        match remove_clip(&source, &thumbnail_dir, &preview_dir) {
            Ok(()) => deleted.push(path),
            Err(message) => {
                error = Some(message);
                break;
            }
        }
    }

    Ok(DeleteOutcome { deleted, error })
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
    fn deletes_the_clip_its_cache_and_the_sidecar() {
        let dir = scratch("clip");
        let clip = dir.join("C0001.MP4");
        fs::write(&clip, b"video").unwrap();
        fs::write(dir.join("._C0001.MP4"), b"sidecar").unwrap();

        let thumbs = dir.join("thumbs");
        let previews = dir.join("previews");
        fs::create_dir_all(&thumbs).unwrap();
        fs::create_dir_all(&previews).unwrap();
        let thumb = media::cache_file(&thumbs, &clip, "jpg").unwrap();
        let preview = media::cache_file(&previews, &clip, "mp4").unwrap();
        fs::write(&thumb, b"jpg").unwrap();
        fs::write(&preview, b"mp4").unwrap();
        fs::write(preview.with_extension("part.mp4"), b"part").unwrap();

        remove_clip(&clip, &thumbs, &previews).unwrap();

        assert!(!clip.exists());
        assert!(!dir.join("._C0001.MP4").exists());
        assert!(!thumb.exists());
        assert!(!preview.exists());
        assert!(!preview.with_extension("part.mp4").exists());
        fs::remove_dir_all(dir).unwrap();
    }
}
