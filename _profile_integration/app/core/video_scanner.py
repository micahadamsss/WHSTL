from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

VIDEO_SUFFIXES = {".mp4", ".mov", ".m4v", ".avi", ".mkv", ".webm"}


@dataclass
class VideoFile:
    path: Path
    _size_bytes: int | None = None

    @property
    def name(self) -> str:
        return self.path.name

    @property
    def size_bytes(self) -> int:
        if self._size_bytes is None:
            try:
                self._size_bytes = self.path.stat().st_size
            except OSError:
                self._size_bytes = 0
        return self._size_bytes


def scan_folder(folder: Path) -> list[VideoFile]:
    if not folder.is_dir():
        return []
    out: list[VideoFile] = []
    try:
        with os.scandir(folder) as it:
            for entry in it:
                if not entry.is_file():
                    continue
                suffix = Path(entry.name).suffix.lower()
                if suffix not in VIDEO_SUFFIXES:
                    continue
                out.append(VideoFile(path=Path(entry.path)))
    except OSError:
        return []
    out.sort(key=lambda v: v.name.lower())
    return out


def folder_total_bytes(folder: Path, paths: list[Path] | None = None) -> int:
    """Sum sizes without blocking UI on huge folders (optional path subset)."""
    total = 0
    targets = paths if paths is not None else [p.path for p in scan_folder(folder)]
    for path in targets:
        try:
            total += path.stat().st_size
        except OSError:
            continue
    return total


def format_total_size(videos: list[VideoFile] | int) -> str:
    total = videos if isinstance(videos, int) else sum(v.size_bytes for v in videos)
    if total < 1024:
        return f"{total} B"
    if total < 1024 * 1024:
        return f"{total / 1024:.1f} KB"
    if total < 1024 * 1024 * 1024:
        return f"{total / (1024 * 1024):.1f} MB"
    return f"{total / (1024 * 1024 * 1024):.2f} GB"
