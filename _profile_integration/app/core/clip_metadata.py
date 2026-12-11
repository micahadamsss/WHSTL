from __future__ import annotations

import json
import plistlib
import shutil
import subprocess
import sys
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

try:
    import cv2
except ImportError:  # pragma: no cover
    cv2 = None


@dataclass
class MetadataSection:
    title: str
    rows: list[tuple[str, str]]


def _format_bytes(size: int) -> str:
    if size < 1024:
        return f"{size} B"
    if size < 1024 * 1024:
        return f"{size / 1024:.1f} KB"
    if size < 1024 * 1024 * 1024:
        return f"{size / (1024 * 1024):.2f} MB"
    return f"{size / (1024 * 1024 * 1024):.2f} GB"


def _format_duration(seconds: float) -> str:
    if seconds <= 0 or seconds != seconds:
        return "—"
    total = int(round(seconds))
    h, rem = divmod(total, 3600)
    m, s = divmod(rem, 60)
    if h:
        return f"{h}:{m:02d}:{s:02d}"
    return f"{m}:{s:02d}"


def _fourcc_name(code: float) -> str:
    if not code or code != code:
        return "—"
    try:
        value = int(code)
        chars = "".join(chr((value >> 8 * i) & 0xFF) for i in range(4))
        return chars.strip() or "—"
    except (TypeError, ValueError):
        return "—"


def _mdls_row(pl: dict, key: str, label: str) -> tuple[str, str] | None:
    value = pl.get(key)
    if value is None or value == "(null)":
        return None
    if isinstance(value, float):
        if key == "kMDItemExposureTimeSeconds" and value < 1 and value > 0:
            text = f"1/{int(round(1 / value))} s"
        elif key == "kMDItemFNumber":
            text = f"f/{value:.1f}"
        elif key == "kMDItemFocalLength":
            text = f"{value:.1f} mm"
        elif key == "kMDItemDurationSeconds":
            text = _format_duration(value)
        else:
            text = f"{value:g}"
    elif isinstance(value, datetime):
        text = value.strftime("%b %d, %Y at %I:%M %p")
    else:
        text = str(value).strip()
    if not text or text == "(null)":
        return None
    return label, text


def _camera_metadata_mdls(path: Path) -> list[tuple[str, str]]:
    if sys.platform != "darwin":
        return []
    try:
        result = subprocess.run(
            ["mdls", "-plist", str(path)],
            capture_output=True,
            check=False,
            timeout=8,
        )
    except (OSError, subprocess.TimeoutExpired):
        return []
    if result.returncode != 0 or not result.stdout:
        return []
    try:
        pl = plistlib.loads(result.stdout)
    except (plistlib.InvalidFileException, ValueError):
        return []

    rows: list[tuple[str, str]] = []
    make = pl.get("kMDItemAcquisitionMake") or pl.get("kMDItemAuthors")
    model = pl.get("kMDItemAcquisitionModel")
    if make or model:
        camera = " ".join(str(x) for x in (make, model) if x and x != "(null)")
        rows.append(("Camera", camera.strip()))

    lens = pl.get("kMDItemLensModel")
    if lens and lens != "(null)":
        rows.append(("Lens", str(lens)))

    profile = pl.get("kMDItemProfileName") or pl.get("kMDItemColorSpace")
    if profile and profile != "(null)":
        rows.append(("Color profile", str(profile)))

    for key, label in (
        ("kMDItemISOSpeed", "ISO"),
        ("kMDItemExposureTimeSeconds", "Exposure"),
        ("kMDItemFNumber", "Aperture"),
        ("kMDItemFocalLength", "Focal length"),
        ("kMDItemWhiteBalance", "White balance"),
    ):
        row = _mdls_row(pl, key, label)
        if row:
            rows.append(row)

    # QuickTime / container hints
    codecs = pl.get("kMDItemCodecs")
    if codecs and codecs != "(null)":
        if isinstance(codecs, (list, tuple)):
            rows.append(("Codecs", ", ".join(str(c) for c in codecs)))
        else:
            rows.append(("Codecs", str(codecs)))

    return rows


