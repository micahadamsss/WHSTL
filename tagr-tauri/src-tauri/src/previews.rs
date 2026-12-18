use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::UNIX_EPOCH;
use tauri::Emitter;

use crate::media;

/// Highest bitrate we trust the webview to stream from disk without stalling.
const MAX_DIRECT_BITRATE: u64 = 80_000_000;
const MAX_DIRECT_HEIGHT: u64 = 2160;
/// Proxy frame height. Width follows the picture, capped at 16:9 of this height.
const PROXY_HEIGHT: u32 = 720;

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

#[derive(Clone)]
struct Probe {
    codec: String,
    pix_fmt: String,
    height: u64,
    bitrate: u64,
    duration: f64,
    fps: f64,
}

fn probe_cache() -> &'static Mutex<HashMap<(PathBuf, u128, u64), Option<Probe>>> {
    static CACHE: OnceLock<Mutex<HashMap<(PathBuf, u128, u64), Option<Probe>>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn probe_key(clip: &Path) -> Option<(PathBuf, u128, u64)> {
    let meta = fs::metadata(clip).ok()?;
    let modified = meta
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    Some((clip.to_path_buf(), modified, meta.len()))
}

fn probe(clip: &Path) -> Option<Probe> {
    let Some(key) = probe_key(clip) else {
        return probe_uncached(clip);
    };
    if let Ok(cache) = probe_cache().lock() {
        if let Some(hit) = cache.get(&key) {
            return hit.clone();
        }
    }
    let result = probe_uncached(clip);
    if let Ok(mut cache) = probe_cache().lock() {
        cache.entry(key).or_insert_with(|| result.clone());
    }
    result
}

