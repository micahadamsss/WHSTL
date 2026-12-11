use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::Emitter;

use crate::media;

/// Highest bitrate we trust the webview to stream from disk without stalling.
const MAX_DIRECT_BITRATE: u64 = 80_000_000;
const MAX_DIRECT_HEIGHT: u64 = 2160;

/// One proxy at a time; FFmpeg already saturates every core.
static BUILD_LOCK: Mutex<()> = Mutex::new(());
/// The folder batch currently allowed to keep encoding. A newer folder replaces it.
static BATCH_ID: AtomicU64 = AtomicU64::new(0);
/// True while that batch is inside its encode loop. A finished batch does not block a new import.
static BATCH_RUNNING: AtomicBool = AtomicBool::new(false);
static BATCH_CLAIM: Mutex<()> = Mutex::new(());
/// The clip the player is showing. The batch builds this one next, interrupting whatever is in progress.
static PRIORITY: Mutex<Option<String>> = Mutex::new(None);
/// Clips still waiting, not including the one currently encoding. The encoder reads this to decide whether to stop.
static QUEUED: Mutex<Vec<String>> = Mutex::new(Vec::new());

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct PreviewProgress {
    path: String,
    progress: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewSource {
    path: String,
    is_proxy: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ProxyBatchProgress {
    batch: u64,
    progress: f64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ProxyReady {
    batch: u64,
    source: String,
    playback: String,
}

struct Plan {
    playback: PathBuf,
    pending: bool,
    duration: f64,
    fps: f64,
}

struct Probe {
    codec: String,
    pix_fmt: String,
    height: u64,
    bitrate: u64,
    duration: f64,
    fps: f64,
}

fn probe(clip: &Path) -> Option<Probe> {
    let output = Command::new(media::ffprobe()?)
        .args(["-v", "error", "-select_streams", "v:0"])
        .args([
            "-show_entries",
            "stream=codec_name,pix_fmt,height,bit_rate,r_frame_rate:format=duration,bit_rate",
        ])
        .args(["-of", "default=nw=1"])
        .arg(clip)
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&output.stdout);
    let mut fields: HashMap<&str, &str> = HashMap::new();
    for line in text.lines() {
        if let Some((key, value)) = line.split_once('=') {
            // The stream's bit_rate comes first; keep it over the container's.
            fields.entry(key).or_insert(value);
        }
    }
    let number = |key: &str| fields.get(key).and_then(|v| v.parse::<f64>().ok());
    Some(Probe {
        codec: fields.get("codec_name")?.to_string(),
        pix_fmt: fields.get("pix_fmt").unwrap_or(&"").to_string(),
        height: number("height").unwrap_or(0.0) as u64,
        bitrate: number("bit_rate").unwrap_or(0.0) as u64,
        duration: number("duration").unwrap_or(0.0),
        fps: parse_rate(fields.get("r_frame_rate").copied().unwrap_or("")),
    })
}

fn parse_rate(value: &str) -> f64 {
    let value = value.trim();
    if let Some((num, den)) = value.split_once('/') {
        let numerator = num.parse::<f64>().unwrap_or(0.0);
        let denominator = den.parse::<f64>().unwrap_or(0.0);
        if denominator == 0.0 {
            0.0
        } else {
            numerator / denominator
        }
    } else {
        value.parse::<f64>().unwrap_or(0.0)
    }
}

/// 120fps proxies stall the webview and often fail to open a second hardware encoder.
fn video_filter(fps: f64) -> String {
    let scale = "scale='min(1920,iw)':'min(1080,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2";
    if fps > 60.5 {
        format!("{scale},fps=60,format=yuv420p")
    } else {
        format!("{scale},format=yuv420p")
    }
}

fn proxy_file_ok(path: &Path) -> bool {
    let Ok(meta) = fs::metadata(path) else {
        return false;
    };
    if meta.len() == 0 {
        return false;
    }
    probe(path).is_some_and(|info| {
        info.codec == "h264"
            && matches!(info.pix_fmt.as_str(), "yuv420p" | "yuvj420p" | "nv12")
            && info.height > 0
    })
}

/// Apple's hardware decoders only cover 8-bit 4:2:0 H.264/HEVC; anything else decodes on the CPU.
fn plays_smoothly(info: &Probe) -> bool {
    matches!(info.codec.as_str(), "h264" | "hevc")
        && matches!(info.pix_fmt.as_str(), "yuv420p" | "yuvj420p" | "nv12")
        && info.height <= MAX_DIRECT_HEIGHT
        && info.bitrate <= MAX_DIRECT_BITRATE
}

fn batch_cancelled(batch: u64) -> bool {
    batch != 0 && BATCH_ID.load(Ordering::Relaxed) != batch
}

/// Cached proxy, or the camera file when the Mac can already play it smoothly.
fn plan_clip(cache_dir: &Path, clip: &Path) -> Plan {
    if let Some(file) = media::cache_file(cache_dir, clip, "mp4") {
        if file.is_file() {
            return Plan {
                playback: file,
                pending: false,
                duration: 0.0,
                fps: 0.0,
            };
        }
    }
    let info = probe(clip);
    let duration = info.as_ref().map(|item| item.duration).unwrap_or(0.0);
    let fps = info.as_ref().map(|item| item.fps).unwrap_or(0.0);
    // A file we cannot identify still needs a proxy. Playing the camera original is what stalls.
    let smooth = info.as_ref().map(plays_smoothly).unwrap_or(false);
    Plan {
        playback: clip.to_path_buf(),
        pending: !smooth,
        duration,
        fps,
    }
}

fn priority_target() -> Option<String> {
    PRIORITY.lock().ok().and_then(|slot| slot.clone())
}

fn clear_priority_if(path: &str) {
    if let Ok(mut slot) = PRIORITY.lock() {
        if slot.as_deref() == Some(path) {
            *slot = None;
        }
    }
}

fn remember_queue(queue: &VecDeque<String>) {
    if let Ok(mut queued) = QUEUED.lock() {
        *queued = queue.iter().cloned().collect();
    }
}

/// True when the player moved to a clip that is still waiting, so the current encode should stop.
fn should_preempt(current: &str) -> bool {
    let Some(next) = priority_target() else {
        return false;
    };
    if next == current {
        return false;
    }
    QUEUED
        .lock()
        .ok()
        .map(|queued| queued.iter().any(|path| path == &next))
        .unwrap_or(false)
}

/// Puts `focus` first, then the waiting clips after it in folder order, then the ones before it.
fn reorder_around(queue: &mut VecDeque<String>, focus: &str, order: &[String]) {
    let pending: Vec<String> = queue.drain(..).collect();
    let contains = |path: &String| pending.iter().any(|item| item == path);
    let Some(start) = order.iter().position(|path| path == focus) else {
        *queue = pending.into();
        return;
    };
    if contains(&focus.to_string()) {
        queue.push_back(focus.to_string());
    }
    let after = order.iter().skip(start + 1);
    let before = order.iter().take(start);
    for path in after.chain(before) {
        if path != focus && contains(path) {
            queue.push_back(path.clone());
        }
    }
}

enum EncodeStatus {
    Finished,
    Interrupted,
    Failed,
}

fn encode(
    clip: &Path,
    out: &Path,
    duration: f64,
    filter: &str,
    encoder: &[&str],
    batch: u64,
    report: &dyn Fn(f64),
) -> EncodeStatus {
    let Some(ffmpeg) = media::ffmpeg() else {
        return EncodeStatus::Failed;
    };
    let child = Command::new(ffmpeg)
        .args(["-hide_banner", "-loglevel", "error", "-nostats", "-progress", "pipe:1"])
        .arg("-i")
        .arg(clip)
        .args(["-map", "0:v:0", "-map", "0:a:0?"])
        .args(["-vf", filter])
        .args(encoder)
        .args([
            "-pix_fmt",
            "yuv420p",
            "-g",
            "30",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            "-f",
            "mp4",
            "-y",
        ])
        .arg(out)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn();
    let Ok(mut child) = child else {
        return EncodeStatus::Failed;
    };

    let mut interrupted = false;
    let mut last_percent = -1;
    if let Some(stdout) = child.stdout.take() {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            let current = clip.to_string_lossy();
            if batch_cancelled(batch) || should_preempt(&current) {
                interrupted = true;
                let _ = child.kill();
                break;
            }
            let Some(micros) = line.strip_prefix("out_time_us=") else {
                continue;
            };
            let Ok(micros) = micros.parse::<f64>() else {
                continue;
            };
            if duration <= 0.0 {
                continue;
            }
            let progress = (micros / 1_000_000.0 / duration).clamp(0.0, 1.0);
            let percent = (progress * 100.0) as i32;
            if percent != last_percent {
                last_percent = percent;
                report(progress);
            }
        }
    }
    // A finished file stays. Switching clips only abandons an encode we actually killed.
    let exited_ok = child
        .wait()
        .map(|status| status.success())
        .unwrap_or(false);
    if interrupted {
        EncodeStatus::Interrupted
    } else if exited_ok && proxy_file_ok(out) {
        EncodeStatus::Finished
    } else if batch_cancelled(batch) {
        EncodeStatus::Interrupted
    } else {
        EncodeStatus::Failed
    }
}

enum ProxyBuild {
    Ready(PathBuf),
    Interrupted,
    Failed,
}

fn build_proxy(
    cache_dir: &Path,
    clip: &Path,
    duration: f64,
    fps: f64,
    batch: u64,
    report: &dyn Fn(f64),
) -> ProxyBuild {
    let Some(out) = media::cache_file(cache_dir, clip, "mp4") else {
        return ProxyBuild::Failed;
    };
    if out.is_file() {
        return ProxyBuild::Ready(out);
    }
    let _guard = BUILD_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    // Another request may have finished this clip while we waited.
    if out.is_file() {
        return ProxyBuild::Ready(out);
    }
    if fs::create_dir_all(cache_dir).is_err() {
        return ProxyBuild::Failed;
    }
    let partial = out.with_extension("part.mp4");
    let filter = video_filter(fps);
    // allow_sw covers a busy hardware encoder (playback is often using it). Otherwise libx264.
    let hardware = ["-c:v", "h264_videotoolbox", "-allow_sw", "1", "-b:v", "8M"];
    let software = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "22"];
    let status = match encode(clip, &partial, duration, &filter, &hardware, batch, report) {
        EncodeStatus::Failed => encode(clip, &partial, duration, &filter, &software, batch, report),
        other => other,
    };
    match status {
        EncodeStatus::Finished if fs::rename(&partial, &out).is_ok() => ProxyBuild::Ready(out),
        EncodeStatus::Interrupted => {
            let _ = fs::remove_file(&partial);
            ProxyBuild::Interrupted
        }
        _ => {
            let _ = fs::remove_file(&partial);
            ProxyBuild::Failed
        }
    }
}