def _camera_metadata_ffprobe(path: Path) -> list[tuple[str, str]]:
    ffprobe = shutil.which("ffprobe")
    if not ffprobe:
        return []
    try:
        result = subprocess.run(
            [
                ffprobe,
                "-v",
                "quiet",
                "-print_format",
                "json",
                "-show_format",
                "-show_streams",
                str(path),
            ],
            capture_output=True,
            check=False,
            timeout=10,
            text=True,
        )
    except (OSError, subprocess.TimeoutExpired):
        return []
    if result.returncode != 0 or not result.stdout:
        return []
    try:
        data = json.loads(result.stdout)
    except json.JSONDecodeError:
        return []

    tags: dict[str, str] = {}
    fmt = data.get("format") or {}
    tags.update({str(k): str(v) for k, v in (fmt.get("tags") or {}).items()})
    for stream in data.get("streams") or []:
        if stream.get("codec_type") == "video":
            tags.update({str(k): str(v) for k, v in (stream.get("tags") or {}).items()})
            break

    label_map = (
        ("com.apple.quicktime.make", "Camera make"),
        ("com.apple.quicktime.model", "Camera model"),
        ("com.apple.quicktime.camera.lens_model", "Lens"),
        ("com.apple.quicktime.camera.iso", "ISO"),
        ("com.apple.quicktime.camera.exposure_time", "Exposure"),
        ("make", "Camera make"),
        ("model", "Camera model"),
        ("encoder", "Encoder"),
    )
    rows: list[tuple[str, str]] = []
    seen: set[str] = set()
    for key, label in label_map:
        if key in tags and label not in seen:
            rows.append((label, tags[key]))
            seen.add(label)
    return rows


def build_clip_metadata(path: Path | None) -> list[MetadataSection]:
    if path is None or not path.is_file():
        return [MetadataSection("General", [("Status", "No clip selected")])]

    try:
        stat = path.stat()
    except OSError:
        return [MetadataSection("General", [("Status", "Could not read file")])]

    general = [
        ("Name", path.name),
        ("Kind", f"Movie ({path.suffix.lstrip('.').upper()})" if path.suffix else "Movie"),
        ("Size", _format_bytes(stat.st_size)),
        (
            "Modified",
            datetime.fromtimestamp(stat.st_mtime).strftime("%b %d, %Y at %I:%M %p"),
        ),
        (
            "Created",
            datetime.fromtimestamp(stat.st_ctime).strftime("%b %d, %Y at %I:%M %p"),
        ),
        ("Where", str(path.parent)),
    ]

    video_rows: list[tuple[str, str]] = []
    if cv2 is None:
        video_rows.append(("Stream", "Install opencv-python for dimensions and fps"))
    else:
        cap = cv2.VideoCapture(str(path))
        if cap.isOpened():
            try:
                width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
                height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
                fps = float(cap.get(cv2.CAP_PROP_FPS) or 0)
                frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
                duration = frames / fps if fps > 0 else 0
                fourcc = _fourcc_name(cap.get(cv2.CAP_PROP_FOURCC))
                if width and height:
                    video_rows.append(("Dimensions", f"{width} × {height}"))
                if fps > 0:
                    video_rows.append(("FPS", f"{fps:.3f}"))
                video_rows.append(("Duration", _format_duration(duration)))
                if frames:
                    video_rows.append(("Frames", f"{frames:,}"))
                video_rows.append(("Video codec", fourcc))
                if duration > 0:
                    bitrate = (stat.st_size * 8) / duration
                    if bitrate > 1_000_000:
                        video_rows.append(("Data rate", f"{bitrate / 1_000_000:.2f} Mb/s"))
                    else:
                        video_rows.append(("Data rate", f"{bitrate / 1000:.0f} kb/s"))
            finally:
                cap.release()

    camera = _camera_metadata_mdls(path)
    if not camera:
        camera = _camera_metadata_ffprobe(path)
    if not camera:
        camera = [
            (
                "Camera / ISO",
                "Not in file metadata (varies by camera & export)",
            )
        ]

    sections = [
        MetadataSection("General", general),
        MetadataSection("Video", video_rows or [("Video", "—")]),
        MetadataSection("Camera & exposure", camera),
    ]
    return sections