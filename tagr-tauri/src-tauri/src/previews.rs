use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::Emitter;

use crate::media;

/// Proxy frame height. Width follows the picture, capped at 16:9 of this height.
const PROXY_HEIGHT: u32 = 720;
/// One fixed curve for 10-bit and log footage, so the 8-bit proxy is not flat.
const CONTRAST_CURVE: &str = "curves=master='0/0 0.15/0.05 0.5/0.55 0.85/0.95 1/1'";
const DEFAULT_CACHE_LIMIT: u64 = 30 * 1024 * 1024 * 1024;

/// One proxy at a time; FFmpeg already saturates every core.
static BUILD_LOCK: Mutex<()> = Mutex::new(());
/// The folder batch currently allowed to keep encoding. A newer folder replaces it.
static BATCH_ID: AtomicU64 = AtomicU64::new(0);
/// True while that batch is inside its encode loop. A finished batch does not block a new import.
static BATCH_RUNNING: AtomicBool = AtomicBool::new(false);
static BATCH_CLAIM: Mutex<()> = Mutex::new(());
/// The clip the player is showing. The batch builds this one next, interrupting whatever is in progress.
static PRIORITY: Mutex<Option<String>> = Mutex::new(None);
/// The clip that is open. Its proxy is never deleted to make room in the cache.
static OPEN_CLIP: Mutex<Option<String>> = Mutex::new(None);
/// Clips still waiting, not including the one currently encoding. The encoder reads this to decide whether to stop.
static QUEUED: Mutex<Vec<String>> = Mutex::new(Vec::new());
/// Finished proxy files are kept under this many bytes. Default 30 GB.
static CACHE_LIMIT: AtomicU64 = AtomicU64::new(DEFAULT_CACHE_LIMIT);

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
    /// "original", "proxy", "ffmpeg", or "failed".
    mode: String,
}

struct Plan {
    playback: PathBuf,
    pending: bool,
    duration: f64,
    fps: f64,
    curve: bool,
    /// AVFoundation could not open the camera file, so the proxy is the playable copy.
    needs_ffmpeg: bool,
    play_original: bool,
}

#[derive(Clone)]
struct Probe {
    codec: String,
    pix_fmt: String,
    width: u64,
    height: u64,
    bits: u32,
    color_transfer: String,
    duration: f64,
    fps: f64,
}

#[derive(Clone)]
struct Classified {
    info: Probe,
    all_intra: bool,
    avfoundation: bool,
}

fn probe_cache() -> &'static Mutex<HashMap<(PathBuf, u128, u64), Option<Probe>>> {
    static CACHE: OnceLock<Mutex<HashMap<(PathBuf, u128, u64), Option<Probe>>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn class_cache() -> &'static Mutex<HashMap<(PathBuf, u128, u64), Classified>> {
    static CACHE: OnceLock<Mutex<HashMap<(PathBuf, u128, u64), Classified>>> = OnceLock::new();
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
            "stream=codec_name,pix_fmt,width,height,bits_per_raw_sample,color_transfer,r_frame_rate:format=duration",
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
        width: number("width").unwrap_or(0.0) as u64,
        height: number("height").unwrap_or(0.0) as u64,
        bits: number("bits_per_raw_sample").unwrap_or(0.0) as u32,
        color_transfer: fields.get("color_transfer").unwrap_or(&"").to_string(),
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

/// 120fps proxies are capped at 60. A contrast curve is added for 10-bit and log sources.
fn video_filter(fps: f64, curve: bool) -> String {
    let height = PROXY_HEIGHT;
    let width = PROXY_HEIGHT * 16 / 9;
    let mut parts = vec![format!(
        "scale='min({width},iw)':'min({height},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2"
    )];
    if fps > 60.5 {
        parts.push("fps=60".to_string());
    }
    if curve {
        parts.push(CONTRAST_CURVE.to_string());
    }
    parts.push("format=yuv420p".to_string());
    parts.join(",")
}

fn fits_in_1080p(width: u64, height: u64) -> bool {
    if width == 0 || height == 0 {
        return false;
    }
    let long = width.max(height);
    let short = width.min(height);
    long <= 1920 && short <= 1080
}