/// Returns the file the player should load: the clip itself, or a cached 1080p proxy when the
/// original would decode in software (e.g. 10-bit 4:2:2 camera footage).
#[tauri::command]
pub async fn clip_preview(app: tauri::AppHandle, path: String) -> Result<PreviewSource, String> {
    let cache_dir = media::cache_dir(&app, "previews")?;
    tauri::async_runtime::spawn_blocking(move || {
        let clip = Path::new(&path);
        let direct = PreviewSource {
            path: path.clone(),
            is_proxy: false,
        };
        let Some(info) = probe(clip) else {
            return direct;
        };
        if plays_smoothly(&info) {
            return direct;
        }
        let source_path = path.clone();
        match build_proxy(&cache_dir, clip, info.duration, info.fps, 0, &|progress| {
            let _ = app.emit(
                "clip-preview-progress",
                PreviewProgress {
                    path: source_path.clone(),
                    progress,
                },
            );
        }) {
            ProxyBuild::Ready(proxy) => PreviewSource {
                path: proxy.to_string_lossy().into_owned(),
                is_proxy: true,
            },
            ProxyBuild::Interrupted | ProxyBuild::Failed => direct,
        }
    })
    .await
    .map_err(|e| e.to_string())
}

fn claim_batch(batch: u64) -> bool {
    let _guard = BATCH_CLAIM
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let current = BATCH_ID.load(Ordering::Relaxed);
    let running = BATCH_RUNNING.load(Ordering::Relaxed);
    if running && current > batch {
        return false;
    }
    BATCH_ID.store(batch, Ordering::Relaxed);
    BATCH_RUNNING.store(true, Ordering::Relaxed);
    true
}

