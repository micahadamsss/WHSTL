use std::fs;
use std::path::Path;
use std::process::Command;

use crate::media;

fn extract_attached(ffmpeg: &Path, clip: &Path, out: &Path) -> bool {
    let copied = Command::new(ffmpeg)
        .args(["-hide_banner", "-loglevel", "error", "-i"])
        .arg(clip)
        .args([
            "-map",
            "0:v:m:attached_pic",
            "-frames:v",
            "1",
            "-c",
            "copy",
            "-y",
        ])
        .arg(out)
        .status()
        .map(|status| status.success())
        .unwrap_or(false);
    copied
        && out.is_file()
        && fs::metadata(out)
            .map(|meta| meta.len() > 0)
            .unwrap_or(false)
}

fn extract_frame(ffmpeg: &Path, clip: &Path, out: &Path, seek: Option<&str>) -> bool {
    let mut cmd = Command::new(ffmpeg);
    cmd.args(["-hide_banner", "-loglevel", "error"]);
    if let Some(seconds) = seek {
        cmd.args(["-ss", seconds]);
    }
    cmd.arg("-i")
        .arg(clip)
        .args(["-frames:v", "1", "-vf", "scale=160:-2", "-q:v", "5", "-y"])
        .arg(out);
    cmd.status().map(|s| s.success()).unwrap_or(false) && out.is_file()
}

fn make_thumbnail(cache_dir: &Path, clip: &Path) -> Option<String> {
    let out = media::cache_file(cache_dir, clip, "jpg")?;
    if !out.is_file() {
        let ffmpeg = media::ffmpeg()?;
        fs::create_dir_all(cache_dir).ok()?;
        // A poster stored in the file shows up like Finder. Otherwise grab one frame.
        if !extract_attached(ffmpeg, clip, &out)
            && !extract_frame(ffmpeg, clip, &out, Some("0.5"))
            && !extract_frame(ffmpeg, clip, &out, None)
        {
            return None;
        }
    }
    Some(out.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn clip_thumbnail(app: tauri::AppHandle, path: String) -> Result<Option<String>, String> {
    let cache_dir = media::cache_dir(&app, "thumbnails")?;
    tauri::async_runtime::spawn_blocking(move || make_thumbnail(&cache_dir, Path::new(&path)))
        .await
        .map_err(|e| e.to_string())
}
