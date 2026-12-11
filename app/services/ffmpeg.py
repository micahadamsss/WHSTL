from __future__ import annotations

import shutil
import subprocess
from collections.abc import Callable
from pathlib import Path


class FFmpegError(RuntimeError):
    pass


def resolve_ffmpeg(ffmpeg_path: str = "") -> str:
    if ffmpeg_path:
        path = Path(ffmpeg_path).expanduser()
        if path.is_file():
            return str(path)
        raise FFmpegError(f"FFmpeg not found at: {ffmpeg_path}")

    found = shutil.which("ffmpeg")
    if found:
        return found

    raise FFmpegError(
        "FFmpeg not found. Install FFmpeg or set its path in Settings."
    )


def resolve_ffprobe(ffmpeg_path: str = "") -> str:
    if ffmpeg_path:
        ffmpeg = Path(ffmpeg_path).expanduser()
        candidate = ffmpeg.with_name("ffprobe")
        if candidate.is_file():
            return str(candidate)

    found = shutil.which("ffprobe")
    if found:
        return found

    raise FFmpegError(
        "FFprobe not found. Install FFmpeg or set its path in Settings."
    )


def get_video_duration_seconds(
    video_path: Path,
    ffmpeg_path: str = "",
    timeout_seconds: int = 120,
) -> float:
    ffprobe = resolve_ffprobe(ffmpeg_path)
    command = [
        ffprobe,
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        str(video_path),
    ]
    result = subprocess.run(
        command,
        capture_output=True,
        text=True,
        check=False,
        timeout=timeout_seconds,
    )
    if result.returncode != 0:
        raise FFmpegError(result.stderr.strip() or "Failed to read video duration.")

    try:
        return max(float(result.stdout.strip()), 0.1)
    except ValueError as exc:
        raise FFmpegError("Invalid duration returned by ffprobe.") from exc


def extract_keyframes(
    video_path: Path,
    output_dir: Path,
    ffmpeg_path: str = "",
    frame_count: int = 3,
    timeout_seconds: int = 120,
    on_step: Callable[[str], None] | None = None,
) -> list[Path]:
    """Extract evenly spaced JPEG frames without loading the full video into RAM."""
    ffmpeg = resolve_ffmpeg(ffmpeg_path)
    output_dir.mkdir(parents=True, exist_ok=True)

    if on_step:
        on_step("Reading video duration...")
    duration = get_video_duration_seconds(
        video_path,
        ffmpeg_path=ffmpeg_path,
        timeout_seconds=timeout_seconds,
    )
    if frame_count <= 1:
        timestamps = [duration / 2]
    else:
        timestamps = [
            duration * (index + 1) / (frame_count + 1) for index in range(frame_count)
        ]

    frames: list[Path] = []
    for index, timestamp in enumerate(timestamps, start=1):
        if on_step:
            on_step(f"Extracting frame {index}/{len(timestamps)}...")
        frame_path = output_dir / f"frame_{index:02d}.jpg"
        command = [
            ffmpeg,
            "-hide_banner",
            "-loglevel",
            "error",
            "-ss",
            f"{timestamp:.3f}",
            "-i",
            str(video_path),
            "-frames:v",
            "1",
            "-q:v",
            "2",
            "-y",
            str(frame_path),
        ]
        try:
            result = subprocess.run(
                command,
                capture_output=True,
                text=True,
                check=False,
                timeout=timeout_seconds,
            )
        except subprocess.TimeoutExpired as exc:
            raise FFmpegError(
                f"Timed out extracting frame {index} after {timeout_seconds}s."
            ) from exc
        if result.returncode != 0:
            raise FFmpegError(result.stderr.strip() or f"Failed to extract frame {index}.")
        frames.append(frame_path)

    return frames