fn release_batch(batch: u64) {
    let _guard = BATCH_CLAIM
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if BATCH_ID.load(Ordering::Relaxed) == batch {
        BATCH_RUNNING.store(false, Ordering::Relaxed);
    }
}

struct BatchRun(u64);
impl Drop for BatchRun {
    fn drop(&mut self) {
        release_batch(self.0);
    }
}

/// Plays immediately: a cached proxy, the camera file, or the camera file while a proxy is queued.
#[tauri::command]
pub async fn open_clip(app: tauri::AppHandle, path: String) -> Result<OpenClip, String> {
    if let Ok(mut slot) = PRIORITY.lock() {
        *slot = Some(path.clone());
    }
    let cache_dir = media::cache_dir(&app, "previews")?;
    tauri::async_runtime::spawn_blocking(move || {
        let plan = plan_clip(&cache_dir, Path::new(&path));
        Ok(OpenClip {
            playback: plan.playback.to_string_lossy().into_owned(),
            pending: plan.pending,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenClip {
    playback: String,
    pending: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyBatchOutcome {
    /// False when a newer folder import took over. The caller must not treat that as success.
    completed: bool,
    /// Clips that still have no proxy after the hardware encoder and libx264 both failed.
    failed: Vec<String>,
}

fn stopped() -> ProxyBatchOutcome {
    ProxyBatchOutcome {
        completed: false,
        failed: Vec::new(),
    }
}

/// Builds missing proxies in the background. The clip being watched is encoded next.
#[tauri::command]
pub async fn prepare_proxies(
    app: tauri::AppHandle,
    paths: Vec<String>,
    batch: u64,
) -> Result<ProxyBatchOutcome, String> {
    if !claim_batch(batch) {
        return Ok(stopped());
    }
    let cache_dir = media::cache_dir(&app, "previews")?;
    tauri::async_runtime::spawn_blocking(move || {
        let _run = BatchRun(batch);
        let total = paths.len() as f64;
        if total == 0.0 || batch_cancelled(batch) {
            return Ok(ProxyBatchOutcome {
                completed: !batch_cancelled(batch),
                failed: Vec::new(),
            });
        }
        let emit_progress = |progress: f64| {
            let _ = app.emit(
                "proxy-batch-progress",
                ProxyBatchProgress {
                    batch,
                    progress: progress.clamp(0.0, 1.0),
                },
            );
        };
        let emit_ready = |source: &str, playback: &str| {
            let _ = app.emit(
                "proxy-ready",
                ProxyReady {
                    batch,
                    source: source.to_string(),
                    playback: playback.to_string(),
                },
            );
        };
        let order = paths.clone();
        let mut queue: VecDeque<String> = paths.into();
        let mut finished = 0.0;
        let mut failed = Vec::new();
        let mut attempts: HashMap<String, u8> = HashMap::new();
        while !queue.is_empty() {
            if batch_cancelled(batch) {
                return Ok(stopped());
            }
            if let Some(focus) = priority_target() {
                if queue.iter().any(|path| path == &focus) {
                    reorder_around(&mut queue, &focus, &order);
                }
            }
            let Some(path) = queue.pop_front() else {
                break;
            };
            clear_priority_if(&path);
            remember_queue(&queue);
            let base = finished / total;
            let clip = Path::new(&path);
            let plan = plan_clip(&cache_dir, clip);
            let playback = if plan.pending {
                match build_proxy(&cache_dir, clip, plan.duration, plan.fps, batch, &|fraction| {
                    emit_progress(base + fraction / total);
                }) {
                    ProxyBuild::Ready(proxy) => proxy.to_string_lossy().into_owned(),
                    ProxyBuild::Interrupted => {
                        if batch_cancelled(batch) {
                            return Ok(stopped());
                        }
                        queue.push_back(path);
                        continue;
                    }
                    ProxyBuild::Failed => {
                        let count = attempts.entry(path.clone()).or_default();
                        *count += 1;
                        if *count < 2 {
                            queue.push_back(path);
                            continue;
                        }
                        failed.push(path.clone());
                        path.clone()
                    }
                }
            } else {
                plan.playback.to_string_lossy().into_owned()
            };
            if batch_cancelled(batch) {
                return Ok(stopped());
            }
            emit_ready(&path, &playback);
            finished += 1.0;
            emit_progress(finished / total);
        }
        Ok(ProxyBatchOutcome {
            completed: true,
            failed,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::{parse_rate, video_filter};

    #[test]
    fn parses_fractional_frame_rates() {
        assert!((parse_rate("120000/1001") - 119.88).abs() < 0.01);
        assert_eq!(parse_rate("60"), 60.0);
        assert_eq!(parse_rate(""), 0.0);
    }

    #[test]
    fn caps_high_frame_rates_and_leaves_broadcast_rates() {
        assert!(video_filter(119.88).contains("fps=60"));
        assert!(!video_filter(59.94).contains("fps=60"));
        assert!(!video_filter(0.0).contains("fps=60"));
    }
}