fn probe_uncached(clip: &Path) -> Option<Probe> {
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
    let height = PROXY_HEIGHT;
    let width = PROXY_HEIGHT * 16 / 9;
    let scale = format!(
        "scale='min({width},iw)':'min({height},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2"
    );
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
        .args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-nostats",
            "-progress",
            "pipe:1",
        ])
        .arg("-i")
        .arg(clip)
        .args(["-map", "0:v:0", "-map", "0:a:0?"])
        .args(["-vf", filter])
        .args(encoder)
        .args([
            "-pix_fmt",
            "yuv420p",
            "-g",
            "6",
            "-keyint_min",
            "6",
            "-bf",
            "0",
            // libx264 clamps keyint_min to keyint/2+1 and its scene detector then
            // inserts a keyframe at that shorter gap. Turning scene cuts off keeps
            // the interval at 6 frames on both encoders.
            "-sc_threshold",
            "0",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            // Fragmented output can start playing before the encode finishes.
            // The finished file is remuxed with the index at the front.
            "-movflags",
            "frag_keyframe+empty_moov+default_base_moof",
            "-flush_packets",
            "1",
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
    let exited_ok = child.wait().map(|status| status.success()).unwrap_or(false);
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

/// Turns a finished fragmented encode into a faststart MP4 the player can seek immediately.
fn finish_proxy(partial: &Path, out: &Path) -> bool {
    if let Some(ffmpeg) = media::ffmpeg() {
        let staged = out.with_extension("fast.mp4");
        let remuxed = Command::new(ffmpeg)
            .args(["-hide_banner", "-loglevel", "error", "-y", "-i"])
            .arg(partial)
            .args(["-c", "copy", "-movflags", "+faststart", "-f", "mp4"])
            .arg(&staged)
            .status()
            .map(|status| status.success())
            .unwrap_or(false);
        let staged_ok = remuxed
            && staged.is_file()
            && fs::metadata(&staged)
                .map(|meta| meta.len() > 0)
                .unwrap_or(false);
        if staged_ok && fs::rename(&staged, out).is_ok() {
            let _ = fs::remove_file(partial);
            return true;
        }
        let _ = fs::remove_file(&staged);
    }
    fs::rename(partial, out).is_ok()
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
        EncodeStatus::Finished if finish_proxy(&partial, &out) => ProxyBuild::Ready(out),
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
/// `prioritize` defaults to true. Pass false when only pre-warming the next clip, so it cannot
/// steal the encode slot from the clip the player is actually waiting on.
#[tauri::command]
pub async fn open_clip(
    app: tauri::AppHandle,
    path: String,
    prioritize: Option<bool>,
) -> Result<OpenClip, String> {
    if prioritize.unwrap_or(true) {
        if let Ok(mut slot) = PRIORITY.lock() {
            *slot = Some(path.clone());
        }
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
pub struct ReadyClip {
    path: String,
    playback: String,
}

/// Playback paths for clips whose proxy is already on disk. Does not probe camera files,
/// so opening a large folder can fill the player cache without an ffprobe per clip.
#[tauri::command]
pub async fn plan_ready_clips(
    app: tauri::AppHandle,
    paths: Vec<String>,
) -> Result<Vec<ReadyClip>, String> {
    let cache_dir = media::cache_dir(&app, "previews")?;
    tauri::async_runtime::spawn_blocking(move || {
        paths
            .into_iter()
            .filter_map(|path| {
                let file = media::cache_file(&cache_dir, Path::new(&path), "mp4")?;
                if !file.is_file() {
                    return None;
                }
                Some(ReadyClip {
                    path,
                    playback: file.to_string_lossy().into_owned(),
                })
            })
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}

/// Size of the proxy file currently being written for `path`. Zero when none exists.
#[tauri::command]
pub async fn proxy_partial_size(app: tauri::AppHandle, path: String) -> Result<u64, String> {
    let cache_dir = media::cache_dir(&app, "previews")?;
    tauri::async_runtime::spawn_blocking(move || {
        let Some(out) = media::cache_file(&cache_dir, Path::new(&path), "mp4") else {
            return 0;
        };
        fs::metadata(out.with_extension("part.mp4"))
            .map(|meta| meta.len())
            .unwrap_or(0)
    })
    .await
    .map_err(|e| e.to_string())
}

/// Bytes of the proxy currently being written for `path`, starting at `offset`.
/// Empty when that encode has not produced a file yet.
#[tauri::command]
pub async fn read_proxy_chunk(
    app: tauri::AppHandle,
    path: String,
    offset: u64,
) -> Result<tauri::ipc::Response, String> {
    let cache_dir = media::cache_dir(&app, "previews")?;
    tauri::async_runtime::spawn_blocking(move || {
        let Some(out) = media::cache_file(&cache_dir, Path::new(&path), "mp4") else {
            return Ok(tauri::ipc::Response::new(Vec::new()));
        };
        let partial = out.with_extension("part.mp4");
        Ok(tauri::ipc::Response::new(read_from(
            &partial,
            offset,
            512 * 1024,
        )))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn read_from(path: &Path, offset: u64, max: usize) -> Vec<u8> {
    use std::io::{Read, Seek, SeekFrom};
    let Ok(mut file) = fs::File::open(path) else {
        return Vec::new();
    };
    let len = file.metadata().map(|meta| meta.len()).unwrap_or(0);
    if offset >= len {
        return Vec::new();
    }
    if file.seek(SeekFrom::Start(offset)).is_err() {
        return Vec::new();
    }
    let want = ((len - offset) as usize).min(max);
    let mut buf = vec![0; want];
    let Ok(read) = file.read(&mut buf) else {
        return Vec::new();
    };
    buf.truncate(read);
    buf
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

/// Deletes generated proxies so the next batch builds them again.
#[tauri::command]
pub async fn clear_proxies(app: tauri::AppHandle) -> Result<(), String> {
    let next = BATCH_ID.load(Ordering::Relaxed).saturating_add(1);
    BATCH_ID.store(next, Ordering::Relaxed);
    let cache_dir = media::cache_dir(&app, "previews")?;
    tauri::async_runtime::spawn_blocking(move || {
        let entries = match fs::read_dir(&cache_dir) {
            Ok(entries) => entries,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(err) => return Err(err.to_string()),
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let name = path
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("");
            if name.ends_with(".mp4") {
                let _ = fs::remove_file(path);
            }
        }
        Ok(())
    })
    .await
    .map_err(|error| error.to_string())
    .and_then(|result| result)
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
                match build_proxy(
                    &cache_dir,
                    clip,
                    plan.duration,
                    plan.fps,
                    batch,
                    &|fraction| {
                        emit_progress(base + fraction / total);
                    },
                ) {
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
        assert!(video_filter(59.94).contains("min(1280,iw)"));
        assert!(video_filter(59.94).contains("min(720,ih)"));
    }
}
