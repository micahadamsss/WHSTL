use serde::Serialize;
use serde_json::Value;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::process::Command;
use std::time::UNIX_EPOCH;

use crate::media;

/// Sony writes its NonRealTimeMeta XML near the end of XAVC files; this window covers it.
const SONY_XML_WINDOW: u64 = 256 * 1024;

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ClipInfo {
    name: String,
    folder: String,
    size_bytes: u64,
    modified_ms: Option<f64>,
    created_ms: Option<f64>,
    recorded: Option<String>,
    duration: Option<f64>,
    width: Option<u64>,
    height: Option<u64>,
    frame_rate: Option<f64>,
    video_codec: Option<String>,
    video_profile: Option<String>,
    pixel_format: Option<String>,
    bit_rate: Option<u64>,
    timecode: Option<String>,
    audio_codec: Option<String>,
    audio_channels: Option<u64>,
    sample_rate: Option<u64>,
    camera_make: Option<String>,
    camera_model: Option<String>,
    lens: Option<String>,
    gamma: Option<String>,
    color_primaries: Option<String>,
    encoder: Option<String>,
}

fn epoch_ms(time: std::io::Result<std::time::SystemTime>) -> Option<f64> {
    time.ok()?
        .duration_since(UNIX_EPOCH)
        .ok()
        .map(|d| d.as_millis() as f64)
}

fn text(value: &Value, key: &str) -> Option<String> {
    let found = value.get(key)?;
    let s = found
        .as_str()
        .map(str::to_owned)
        .unwrap_or_else(|| found.to_string());
    let s = s.trim().to_string();
    (!s.is_empty() && s != "unknown").then_some(s)
}

fn number(value: &Value, key: &str) -> Option<f64> {
    let found = value.get(key)?;
    found.as_f64().or_else(|| found.as_str()?.parse().ok())
}

fn ratio(value: &Value, key: &str) -> Option<f64> {
    let (n, d) = value.get(key)?.as_str()?.split_once('/')?;
    let (n, d): (f64, f64) = (n.parse().ok()?, d.parse().ok()?);
    (d > 0.0 && n > 0.0).then(|| n / d)
}

fn tag(streams: &[&Value], key: &str) -> Option<String> {
    streams.iter().find_map(|s| text(s.get("tags")?, key))
}

fn probe(clip: &Path, info: &mut ClipInfo) {
    let Some(ffprobe) = media::ffprobe() else {
        return;
    };
    let Ok(output) = Command::new(ffprobe)
        .args([
            "-v",
            "quiet",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
        ])
        .arg(clip)
        .output()
    else {
        return;
    };
    let Ok(data) = serde_json::from_slice::<Value>(&output.stdout) else {
        return;
    };
    let format = data.get("format").cloned().unwrap_or(Value::Null);
    let streams: Vec<&Value> = data
        .get("streams")
        .and_then(Value::as_array)
        .map(|a| a.iter().collect())
        .unwrap_or_default();
    let of_type = |kind: &str| {
        streams
            .iter()
            .copied()
            .find(|s| s.get("codec_type").and_then(Value::as_str) == Some(kind))
    };

    info.duration = number(&format, "duration");
    info.bit_rate = number(&format, "bit_rate").map(|b| b as u64);
    let mut tagged: Vec<&Value> = vec![&format];
    tagged.extend(streams.iter().copied());
    info.recorded = tag(&tagged, "creation_time");
    info.timecode = tag(&tagged, "timecode");
    info.encoder = tag(&tagged, "encoder");
    info.camera_make = tag(&tagged, "com.apple.quicktime.make").or_else(|| tag(&tagged, "make"));
    info.camera_model = tag(&tagged, "com.apple.quicktime.model").or_else(|| tag(&tagged, "model"));
    info.lens = tag(&tagged, "com.apple.quicktime.camera.lens_model");

    if let Some(video) = of_type("video") {
        info.width = number(video, "width").map(|v| v as u64);
        info.height = number(video, "height").map(|v| v as u64);
        info.frame_rate = ratio(video, "avg_frame_rate").or_else(|| ratio(video, "r_frame_rate"));
        info.video_codec = text(video, "codec_name");
        info.video_profile = text(video, "profile");
        info.pixel_format = text(video, "pix_fmt");
    }
    if let Some(audio) = of_type("audio") {
        info.audio_codec = text(audio, "codec_name");
        info.audio_channels = number(audio, "channels").map(|v| v as u64);
        info.sample_rate = number(audio, "sample_rate").map(|v| v as u64);
    }
}

fn xml_attr(xml: &str, element: &str, attr: &str) -> Option<String> {
    let start = xml.find(&format!("<{element} "))?;
    let end = start + xml[start..].find('>')?;
    let tag = &xml[start..end];
    let key = format!("{attr}=\"");
    let from = tag.find(&key)? + key.len();
    let value = &tag[from..from + tag[from..].find('"')?];
    (!value.is_empty()).then(|| value.to_string())
}

fn sony_item(xml: &str, name: &str) -> Option<String> {
    let marker = format!("<Item name=\"{name}\"");
    let start = xml.find(&marker)?;
    xml_attr(&xml[start..], "Item", "value")
}

fn sony_metadata(clip: &Path, info: &mut ClipInfo) {
    let Ok(mut file) = File::open(clip) else {
        return;
    };
    let Ok(len) = file.metadata().map(|m| m.len()) else {
        return;
    };
    let start = len.saturating_sub(SONY_XML_WINDOW);
    let mut tail = Vec::new();
    if file.seek(SeekFrom::Start(start)).is_err() || file.read_to_end(&mut tail).is_err() {
        return;
    }
    let tail = String::from_utf8_lossy(&tail);
    let Some(begin) = tail.find("<NonRealTimeMeta") else {
        return;
    };
    let xml = &tail[begin..];
    info.camera_make = info
        .camera_make
        .take()
        .or_else(|| xml_attr(xml, "Device", "manufacturer"));
    info.camera_model = info
        .camera_model
        .take()
        .or_else(|| xml_attr(xml, "Device", "modelName"));
    info.lens = info
        .lens
        .take()
        .or_else(|| xml_attr(xml, "Lens", "modelName"));
    info.gamma = sony_item(xml, "CaptureGammaEquation");
    info.color_primaries = sony_item(xml, "CaptureColorPrimaries");
}

fn read_info(clip: &Path) -> Result<ClipInfo, String> {
    let meta = fs::metadata(clip).map_err(|e| format!("Couldn't read clip: {e}"))?;
    let mut info = ClipInfo {
        name: clip
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned(),
        folder: clip
            .parent()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default(),
        size_bytes: meta.len(),
        modified_ms: epoch_ms(meta.modified()),
        created_ms: epoch_ms(meta.created()),
        ..ClipInfo::default()
    };
    probe(clip, &mut info);
    sony_metadata(clip, &mut info);
    Ok(info)
}

#[tauri::command]
pub async fn clip_info(path: String) -> Result<ClipInfo, String> {
    tauri::async_runtime::spawn_blocking(move || read_info(Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}