fn needs_contrast_curve(info: &Probe) -> bool {
    let fmt = info.pix_fmt.to_ascii_lowercase();
    let ten_bit = info.bits >= 10
        || fmt.contains("p10")
        || fmt.contains("p12")
        || fmt.contains("p16")
        || fmt.contains("10le")
        || fmt.contains("12le")
        || fmt.contains("16le");
    let transfer = info.color_transfer.to_ascii_lowercase();
    let log = transfer.contains("log") || transfer == "smpte2084" || transfer == "arib-std-b67";
    ten_bit || log
}

/// True when every video packet is a keyframe. Stops at the first predicted frame.
fn all_intra(clip: &Path) -> bool {
    let Some(ffprobe) = media::ffprobe() else {
        return false;
    };
    let Ok(mut child) = Command::new(ffprobe)
        .args([
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "packet=flags",
            "-of",
            "csv=p=0",
        ])
        .arg(clip)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
    else {
        return false;
    };
    let mut saw_frame = false;
    let mut intra = true;
    if let Some(stdout) = child.stdout.take() {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            let flags = line.trim();
            if flags.is_empty() {
                continue;
            }
            saw_frame = true;
            if !flags.starts_with('K') {
                intra = false;
                let _ = child.kill();
                break;
            }
        }
    }
    let _ = child.wait();
    saw_frame && intra
}

#[cfg(target_os = "macos")]
fn avfoundation_can_open(path: &Path) -> bool {
    use std::sync::mpsc;
    use std::time::Duration;

    use block2::RcBlock;
    use objc2::rc::autoreleasepool;
    use objc2_av_foundation::{AVAssetTrack, AVMediaTypeVideo, AVURLAsset};
    use objc2_foundation::{NSArray, NSError, NSString, NSURL};

    let Some(media_type) = (unsafe { AVMediaTypeVideo }) else {
        return false;
    };
    let text = path.to_string_lossy().into_owned();
    autoreleasepool(|_| {
        let ns_path = NSString::from_str(&text);
        let url = NSURL::fileURLWithPath(&ns_path);
        let asset = unsafe { AVURLAsset::URLAssetWithURL_options(&url, None) };
        let (tx, rx) = mpsc::channel();
        let handler = RcBlock::new(
            move |tracks: *mut NSArray<AVAssetTrack>, error: *mut NSError| {
                let ok = error.is_null() && !tracks.is_null() && unsafe { (*tracks).count() > 0 };
                let _ = tx.send(ok);
            },
        );
        unsafe {
            asset.loadTracksWithMediaType_completionHandler(media_type, &handler);
        }
        let tracks_ok = rx.recv_timeout(Duration::from_secs(20)).unwrap_or(false);
        tracks_ok && unsafe { asset.isPlayable() }
    })
}

#[cfg(not(target_os = "macos"))]
fn avfoundation_can_open(_path: &Path) -> bool {
    true
}

fn classify(clip: &Path) -> Option<Classified> {
    let key = probe_key(clip)?;
    if let Ok(cache) = class_cache().lock() {
        if let Some(hit) = cache.get(&key) {
            return Some(hit.clone());
        }
    }
    let info = probe_uncached(clip)?;
    let result = Classified {
        all_intra: all_intra(clip),
        avfoundation: avfoundation_can_open(clip),
        info,
    };
    if let Ok(mut cache) = class_cache().lock() {
        cache.insert(key, result.clone());
    }
    Some(result)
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

fn batch_cancelled(batch: u64) -> bool {
    batch != 0 && BATCH_ID.load(Ordering::Relaxed) != batch
}

fn touch(path: &Path) {
    if let Ok(file) = fs::File::open(path) {
        let _ = file.set_modified(SystemTime::now());
    }
}

fn is_finished_proxy(name: &str) -> bool {
    name.ends_with(".mp4") && !name.ends_with(".part.mp4") && !name.ends_with(".fast.mp4")
}

fn protected_proxy_paths(cache_dir: &Path) -> Vec<PathBuf> {
    let Ok(slot) = OPEN_CLIP.lock() else {
        return Vec::new();
    };
    let Some(path) = slot.as_deref() else {
        return Vec::new();
    };
    media::proxy_file(cache_dir, Path::new(path))
        .into_iter()
        .collect()
}

/// Deletes finished proxies until `dir` is within `limit`.
/// The sort key is last use (file modified time, updated when playback loads the proxy),
/// not the time the file was created.
fn trim_cache(dir: &Path, limit: u64, protect: &[PathBuf]) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut files = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|item| item.to_str()) else {
            continue;
        };
        if !is_finished_proxy(name) {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        files.push((meta.modified().unwrap_or(UNIX_EPOCH), meta.len(), path));
    }
    let mut total: u64 = files.iter().map(|item| item.1).sum();
    if total <= limit {
        return;
    }
    files.sort_by_key(|item| item.0);
    for (_, len, path) in files {
        if total <= limit {
            break;
        }
        if protect.iter().any(|keep| keep == &path) {
            continue;
        }
        if fs::remove_file(&path).is_ok() {
            total = total.saturating_sub(len);
        }
    }
}

