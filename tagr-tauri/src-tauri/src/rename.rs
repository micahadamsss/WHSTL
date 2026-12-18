use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

use crate::media;

#[derive(Deserialize)]
pub struct RenameRequest {
    path: String,
    stem: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameResult {
    old_path: String,
    path: String,
    name: String,
}

fn sanitize(stem: &str) -> String {
    stem.chars()
        .map(|c| {
            if c == '/' || c == ':' || c.is_control() {
                '-'
            } else {
                c
            }
        })
        .collect::<String>()
        .trim()
        .trim_start_matches('.')
        .to_string()
}

#[cfg(unix)]
fn same_file(a: &Path, b: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    match (fs::metadata(a), fs::metadata(b)) {
        (Ok(x), Ok(y)) => x.dev() == y.dev() && x.ino() == y.ino(),
        _ => false,
    }
}

#[cfg(not(unix))]
fn same_file(a: &Path, b: &Path) -> bool {
    matches!((a.canonicalize(), b.canonicalize()), (Ok(x), Ok(y)) if x == y)
}

/// First free name, adding `<sep>2`, `<sep>3`… so an existing clip is never overwritten.
/// A case-only change to the clip's own name counts as free.
fn free_target(source: &Path, stem: &str, extension: &str, separator: &str) -> PathBuf {
    let dir = source.parent().unwrap_or(Path::new("."));
    let mut n = 1;
    loop {
        let name = if n == 1 {
            format!("{stem}{extension}")
        } else {
            format!("{stem}{separator}{n}{extension}")
        };
        let candidate = dir.join(name);
        if !candidate.exists() || same_file(source, &candidate) {
            return candidate;
        }
        n += 1;
    }
}

fn cached_path(dir: &Path, clip: &Path, extension: &str) -> Option<PathBuf> {
    if extension == "mp4" {
        media::proxy_file(dir, clip)
    } else {
        media::cache_file(dir, clip, extension)
    }
}

fn move_cached(dirs: &[PathBuf], before: &[Option<PathBuf>], target: &Path, extensions: &[&str]) {
    for ((dir, old), extension) in dirs.iter().zip(before).zip(extensions) {
        if let (Some(old), Some(new)) = (old, cached_path(dir, target, extension)) {
            if old.is_file() {
                let _ = fs::rename(old, new);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("tagr-rename-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn never_overwrites_an_existing_clip() {
        let dir = scratch_dir("collide");
        let taken = dir.join("GAME_DUNK.mp4");
        let source = dir.join("C0001.mp4");
        fs::write(&taken, b"a").unwrap();
        fs::write(&source, b"b").unwrap();
        fs::write(dir.join("GAME_DUNK_2.mp4"), b"c").unwrap();
        assert_eq!(
            free_target(&source, "GAME_DUNK", ".mp4", "_"),
            dir.join("GAME_DUNK_3.mp4")
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn case_only_change_targets_the_same_file() {
        let dir = scratch_dir("case");
        let source = dir.join("dunk.mp4");
        fs::write(&source, b"a").unwrap();
        let target = free_target(&source, "DUNK", ".mp4", "_");
        assert_eq!(target.file_name().unwrap(), "DUNK.mp4");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn strips_path_characters() {
        assert_eq!(sanitize(" ../a/b:c "), "-a-b-c");
    }
}

#[tauri::command]
pub fn rename_clips(
    app: tauri::AppHandle,
    requests: Vec<RenameRequest>,
    separator: String,
) -> Result<Vec<RenameResult>, String> {
    let cache_dirs = [
        media::cache_dir(&app, "thumbnails")?,
        media::cache_dir(&app, "previews")?,
    ];
    let cache_extensions = ["jpg", "mp4"];
    let mut results = Vec::new();

    for request in requests {
        let source = PathBuf::from(&request.path);
        let stem = sanitize(&request.stem);
        if stem.is_empty() || !source.is_file() {
            continue;
        }
        let extension = source
            .extension()
            .map(|e| format!(".{}", e.to_string_lossy()))
            .unwrap_or_default();
        let target = free_target(&source, &stem, &extension, &separator);
        if target == source {
            continue;
        }

        let cached: Vec<Option<PathBuf>> = cache_dirs
            .iter()
            .zip(cache_extensions)
            .map(|(dir, ext)| cached_path(dir, &source, ext))
            .collect();

        fs::rename(&source, &target).map_err(|e| {
            let name = source.file_name().unwrap_or_default().to_string_lossy();
            format!("Couldn't rename {name}: {e}")
        })?;
        move_cached(&cache_dirs, &cached, &target, &cache_extensions);

        results.push(RenameResult {
            old_path: request.path,
            name: target
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned(),
            path: target.to_string_lossy().into_owned(),
        });
    }
    Ok(results)
}
