from __future__ import annotations

import shutil
import tempfile
from pathlib import Path

from app.core.client_profile import ClientProfile
from app.core.naming import ClipAnalysis, build_filename, unique_path
from app.core.settings_store import AppSettings
from app.services.ffmpeg import FFmpegError, extract_keyframes
from app.services.vision import VisionError, analyze_clip


class RelabelError(RuntimeError):
    pass


def relabel_clip_with_ai(
    video_path: Path,
    profile: ClientProfile,
    settings: AppSettings,
) -> tuple[Path, ClipAnalysis, str]:
    """Analyze one clip and rename on disk. Returns (new_path, analysis, new_name)."""
    if not video_path.is_file():
        raise RelabelError("Video file not found.")

    api_key = settings.effective_gemini_api_key()
    if not api_key:
        raise RelabelError("Add a Gemini API key in Settings first.")

    temp_root = Path(tempfile.mkdtemp(prefix="whstl_clip_"))
    try:
        frames = extract_keyframes(
            video_path,
            temp_root,
            ffmpeg_path=settings.ffmpeg_path,
        )
        if not frames:
            raise RelabelError("Could not extract frames from this video.")

        analysis = analyze_clip(frames, profile, api_key)
        new_name = build_filename(profile, analysis, video_path.suffix)
        target = unique_path(video_path.with_name(new_name))
        if target != video_path:
            video_path.rename(target)
        return target, analysis, new_name
    except FFmpegError as exc:
        raise RelabelError(str(exc)) from exc
    except VisionError as exc:
        raise RelabelError(str(exc)) from exc
    finally:
        shutil.rmtree(temp_root, ignore_errors=True)