fn cache_limit() -> u64 {
    CACHE_LIMIT.load(Ordering::Relaxed)
}

fn gigabytes_to_bytes(gigabytes: f64) -> u64 {
    let gb = if gigabytes.is_finite() {
        gigabytes.clamp(1.0, 500.0)
    } else {
        30.0
    };
    (gb * 1024.0 * 1024.0 * 1024.0).round() as u64
}

/// A versioned proxy, or the camera file when it is already all-intra and 1080p or smaller.
fn plan_clip(cache_dir: &Path, clip: &Path) -> Plan {
    if let Some(file) = media::proxy_file(cache_dir, clip) {
        if file.is_file() && proxy_file_ok(&file) {
            return Plan {
                playback: file,
                pending: false,
                duration: 0.0,
                fps: 0.0,
                curve: false,
                needs_ffmpeg: false,
                play_original: false,
            };
        }
    }
    let class = classify(clip);
    let duration = class.as_ref().map(|item| item.info.duration).unwrap_or(0.0);
    let fps = class.as_ref().map(|item| item.info.fps).unwrap_or(0.0);
    let curve = class
        .as_ref()
        .map(|item| needs_contrast_curve(&item.info))
        .unwrap_or(false);
    let avfoundation = class
        .as_ref()
        .map(|item| item.avfoundation)
        .unwrap_or_else(|| avfoundation_can_open(clip));
    let play_original = class.as_ref().is_some_and(|item| {
        item.avfoundation && item.all_intra && fits_in_1080p(item.info.width, item.info.height)
    });
    Plan {
        playback: clip.to_path_buf(),
        pending: !play_original,
        duration,
        fps,
        curve,
        needs_ffmpeg: !avfoundation,
        play_original,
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
            // Every frame is a keyframe. Scene detection would otherwise open a gap.
            "-g",
            "1",
            "-keyint_min",
            "1",
            "-bf",
            "0",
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
    curve: bool,
    batch: u64,
    report: &dyn Fn(f64),
) -> ProxyBuild {
    let Some(out) = media::proxy_file(cache_dir, clip) else {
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
    let filter = video_filter(fps, curve);
    // allow_sw covers a busy hardware encoder (playback is often using it). Otherwise libx264.
    let hardware = ["-c:v", "h264_videotoolbox", "-allow_sw", "1", "-b:v", "20M"];
    let software = ["-c:v", "libx264", "-crf", "20"];
    let status = match encode(clip, &partial, duration, &filter, &hardware, batch, report) {
        EncodeStatus::Failed => encode(clip, &partial, duration, &filter, &software, batch, report),
        other => other,
    };
    match status {
        EncodeStatus::Finished if finish_proxy(&partial, &out) => {
            let mut protect = protected_proxy_paths(cache_dir);
            if !protect.iter().any(|path| path == &out) {
                protect.push(out.clone());
            }
            trim_cache(cache_dir, cache_limit(), &protect);
            touch(&out);
            ProxyBuild::Ready(out)
        }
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

/// Returns the file a caller asked to prepare: the clip itself, or its proxy.
#[tauri::command]
pub async fn clip_preview(app: tauri::AppHandle, path: String) -> Result<PreviewSource, String> {
    let cache_dir = media::cache_dir(&app, "previews")?;
    tauri::async_runtime::spawn_blocking(move || {
        let clip = Path::new(&path);
        let direct = PreviewSource {
            path: path.clone(),
            is_proxy: false,
        };
        let plan = plan_clip(&cache_dir, clip);
        if !plan.pending {
            return PreviewSource {
                path: plan.playback.to_string_lossy().into_owned(),
                is_proxy: plan.playback.as_path() != clip,
            };
        }
        let source_path = path.clone();
        match build_proxy(
            &cache_dir,
            clip,
            plan.duration,
            plan.fps,
            plan.curve,
            0,
            &|progress| {
                let _ = app.emit(
                    "clip-preview-progress",
                    PreviewProgress {
                        path: source_path.clone(),
                        progress,
                    },
                );
            },
        ) {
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
                let file = media::proxy_file(&cache_dir, Path::new(&path))?;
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
        let Some(out) = media::proxy_file(&cache_dir, Path::new(&path)) else {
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
        let Some(out) = media::proxy_file(&cache_dir, Path::new(&path)) else {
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
    /// Subset of `failed` that AVFoundation could not open either.
    unplayable: Vec<String>,
}

fn stopped() -> ProxyBatchOutcome {
    ProxyBatchOutcome {
        completed: false,
        failed: Vec::new(),
        unplayable: Vec::new(),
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

/// The open clip is encoded next. Its finished proxy is kept when the cache is trimmed.
#[tauri::command]
pub fn focus_proxy(app: tauri::AppHandle, path: String) -> Result<(), String> {
    if let Ok(mut slot) = PRIORITY.lock() {
        *slot = Some(path.clone());
    }
    if let Ok(mut slot) = OPEN_CLIP.lock() {
        *slot = Some(path.clone());
    }
    let _ = media::cache_dir(&app, "previews");
    Ok(())
}

fn is_play_original(clip: &Path) -> bool {
    classify(clip).is_some_and(|item| {
        item.avfoundation && item.all_intra && fits_in_1080p(item.info.width, item.info.height)
    })
}

/// The renamed faststart proxy, after `.fast.mp4` has been moved into place.
/// Never the growing `.part.mp4`, and never a clip marked play-original.
pub fn playback_proxy(cache_dir: &Path, clip: &Path) -> Option<PathBuf> {
    if is_play_original(clip) {
        return None;
    }
    let file = media::proxy_file(cache_dir, clip)?;
    let name = file.file_name().and_then(|item| item.to_str())?;
    if !is_finished_proxy(name) || !proxy_file_ok(&file) {
        return None;
    }
    Some(file)
}

/// Last-used time for cache eviction. Playback calls this when it loads the proxy.
pub fn mark_proxy_used(path: &Path) {
    touch(path);
}

/// Stores the proxy cache cap, in gigabytes, and deletes the least recently used proxies past that cap.
#[tauri::command]
pub async fn set_proxy_cache_limit(app: tauri::AppHandle, gigabytes: f64) -> Result<(), String> {
    CACHE_LIMIT.store(gigabytes_to_bytes(gigabytes), Ordering::Relaxed);
    let cache_dir = media::cache_dir(&app, "previews")?;
    tauri::async_runtime::spawn_blocking(move || {
        trim_cache(
            &cache_dir,
            cache_limit(),
            &protected_proxy_paths(&cache_dir),
        );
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
                unplayable: Vec::new(),
            });
        }
        trim_cache(
            &cache_dir,
            cache_limit(),
            &protected_proxy_paths(&cache_dir),
        );
        let emit_progress = |progress: f64| {
            let _ = app.emit(
                "proxy-batch-progress",
                ProxyBatchProgress {
                    batch,
                    progress: progress.clamp(0.0, 1.0),
                },
            );
        };
        let emit_ready = |source: &str, playback: &str, mode: &str| {
            let _ = app.emit(
                "proxy-ready",
                ProxyReady {
                    batch,
                    source: source.to_string(),
                    playback: playback.to_string(),
                    mode: mode.to_string(),
                },
            );
        };
        let order = paths.clone();
        let mut queue: VecDeque<String> = paths.into();
        let mut finished = 0.0;
        let mut failed = Vec::new();
        let mut unplayable = Vec::new();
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
            let (playback, mode) = if plan.pending {
                match build_proxy(
                    &cache_dir,
                    clip,
                    plan.duration,
                    plan.fps,
                    plan.curve,
                    batch,
                    &|fraction| {
                        emit_progress(base + fraction / total);
                    },
                ) {
                    ProxyBuild::Ready(proxy) => {
                        let mode = if plan.needs_ffmpeg { "ffmpeg" } else { "proxy" };
                        (proxy.to_string_lossy().into_owned(), mode)
                    }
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
                        if plan.needs_ffmpeg {
                            unplayable.push(path.clone());
                        }
                        (path.clone(), "failed")
                    }
                }
            } else if plan.play_original {
                (plan.playback.to_string_lossy().into_owned(), "original")
            } else {
                (plan.playback.to_string_lossy().into_owned(), "proxy")
            };
            if batch_cancelled(batch) {
                return Ok(stopped());
            }
            emit_ready(&path, &playback, mode);
            finished += 1.0;
            emit_progress(finished / total);
        }
        Ok(ProxyBatchOutcome {
            completed: true,
            failed,
            unplayable,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::{
        fits_in_1080p, is_finished_proxy, needs_contrast_curve, parse_rate, trim_cache,
        video_filter, Probe,
    };
    use std::fs;

    #[test]
    fn parses_fractional_frame_rates() {
        assert!((parse_rate("120000/1001") - 119.88).abs() < 0.01);
        assert_eq!(parse_rate("60"), 60.0);
        assert_eq!(parse_rate(""), 0.0);
    }

    #[test]
    fn caps_high_frame_rates_and_keeps_the_scale() {
        let plain = video_filter(59.94, false);
        assert!(!plain.contains("fps=60"));
        assert!(plain.contains("min(1280,iw)"));
        assert!(plain.contains("min(720,ih)"));
        assert!(plain.ends_with("format=yuv420p"));
        assert!(!plain.contains("curves="));
        let fast = video_filter(119.88, true);
        assert!(fast.contains("fps=60"));
        assert!(fast.contains("curves="));
        assert!(fast.ends_with("format=yuv420p"));
    }

    #[test]
    fn ten_bit_and_log_get_the_curve() {
        let base = Probe {
            codec: "h264".into(),
            pix_fmt: "yuv420p".into(),
            width: 1920,
            height: 1080,
            bits: 8,
            color_transfer: "bt709".into(),
            duration: 1.0,
            fps: 30.0,
        };
        assert!(!needs_contrast_curve(&base));
        assert!(needs_contrast_curve(&Probe {
            pix_fmt: "yuv422p10le".into(),
            bits: 10,
            ..base.clone()
        }));
        assert!(needs_contrast_curve(&Probe {
            color_transfer: "arib-std-b67".into(),
            ..base
        }));
    }

    #[test]
    fn all_intra_skip_is_1080p_or_smaller() {
        assert!(fits_in_1080p(1920, 1080));
        assert!(fits_in_1080p(1280, 720));
        assert!(fits_in_1080p(1080, 1920));
        assert!(!fits_in_1080p(3840, 2160));
        assert!(!fits_in_1080p(2560, 1440));
        assert!(!fits_in_1080p(0, 1080));
    }

    #[test]
    fn trim_drops_the_least_recently_used_and_keeps_the_open_proxy() {
        let dir = std::env::temp_dir().join(format!("tagr-trim-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        // Created first, then played. A newer file that was never played goes first.
        let used = dir.join("v2_used.mp4");
        let fresh = dir.join("v2_fresh.mp4");
        let open = dir.join("v2_open.mp4");
        let partial = dir.join("v2_live.part.mp4");
        fs::write(&used, vec![1; 80]).unwrap();
        fs::write(&fresh, vec![2; 80]).unwrap();
        fs::write(&open, vec![3; 80]).unwrap();
        fs::write(&partial, vec![4; 80]).unwrap();
        let created = std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(10);
        let written_later = std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(40);
        let played = std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(80);
        fs::File::open(&used).unwrap().set_modified(played).unwrap();
        fs::File::open(&fresh)
            .unwrap()
            .set_modified(written_later)
            .unwrap();
        fs::File::open(&open)
            .unwrap()
            .set_modified(created)
            .unwrap();
        assert!(is_finished_proxy("v2_used.mp4"));
        assert!(!is_finished_proxy("v2_live.part.mp4"));
        assert!(!is_finished_proxy("v2_live.fast.mp4"));
        trim_cache(&dir, 160, &[open.clone()]);
        assert!(
            !fresh.exists(),
            "a newer file that was never played is deleted"
        );
        assert!(used.exists(), "a proxy played more recently stays");
        assert!(
            open.exists(),
            "the open clip's proxy stays even when it is the oldest"
        );
        assert!(
            partial.exists(),
            "an encode in progress is not a finished proxy"
        );
        fs::remove_dir_all(dir).unwrap();
    }
}
