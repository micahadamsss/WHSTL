from __future__ import annotations

import shutil
import tempfile
import threading
import traceback
from collections.abc import Callable
from pathlib import Path

from app.core.client_profile import ClientProfile
from app.core.naming import build_filename, unique_path
from app.core.settings_store import AppSettings
from app.core.video_scanner import VideoFile, scan_folder
from app.services.ffmpeg import FFmpegError, extract_keyframes
from app.services.vision import VisionError, analyze_clip

LogCallback = Callable[[str], None]
ProgressCallback = Callable[[float, int, str], None]
CompleteCallback = Callable[[], None]


class ProcessingPipeline:
    """Extract frames, analyze clips, and rename files in a background thread."""

    def __init__(
        self,
        session: ClientProfile,
        settings: AppSettings,
        on_log: LogCallback,
        on_progress: ProgressCallback,
        on_complete: CompleteCallback,
    ) -> None:
        self.session = session
        self.settings = settings
        self.on_log = on_log
        self.on_progress = on_progress
        self.on_complete = on_complete
        self._cancel_event = threading.Event()
        self._thread: threading.Thread | None = None

    @property
    def is_running(self) -> bool:
        return self._thread is not None and self._thread.is_alive()

    def start(self, folder: Path) -> None:
        if self.is_running:
            return

        self._cancel_event.clear()
        self._thread = threading.Thread(
            target=self._run,
            args=(folder,),
            daemon=True,
        )
        self._thread.start()

    def cancel(self) -> None:
        self._cancel_event.set()
        self.on_log("Cancellation requested...")

    def _report_progress(
        self,
        clip_index: int,
        total: int,
        phase_progress: float,
        status: str,
    ) -> None:
        overall = ((clip_index - 1) + phase_progress) / total if total else 0.0
        self.on_progress(min(max(overall, 0.0), 1.0), total, status)

    def _run(self, folder: Path) -> None:
        try:
            self._run_pipeline(folder)
        except Exception as exc:
            self.on_log(f"Unexpected error: {exc}")
            self.on_log(traceback.format_exc())
        finally:
            self.on_complete()

    def _run_pipeline(self, folder: Path) -> None:
        videos = scan_folder(folder)
        total = len(videos)
        if total == 0:
            self.on_log("No video files found in the selected folder.")
            return

        api_key = self.settings.effective_gemini_api_key()
        if not api_key:
            self.on_log("Add a Gemini API key in Settings before processing.")
            return

        profile_name = self.session.profile_name or "Active profile"
        self.on_log(f"Using profile: {profile_name} ({self.session.sport})")
        self.on_log(f"Starting processing for {total} clip(s)...")
        self._report_progress(1, total, 0.0, "Preparing...")

        temp_root = Path(tempfile.mkdtemp(prefix="whstl_"))
        try:
            for index, video in enumerate(videos, start=1):
                if self._cancel_event.is_set():
                    self.on_log("Processing cancelled.")
                    break
                self._process_video(video, index, total, temp_root, api_key)
        finally:
            shutil.rmtree(temp_root, ignore_errors=True)

    def _process_video(
        self,
        video: VideoFile,
        clip_index: int,
        total: int,
        temp_root: Path,
        api_key: str,
    ) -> None:
        self._report_progress(
            clip_index, total, 0.0, f"Clip {clip_index}/{total}: {video.name}"
        )
        self.on_log(f"Processing ({clip_index}/{total}): {video.name}")

        clip_temp = temp_root / video.path.stem
        clip_temp.mkdir(parents=True, exist_ok=True)

        try:
            frames = extract_keyframes(
                video.path,
                clip_temp,
                ffmpeg_path=self.settings.ffmpeg_path,
                on_step=lambda message: self._on_extract_step(clip_index, total, message),
            )
            self.on_log(f"  Extracted {len(frames)} frame(s)")
        except FFmpegError as exc:
            self.on_log(f"  FFmpeg error: {exc}")
            return

        self._report_progress(
            clip_index, total, 0.6, f"Clip {clip_index}/{total}: analyzing..."
        )
        self.on_log("  Sending frames to Gemini...")

        try:
            analysis = analyze_clip(frames, self.session, api_key)
            label = self.session.client_label_for_action(
                analysis.action_key or analysis.action
            )
            self.on_log(
                f"  Detected: {analysis.player} #{analysis.number} — "
                f"{label} ({analysis.team})"
            )
        except VisionError as exc:
            self.on_log(f"  Vision error: {exc}")
            return

        new_name = build_filename(self.session, analysis, video.path.suffix)
        target_path = unique_path(video.path.with_name(new_name))

        if target_path == video.path:
            self.on_log("  Already named correctly, skipping rename.")
        else:
            try:
                video.path.rename(target_path)
                self.on_log(f"  Renamed to: {target_path.name}")
            except OSError as exc:
                self.on_log(f"  Rename failed: {exc}")

        self._report_progress(clip_index, total, 1.0, f"Clip {clip_index}/{total}: done")

    def _on_extract_step(self, clip_index: int, total: int, message: str) -> None:
        self.on_log(f"  {message}")
        self._report_progress(
            clip_index, total, 0.3, f"Clip {clip_index}/{total}: {message}"
        )
