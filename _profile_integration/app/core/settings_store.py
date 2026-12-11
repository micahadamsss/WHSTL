from __future__ import annotations

import json
import os
from dataclasses import asdict, dataclass
from pathlib import Path

from app.core.app_paths import ensure_app_data_dir

SETTINGS_FILE = ensure_app_data_dir() / "settings.json"


@dataclass
class AppSettings:
    gemini_api_key: str = ""
    gemini_api_key_env: str = "GEMINI_API_KEY"
    ffmpeg_path: str = ""

    def effective_gemini_api_key(self) -> str:
        if self.gemini_api_key.strip():
            return self.gemini_api_key.strip()
        env_name = (self.gemini_api_key_env or "GEMINI_API_KEY").strip()
        return os.environ.get(env_name, "").strip()


def load_settings() -> AppSettings:
    if not SETTINGS_FILE.exists():
        return AppSettings()
    try:
        data = json.loads(SETTINGS_FILE.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return AppSettings()
    if not isinstance(data, dict):
        return AppSettings()
    return AppSettings(
        gemini_api_key=str(data.get("gemini_api_key", "")),
        gemini_api_key_env=str(data.get("gemini_api_key_env", "GEMINI_API_KEY")),
        ffmpeg_path=str(data.get("ffmpeg_path", "")),
    )


def save_settings(settings: AppSettings) -> None:
    SETTINGS_FILE.parent.mkdir(parents=True, exist_ok=True)
    SETTINGS_FILE.write_text(
        json.dumps(asdict(settings), indent=2),
        encoding="utf-8",
    )
